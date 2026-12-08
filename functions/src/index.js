import {initializeApp} from 'firebase-admin/app';
import {getFirestore, FieldValue, Timestamp} from 'firebase-admin/firestore';
import {getStorage} from 'firebase-admin/storage';
import {getAuth} from 'firebase-admin/auth';
import {getMessaging} from 'firebase-admin/messaging';
import {onDocumentCreated} from 'firebase-functions/v2/firestore';
import {DAY,dailyQuest,journeyProgress,passport,lastActivity,isStranded,visited,activeSpan,activeSince,millis,pauseJourney,resumeJourneyClock} from './journeys.js';
import {onCall,HttpsError} from 'firebase-functions/v2/https';
import {onSchedule} from 'firebase-functions/v2/scheduler';
import {defineSecret} from 'firebase-functions/params';
import {RekognitionClient,DetectModerationLabelsCommand} from '@aws-sdk/client-rekognition';
import sharp from 'sharp';
import {randomUUID,randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {REACTIONS,EMOJIS,REASONS,moderationDecision,reportDecision,interactionReward} from './policy.js';
const project=process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT||JSON.parse(process.env.FIREBASE_CONFIG||'{}').projectId;
const localDemo=project==='demo-ripple';
if(process.env.FUNCTIONS_EMULATOR==='true'&&!localDemo)throw Error('Use only demo-ripple for local testing.');
if(localDemo)initializeApp({projectId:'demo-ripple',storageBucket:'demo-ripple.appspot.com'});else initializeApp();
const db=getFirestore(), bucket=getStorage().bucket(), region='europe-west1';
function assertLocalServices(){if(localDemo&&(!process.env.FIRESTORE_EMULATOR_HOST||!process.env.FIREBASE_AUTH_EMULATOR_HOST||!process.env.FIREBASE_STORAGE_EMULATOR_HOST))throw Error('Start all four Ripple emulators; no live fallback.');}
const awsKey=defineSecret('AWS_ACCESS_KEY_ID'), awsSecret=defineSecret('AWS_SECRET_ACCESS_KEY');
const countries=new Set(JSON.parse(readFileSync(new URL('./countries.json',import.meta.url))));
const users=db.collection('Users'), drifts=db.collection('Drifts'), events=db.collection('DriftEvents'), reports=db.collection('Reports');
const now=()=>Timestamp.now(), inc=FieldValue.increment, server=FieldValue.serverTimestamp;
const random=()=>randomInt(0, 1000000000)/1000000000;
const fail=(code,msg)=>{throw new HttpsError(code,msg);};
const uid=r=>r.auth?.uid || fail('unauthenticated','Sign in first.');
const id=v=>typeof v==='string' && /^[a-zA-Z0-9_-]{1,240}$/.test(v)?v:fail('invalid-argument','Invalid ID.');
const admin=r=>{uid(r);if(r.auth.token.moderator!==true)fail('permission-denied','Moderator access required.');};
const callable=(fn,extra={})=>onCall({region,enforceAppCheck:process.env.FUNCTIONS_EMULATOR!=='true',maxInstances:20,...extra},r=>{assertLocalServices();return fn(r);});
const viewRef=(d,u)=>events.doc(`${d}_${u}_viewed`);
const eventRef=(d,u,a)=>events.doc(`${d}_${u}_${a}`);
const file=d=>bucket.file(`drifts/${d}.jpg`);
const data=s=>s.data();
function ready(s){if(!s.exists||s.data().deleting||!s.data().acceptedAt)fail('failed-precondition','Complete onboarding first.');return s.data();}
function publicDrift(d){return {id:d.id,emoji:d.emoji||'',country:d.creatorCountry,status:d.status,views:d.views||0,reactions:d.reactions||0,forwards:d.forwards||0,countries:d.countries||[],createdAt:millis(d.createdAt),...passport(d)};}
// Discovery writes are part of the same transaction as the journey event.
function applyJourney(t,ref,d,action,country,at,sequence){const {patch,notices}=journeyProgress(d,{action,country,at});const creator=users.doc(d.creatorId);if(notices.length)t.set(creator.collection('Discoveries').doc(ref.id+'_'+action+'_'+sequence),{driftId:ref.id,notices,createdAt:at,read:false});if(action==='viewed')t.update(creator,{reachedCountries:FieldValue.arrayUnion(country)});return patch;}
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
 const questId=r.data?.questId, today=dailyQuest();
 const ref=drifts.doc(d), userRef=users.doc(u);
 const reserve=await db.runTransaction(async t=>{const [us,ds]=await Promise.all([t.get(userRef),t.get(ref)]);const user=ready(us);
 if(ds.exists){if(ds.data().creatorId!==u)fail('already-exists','Request already used.');return {existing:true,status:ds.data().status};}
 if(questId!=null&&questId!==today.id)fail('failed-precondition','Today’s challenge has changed. Open the new quest.');
 const day=new Date().toISOString().slice(0,10), count=user.sendDay===day?(user.sendCount||0):0;
 if(count>=15||Date.now()-(user.lastSend?.toMillis()||0)<30000)fail('resource-exhausted','Please wait before sending another Drift.');
 t.update(userRef,{sendDay:day,sendCount:count+1,lastSend:server()});
 t.create(ref,{id:d,creatorId:u,creatorCountry:user.country,imageUrl:`gs://${bucket.name}/drifts/${d}.jpg`,emoji,createdAt:server(),status:'processing',available:false,randomKey:random(),views:0,reactions:0,forwards:0,countries:[user.country],journeySchemaVersion:1,visitedCountries:[],achievements:[],discoveryKeys:[],lastCountry:user.country,lastActivityAt:Date.now(),stranded:false,activatedAt:null,activeRunSince:null,activeAccumulatedMs:0,nextAgeAt:null,quest:questId?today:null,openReports:0,confirmedReports:0,holder:null});return {existing:false};});
 if(reserve.existing)return {id:d,status:reserve.status};
 let image;
 try{image=await sharp(Buffer.from(encoded,'base64'),{limitInputPixels:24000000}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer();if(image.length>2000000)throw Error('Large image');}catch{await ref.update({status:'blocked',imageUrl:null});fail('invalid-argument','Invalid image.');}
 let decision={status:'pending',confidence:null},labels=[],model=null;
 if(!localDemo)try{const client=new RekognitionClient({region:'eu-west-1',credentials:{accessKeyId:awsKey.value(),secretAccessKey:awsSecret.value()}});
 const result=await client.send(new DetectModerationLabelsCommand({Image:{Bytes:image},MinConfidence:40}));labels=result.ModerationLabels;model=result.ModerationModelVersion||null;decision=moderationDecision(labels);}catch(e){console.error('Moderation unavailable',e.name);}
 try{
 if(decision.status!=='blocked')await file(d).save(image,{contentType:'image/jpeg',metadata:{cacheControl:'private, no-store'}});
 await db.runTransaction(async t=>{const [ds,us]=await Promise.all([t.get(ref),t.get(userRef)]);if(!ds.exists||!us.exists||us.data().deleting||ds.data().status!=='processing')fail('failed-precondition','Upload cancelled.');
 t.update(ref,{status:decision.status,available:decision.status==='active',...(decision.status==='active'?{activatedAt:Date.now(),activeRunSince:Date.now(),activeAccumulatedMs:0,lastActivityAt:Date.now(),nextAgeAt:Date.now()+14*DAY}:{}),moderation:{confidence:decision.confidence,model,labels:(labels||[]).map(l=>({name:l.Name||'',confidence:l.Confidence??null})),reviewedAt:server()},...(decision.status==='blocked'?{imageUrl:null}:{})});});
 }catch(e){await file(d).delete({ignoreNotFound:true}).catch(()=>{});await ref.update({status:'blocked',available:false,imageUrl:null}).catch(()=>{});throw new HttpsError('internal','Upload failed. Try again later.');}
 return {id:d,status:decision.status};
},{secrets:localDemo?[]:[awsKey,awsSecret],timeoutSeconds:120,memory:'512MiB'});
async function releaseStale(u){const ur=users.doc(u);await db.runTransaction(async t=>{const us=await t.get(ur);const user=ready(us);if(!user.activeDrift)return;const ref=drifts.doc(user.activeDrift),ds=await t.get(ref),d=data(ds);
 if(!d||d.status!=='active'||d.holder!==u||d.leaseUntil?.toMillis()<=Date.now()){t.update(ur,{activeDrift:null});if(d?.holder===u)t.update(ref,{holder:null,available:d.status==='active'&&!d.stranded,leaseUntil:FieldValue.delete(),randomKey:random()});}});}
