// Run only on the owner's PC with a temporary scoped project key.
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const endpoint='https://fra.cloud.appwrite.io/v1',project='6b185d1c003b46f1fb17';
const key=process.env.RIPPLE_SETUP_KEY;
if(!key){console.error('Run scripts\\Setup-Appwrite.ps1 to enter a temporary project API key privately.');process.exit(1);}
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const db='/tablesdb/ripple',table=db+'/tables/beta_state',row=table+'/rows/state',bucket='/storage/buckets/ripple_photos',fn='/functions/ripple-api';
const scopes=['rows.read','rows.write','files.read','files.write','sessions.write'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,method='GET',data){
 const headers={'X-Appwrite-Project':project,'X-Appwrite-Key':key,'Accept':'application/json'};
 if(data&&!(data instanceof FormData)){headers['Content-Type']='application/json';data=JSON.stringify(data);}
 const r=await fetch(endpoint+path,{method,headers,body:data,redirect:'error',signal:AbortSignal.timeout(60000)});
 const raw=await r.text();let result={};try{result=JSON.parse(raw);}catch{}
 if(!r.ok){const e=new Error(method+' '+path+' HTTP '+r.status+': '+String(result.message||'Request failed').split(key).join('[redacted]').slice(0,400));e.status=r.status;throw e;}return result;
}
async function ensure(get,create,body,validate=()=>true){
 let v;try{v=await api(get);}catch(e){if(e.status!==404)throw e;v=await api(create,'POST',body);}
 if(!validate(v))throw Error('Existing resource differs from safe Ripple settings: '+get+'. Inspect it in Console; no existing data was overwritten.');
 console.log('OK '+get);return v;
}
async function column(type,keyName,extra={}){
 const path=table+'/columns/'+keyName;
 await ensure(path,table+'/columns/'+type,{key:keyName,required:true,...extra},v=>v.key===keyName);
 for(let i=0;i<60;i++){const c=await api(path);if(c.status==='available')return;if(['failed','stuck'].includes(c.status))throw Error('Column failed: '+keyName);await sleep(2000);}
 throw Error('Column not ready: '+keyName+'. Run again after it becomes available.');
}
try{
 console.log('Ripple Appwrite setup: Frankfurt / '+project+'. No billing changes.');
 await ensure(db,'/tablesdb',{databaseId:'ripple',name:'Ripple',enabled:true,specification:'serverless'});
 await ensure(table,db+'/tables',{tableId:'beta_state',name:'Ripple beta state',permissions:[],rowSecurity:false,enabled:true},v=>Array.isArray(v.$permissions)&&v.$permissions.length===0&&v.rowSecurity===false);
 await column('mediumtext','payload');
 await column('integer','revision');
 await ensure(row,table+'/rows',{rowId:'state',data:{revision:0,payload:JSON.stringify({users:{},drifts:{},notices:{},garbage:[],deletedAccounts:[]})},permissions:[]},v=>typeof v.payload==='string'&&Number.isInteger(v.revision));
 await ensure(bucket,'/storage/buckets',{bucketId:'ripple_photos',name:'Ripple private photos',permissions:[],fileSecurity:false,enabled:true,maximumFileSize:180000,allowedFileExtensions:['jpg'],compression:'none',encryption:true,antivirus:true},v=>Array.isArray(v.$permissions)&&v.$permissions.length===0&&v.fileSecurity===false&&v.maximumFileSize===180000);
 await ensure(fn,'/functions',{functionId:'ripple-api',name:'Ripple API',runtime:'node-22',execute:['users'],entrypoint:'src/index.js',commands:'npm install --omit=dev',timeout:30,enabled:true,logging:true,scopes},v=>Array.isArray(v.execute)&&v.execute.length===1&&v.execute[0]==='users'&&scopes.every(s=>v.scopes?.includes(s)));
 const dir=mkdtempSync(join(tmpdir(),'ripple-appwrite-'));
 try{
  const archive=join(dir,'ripple-api.tar.gz');
  execFileSync('tar',['-czf',archive,'-C',join(root,'appwrite-backend'),'package.json','src'],{stdio:'inherit'});
  const data=new FormData();data.append('code',new Blob([readFileSync(archive)],{type:'application/gzip'}),'ripple-api.tar.gz');data.append('entrypoint','src/index.js');data.append('commands','npm install --omit=dev');data.append('activate','true');
  const deployment=await api(fn+'/deployments','POST',data);
  console.log('Deployment submitted: '+deployment.$id);
  for(let i=0;i<120;i++){const d=await api(fn+'/deployments/'+deployment.$id);console.log('Deployment: '+d.status);
   if(d.status==='ready'){const current=await api(fn);if(current.deploymentId!==deployment.$id)await api(fn+'/deployment','PATCH',{deploymentId:deployment.$id});console.log('READY: Ripple API deployment activated. Revoke the temporary setup key.');break;}
   if(['failed','canceled','cancelled'].includes(d.status))throw Error('Deployment failed. Open the function build logs in Appwrite Console.');
   if(i===119)throw Error('Deployment not yet confirmed. Check Appwrite Console before retrying.');await sleep(5000);
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
 console.log('Next: enable anonymous sign-in and add Android platform se.kutija.ripple in Appwrite Console if not already done. Install the latest configured APK and test with sample photos only.');
}catch(e){console.error(String(e.message).split(key).join('[redacted]'));process.exitCode=1;}
