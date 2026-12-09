import {createHash} from 'node:crypto';
import {splitV3,joinV3,readV3,changesV3,writeV3} from './normalized.js';
import {ApiError,run,readOnly,LIMITS} from './engine.js';
export const LEGACY='/tablesdb/ripple/tables/beta_state/rows/state';
const BACKUP='/tablesdb/ripple/tables/beta_state/rows/backup-v1';
export const RECORDS='/tablesdb/ripple/tables/ripple_records/rows';
export const METADATA_LIMIT=LIMITS.metadataBytes;
const ROW_LIMIT=262144,MAX_ROWS=1+LIMITS.users*2+LIMITS.photos,MAX_CHANGES=85,PAGE_SIZE=100;
const collections=['users','drifts','notices'];
export const recordId=(kind,id)=>kind==='meta'?'meta':kind[0]+createHash('sha256').update(kind+':'+id).digest('hex').slice(0,32);
function packed(kind,id,value){return JSON.stringify({kind,id,value});}
export function splitState(state){
 const meta={...state};for(const kind of collections)delete meta[kind];
 const rows=new Map([['meta',packed('meta','meta',meta)]]);
 for(const kind of collections)for(const [id,value] of Object.entries(state[kind]||{}))rows.set(recordId(kind,id),packed(kind,id,value));
 let bytes=0;for(const value of rows.values()){const n=Buffer.byteLength(value);if(n>ROW_LIMIT)throw new ApiError('Individual metadata record limit reached',429);bytes+=n;}
 if(bytes>METADATA_LIMIT||rows.size>MAX_ROWS)throw new ApiError('Beta metadata capacity reached',429);
 return rows;
}
export function joinState(rows){
 const state={users:Object.create(null),drifts:Object.create(null),notices:Object.create(null)};
 let meta=false;
 for(const [key,payload] of rows){
  const {kind,id,value}=JSON.parse(payload);
  if(key!==recordId(kind,id)||!value||typeof value!=='object')throw new Error('Invalid metadata record');
  if(kind==='meta'){if(meta||collections.some(k=>Object.hasOwn(value,k)))throw new Error('Invalid metadata control');Object.assign(state,value);meta=true;}
  else if(collections.includes(kind))state[kind][id]=value;
  else throw new Error('Unknown metadata record');
 }
 if(!meta||!Array.isArray(state.deletedAccounts)||!Array.isArray(state.garbage))throw new Error('Metadata control missing');
 return state;
}
export function diffRows(before,after){
 const changes=[];
 for(const [id,payload] of after)if(before.get(id)!==payload)changes.push({id,payload,op:before.has(id)?'update':'create'});
 for(const id of before.keys())if(!after.has(id))changes.push({id,op:'delete'});
 return changes;
}
const encode=encodeURIComponent;
function params(tx,queries=[]){const q=new URLSearchParams();if(tx)q.set('transactionId',tx);for(const item of queries)q.append('queries[]',JSON.stringify(item));return q.size?'?'+q.toString():'';}
function marker(row){const parsed=JSON.parse(row.payload);if(parsed.layout===2||parsed.layout===3)return parsed;if(!parsed.users||!parsed.drifts||!parsed.notices)throw new Error('Unknown legacy state');return null;}
async function getRecord(call,id,tx){
 try{const row=await call(RECORDS+'/'+encode(id)+params(tx));return [id,row.payload];}catch(e){if(e.status===404&&id!=='meta')return null;throw e;}
}
const targeted=new Set(['cleanupCandidates','session','aiPolicy','recoveryStatus','dailyChallenge','discoveries','imageBytes']);
async function readRecords(call,tx,actor,action,args){
 if(!tx&&targeted.has(action)){
  const ids=action==='cleanupCandidates'?['meta']:['meta',recordId('users',actor.id)];
  if(['dailyChallenge','discoveries'].includes(action))ids.push(recordId('notices',actor.id));
  if(action==='imageBytes'&&typeof args.driftId==='string')ids.push(recordId('drifts',args.driftId));
  return new Map((await Promise.all(ids.map(id=>getRecord(call,id)))).filter(Boolean));
 }
 const result=new Map();let cursor;
 for(let page=0;page<Math.ceil(MAX_ROWS/PAGE_SIZE)+1;page++){
  const q=[{method:'limit',values:[PAGE_SIZE]},...(cursor?[{method:'cursorAfter',values:[cursor]}]:[])];
  const response=await call(RECORDS+params(tx,q));
  if(!Array.isArray(response.rows))throw new Error('Invalid metadata page');
  for(const row of response.rows){if(result.has(row.$id)||typeof row.payload!=='string')throw new Error('Duplicate or invalid metadata row');result.set(row.$id,row.payload);}
  if(result.size>MAX_ROWS)throw new ApiError('Metadata capacity reached',429);
  if(response.rows.length<PAGE_SIZE)return result;
  cursor=response.rows.at(-1).$id;
 }
 throw new ApiError('Metadata capacity reached',429);
}
async function writeRows(call,changes,tx){
 if(changes.length>MAX_CHANGES)throw new ApiError('Too many records in one transaction; contact moderator',409);
 for(const c of changes){
  if(c.op==='create')await call(RECORDS,{method:'POST',body:{rowId:c.id,data:{payload:c.payload},permissions:[],transactionId:tx}});
  else if(c.op==='update')await call(RECORDS+'/'+encode(c.id),{method:'PATCH',body:{data:{payload:c.payload},transactionId:tx}});
  else await call(RECORDS+'/'+encode(c.id)+params(tx),{method:'DELETE'});
 }
}
// Read-only requests never migrate. The revision is rechecked after loading to avoid
// combining records from different commits. Mutation and migration share the old lock.
export async function changeRecords(call,actor,action,args){
 if(readOnly.has(action)){
  for(let retry=0;retry<3;retry++){
   const root=await call(LEGACY),layout=marker(root);
   if(!layout)return run(JSON.parse(root.payload),actor,action,args);
   const rows=await readRecords(call,null,actor,action,args);
   const end=await call(LEGACY);
   if(root.revision===end.revision&&root.payload===end.payload)return run(joinState(rows),actor,action,args);
  }
  throw new ApiError('Another request is updating Ripple. Retry.',409);
 }
 const tx=await call('/tablesdb/transactions',{method:'POST',body:{}}),txId=tx.$id,path='/tablesdb/transactions/'+encode(txId);
 try{
  await call(LEGACY+'/revision/increment',{method:'PATCH',body:{value:1,transactionId:txId}});
  const root=await call(LEGACY+params(txId)),layout=marker(root);
  const old=layout?await readRecords(call,txId,actor,action,args):new Map();
  const state=layout?joinState(old):JSON.parse(root.payload);
  const result=run(state,actor,action,args);
  const privacyChange=['deleteAccount','deleteMyDrift','rotateRecoveryKey','disableRecoveryKey','adminFinalizeMigration','reviewUpload','reviewReport'].includes(action);
  const next=splitState(state),changes=diffRows(old,next);
  if(!layout){
   // First write migrates the current live snapshot atomically. No old rows are
   // overwritten on failure. Refuse an unexpectedly large legacy migration.
   if(changes.length>MAX_CHANGES)throw new ApiError('Legacy migration too large; contact moderator',409);
   if(!privacyChange)await call(BACKUP.slice(0,BACKUP.lastIndexOf('/')),{method:'POST',body:{rowId:'backup-v1',data:{payload:root.payload,revision:root.revision},permissions:[],transactionId:txId}});
   await writeRows(call,changes,txId);
   await call(LEGACY,{method:'PATCH',body:{data:{payload:JSON.stringify({layout:2,backup:!privacyChange})},transactionId:txId}});
  }else{
   await writeRows(call,changes,txId);
   // A historic snapshot must not retain deleted users or superseded recovery secrets.
   if(layout.backup&&privacyChange){
    await call(BACKUP+params(txId),{method:'DELETE'});
    await call(LEGACY,{method:'PATCH',body:{data:{payload:JSON.stringify({layout:2,backup:false})},transactionId:txId}});
   }
  }
  await call(path,{method:'PATCH',body:{commit:true}});return result;
 }catch(e){await call(path,{method:'PATCH',body:{rollback:true}}).catch(()=>{});if(e.status===409)throw new ApiError('Another request is updating Ripple or the migration is too large. Retry or contact moderator.',409);throw e;}
 }

