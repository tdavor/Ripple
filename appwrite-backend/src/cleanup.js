// Cleanup is deliberately bounded, idempotent and only uses committed garbage IDs.
const files='/storage/buckets/ripple_photos/files';
export async function drainGarbage(call,change,actor){
 const {ids}=await change(actor,'cleanupCandidates',{});
 const done=[];
 // Parallel bounded deletion avoids multiplying upstream request timeouts.
 await Promise.all(ids.map(async id=>{
  if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))return;
  try{await call(files+'/'+encodeURIComponent(id),{method:'DELETE'});done.push(id);}
  catch(e){if(e.status===404)done.push(id);}
 }));
 if(done.length)await change(actor,'cleanupAck',{ids:done});
 return {deleted:done.length,pending:ids.length-done.length};
}
