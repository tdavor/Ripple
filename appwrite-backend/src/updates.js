// Read-only release lookup. Never send the repository token to a client.
let cache;
export function selectRelease(releases){
 const candidates=[];
 for(const r of releases){
  if(r.draft||typeof r.tag_name!=='string')continue;
  const m=/^v(\d+)\.(\d+)\.(\d+)-appwrite-beta\.(\d+)$/.exec(r.tag_name);
  if(!m)continue;
  const a=(r.assets||[]).find(a=>a.name==='Ripple-arm64-v8a.apk'&&a.state==='uploaded'&&a.size>0);
  if(!a)continue;
  const version=m.slice(1).map(Number);
  if(!version.every(Number.isSafeInteger))continue;
  candidates.push({version,tag:r.tag_name,url:'https://github.com/tdavor/Ripple/releases/tag/'+r.tag_name});
 }
 candidates.sort((a,b)=>{for(let i=0;i<4;i++){const d=b.version[i]-a.version[i];if(d)return d;}return 0;});
 return candidates[0]??null;
}
export async function checkRelease(token){
 if(cache&&Date.now()-cache.at<5*60*1000)return cache.result;
 try{
  const headers={'Accept':'application/vnd.github+json','User-Agent':'Ripple-update-check','X-GitHub-Api-Version':'2022-11-28'};
  if(token)headers.Authorization='Bearer '+token;
  const r=await fetch('https://api.github.com/repos/tdavor/Ripple/releases?per_page=30',{headers,redirect:'error',signal:AbortSignal.timeout(6000)});
  if(!r.ok)return {available:false,reason:'Release feed unavailable'};
  const releases=await r.json();
  if(!Array.isArray(releases))return {available:false,reason:'Release feed unavailable'};
  const result={available:true,release:selectRelease(releases)};
  cache={at:Date.now(),result};
  return result;
 }catch{return {available:false,reason:'Release feed unavailable'};}
}
