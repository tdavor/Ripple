import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,run,LIMITS} from '../src/engine.js';
import {splitState,joinState,diffRows,changeRecords,LEGACY,RECORDS} from '../src/records.js';
const normalized=x=>JSON.parse(JSON.stringify(x));
test('partition roundtrip preserves recovery, journeys, policy and reports; one row change',()=>{
 const s=initialState(),now=Date.now(),a={id:'a'},b={id:'b'};
 for(const x of [a,b])run(s,x,'initializeUser',{country:'SE',accepted:true},now);
 run(s,a,'rotateRecoveryKey',{},now);
 const {id}=run(s,a,'reserveUpload',{requestId:'1'.repeat(32)},now);
 run(s,a,'finishUpload',{driftId:id,success:true,decision:'active',score:1},now);
 run(s,b,'openIncoming',{},now);
 run(s,b,'interact',{driftId:id,action:'reacted',emoji:'❤️'},now);
 s.aiPolicy={review:30,block:70};
 const before=splitState(s);
 assert.deepEqual(normalized(joinState(before)),normalized(s));
 s.users.a.trustScore=-10;
 assert.equal(diffRows(before,splitState(s)).length,1);
});
function mock(state){
 let live=new Map([[LEGACY,{payload:JSON.stringify(state),revision:0}]]),staged=null,fail=false;
 const copy=x=>new Map([...x].map(([k,v])=>[k,structuredClone(v)]));
 const call=async(url,{method='GET',body}={})=>{
  const [p,q='']=url.split('?'),params=new URLSearchParams(q);
  if(p==='/tablesdb/transactions'){staged=copy(live);return {$id:'tx'};}
  if(p==='/tablesdb/transactions/tx'){if(body.commit)live=staged;staged=null;return {};}
  const db=(body?.transactionId||params.get('transactionId'))?staged:live;
  if(p===LEGACY+'/revision/increment'){db.get(LEGACY).revision++;return {};}
  if(p===RECORDS&&method==='GET'){
   const qs=params.getAll('queries[]').map(JSON.parse);
   const limit=qs.find(x=>x.method==='limit')?.values[0]||100;
   const cursor=qs.find(x=>x.method==='cursorAfter')?.values[0];
   const rows=[...db].filter(([k])=>k.startsWith(RECORDS+'/')).map(([k,v])=>({$id:k.split('/').at(-1),...v})).sort((a,b)=>a.$id.localeCompare(b.$id));
   const offset=cursor?rows.findIndex(x=>x.$id===cursor)+1:0;
   return {rows:rows.slice(offset,offset+limit)};
  }
  if(method==='POST'){if(fail&&p===RECORDS)throw Error('Injected failure');db.set(p+'/'+body.rowId,structuredClone(body.data));return {};}
  if(!db.has(p)){const e=Error('missing');e.status=404;throw e;}
  if(method==='PATCH'){Object.assign(db.get(p),body.data);return {};}
  if(method==='DELETE'){db.delete(p);return {};}
  return structuredClone(db.get(p));
 };
 return {call,live:()=>live,fail:()=>fail=true,seedLayout2:state=>{live.set(LEGACY,{payload:JSON.stringify({layout:2,backup:false}),revision:0});for(const [id,payload] of splitState(state))live.set(RECORDS+'/'+id,{payload});}};
}
test('legacy migration is atomic and later reads use entity rows',async()=>{
 const s=initialState(),a={id:'a'};run(s,a,'initializeUser',{country:'SE',accepted:true});
 const db=mock(s);
 assert.equal((await changeRecords(db.call,a,'session',{})).registered,true);
 assert.equal(JSON.parse(db.live().get(LEGACY).payload).layout,undefined);
 await changeRecords(db.call,a,'rotateRecoveryKey',{});
 assert.equal(JSON.parse(db.live().get(LEGACY).payload).layout,2);
 assert.equal(JSON.parse(db.live().get(LEGACY).payload).backup,false);
 assert.ok(![...db.live().keys()].some(k=>k.endsWith('/backup-v1')));
 assert.equal((await changeRecords(db.call,a,'recoveryStatus',{})).enabled,true);
 const rows=[...db.live()].filter(([k])=>k.startsWith(RECORDS+'/')).map(([k,v])=>[k.split('/').at(-1),v.payload]);
 assert.equal(joinState(new Map(rows)).users.a.country,'SE');
});
test('failed migration rolls back legacy marker and all new records',async()=>{
 const s=initialState(),a={id:'a'};run(s,a,'initializeUser',{country:'SE',accepted:true});
 const db=mock(s);db.fail();
 await assert.rejects(changeRecords(db.call,a,'rotateRecoveryKey',{}));
 assert.equal(db.live().size,1);assert.deepEqual(JSON.parse(db.live().get(LEGACY).payload),s);
});
test('normal migration retains an exact backup, finalize removes it',async()=>{
 const s=initialState(),m={id:'m',moderator:true};run(s,m,'initializeUser',{country:'SE',accepted:true});
 const db=mock(s);
 await changeRecords(db.call,m,'adminSetPolicy',{review:30,block:70});
 const backup=[...db.live()].find(([k])=>k.endsWith('/backup-v1'));
 assert.deepEqual(JSON.parse(backup[1].payload),s);
 await changeRecords(db.call,m,'adminFinalizeMigration',{});
 assert.equal(JSON.parse(db.live().get(LEGACY).payload).backup,false);
 assert.ok(![...db.live().keys()].some(k=>k.endsWith('/backup-v1')));
});

