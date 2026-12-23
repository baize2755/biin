// Isolated local HTTP hub and fictitious network. No production directories or accounts.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{once}=require('node:events');
(async()=>{
 const {hubServer,openHub}=await import('../network/hub.mjs');
 const {signedBytes,readInvite}=await import('../network/protocol.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'by-console-ui-'));
 const origin='http://127.0.0.1:18616',hub=openHub(dir,{origin});
 const server=hubServer(hub).listen(18616,'127.0.0.1');await once(server,'listening');
 let browser;
 try{
  function studio(name,service,amount){
   const keys=crypto.generateKeyPairSync('ed25519');
   const run=(op,data={})=>{
    const req={publicKey:keys.publicKey.export({format:'der',type:'spki'}).toString('base64url'),time:Date.now(),nonce:crypto.randomBytes(20).toString('base64url'),data};
    return hub.process(op,{...req,signature:crypto.sign(null,signedBytes(origin,op,req),keys.privateKey).toString('base64url')});
   };
   const {me}=run('join',{ticket:readInvite(hub.invite()).ticket,name,city:'杭州'});
   const s=run('profile',{...me,services:[{id:'film',name:service,priceCents:amount*100,unit:'项',group:'影视'}]});
   return {run,me:s.me,amount:amount*100}
  }
  const a=studio('柏策','创意策划',16000),b=studio('北双','摄影',2600),c=studio('映日','后期剪辑',4800),d=studio('山雾','晚会统筹',19500),e=studio('星桥','AI 视效',9800);
  const list=[[d,c,'夏季展会 · 花絮剪辑',6,4],[a,d,'品牌周年晚会 · 执行',5,2],[e,b,'创作手记 · 双机位',5,4],[a,b,'香氛系列 · 棚拍',4,4],[a,c,'线上新品 · 混剪',3,3],[e,c,'三维演示 · 剪辑',3,2],[b,a,'城市短片 · 创意提案',3,1],[b,e,'公益短片 · 视觉合成',2,3],[d,a,'音乐节 · 宣传片策划',1,1],[a,b,'苏打水 · 现场摄影',1,3],[a,d,'年度盛典 · 现场统筹',0,1],[a,e,'新品发布会 · 三维动效',0,0],[a,c,'品牌短片 · 后期剪辑',0,1]];
  const day=n=>new Date(Date.now()+8*3600000+n*86400000).toISOString().slice(0,10);
  for(const [buyer,supplier,title,ago,stage] of list){
   let o=buyer.run('order',{to:supplier.me.code,title,scope:'本机练习',profileVersion:supplier.me.version,amountCents:supplier.amount,requestId:crypto.randomUUID(),
    lines:[{id:'film',qty:1}],workStart:day(3-ago),workEnd:day(4-ago),due:day(8-ago),payDue:day(15-ago)}).orders.find(x=>x.title===title);
   const act=(party,action,args={})=>{o=party.run('action',{action,id:o.id,version:o.version,requestId:crypto.randomUUID(),...args}).orders.find(x=>x.id===o.id)};
   if(stage>0)act(supplier,'accept');
   if(stage>1)act(supplier,'deliver',{url:'https://example.com/demo'});
   if(stage>2)act(buyer,'approve');
   if(stage>3){act(buyer,'pay',{amountCents:supplier.amount,ref:'EXAMPLE'});act(supplier,'receipt')}
   // Spread test records across the chart's week in this temporary fixture.
   o.createdAt=new Date(Date.now()-ago*86400000).toISOString();o.updatedAt=o.createdAt;
   hub.db.prepare('UPDATE orders SET data=?,updated=? WHERE id=?').run(JSON.stringify(o),o.updatedAt,o.id);
  }
  const errors=[];
  const executablePath=process.env.BROWSER_EXECUTABLE||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{channel:'chrome'})});
  const p=await browser.newPage({viewport:{width:1440,height:975}});p.setDefaultTimeout(8500);
  p.on('response',r=>{if(r.status()>=400)errors.push(new URL(r.url()).pathname)});p.on('pageerror',err=>errors.push(err.message));p.on('console',c=>{if(c.type()==='error')errors.push(c.text())});
  const password=crypto.randomBytes(18).toString('hex');
  try{await p.goto(hub.issueSetup())}catch{throw Error('Chromium could not open the private setup URL')}
  await p.locator('input[name=password]').fill(password);await p.locator('input[name=check]').fill(password);
  const click=name=>p.getByRole('button',{name,exact:true}).first().click();
  await click('开通并登录');await p.locator('.by-graph').waitFor();await p.locator('#by-toast').waitFor({state:'hidden'});
  if(process.env.BY_OPS_SHOTS)await p.screenshot({path:path.resolve(process.env.BY_OPS_SHOTS,'guide-admin.png')});
  await click('工作室');await click('分配柏应号');
  await p.getByText('仅限本机',{exact:true}).waitFor();
  await p.locator('input[name=code]').fill('822716');await click('生成一次性邀请');await p.locator('#by-secret').waitFor();
  await click('×');await p.locator('td').filter({hasText:'822716'}).first().waitFor();
  await click('管理');await p.locator('input[name=order]').uncheck();await click('保存权限');await p.locator('dialog').waitFor({state:'hidden'});
  await click('协作单');await click('详情');await p.getByText('协作单号',{exact:true}).waitFor();await click('×');
  await click('运营账号');await click('新增运营账号');await p.locator('input[name=username]').fill('operator@example'.replace('@','_'));await click('生成激活链接');await p.locator('#by-secret').waitFor();await click('×');
  await click('版本发布');await p.locator('.brp-form').waitFor();
  await click('操作记录');await p.locator('.by-table').waitFor();
  await click('运营概览');await p.setViewportSize({width:390,height:844});await p.locator('#by-toast').waitFor({state:'hidden'});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.BY_OPS_SHOTS)await p.screenshot({path:path.resolve(process.env.BY_OPS_SHOTS,'admin-mobile.png')});
  await click('退出');await p.getByText('管理员登录',{exact:true}).waitFor();
  await p.locator('input[name=password]').fill(password);await click('进入中台');await p.locator('.by-kpis').waitFor();
  assert.deepEqual(errors,[]);console.log('PASS operator activation, dashboard, workspaces, permissions, orders, release form, accounts, audit, 390px, logout, login');
 }finally{
  if(browser)await browser.close();server.close();server.closeAllConnections();await once(server,'close');hub.close();
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:4});
 }
})().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1});
