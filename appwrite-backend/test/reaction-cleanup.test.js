import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,run} from '../src/engine.js';
import {drainGarbage} from '../src/cleanup.js';
function setup(){
 const s=initialState(),now=Date.UTC(2026,0,1),a={id:'a'},b={id:'b'},c={id:'c'};
 for(const u of [a,b,c])run(s,u,'initializeUser',{country:'SE',accepted:true},now);
 const {id}=run(s,a,'reserveUpload',{requestId:'a'.repeat(32)},now);
 run(s,a,'finishUpload',{driftId:id,success:true,decision:'active'},now);
 return {s,now,a,b,c,id};
}
test('reaction retains lease and is idempotent; forward still works',()=>{
 const {s,now,a,b,c,id}=setup();
 run(s,b,'openIncoming',{},now);
 const args={driftId:id,action:'reacted',emoji:'❤️'};
 run(s,b,'interact',args,now);run(s,b,'interact',args,now);
 assert.equal(s.drifts[id].reactions,1);
 assert.equal(run(s,b,'openIncoming',{},now).drift.myReaction,'❤️');
 assert.equal(run(s,c,'openIncoming',{},now).drift,null);
 run(s,b,'interact',{driftId:id,action:'forwarded'},now);
 assert.equal(s.drifts[id].forwards,1);
 assert.equal(run(s,c,'openIncoming',{},now).drift.id,id);
 assert.equal(s.users.b.sendCount,0);
});
test('skip does not count as a forward and user cannot receive same photo twice',()=>{
 const {s,now,b,c,id}=setup();run(s,b,'openIncoming',{},now);
 run(s,b,'interact',{driftId:id,action:'skipped'},now);
 assert.equal(s.drifts[id].forwards,0);
 assert.equal(run(s,b,'openIncoming',{},now).drift,null);
 assert.equal(run(s,c,'openIncoming',{},now).drift.id,id);
});
test('only committed terminal IDs are deleted; failure is retained, 404 acknowledged',async()=>{
 const {s,now,a,b,id}=setup();run(s,b,'openIncoming',{},now);
 run(s,a,'deleteMyDrift',{driftId:id},now);
 assert.equal(s.users.b.activeDrift,null);
 assert.throws(()=>run(s,a,'cleanupAck',{ids:[id]},now));
 const internal={...a,internal:true},change=async(actor,action,args)=>run(s,actor,action,args,now);
 let fail=true;
 const call=async(path,opts)=>{assert.equal(path,'/storage/buckets/ripple_photos/files/'+id);assert.equal(opts.method,'DELETE');const e=new Error('upstream');e.status=fail?503:404;throw e;};
 await drainGarbage(call,change,internal);assert.deepEqual(s.garbage,[id]);
 fail=false;await drainGarbage(call,change,internal);assert.deepEqual(s.garbage,[]);
});
test('delete account cleanup works after account deletion and preserves other photos',async()=>{
 const {s,now,a,b,id}=setup();
 const other=run(s,b,'reserveUpload',{requestId:'b'.repeat(32)},now).id;
 run(s,b,'finishUpload',{driftId:other,success:true,decision:'active'},now);
 run(s,a,'deleteAccount',{},now);
 const actor={...a,internal:true};
 await drainGarbage(async path=>assert.ok(path.endsWith(id)),async(actor,action,args)=>run(s,actor,action,args,now),actor);
 assert.equal(s.drifts[other].status,'active');assert.deepEqual(s.garbage,[]);
});
