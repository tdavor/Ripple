// Private remote testing only. Never expose the Firebase emulator directly.
import http from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,readdirSync,renameSync,unlinkSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
const hash=s=>createHash('sha256').update(s).digest('hex');
const validCode=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const allowed=new Set(['session','initializeUser','sendDrift','openIncoming','imageBytes','interact','myDrifts','journey','deleteMyDrift','deleteAccount','dailyChallenge','rippleTimeline','journeyStats','findRescue','rescueRipple','discoveries','readDiscoveries']);
const DAY=86400000, MAX_BODY=3000000;
const authKey='AIzaSy000000000000000000000000000000000';
const defaultRoot=join(process.env.LOCALAPPDATA||homedir(),'RippleRemote');
class Failure extends Error{constructor(status,message){super(message);this.status=status;}}
function read(path){try{return JSON.parse(readFileSync(path,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function save(path,value){const tmp=path+'.'+randomBytes(8).toString('hex')+'.tmp';writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});renameSync(tmp,path);}
export function inviteStore(root=defaultRoot){
 const dir=join(root,'invites'),accounts=join(root,'accounts');mkdirSync(dir,{recursive:true,mode:0o700});mkdirSync(accounts,{recursive:true,mode:0o700});
 const path=k=>join(dir,k+'.json'),accountPath=k=>join(accounts,k+'.json');
 return {
  list(){return readdirSync(dir).filter(x=>/^[a-f0-9]{64}\.json$/.test(x)).map(x=>({id:x.slice(0,-5),...read(join(dir,x))}));},
  create(label){if(this.list().filter(x=>x.expiresAt>Date.now()).length>=20)throw Error('Maximum 20 active invitations. Revoke an old invitation first.');const code=randomBytes(32).toString('hex'),k=hash(code);save(path(k),{label:String(label||'Tester').slice(0,80),expiresAt:Date.now()+14*DAY});return {id:k,code};},
  get(k){const i=read(path(k));return i&&i.expiresAt>Date.now()?i:null;},
  revoke(k){if(!/^[a-f0-9]{64}$/.test(k))throw Error('Invalid invitation ID');if(existsSync(path(k)))unlinkSync(path(k));},
  account(k){return read(accountPath(k));},saveAccount(k,a){save(accountPath(k),a);}
 };
}
async function jsonFetch(url,body,headers={},ms=100000){
 const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(ms)});
 return {status:response.status,body:await response.json()};
}
function readBody(req){return new Promise((resolve,reject)=>{
 let total=0,chunks=[],failed=false;req.on('data',b=>{if(failed)return;total+=b.length;if(total>MAX_BODY){failed=true;reject(new Failure(413,'Request too large'));req.destroy();return;}chunks.push(b);});
 req.on('end',()=>{if(failed)return;try{const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error();resolve(obj);}catch{reject(new Failure(400,'Invalid JSON'));}});
 req.on('error',reject);req.on('aborted',()=>reject(new Failure(400,'Request interrupted')));
 });}
