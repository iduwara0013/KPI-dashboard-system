import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'file:///C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),assets=path.join(root,'assets'),baseURL='http://127.0.0.1:5185';
const manifest=JSON.parse(await fs.readFile(path.join(root,'capture-manifest.json'),'utf8'));
const browser=await chromium.launch({channel:'chrome',headless:true});
async function actor(epf){const c=await browser.newContext({baseURL,viewport:{width:1440,height:960}});await c.request.get('/api/session');const k=(await c.cookies()).find(x=>x.name==='XSRF-TOKEN');const r=await c.request.post('/api/login',{headers:{'X-XSRF-TOKEN':decodeURIComponent(k.value)},data:{email:epf,password:'Demo-Only-2026!'}});if(!r.ok())throw Error(await r.text());return{c,p:await c.newPage()};}
async function save(name,locator){const dest=path.join(assets,name+'.png');await locator.screenshot({path:dest});manifest.screens[name]=dest;console.log(name);}
try{
 const a=await actor('SYS001');await a.p.goto('/admin/reporting');await a.p.waitForLoadState('networkidle');await a.p.locator('select').first().selectOption({label:'Information Systems'});await a.p.waitForLoadState('networkidle');await save('department-structure',a.p.locator('.department-reporting'));
 const m=await actor('16503');await m.p.goto('/delivery/activities');await m.p.getByLabel('Search delivery work').fill(manifest.facts.mainActivity);await m.p.getByRole('button',{name:'Manage work items',exact:true}).click();await m.p.locator('.ongoing-work-items').waitFor();await save('work-items-only',m.p.locator('.ongoing-work-items'));await save('work-summary-only',m.p.locator('.ongoing-work-summary'));
 await fs.writeFile(path.join(root,'capture-manifest.json'),JSON.stringify(manifest,null,2));
}finally{await browser.close();}
