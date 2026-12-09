import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,run} from '../src/engine.js';
import {splitV3,joinV3,changesV3,readV3} from '../src/normalized.js';
import {changeRecordsV3,LEGACY,RECORDS,splitState} from '../src/records.js';
const norm=x=>JSON.parse(JSON.stringify(x));
function setup(){
 const s=initialState(),now=Date.UTC(2026,0,1),a={id:'a'},b={id:'b'},c={id:'c'};
 for(const u of [a,b,c])run(s,u,'initializeUser',{country:'SE',accepted:true},now);
 const {id}=run(s,a,'reserveUpload',{requestId:'a'.repeat(32)},now);
 run(s,a,'finishUpload',{driftId:id,success:true,decision:'active'},now);
 run(s,b,'openIncoming',{},now);
 run(s,b,'interact',{driftId:id,action:'reacted',emoji:'❤️'},now);
 run(s,b,'interact',{driftId:id,action:'forwarded'},now);
 run(s,c,'openIncoming',{},now);
 run(s,c,'interact',{driftId:id,action:'reported',reason:'Violence'},now);
 return {s,a,b,c,id};
}
test('normalized records preserve all users, counters, ordered journey, reaction and reports',()=>{
 const {s}=setup();const rows=splitV3(s);
 for(const t of ['users','photos','journeys','reactions','reports','notifications','cleanup_queue'])assert.ok([...rows.keys()].some(k=>k.startsWith(t+'/')),t);
 assert.deepEqual(norm(joinV3(rows)),norm(s));
 const old=splitV3(s);s.users.a.trustScore=-10;
 assert.equal(changesV3(old,splitV3(s)).length,1);
});
function mock(s,layout2=false){
 let live=new Map([[LEGACY,{payload:JSON.stringify(s),revision:0}]]),staged,fail=false;
 if(layout2){live.set(LEGACY,{payload:JSON.stringify({layout:2,backup:true}),revision:0});for(const [id,payload] of splitState(s))live.set(RECORDS+'/'+id,{payload});live.set(LEGACY.replace('/state','/backup-v1'),{payload:JSON.stringify(s)});}
 const copy=x=>new Map([...x].map(([k,v])=>[k,structuredClone(v)]));
 const call=async(url,{method='GET',body}={})=>{
  const [p,q='']=url.split('?'),params=new URLSearchParams(q);
  if(p==='/tablesdb/transactions'){staged=copy(live);return {$id:'tx'};}
  if(p==='/tablesdb/transactions/tx'){if(body.commit)live=staged;staged=null;return {};}
  const db=(body?.transactionId||params.get('transactionId'))?staged:live;
  if(p===LEGACY+'/revision/increment'){db.get(LEGACY).revision++;return {};}
  if(p.endsWith('/rows')&&method==='GET'){
   const qs=params.getAll('queries[]').map(JSON.parse),limit=qs.find(x=>x.method==='limit')?.values[0]||100,cursor=qs.find(x=>x.method==='cursorAfter')?.values[0],eq=qs.find(x=>x.method==='equal');
   let rows=[...db].filter(([k])=>k.startsWith(p+'/')).map(([k,v])=>({$id:k.split('/').at(-1),...v})).sort((a,b)=>a.$id.localeCompare(b.$id));
   if(eq)rows=rows.filter(r=>eq.values.includes(r[eq.attribute]));
   return {rows:rows.slice(cursor?rows.findIndex(x=>x.$id===cursor)+1:0).slice(0,limit)};
  }
  if(method==='POST'){if(fail)throw Error('Injected failure');db.set(p+'/'+body.rowId,structuredClone(body.data));return {};}
  if(!db.has(p)){const e=Error('missing');e.status=404;throw e;}
  if(method==='PATCH'){Object.assign(db.get(p),body.data);return {};}
  if(method==='DELETE'){db.delete(p);return {};}
  return structuredClone(db.get(p));
 };
 return {call,live:()=>live,fail:()=>fail=true};
}
for(const v2 of [false,true])test('atomic migration and targeted owner reads from layout '+(v2?2:1),async()=>{
 const {s,a,b,id}=setup(),db=mock(s,v2);
 await changeRecordsV3(db.call,a,'rotateRecoveryKey',{});
 assert.equal(JSON.parse(db.live().get(LEGACY).payload).layout,3);
 assert.ok(![...db.live().keys()].some(k=>k.startsWith(RECORDS+'/')&&k!==RECORDS+'/meta'));
 assert.ok(![...db.live().keys()].some(k=>k.endsWith('/backup-v1')));
 const aPhotos=await changeRecordsV3(db.call,a,'myDrifts',{});
 assert.equal(aPhotos.drifts[0].id,id);
 assert.equal((await changeRecordsV3(db.call,b,'myDrifts',{})).drifts.length,0);
 const timeline=await changeRecordsV3(db.call,a,'rippleTimeline',{driftId:id});
 assert.deepEqual(timeline.events.map(e=>e.action),['created','viewed','reacted','forwarded','viewed']);
 await changeRecordsV3(db.call,a,'deleteMyDrift',{driftId:id});
 assert.deepEqual((await changeRecordsV3(db.call,{...a,internal:true},'cleanupCandidates',{})).ids,[id]);
});
test('migration rollback preserves old live data',async()=>{
 const {s,a}=setup(),db=mock(s,true),before=norm([...db.live()]);db.fail();
 await assert.rejects(changeRecordsV3(db.call,a,'rotateRecoveryKey',{}));
 assert.deepEqual(norm([...db.live()]),before);
});
