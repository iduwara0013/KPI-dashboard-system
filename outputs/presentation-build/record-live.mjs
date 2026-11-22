import fs from 'node:fs/promises';
import {chromium} from 'file:///C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const root='D:/KPI dashboard system/outputs/presentation-build';
const people=JSON.parse(await fs.readFile(root+'/people.json','utf8'));
const id=epf=>String(people.find(p=>p.employee_number===epf).id);
const browser=await chromium.launch({channel:'chrome'});

const out=root+'/video-frames';
const title='Network Support Demo';
const kpiA='Maintain network availability', kpiB='Complete preventive maintenance';
const workA='Restore Finance Wi-Fi',workB='Connect the new office';
const due='2027-12-20';
const context=await browser.newContext({baseURL:'http://127.0.0.1:5187',viewport:{width:1440,height:960}});
await context.addInitScript(()=>{
  addEventListener('pointermove',event=>{
    let ring=document.getElementById('demo-pointer');
    if(!ring){
      ring=document.createElement('div');ring.id='demo-pointer';
      Object.assign(ring.style,{position:'fixed',width:'18px',height:'18px',border:'2px solid #bd211d',background:'#fff6',borderRadius:'50%',pointerEvents:'none',zIndex:'2147483647',transform:'translate(-50%,-50%)'});
      document.body.append(ring);
    }
    ring.style.left=event.clientX+'px';ring.style.top=event.clientY+'px';
  });
});
const livePage=await context.newPage();
livePage.setDefaultTimeout(12000);
const cdp=await context.newCDPSession(livePage);
const frames=[];
cdp.on('Page.screencastFrame',({sessionId,data,metadata})=>{
  frames.push({data,at:metadata.timestamp});
  void cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
});
await cdp.send('Page.startScreencast',{format:'jpeg',quality:79,maxWidth:1440,maxHeight:960,everyNthFrame:1});
async function actor(epf){
  await context.clearCookies();
  await context.request.get('/api/session');
  const token=(await context.cookies()).find(x=>x.name==='XSRF-TOKEN');
  const response=await context.request.post('/api/login',{headers:{'X-XSRF-TOKEN':decodeURIComponent(token.value)},data:{email:epf,password:'Demo-Only-2026!'}});
  if(!response.ok())throw Error(await response.text());
  return livePage;
}
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const label=(p,name)=>p.getByLabel(new RegExp('^'+name.replace(/[()]/g,'.')));
const dialog=p=>p.getByRole('dialog');
async function fill(p,name,value){
   const input=label(p,name);
   await input.click();
   const type=await input.getAttribute('type');
   if(type==='number'||type==='date'){await input.fill(value);}
   else{await input.fill('');await input.pressSequentially(value,{delay:value.length>45?11:35});}
   await livePage.waitForTimeout(230);
 }
