import fs from 'node:fs/promises';
import {chromium} from 'file:///C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';

const root='D:/KPI dashboard system/outputs';
const frames=JSON.parse(await fs.readFile(root+'/presentation-build/screen-frames.json','utf8'));
if(frames.length<60)throw Error('Incomplete screen recording');
let time=0;
const timeline=frames.map(([at,data],i)=>{
 if(i)time+=Math.min(3,Math.max(0,at-frames[i-1][0]))/1.16;
 return [time,data];
});
const browser=await chromium.launch({channel:'chrome',args:['--disable-background-timer-throttling']});
try{
 const page=await browser.newPage();
 await page.setContent('<canvas width="1440" height="960"></canvas>');
 await page.evaluate(()=>{window.framesToEncode=[];});
 for(let i=0;i<timeline.length;i+=35){
   await page.evaluate(batch=>{window.framesToEncode.push(...batch);},timeline.slice(i,i+35));
 }
 await page.evaluate(async()=>{
   const canvas=document.querySelector('canvas');
   const ctx=canvas.getContext('2d',{alpha:false});
   const sequence=window.framesToEncode;
   function decode(i){
     if(i>=sequence.length)return null;
     const frame=new Image();
     frame.src='data:image/jpeg;base64,'+sequence[i][1];
     return frame.decode().then(()=>frame);
   }
   let index=0;
   let frame=await decode(0);
   let pending=decode(1);
   function paint(){ctx.drawImage(frame,0,0,canvas.width,canvas.height);}
   paint();
   const mime=['video/mp4;codecs=avc1.420034','video/mp4','video/webm;codecs=vp9'].find(type=>MediaRecorder.isTypeSupported(type));
   const recorder=new MediaRecorder(canvas.captureStream(24),{mimeType:mime,videoBitsPerSecond:5000000});
   const chunks=[];
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   window.videoResult=new Promise(resolve=>recorder.onstop=()=>resolve(new Blob(chunks,{type:mime})));
   const length=sequence.at(-1)[0]+4;
   recorder.start(1000);
   const start=performance.now();
   async function tick(now){
     const elapsed=(now-start)/1000;
     if(elapsed>=length){recorder.stop();return;}
     let nextIndex=index;
     while(nextIndex+1<sequence.length&&sequence[nextIndex+1][0]<=elapsed)nextIndex++;
     if(nextIndex!==index){
       frame=await (nextIndex===index+1?pending:decode(nextIndex));
       index=nextIndex;
       pending=decode(index+1);
     }
     paint();
     requestAnimationFrame(tick);
   }
   requestAnimationFrame(tick);
 },);
 const result=await page.evaluate(async()=>{
  const blob=await window.videoResult;
  const video=document.createElement('video');video.src=URL.createObjectURL(blob);
  await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=()=>reject(Error('Video cannot be decoded'));});
  const preview=[];
  for(const part of [0.12,0.48,0.74,0.95]){
    const t=video.duration*part;
    if(!Number.isFinite(t))continue;
    await new Promise(resolve=>{video.onseeked=resolve;video.currentTime=t;});
    const frame=document.createElement('canvas');frame.width=720;frame.height=480;
    frame.getContext('2d').drawImage(video,0,0,720,480);preview.push(frame.toDataURL().split(',')[1]);
  }
  const output=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(blob);});
  return {output,preview,mime:blob.type,duration:video.duration,width:video.videoWidth,height:video.videoHeight};
 });
 const ext=result.mime.includes('mp4')?'mp4':'webm';
 const name='CPSTL Live System Walkthrough.'+ext;
 await fs.mkdir(root+'/videos',{recursive:true});
 await fs.writeFile(root+'/videos/'+name,Buffer.from(result.output,'base64'));
 for(const [i,frame] of result.preview.entries())await fs.writeFile(root+'/presentation-build/live-preview-'+i+'.png',Buffer.from(frame,'base64'));
 console.log({name,seconds:result.duration,width:result.width,height:result.height,frames:frames.length});
}finally{await browser.close();}