// Both regular delivery and rescue use the same transaction, lease and safety checks.
async function claimIncoming(u,ref,rescue){
 const ur=users.doc(u);
 return db.runTransaction(async t=>{
 const [us,ds,seen]=await Promise.all([t.get(ur),t.get(ref),t.get(viewRef(ref.id,u))]);const user=ready(us),d=data(ds);
 if(user.activeDrift||!d||d.status!=='active'||d.creatorId===u||seen.exists||d.holder)return null;
 const at=Date.now(), stranded=!!d.stranded||(d.lastActivityAt!=null&&isStranded(d,at));
 if(!rescue){if(!d.available)return null;if(stranded){t.update(ref,{...pauseJourney(d,at),stranded:true,available:false});return null;}}
 else if(!stranded||!d.stranded)return null;
 const [blocked,reverse,creator]=await Promise.all([t.get(ur.collection('Blocked').doc(d.creatorId)),t.get(users.doc(d.creatorId).collection('Blocked').doc(u)),t.get(users.doc(d.creatorId))]);if(blocked.exists||reverse.exists||!creator.exists||data(creator).deleting)return null;
 const sequence=(d.views||0)+1;
 const patch=applyJourney(t,ref,d,'viewed',user.country,at,sequence);
 t.update(ur,{activeDrift:ref.id});
 t.update(ref,{...patch,holder:u,available:false,leaseUntil:Timestamp.fromMillis(at+24*3600000),views:inc(1)});
 t.create(viewRef(ref.id,u),event(ref.id,u,'viewed',user.country,{sequence}));
 if(rescue)t.create(eventRef(ref.id,u,'rescued'),event(ref.id,u,'rescued',user.country,{sequence}));
 return publicDrift({...d,...patch,views:sequence});
 });
}
export const openIncoming=callable(async r=>{
 const u=uid(r);await releaseStale(u);const ur=users.doc(u),user=ready(await ur.get());
 if(user.activeDrift){const s=await drifts.doc(user.activeDrift).get();if(s.exists&&data(s).status==='active'&&data(s).holder===u){const cs=await users.doc(data(s).creatorId).get();if(cs.exists&&!data(cs).deleting)return {drift:publicDrift(data(s))};await db.runTransaction(async t=>{const [us,ds]=await Promise.all([t.get(ur),t.get(s.ref)]);if(data(us)?.activeDrift===s.id)t.update(ur,{activeDrift:null});if(data(ds)?.holder===u)t.update(s.ref,{holder:null,available:false,leaseUntil:FieldValue.delete()});});}}
 const start=random(),q=drifts.where('status','==','active').where('available','==',true).orderBy('randomKey');
 const candidates=[...(await q.startAt(start).limit(35).get()).docs,...(await q.endBefore(start).limit(35).get()).docs];
 for(const c of candidates){if(data(c).creatorId===u)continue;const result=await claimIncoming(u,c.ref,false);if(result)return {drift:result};}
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
 const patch=['reacted','forwarded'].includes(a)?applyJourney(t,ref,v,a,user.country,Date.now(),v.views||0):status==='hidden'?pauseJourney(v):{};
 t.update(ref,{...patch,status,openReports:open,holder:null,available:status==='active'&&!v.stranded,leaseUntil:FieldValue.delete(),randomKey:random(),...(a==='reacted'?{reactions:inc(1)}:a==='forwarded'?{forwards:inc(1)}:{})});return {ok:true};});
});
export const myDrifts=callable(async r=>{const u=uid(r);ready(await users.doc(u).get());const q=drifts.where('creatorId','==',u).orderBy('createdAt','desc');const cursor=r.data?.after;if(cursor){const s=await drifts.doc(id(cursor)).get();if(!s.exists||data(s).creatorId!==u)fail('invalid-argument','Invalid cursor.');const page=await q.startAfter(s).limit(30).get();return {drifts:page.docs.map(s=>publicDrift(data(s))),next:page.size===30?page.docs.at(-1).id:null};}const page=await q.limit(30).get();return {drifts:page.docs.map(s=>publicDrift(data(s))),next:page.size===30?page.docs.at(-1).id:null};});
export const journey=callable(async r=>{const u=uid(r),d=id(r.data?.driftId);ready(await users.doc(u).get());const s=await drifts.doc(d).get(),v=data(s);if(!v||v.creatorId!==u)fail('permission-denied','Not your Drift.');
 const after=Number(r.data?.after||0);if(!Number.isSafeInteger(after)||after<0)fail('invalid-argument','Invalid page.');const page=await events.where('driftId','==',d).where('action','==','viewed').orderBy('sequence').startAfter(after).limit(250).get();
 return {drift:publicDrift(v),path:page.docs.map(s=>({country:data(s).country,sequence:data(s).sequence})),next:page.size===250?data(page.docs.at(-1)).sequence:null};});