test('100 users and 1000 photo records fit partition capacity; paginate all rows',async()=>{
 const s=initialState(),now=Date.UTC(2026,0,1),actors=Array.from({length:LIMITS.users},(_,i)=>({id:'u'+i,moderator:i===0}));
 for(const actor of actors)run(s,actor,'initializeUser',{country:'SE',accepted:true},now);
 assert.throws(()=>run(s,{id:'extra'},'initializeUser',{country:'SE',accepted:true},now),/Beta is full/);
 for(let i=0;i<LIMITS.photos;i++){
  const a=actors[i%actors.length],at=now+Math.floor(i/actors.length)*86400000;
  const {id}=run(s,a,'reserveUpload',{requestId:i.toString(16).padStart(32,'0'),localSafetyScore:.1},at);
  run(s,a,'finishUpload',{driftId:id,success:true,decision:'active',score:10},at);
 }
 for(const a of actors)s.notices[a.id]=[];
 assert.equal(splitState(s).size,1201);
 assert.throws(()=>run(s,actors[0],'reserveUpload',{requestId:'f'.repeat(32),localSafetyScore:.1},now+20*86400000),/record limit/);
 const db=mock(s);db.seedLayout2(s);
 const dashboard=await changeRecords(db.call,actors[0],'adminDashboard',{});
 assert.equal(dashboard.users,100);assert.equal(dashboard.photos,1000);assert.equal(dashboard.dailyUploadLimit,3);
});
test('three daily uploads, retry is idempotent and UTC midnight resets quota',()=>{
 const s=initialState(),a={id:'a'},now=Date.UTC(2026,0,1,23,50);
 run(s,a,'initializeUser',{country:'SE',accepted:true},now);
 for(let i=0;i<3;i++){const args={requestId:String(i).repeat(32),localSafetyScore:.1};const at=now+i*31000;const r=run(s,a,'reserveUpload',args,at);assert.equal(run(s,a,'reserveUpload',args,at).id,r.id);}
 assert.throws(()=>run(s,a,'reserveUpload',{requestId:'3'.repeat(32)},now+93000),/Daily limit/);
 assert.equal(run(s,a,'reserveUpload',{requestId:'4'.repeat(32)},now+660000).status,'processing');
 assert.equal(s.users.a.sendCount,1);
});
