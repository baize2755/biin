// Requires a built workspace, Chrome and Playwright. Uses its own temporary studio and no external network.
const {chromium}=require("playwright"),cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const { firstOwnerPage } = require('./first-owner-fixture.cjs');
const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'baice-calendar-'));
const root=path.resolve(process.env.APPCHECK||'./'),port=Number(process.env.CALENDAR_TEST_PORT||18529),local='http://127.0.0.1:'+port+'/ledger/';
let child,b,page;
const password='Baice!'+require('node:crypto').randomBytes(15).toString('hex');
const start=()=>{
 child=cp.spawn((fs.existsSync(path.resolve(root,'runtime/node.exe'))?path.resolve(root,'runtime/node.exe'):process.execPath),['start.mjs','--no-open'],{cwd:root,env:{...process.env,AI_INTERNAL_URL:'',BAICE_PUBLIC_ORIGIN:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:scratch},stdio:['ignore','pipe','pipe']});
 child.stdout.resume();
 child.stderr.resume();
 return firstOwnerPage(port,scratch,child);
};
(async()=>{try{
 const link=await start();assert.ok(link.startsWith(local+'access/#setup='));
 b=await chromium.launch({...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:'chrome'}),headless:true,downloadsPath:scratch});page=await b.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(9000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message.slice(0,300)));
 assert.equal((await fetch(local+'api/calendar/state')).status,401);
 await page.goto(link);await page.locator('[name=brand]').fill('柏策');await page.locator('[name=month]').fill('2026-11');await page.locator('[name=password]').fill(password);await page.locator('[name=confirmPassword]').fill(password);await page.locator('#go').click();
 await page.locator('.bw-home .ac-mini').waitFor();
 const nav=name=>page.locator('.sidebar nav').getByText(name,{exact:true}).click();
 const btn=name=>page.getByRole('button',{name,exact:true}).first().click();
 const data=async()=>await (await page.request.get(local+'api/data')).json();

 const {calendarToday,shiftDay}=await import('../lib/calendar.mjs');
 const {emptyPlan}=await import('../lib/project-lifecycle.mjs');
 const send=async(route,body)=>{const result=await page.request.fetch(local+'api/'+route,{headers:{origin:new URL(local).origin},...(body?{method:'POST',data:body}:{})});const json=await result.json();assert.equal(result.ok(),true,route+' '+json.error);return json};
 const day=n=>shiftDay(calendarToday(),n);
 const p={id:'p-calendar-a',kind:'project',name:'夏日气泡水 · 全国城市夏日营销电视广告主片与竖版短视频制作项目',code:'P001',status:'制作中',contactId:'c-calendar-a',rate:6,budget:86770,contract:110000};
 const contact={id:p.contactId,kind:'contact',name:'内部往来方',role:'客户'};
 const plan=emptyPlan(p.id);
 const stages=[['产品脚本','creative',-12,-11],['导演提案','creative',-9,-9],['制片排档','preproduction',-7,-6],['现场勘景','preproduction',-3,-3],['确认分镜','creative',-1,-1],['产品实拍','shoot',0,1],['人像补拍','shoot',2,2],['第一版剪辑','edit',4,5],['调色与混音','finish',7,7],['客户交片','delivery',9,9]];
 plan.tasks=stages.map(([title,phase,start,end],idx)=>({id:'t'+idx,title,phase,startDate:day(start),endDate:day(end),done:end<0,overrides:{}}));
 await send('data',{revision:(await data()).revision,ops:[contact,p,plan].map(record=>({action:'save',record}))});
 for(const [title,n,fromTime,toTime,busy] of [['灯光器材归还',-7,'','',true],['日落空镜',-4,'17:00','18:30',true],['客户提案会',0,'16:00','17:00',true],['机房交接',3,'11:30','12:30',true],['剧组聚餐',5,'','',false],['年度复盘',11,'','',true]]){
  await send('calendar/personal',{personalVersion:(await send('calendar/state')).personalVersion,title,start:day(n),end:day(n),fromTime,toTime,busy});
 }
 // Hold the refresh. The last week must stay readable while the full calendar opens.
 const beforeNav=page.waitForResponse(res=>res.url().endsWith('/api/calendar/state')&&res.status()===200);
 await page.getByRole('button',{name:'刷新日历'}).count().then(n=>n?btn('刷新日历'):page.evaluate(()=>window.dispatchEvent(new Event('focus'))));
 await beforeNav;
 await page.locator('.ac-mini .ac-aside').getByText('客户提案会',{exact:false}).first().waitFor();
 let unblock;
 const waiting=new Promise(resolve=>{unblock=resolve});
 await page.route('**/api/calendar/state',async route=>{await waiting;await route.continue()},{times:1});
 const response=page.waitForResponse(res=>res.url().endsWith('/api/calendar/state'));
 await nav('全局日历');
 try{
   const desk=page.locator('.ac-calendar:not(.ac-mini)');
   await desk.getByText('正在同步排期…').waitFor({timeout:3000});
   assert(await desk.locator('.ac-aside').getByText('客户提案会',{exact:false}).first().isVisible());
 }finally{unblock()}
 await response;
 await page.locator('.ac-calendar:not(.ac-mini) .ac-aside').waitFor();await page.waitForTimeout(600);
 console.log('retained home schedule during slow full calendar refresh');
 const shot=(p,name)=>p.screenshot({path:path.resolve(scratch,name+'.png'),animations:'disabled'});
 await btn('项目简称');await page.locator('.ac-names-list input[type=text]').first().fill('气泡水');
 await shot(page,'guide-names');await btn('保存简称 · 1');await page.getByText(/已保存 1 个简称/).waitFor();await btn('返回');
 await page.locator('.ac-day .ac-abbr').filter({hasText:'气泡水'}).first().waitFor();
 assert.equal((await data()).records.find(x=>x.id===p.id).name,p.name);
 const clash=page.locator('.ac-aside .ac-overlaps');await clash.locator('summary').click();
 assert((await clash.locator('.ac-match-list').innerText()).includes(p.name));
 await shot(page,'guide-calendar');
 await clash.locator('summary').click();

 await btn('日历大屏');await btn('日出');await page.locator('select').filter({hasText:'显示制作阶段'}).first().selectOption('phase');
 await btn('生成大屏链接');const url=await page.getByLabel('大屏链接').inputValue();
 const guest=await b.newPage({viewport:{width:1600,height:970}});await guest.goto(url);await guest.waitForTimeout(350);
 assert(!/产品实拍|客户提案会|内部往来方|86770/.test(await guest.content()));await shot(guest,'guide-screen');
 page.on('dialog',d=>d.accept());
 await page.getByRole('link',{name:'打开大屏'}).waitFor();
 await btn('关闭日历弹窗');await btn('日历大屏');await btn('晴海');
 await page.locator('select').filter({hasText:'显示制作阶段'}).first().selectOption('short');
 await page.locator('.ac-consent input[type=checkbox]').check();await btn('重建大屏链接');
 const shortUrl=await page.getByLabel('大屏链接').inputValue();
 await guest.goto(shortUrl);await guest.waitForTimeout(180);
 assert((await guest.content()).includes('气泡水'));assert(!/产品实拍|客户提案会|内部往来方|86770|全国城市/.test(await guest.content()));
 for(const [width,height] of [[1920,1080],[1366,768],[1600,970]]){
  await guest.setViewportSize({width,height});
  const fit=await guest.evaluate(()=>[...document.querySelectorAll('.today .slot .work')].every(w=>w.clientWidth>0&&w.scrollWidth<=w.clientWidth+1));
  assert(fit,'短简称大屏上看不清今日排期 '+width);
 }
 await shot(guest,'guide-screen33');await btn('撤销链接');await page.waitForSelector('.ac-dlg',{state:'hidden'});assert.equal((await fetch(url)).status,404);assert.equal((await fetch(shortUrl)).status,404);console.log('verified screen');
 const work=page.locator('.ac-day.ac-selected .ac-event').filter({hasText:'产品实拍'}).first();
 await work.dragTo(page.locator('.ac-day').filter({has:page.locator('button[aria-label^="'+day(1)+' "]')}).first());
 await page.locator('.ac-dlg').waitFor();await page.locator('select').filter({hasText:'平移整个项目'}).first().selectOption('all');
 await page.waitForTimeout(350);const check=page.getByText('已核对档期，仍可安排',{exact:true});if(await check.count())await check.first().click();await btn('保存到项目');await page.waitForSelector('.ac-dlg',{state:'hidden'});
 const db=(await data()).records.find(r=>r.id===plan.id);
 assert.equal(db.tasks[5].startDate,day(1));assert.equal(db.tasks[5].endDate,day(2));assert.equal(db.tasks[3].startDate,day(-3));assert.equal(db.tasks[9].endDate,day(10));console.log('drag and shift confirmed');
 await page.setViewportSize({width:390,height:845});await page.waitForTimeout(300);await shot(page,'ag-mobile');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 await btn('新增日程');await page.getByLabel('日程名称').fill('测试撞期');await page.locator('.ac-dlg .ac-overlaps summary').click();
 assert((await page.locator('.ac-dlg .ac-match-list').innerText()).includes(p.name));
 assert(await page.locator('.ac-dlg').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await shot(page,'guide-clash');await page.getByText('已核对档期，仍可安排',{exact:true}).click();await btn('保存日程');await page.waitForSelector('.ac-dlg',{state:'hidden'});
 assert((await send('calendar/state')).events.some(e=>e.title==='测试撞期'));console.log('mobile save and conflict verified');

 const before=await send('crm');
 const lead=await send('crm',{revision:before.revision,action:'save_lead',title:'独立广告片线索',person:'联系人乙',followUpDate:day(4)});
 const updated=await send('calendar/state');
 const follow=updated.events.find(e=>e.kind==='follow'&&e.ref===lead.id);
 assert.equal(follow?.start,day(4));
 await send('calendar/follow',{source:follow.source,id:follow.ref,start:day(9),crmVersion:updated.crmVersion});
 assert.equal((await send('crm')).leads.find(x=>x.id===lead.id).followUpDate,day(9));console.log('CRM to calendar and back verified');
 assert.deepEqual(errors,[]);console.log('Screenshots saved in',scratch);
} catch(e){console.error(e.message.slice(0,500));process.exitCode=1}finally{if(b)await b.close();child?.kill()}})();
