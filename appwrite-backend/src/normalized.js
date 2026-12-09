import {ApiError,LIMITS} from './engine.js';
import {createHash} from 'node:crypto';
const prefix='/tablesdb/ripple/tables/';
export const TABLES=['ripple_records','users','photos','journeys','reactions','reports','cleanup_queue','notifications'];
const path=t=>prefix+t+'/rows';
const composite=(t,id)=>t+'/'+id;
const hash=(t,id)=>createHash('sha256').update(t+':'+id).digest('hex').slice(0,32);
const key=(t,id)=>composite(t,hash(t,id));
const control='ripple_records/meta',queue='cleanup_queue/pending';
const maxRows=2+2*LIMITS.users+4*LIMITS.photos;
const maxBytes=LIMITS.metadataBytes;
const PAGE=100;
function params(tx,queries=[]){const q=new URLSearchParams();if(tx)q.set('transactionId',tx);for(const x of queries)q.append('queries[]',JSON.stringify(x));return q.size?'?'+q.toString():'';}
function put(map,k,value,creatorId){map.set(k,JSON.stringify({payload:JSON.stringify(value),...(creatorId!==undefined?{creatorId}:{})}));}
export function splitV3(s){
 const rows=new Map(),meta={...s};for(const k of ['users','drifts','notices','garbage'])delete meta[k];
 put(rows,control,meta);put(rows,queue,{ids:s.garbage||[]});
 for(const [id,value] of Object.entries(s.users))put(rows,key('users',id),{id,value});
 for(const [id,value] of Object.entries(s.notices))put(rows,key('notifications',id),{id,value});
 for(const [id,d] of Object.entries(s.drifts)){
  const {events=[],reports=[],...photo}=d;
  put(rows,key('photos',id),{id,value:photo},d.creatorId);
  const journey=[],reactions=[];
  events.forEach((event,index)=>(event.action==='reacted'?reactions:journey).push({index,event}));
  if(journey.length)put(rows,key('journeys',id),{id,value:journey});
  if(reactions.length)put(rows,key('reactions',id),{id,value:reactions});
  if(reports.length)put(rows,key('reports',id),{id,value:reports});
 }
 let bytes=0;
 for(const raw of rows.values()){const n=Buffer.byteLength(raw);if(n>262144)throw new ApiError('Individual metadata record limit reached',429);bytes+=n;}
 if(bytes>maxBytes||rows.size>maxRows)throw new ApiError('Beta metadata capacity reached',429);
 return rows;
}
export function joinV3(rows){
 const s={users:Object.create(null),drifts:Object.create(null),notices:Object.create(null)};
 const extras=new Map();
 for(const [k,raw] of rows){
  const record=JSON.parse(raw),v=JSON.parse(record.payload);
  if(k===control){if(!Array.isArray(v.deletedAccounts)||['users','drifts','notices','garbage'].some(x=>Object.hasOwn(v,x)))throw Error('Invalid v3 control');Object.assign(s,v);continue;}
  if(k===queue){if(!Array.isArray(v.ids))throw Error('Invalid cleanup queue');s.garbage=v.ids;continue;}
  const t=k.split('/')[0];
  if(typeof v.id!=='string'||key(t,v.id)!==k)throw Error('Invalid v3 record ID');
  if(t==='users')s.users[v.id]=v.value;
  else if(t==='notifications')s.notices[v.id]=v.value;
  else if(t==='photos'){if(v.value.id!==v.id||v.value.creatorId!==record.creatorId)throw Error('Invalid photo owner');s.drifts[v.id]={...v.value,events:[],reports:[]};}
  else if(['journeys','reactions','reports'].includes(t)){if(!extras.has(v.id))extras.set(v.id,{});extras.get(v.id)[t]=v.value;}
  else throw Error('Unknown v3 table');
 }
 if(!rows.has(control)||!rows.has(queue))throw Error('Missing v3 control or cleanup queue');
 for(const [id,x] of extras){const d=s.drifts[id];if(!d)throw Error('Missing photo for related records');d.events=[...(x.journeys||[]),...(x.reactions||[])].sort((a,b)=>a.index-b.index).map(x=>x.event);d.reports=x.reports||[];}
 return s;
}
function asRaw(t,row){const d=row.data??row;if(typeof d.payload!=='string')throw Error('Invalid row payload');return JSON.stringify({payload:d.payload,...(t==='photos'?{creatorId:d.creatorId}:{})});}
async function get(call,k,tx){const [t,id]=k.split('/');try{return [k,asRaw(t,await call(path(t)+'/'+encodeURIComponent(id)+params(tx)))];}catch(e){if(e.status===404&&k!==control&&k!==queue)return null;throw e;}}
async function list(call,t,tx,queries=[]){
 const rows=new Map();let cursor;
 for(let page=0;page<=Math.ceil(maxRows/PAGE);page++){
  const result=await call(path(t)+params(tx,[...queries,{method:'limit',values:[PAGE]},...(cursor?[{method:'cursorAfter',values:[cursor]}]:[])]));
  if(!Array.isArray(result.rows))throw Error('Invalid v3 page');
  for(const row of result.rows){const k=composite(t,row.$id);if(rows.has(k))throw Error('Duplicate v3 row');rows.set(k,asRaw(t,row));}
  if(rows.size>maxRows)throw new ApiError('Metadata capacity reached',429);
  if(result.rows.length<PAGE)return rows;
  cursor=result.rows.at(-1).$id;
 }
 throw new ApiError('Metadata capacity reached',429);
}
const simple=new Set(['cleanupCandidates','session','aiPolicy','recoveryStatus','dailyChallenge','discoveries','imageBytes','myDrifts','journeyStats','rippleTimeline','journey','listReports']);
export async function readV3(call,tx,actor,action,args){
 if(!tx&&simple.has(action)){
  const keys=[control,queue];
  if(action!=='cleanupCandidates')keys.push(key('users',actor.id));
  if(['dailyChallenge','discoveries'].includes(action))keys.push(key('notifications',actor.id));
  if(['imageBytes','rippleTimeline','journey','listReports'].includes(action)&&typeof args.driftId==='string'){
   keys.push(key('photos',args.driftId));
   if(['rippleTimeline','journey'].includes(action))keys.push(key('journeys',args.driftId),key('reactions',args.driftId));
   if(action==='listReports')keys.push(key('reports',args.driftId));
  }
  const rows=new Map((await Promise.all(keys.map(k=>get(call,k,tx)))).filter(Boolean));
  if(['myDrifts','journeyStats'].includes(action)){const photos=await list(call,'photos',tx,[{method:'equal',attribute:'creatorId',values:[actor.id]}]);for(const x of photos)rows.set(...x);}
  return rows;
 }
 const [fixed,...tables]=await Promise.all([Promise.all([get(call,control,tx),get(call,queue,tx)]),...TABLES.filter(t=>!['ripple_records','cleanup_queue'].includes(t)).map(t=>list(call,t,tx))]);
 const rows=new Map(fixed.filter(Boolean));for(const table of tables)for(const x of table)rows.set(...x);
 if(rows.size>maxRows)throw new ApiError('Metadata capacity reached',429);
 return rows;
}
export function changesV3(before,after){
 const changes=[];
 for(const [k,v] of after)if(before.get(k)!==v)changes.push({k,data:JSON.parse(v),op:before.has(k)?'update':'create'});
 for(const k of before.keys())if(!after.has(k))changes.push({k,op:'delete'});
 return changes;
}
export async function writeV3(call,changes,tx){
 if(changes.length>80)throw new ApiError('Too many records in one transaction; contact moderator',409);
 for(const {k,data,op} of changes){
  const [t,id]=k.split('/'),url=path(t)+'/'+encodeURIComponent(id);
  if(op==='create')await call(path(t),{method:'POST',body:{rowId:id,data,permissions:[],transactionId:tx}});
  else if(op==='update')await call(url,{method:'PATCH',body:{data,transactionId:tx}});
  else await call(url+params(tx),{method:'DELETE'});
 }
}
