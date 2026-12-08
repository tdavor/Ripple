import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,run} from '../src/engine.js';
import {selectRelease} from '../src/updates.js';
const owner={id:'owner',moderator:true}, fresh={id:'fresh'}, other={id:'other'};
test('recover the original account, preserve photo ownership, rotate and disable keys',()=>{
 const s=initialState(),now=Date.now();
 run(s,owner,'initializeUser',{country:'SE',accepted:true},now);
 run(s,other,'initializeUser',{country:'HR',accepted:true},now);
 const {id}=run(s,owner,'reserveUpload',{requestId:'a'.repeat(32)},now);
 run(s,owner,'finishUpload',{driftId:id,success:true},now);
 assert.equal(run(s,owner,'recoveryStatus').enabled,false);
 const {key}=run(s,owner,'rotateRecoveryKey',{},now);
 assert.match(key,/^[a-f0-9]{8}(?:-[a-f0-9]{8}){7}$/);
 assert.ok(!JSON.stringify(s).includes(key.replaceAll('-','')));
 assert.equal(run(s,fresh,'restoreAccount',{key},now).userId,'owner');
 assert.throws(()=>run(s,other,'restoreAccount',{key},now));
 assert.equal(run(s,owner,'myDrifts').drifts[0].id,id);
 const next=run(s,owner,'rotateRecoveryKey',{},now+31000).key;
 assert.equal(run(s,fresh,'restoreAccount',{key},now+31000).denied,true);
 assert.equal(run(s,fresh,'restoreAccount',{key:next},now+31000).userId,'owner');
 run(s,owner,'disableRecoveryKey',{},now+31000);
 assert.equal(run(s,fresh,'restoreAccount',{key:next},now+31000).denied,true);
 assert.equal(run(s,owner,'recoveryStatus').enabled,false);
});
test('failed recovery attempts are bounded; deletion revokes recovery',()=>{
 const s=initialState(),now=Date.now();
 run(s,owner,'initializeUser',{country:'SE',accepted:true},now);
 const {key}=run(s,owner,'rotateRecoveryKey',{},now);
 for(let i=0;i<5;i++)assert.equal(run(s,fresh,'restoreAccount',{key:'0'.repeat(64)},now).denied,true);
 assert.equal(run(s,fresh,'restoreAccount',{key},now).limited,true);
 run(s,owner,'deleteAccount',{},now);
 assert.equal(run(s,fresh,'restoreAccount',{key},now+16*60*1000).denied,true);
});
test('update feed excludes draft, incomplete and malformed releases, compares numeric versions',()=>{
 const r=tag=>({tag_name:tag,draft:false,assets:[{name:'Ripple-arm64-v8a.apk',state:'uploaded',size:10}]});
 const list=[r('v1.3.0-appwrite-beta.9'),r('v1.3.0-appwrite-beta.10'),{...r('v2.0.0-appwrite-beta.1'),draft:true},{...r('v3.0.0-appwrite-beta.1'),assets:[]},r('not-a-release')];
 assert.equal(selectRelease(list).tag,'v1.3.0-appwrite-beta.10');
});
