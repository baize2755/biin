// Requires a built workspace, Chrome and Playwright. Uses its own temporary studio and no external network.
const {chromium}=require("playwright"),cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const { firstOwnerPage } = require('./first-owner-fixture.cjs');
const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'drive-qa36-'));
const root=path.resolve(process.env.APPCHECK||'./'),port=Number(process.env.DRIVE_TEST_PORT||19556),local='http://127.0.0.1:'+port+'/ledger/';
let child,b,page;
const password='Baice!'+require('node:crypto').randomBytes(15).toString('hex');
const start=()=>{
 child=cp.spawn((fs.existsSync(path.resolve(root,'runtime/node.exe'))?path.resolve(root,'runtime/node.exe'):process.execPath),['start.mjs','--no-open'],{cwd:root,env:{...process.env,ARK_API_KEY:'',BAICE_PRACTICE_STUDIO:'',AI_INTERNAL_URL:'',BAICE_PUBLIC_ORIGIN:'',BAICE_LEAD_ARK_KEY:'',BAICE_LEAD_ARK_MODEL:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:scratch},stdio:['ignore','pipe','pipe']});
 child.stdout.resume();
 child.stderr.resume();
 return firstOwnerPage(port,scratch,child);
};
(async()=>{try{
 const link=await start();assert.ok(link.startsWith(local+'access/#setup='));
 b=await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),headless:true,downloadsPath:scratch});page=await b.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(9000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message.slice(0,300)));
 assert.equal((await fetch(local+'api/drive/state')).status,401);
 await page.goto(link);await page.locator('[name=brand]').fill('柏策');await page.locator('[name=month]').fill('2026-11');await page.locator('[name=password]').fill(password);await page.locator('[name=confirmPassword]').fill(password);await page.locator('#go').click();
 await page.locator('.bw-home .ac-mini').waitFor();

 const btn=name=>page.getByRole('button',{name,exact:true}).first().click();
 const data=async()=>await (await page.request.get(local+'api/data')).json();


 page.on('dialog',d=>d.accept());
 const send=async(route,body)=>{const result=await page.request.fetch(local+'api/'+route,{headers:{origin:new URL(local).origin},...(body?{method:'POST',data:body}:{})});const json=await result.json();assert.equal(result.ok(),true,route+' '+json.error);return json};
 const save=async rows=>send('data',{revision:(await data()).revision,ops:rows.map(record=>({action:'save',record}))});
 const project={id:'pm-a',kind:'project',name:'云野春日品牌 TVC',code:'P001',status:'制作中',contactId:'pm-contact',rate:6,budget:42000,contract:60000};
 await save([{id:project.contactId,kind:'contact',name:'试用客户',role:'客户'},project]);
 const folder=await send('drive/folder',{name:'春日客户原件'});
 const shot=async name=>{await page.waitForTimeout(150);await page.screenshot({path:path.join(scratch,name+'.png'),animations:'disabled'})};
 const upload=async (name,extra={},txt='拍摄脚本\\n针对春日品牌短片，气泡微距特写，客户建议现场补拍。')=>{
  const res=await page.request.post(local+'api/drive/upload?'+new URLSearchParams({name,...extra}),{headers:{origin:new URL(local).origin,'content-type':'application/octet-stream'},data:Buffer.from(txt)});assert(res.ok());return res.json()
 };
 const linked=await upload('素材1234.txt',{projectId:project.id,material:'1',stage:'前期'});
 const general=await upload('misc_0856.txt',{folderId:folder.id},'导演阐述\\n使用微距镜头拍摄咖啡豆，展示风味。');
 const unlinked=await upload('多余的剪辑说明.txt',{},'多余文件');
 await upload('内部资料.txt',{private:'1'},'仅供内部');
 await send('drive/share',{id:linked.id,days:1});
 await page.reload();await page.locator('.bw-home').waitFor();await btn('工作云盘');
 const file=s=>page.locator('.drv-file').filter({hasText:s}).first();
 const drv=page.locator('.drv:not(.drv-mini)').first(),get=async()=>send('drive/state');
 await file('素材1234').click();
 const side=drv.locator('.drv-side'),rc=side.locator('.drv36-refs');
 await rc.getByText(/2 处引用/).waitFor();assert.match(await rc.innerText(),/项目资料包/);
 assert(await side.getByText('移入回收站').isDisabled());await shot('references');
 const deny=await page.request.post(local+'api/drive/trash',{headers:{origin:new URL(local).origin},data:{id:linked.id}});assert.equal(deny.status(),409);
 await rc.getByText('撤销此链接').click();await rc.getByText(/1 处引用/).waitFor();
 assert(await side.getByText('移入回收站').isDisabled());await rc.getByText('打开项目资料').click();await btn('关闭项目资料');await btn('关闭详情');
 console.log('PASS references, server refusal, share revoke and project link');
 await file('多余的剪辑说明').click();await btn('移入回收站');await side.waitFor({state:'hidden'});await btn('回收站');await file('多余的剪辑说明').click();await btn('永久删除');
 const purge=page.locator('dialog.drv36-purge');
 await purge.waitFor();await shot('purge');await purge.getByText('取消').click();
 assert((await get()).files.some(x=>x.id===unlinked.id&&x.trash));
 await btn('永久删除');await btn('确认永久删除');await side.waitFor({state:'hidden'});
 assert(!(await get()).files.some(x=>x.id===unlinked.id));
 console.log('PASS purge cancelled and then confirmed');
 await btn('春日客户原件');await page.locator('.drv36-entry').click();
 const organize=page.locator('.drv36-organize');await organize.waitFor();
 assert.equal(await organize.getByLabel('整理范围').inputValue(),'f:'+folder.id);
 const internal=organize.getByLabel('包含仅内部的普通文件'),ai=organize.getByLabel('本次使用豆包');
 assert(await internal.isChecked());assert(!await ai.isChecked());
 await ai.check();assert(!await internal.isChecked());assert(await internal.isDisabled());
 await ai.uncheck();assert(await internal.isChecked());
 await organize.getByText('开始整理',{exact:true}).click();
 await organize.locator('.drv36-log-row').first().waitFor();await shot('naming');
 await organize.getByText('开始整理',{exact:true}).click();
 await organize.getByRole('status').filter({hasText:'已自动命名 1 份'}).waitFor();
 await organize.getByLabel('重新整理已自动命名的文件').check();
 await organize.getByText('开始整理',{exact:true}).click();
 await organize.getByRole('status').filter({hasText:'已提交 1 份'}).waitFor();
 await organize.locator('.drv36-log-row').first().waitFor();
 await organize.getByRole('switch').click();await page.waitForFunction(()=>document.querySelector('.drv36-enable [role=switch]')?.getAttribute('aria-checked')==='true');
 await page.setViewportSize({width:390,height:844});await shot('mobile-naming');
 assert(await organize.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.querySelector('.drv36-scroll').scrollWidth<=n.querySelector('.drv36-scroll').clientWidth+1));
 await btn('关闭智能整理');await page.setViewportSize({width:1440,height:900});await btn('全部文件');
 const next=(await get()).files.find(x=>x.id===general.id);assert(next.autoNamed&&next.autoTags.length&&next.originalName===general.name&&next.name!==general.name);
 assert.equal((await get()).files.find(x=>x.id===linked.id).name,linked.name);
 const search=page.getByLabel('搜索云盘文件');await search.fill(general.name);await file(next.name).waitFor();
 assert.equal(await drv.locator('.drv-file').count(),1);
 await search.fill('');await drv.locator('.drv36-chips button').first().click();await drv.locator('.drv36-filter button').click();
 await file(next.name).click();await side.getByText('恢复原名').waitFor();await shot('tags');
 await btn('恢复原名');await file(general.name).waitFor();
 await side.getByText('清除自动标签',{exact:true}).click();await side.locator('.drv36-tag-detail').waitFor({state:'hidden'});
 await btn('关闭详情');
 console.log('PASS scoped naming, old name search, clickable chips and restore');
 await drv.locator('input[type=file]').first().setInputFiles({name:'IMG_3465.txt',mimeType:'text/plain',buffer:Buffer.from('活动拍摄通告\\n制作分镜，请进行后期剪辑。')});
 await side.locator('.drv36-origin').waitFor({timeout:25000});await side.locator('.drv36-tag-detail').waitFor();
 const latest=(await get()).files.find(f=>f.originalName==='IMG_3465.txt');assert(latest.autoNamed&&latest.autoTags?.length>0);
 assert.equal((await get()).files.find(x=>x.name==='内部资料.txt').autoNamed,false);
 await page.setViewportSize({width:390,height:844});await shot('mobile');await btn('关闭详情');await shot('mobile-list');
 assert(await drv.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
 assert.deepEqual(errors,[]);console.log('PASS automatic file naming and tagging, mobile layout',scratch);
}catch(e){console.error(String(e).replace(/#setup=\S+/g,'***').slice(0,490),scratch);if(page)await page.screenshot({path:path.join(scratch,'error.png')}).catch(()=>{});process.exitCode=1}
finally{if(b)await b.close();if(child?.exitCode==null)child?.kill()}})();
