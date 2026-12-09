import sharp from 'sharp';
import {ApiError} from './engine.js';
import {checkRelease} from './updates.js';
import {localDecision} from './moderation.js';
import {changeRecordsV3 as changeRecords} from './records.js';
import {drainGarbage} from './cleanup.js';
import {runMaintenance} from './maintenance.js';
import {deliverNotifications} from './notifications.js';
const files='/storage/buckets/ripple_photos/files';
export default async ({req,res,error})=>{
 let stage='authentication';
 const endpoint=process.env.APPWRITE_FUNCTION_API_ENDPOINT,project=process.env.APPWRITE_FUNCTION_PROJECT_ID,key=req.headers['x-appwrite-key'],jwt=req.headers['x-appwrite-user-jwt'];
 const call=async(path,{method='GET',body,jwtOnly=false,binary=false}={})=>{
  const headers={'accept':'application/json','x-appwrite-response-format':'2.7.2','x-appwrite-project':project,...(jwtOnly?{'x-appwrite-jwt':jwt}:{'x-appwrite-key':key})};
  if(body&&!(body instanceof FormData)){headers['content-type']='application/json';body=JSON.stringify(body);}
  const r=await fetch(endpoint+path,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!r.ok){const info=await r.json().catch(()=>({}));const type=typeof info.type==='string'&&/^[a-z0-9_]{1,100}$/.test(info.type)?info.type:'unknown';error('Appwrite upstream: '+stage+' '+method+' HTTP '+r.status+' '+type);const e=new ApiError('Backend '+stage+' failed (HTTP '+r.status+', '+type+')',r.status);throw e;}if(r.status===204)return {};return binary?Buffer.from(await r.arrayBuffer()):r.json();
 };
 const change=(actor,action,args)=>changeRecords(call,actor,action,args);
 try{
  if(!endpoint||!project||!key)throw new ApiError('Service unavailable',503);
  // Appwrite injects the trigger and ephemeral key; HTTP callers never dispatch maintenance.
  if(req.headers['x-appwrite-trigger']==='schedule'&&!jwt&&!req.headers['x-appwrite-user-id']){
   stage='scheduled maintenance';const {pushTasks,...result}=await runMaintenance(call,change);
   try{stage='scheduled notifications';result.notifications=await deliverNotifications(call,change,pushTasks);}catch{error('Ripple notification enqueue deferred');result.notifications={deferred:pushTasks.length};}
   return res.json({result},200,{'cache-control':'no-store'});
  }
  if(!jwt)throw new ApiError('Sign in first',401);
  const account=await call('/account',{jwtOnly:true});if(account.$id!==req.headers['x-appwrite-user-id'])throw new ApiError('Invalid identity',403);
  const actor={id:account.$id,moderator:(account.labels||[]).includes('ripplemoderator')};
  const {action,args={}}=req.bodyJson||{};if(typeof action!=='string'||!args||Array.isArray(args)||typeof args!=='object')throw new ApiError('Invalid request');
  if(['reserveUpload','finishUpload','cleanupCandidates','cleanupAck','maintenanceTick','maintenanceOrphanQueue','notificationAck'].includes(action))throw new ApiError('Internal action',403);
  let result;
  if(action==='adminResources'){
   result=await change(actor,'adminDashboard',{});
   stage='storage usage';
   try{
    let cursor,storageBytes=0,seen=0,total=null,complete=true;
    for(let n=0;n<11;n++){
     const query=new URLSearchParams();query.append('queries[]',JSON.stringify({method:'limit',values:[100]}));
     if(cursor)query.append('queries[]',JSON.stringify({method:'cursorAfter',values:[cursor]}));
     const page=await call(files+'?'+query.toString());
     if(total===null)total=page.total;else if(total!==page.total)complete=false;
     const list=Array.isArray(page.files)?page.files:[];
     seen+=list.length;
     for(const f of list){if(Number.isFinite(f.sizeOriginal))storageBytes+=f.sizeOriginal;else complete=false;}
     if(list.length<100||seen>=total)break;
     cursor=list.at(-1).$id;
    }
    result={metadataBytes:result.metadataBytes,metadataLimit:result.metadataLimit,storageFiles:total,storageBytes,storageComplete:complete&&seen===total};
   }catch{result={metadataBytes:result.metadataBytes,metadataLimit:result.metadataLimit,storageFiles:null,storageBytes:null,storageComplete:false};}
  }else if(action==='checkUpdate'){
   result=await checkRelease(process.env.RIPPLE_GITHUB_READ_TOKEN);
  }else if(action==='restoreAccount'){
   const verified=await change(actor,action,args);
   if(verified.denied)throw new ApiError(verified.limited?'Too many recovery attempts. Try again later.':'Recovery key not recognized',verified.limited?429:403);
   // No client-chosen target or admin flags. Mint only after a committed recovery check.
   stage='recovery token';
   const token=await call('/users/'+encodeURIComponent(verified.userId)+'/tokens',{method:'POST',body:{length:32,expire:120}});
   if(typeof token.$id!=='string'||typeof token.secret!=='string')throw new ApiError('Could not restore account',503);
   result={tokenId:token.$id,secret:token.secret};
  }else if(action==='sendDrift'){
   if(localDecision(args.localSafetyScore).score===null)throw new ApiError('Update Ripple to run the local photo safety check',400);
   if(typeof args.image!=='string'||args.image.length>250000)throw new ApiError('Photo too large');
   let bytes;try{bytes=await sharp(Buffer.from(args.image,'base64'),{limitInputPixels:4000000}).rotate().resize({width:900,height:900,fit:'inside',withoutEnlargement:true}).jpeg({quality:70}).toBuffer();}catch{throw new ApiError('Invalid photo');}
   if(bytes.length>180000)throw new ApiError('Photo too large');
   const reserved=await change(actor,'reserveUpload',args);
   if(reserved.existing)return res.json({result:reserved});
   if(reserved.rejected){await change(actor,'recordLocalBlock',{score:args.localSafetyScore}).catch(()=>{});throw new ApiError('Photo did not pass the current local safety policy',400);}
   const moderation=localDecision(args.localSafetyScore,reserved.policy);
   try{const form=new FormData();form.append('fileId',reserved.id);form.append('file',new Blob([bytes],{type:'image/jpeg'}),reserved.id+'.jpg');await call(files,{method:'POST',body:form});}
   catch(e){await change(actor,'finishUpload',{driftId:reserved.id,success:false}).catch(()=>{});throw new ApiError('Photo upload failed',503);}
   // If the reservation was deleted concurrently, the scheduled orphan scan will remove the unattached file.
   result=await change(actor,'finishUpload',{driftId:reserved.id,success:true,...moderation});
  }else if(action==='imageBytes'){const {fileId}=await change(actor,action,args);const bytes=await call(files+'/'+fileId+'/download',{binary:true});result={image:bytes.toString('base64')};}
  else {result=await change(actor,action,args);if(action==='deleteAccount'){await call('/users/'+actor.id+'/sessions',{method:'DELETE'}).catch(()=>{});}}
  // Committed tombstones are the sole source of truth for physical deletion.
  // Failed/timeout deletes stay queued; a missing file is already deleted.
  if(['deleteMyDrift','deleteAccount','reviewUpload','reviewReport','sendDrift'].includes(action)){
   try{stage='storage cleanup';await drainGarbage(call,change,{...actor,internal:true});}catch{error('Ripple storage cleanup deferred; queued IDs remain for retry');}
  }
  return res.json({result},200,{'cache-control':'no-store'});
 }catch(e){error('Ripple request failed: '+(e.status||500));return res.json({error:e instanceof ApiError?e.message:'Service unavailable'},e instanceof ApiError?e.status:500);}
};
