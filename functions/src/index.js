import {initializeApp} from 'firebase-admin/app';
import {getFirestore, FieldValue, Timestamp} from 'firebase-admin/firestore';
import {getStorage} from 'firebase-admin/storage';
import {getAuth} from 'firebase-admin/auth';
import {onCall,HttpsError} from 'firebase-functions/v2/https';
import {onSchedule} from 'firebase-functions/v2/scheduler';
import {defineSecret} from 'firebase-functions/params';
import {RekognitionClient,DetectModerationLabelsCommand} from '@aws-sdk/client-rekognition';
import sharp from 'sharp';
import {randomUUID,randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {REACTIONS,EMOJIS,REASONS,moderationDecision,reportDecision,interactionReward} from './policy.js';
initializeApp();
const db=getFirestore(), bucket=getStorage().bucket(), region='europe-west1';
const awsKey=defineSecret('AWS_ACCESS_KEY_ID'), awsSecret=defineSecret('AWS_SECRET_ACCESS_KEY');
const countries=new Set(JSON.parse(readFileSync(new URL('./countries.json',import.meta.url))));
const users=db.collection('Users'), drifts=db.collection('Drifts'), events=db.collection('DriftEvents'), reports=db.collection('Reports');
const now=()=>Timestamp.now(), inc=FieldValue.increment, server=FieldValue.serverTimestamp;
const random=()=>randomInt(0, 1000000000)/1000000000;
const fail=(code,msg)=>{throw new HttpsError(code,msg);};
const uid=r=>r.auth?.uid || fail('unauthenticated','Sign in first.');
const id=v=>typeof v==='string' && /^[a-zA-Z0-9_-]{1,240}$/.test(v)?v:fail('invalid-argument','Invalid ID.');
const admin=r=>{uid(r);if(r.auth.token.moderator!==true)fail('permission-denied','Moderator access required.');};
const callable=(fn,extra={})=>onCall({region,enforceAppCheck:process.env.FUNCTIONS_EMULATOR!=='true',maxInstances:20,...extra},fn);
const viewRef=(d,u)=>events.doc(`${d}_${u}_viewed`);
const eventRef=(d,u,a)=>events.doc(`${d}_${u}_${a}`);
const file=d=>bucket.file(`drifts/${d}.jpg`);
const data=s=>s.data();
function ready(s){if(!s.exists||s.data().deleting||!s.data().acceptedAt)fail('failed-precondition','Complete onboarding first.');return s.data();}
function publicDrift(d){return {id:d.id,emoji:d.emoji||'',country:d.creatorCountry,status:d.status,views:d.views||0,reactions:d.reactions||0,forwards:d.forwards||0,countries:d.countries||[],createdAt:d.createdAt?.toMillis?.()||0};}
function event(d,u,a,c,extra={}){return {driftId:d,userId:u,action:a,country:c,timestamp:server(),...extra};}
export const initializeUser=callable(async r=>{
 const u=uid(r), country=r.data?.country;
 if(!countries.has(country)||r.data?.accepted!==true)fail('invalid-argument','Select a country and accept the rules.');
 return db.runTransaction(async t=>{const ref=users.doc(u),s=await t.get(ref);if(s.exists){ready(s);return {id:s.data().id,country:s.data().country};}
 const user={id:randomUUID(),country,trustScore:0,createdAt:server(),acceptedAt:server(),policyVersion:1,activeDrift:null};t.create(ref,user);return {id:user.id,country};});
});
export const session=callable(async r=>{const s=await users.doc(uid(r)).get();return s.exists&&!s.data().deleting?{registered:true,country:s.data().country}:{registered:false};});
export const sendDrift=callable(async r=>{
 const u=uid(r), d=id(r.data?.requestId), emoji=r.data?.emoji||'', encoded=r.data?.image;
 if(emoji!==''&&!EMOJIS.includes(emoji))fail('invalid-argument','Invalid emoji.');
 if(typeof encoded!=='string'||encoded.length>2800000||encoded.length<100)fail('invalid-argument','Image must be under 2 MB.');
 const ref=drifts.doc(d), userRef=users.doc(u);
 const reserve=await db.runTransaction(async t=>{const [us,ds]=await Promise.all([t.get(userRef),t.get(ref)]);const user=ready(us);
 if(ds.exists){if(ds.data().creatorId!==u)fail('already-exists','Request already used.');return {existing:true,status:ds.data().status};}
 const day=new Date().toISOString().slice(0,10), count=user.sendDay===day?(user.sendCount||0):0;
 if(count>=15||Date.now()-(user.lastSend?.toMillis()||0)<30000)fail('resource-exhausted','Please wait before sending another Drift.');
 t.update(userRef,{sendDay:day,sendCount:count+1,lastSend:server()});
 t.create(ref,{id:d,creatorId:u,creatorCountry:user.country,imageUrl:`gs://${bucket.name}/drifts/${d}.jpg`,emoji,createdAt:server(),status:'processing',available:false,randomKey:random(),views:0,reactions:0,forwards:0,countries:[user.country],openReports:0,confirmedReports:0,holder:null});return {existing:false};});
 if(reserve.existing)return {id:d,status:reserve.status};
 let image;
 try{image=await sharp(Buffer.from(encoded,'base64'),{limitInputPixels:24000000}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer();if(image.length>2000000)throw Error('Large image');}catch{await ref.update({status:'blocked',imageUrl:null});fail('invalid-argument','Invalid image.');}
 let decision={status:'pending',confidence:null},labels=[],model=null;
 try{const client=new RekognitionClient({region:'eu-west-1',credentials:{accessKeyId:awsKey.value(),secretAccessKey:awsSecret.value()}});
 const result=await client.send(new DetectModerationLabelsCommand({Image:{Bytes:image},MinConfidence:40}));labels=result.ModerationLabels;model=result.ModerationModelVersion||null;decision=moderationDecision(labels);}catch(e){console.error('Moderation unavailable',e.name);}
 try{
 if(decision.status!=='blocked')await file(d).save(image,{contentType:'image/jpeg',metadata:{cacheControl:'private, no-store'}});
 await db.runTransaction(async t=>{const [ds,us]=await Promise.all([t.get(ref),t.get(userRef)]);if(!ds.exists||!us.exists||us.data().deleting||ds.data().status!=='processing')fail('failed-precondition','Upload cancelled.');
 t.update(ref,{status:decision.status,available:decision.status==='active',moderation:{confidence:decision.confidence,model,labels:(labels||[]).map(l=>({name:l.Name||'',confidence:l.Confidence??null})),reviewedAt:server()},...(decision.status==='blocked'?{imageUrl:null}:{})});});
 }catch(e){await file(d).delete({ignoreNotFound:true}).catch(()=>{});await ref.update({status:'blocked',available:false,imageUrl:null}).catch(()=>{});throw new HttpsError('internal','Upload failed. Try again later.');}
 return {id:d,status:decision.status};
},{secrets:[awsKey,awsSecret],timeoutSeconds:120,memory:'512MiB'});
async function releaseStale(u){const ur=users.doc(u);await db.runTransaction(async t=>{const us=await t.get(ur);const user=ready(us);if(!user.activeDrift)return;const ref=drifts.doc(user.activeDrift),ds=await t.get(ref),d=data(ds);
 if(!d||d.status!=='active'||d.holder!==u||d.leaseUntil?.toMillis()<=Date.now()){t.update(ur,{activeDrift:null});if(d?.holder===u)t.update(ref,{holder:null,available:d.status==='active',leaseUntil:FieldValue.delete(),randomKey:random()});}});}
export const openIncoming=callable(async r=>{
 const u=uid(r);await releaseStale(u);const ur=users.doc(u),user=ready(await ur.get());
 if(user.activeDrift){const s=await drifts.doc(user.activeDrift).get();if(s.exists&&data(s).status==='active'&&data(s).holder===u){const cs=await users.doc(data(s).creatorId).get();if(cs.exists&&!data(cs).deleting)return {drift:publicDrift(data(s))};await db.runTransaction(async t=>{const [us,ds]=await Promise.all([t.get(ur),t.get(s.ref)]);if(data(us)?.activeDrift===s.id)t.update(ur,{activeDrift:null});if(data(ds)?.holder===u)t.update(s.ref,{holder:null,available:false,leaseUntil:FieldValue.delete()});});}}
 const start=random(),q=drifts.where('status','==','active').where('available','==',true).orderBy('randomKey');
 const candidates=[...(await q.startAt(start).limit(35).get()).docs,...(await q.endBefore(start).limit(35).get()).docs];
 for(const c of candidates){if(data(c).creatorId===u)continue;
 const result=await db.runTransaction(async t=>{const [us,ds,seen]=await Promise.all([t.get(ur),t.get(c.ref),t.get(viewRef(c.id,u))]);const user=ready(us),d=data(ds);if(user.activeDrift)return null;
 if(!d||!d.available||d.status!=='active'||d.creatorId===u||seen.exists)return null;
 const [blocked,reverse,creator]=await Promise.all([t.get(ur.collection('Blocked').doc(d.creatorId)),t.get(users.doc(d.creatorId).collection('Blocked').doc(u)),t.get(users.doc(d.creatorId))]);if(blocked.exists||reverse.exists||!creator.exists||data(creator).deleting)return null;
 t.update(ur,{activeDrift:c.id});t.update(c.ref,{holder:u,available:false,leaseUntil:Timestamp.fromMillis(Date.now()+24*3600000),views:inc(1),countries:FieldValue.arrayUnion(user.country)});
 t.create(viewRef(c.id,u),event(c.id,u,'viewed',user.country,{sequence:(d.views||0)+1}));return publicDrift({...d,views:(d.views||0)+1});});if(result)return {drift:result};}
 const current=data(await ur.get())?.activeDrift;if(current){const s=await drifts.doc(current).get();if(s.exists&&data(s).holder===u&&data(s).status==='active')return {drift:publicDrift(data(s))};}return {drift:null};
});
export const imageBytes=callable(async r=>{const u=uid(r),d=id(r.data?.driftId),s=await drifts.doc(d).get(),v=data(s);ready(await users.doc(u).get());
 if(!v||!((v.creatorId===u&&['active','pending','hidden'].includes(v.status))||(v.status==='active'&&v.holder===u&&v.leaseUntil?.toMillis()>Date.now())||(r.auth.token.moderator===true&&['pending','hidden','active'].includes(v.status))))fail('permission-denied','Image unavailable.');
 const creator=await users.doc(v.creatorId).get();if(!creator.exists||data(creator).deleting)fail('permission-denied','Image unavailable.');const [b]=await file(d).download();return {image:b.toString('base64')};},{memory:'512MiB'});
export const interact=callable(async r=>{
 const u=uid(r),d=id(r.data?.driftId),a=r.data?.action,emoji=r.data?.emoji,reason=r.data?.reason;
 if(!['reacted','forwarded','reported','blocked'].includes(a)||a==='reacted'&&!REACTIONS.includes(emoji)||a==='reported'&&!REASONS.includes(reason))fail('invalid-argument','Invalid interaction.');
 const ur=users.doc(u),ref=drifts.doc(d),er=eventRef(d,u,a);
 return db.runTransaction(async t=>{const [us,ds,existing]=await Promise.all([t.get(ur),t.get(ref),t.get(er)]);const user=ready(us),v=data(ds);if(existing.exists)return {ok:true};if(!v||user.activeDrift!==d||v.holder!==u||v.status!=='active'||v.leaseUntil?.toMillis()<=Date.now())fail('failed-precondition','This Drift is no longer available.');
 let status=v.status,open=v.openReports||0;
 if(a==='reported'){open++;status=reportDecision(open,v.confirmedReports||0);t.create(reports.doc(`${d}_${u}`),{driftId:d,reporterId:u,reason,status:'open',createdAt:server()});}
 if(a==='blocked'||r.data?.block===true)t.set(ur.collection('Blocked').doc(v.creatorId),{createdAt:server(),targetId:v.creatorId});
 t.create(er,event(d,u,a,user.country,a==='reacted'?{emoji}:{}));t.update(ur,{activeDrift:null,trustScore:inc(interactionReward(a))});
 t.update(ref,{status,openReports:open,holder:null,available:status==='active',leaseUntil:FieldValue.delete(),randomKey:random(),...(a==='reacted'?{reactions:inc(1)}:a==='forwarded'?{forwards:inc(1)}:{})});return {ok:true};});
});
export const myDrifts=callable(async r=>{const u=uid(r);ready(await users.doc(u).get());const q=drifts.where('creatorId','==',u).orderBy('createdAt','desc');const cursor=r.data?.after;if(cursor){const s=await drifts.doc(id(cursor)).get();if(!s.exists||data(s).creatorId!==u)fail('invalid-argument','Invalid cursor.');const page=await q.startAfter(s).limit(30).get();return {drifts:page.docs.map(s=>publicDrift(data(s))),next:page.size===30?page.docs.at(-1).id:null};}const page=await q.limit(30).get();return {drifts:page.docs.map(s=>publicDrift(data(s))),next:page.size===30?page.docs.at(-1).id:null};});
export const journey=callable(async r=>{const u=uid(r),d=id(r.data?.driftId);ready(await users.doc(u).get());const s=await drifts.doc(d).get(),v=data(s);if(!v||v.creatorId!==u)fail('permission-denied','Not your Drift.');
 const after=Number(r.data?.after||0);if(!Number.isSafeInteger(after)||after<0)fail('invalid-argument','Invalid page.');const page=await events.where('driftId','==',d).where('action','==','viewed').orderBy('sequence').startAfter(after).limit(250).get();
 return {drift:publicDrift(v),path:page.docs.map(s=>({country:data(s).country,sequence:data(s).sequence})),next:page.size===250?data(page.docs.at(-1)).sequence:null};});
export const moderationQueue=callable(async r=>{admin(r);const [s,flagged]=await Promise.all([drifts.where('status','in',['pending','hidden']).limit(100).get(),reports.where('status','==','open').limit(100).get()]);const items=new Map(s.docs.map(d=>[d.id,data(d)]));for(const d of new Set(flagged.docs.map(r=>data(r).driftId))){if(items.has(d))continue;const ds=await drifts.doc(d).get();if(ds.exists&&data(ds).status==='active')items.set(d,data(ds));}return {items:[...items.values()].map(d=>({...publicDrift(d),moderation:d.moderation||null}))};});
export const reviewUpload=callable(async r=>{admin(r);const d=id(r.data?.driftId),approve=r.data?.approve;if(typeof approve!=='boolean')fail('invalid-argument','Approval required.');const ref=drifts.doc(d);await db.runTransaction(async t=>{const s=await t.get(ref);if(!s.exists||data(s).status!=='pending')fail('failed-precondition','Not pending.');t.update(ref,{status:approve?'active':'blocked',available:approve,reviewedAt:server(),...(approve?{}:{imageUrl:null,cleanupDone:false})});});if(!approve)await file(d).delete({ignoreNotFound:true});return {ok:true};});
export const listReports=callable(async r=>{admin(r);const d=id(r.data?.driftId);const s=await reports.where('driftId','==',d).where('status','==','open').limit(100).get();return {reports:s.docs.map(s=>({id:s.id,reason:data(s).reason}))};});
// Independent human reviewer reports can accumulate after automatic hiding, without redistributing hidden content.
export const moderatorReport=callable(async r=>{admin(r);const u=uid(r),d=id(r.data?.driftId),reason=r.data?.reason;if(!REASONS.includes(reason))fail('invalid-argument','Invalid reason.');const ref=drifts.doc(d),rr=reports.doc(`${d}_${u}`);
 return db.runTransaction(async t=>{const [ds,rs]=await Promise.all([t.get(ref),t.get(rr)]);const v=data(ds);if(!v||v.status!=='hidden'||v.creatorId===u)fail('failed-precondition','Only independently review hidden content.');if(rs.exists)fail('already-exists','You have already reported this Drift.');t.create(rr,{driftId:d,reporterId:u,reason,status:'open',moderatorReport:true,createdAt:server()});t.update(ref,{openReports:inc(1)});return {ok:true};});});
export const reviewReport=callable(async r=>{admin(r);const report=id(r.data?.reportId),confirm=r.data?.confirm;if(typeof confirm!=='boolean')fail('invalid-argument','Decision required.');const rr=reports.doc(report);
 const result=await db.runTransaction(async t=>{const rs=await t.get(rr);if(!rs.exists)fail('not-found','Report not found.');const rp=data(rs);if(rp.reporterId===uid(r))fail('permission-denied','Another moderator must review your report.');const dr=drifts.doc(rp.driftId),ds=await t.get(dr),v=data(ds);if(!v||rp.status!=='open')return {deleted:false};
 const creator=users.doc(v.creatorId),cs=await t.get(creator);const open=Math.max(0,(v.openReports||0)-1),confirmed=(v.confirmedReports||0)+(confirm?1:0);
 const status=['deleted','blocked'].includes(v.status)?v.status:reportDecision(open,confirmed);const deleted=status==='deleted'&&v.status!=='deleted';
 t.update(rr,{status:confirm?'confirmed':'dismissed',reviewedAt:server()});t.update(dr,{status,openReports:open,confirmedReports:confirmed,available:status==='active'&&!v.holder,...(deleted?{imageUrl:null,holder:null,cleanupDone:false}: {})});if(deleted&&cs.exists)t.update(creator,{trustScore:inc(-10)});return {deleted,id:rp.driftId};});if(result.deleted)await file(result.id).delete({ignoreNotFound:true});return {ok:true};});
export const deleteMyDrift=callable(async r=>{const u=uid(r),d=id(r.data?.driftId),ref=drifts.doc(d);await db.runTransaction(async t=>{const s=await t.get(ref);if(!s.exists||data(s).creatorId!==u)fail('permission-denied','Not your Drift.');t.update(ref,{status:'deleted',available:false,holder:null,imageUrl:null,cleanupDone:false});});await file(d).delete({ignoreNotFound:true});return {ok:true};});
export const deleteAccount=callable(async r=>{const u=uid(r);await db.runTransaction(async t=>{const s=await t.get(users.doc(u));if(s.exists)t.update(s.ref,{deleting:true});t.set(db.collection('DeletionJobs').doc(u),{createdAt:server()});});return {ok:true};});
export const maintenance=onSchedule({region,schedule:'every 15 minutes',timeoutSeconds:300,memory:'512MiB'},async()=>{
 const expired=await drifts.where('available','==',false).where('leaseUntil','<=',now()).limit(200).get();for(const ds of expired.docs)await db.runTransaction(async t=>{const s=await t.get(ds.ref),d=data(s);if(!d?.holder||d.leaseUntil?.toMillis()>Date.now())return;const ur=users.doc(d.holder),us=await t.get(ur);if(us.exists&&data(us).activeDrift===ds.id)t.update(ur,{activeDrift:null});t.update(ds.ref,{holder:null,leaseUntil:FieldValue.delete(),available:d.status==='active',randomKey:random()});});
 const removed=await drifts.where('status','in',['deleted','blocked']).where('cleanupDone','==',false).limit(100).get();for(const ds of removed.docs){await file(ds.id).delete({ignoreNotFound:true});await ds.ref.update({cleanupDone:true});}
 const stale=await drifts.where('status','==','processing').limit(200).get();for(const s of stale.docs)if(Date.now()-(data(s).createdAt?.toMillis()||Date.now())>600000){await s.ref.update({status:'blocked',imageUrl:null});await file(s.id).delete({ignoreNotFound:true});}
 for(const job of (await db.collection('DeletionJobs').limit(10).get()).docs){const u=job.id;
  for(const s of (await drifts.where('creatorId','==',u).limit(100).get()).docs){await s.ref.update({status:'deleted',available:false,holder:null,imageUrl:null,cleanupDone:false});await file(s.id).delete({ignoreNotFound:true});for(const col of [events,reports]){for(const e of (await col.where('driftId','==',s.id).limit(400).get()).docs)await e.ref.delete();if(!(await col.where('driftId','==',s.id).limit(1).get()).empty)continue;}if((await events.where('driftId','==',s.id).limit(1).get()).empty&&(await reports.where('driftId','==',s.id).limit(1).get()).empty)await s.ref.delete();}
  // Keep anonymized aggregate journey counts; remove identifying actor fields from events.
  for(const e of (await events.where('userId','==',u).limit(400).get()).docs){const anon=events.doc();const copy={...data(e),userId:null};const batch=db.batch();batch.set(anon,copy);batch.delete(e.ref);await batch.commit();}
  for(const e of (await reports.where('reporterId','==',u).limit(400).get()).docs){const anon=reports.doc();const batch=db.batch();batch.set(anon,{...data(e),reporterId:null});batch.delete(e.ref);await batch.commit();}
  if(!(await drifts.where('creatorId','==',u).limit(1).get()).empty||!(await events.where('userId','==',u).limit(1).get()).empty||!(await reports.where('reporterId','==',u).limit(1).get()).empty)continue;
  for(const b of (await db.collectionGroup('Blocked').where('targetId','==',u).limit(400).get()).docs)await b.ref.delete();if(!(await db.collectionGroup('Blocked').where('targetId','==',u).limit(1).get()).empty)continue;
  await db.recursiveDelete(users.doc(u));await getAuth().deleteUser(u).catch(e=>{if(e.code!=='auth/user-not-found')throw e;});await job.ref.delete();
 }
});
