import fs from 'node:fs/promises';
import {chromium} from 'file:///C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const root='D:/KPI dashboard system/outputs';
const name=(await fs.readdir(root+'/videos')).find(x=>/^CPSTL Workflow Demo\.(mp4|webm)$/.test(x));
if(!name)throw Error('Missing video');
const bytes=(await fs.readFile(root+'/videos/'+name)).toString('base64');
const browser=await chromium.launch({channel:'chrome'});
try{
 const page=await browser.newPage();
 const result=await page.evaluate(async ({bytes,name})=>{
 const vid=document.createElement('video');vid.preload='auto';vid.src='data:video/'+name.split('.').at(-1)+';base64,'+bytes;
 await new Promise((r,j)=>{vid.onloadeddata=r;vid.onerror=()=>j(Error('Video failed to decode'));});
 if(vid.duration===Infinity){await new Promise(r=>{vid.onseeked=r;vid.currentTime=10000;});}
 const canvas=document.createElement('canvas');canvas.width=800;canvas.height=450;
 const ctx=canvas.getContext('2d');const samples=[];
 for(const t of [2,12,49,69,88]){
 await new Promise(r=>{vid.onseeked=r;vid.currentTime=t;});
 ctx.drawImage(vid,0,0,800,450);samples.push(canvas.toDataURL('image/png').split(',')[1]);
 }
 return {duration:vid.duration,width:vid.videoWidth,height:vid.videoHeight,samples};
 },{bytes,name});
 if(result.width!==1600||result.height!==900||result.duration<90)throw Error('Unexpected video metadata');
 for(const [i,sample] of result.samples.entries())await fs.writeFile(root+'/presentation-build/video-frames/check-'+i+'.png',Buffer.from(sample,'base64'));
 console.log({name,duration:result.duration,width:result.width,height:result.height});
}finally{await browser.close();}
