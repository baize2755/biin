// Three isolated HTTPS workspaces, a loopback hub and independent cookies.
// The actual forms drive all invitation, task, acceptance and loss decisions.
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {once} from 'node:events';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {openHub,hubServer} from '../network/hub.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true}).first();
const choose=(root,name)=>button(root,name).click();
const shot=async(page,name)=>{
 if(!process.env.BIIN_VERIFY_SHOTS)return;
 mkdirSync(process.env.BIIN_VERIFY_SHOTS,{recursive:true});
 await page.screenshot({path:join(process.env.BIIN_VERIFY_SHOTS,'triad-'+name+'.png'),animations:'disabled'});
};
async function fill(root,values){
 for(const [key,value] of Object.entries(values)){
  const field=root.locator('[name="'+key+'"]');
  if(await field.evaluate(f=>f.tagName==='SELECT'))await field.selectOption(value);
  else await field.fill(value);
 }
}
async function submit(root,name){
 const save=button(root,'确认 · '+name);
 await save.click();
 const failure=root.locator('[role=alert]');
 await root.locator('form').waitFor({state:'hidden'}).catch(async err=>{
   throw new Error(name+'未完成。'+(await failure.allTextContents()).join(' '),{cause:err});
 });
}
test('三家工作室实走提案、样片、未中选分担和本人服务应收，核对工作台及星星显示',{timeout:100000},async t=>{
 const temp=mkdtempSync(join(tmpdir(),'biin-pitches-'));
 let hub;
 const server=hubServer(new Proxy({},{get:(_,key)=>hub[key]}));
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const prior=process.env.BIIN_ENROLLMENT_ORIGIN;
 const origin='http://127.0.0.1:'+server.address().port;
 process.env.BIIN_ENROLLMENT_ORIGIN=origin;
 t.after(async()=>{
  if(prior===undefined)delete process.env.BIIN_ENROLLMENT_ORIGIN;else process.env.BIIN_ENROLLMENT_ORIGIN=prior;
  server.closeAllConnections();
  await new Promise(done=>server.close(done));
  hub?.close();
  rmSync(temp,{recursive:true,force:true});
 });
 hub=openHub(temp,{origin});
 const apps=[];
 for(let i=0;i<3;i++){const app=await firstOwnerFixture(t);if(!app)return;apps.push(app)}
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',
  args:['--ignore-certificate-errors-spki-list='+apps.map(s=>s.spki).join(',')]});
 t.after(()=>browser.close());
 const errors=[];
 const pages=await Promise.all(apps.map(async (app,i)=>{
   const page=await browser.newPage({viewport:i===2?{width:390,height:844}:{width:1360,height:915},locale:'zh-CN',reducedMotion:'reduce'});
   page.setDefaultTimeout(7500);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>new URL(r.request().url()).origin===app.origin?r.continue():r.abort());
   try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('合成工作台尚未就绪')}
   const brand=['青禾设计','小松创意','初见影像'][i];
   await fill(page,{...firstOwnerForm,brand,confirmPassword:firstOwnerForm.password});
   await choose(page,'创建工作台');
   await page.locator('.bw-home').waitFor();
   const opc=(path,body)=>page.evaluate(([p,b])=>window.filmledger.opc(p,b),[path,body]);
   const {me}=await opc('/join',{invitation:hub.invite(),name:brand});
   const getLedger=async()=>page.evaluate(async()=>(await window.filmledger.request({route:'/api/data',method:'GET'})).body.records);
   const baseline=await getLedger();
   return {page,code:me.code,dialog:page.locator('dialog.pitch-dialog'),opc,getLedger,baseline};
 }));
 const [a,b,c]=pages;
 const privateName='测试客户只在本地';
 const shared='海岛 · 品牌竞标';
 const create=await a.page.evaluate(title=>window.filmledger.request({route:'/api/crm',method:'POST',
   body:{action:'save_lead',title,notes:'原始需求只在本工作室'}}),privateName);
 assert.equal(create.status,200,create.body?.error);
 const board=async({page})=>{
   await page.reload();
   if(page.viewportSize().width<600)await page.setViewportSize({width:1200,height:910});
   await choose(page.locator('.sidebar'),'协作网络');
   await choose(page.locator('.op-rail'),'线索');
   await page.locator('.pitch-board').waitFor();
 };
 const tab=async({dialog},name)=>choose(dialog.locator('[aria-label="线索详情"]'),name);
 const run=async(w,name,values={})=>{
   await choose(w.dialog,name);await fill(w.dialog,values);await submit(w.dialog,name);
 };
 const refresh=async({page,dialog})=>{
   const loaded=page.waitForResponse(r=>r.url().endsWith('/opc/pitches')&&r.request().postDataJSON().kind==='detail');
   await choose(dialog,'刷新线索');
   assert.equal((await loaded).status(),200);
   await dialog.locator('nav[aria-label="线索详情"]').waitFor();
 };
 await board(a);
 await choose(a.page.locator('.pitch-board'),'邀请协作');
 await a.page.locator('.pitch-face').filter({hasText:privateName}).click();
 await choose(a.dialog,'邀请协作');
 await fill(a.dialog,{title:shared,budgetCents:'10000',next:'交首轮提案'});
 for(const [n,w,ratio] of [[1,b,'10'],[2,c,'30']]){
   await choose(a.dialog,'添加伙伴');
   await a.dialog.getByLabel('伙伴柏应号 '+n).fill(w.code);
   await a.dialog.getByLabel('承担比例 '+n).fill(ratio);
 }
 assert.equal(await a.dialog.locator('[name=loss]').inputValue(),'shared');
 const ours=a.dialog.locator('.pitch-estimate');
 const partnerCaps=a.dialog.locator('.pitch-party');
 await a.dialog.getByText('我方承担 60%').waitFor();
 assert.match(await ours.innerText(),/承担上限 ¥6,000/);
 assert.match(await partnerCaps.nth(0).innerText(),/承担上限 ¥1,000/);
 assert.match(await partnerCaps.nth(1).innerText(),/承担上限 ¥3,000/);
 await a.dialog.getByRole('checkbox').check();
 await fill(a.dialog,{loss:'owner'});
 assert.ok(!await a.dialog.getByRole('checkbox').isChecked());
 assert.match(await ours.innerText(),/未中选或取消时由我方承担全部已确认投入，上限 ¥10,000/);
 await fill(a.dialog,{loss:'shared'});
 await a.dialog.getByLabel('伙伴柏应号 2').fill(b.code);
 assert.match(await ours.innerText(),/只需添加一次/);
 assert.ok(await button(a.dialog,'确认 · 邀请协作').isDisabled());
 await a.dialog.getByLabel('伙伴柏应号 2').fill(c.code);
 await a.dialog.getByLabel('承担比例 2').fill('90');
 assert.match(await ours.innerText(),/保留份额/);
 await a.dialog.getByLabel('承担比例 2').fill('30');
 await fill(a.dialog,{budgetCents:'0.03'});
 assert.match(await ours.innerText(),/上限 ¥0.02/);
 assert.match(await partnerCaps.nth(0).innerText(),/上限 ¥0\b/);
 assert.match(await partnerCaps.nth(1).innerText(),/上限 ¥0.01/);
 await fill(a.dialog,{budgetCents:'10000'});
 await a.dialog.getByRole('checkbox').check();
 await shot(a.page,'invite');
 await submit(a.dialog,'邀请协作');
 await tab(a,'服务任务');
 assert.equal(await button(a.dialog,'外部采购').count(),0);
 for(const w of [b,c]){
   await board(w);
   await w.page.getByLabel('按参与方式筛选').selectOption('mine');
   await w.page.locator('.pitch-board').getByText('暂无符合条件的协作线索。').waitFor();
   await w.page.getByLabel('按参与方式筛选').selectOption('todo');
   const card=w.page.locator('.pitch-card').filter({hasText:shared});
   await card.waitFor();
   assert.ok(!(await card.innerText()).includes(privateName));
   if(w===c)await w.page.setViewportSize({width:390,height:844});
   await card.locator('.pitch-face').click();
   await tab(w,'共担约定');
   assert.match(await w.dialog.locator('.pitch-hero').innerText(),/待确认/);
   assert.match(await w.dialog.innerText(),/未中选或取消仍按比例/);
   assert.match(await w.dialog.innerText(),w===b?/1,000/:/3,000/);
   assert.ok(await w.dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   if(w===c)await shot(w.page,'accept');
   await choose(w.dialog,'接受约定');
   await w.dialog.getByRole('checkbox').check();
   await submit(w.dialog,'接受约定');
 }
 await refresh(a);
 await tab(a,'服务任务');
 await run(a,'外部采购',{label:'外部提案',vendor:'策划组',fee:'8000',scope:'完整创意阐述及一轮调整'});
 await run(a,'登记交付',{note:'已收到提案'});
 await run(a,'确认验收',{note:'策划达标'});
 await run(a,'网络伙伴',{label:'AI 样片',vendor:c.code,fee:'2000',scope:'三十秒主视觉短片'});
 await refresh(c);
 await tab(c,'服务任务');
 await run(c,'接受任务');
 await run(c,'提交成果',{note:'样片已交付'});
 await refresh(a);
 await tab(a,'服务任务');
 await run(a,'确认验收',{note:'样片达标'});
 await tab(a,'推进时间线');
 await run(a,'更新阶段',{stage:'lost',note:'客户已确认最终结果'});
 await a.dialog.locator('.pitch-hero').getByText('未中选').waitFor();
 await shot(a.page,'timeline');
 for(const [w,value] of [[a,'6,000'],[b,'1,000'],[c,'3,000']]){
   if(w!==a)await refresh(w);
   await tab(w,'投入概况');
   const amounts=w.dialog.locator('.pitch-summary b');
   assert.match(await amounts.nth(0).innerText(),/10,000/);
   assert.ok((await amounts.nth(1).innerText()).includes(value));
   assert.doesNotMatch(await w.dialog.innerText(),/测试客户只在本地|原始需求只在本工作室/);
   if(w===c){
    assert.match(await w.dialog.innerText(),/我方服务应收\s*¥2,000/);
    await shot(w.page,'provider');
   }
   if(w===a){
     await shot(w.page,'totals');
     await tab(w,'共担约定');
     await w.dialog.locator('details summary').first().click();
     await shot(w.page,'breakdown');
   }
   const {items}=await w.opc('/pitches',{audience:'network',kind:'list'});
   assert.equal(items.length,1);
   const facts=await w.page.evaluate(id=>window.filmledger.request({route:'/api/mobile/insights',method:'POST',body:{
     action:'ask',id:crypto.randomUUID(),text:'我方承担多少？',context:{pitch:{id,audience:'network'}}}}),items[0].id);
   assert.equal(facts.status,200);
   assert.ok(facts.body.cards[0].value.includes(value));
   if(w===c)assert.ok(facts.body.cards.some(x=>x.value.includes('2,000')&&x.label.includes('服务')));
   await choose(w.dialog,'小星星操作提示');
   const star=w.page.locator('dialog.is-panel');
   await star.getByLabel('问小星星').fill('我方承担多少？');
   await choose(star,'发送问题');
   const answer=star.locator('article').last();
   await answer.getByLabel('关键数据').waitFor();
   assert.ok((await answer.locator('.is-board').innerText()).includes(value));
   if(w===c){
     assert.match(await answer.locator('.is-board').innerText(),/2,000/);
     await shot(w.page,'stars');
   }
   await choose(answer,'查看原文');
   assert.ok((await answer.locator('.is-facts').innerText()).includes(value));
   if(w===c){
     assert.match(await answer.locator('.is-facts').innerText(),/2,000/);
     await shot(w.page,'plain');
   }
   await choose(star,'关闭操作提示');
   assert.deepEqual(await w.getLedger(),w.baseline);
 }
 assert.deepEqual(errors,[]);
});
