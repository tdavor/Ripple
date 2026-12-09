// Deliberately bounded closed beta. No client table permissions.
import {dailyQuest,journeyProgress,passport,activeSpan,DAY,isStranded,pauseJourney} from './journeys.js';
import {localDecision,policyFor,validPolicy} from './moderation.js';
import {creditQuest,questStats} from './quests.js';
import {KINDS,notificationPreferences,setPreference,prepareNotifications,acknowledgeNotifications} from './notifications.js';
import {REACTIONS,EMOJIS,REASONS} from './policy.js';
import {randomUUID,randomInt,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
const countries=new Set(JSON.parse(readFileSync(new URL('./countries.json',import.meta.url))));
export const LIMITS=Object.freeze({users:100,photos:1000,dailyUploads:3,intervalMs:30000,metadataBytes:2097152});
export class ApiError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const assert=(ok,message,status)=>{if(!ok)throw new ApiError(message,status);};
const own=(s,u,id)=>{const d=s.drifts[id];assert(d&&d.creatorId===u,'Not your Ripple',403);return d;};
const publicDrift=d=>({id:d.id,emoji:d.emoji,country:d.creatorCountry,status:d.status,views:d.views,reactions:d.reactions,forwards:d.forwards,countries:d.countries,createdAt:d.createdAt,...passport(d)});
export const initialState=()=>({users:{},drifts:{},notices:{},garbage:[],deletedAccounts:[]});
export const fileId=(u,k)=>createHash('sha256').update(u+':'+k).digest('hex').slice(0,32);
function addEvent(s,d,action,country,uid,at,emoji){
 const {patch,notices}=journeyProgress(d,{action,country,at});Object.assign(d,patch);
 if(action==='viewed')d.views++;if(action==='reacted')d.reactions++;if(action==='forwarded')d.forwards++;
 d.events.push({action,country,uid,timestamp:at,...(emoji?{emoji}:{})});
 if(notices.length)(s.notices[d.creatorId]??=[]).push({id:randomUUID(),driftId:d.id,notices,createdAt:at,read:false});
}
function deleteDrift(s,d){release(s,d);d.status='deleted';if(!s.garbage.includes(d.id))s.garbage.push(d.id);}
function release(s,d){if(d.holder&&s.users[d.holder]?.activeDrift===d.id)s.users[d.holder].activeDrift=null;d.holder=null;d.leaseUntil=0;}
function suspend(s,id,at,reason){
 const user=s.users[id];user.suspendedAt=at;user.suspensionReason=reason;
 for(const item of Object.values(s.drifts)){
  if(item.holder===id)release(s,item);
  if(item.creatorId===id&&['active','pending','processing','hidden'].includes(item.status)){
   release(s,item);
   if(item.status==='processing'){deleteDrift(s,item);continue;}
   if(!item.suspensionHold)item.previousStatus=item.status;
   item.status='hidden';item.suspensionHold=true;
  }
 }
}
function confirmViolation(s,d,at,reason='Confirmed report'){
 release(s,d);deleteDrift(s,d);
 if(d.violationRecorded)return;
 d.violationRecorded=true;d.violationReason=reason;d.violationAt=at;
 const owner=s.users[d.creatorId];if(!owner)return;
 owner.trustScore=(owner.trustScore||0)-10;
 owner.confirmedViolations=(owner.confirmedViolations||0)+1;
 if(owner.confirmedViolations>=5)suspend(s,d.creatorId,at,'Five or more confirmed violations');
}
function adminAudit(s,u,action,target,at,detail){
 const list=s.adminAudit??=[];list.push({at,actor:u,action,target,detail});if(list.length>80)list.splice(0,list.length-80);
}
function reportHold(d){
 const open=d.reports.filter(r=>r.status==='open');
 return open.some(r=>['Sexual Content','Violence'].includes(r.reason))||open.length>=3;
}
function age(s,at){for(const d of Object.values(s.drifts)){if(d.holder&&d.leaseUntil<=at)release(s,d);if(d.status==='active'&&isStranded(d,at)&&!d.stranded){Object.assign(d,pauseJourney(d,at));d.stranded=true;}if(d.status==='processing'&&at-d.createdAt>600000)deleteDrift(s,d);}}
function page(items,after,limit){const i=after?items.findIndex(x=>x.id===after)+1:0;assert(!after||i>0,'Invalid cursor');return {items:items.slice(i,i+limit),next:items.length>i+limit?items[i+limit-1].id:null};}
export function run(s,actor,action,a={},at=Date.now()){
 const u=actor.id,moderator=actor.moderator===true;
 // Only the trusted HTTP adapter may dispatch these maintenance actions.
 if(actor.internal===true&&action==='cleanupCandidates')return {ids:s.garbage.slice(0,8)};
 if(actor.internal===true&&action==='cleanupAck'){
  assert(Array.isArray(a.ids)&&a.ids.length<=8,'Invalid cleanup acknowledgement');const ids=new Set(a.ids.filter(id=>s.garbage.includes(id)));
  const recent=s.recentCleanup??={};
  for(const id of ids){recent[id]=at;const d=s.drifts[id];if(d&&['deleted','blocked'].includes(d.status))d.storageDeletedAt=at;}
  s.garbage=s.garbage.filter(id=>!ids.has(id));return {ok:true};
 }
 if(actor.internal===true&&action==='maintenanceTick'){
  const recent=s.recentCleanup??={};for(const [id,t] of Object.entries(recent))if(t<=at-3600000)delete recent[id];
  let changed=0;for(const d of Object.values(s.drifts)){
   if(changed>=10)break;let dirty=false;
   if(['deleted','blocked'].includes(d.status)&&!d.violationRecorded&&d.storageDeletedAt&&d.storageDeletedAt<=at-3600000&&!s.garbage.includes(d.id)){
    release(s,d);delete s.drifts[d.id];const notices=s.notices[d.creatorId];if(notices)s.notices[d.creatorId]=notices.filter(n=>n.driftId!==d.id);changed++;continue;
   }
   if(d.holder&&d.leaseUntil<=at){release(s,d);dirty=true;}
   if(d.status==='active'&&isStranded(d,at)&&!d.stranded){Object.assign(d,pauseJourney(d,at));d.stranded=true;dirty=true;}
   if(d.status==='processing'&&at-d.createdAt>600000){deleteDrift(s,d);dirty=true;}
   if(['deleted','blocked'].includes(d.status)&&!d.storageDeletedAt&&!s.garbage.includes(d.id)){s.garbage.push(d.id);dirty=true;}
   if(dirty)changed++;
  }return {changed,offset:Number.isSafeInteger(s.maintenanceOffset)?s.maintenanceOffset:0,pushTasks:prepareNotifications(s,at)};
 }
 if(actor.internal===true&&action==='maintenanceOrphanQueue'){
  assert(Array.isArray(a.ids)&&a.ids.length<=100&&Number.isInteger(a.offset)&&a.offset>=0&&a.offset<=100000,'Invalid maintenance scan');
  let queued=0;for(const id of a.ids){if(queued>=20)break;if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))continue;const d=s.drifts[id];if(d&&!['deleted','blocked'].includes(d.status))continue;if(!s.garbage.includes(id)){s.garbage.push(id);queued++;}}
  s.maintenanceOffset=a.offset;return {queued};
 }
 if(actor.internal===true&&action==='notificationAck'){assert(Array.isArray(a.ids)&&a.ids.length<=8&&a.ids.every(id=>typeof id==='string'&&/^rp-(incoming|country|achievement|quest)-\d+$/.test(id)),'Invalid notification acknowledgement');acknowledgeNotifications(s,a.ids);return {ok:true};}
 if(['cleanupCandidates','cleanupAck','maintenanceTick','maintenanceOrphanQueue','notificationAck'].includes(action))throw new ApiError('Internal action',403);assert(typeof u==='string'&&/^[a-zA-Z0-9_-]{1,36}$/.test(u),'Sign in first',401);const user=Object.hasOwn(s.users,u)?s.users[u]:null;assert(!s.deletedAccounts.includes(u),'Account deleted',403);
 const d=s.drifts[a.driftId],mine=()=>own(s,u,a.driftId),admin=()=>assert(moderator&&!user?.suspendedAt,'Moderator only',403);
 if(action==='session')return {userId:u,registered:!!user,country:user?.country,moderator:moderator&&!user?.suspendedAt,suspended:!!user?.suspendedAt,notificationPrefs:notificationPreferences(user)};
 if(action==='restoreAccount'){
  // Only an authenticated, not-yet-registered anonymous account may recover.
  assert(!user&&!moderator,'Restore from the welcome screen on a fresh installation',403);
  const key=typeof a.key==='string'?a.key.trim().toLowerCase().replace(/[\s-]/g,''):'';
  const window=15*60*1000;
  let limits=s.recoveryAttempts??={global:[],byUser:[]};
  limits.global=limits.global.filter(t=>t>at-window);
  limits.byUser=limits.byUser.filter(x=>x.at>at-window);
  if(limits.global.length>=60||limits.byUser.filter(x=>x.uid===u).length>=5)return {denied:true,limited:true};
  limits.global.push(at);limits.byUser.push({uid:u,at});
  if(!/^[a-f0-9]{64}$/.test(key))return {denied:true};
  const hash=createHash('sha256').update('ripple-recovery-v1:'+key).digest();
  let target=null;
  for(const [id,v] of Object.entries(s.users)){
   if(typeof v.recoveryHash==='string'&&/^[a-f0-9]{64}$/.test(v.recoveryHash)&&timingSafeEqual(hash,Buffer.from(v.recoveryHash,'hex')))target=id;
  }
  return target?{userId:target}:{denied:true};
 }
 if(action==='initializeUser'){assert(countries.has(a.country)&&a.accepted===true,'Select country and accept rules');if(!user){assert(Object.keys(s.users).length<LIMITS.users,'Beta is full',429);s.users[u]={country:a.country,activeDrift:null,blocked:[],received:0,rescued:0,sendDay:'',sendCount:0,lastSend:0,trustScore:0};}return {country:s.users[u].country};}
 assert(user,'Complete onboarding first',403);
 if(user.suspendedAt&&!['myDrifts','rippleTimeline','journey','journeyStats','recoveryStatus','rotateRecoveryKey','disableRecoveryKey','deleteMyDrift','deleteAccount','imageBytes'].includes(action))throw new ApiError('Account suspended after confirmed community rule violations',403);
 const available=(d,rescue=false)=>d.status==='active'&&d.creatorId!==u&&!d.holder&&!!d.stranded===rescue&&s.users[d.creatorId]&&!s.users[d.creatorId].suspendedAt&&!user.blocked.includes(d.creatorId)&&!s.users[d.creatorId].blocked.includes(u)&&!d.events.some(e=>e.uid===u&&e.action==='viewed');
 const incoming=d=>({...publicDrift(d),myReaction:d.events.find(e=>e.uid===u&&e.action==='reacted')?.emoji||null});
 const claim=d=>{d.holder=u;d.leaseUntil=at+DAY;user.activeDrift=d.id;addEvent(s,d,'viewed',user.country,u,at);return incoming(d);};
 switch(action){
 case 'aiPolicy':return policyFor(s);
 case 'adminFinalizeMigration':admin();return {ok:true};
 case 'adminDashboard':{
  admin();const ds=Object.values(s.drifts),us=Object.values(s.users),reports=ds.flatMap(x=>x.reports||[]);
  return {users:us.length,suspended:us.filter(x=>x.suspendedAt).length,photos:ds.length,active:ds.filter(x=>x.status==='active').length,pending:ds.filter(x=>x.status==='pending').length,hidden:ds.filter(x=>x.status==='hidden').length,blocked:ds.filter(x=>x.status==='blocked').length,reactions:ds.reduce((n,x)=>n+(x.reactions||0),0),reports:reports.length,openReports:reports.filter(x=>x.status==='open').length,localBlocks:us.reduce((n,x)=>n+(x.localBlocks||0),0),violations:us.reduce((n,x)=>n+(x.confirmedViolations||0),0),metadataBytes:Buffer.byteLength(JSON.stringify(s)),metadataLimit:LIMITS.metadataBytes,userLimit:LIMITS.users,photoLimit:LIMITS.photos,dailyUploadLimit:LIMITS.dailyUploads,garbage:s.garbage.length,policy:policyFor(s),audit:(s.adminAudit||[]).slice().reverse()};
 }
 case 'adminUsers':admin();return {items:Object.entries(s.users).map(([id,x])=>({id,country:x.country,suspended:!!x.suspendedAt,suspensionReason:x.suspensionReason||null,violations:x.confirmedViolations||0,trustScore:x.trustScore||0,localBlocks:x.localBlocks||0,lastLocalBlock:x.lastLocalBlock||null,photos:Object.values(s.drifts).filter(d=>d.creatorId===id).length,history:Object.values(s.drifts).filter(d=>d.creatorId===id&&d.violationRecorded).map(d=>({id:d.id,at:d.violationAt||null,reason:d.violationReason||'Confirmed violation'}))}))};
 case 'adminPhotos':admin();return {items:Object.values(s.drifts).filter(d=>d.status!=='processing').sort((a,b)=>b.createdAt-a.createdAt).map(d=>({id:d.id,creatorId:d.creatorId,status:d.status,createdAt:d.createdAt,moderation:d.moderation||null,violationReason:d.violationReason||null,openReports:d.reports.filter(r=>r.status==='open').length,review:d.adminRescan||null,canView:['pending','active','hidden'].includes(d.status)}))};
 case 'adminSetPolicy':admin();assert(validPolicy(a),'Invalid thresholds');s.aiPolicy={review:a.review,block:a.block};adminAudit(s,u,'AI policy',null,at,s.aiPolicy);return policyFor(s);
 case 'adminSetSuspension':{
  admin();assert(typeof a.userId==='string'&&Object.hasOwn(s.users,a.userId)&&a.userId!==u&&typeof a.suspend==='boolean','Invalid target',403);const target=s.users[a.userId];const reason=typeof a.reason==='string'?a.reason.trim().slice(0,160):'';assert(reason.length>=3,'Enter a reason');
  if(a.suspend)suspend(s,a.userId,at,reason);
  else{delete target.suspendedAt;delete target.suspensionReason;for(const x of Object.values(s.drifts)){if(x.creatorId!==a.userId||!x.suspensionHold)continue;const prior=x.previousStatus;delete x.suspensionHold;delete x.previousStatus;if(x.status!=='hidden')continue;x.status=reportHold(x)?'hidden':prior==='active'?'active':prior==='hidden'?'hidden':'pending';}}
  adminAudit(s,u,a.suspend?'Suspend':'Unsuspend',a.userId,at,reason);return {ok:true};
 }
 case 'adminRescan':{
  admin();assert(d&&d.status==='pending'&&!d.suspensionHold,'Not pending');const result=localDecision(a.score,policyFor(s));assert(result.score!==null,'Invalid AI result');d.adminRescan={source:'moderator-device-unverified',confidence:result.score,recommendation:result.decision,at};adminAudit(s,u,'Local recheck',d.id,at,result.decision);return {ok:true,...d.adminRescan};
 }
 case 'recordLocalBlock':{
  const result=localDecision(a.score,policyFor(s));assert(result.decision==='blocked','Not blocked');const day=new Date(at).toISOString().slice(0,10),count=user.localBlockDay===day?(user.localBlockCount||0):0;assert(count<20&&at-(user.lastLocalBlock?.at||0)>=3000,'Block log limit',429);user.localBlockDay=day;user.localBlockCount=count+1;user.localBlocks=(user.localBlocks||0)+1;user.lastLocalBlock={at,confidence:result.score,reason:'Local unsafe score threshold',source:'device-unverified'};return {ok:true};
 }
 case 'recoveryStatus':return {enabled:typeof user.recoveryHash==='string'};
 case 'rotateRecoveryKey':{
  assert(at-(user.recoveryRotatedAt||0)>=30000,'Please wait before generating another key',429);
  const key=randomBytes(32).toString('hex');
  user.recoveryHash=createHash('sha256').update('ripple-recovery-v1:'+key).digest('hex');
  user.recoveryRotatedAt=at;
  return {key:key.match(/.{8}/g).join('-')};
 }
 case 'disableRecoveryKey':delete user.recoveryHash;delete user.recoveryRotatedAt;return {ok:true};
 case 'reserveUpload':{assert(/^[a-f0-9]{32}$/.test(a.requestId)&&(!a.emoji||EMOJIS.includes(a.emoji)),'Invalid photo');const id=fileId(u,a.requestId);if(s.drifts[id])return {id,status:s.drifts[id].status,existing:true};assert(!s.garbage.includes(id)&&!(Number.isFinite(s.recentCleanup?.[id])&&at-s.recentCleanup[id]<3600000),'Previous upload is being removed; retry with a new request ID',409);if(Object.hasOwn(a,'localSafetyScore')){const moderation=localDecision(a.localSafetyScore,policyFor(s));assert(moderation.score!==null,'Invalid AI score');if(moderation.decision==='blocked')return {id,status:'blocked',existing:false,rejected:true};}const day=new Date(at).toISOString().slice(0,10),count=user.sendDay===day?user.sendCount:0;assert(count<LIMITS.dailyUploads,'Daily limit reached: 3 photos per UTC day',429);assert(at-user.lastSend>=LIMITS.intervalMs,'Wait 30 seconds between photos',429);assert(Object.keys(s.drifts).length<LIMITS.photos,'Beta photo record limit reached',429);const quest=dailyQuest(at);assert(!a.questId||a.questId===quest.id,'Challenge changed');Object.assign(user,{sendDay:day,sendCount:count+1,lastSend:at});s.drifts[id]={id,creatorId:u,creatorCountry:user.country,emoji:a.emoji||'',status:'processing',createdAt:at,lastActivityAt:at,views:0,reactions:0,forwards:0,countries:[user.country],visitedCountries:[],achievements:[],discoveryKeys:[],events:[],reports:[],holder:null,leaseUntil:0,stranded:false,quest:a.questId?quest:null};return {id,status:'processing',existing:false,policy:policyFor(s)};}
 case 'finishUpload':{
 const d=mine();assert(d.status==='processing','Upload no longer pending');
 const decision=a.success&&['active','pending','blocked'].includes(a.decision)?a.decision:a.success?'pending':'blocked';
 d.status=decision;d.moderation={source:'device-unverified',confidence:Number.isFinite(a.score)?a.score:null,reason:decision==='pending'?'Review threshold':decision==='active'?'Below review threshold':'Upload failed'};
 if(decision==='active'){Object.assign(d,{activatedAt:at,lastActivityAt:at,activeRunSince:at});creditQuest(user,d.quest,at);}
 if(decision==='blocked'&&!s.garbage.includes(d.id))s.garbage.push(d.id);
 return {id:d.id,status:d.status};}
 case 'myDrifts':{const p=page(Object.values(s.drifts).filter(d=>d.creatorId===u&&d.status!=='processing').sort((a,b)=>b.createdAt-a.createdAt),a.after,30);return {drifts:p.items.map(publicDrift),next:p.next};}
 case 'rippleTimeline':{const d=mine();const start=a.after?Number(a.after):0;assert(Number.isInteger(start)&&start>=0&&start<=d.events.length+1,'Invalid cursor');const events=[{action:'created',country:d.creatorCountry,timestamp:d.createdAt},...d.events.map(({uid,...e})=>e)];return {drift:publicDrift(d),events:events.slice(start,start+100),next:events.length>start+100?String(start+100):null};}
 case 'journey':{const d=mine();return {drift:publicDrift(d),path:d.events.filter(e=>e.action==='viewed').map((e,i)=>({country:e.country,sequence:i+1})),next:null};}
 case 'setNotificationPreference':assert(KINDS.includes(a.kind)&&typeof a.enabled==='boolean','Invalid notification preference');return {notificationPrefs:setPreference(user,a.kind,a.enabled,at)};
 case 'dailyChallenge':return {quest:dailyQuest(at),serverNow:at,unread:(s.notices[u]||[]).filter(n=>!n.read).length,stats:questStats(user,at)};
 case 'journeyStats':{const p=page(Object.values(s.drifts).filter(d=>d.creatorId===u&&!['processing','blocked'].includes(d.status)),a.after,100);return {items:p.items.map(d=>({...publicDrift(d),activeMs:activeSpan(d,at)})),next:p.next,received:user.received,rescued:user.rescued,countries:[...new Set(Object.values(s.drifts).filter(d=>d.creatorId===u).flatMap(d=>d.visitedCountries))]};}
 case 'discoveries':{const p=page([...(s.notices[u]||[])].reverse(),a.after,40);return {items:p.items,next:p.next,pushEnabled:KINDS.some(k=>user.notificationPrefs?.[k]===true),unread:(s.notices[u]||[]).filter(n=>!n.read).length};}
 case 'readDiscoveries':{assert(Array.isArray(a.ids)&&a.ids.length<=40,'Invalid IDs');for(const n of s.notices[u]||[])if(a.ids.includes(n.id))n.read=true;return {ok:true};}
 case 'openIncoming':{age(s,at);const old=s.drifts[user.activeDrift];if(old?.holder===u&&old.status==='active'&&old.leaseUntil>at)return {drift:incoming(old)};user.activeDrift=null;const choices=Object.values(s.drifts).filter(d=>available(d));if(!choices.length)return {drift:null};user.received++;return {drift:claim(choices[randomInt(choices.length)])};}
 case 'findRescue':{age(s,at);const d=Object.values(s.drifts).find(d=>available(d,true)&&!(a.skip||[]).includes(d.id));return {rescue:!user.activeDrift&&d?{id:d.id,country:d.lastCountry||d.creatorCountry,days:Math.floor((at-d.lastActivityAt)/DAY)}:null,hasIncoming:!!user.activeDrift};}
 case 'rescueRipple':{age(s,at);assert(d&&!user.activeDrift&&available(d,true),'Ripple unavailable',409);claim(d);user.received++;user.rescued++;return {ok:true};}
 case 'imageBytes':{assert(d&&((d.creatorId===u&&['pending','active','hidden'].includes(d.status))||(d.status==='active'&&d.holder===u&&d.leaseUntil>at)||(moderator&&!user.suspendedAt&&['pending','active','hidden'].includes(d.status))),'Image unavailable',403);return {fileId:d.id};}
 case 'interact':{assert(d&&d.status==='active'&&d.holder===u&&user.activeDrift===d.id&&d.leaseUntil>at,'Ripple unavailable',409);assert(['reacted','forwarded','skipped','reported','blocked'].includes(a.action),'Invalid action');if(a.action==='reacted'){assert(REACTIONS.includes(a.emoji),'Invalid reaction');const prior=d.events.find(e=>e.uid===u&&e.action==='reacted');if(!prior)addEvent(s,d,'reacted',user.country,u,at,a.emoji);return {ok:true,reaction:prior?.emoji||a.emoji};}if(a.action==='reported')assert(REASONS.includes(a.reason),'Invalid report');if(a.action==='forwarded'){addEvent(s,d,a.action,user.country,u,at);}if(a.action==='reported'){if(!d.reports.some(r=>r.reporter===u))d.reports.push({id:randomUUID(),reporter:u,reason:a.reason,status:'open'});if(reportHold(d))d.status='hidden';}if(a.action==='blocked'||a.block===true)if(!user.blocked.includes(d.creatorId))user.blocked.push(d.creatorId);release(s,d);return {ok:true};}
 case 'moderationQueue':admin();return {items:Object.values(s.drifts).filter(d=>!['deleted','blocked','processing'].includes(d.status)&&!d.suspensionHold&&(['pending','hidden'].includes(d.status)||d.reports.some(r=>r.status==='open'))).map(d=>({...publicDrift(d),moderation:d.moderation,review:d.adminRescan||null,openReports:d.reports.filter(r=>r.status==='open').length}))};
 case 'reviewUpload':admin();assert(d&&d.status==='pending'&&typeof a.approve==='boolean'&&!s.users[d.creatorId]?.suspendedAt,'Not pending');if(a.approve){Object.assign(d,{status:'active',activatedAt:at,lastActivityAt:at,activeRunSince:at});creditQuest(s.users[d.creatorId],d.quest,at);}else{confirmViolation(s,d,at,'Moderator rejected upload');d.status='blocked';}return {ok:true};
 case 'listReports':admin();assert(d,'Ripple unavailable');return {reports:d.reports.filter(r=>r.status==='open').map(({id,reason})=>({id,reason}))};
 case 'moderatorReport':admin();assert(d&&d.status==='hidden'&&REASONS.includes(a.reason)&&!d.reports.some(r=>r.reporter===u),'Invalid report');d.reports.push({id:randomUUID(),reporter:u,reason:a.reason,status:'open'});return {ok:true};
 case 'reviewReport':{admin();
 const target=Object.values(s.drifts).find(d=>d.reports.some(r=>r.id===a.reportId)),r=target?.reports.find(r=>r.id===a.reportId);
 assert(r&&r.status==='open'&&r.reporter!==u&&typeof a.confirm==='boolean','Report unavailable',403);
 r.status=a.confirm?'confirmed':'dismissed';
 if(a.confirm&&!['deleted','blocked'].includes(target.status)){
  confirmViolation(s,target,at,r.reason);
  for(const report of target.reports)if(report.status==='open')report.status='resolved';
 }else if(!a.confirm&&target.status==='hidden'&&!target.suspensionHold&&!reportHold(target)){
  if(target.reports.some(r=>r.status==='confirmed'))confirmViolation(s,target,at);
  else target.status='active';
 }
 return {ok:true,status:target.status};
 }
 case 'deleteMyDrift':{const d=mine();release(s,d);deleteDrift(s,d);return {ok:true};}
 case 'deleteAccount':{for(const d of Object.values(s.drifts)){if(d.creatorId===u){release(s,d);deleteDrift(s,d);delete s.drifts[d.id];}else{if(d.holder===u)release(s,d);for(const e of d.events)if(e.uid===u)e.uid=null;for(const r of d.reports)if(r.reporter===u)r.reporter=null;}}for(const other of Object.values(s.users))other.blocked=other.blocked.filter(id=>id!==u);delete s.users[u];delete s.notices[u];s.deletedAccounts.push(u);return {ok:true};}
 default:throw new ApiError('Unsupported action',404);
 }
}
export const readOnly=new Set(['cleanupCandidates','session','aiPolicy','adminDashboard','adminUsers','adminPhotos','recoveryStatus','myDrifts','rippleTimeline','journey','dailyChallenge','journeyStats','discoveries','imageBytes','moderationQueue','listReports']);
