import fs from 'node:fs/promises';
import {chromium} from 'file:///C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const dir='D:/KPI dashboard system/outputs/presentation-build/video-frames';
const output='D:/KPI dashboard system/outputs/videos';
const scenes=[
 [4,'CPSTL WORKFLOW DEMO','From plan to approved work','1 KPA  /  2 KPIs  /  3 activities'],
 [6,'PLAN EDITOR','Create a draft plan','Choose the department, plan owner and year. Enter a title and plan ID.','01-create'],
 [5,'PLAN EDITOR','Add one KPA','Network Operations is the only KPA, so give it 100% of the plan.','02-kpa'],
 [7,'PLAN EDITOR','Enter the first KPI','Give availability 60% of the KPA. Set a separate monthly target of 99.5%.','03-kpi'],
 [6,'PLAN EDITOR','Add the activities','Resolve network faults gets 60%. Monitoring network links gets the other 40%.','04-activity'],
 [7,'PLAN EDITOR','Add KPI 2 and check the totals','Preventive maintenance gets 40%. Its one inspection activity gets 100% of that KPI.','05-structure'],
 [5,'PLAN EDITOR','Save the draft and publish','Publish the plan so the CIO can assign the work.','06-publish'],
 [6,'HEAD OF FUNCTION','Assign the availability KPI','Choose the responsible manager and save the KPI assignment.','07-hof'],
 [7,'MANAGER','Add work and choose an owner','Enter the task title, employee, points and deadline. Save the work item.','08-task'],
 [6,'MANAGER','See the task weights','Finance Wi-Fi has 1 point. The new office has 3. Their shares are 25% and 75%.','09-shares'],
 [6,'EMPLOYEE','Submit completed work','Describe what was fixed and how the team tested it. Submit the evidence.','10-submit'],
 [6,'MANAGER','Review and approve','Check the evidence, choose Approve completed work and save the decision.','11-review'],
 [6,'APPROVED COMPLETION','One approved point out of four','The Finance task contributes 25% to the Resolve network faults activity.','12-approved'],
 [7,'KPI ROLL-UP','The first KPI reaches 15%','The activity is 60% of its KPI. 60% × 25% = 15% approved KPI completion.','13-rollup'],
 [8,'ANNUAL PLAN','The CIO plan gains 9 percentage points','100% KPA × 60% KPI × 60% activity × 25% approved work = 9%.']
];
await fs.mkdir(output,{recursive:true});
const images={};
for(const [,,,,name] of scenes)if(name) images[name]='data:image/png;base64,'+(await fs.readFile(dir+'/'+name+'.png')).toString('base64');
const browser=await chromium.launch({channel:'chrome',args:['--disable-background-timer-throttling']});
try{
const page=await browser.newPage({viewport:{width:1600,height:900}});
await page.setContent('<canvas width="1600" height="900"></canvas><style>body{margin:0}</style>');
await page.evaluate(async ({scenes,images})=>{
 const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');
 const loaded={};
 await Promise.all(Object.entries(images).map(async ([key,src])=>{const im=new Image();im.src=src;await im.decode();loaded[key]=im;}));
 function rect(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
 function line(value,x,y,size,color,bold=false){ctx.font=(bold?'bold ':'')+size+'px Arial';ctx.fillStyle=color;ctx.fillText(value,x,y);}
 function wrap(value,x,y,w,size,color){ctx.font=size+'px Arial';let current='';for(const word of value.split(' ')){const next=current?current+' '+word:word;if(current&&ctx.measureText(next).width>w){line(current,x,y,size,color);current=word;y+=size*1.24;}else current=next;}line(current,x,y,size,color);}
 function draw(index,progress){
   const [,tag,title,caption,key]=scenes[index];
   rect(0,0,1600,900,'#13273D');rect(0,0,1600,8,'#C62822');
   line('CPSTL  /  '+tag,48,51,23,'#B9CEE3',true);line(String(index+1).padStart(2,'0')+' / '+scenes.length,1420,51,23,'#B9CEE3',true);
   line(title,48,120,49,'#FFFFFF',true);
   rect(48,151,1504,582,'#EAF0F6');
   if(key){
      const im=loaded[key], scale=Math.min(1390/im.width,550/im.height);
      const w=im.width*scale,h=im.height*scale;
      ctx.drawImage(im,(1600-w)/2,151+(582-h)/2,w,h);
   }else if(index===0){
     line('PLAN',135,410,58,'#13273D',true);line('→',340,410,54,'#C62822',true);line('ASSIGN',440,410,58,'#13273D',true);line('→',701,410,54,'#C62822',true);line('REVIEW',799,410,58,'#13273D',true);line('→',1070,410,54,'#C62822',true);line('RESULT',1175,410,58,'#13273D',true);
     line('A network support example using the CPSTL application',135,516,38,'#496784');
   }else{
     const nodes=[['100%','KPA'],['60%','KPI'],['60%','Activity'],['25%','Approved']];
     nodes.forEach(([weight,kind],i)=>{const x=141+i*306;line(weight,x,390,67,'#13273D',true);line(kind,x,445,34,'#496784');if(i<3)line('×',x+210,388,58,'#C62822');});
     line('9 percentage points of approved work in the annual plan',141,583,40,'#247B60',true);
   }
   wrap(caption,48,790,1500,32,'#FFFFFF');rect(48,868,1504,5,'#496784');rect(48,868,1504*progress,5,'#F15B53');
 }
 draw(0,0);
 const stream=canvas.captureStream(24);
 const mime=['video/mp4;codecs=avc1.420034','video/mp4','video/webm;codecs=vp9'].find(m=>MediaRecorder.isTypeSupported(m));
 const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4800000});
 const chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
 window.recorded=new Promise(resolve=>recorder.onstop=()=>resolve(new Blob(chunks,{type:mime})));
 const duration=scenes.reduce((sum,s)=>sum+s[0],0), start=performance.now();
 recorder.start(1000);
 function tick(now){let seconds=(now-start)/1000;if(seconds>=duration){recorder.stop();return;}let index=0,within=seconds;while(within>=scenes[index][0])within-=scenes[index++][0];draw(index,seconds/duration);requestAnimationFrame(tick);}
 requestAnimationFrame(tick);
}, {scenes,images});
const result=await page.evaluate(async()=>{const blob=await window.recorded;const link=URL.createObjectURL(blob);const video=document.createElement('video');video.src=link;await new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=reject;}); const data=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob);});return {data,mime:blob.type,duration:video.duration,w:video.videoWidth,h:video.videoHeight};});
const extension=result.mime.includes('mp4')?'mp4':'webm';
await fs.writeFile(output+'/CPSTL Workflow Demo.'+extension,Buffer.from(result.data,'base64'));
console.log(JSON.stringify({format:extension,duration:result.duration,width:result.w,height:result.h}));
}finally{await browser.close();}
