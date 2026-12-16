const {chromium}=require("playwright"),cp=require('child_process'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'baice-vat-browser-'));
const root=path.resolve(process.env.APPCHECK||'./'),dir=fs.mkdtempSync(path.join(scratch,'verify-')),port=18678,local='http://127.0.0.1:'+port+'/ledger/';
let child,b,page,closed;
const password='Baice!'+require('crypto').randomBytes(15).toString('hex');
const start=async()=>new Promise((resolve,reject)=>{
 let s='';child=cp.spawn((fs.existsSync(path.resolve(root,'runtime/node.exe'))?path.resolve(root,'runtime/node.exe'):process.execPath),['start.mjs','--no-open'],{cwd:root,env:{...process.env,AI_INTERNAL_URL:'',BAICE_PUBLIC_ORIGIN:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 closed=new Promise(r=>child.once('close',c=>{r();if(c)reject(Error('启动失败 '+c))}));
 child.stderr.on('data',d=>console.log(d.toString().slice(0,500)));
 child.stdout.on('data',d=>{s+=d;const m=s.match(/http:\/\/127\.0\.0\.1:\d+\/ledger\/access\/(?:#setup=[A-Za-z0-9_-]+)?\s/);if(m)resolve(m[0].trim())});
});
const snap=async name=>{await page.waitForTimeout(450);await page.screenshot({path:path.resolve(scratch,name+'.png')})};
(async()=>{try{
 const link=await start();assert.ok(link.includes('#setup='));console.log('first startup');
 b=await chromium.launch({channel:'chrome',headless:true,downloadsPath:dir}); page=await b.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5700);
 page.on('pageerror',e=>console.log('PAGEERROR',e.message.slice(0,500)));
 page.on('response',async r=>{if(r.status()>=400)console.log('http',new URL(r.url()).pathname,r.status(),(await r.text().catch(()=>'')).slice(0,125))});
 const status=await fetch(local+'api/data');assert.equal(status.status,401);
 await page.addInitScript(()=>{const make=URL.createObjectURL.bind(URL);URL.createObjectURL=function(blob){window.latestBlob=blob;return make(blob)}});await page.goto(link);await page.locator('[name=brand]').fill('柏策');await page.locator('[name=month]').fill('2026-11');await snap('setup');await page.locator('[name=password]').fill(password);await page.locator('#go').click();
 await page.locator('.bw-home').waitFor();await snap('home');
 const nav=name=>page.locator('.sidebar nav').getByText(name,{exact:true}).click();
 const btn=name=>page.getByRole('button',{name,exact:true}).first().click();
 const val=(name,value)=>page.getByLabel(name,{exact:true}).first().fill(value);
 const data=async()=>await (await page.request.get(local+'api/data')).json();


 page.setDefaultTimeout(9000);
 page.on('dialog',d=>d.accept());

 const month='2026-12';
 const rows=[
 {id:'customer',kind:'contact',name:'虚构文化传媒',role:'客户'},
 {id:'led',kind:'contact',name:'晴岚摄影棚（虚构）',role:'供应商'},
 {id:'post',kind:'contact',name:'海岸后期（虚构）',role:'供应商'},
 {id:'project',kind:'project',name:'春日品牌短片',code:'next',status:'制作中',contactId:'customer',contract:56000,budget:42000,rate:6},
 {id:'add',kind:'projectAddon',projectId:'project',name:'加拍街景与夜景',status:'进行中',requestedOn:'2026-12-01',quotedAmount:'6800.00',note:'追加两组夜景，含灯光与场务。'},
 ...['原制作合同','城市夜景增拍协议'].map((name,i)=>({id:'c'+i,kind:'contract',projectId:'project',code:'HT-'+i,status:'已签署',signDate:'2026-12-02',name,role:'乙方',contactId:'customer',amount:i?6800:56000,rate:6,milestones:[]})),
 ...['led','post'].map((contactId,i)=>({id:'src'+i,kind:'entry',date:'2026-12-0'+(i+4),doc:'BX-120'+i,projectId:'project',contactId,type:'vendor_ap',amount:i?'5300':'3180',vat:i?'300':'180',rate:6,evidence:'齐全',invoice:'0000000000000000000'+(i+1),deductible:true}))];
 const post=await page.request.post(local+'api/data',{headers:{Origin:new URL(local).origin},data:{revision:(await data()).revision,ops:rows.map(record=>({action:'save',record}))}});
 assert.equal(post.status(),200,(await post.text()).slice(0,130));await page.reload();await page.locator('.bw-home').waitFor();
 await nav('税务与月结');await page.locator('input[aria-label="查看月份"]').fill(month);await page.locator('.vat33-item').first().waitFor();
 assert.equal(await page.locator('.vat33-item').count(),2);
 await snap('vat-ready');
 await page.locator('.vat33-item').filter({hasText:'海岸'}).getByText('确认抵扣').click();
 await page.locator('.vat33-result').filter({hasText:'已确认'}).waitFor();
 assert.equal((await data()).records.find(r=>r.vatSourceId==='src1').amount,'300.00');
 await snap('vat-booked');
 await page.setViewportSize({width:390,height:844});await snap('vat-narrow');
 assert(await page.locator('.vat33').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await page.getByRole('button',{name:'查看已确认'}).click();await btn('撤销抵扣');await page.locator('.vat33-result').filter({hasText:'已撤销'}).waitFor();
 assert(!(await data()).records.some(r=>r.vatSourceId));
 console.log('PASS one click tax deduction and undo, 390px');
 await page.setViewportSize({width:1450,height:980});await nav('项目管理');
 const card=page.locator('button.project-card').filter({hasText:'春日品牌短片'});
 const cardAmount=card.locator('.project-contract-value b');
 assert.equal(await cardAmount.innerText(),'¥ 62,800.00');
 assert.match(await card.innerText(),/含暂估/);
 await snap('addon-estimated');
 await card.click();
 const detailAmount=page.locator('.addon-amount-breakdown b');
 assert.equal(await detailAmount.innerText(),'¥ 62,800.00');
 await btn('关联已有合同');await page.locator('.addon33-picker select').first().selectOption('c1');
 await page.locator('.addon33-picker select').last().selectOption('c0');await page.locator('.addon33-picker').evaluate(e=>e.scrollIntoView({block:'center'}));
 await snap('addon-ready');
 await page.setViewportSize({width:390,height:844});await snap('addon-mobile');
 assert(await page.locator('.addon33-picker').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await page.setViewportSize({width:1450,height:980});
 await btn('确认关联');await page.locator('.addon-contract').filter({hasText:'夜景'}).waitFor();
 assert.equal(await detailAmount.innerText(),'¥ 62,800.00');
 assert.equal(await cardAmount.innerText(),'¥ 62,800.00');
 assert.doesNotMatch(await card.innerText(),/含暂估/);
 assert.equal((await data()).records.find(r=>r.id==='project').contract,56000);
 await snap('addon-signed');
 const linkedRow=(await data()).records.find(r=>r.id==='c1');assert.equal(linkedRow.addonId,'add');assert.equal(linkedRow.baseContractId,'c0');
 await page.locator('.addon-contract').first().click();await btn('查看项目增项');await page.locator('.addon-detail').waitFor();
 await btn('新建增补合同');
 await page.getByRole('dialog',{name:'新建增补合同'}).waitFor();
 assert.equal(await page.getByLabel('所属增项',{exact:true}).inputValue(),'add');
 await btn('保存合同');
 await page.locator('.contract-detail-money').waitFor();
 const saved=(await data()).records.filter(r=>r.kind==='contract'&&r.addonId==='add');assert.equal(saved.length,2);
 console.log('PASS addon link, contract view, project return and create,',scratch);
} catch(e){console.error(e.message.slice(0,550),e.stack?.split('\n').find(x=>x.includes('browser.cjs')));if(page){console.log((await page.locator('body').innerText()).slice(-450));await snap('error')}process.exitCode=1}finally{if(b)await b.close();child?.kill()}})()
