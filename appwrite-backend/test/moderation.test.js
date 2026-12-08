import test from 'node:test';
import assert from 'node:assert/strict';
import {run,initialState} from '../src/engine.js';
import {decision,scanPhoto} from '../src/moderation.js';
import sharp from 'sharp';
import {existsSync} from 'node:fs';
test('server score policy fails closed',()=>{
 assert.equal(decision([0.1,0.1,0.8]).decision,'active');
 assert.equal(decision([0.2,0.3,0.5]).decision,'pending');
 assert.equal(decision([0.4,0.5,0.1]).decision,'blocked');
 assert.equal(decision([0.1,0.1,0.1]).decision,'pending');
 assert.equal(decision([NaN,0,1]).decision,'pending');
});
test('five distinct confirmed photos suspend account; raw reports never count',()=>{
 const s=initialState(),owner={id:'owner'},recipient={id:'recipient'},mod={id:'mod',moderator:true};
 let now=Date.now();
 for(const actor of [owner,recipient,mod])run(s,actor,'initializeUser',{country:'SE',accepted:true},now);
 for(let n=0;n<5;n++){
  now+=31000;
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
test('bundled ONNX runs a synthetic safe image',{skip:!existsSync(new URL('../model/image-safety-classifier-xs.onnx',import.meta.url))},async()=>{
 const jpeg=await sharp({create:{width:320,height:240,channels:3,background:{r:35,g:100,b:150}}}).jpeg().toBuffer();
 const r=await scanPhoto(jpeg);
 assert.notEqual(r.score,null,'model must produce valid score');
});