export const moderationQueue=callable(async r=>{admin(r);const [s,flagged]=await Promise.all([drifts.where('status','in',['pending','hidden']).limit(100).get(),reports.where('status','==','open').limit(100).get()]);const items=new Map(s.docs.map(d=>[d.id,data(d)]));for(const d of new Set(flagged.docs.map(r=>data(r).driftId))){if(items.has(d))continue;const ds=await drifts.doc(d).get();if(ds.exists&&data(ds).status==='active')items.set(d,data(ds));}return {items:[...items.values()].map(d=>({...publicDrift(d),moderation:d.moderation||null}))};});
export const reviewUpload=callable(async r=>{admin(r);const d=id(r.data?.driftId),approve=r.data?.approve;if(typeof approve!=='boolean')fail('invalid-argument','Approval required.');const ref=drifts.doc(d);await db.runTransaction(async t=>{const s=await t.get(ref);if(!s.exists||data(s).status!=='pending')fail('failed-precondition','Not pending.');t.update(ref,{status:approve?'active':'blocked',available:approve,reviewedAt:server(),...(approve?{activatedAt:Date.now(),activeRunSince:Date.now(),activeAccumulatedMs:0,lastActivityAt:Date.now(),nextAgeAt:Date.now()+14*DAY,stranded:false}:{imageUrl:null,cleanupDone:false})});});if(!approve)await file(d).delete({ignoreNotFound:true});return {ok:true};});
export const listReports=callable(async r=>{admin(r);const d=id(r.data?.driftId);const s=await reports.where('driftId','==',d).where('status','==','open').limit(100).get();return {reports:s.docs.map(s=>({id:s.id,reason:data(s).reason}))};});
// Independent human reviewer reports can accumulate after automatic hiding, without redistributing hidden content.
export const moderatorReport=callable(async r=>{admin(r);const u=uid(r),d=id(r.data?.driftId),reason=r.data?.reason;if(!REASONS.includes(reason))fail('invalid-argument','Invalid reason.');const ref=drifts.doc(d),rr=reports.doc(`${d}_${u}`);
 return db.runTransaction(async t=>{const [ds,rs]=await Promise.all([t.get(ref),t.get(rr)]);const v=data(ds);if(!v||v.status!=='hidden'||v.creatorId===u)fail('failed-precondition','Only independently review hidden content.');if(rs.exists)fail('already-exists','You have already reported this Drift.');t.create(rr,{driftId:d,reporterId:u,reason,status:'open',moderatorReport:true,createdAt:server()});t.update(ref,{openReports:inc(1)});return {ok:true};});});
