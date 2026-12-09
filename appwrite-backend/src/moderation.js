import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
const digest='8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689';
let detector,busy=false;
const pending=(reason)=>({decision:'pending',score:null,reason});
export function decision(scores){
 if(!scores||scores.length!==3||!Array.from(scores).every(x=>Number.isFinite(x)&&x>=0&&x<=1)||Math.abs(Array.from(scores).reduce((a,b)=>a+b,0)-1)>0.01)return {decision:'pending',score:null};
 const unsafe=Math.min(1,scores[0]+scores[1]);
 return {decision:unsafe>=0.8?'blocked':unsafe>=0.4?'pending':'active',score:Math.round(unsafe*10000)/100};
}
async function load(){
 const ort=await import('onnxruntime-web');
 ort.env.wasm.numThreads=1;
 ort.env.wasm.proxy=false;
 const bytes=await readFile(new URL('../model/image-safety-classifier-xs.onnx',import.meta.url));
 if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('Model verification failed');
 const session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
 if(session.inputNames.length!==1||session.inputNames[0]!=='image'||session.outputNames.length!==1)throw Error('Unexpected model signature');
 return {ort,session};
}
export async function scanPhoto(jpeg){
 if(busy)return pending('busy');
 busy=true;
 let stage='model_load';
 try{
  detector??=load().catch(e=>{detector=undefined;throw e;});
  const {ort,session}=await detector,n=224;
  stage='preprocess';
  const {data,info}=await sharp(jpeg,{limitInputPixels:4000000}).removeAlpha().toColourspace('srgb').resize(n,n,{fit:'fill',kernel:'linear'}).raw().toBuffer({resolveWithObject:true});
  if(info.channels!==3||data.length!==n*n*3)throw Error('Unexpected image format');
  const input=new Float32Array(data.length);
  for(let i=0;i<n*n;i++){input[i]=data[i*3];input[n*n+i]=data[i*3+1];input[2*n*n+i]=data[i*3+2];}
  stage='inference';
  const out=await session.run({image:new ort.Tensor('float32',input,[1,3,n,n])});
  const result=out[session.outputNames[0]];
  if(result.dims.length!==2||result.dims[0]!==1||result.dims[1]!==3)throw Error('Unexpected output shape');
  stage='output';
  const evaluated=decision(result.data);
  return evaluated.score===null?pending('invalid_output'):{...evaluated,reason:'classified'};
 }catch(e){const code=typeof e?.code==='string'&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:null;return pending(code?stage+':'+code:stage);}
 finally{busy=false;}
}
