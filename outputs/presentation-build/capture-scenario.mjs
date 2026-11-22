import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'file:///C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const baseURL='http://127.0.0.1:5185', assets=path.join(root,'assets');
const people=JSON.parse(await fs.readFile(path.join(root,'people.json'),'utf8'));
const planSource=JSON.parse(await fs.readFile(path.join(root,'plan.json'),'utf8'));
const person=epf=>people.find(row=>row.employee_number===epf);
const browser=await chromium.launch({channel:'chrome',headless:true});
const manifest={screens:{},scenario:{type:'Demonstration in the actual application using saved plan and reporting names',sourceYear:planSource.year,sourceTitle:planSource.title},facts:{}};
async function actor(epf){
 const context=await browser.newContext({baseURL,viewport:{width:1440,height:960},deviceScaleFactor:1});
 await context.request.get('/api/session');
 const cookie=(await context.cookies()).find(row=>row.name==='XSRF-TOKEN');
 const response=await context.request.post('/api/login',{headers:{'X-XSRF-TOKEN':decodeURIComponent(cookie.value),'X-Requested-With':'XMLHttpRequest'},data:{email:epf,password:'Demo-Only-2026!'}});
 if(!response.ok())throw new Error('Demo login '+epf+': '+await response.text());
 const page=await context.newPage();return {context,page,epf};
}
async function api(a,url,data,method='POST'){
 const cookie=(await a.context.cookies()).find(row=>row.name==='XSRF-TOKEN');
 const response=await a.context.request.fetch('/api'+url,{method,headers:{'X-XSRF-TOKEN':decodeURIComponent(cookie.value),'X-Requested-With':'XMLHttpRequest'},...(data?{data}:{})});
 if(!response.ok())throw new Error(url+': '+await response.text());return response.json();
}
async function shot(a,name,url,selector,clip){
 if(url)await a.page.goto(url);await a.page.waitForLoadState('networkidle');
 await a.page.evaluate(()=>document.activeElement?.blur());
 const output=path.join(assets,name+'.png');
 if(selector)await a.page.locator(selector).first().screenshot({path:output});else await a.page.screenshot({path:output,fullPage:false,...(clip?{clip}:{})});
 manifest.screens[name]=output;console.log('SCREEN',name);
}
try{
 const login=await browser.newPage({viewport:{width:1440,height:900}});await login.goto(baseURL);await login.waitForLoadState('networkidle');await login.screenshot({path:path.join(assets,'login.png')});manifest.screens.login=path.join(assets,'login.png');await login.close();
 const admin=await actor('SYS001'), editor=await actor('17568'), hof=await actor('14673'), manager=await actor('16503'), employee=await actor('17611'), dc=await actor('11473'), md=await actor('60367');
 const source={...planSource,code:'DEMO-IS-'+planSource.year,title:planSource.year+' IT Infrastructure, Network and Service Delivery Plan'};
 delete source.id;delete source.revision;delete source.published_at;delete source.excel_source;
 const created=await api(editor,'/planning/plans',source);manifest.facts.planId=created.id;
 await api(editor,`/planning/plans/${created.id}/publish`,{revision:1});
 await shot(admin,'admin-overview','/admin/overview');
 await shot(admin,'admin-people','/admin/people',null,{x:270,y:70,width:1150,height:620});
 await admin.page.goto('/admin/reporting');await admin.page.waitForLoadState('networkidle');
 const dept=JSON.parse(await fs.readFile(path.join(root,'departments.json'),'utf8'))[0];
 const deptSelect=admin.page.getByLabel('Department',{exact:true});
 if(await deptSelect.count()) await deptSelect.selectOption(String(dept.id));
 await shot(admin,'reporting-map',null);
 await editor.page.goto('/planning/plans');await editor.page.getByRole('button',{name:new RegExp(source.title)}).click();
 await editor.page.locator('.kpa-editor > summary').first().click();await editor.page.locator('.kpi-editor > summary').first().click();
 await shot(editor,'plan-structure',null,'.kpa-editor');
 await editor.page.locator('.activity-editor > summary').first().click();
 await shot(editor,'activity-details',null,'.activity-editor');
 await shot(editor,'editor-workspace','/planning/overview');
 const network=source.kpas[0].kpis[0],activity=network.activities[1];
 await api(hof,'/hof/kpi-assignments',{plan_id:created.id,kpi_code:network.code,source_revision:2,version:0,assignee_id:person('16503').id,due_date:'2026-12-31'});
 await shot(hof,'hof-assignments','/hof/activities',null,{x:280,y:90,width:1140,height:760});
 await manager.page.goto('/delivery/activities');await manager.page.getByLabel('Search delivery work').fill(activity.title);
 await shot(manager,'manager-assigned',null,'.assigned-area');
 let work=await api(manager,'/delivery/workspace',null,'GET');let parent=work.managed.find(row=>row.activity_code===activity.code);
 const workURL=`/delivery/assignments/${parent.id}/work-items`;
 const tomorrow=new Date();tomorrow.setUTCDate(tomorrow.getUTCDate()+6);const due=tomorrow.toISOString().slice(0,10);
 async function addWork(title,points,epf){const state=await api(manager,workURL,null,'GET');await api(manager,workURL,{action:'add',version:state.version,title,points,assignee_id:person(epf).id,due_date:due,instructions:'Complete the agreed work and attach test results for review.',reason:'Example operational request in the presentation scenario.'});}
 await manager.page.getByRole('button',{name:'Create task breakdown',exact:true}).click();
 await manager.page.getByLabel('Work item title').fill('Restore Wi-Fi in Finance');await manager.page.getByLabel('Work item owner').selectOption(String(person('17611').id));await manager.page.getByLabel('Work points').fill('1');await manager.page.getByLabel('Work item deadline').fill(due);await manager.page.getByLabel('Work instructions').fill('Find the fault, restore Wi-Fi and record a connection test.');
 await shot(manager,'work-item-form',null,'[role="dialog"]');await manager.page.getByRole('button',{name:'Cancel',exact:true}).click();
 await addWork('Restore Wi-Fi in Finance',1,'17611');
 await shot(employee,'employee-tasks','/delivery/tasks',null,{x:270,y:90,width:1150,height:750});
 let employeeWork=await api(employee,'/delivery/workspace',null,'GET');let task=employeeWork.tasks.find(row=>row.title==='Restore Wi-Fi in Finance');
 await employee.page.locator('.task-card').filter({hasText:'Restore Wi-Fi in Finance'}).getByRole('button',{name:'Update progress',exact:true}).click();await employee.page.getByLabel('Reported progress (%)').fill('50');await employee.page.getByLabel('Progress update').fill('Fault found. Router configuration and connection tests are in progress.');
 await shot(employee,'employee-progress',null,'[role="dialog"]');await employee.page.getByRole('button',{name:'Cancel',exact:true}).click();
 await employee.page.locator('.task-card').filter({hasText:'Restore Wi-Fi in Finance'}).getByRole('button',{name:'Submit completed work',exact:true}).click();await employee.page.getByLabel('Evidence / completed work summary').fill('Wi-Fi service restored in Finance. Connection and access tests passed. Test notes are ready for the reviewer.');
 await shot(employee,'employee-evidence',null,'[role="dialog"]');await employee.page.getByRole('button',{name:'Submit for review',exact:true}).click();await employee.page.getByRole('dialog').waitFor({state:'detached'});
 await manager.page.goto('/delivery/reviews');await manager.page.locator('.task-card').filter({hasText:'Restore Wi-Fi in Finance'}).getByRole('button',{name:'Review submission',exact:true}).click();
 await shot(manager,'manager-review',null,'[role="dialog"]');await manager.page.getByRole('button',{name:'Save review decision',exact:true}).click();await manager.page.getByRole('dialog').waitFor({state:'detached'});
 await addWork('Install a network connection for a new office',3,'17612');
 let state=await api(manager,workURL,null,'GET');await api(manager,workURL,{action:'close_period',version:state.version,period:state.period,reason:'Demonstration of a completed monthly work review.'});
 await addWork('Restore the warehouse network connection',1,'17613');
 await manager.page.goto('/delivery/activities');await manager.page.getByLabel('Search delivery work').fill(activity.title);await manager.page.getByRole('button',{name:'Manage work items',exact:true}).click();
 await shot(manager,'points-work-list',null,'[role="dialog"]');
 await manager.page.getByText('Saved review snapshots (1)',{exact:true}).click();await shot(manager,'review-snapshot',null,'.ongoing-work-period');await manager.page.getByRole('button',{name:'Cancel',exact:true}).click();
 await shot(manager,'manager-overview','/delivery/overview',null,{x:270,y:70,width:1150,height:760});
 await shot(manager,'my-allocation','/delivery/personal',null,{x:270,y:80,width:1150,height:740});
 const kpiState=await api(manager,'/kpi-results/workspace',null,'GET');const result=kpiState.rows.find(row=>row.kpi_code===network.code);
 await api(manager,'/kpi-results/submit',{plan_id:created.id,kpi_code:network.code,month:Number(kpiState.period.slice(-2)),attempt:0,context:result.context,actual_value:99.7,evidence:'Example monitoring report for the demonstration period.'});
 await shot(manager,'monthly-kpi-results','/delivery/results',null,{x:270,y:80,width:1150,height:740});
 await manager.page.getByRole('button',{name:/^Open notifications/}).click();await shot(manager,'notifications',null,'.notification-drawer');await manager.page.keyboard.press('Escape');
 await shot(manager,'extra-work','/delivery/extra',null,{x:270,y:90,width:1150,height:720});
 await shot(admin,'audit-log','/admin/activity',null,{x:270,y:80,width:1150,height:740});
 await shot(hof,'hof-overview','/hof/overview',null,{x:270,y:80,width:1150,height:740});
 const dcKpi=source.kpas[3].kpis[0];await api(hof,'/hof/kpi-assignments',{plan_id:created.id,kpi_code:dcKpi.code,source_revision:2,version:0,assignee_id:person('16503').id,due_date:'2026-12-31'});
 work=await api(manager,'/delivery/workspace',null,'GET');const delegated=work.delegated_kpis.find(row=>row.kpi_code===dcKpi.code);
 await api(manager,'/delivery/kpi-handoffs',{source_kind:delegated.handoff_kind,source_id:delegated.source_id,version:delegated.delegation.version,assignee_id:person('11473').id,due_date:'2026-12-31',instructions:'Manage the Data Centre readiness activities through your direct team.'});
 await shot(dc,'manager-to-manager','/delivery/kpis',null,{x:270,y:100,width:1150,height:720});
 await shot(md,'md-overview','/md/overview',null,{x:270,y:80,width:1150,height:740});
 await shot(md,'tv-display','/display');
 manifest.facts={...manifest.facts,networkKpaWeight:source.kpas[0].weight,networkKpiWeight:network.weight,activityWeight:activity.weight,mainActivity:activity.title,taskTitles:['Restore Wi-Fi in Finance','Install a network connection for a new office','Restore the warehouse network connection'],points:[1,3,1],approvedWork:20,hofContribution:1.4,periodSnapshot:25,due};
 await fs.writeFile(path.join(root,'capture-manifest.json'),JSON.stringify(manifest,null,2));
 console.log('DONE',Object.keys(manifest.screens).length);
}finally{await browser.close();}
