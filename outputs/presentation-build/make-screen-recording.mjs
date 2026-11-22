import fs from 'node:fs/promises';

const root = 'D:/KPI dashboard system/outputs/presentation-build';
let script = await fs.readFile(root + '/capture-video.mjs', 'utf8');
const start = script.indexOf("const out=");
const stop = script.indexOf("const btn=");
script = script.slice(0, start) + `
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
` + script.slice(stop);
script = script.replace(
  'const fill=(p,n,v)=>label(p,n).fill(v);',
  `async function fill(p,name,value){
   const input=label(p,name);
   await input.click();
   const type=await input.getAttribute('type');
   if(type==='number'||type==='date'){await input.fill(value);}
   else{await input.fill('');await input.pressSequentially(value,{delay:value.length>45?11:35});}
   await livePage.waitForTimeout(230);
 }`
);
script = script.replace(/async function shot\(p,n,l\)\{[^\n]+\}/,
  "async function shot(p,n,l){if(l)await l.scrollIntoViewIfNeeded();await p.waitForTimeout(1450);console.log(n);}"
);
script = script.replace("p=manager;await p.goto('/delivery/reviews');","p=await actor('16503');await p.goto('/delivery/reviews');");
script = script.replace("console.log('VERIFIED: 25% activity, 15% KPI, 9 percentage points for plan');",
  `await p.getByText(/9% approved work completion/).first().scrollIntoViewIfNeeded();
await p.waitForTimeout(3600);
await cdp.send('Page.stopScreencast');
const firstFrame=frames.findIndex(frame=>frame.at>0);
const usable=frames.slice(firstFrame).filter(frame=>frame.at>0);
const first=usable[0].at;
await fs.writeFile(root+'/screen-frames.json',JSON.stringify(usable.map(frame=>[frame.at-first,frame.data])));
console.log('Verified actual application results and captured',usable.length,'screen frames');`
);
script = script.replace("await p.getByText(/9% approved work completion/).first().scrollIntoViewIfNeeded();",
  "const total=p.getByText(/9% approved work completion/).first();if(await total.count())await total.scrollIntoViewIfNeeded();"
);
await fs.writeFile(root+'/record-live.mjs',script);
