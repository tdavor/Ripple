import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,run} from '../src/engine.js';
import {prepareNotifications,acknowledgeNotifications,deliverNotifications} from '../src/notifications.js';
import {dailyQuest,DAY} from '../src/journeys.js';
import {creditQuest} from '../src/quests.js';
const at=Date.UTC(2026,0,1,16),hour=3600000,a={id:'a'},b={id:'b'},c={id:'c'},internal={id:'maintenance',internal:true};
function setup(){const s=initialState();for(const u of [a,b,c])run(s,u,'initializeUser',{country:'SE',accepted:true},at);const id=run(s,a,'reserveUpload',{requestId:'a'.repeat(32)},at).id;run(s,a,'finishUpload',{driftId:id,success:true,decision:'active'},at);return {s,id};}
const enable=(s,u,kind,enabled=true,time=at)=>run(s,u,'setNotificationPreference',{kind,enabled},time);
test('all preferences default off; incoming is available only to eligible unseen opt-in recipients, once a day',()=>{
 const {s,id}=setup();assert.deepEqual(run(s,b,'session',{},at).notificationPrefs,{incoming:false,country:false,achievement:false,quest:false});assert.deepEqual(prepareNotifications(s,at),[]);
 enable(s,a,'incoming');enable(s,b,'incoming');enable(s,c,'incoming');s.users.c.blocked.push('a');
 const tasks=prepareNotifications(s,at+hour);assert.deepEqual(tasks.map(t=>[t.kind,t.users]),[['incoming',['b']]]);assert.equal(s.drifts[id].holder,null);
 acknowledgeNotifications(s,tasks.map(t=>t.id));assert.deepEqual(prepareNotifications(s,at+2*hour),[]);
 assert.throws(()=>enable(s,b,'bad'));assert.throws(()=>run(s,b,'notificationAck',{ids:[]},at));
});
test('country and achievement opt-ins are independent and old discoveries are ignored',()=>{
 const {s,id}=setup();s.notices.a=[{id:'old',createdAt:at-1,read:false,notices:[{kind:'country'}]}];
 enable(s,a,'country');enable(s,a,'achievement');prepareNotifications(s,at);
 s.notices.a.push({id:'new',driftId:id,createdAt:at+1000,read:false,notices:[{kind:'country'},{kind:'badge'}]});
 enable(s,a,'achievement',false,at+2000);
 const tasks=prepareNotifications(s,at+hour);assert.deepEqual(tasks.map(t=>t.kind),['country']);
 enable(s,a,'country',false,at+hour+1000);assert.deepEqual(prepareNotifications(s,at+hour+2000),[]);
});
test('quest reminders are once/day only for unfinished enabled users; quest milestones notify',()=>{
 const {s}=setup();enable(s,b,'quest');enable(s,c,'quest');enable(s,c,'achievement');creditQuest(s.users.b,dailyQuest(at),at);
 for(let i=6;i>=0;i--)creditQuest(s.users.c,dailyQuest(at-i*DAY),at+1000);
 // Completed current-day quests do not trigger reminders.
 assert.deepEqual(prepareNotifications(s,at+hour).map(t=>t.kind),['achievement']);
 const {s:s2}=setup();enable(s2,b,'quest');const tasks=prepareNotifications(s2,at+hour);assert.deepEqual(tasks.map(t=>t.kind),['quest']);acknowledgeNotifications(s2,tasks.map(t=>t.id));assert.deepEqual(prepareNotifications(s2,at+2*hour),[]);
});
test('message ID retry is idempotent and only accepted messages are acknowledged',async()=>{
 const {s}=setup();enable(s,b,'incoming');const tasks=prepareNotifications(s,at+hour);let calls=0;
 const change=async(actor,action,args)=>run(s,actor,action,args,at+hour);
 const call=async(path,opts)=>{calls++;if(opts?.method==='POST'){assert.deepEqual(opts.body.users,['b']);assert.equal(opts.body.messageId,tasks[0].id);const err=Error('temporary');err.status=503;throw err;}};
 assert.deepEqual(await deliverNotifications(call,change,tasks),{accepted:0,deferred:1});assert.equal(s.pushDelivery.pending.length,1);
 const result=await deliverNotifications(async(path,opts)=>{if(opts?.method==='POST'){const err=Error('exists');err.status=409;throw err;}return {$id:tasks[0].id,status:'success'};},change,tasks);
 assert.equal(result.accepted,1);assert.equal(s.pushDelivery.pending.length,0);assert.equal(calls,1);
});