export const reviewReport=callable(async r=>{admin(r);const report=id(r.data?.reportId),confirm=r.data?.confirm;if(typeof confirm!=='boolean')fail('invalid-argument','Decision required.');const rr=reports.doc(report);
 const result=await db.runTransaction(async t=>{const rs=await t.get(rr);if(!rs.exists)fail('not-found','Report not found.');const rp=data(rs);if(rp.reporterId===uid(r))fail('permission-denied','Another moderator must review your report.');const dr=drifts.doc(rp.driftId),ds=await t.get(dr),v=data(ds);if(!v||rp.status!=='open')return {deleted:false};
 const creator=users.doc(v.creatorId),cs=await t.get(creator);const open=Math.max(0,(v.openReports||0)-1),confirmed=(v.confirmedReports||0)+(confirm?1:0);
 const status=['deleted','blocked'].includes(v.status)?v.status:reportDecision(open,confirmed);const deleted=status==='deleted'&&v.status!=='deleted';
 t.update(rr,{status:confirm?'confirmed':'dismissed',reviewedAt:server()});const restored=status==='active'&&v.status==='hidden', stranded=restored&&(v.stranded||Date.now()-lastActivity(v)>=7*DAY);const clock=restored?(stranded?{...pauseJourney(v),stranded:true}:resumeJourneyClock(v)):status==='hidden'&&v.status==='active'?pauseJourney(v):{};
 t.update(dr,{...clock,status,openReports:open,confirmedReports:confirmed,available:status==='active'&&!v.holder&&!v.stranded&&!stranded,...(deleted?{imageUrl:null,holder:null,cleanupDone:false}: {})});if(deleted&&cs.exists)t.update(creator,{trustScore:inc(-10)});return {deleted,id:rp.driftId};});if(result.deleted)await file(result.id).delete({ignoreNotFound:true});return {ok:true};});
