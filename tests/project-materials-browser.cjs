// Requires a built workspace, Chrome and Playwright. Uses its own temporary studio and no external network.
const {chromium}=require("playwright"),cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'baice-materials-'));
const root=path.resolve(process.env.APPCHECK||'./'),port=Number(process.env.MATERIALS_TEST_PORT||19539),local='http://127.0.0.1:'+port+'/ledger/';
let child,b,page;
const password='Baice!'+require('node:crypto').randomBytes(15).toString('hex');
const start=async()=>new Promise((resolve,reject)=>{
 let output='';child=cp.spawn((fs.existsSync(path.resolve(root,'runtime/node.exe'))?path.resolve(root,'runtime/node.exe'):process.execPath),['start.mjs','--no-open'],{cwd:root,env:{...process.env,AI_INTERNAL_URL:'',BAICE_PUBLIC_ORIGIN:'',BAICE_LEAD_ARK_KEY:'',BAICE_LEAD_ARK_MODEL:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:scratch},stdio:['ignore','pipe','pipe']});
 const timer=setTimeout(()=>reject(Error('等待工作台启动超时')),20000);
 child.once('error',reject);
 child.once('close',c=>{clearTimeout(timer);reject(Error('工作台退出 '+c))});
 child.stdout.on('data',d=>{output+=d;const m=output.match(/http:\/\/127\.0\.0\.1:\d+\/ledger\/access\/(?:#setup=[A-Za-z0-9_-]+)?\s/);if(m){clearTimeout(timer);resolve(m[0].trim())}});
});
(async()=>{try{
 const link=await start();assert.ok(link.startsWith(local+'access/#setup='));
 b=await chromium.launch({channel:'chrome',headless:true,downloadsPath:scratch});page=await b.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(9000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message.slice(0,300)));
 assert.equal((await fetch(local+'api/drive/state')).status,401);
 await page.goto(link);await page.locator('[name=brand]').fill('柏策');await page.locator('[name=month]').fill('2026-11');await page.locator('[name=password]').fill(password);await page.locator('#go').click();
 await page.locator('.bw-home .ac-mini').waitFor();
 const nav=name=>page.locator('.sidebar nav').getByText(name,{exact:true}).click();
 const btn=name=>page.getByRole('button',{name,exact:true}).first().click();
 const data=async()=>await (await page.request.get(local+'api/data')).json();


 const send=async(route,body)=>{const result=await page.request.fetch(local+'api/'+route,{headers:{origin:new URL(local).origin},...(body?{method:'POST',data:body}:{})});const json=await result.json();assert.equal(result.ok(),true,route+' '+json.error);return json};
 const save=async rows=>send('data',{revision:(await data()).revision,ops:rows.map(record=>({action:'save',record}))});
 const project={id:'pm-a',kind:'project',name:'云野春日品牌 TVC',code:'P001',status:'制作中',contactId:'pm-contact',rate:6,budget:42000,contract:60000};
 await save([{id:project.contactId,kind:'contact',name:'试用客户',role:'客户'},project]);
 const folder=await send('drive/folder',{name:'春日客户原件'});
 const examples=[['导演阐述.txt','前期','气泡微距、午后逆光和户外实拍。'],['春日拍摄通告.txt','中期','杭州棚拍，08:30 到场。'],['镜头脚本.txt','前期','用特写带出开瓶气泡，结尾是山景和产品。'],['静物后期反馈.txt','后期','补一个正面产品镜头，片尾调整 Logo。'],['横竖版交付清单.txt','交付','主片 30 秒、竖版 15 秒。'],['客户 Brief.txt','需求','春季新品上线，强调天然和清爽。'],['制作预算.csv','商务','类别,金额\n拍摄,8000']];
 for(const [name,stage,txt] of examples){
  const response=await page.request.post(local+'api/drive/upload?'+new URLSearchParams({name,folderId:folder.id}),{headers:{Origin:new URL(local).origin,'content-type':'application/octet-stream'},data:Buffer.from(txt)});
  assert(response.ok())
 }
 await page.reload();await nav('项目管理');
 const pack=page.locator('dialog.pm-dialog');
 const click=name=>pack.getByRole('button',{name,exact:true}).first().click();
 const shot=async name=>{await page.waitForTimeout(230);await page.screenshot({path:path.resolve(scratch,name+'.png'),animations:'disabled'})};
 await page.locator('.w31-project-actions').getByText('项目资料',{exact:true}).first().click();
 await pack.getByText('把这次项目要用的文件挑出来').waitFor();
 await click('从云盘选择');await pack.getByLabel('云盘文件夹',{exact:true}).selectOption({label:'春日客户原件'});
 await pack.getByLabel('全选当前结果',{exact:true}).check();
 await click('加入资料包');await pack.getByText('已加入资料包 · 7 份').waitFor();
 assert.equal((await send('drive/project?projectId=pm-a')).files.length,7);
 await pack.getByLabel('选择 镜头脚本.txt').check();await pack.getByLabel('选择 导演阐述.txt').check();await click('批量分类');
 await pack.getByLabel('归入阶段').selectOption('前期');await pack.getByLabel('自定义标签').fill('客户确认，V2');await click('应用分类');
 await pack.getByText('已更新分类 · 2 份').waitFor();
 await pack.getByLabel('筛选标签').selectOption('客户确认');assert.equal(await pack.locator('.pm-row').count(),2);
 await pack.getByLabel('全选当前结果',{exact:true}).check();
 page.on('dialog',d=>d.accept());await click('允许 AI 参考 2 份');
 await pack.getByText('已允许 AI 参考 · 2 份').waitFor();
 await pack.getByLabel('筛选标签').selectOption('');
 await pack.locator('.pm-file').filter({hasText:'镜头脚本'}).click();
 await pack.locator('pre').filter({hasText:'开瓶气泡'}).waitFor();
 await shot('guide-materials');
 await click('关闭文件信息');
 await pack.locator('.pm-categories').getByText('交付物').click();
 await pack.locator('input[type=file]').setInputFiles({name:'最终母版说明.txt',mimeType:'text/plain',buffer:Buffer.from('主片交付记录')});
 await pack.locator('pre').filter({hasText:'主片交付记录'}).waitFor();
 const current=(await send('drive/project?projectId=pm-a')).files;
 assert.equal(current.length,8);assert.equal(current.filter(x=>x.ai).length,2);assert.equal(current.find(x=>x.name==='最终母版说明.txt').stage,'交付');
 await click('关闭文件信息');
 await page.setViewportSize({width:390,height:844});
 assert(await pack.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await shot('guide-materials-mobile');
 await pack.getByLabel('选择 最终母版说明.txt').check();await click('移出');
 await pack.getByText('已移出资料包 · 1 份').waitFor();
 assert.equal((await send('drive/project?projectId=pm-a')).files.length,7);
 await click('关闭项目资料');await page.setViewportSize({width:1440,height:900});
 await nav('工作云盘');await page.locator('.pm-project-folder').filter({hasText:project.name}).click();
 assert.equal(await page.locator('.drv-file').count(),8);
 await page.waitForTimeout(3000);await shot('guide-shelf');
 await page.getByText('整理项目资料',{exact:true}).click();await pack.getByText('资料包 7',{exact:true}).waitFor();
 await click('关闭项目资料');assert.deepEqual(errors,[]);console.log('PASS project package, stage folder, select, tag, AI usage, restore to cloud only, mobile',scratch)
}catch(e){console.log(String(e).replace(/#setup=\S+/g,'***').slice(0,600),scratch);if(page)await page.screenshot({path:path.join(scratch,'error.png')}).catch(()=>{});process.exitCode=1}finally{if(b)await b.close();if(child&&child.exitCode==null)child.kill()}})();