function reply(res,status,body){if(res.destroyed||res.headersSent)return;res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(body));}
export function createGateway({root=defaultRoot,authBase='http://127.0.0.1:9099',functionsBase='http://127.0.0.1:5001/demo-ripple/europe-west1'}={}){
 const store=inviteStore(root),cache=new Map(),busy=new Set(),limits=new Map();
 let active=0,windowStart=Date.now(),total=0;
 function rate(k){const now=Date.now();if(now-windowStart>=60000){windowStart=now;total=0;limits.clear();}if(++total>300)throw new Failure(429,'Server busy. Try again shortly.');if(k){const n=(limits.get(k)||0)+1;limits.set(k,n);if(n>60)throw new Failure(429,'Too many requests. Try again shortly.');}}
 async function token(k){
  const cached=cache.get(k);if(cached&&cached.until>Date.now())return cached.token;
  const previous=store.account(k);let r;
  if(previous){
   const response=await fetch(authBase+'/securetoken.googleapis.com/v1/token?key='+authKey,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:previous.refreshToken}),redirect:'error',signal:AbortSignal.timeout(10000)});
   const j=await response.json();
   if(!response.ok||j.user_id!==previous.uid||!j.id_token||!j.refresh_token)throw new Failure(503,'Local test account unavailable. Contact the tester administrator.');
   r={localId:j.user_id,idToken:j.id_token,refreshToken:j.refresh_token,expiresIn:j.expires_in};
  }else{
   const response=await jsonFetch(authBase+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key='+authKey,{returnSecureToken:true},{},10000);
   r=response.body;
   if(response.status!==200||!r.localId||!r.idToken||!r.refreshToken)throw new Failure(503,'Local authentication unavailable.');
  }
  // Accept only tokens obtained from our private emulator; never trust a client-supplied Firebase token.
  const claims=JSON.parse(Buffer.from(r.idToken.split('.')[1],'base64url').toString('utf8'));
  if(claims.sub!==r.localId||claims.moderator===true||claims.aud!=='demo-ripple')throw new Failure(403,'Remote account not permitted.');
  store.saveAccount(k,{uid:r.localId,refreshToken:r.refreshToken});
  cache.set(k,{token:r.idToken,until:Date.now()+Math.max(1000,Math.min(3300000,(Number(r.expiresIn)||3600)*1000-60000))});return r.idToken;
 }
 const server=http.createServer(async(req,res)=>{
  let k,locked=false;
  try{
   rate();
   if(req.method!=='POST'||!/^\/v1\/call\/[A-Za-z]+$/.test(req.url||''))throw new Failure(404,'Not found');
   const name=req.url.slice('/v1/call/'.length);if(!allowed.has(name))throw new Failure(404,'Not found');
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw new Failure(415,'JSON required');
   const code=(req.headers.authorization||'').replace(/^Bearer /,'');
   if(!validCode(code)||(k=hash(code),!store.get(k)))throw new Failure(401,'Invalid or expired tester code.');
   rate(k);
   if(active>=8||busy.has(k))throw new Failure(429,'Server busy. Try again shortly.');
   if(Number(req.headers['content-length']||0)>MAX_BODY)throw new Failure(413,'Request too large');
   busy.add(k);active++;locked=true;
   const args=await readBody(req);if(!store.get(k))throw new Failure(401,'Tester code revoked.');
   const t=await token(k);
   if(!store.get(k))throw new Failure(401,'Tester code revoked.');
   const r=await jsonFetch(functionsBase+'/'+name,{data:args},{authorization:'Bearer '+t});
   if(r.status!==200||r.body.error){const status=r.status>=400&&r.status<500?r.status:502;throw new Failure(status,status===429?'Too many requests. Try again shortly.':(status===400||status===403||status===409||status===412)?String(r.body.error?.message||'Request rejected.').slice(0,200):'Local backend request failed.');}
   const result=r.body.result??r.body.data;
   if(!result||typeof result!=='object')throw new Failure(502,'Invalid backend response.');
   if(name==='deleteAccount'){store.revoke(k);cache.delete(k);}
   reply(res,200,{result});
  }catch(e){reply(res,e instanceof Failure?e.status:503,{error:e instanceof Failure?e.message:'Local server unavailable.'});}
  finally{if(locked){active--;busy.delete(k);}}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;server.maxHeadersCount=40;return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [cmd,arg]=process.argv.slice(2),store=inviteStore();
 if(cmd==='create'){const i=store.create(arg);console.log('Invitation ID: '+i.id+'\nTester code (private, valid for 14 days): '+i.code);}
 else if(cmd==='list'){console.table(store.list().map(i=>({id:i.id,label:i.label,expires:new Date(i.expiresAt).toISOString()})));}
 else if(cmd==='revoke'){store.revoke(arg||'');console.log('Invitation revoked.');}
 else if(cmd==='serve'){createGateway().listen(8787,'127.0.0.1',()=>console.log('Ripple private tester gateway: http://127.0.0.1:8787'));}
 else{console.error('Usage: node functions/src/remote-gateway.js create "Tester name" | list | revoke ID | serve');process.exitCode=1;}
}