export const deleteMyDrift=callable(async r=>{const u=uid(r),d=id(r.data?.driftId),ref=drifts.doc(d);await db.runTransaction(async t=>{const s=await t.get(ref);if(!s.exists||data(s).creatorId!==u)fail('permission-denied','Not your Drift.');t.update(ref,{status:'deleted',available:false,holder:null,imageUrl:null,cleanupDone:false});});await file(d).delete({ignoreNotFound:true});return {ok:true};});
export const deleteAccount=callable(async r=>{const u=uid(r);await db.runTransaction(async t=>{const s=await t.get(users.doc(u));if(s.exists)t.update(s.ref,{deleting:true});t.set(db.collection('DeletionJobs').doc(u),{createdAt:server()});});return {ok:true};});
export const maintenance=onSchedule({region,schedule:'every 15 minutes',timeoutSeconds:300,memory:'512MiB'},async()=>{
 assertLocalServices();
 const expired=await drifts.where('available','==',false).where('leaseUntil','<=',now()).limit(200).get();for(const ds of expired.docs)await db.runTransaction(async t=>{const s=await t.get(ds.ref),d=data(s);if(!d?.holder||d.leaseUntil?.toMillis()>Date.now())return;const ur=users.doc(d.holder),us=await t.get(ur);if(us.exists&&data(us).activeDrift===ds.id)t.update(ur,{activeDrift:null});t.update(ds.ref,{holder:null,leaseUntil:FieldValue.delete(),available:d.status==='active'&&!d.stranded,randomKey:random()});});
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

export const dailyChallenge=callable(async r=>{const u=uid(r);ready(await users.doc(u).get());const unread=await users.doc(u).collection('Discoveries').where('read','==',false).count().get();return {quest:dailyQuest(),serverNow:Date.now(),unread:unread.data().count};});
// Owner-only chronological story. Firestore cursor validated against the same Ripple.
const storyActions=['viewed','reacted','forwarded','rescued'];
export const rippleTimeline=callable(async r=>{
 const u=uid(r),d=id(r.data?.driftId);ready(await users.doc(u).get());const ds=await drifts.doc(d).get(),v=data(ds);if(!v||v.creatorId!==u)fail('permission-denied','Not your Ripple.');
 let q=events.where('driftId','==',d).where('action','in',storyActions).orderBy('timestamp','asc');
 if(r.data?.after){const c=await events.doc(id(r.data.after)).get();if(!c.exists||data(c).driftId!==d||!storyActions.includes(data(c).action))fail('invalid-argument','Invalid timeline cursor.');q=q.startAfter(c);}
 const p=await q.limit(100).get();
 const rows=p.docs.map(s=>{const e=data(s);return {action:e.action,country:e.country,timestamp:millis(e.timestamp),...(e.action==='reacted'?{emoji:e.emoji}: {})};});
 if(!r.data?.after)rows.unshift({action:'created',country:v.creatorCountry,timestamp:millis(v.createdAt)});
 return {drift:publicDrift(v),events:rows,next:p.size===100?p.docs.at(-1).id:null};
});
// Private country collection and analytics. Explicit pagination rather than silent truncation.
export const journeyStats=callable(async r=>{
 const u=uid(r),user=ready(await users.doc(u).get());let q=drifts.where('creatorId','==',u).orderBy('createdAt','desc');
 const after=r.data?.after;if(after){const c=await drifts.doc(id(after)).get();if(!c.exists||data(c).creatorId!==u)fail('invalid-argument','Invalid statistics cursor.');q=q.startAfter(c);}
 const p=await q.limit(100).get(),items=p.docs.map(s=>data(s)).filter(d=>!['blocked','processing'].includes(d.status)).map(d=>({id:d.id,country:d.creatorCountry,countries:d.countries||[],visitedCountries:visited(d),views:d.views||0,reactions:d.reactions||0,activeMs:activeSpan(d),status:d.status}));
 if(after)return {items,next:p.size===100?p.docs.at(-1).id:null};
 const [received,rescued]=await Promise.all([events.where('userId','==',u).where('action','==','viewed').count().get(),events.where('userId','==',u).where('action','==','rescued').count().get()]);
 return {items,next:p.size===100?p.docs.at(-1).id:null,received:received.data().count,rescued:rescued.data().count,countries:user.reachedCountries||[]};
});
// No photo or creator ID is shown for an unclaimed rescue.
export const findRescue=callable(async r=>{
 const u=uid(r);await releaseStale(u);const ur=users.doc(u),user=ready(await ur.get());
 if(user.activeDrift)return {rescue:null,hasIncoming:true};
 const skip=r.data?.skip??[];if(!Array.isArray(skip)||skip.length>100)fail('invalid-argument','Invalid skip list.');const excluded=new Set(skip.map(id));
 const p=await drifts.where('status','==','active').where('stranded','==',true).orderBy('lastActivityAt').limit(150).get();
 for(const ds of p.docs){const d=data(ds);if(excluded.has(ds.id)||d.holder||d.creatorId===u||!isStranded(d))continue;
 const [seen,blocked,reverse,creator]=await Promise.all([viewRef(ds.id,u).get(),ur.collection('Blocked').doc(d.creatorId).get(),users.doc(d.creatorId).collection('Blocked').doc(u).get(),users.doc(d.creatorId).get()]);
 if(!seen.exists&&!blocked.exists&&!reverse.exists&&creator.exists&&!data(creator).deleting)return {rescue:{id:ds.id,country:d.lastCountry||d.creatorCountry,days:Math.floor((Date.now()-lastActivity(d))/DAY)}};
 }return {rescue:null,hasIncoming:false};
});
export const rescueRipple=callable(async r=>{
 const u=uid(r),d=id(r.data?.driftId);await releaseStale(u);const user=ready(await users.doc(u).get());
 if(user.activeDrift===d){const ds=await drifts.doc(d).get();if(data(ds)?.holder===u&&data(ds)?.status==='active')return {ok:true};}
 if(user.activeDrift)fail('failed-precondition','Finish your incoming Ripple first.');
 const result=await claimIncoming(u,drifts.doc(d),true);if(!result)fail('failed-precondition','This Ripple is no longer available to rescue.');return {ok:true};
});
export const discoveries=callable(async r=>{
 const u=uid(r),user=ready(await users.doc(u).get()),col=users.doc(u).collection('Discoveries');let q=col.orderBy('createdAt','desc');
 if(r.data?.after){const c=await col.doc(id(r.data.after)).get();if(!c.exists)fail('invalid-argument','Invalid discovery cursor.');q=q.startAfter(c);}
 const [p,count]=await Promise.all([q.limit(40).get(),col.where('read','==',false).count().get()]);
 return {items:p.docs.map(s=>({id:s.id,...data(s)})),next:p.size===40?p.docs.at(-1).id:null,unread:count.data().count,pushEnabled:!!user.discoveryPushToken};
});
export const readDiscoveries=callable(async r=>{
 const u=uid(r);ready(await users.doc(u).get());const ids=r.data?.ids;if(!Array.isArray(ids)||ids.length>40)fail('invalid-argument','Invalid discovery IDs.');
 const col=users.doc(u).collection('Discoveries'),batch=db.batch();for(const key of new Set(ids.map(id))){const doc=col.doc(key);if((await doc.get()).exists)batch.update(doc,{read:true});}await batch.commit();return {ok:true};
});
export const discoveryPush=callable(async r=>{
 const u=uid(r),token=r.data?.token;ready(await users.doc(u).get());if(token!==null&&(typeof token!=='string'||token.length<20||token.length>4096))fail('invalid-argument','Invalid messaging token.');
 await users.doc(u).update({discoveryPushToken:token});return {ok:true};
});
export const notifyDiscovery=onDocumentCreated({region,document:'Users/{uid}/Discoveries/{noticeId}'},async e=>{
 if(localDemo)return;
 const user=await users.doc(e.params.uid).get(),v=data(user);if(!v||v.deleting||!v.discoveryPushToken)return;const d=e.data?.data();if(!d)return;
 try{await getMessaging().send({token:v.discoveryPushToken,notification:{title:'A new Ripple discovery',body:'A moment you sent has a new journey milestone.'},android:{notification:{tag:d.driftId,sound:'default'}},data:{type:'discovery',driftId:d.driftId}});}
 catch(err){if(['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(err.code)){await db.runTransaction(async t=>{const fresh=await t.get(user.ref);if(data(fresh)?.discoveryPushToken===v.discoveryPushToken)t.update(user.ref,{discoveryPushToken:null});});}else console.error('Discovery push failed',err.code);}
});
// Scheduled ageing and stranded marking. Both re-check the fresh document transactionally.
export const journeyMaintenance=onSchedule({region,schedule:'every 15 minutes',timeoutSeconds:300,memory:'512MiB'},async()=>{
 assertLocalServices();
 const at=Date.now();
 const stranded=await drifts.where('status','==','active').where('stranded','==',false).where('available','==',true).where('lastActivityAt','<=',at-7*DAY).limit(200).get();
 for(const doc of stranded.docs)await db.runTransaction(async t=>{const fresh=await t.get(doc.ref),d=data(fresh);if(d?.status==='active'&&d.available&&!d.holder&&isStranded(d,at))t.update(doc.ref,{...pauseJourney(d,at),stranded:true,available:false});});
 const ageing=await drifts.where('status','==','active').where('nextAgeAt','>',0).where('nextAgeAt','<=',at).limit(200).get();
 for(const doc of ageing.docs)await db.runTransaction(async t=>{const fresh=await t.get(doc.ref),d=data(fresh);if(!d||d.status!=='active'||!d.nextAgeAt||d.nextAgeAt>at)return;const creator=await t.get(users.doc(d.creatorId));if(!creator.exists||data(creator).deleting){t.update(doc.ref,{nextAgeAt:null});return;}const due=d.nextAgeAt;const patch=applyJourney(t,doc.ref,d,'clock',null,at,due);t.update(doc.ref,patch);});
 // Incremental migration of existing 1.0 documents; only missing records are touched.
 const state=db.collection('Internal').doc('journeyV11'),cursor=await state.get();if(data(cursor)?.done)return;
 let q=drifts.orderBy('__name__').limit(50);if(data(cursor)?.after)q=q.startAfter(data(cursor).after);
 const page=await q.get();
 for(const doc of page.docs){const old=data(doc);if(old.journeySchemaVersion===1)continue;
 const [last,home]=await Promise.all([events.where('driftId','==',doc.id).where('action','in',['viewed','reacted','forwarded']).orderBy('timestamp','desc').limit(1).get(),events.where('driftId','==',doc.id).where('action','==','viewed').where('country','==',old.creatorCountry).limit(1).get()]);
 await db.runTransaction(async t=>{const current=await t.get(doc.ref),d=data(current);if(!d||d.journeySchemaVersion===1)return;const creator=await t.get(users.doc(d.creatorId));const rec=last.empty?null:data(last.docs[0]),atLast=millis(d.lastActivityAt)||millis(rec?.timestamp)||millis(d.createdAt)||at,activeAt=millis(d.activatedAt)||millis(d.reviewedAt)||millis(d.createdAt)||at;
 const recipients=[...new Set([...(d.visitedCountries||[]),...(d.countries||[]).filter(c=>c!==d.creatorCountry),...(!home.empty?[d.creatorCountry]:[])])];
 const migrated={...d,visitedCountries:recipients,lastActivityAt:atLast,lastCountry:d.lastCountry||rec?.country||d.creatorCountry,activatedAt:d.status==='active'?activeAt:null,stranded:d.status==='active'&&at-atLast>=7*DAY};
 const {patch}=journeyProgress(migrated,{at});t.update(doc.ref,{journeySchemaVersion:1,...patch,...(migrated.stranded?pauseJourney(migrated,at):{}),lastActivityAt:atLast,lastCountry:migrated.lastCountry,activatedAt:migrated.activatedAt,stranded:migrated.stranded,...(migrated.stranded&&!d.holder?{available:false}: {})});if(creator.exists&&!data(creator).deleting&&recipients.length)t.update(creator.ref,{reachedCountries:FieldValue.arrayUnion(...recipients)});});}
 await state.set({done:page.size<50,after:page.docs.at(-1)?.id||data(cursor)?.after||null});
});
