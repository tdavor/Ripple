import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,run} from '../src/engine.js';
import {runMaintenance} from '../src/maintenance.js';
const now=Date.UTC(2026,0,1),hour=3600000,day=24*hour,internal={id:'maintenance',internal:true},a={id:'a'},b={id:'b'};
function setup(){
 const s=initialState();for(const u of [a,b])run(s,u,'initializeUser',{country:'SE',accepted:true},now);
 const active=run(s,a,'reserveUpload',{requestId:'a'.repeat(32)},now).id;
 run(s,a,'finishUpload',{driftId:active,success:true,decision:'active'},now);
 const expired=run(s,b,'reserveUpload',{requestId:'b'.repeat(32)},now).id;
 return {s,active,expired};
}
test('maintenance cannot be called by ordinary user; leases expire and incomplete uploads queued',()=>{
 const {s,active,expired}=setup();run(s,b,'openIncoming',{},now);
 assert.throws(()=>run(s,b,'maintenanceTick',{},now+day));
 run(s,internal,'maintenanceTick',{},now+day);
 assert.equal(s.drifts[active].status,'active');assert.equal(s.drifts[active].holder,null);
 assert.equal(s.users.b.activeDrift,null);assert.equal(s.drifts[expired].status,'deleted');assert.ok(s.garbage.includes(expired));
});
test('successful deletion releases metadata capacity; unacknowledged files and violation history remain',()=>{
 const {s,active,expired}=setup();run(s,internal,'maintenanceTick',{},now+hour);
 s.notices.b=[{driftId:expired}];
 run(s,internal,'cleanupAck',{ids:[active]},now+hour);
 assert.ok(s.drifts[active]);
 run(s,internal,'cleanupAck',{ids:[expired]},now+hour);
 assert.ok(s.drifts[expired].storageDeletedAt);assert.equal(s.notices.b.length,1);
 run(s,internal,'maintenanceTick',{},now+2*hour);assert.equal(s.drifts[expired],undefined);assert.deepEqual(s.notices.b,[]);
 run(s,a,'deleteMyDrift',{driftId:active},now+hour);s.drifts[active].violationRecorded=true;
 run(s,internal,'cleanupAck',{ids:[active]},now+hour);assert.ok(s.drifts[active].storageDeletedAt);
 run(s,internal,'maintenanceTick',{},now+hour);assert.deepEqual(s.garbage,[]);
});
test('scheduled orphan scan only queues old files without live references; retry preserves failed deletes',async()=>{
 const {s,active,expired}=setup();const orphan='c'.repeat(32),fresh='d'.repeat(32);
 const change=async(actor,action,args)=>run(s,actor,action,args,now+2*hour);
 const call=async(path,opts={})=>{
  if(opts.method==='DELETE'){assert.ok(path.endsWith(expired));const e=Error('temporary');e.status=503;throw e;}
  return {total:3,files:[{$id:active,$createdAt:new Date(now).toISOString()},{$id:orphan,$createdAt:new Date(now).toISOString()},{$id:fresh,$createdAt:new Date(now+2*hour).toISOString()}]};
 };
 const r=await runMaintenance(call,change,now+2*hour);
 assert.ok(s.garbage.includes(expired));assert.ok(s.garbage.includes(orphan));assert.ok(!s.garbage.includes(active));assert.ok(!s.garbage.includes(fresh));assert.equal(r.queued,1);assert.equal(r.nextOffset,0);
});

test('orphan acknowledgement quarantines its ID against stale concurrent deletion',()=>{
 const s=initialState(),requestId='e'.repeat(32);run(s,a,'initializeUser',{country:'SE',accepted:true},now);
 const id=run(s,a,'reserveUpload',{requestId},now).id;delete s.drifts[id];s.garbage.push(id);
 run(s,internal,'cleanupAck',{ids:[id]},now+hour);
 assert.throws(()=>run(s,a,'reserveUpload',{requestId},now+hour+60000),/Previous upload/);
 run(s,internal,'maintenanceTick',{},now+2*hour);
 assert.equal(run(s,a,'reserveUpload',{requestId},now+2*hour).id,id);
});
