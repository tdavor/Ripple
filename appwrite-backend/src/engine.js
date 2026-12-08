// Deliberately bounded closed beta. No client table permissions.
import {dailyQuest,journeyProgress,passport,activeSpan,DAY,isStranded,pauseJourney} from './journeys.js';
import {REACTIONS,EMOJIS,REASONS,reportDecision} from './policy.js';
import {randomUUID,randomInt,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const countries=new Set(JSON.parse(readFileSync(new URL('./countries.json',import.meta.url))));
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
function deleteDrift(s,d){d.status='deleted';d.holder=null;d.leaseUntil=0;if(!s.garbage.includes(d.id))s.garbage.push(d.id);}
function release(s,d){if(d.holder&&s.users[d.holder]?.activeDrift===d.id)s.users[d.holder].activeDrift=null;d.holder=null;d.leaseUntil=0;}
function age(s,at){for(const d of Object.values(s.drifts)){if(d.holder&&d.leaseUntil<=at)release(s,d);if(d.status==='active'&&isStranded(d,at)&&!d.stranded){Object.assign(d,pauseJourney(d,at));d.stranded=true;}if(d.status==='processing'&&at-d.createdAt>600000)deleteDrift(s,d);}}
function page(items,after,limit){const i=after?items.findIndex(x=>x.id===after)+1:0;assert(!after||i>0,'Invalid cursor');return {items:items.slice(i,i+limit),next:items.length>i+limit?items[i+limit-1].id:null};}
export function run(s,actor,action,a={},at=Date.now()){
 const u=actor.id,moderator=actor.moderator===true;assert(typeof u==='string'&&/^[a-zA-Z0-9_-]{1,36}$/.test(u),'Sign in first',401);const user=s.users[u];assert(!s.deletedAccounts.includes(u),'Account deleted',403);
 const d=s.drifts[a.driftId],mine=()=>own(s,u,a.driftId),admin=()=>assert(moderator,'Moderator only',403);
 if(action==='session')return {registered:!!user,country:user?.country,moderator};
 if(action==='initializeUser'){assert(countries.has(a.country)&&a.accepted===true,'Select country and accept rules');if(!user){assert(Object.keys(s.users).length<20,'Beta is full',429);s.users[u]={country:a.country,activeDrift:null,blocked:[],received:0,rescued:0,sendDay:'',sendCount:0,lastSend:0,trustScore:0};}return {country:s.users[u].country};}
 assert(user,'Complete onboarding first',403);
 const available=(d,rescue=false)=>d.status==='active'&&d.creatorId!==u&&!d.holder&&!!d.stranded===rescue&&s.users[d.creatorId]&&!user.blocked.includes(d.creatorId)&&!s.users[d.creatorId].blocked.includes(u)&&!d.events.some(e=>e.uid===u&&e.action==='viewed');
 const claim=d=>{d.holder=u;d.leaseUntil=at+DAY;user.activeDrift=d.id;addEvent(s,d,'viewed',user.country,u,at);return publicDrift(d);};
 switch(action){
 case 'reserveUpload':{assert(/^[a-f0-9]{32}$/.test(a.requestId)&&(!a.emoji||EMOJIS.includes(a.emoji)),'Invalid photo');const id=fileId(u,a.requestId);if(s.drifts[id])return {id,status:s.drifts[id].status,existing:true};const day=new Date(at).toISOString().slice(0,10),count=user.sendDay===day?user.sendCount:0;assert(count<5&&at-user.lastSend>=30000,'Photo limit reached',429);assert(Object.keys(s.drifts).length<100,'Beta photo limit reached',429);const quest=dailyQuest(at);assert(!a.questId||a.questId===quest.id,'Challenge changed');Object.assign(user,{sendDay:day,sendCount:count+1,lastSend:at});s.drifts[id]={id,creatorId:u,creatorCountry:user.country,emoji:a.emoji||'',status:'processing',createdAt:at,lastActivityAt:at,views:0,reactions:0,forwards:0,countries:[user.country],visitedCountries:[],achievements:[],discoveryKeys:[],events:[],reports:[],holder:null,leaseUntil:0,stranded:false,quest:a.questId?quest:null};return {id,status:'processing',existing:false};}
 case 'finishUpload':{const d=mine();assert(d.status==='processing','Upload no longer pending');d.status=a.success?'pending':'blocked';if(!a.success&&!s.garbage.includes(d.id))s.garbage.push(d.id);return {id:d.id,status:d.status};}
 case 'myDrifts':{const p=page(Object.values(s.drifts).filter(d=>d.creatorId===u&&d.status!=='processing').sort((a,b)=>b.createdAt-a.createdAt),a.after,30);return {drifts:p.items.map(publicDrift),next:p.next};}
 case 'rippleTimeline':{const d=mine();const start=a.after?Number(a.after):0;assert(Number.isInteger(start)&&start>=0&&start<=d.events.length+1,'Invalid cursor');const events=[{action:'created',country:d.creatorCountry,timestamp:d.createdAt},...d.events.map(({uid,...e})=>e)];return {drift:publicDrift(d),events:events.slice(start,start+100),next:events.length>start+100?String(start+100):null};}
 case 'journey':{const d=mine();return {drift:publicDrift(d),path:d.events.filter(e=>e.action==='viewed').map((e,i)=>({country:e.country,sequence:i+1})),next:null};}
 case 'dailyChallenge':return {quest:dailyQuest(at),serverNow:at,unread:(s.notices[u]||[]).filter(n=>!n.read).length};
 case 'journeyStats':{const p=page(Object.values(s.drifts).filter(d=>d.creatorId===u&&!['processing','blocked'].includes(d.status)),a.after,100);return {items:p.items.map(d=>({...publicDrift(d),activeMs:activeSpan(d,at)})),next:p.next,received:user.received,rescued:user.rescued,countries:[...new Set(Object.values(s.drifts).filter(d=>d.creatorId===u).flatMap(d=>d.visitedCountries))]};}
 case 'discoveries':{const p=page([...(s.notices[u]||[])].reverse(),a.after,40);return {items:p.items,next:p.next,pushEnabled:false,unread:(s.notices[u]||[]).filter(n=>!n.read).length};}
 case 'readDiscoveries':{assert(Array.isArray(a.ids)&&a.ids.length<=40,'Invalid IDs');for(const n of s.notices[u]||[])if(a.ids.includes(n.id))n.read=true;return {ok:true};}
 case 'openIncoming':{age(s,at);const old=s.drifts[user.activeDrift];if(old?.holder===u&&old.status==='active'&&old.leaseUntil>at)return {drift:publicDrift(old)};user.activeDrift=null;const choices=Object.values(s.drifts).filter(d=>available(d));if(!choices.length)return {drift:null};user.received++;return {drift:claim(choices[randomInt(choices.length)])};}
 case 'findRescue':{age(s,at);const d=Object.values(s.drifts).find(d=>available(d,true)&&!(a.skip||[]).includes(d.id));return {rescue:!user.activeDrift&&d?{id:d.id,country:d.lastCountry||d.creatorCountry,days:Math.floor((at-d.lastActivityAt)/DAY)}:null,hasIncoming:!!user.activeDrift};}
 case 'rescueRipple':{age(s,at);assert(d&&!user.activeDrift&&available(d,true),'Ripple unavailable',409);claim(d);user.received++;user.rescued++;return {ok:true};}
 case 'imageBytes':{assert(d&&((d.creatorId===u&&['pending','active','hidden'].includes(d.status))||(d.status==='active'&&d.holder===u&&d.leaseUntil>at)||(moderator&&['pending','active','hidden'].includes(d.status))),'Image unavailable',403);return {fileId:d.id};}
 case 'interact':{assert(d&&d.status==='active'&&d.holder===u&&user.activeDrift===d.id&&d.leaseUntil>at,'Ripple unavailable',409);assert(['reacted','forwarded','reported','blocked'].includes(a.action),'Invalid action');if(a.action==='reacted')assert(REACTIONS.includes(a.emoji),'Invalid reaction');if(a.action==='reported')assert(REASONS.includes(a.reason),'Invalid report');if(a.action==='reacted'||a.action==='forwarded'){addEvent(s,d,a.action,user.country,u,at,a.emoji);}if(a.action==='reported'){if(!d.reports.some(r=>r.reporter===u))d.reports.push({id:randomUUID(),reporter:u,reason:a.reason,status:'open'});if(reportDecision(d.reports.filter(r=>r.status==='open').length,d.reports.filter(r=>r.status==='confirmed').length)==='hidden')d.status='hidden';}if(a.action==='blocked'||a.block===true)if(!user.blocked.includes(d.creatorId))user.blocked.push(d.creatorId);release(s,d);return {ok:true};}
 case 'moderationQueue':admin();return {items:Object.values(s.drifts).filter(d=>['pending','hidden'].includes(d.status)||d.reports.some(r=>r.status==='open')).map(publicDrift)};
 case 'reviewUpload':admin();assert(d&&d.status==='pending'&&typeof a.approve==='boolean','Not pending');if(a.approve){Object.assign(d,{status:'active',activatedAt:at,lastActivityAt:at,activeRunSince:at});}else{deleteDrift(s,d);d.status='blocked';}return {ok:true};
 case 'listReports':admin();assert(d,'Ripple unavailable');return {reports:d.reports.filter(r=>r.status==='open').map(({id,reason})=>({id,reason}))};
 case 'moderatorReport':admin();assert(d&&d.status==='hidden'&&REASONS.includes(a.reason)&&!d.reports.some(r=>r.reporter===u),'Invalid report');d.reports.push({id:randomUUID(),reporter:u,reason:a.reason,status:'open'});return {ok:true};
 case 'reviewReport':{admin();const target=Object.values(s.drifts).find(d=>d.reports.some(r=>r.id===a.reportId)),r=target?.reports.find(r=>r.id===a.reportId);assert(r&&r.status==='open'&&r.reporter!==u&&typeof a.confirm==='boolean','Report unavailable',403);r.status=a.confirm?'confirmed':'dismissed';const next=reportDecision(target.reports.filter(r=>r.status==='open').length,target.reports.filter(r=>r.status==='confirmed').length);if(!['deleted','blocked'].includes(target.status)){if(next==='deleted'){deleteDrift(s,target);if(s.users[target.creatorId])s.users[target.creatorId].trustScore-=10;}else target.status=next;}return {ok:true};}
 case 'deleteMyDrift':{const d=mine();release(s,d);deleteDrift(s,d);return {ok:true};}
 case 'deleteAccount':{for(const d of Object.values(s.drifts)){if(d.creatorId===u){release(s,d);deleteDrift(s,d);delete s.drifts[d.id];}else{if(d.holder===u)release(s,d);for(const e of d.events)if(e.uid===u)e.uid=null;for(const r of d.reports)if(r.reporter===u)r.reporter=null;}}for(const other of Object.values(s.users))other.blocked=other.blocked.filter(id=>id!==u);delete s.users[u];delete s.notices[u];s.deletedAccounts.push(u);return {ok:true};}
 default:throw new ApiError('Unsupported action',404);
 }
}
export const readOnly=new Set(['session','myDrifts','rippleTimeline','journey','dailyChallenge','journeyStats','discoveries','imageBytes','moderationQueue','listReports']);
