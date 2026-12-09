import {DAY,isStranded} from './journeys.js';
import {questStats} from './quests.js';
export const KINDS=['incoming','country','achievement','quest'];
const HOUR=3600000;
const copy={
 incoming:{title:'A new Ripple is available',body:'Open Ripple to receive a moment from somewhere in the world.'},
 country:{title:'Your Ripple reached a country!',body:'Open your discoveries to see where your moment traveled.'},
 achievement:{title:'New achievement unlocked!',body:'Open Ripple to see your new milestone.'},
 quest:{title:'Today’s Daily Quest',body:'Capture a moment for today’s photo challenge.'}
};
export function notificationPreferences(user){
 return Object.fromEntries(KINDS.map(k=>[k,user?.notificationPrefs?.[k]===true]));
}
export function setPreference(user,kind,enabled,at){
 const prefs=user.notificationPrefs??={},since=user.notificationSince??={};
 if(enabled&&prefs[kind]!==true)since[kind]=at;
 prefs[kind]=enabled;if(!enabled)delete since[kind];
 return notificationPreferences(user);
}
export function hasIncoming(s,id,user,at){
 const own=s.drifts[user.activeDrift];
 if(own?.holder===id&&own.status==='active'&&own.leaseUntil>at)return false;
 return Object.values(s.drifts).some(d=>{
  const creator=s.users[d.creatorId];
  return d.status==='active'&&d.creatorId!==id&&(!d.holder||d.leaseUntil<=at)&&!d.stranded&&!isStranded(d,at)&&creator&&!creator.suspendedAt&&
   !(user.blocked||[]).includes(d.creatorId)&&!(creator.blocked||[]).includes(id)&&!(d.events||[]).some(e=>e.uid===id&&e.action==='viewed');
 });
}
// Only hourly server maintenance builds notifications. Batches are persisted with deterministic
// IDs; a failed enqueue is retried in the next hour, not a new message. No photo content or IDs
// are included in push payloads. A recipient can claim only when opening their normal inbox.
export function prepareNotifications(s,at=Date.now()){
 const eligible=Object.entries(s.users).filter(([,u])=>!u.suspendedAt&&KINDS.some(k=>u.notificationPrefs?.[k]===true));
 if(!eligible.length&&!s.pushDelivery)return [];
 const state=s.pushDelivery??={lastHour:-1,lastScan:0,users:{},pending:[]};
 const hour=Math.floor(at/HOUR),day=Math.floor(at/DAY);
 for(const id of Object.keys(state.users))if(!s.users[id])delete state.users[id];
 const current=new Map(eligible);
 state.pending=state.pending.filter(t=>t.expiresAt>at).map(t=>({...t,users:t.users.filter(id=>{const u=current.get(id);return u?.notificationPrefs?.[t.kind]===true&&(u.notificationSince?.[t.kind]||0)<=t.createdAt;})})).filter(t=>t.users.length);
 if(state.lastHour===hour)return state.pending.slice(0,8);
 const from=Math.max(state.lastScan||at-HOUR,at-24*HOUR);
 const recipients=Object.fromEntries(KINDS.map(k=>[k,[]]));
 for(const [id,u] of eligible){
  const prefs=notificationPreferences(u),mark=state.users[id]??={},since=k=>Math.max(from,u.notificationSince?.[k]||at);
  if(prefs.incoming&&mark.incomingDay!==day&&hasIncoming(s,id,u,at)){recipients.incoming.push(id);mark.incomingDay=day;}
  const notices=(s.notices[id]||[]).filter(n=>n.read!==true&&n.createdAt>from&&n.createdAt<=at);
  if(prefs.country&&notices.some(n=>n.createdAt>since('country')&&(n.notices||[]).some(x=>x.kind==='country')))recipients.country.push(id);
  if(prefs.achievement&&(notices.some(n=>n.createdAt>since('achievement')&&(n.notices||[]).some(x=>x.kind==='badge'))||
    (u.questMilestoneAt>since('achievement')&&u.questMilestoneAt<=at)))recipients.achievement.push(id);
  const utcHour=new Date(at).getUTCHours();
  if(prefs.quest&&utcHour>=17&&utcHour<22&&mark.questDay!==day&&!questStats(u,at).completedToday){recipients.quest.push(id);mark.questDay=day;}
  state.users[id]=mark;
 }
 for(const kind of KINDS){const users=recipients[kind].sort();if(users.length)state.pending.push({id:'rp-'+kind+'-'+hour,kind,users,createdAt:at,expiresAt:at+2*HOUR});}
 state.lastHour=hour;state.lastScan=at;
 return state.pending.slice(0,8);
}
export function acknowledgeNotifications(s,ids){
 if(s.pushDelivery)s.pushDelivery.pending=s.pushDelivery.pending.filter(t=>!ids.includes(t.id));
}
export async function deliverNotifications(call,change,tasks){
 const done=[];
 await Promise.all(tasks.slice(0,8).map(async task=>{
  if(!KINDS.includes(task.kind)||!task.users.length)return;
  try{
   await call('/messaging/messages/push',{method:'POST',body:{messageId:task.id,...copy[task.kind],users:task.users,data:{kind:task.kind},draft:false,priority:'normal',tag:'ripple-'+task.kind}});
   done.push(task.id);
  }catch(e){
   // A previous attempt may have committed the message before its response was lost.
   // Confirm the exact ID exists instead of treating arbitrary conflicts as success.
   if(e.status===409){try{const m=await call('/messaging/messages/'+encodeURIComponent(task.id));if(m.$id===task.id&&m.status!=='failed')done.push(task.id);}catch{}}
  }
 }));
 if(done.length)await change({id:'maintenance',internal:true},'notificationAck',{ids:done});
 return {accepted:done.length,deferred:tasks.length-done.length};
}
