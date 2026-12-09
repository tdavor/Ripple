import test from 'node:test';
import assert from 'node:assert/strict';
import {run,initialState} from '../src/engine.js';
import {localDecision} from '../src/moderation.js';
test('untrusted local score validation and exact thresholds',()=>{
 for(const value of [undefined,null,NaN,Infinity,-0.01,1.01,'0.1'])assert.equal(localDecision(value).score,null);
 assert.equal(localDecision(0).decision,'active');
 assert.equal(localDecision(0.3999).decision,'active');
 assert.equal(localDecision(0.4).decision,'pending');
 assert.equal(localDecision(0.7999).decision,'pending');
 assert.equal(localDecision(0.8).decision,'blocked');
 assert.equal(localDecision(1).decision,'blocked');
});
test('five distinct confirmed photos suspend account; raw reports never count',()=>{
 const s=initialState(),owner={id:'owner'},recipient={id:'recipient'},mod={id:'mod',moderator:true};
 let now=Date.now();
 for(const actor of [owner,recipient,mod])run(s,actor,'initializeUser',{country:'SE',accepted:true},now);
 for(let n=0;n<5;n++){
  now+=86400000;
  const {id}=run(s,owner,'reserveUpload',{requestId:n.toString(16).padStart(32,'0')},now);
  run(s,owner,'finishUpload',{driftId:id,success:true,decision:'active',score:5},now);
  assert.equal(run(s,recipient,'openIncoming',{},now).drift.id,id);
  run(s,recipient,'interact',{driftId:id,action:'reported',reason:'Sexual Content'},now);
  assert.equal(s.drifts[id].status,'hidden');
  assert.equal(s.users.owner.confirmedViolations||0,n);
  const report=run(s,mod,'listReports',{driftId:id},now).reports[0];
  assert.throws(()=>run(s,recipient,'reviewReport',{reportId:report.id,confirm:true},now));
  run(s,mod,'reviewReport',{reportId:report.id,confirm:true},now);
  assert.equal(s.users.owner.confirmedViolations,n+1);
  assert.equal(s.drifts[id].status,'deleted');
 }
 assert.ok(s.users.owner.suspendedAt);
 assert.throws(()=>run(s,owner,'reserveUpload',{requestId:'f'.repeat(32)},now+31000));
 assert.throws(()=>run(s,owner,'openIncoming',{},now));
 assert.equal(run(s,owner,'session').suspended,true);
});
test('dismissed report restores held image without penalty; missing score stays pending',()=>{
 const s=initialState(),a={id:'a'},b={id:'b'},m={id:'m',moderator:true},now=Date.now();
 for(const u of [a,b,m])run(s,u,'initializeUser',{country:'SE',accepted:true},now);
 const {id}=run(s,a,'reserveUpload',{requestId:'a'.repeat(32)},now);
 run(s,a,'finishUpload',{driftId:id,success:true},now);
 assert.equal(s.drifts[id].status,'pending');
 run(s,m,'reviewUpload',{driftId:id,approve:true},now);
 run(s,b,'openIncoming',{},now);
 run(s,b,'interact',{driftId:id,action:'reported',reason:'Violence'},now);
 run(s,m,'reviewReport',{reportId:s.drifts[id].reports[0].id,confirm:false},now);
 assert.equal(s.drifts[id].status,'active');
 assert.equal(s.users.a.confirmedViolations||0,0);
});
