import sharp from 'sharp';
import {scanPhoto} from '../src/moderation.js';
const started=Date.now();
const jpeg=await sharp({create:{width:320,height:240,channels:3,background:{r:35,g:100,b:150}}}).jpeg().toBuffer();
const result=await scanPhoto(jpeg);
console.log('Ripple AI selftest:',JSON.stringify({...result,elapsedMs:Date.now()-started}));
if(result.score===null)process.exitCode=1;
