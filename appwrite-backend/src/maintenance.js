import {drainGarbage} from './cleanup.js';
const actor={id:'maintenance',internal:true};
const bucket='/storage/buckets/ripple_photos/files';
const PAGE=100,MAX_ORPHANS=20,GRACE=60*60*1000;
// One bounded page per hourly invocation. No physical deletion based solely on a Storage listing.
// The engine rechecks each candidate under the database revision lock and commits its garbage ID.
export async function runMaintenance(call,change,now=Date.now()){
 const {changed,offset}=await change(actor,'maintenanceTick',{});
 const cleanup=await drainGarbage(call,change,actor);
 const q=new URLSearchParams();
 q.append('queries[]',JSON.stringify({method:'limit',values:[PAGE]}));
 q.append('queries[]',JSON.stringify({method:'offset',values:[offset]}));
 q.append('queries[]',JSON.stringify({method:'orderAsc',attribute:'$createdAt',values:[]}));
 const page=await call(bucket+'?'+q.toString());
 if(!Array.isArray(page.files))throw Error('Invalid storage page');
 const ids=page.files.filter(f=>typeof f.$id==='string'&&/^[a-f0-9]{32}$/.test(f.$id)&&Number.isFinite(Date.parse(f.$createdAt))&&Date.parse(f.$createdAt)<=now-GRACE).slice(0,MAX_ORPHANS).map(f=>f.$id);
 // Rotate through all pages, wrapping safely if deletions shrink the listing.
 // If a page has many eligible files, re-visit the next cycle, not an unbounded loop.
 const next=page.files.length<PAGE||offset+PAGE>=Number(page.total)?0:offset+PAGE;
 const {queued}=await change(actor,'maintenanceOrphanQueue',{ids,offset:next});
 return {changed,deleted:cleanup.deleted,pending:cleanup.pending,queued,nextOffset:next};
}
