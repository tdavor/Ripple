import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createGateway,inviteStore} from '../src/remote-gateway.js';
async function listen(s){await new Promise(r=>s.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+s.address().port;}
const jwt='x.'+Buffer.from(JSON.stringify({sub:'tester-uid',aud:'demo-ripple'})).toString('base64url')+'.';
test('gateway rejects admin and unknown routes, isolates tester identity, revokes invite',async t=>{
 const root=mkdtempSync(join(tmpdir(),'ripple-gateway-'));const store=inviteStore(root);const i=store.create('Tester');
 let upstream=0,auths=0;
 const auth=http.createServer((req,res)=>{auths++;res.setHeader('content-type','application/json');res.end(JSON.stringify({localId:'tester-uid',idToken:jwt,refreshToken:'private-refresh',expiresIn:'3600'}));});
 const functions=http.createServer((req,res)=>{upstream++;assert.equal(req.headers.authorization,'Bearer '+jwt);res.setHeader('content-type','application/json');res.end(JSON.stringify({result:{registered:false}}));});
 const a=await listen(auth),f=await listen(functions),g=createGateway({root,authBase:a,functionsBase:f}),u=await listen(g);
 t.after(()=>{for(const s of [g,auth,functions]){s.closeAllConnections();s.close();}rmSync(root,{recursive:true,force:true});});
 const call=(name,code)=>fetch(u+'/v1/call/'+name,{method:'POST',headers:{authorization:'Bearer '+code,'content-type':'application/json'},body:'{}'});
 assert.equal((await call('session','a'.repeat(64))).status,401);
 assert.equal((await call('moderationQueue',i.code)).status,404);
 assert.equal((await fetch(u+'/emulator/v1/projects/demo-ripple/accounts')).status,404);
 assert.equal(upstream,0);
 const r=await call('session',i.code);const body=await r.json();assert.equal(r.status,200,JSON.stringify(body));assert.deepEqual(body,{result:{registered:false}});
 assert.equal((await call('dailyChallenge',i.code)).status,200);assert.equal(auths,1);assert.equal(upstream,2);
 store.revoke(i.id);assert.equal((await call('session',i.code)).status,401);assert.equal(upstream,2);
});
test('invitations are separate and only hashes are listed',t=>{
 const root=mkdtempSync(join(tmpdir(),'ripple-invites-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const s=inviteStore(root),a=s.create('A'),b=s.create('B');assert.notEqual(a.code,b.code);assert.notEqual(a.id,a.code);assert.equal(s.list().length,2);assert.ok(!JSON.stringify(s.list()).includes(a.code));
});

test('code-free enrollment is opt-in, idempotent, bounded, and revocation survives',async t=>{
 const root=mkdtempSync(join(tmpdir(),'ripple-open-'));const store=inviteStore(root),g=createGateway({root}),u=await listen(g);
 t.after(()=>{g.closeAllConnections();g.close();rmSync(root,{recursive:true,force:true});});
 const enroll=code=>fetch(u+'/v1/enroll',{method:'POST',headers:{authorization:'Bearer '+code}});
 const {randomBytes,createHash}=await import('node:crypto'),code=randomBytes(32).toString('hex');
 assert.equal((await enroll(code)).status,403);
 store.setRegistration(true);
 assert.equal((await enroll(code)).status,200);
 assert.equal((await enroll(code)).status,200);
 store.setRegistration(false);
 assert.equal((await enroll(code)).status,200);
 assert.equal((await enroll(randomBytes(32).toString('hex'))).status,403);
 store.setRegistration(true);
 for(let i=0;i<19;i++)store.enroll(randomBytes(32).toString('hex'));
 assert.equal((await enroll(randomBytes(32).toString('hex'))).status,429);
 store.revoke(createHash('sha256').update(code).digest('hex'));
 assert.equal((await enroll(code)).status,403);
});
