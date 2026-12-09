import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,run} from '../src/engine.js';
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
  if(p===RECORDS&&method==='GET')return {rows:[...db].filter(([k])=>k.startsWith(RECORDS+'/')).map(([k,v])=>({$id:k.split('/').at(-1),...v}))};
  if(method==='POST'){if(fail&&p===RECORDS)throw Error('Injected failure');db.set(p+'/'+body.rowId,structuredClone(body.data));return {};}
  if(!db.has(p)){const e=Error('missing');e.status=404;throw e;}
  if(method==='PATCH'){Object.assign(db.get(p),body.data);return {};}
  if(method==='DELETE'){db.delete(p);return {};}
  return structuredClone(db.get(p));
 };
 return {call,live:()=>live,fail:()=>fail=true};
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