// Layout 3 migration uses the same revision lock and a single transaction.
// Existing legacy and v2 data is not removed unless the new rows commit atomically.
export async function changeRecordsV3(call,actor,action,args){
 if(readOnly.has(action)){
  for(let retry=0;retry<3;retry++){
   const root=await call(LEGACY),layout=marker(root);
   if(!layout)return run(JSON.parse(root.payload),actor,action,args);
   const rows=layout.layout===3?await readV3(call,null,actor,action,args):await readRecords(call,null,actor,action,args);
   const end=await call(LEGACY);
   if(root.revision===end.revision&&root.payload===end.payload)return run(layout.layout===3?joinV3(rows):joinState(rows),actor,action,args);
  }
  throw new ApiError('Another request is updating Ripple. Retry.',409);
 }
 const tx=await call('/tablesdb/transactions',{method:'POST',body:{}}),txId=tx.$id,path='/tablesdb/transactions/'+encode(txId);
 try{
  await call(LEGACY+'/revision/increment',{method:'PATCH',body:{value:1,transactionId:txId}});
  const root=await call(LEGACY+params(txId)),layout=marker(root);
  const isV3=layout?.layout===3;
  const old=isV3?await readV3(call,txId,actor,action,args):layout?await readRecords(call,txId,actor,action,args):new Map();
  const state=isV3?joinV3(old):layout?joinState(old):JSON.parse(root.payload);
  const result=run(state,actor,action,args);
  const next=splitV3(state);
  // A v2 control row is overwritten, all other old entity rows are deleted.
  const before=isV3?old:new Map([...old].map(([id,payload])=>['ripple_records/'+id,JSON.stringify({payload})]));
  const changes=changesV3(before,next);
  if(changes.length+(layout?.backup?1:0)>80)throw new ApiError('Migration or operation exceeds safe transaction capacity; contact moderator',409);
  await writeV3(call,changes,txId);
  if(!isV3){
   if(layout?.backup)await call(BACKUP+params(txId),{method:'DELETE'});
   await call(LEGACY,{method:'PATCH',body:{data:{payload:JSON.stringify({layout:3,backup:false})},transactionId:txId}});
  }
  await call(path,{method:'PATCH',body:{commit:true}});return result;
 }catch(e){await call(path,{method:'PATCH',body:{rollback:true}}).catch(()=>{});if(e.status===409)throw new ApiError('Concurrent update or safe transaction limit. Retry or contact moderator.',409);throw e;}
}