async function shot(p,n,l){if(l)await l.scrollIntoViewIfNeeded();await p.waitForTimeout(1450);console.log(n);}
async function closeWait(p){await dialog(p).waitFor({state:'hidden'});}
let p;
try{
if(!process.argv.includes('--result')){
if(!process.argv.includes('--resume')){
p=await actor('17568');await p.goto('/planning/plans');
let saved=p.getByRole('button',{name:new RegExp(title)});
if(!await saved.count()){
 await btn(p,'Create plan').click();const d=dialog(p);
 await label(d,'Department').selectOption({label:'Information Systems'});
 await fill(d,'Plan title',title);await fill(d,'Find plan owner by EPF','14673');await fill(d,'Performance year','2027');await fill(d,'Plan ID','VIDEO-NETWORK-2027');
 await shot(p,'01-create',d);await btn(d,'Create draft').click();
}else{await saved.click();}
await btn(p,'Add KPA').click();const kpa=p.locator('.kpa-editor').last();
await fill(kpa,'KPA title','Network Operations');await fill(kpa,'Weight in personal plan','100');
await shot(p,'02-kpa',kpa.locator('.kpa-fields'));
async function addKpi(title,weight,target,unit,frequency){
 await btn(kpa,'Add KPI').click();const k=kpa.locator('.kpi-editor').last();
 await fill(k,'KPI title',title);await fill(k,'Weight within KPA',weight);await fill(k,'Target value',target);
 await label(k,'Target unit').selectOption(unit);await label(k,'Monitoring frequency').selectOption(frequency);await label(k,'Target direction').selectOption('higher');return k;
}
async function addActivity(k,title,weight){
 await btn(k,'Add activity').click();const a=k.locator('.activity-editor').last();
 await fill(a,'Activity description',title);await fill(a,'Weight within KPI',weight);await fill(a,'Due date (optional)',due);return a;
}
const a=await addKpi(kpiA,'60','99.5','percent','Monthly');
await shot(p,'03-kpi',a.locator('.kpi-fields'));
const aa=await addActivity(a,'Resolve network faults','60');await shot(p,'04-activity',aa);
const ab=await addActivity(a,'Monitor network links','40');
for(const x of [aa,ab])if(await x.getAttribute('open')!==null)await x.locator('summary').click();
await a.locator(':scope > summary').click();
const b=await addKpi(kpiB,'40','4','count','Annually');
const ba=await addActivity(b,'Inspect switches and access points','100');
if(await ba.getAttribute('open')!==null)await ba.locator('summary').click();
await b.locator(':scope > summary').click();
await shot(p,'05-structure',kpa);
await btn(p,'Save draft').click();await btn(p,'Publish plan').click();await shot(p,'06-publish',dialog(p));await btn(p,'Publish now').click();await closeWait(p);
p=await actor('14673');await p.goto('/hof/activities');await label(p,'Performance year').selectOption('2027');
const card=p.locator('.mixed-kpi-card').filter({hasText:kpiA});
await btn(card,'Assign KPI').click();let d=dialog(p);
await btn(d,'Manager').click();await label(d,'Responsible manager').selectOption(id('16503'));
await shot(p,'07-hof',d);await btn(d,'Save KPI assignment').click();await closeWait(p);
}
p=await actor('16503');await p.goto('/delivery/activities');await label(p,'Search delivery work').fill('Resolve network faults');
const branch=p.locator('.assigned-area').filter({hasText:'Resolve network faults'});await btn(branch,process.argv.includes('--resume')?'Manage work items':'Create task breakdown').click();let d=dialog(p);
async function addWork(title,epf,points,screen){
 await fill(d,'Work item title',title);await label(d,'Work item owner').selectOption(id(epf));await fill(d,'Work points',points);
 await fill(d,'Work item deadline','2027-01-20');await fill(d,'Work instructions','Test connectivity and record the result.');await fill(d,'Reason for this work change','New network support request.');
 if(screen)await shot(p,screen,d.locator('fieldset'));
 await btn(d,'Save work item').click();await closeWait(p);await btn(branch,'Manage work items').click();await d.locator('.ongoing-work-items article').filter({hasText:title}).waitFor();
}
await d.locator('.ongoing-work-items').waitFor({state:'attached'});if(!await d.getByText(workA,{exact:true}).count())await addWork(workA,'17611','1','08-task');await btn(d,'Add work item').click();if(!await d.getByText(workB,{exact:true}).count())await addWork(workB,'17612','3');await shot(p,'09-shares',d.locator('.ongoing-work-items'));
const manager=p;
p=await actor('17611');await p.goto('/delivery/tasks');const task=p.locator('.task-card').filter({hasText:workA});await btn(task,'Submit completed work').click();d=dialog(p);
await fill(d,'Evidence / completed work summary','Finance Wi-Fi is back online. Staff connected and the access test passed.');
await shot(p,'10-submit',d);await btn(d,'Submit for review').click();await closeWait(p);
p=await actor('16503');await p.goto('/delivery/reviews');await btn(p.locator('.task-card').filter({hasText:workA}),'Review submission').click();
await shot(p,'11-review',dialog(p));await btn(p,'Save review decision').click();await closeWait(p);
await p.goto('/delivery/activities');await label(p,'Search delivery work').fill('Resolve network faults');await btn(branch,'Manage work items').click();d=dialog(p);
await d.locator('.ongoing-work-summary').getByText('25%',{exact:true}).waitFor();await shot(p,'12-approved',d.locator('.ongoing-work-summary'));
}
p=await actor('14673');await p.goto('/hof/activities');await label(p,'Performance year').selectOption('2027');
const resultCard=p.locator('.mixed-kpi-card').filter({hasText:kpiA}); await resultCard.getByText(/15% approved completion/).waitFor();await shot(p,'13-rollup',resultCard);const total=p.getByText(/9% approved work completion/).first();if(await total.count())await total.scrollIntoViewIfNeeded();
await p.waitForTimeout(3600);
await cdp.send('Page.stopScreencast');
const firstFrame=frames.findIndex(frame=>frame.at>0);
const usable=frames.slice(firstFrame).filter(frame=>frame.at>0);
const first=usable[0].at;
await fs.writeFile(root+'/screen-frames.json',JSON.stringify(usable.map(frame=>[frame.at-first,frame.data])));
console.log('Verified actual application results and captured',usable.length,'screen frames');
}catch(e){if(p)await p.screenshot({path:out+'/error.png'});throw e;}finally{await browser.close();}





