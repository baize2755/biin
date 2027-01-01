// Isolated workspace. No external URLs, model calls, billing or live credentials.
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
import {sampleContract} from './contract-review-sample.mjs';
import {taxToday} from '../lib/tax-reminders.mjs';
test('经营问答及工作台界面 · 合成工作室',{timeout:130000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true,mockStudioModel:true});if(!app)return;
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'});
 page.setDefaultTimeout(6500);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>new URL(r.request().url()).origin===app.origin?r.continue():r.abort());
 const b=(name,root=page)=>root.getByRole('button',{name,exact:true}).first();
 const nav=async name=>{await b(name,page.locator('.sidebar')).click();await page.evaluate(()=>window.scrollTo(0,0))};
 const shot=async name=>{
  await page.evaluate(()=>document.fonts.ready);
  if(process.env.BIIN_VERIFY_SHOTS){
   fs.mkdirSync(process.env.BIIN_VERIFY_SHOTS,{recursive:true});
   await page.screenshot({path:process.env.BIIN_VERIFY_SHOTS+'/'+name+'.png',animations:'disabled'});
  }
 };
 const today=taxToday();
 await page.goto(app.origin+'/ledger/access/#setup='+await app.issue());
 const fields={...firstOwnerForm,brand:'山野设计工作室',confirmPassword:firstOwnerForm.password,month:today.slice(0,7)};
 for(const [key,v] of Object.entries(fields))await page.locator('input[name="'+key+'"]').fill(v);
 await b('创建工作台').click();await page.locator('.bw-home').waitFor();
 const api='/ledger/api/data';
 const headers={Cookie:(await page.context().cookies()).map(c=>c.name+'='+c.value).join('; ')};
 const records=[{kind:'contact',id:'c-sample',name:'杭州青岚品牌策划有限公司',role:'客户'},
  {kind:'contact',id:'s-sample',name:'山野创意设计工作室',role:'供应商'},
  {kind:'project',id:'p-sample',name:'山海之间 · 品牌更新',status:'制作中',code:'P018',contactId:'c-sample',rate:6,contract:120000,budget:72000},
  {kind:'entry',id:'receipt-sample',type:'receive_advance',date:today,doc:'P018-001',amount:48000,
   projectId:'p-sample',contactId:'c-sample',rate:0,evidence:'齐全'},
  {kind:'entry',id:'vendor-sample',type:'prepay_vendor',date:today,doc:'P018-002',amount:9600,
   projectId:'p-sample',contactId:'s-sample',rate:0,evidence:'齐全'}];
 const saved=await app.public(api,{method:'POST',headers,body:{revision:(await app.public(api,{headers})).data.revision,ops:records.map(record=>({action:'save',record}))}});
 assert.equal(saved.status,200,saved.data.error);
 const calendarState=(await app.public('/ledger/api/calendar/state',{headers})).data;
 const due=await app.public('/ledger/api/calendar/task',{method:'POST',headers,body:{
   revision:calendarState.revision,projectId:'p-sample',title:'确认主视觉初稿',phase:'custom',start:today,end:today,
   assigneeId:calendarState.participants[0].id,tentative:false
 }});
 assert.equal(due.status,200,due.data.error);
 await page.reload();await page.locator('.bw-home').waitFor();
 await nav('税务与月结');
 const tax=page.getByRole('region',{name:'智能税务提醒'});
 await b('提醒设置',tax).click();await tax.getByLabel('增值税纳税人身份').selectOption('general');
 await b('保存提醒设置',tax).click();await tax.locator('.tr29-row').first().waitFor();
 if(await page.locator('.toast [aria-label="关闭提示"]').isVisible())await page.locator('.toast [aria-label="关闭提示"]').click();
 await shot('tax');await tax.locator('article button[aria-expanded]').first().click();await shot('tax-detail');
 await nav('合作方');await page.getByText(records[0].name,{exact:true}).first().waitFor();await shot('contacts');
 for(const width of [1180,870,390]){
  await page.setViewportSize({width,height:900});
  await page.waitForFunction(()=>{const table=document.querySelector('.balance-focus .table-scroll');
   return table&&table.scrollWidth<=table.clientWidth+1});
  const position=await page.locator('.balance-focus tbody tr').first().evaluate(row=>{
   const visible=element=>{const r=element.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=window.innerWidth};
   return [...row.querySelectorAll('b,button,.amount')].every(visible)
      &&row.querySelectorAll('button').length===2&&row.querySelectorAll('.numeric[data-label]').length===6;
  });
  assert.ok(position,'无需横向滚动查看公司、金额、报告和编辑 · '+width);
  await shot('contacts-'+width);
 }
 await page.setViewportSize({width:1440,height:900});
 await nav('公司与设置');await shot('settings');
 await page.getByText('版本与升级',{exact:true}).first().click();
 await b('检查更新').waitFor();await page.locator('details.up32').evaluate(e=>e.scrollIntoView({block:'center'}));await shot('updates');
 const crm=async body=>{
   const saved=await app.public('/ledger/api/crm',{method:'POST',headers,body});
   assert.equal(saved.status,200,JSON.stringify(saved.data).slice(0,160));return saved.data;
 };
 for(const [i,title] of ['山野 · 品牌视觉更新','沐夏 · 包装打样','前湾 · 展陈设计','栖岛 · 城市短片','椿谷 · 电商详情页','回声 · 新品提案'].entries()){
   const {id}=await crm({action:'save_lead',title,followUpDate:today});
   await crm({action:'touch_lead',id,note:'已核对首轮需求',next:['核对色板','确认纸样','交付初稿','确定拍摄档期','补产品图','回访客户'][i],
     phase:['proposal','submitted','brief','waiting','paused','won'][i]});
 }
 await nav('商务与客户');await b('线索池').click();
 await page.locator('.pitch-card').first().waitFor().catch(async e=>{console.log(errors,(await page.locator('body').innerText()).slice(-680));throw e});
 await shot('leads');
 await b('准备方案，查看推进时间线').click();await shot('lead-history');
 await b('更新进展').click();
 await page.locator('dialog [name=phase]').selectOption('submitted');
 await page.locator('dialog [name=note]').fill('初稿已发出');
 await page.locator('dialog [name=next]').fill('回访确认');
 await b('保存',page.locator('dialog[open]')).click();
 await page.locator('dialog[open]').waitFor({state:'hidden'});
 await b('查看线索 山野 · 品牌视觉更新').click();
 await b('前期投入与协作').click();
 const pitch=page.locator('dialog.pitch-dialog');
 await b('登记内部投入',pitch).click();
 await pitch.locator('[name=budgetCents]').fill('10000');
 await pitch.locator('input[type=checkbox]').check();
 await b('确认 · 登记内部投入',pitch).click();
 await b('服务任务',pitch).click();await b('外部采购',pitch).click();
 for(const [k,v] of Object.entries({label:'提案',vendor:'外部策划',fee:'8000',scope:'一套提案及合并修改'}))await pitch.locator('[name='+k+']').fill(v);
 await b('确认 · 外部采购',pitch).click();
 for(const [k,v] of [['登记交付','提案已收齐'],['确认验收','客户确认交付内容']]){
  await b(k,pitch).click();await pitch.locator('[name=note]').fill(v);await b('确认 · '+k,pitch).click();
 }
 await b('投入概况',pitch).click();
 await pitch.getByText('¥8,000').first().waitFor();await shot('pitch');
 const star=page.locator('dialog.is-panel');
 let queries=0;
 page.on('request',request=>{if(request.url().endsWith('/mobile/insights')&&request.postDataJSON()?.action==='ask')queries++});
 const times=[];
 const ask=async (q,expected)=>{
   const start=Date.now();
   await star.getByLabel('问小星星').fill(q);await b('发送问题',star).click();
   await star.locator('article').last().getByText(expected).first().waitFor().catch(async e=>{console.error((await star.innerText()).slice(-400));throw e});
   times.push(Date.now()-start);
 };
 await b('小星星操作提示',pitch).click();
 await ask('这次我方承担多少？',/8,000/);
 const article=star.locator('article').last();
 await article.getByLabel('关键数据').waitFor();
 const count=queries;
 await b('查看原文',article).click();
 await article.getByText(/我方承担.*8,000/).waitFor();
 assert.equal(await article.locator('.is-board').count(),0);
 await shot('star-original');
 await b('查看卡片',article).click();
 await article.getByLabel('关键数据').waitFor();
 assert.equal(queries,count);
 await shot('star-pitch');
 await ask('报价10万元，后续执行成本6万元，再做2000元样片还剩多少预算？',/30,000/);
 await article.getByText('我方预计新增承担',{exact:true}).waitFor();
 await shot('star-forecast');
 await ask('再做3000元样片会超预算吗？',/本轮预算缺口/);
 await article.getByText('¥1,000.00',{exact:true}).waitFor();
 await b('清空对话',star).click();await b('关闭操作提示',star).click();
 await page.setViewportSize({width:390,height:844});
 for(const tab of ['服务任务','共担约定','收付核对','推进时间线']){
   await b(tab,pitch).click();
   assert.ok(await pitch.evaluate(n=>n.scrollWidth<=n.clientWidth+1),tab);
 }
 await shot('pitch-history');
 await b('关闭线索协作',pitch).click();await page.keyboard.press('Escape');
 await page.setViewportSize({width:1440,height:900});
 await nav('合同中心');await shot('contracts');
 const review=page.locator('dialog.cr-sheet');
 await b('审查对方合同').click();
 await review.locator('select').first().locator('option').last().waitFor({state:'attached'});
 await review.getByLabel('来源项目').selectOption('p-sample');
 await review.getByLabel('来稿方').selectOption('供应商');
 assert.equal(await review.getByLabel('我方角色').inputValue(),'甲方');
 await review.getByLabel('来稿方').selectOption('客户');
 await review.getByLabel('来稿原件').setInputFiles({name:'客户发来的设计合同.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:sampleContract()});
 assert.equal(await b('审查并存入模板库',review).isEnabled(),false);
 await review.getByRole('checkbox').check();await shot('review-file');
 await b('审查并存入模板库',review).click();
 await review.getByText('修改轮次没有上限').waitFor().catch(async e=>{console.error((await review.innerText()).slice(-350),errors);throw e});
 await shot('review');
 await b('关闭来稿审查',review).click();
 await b('模板库').click();
 const card=page.locator('.contract-template-card').filter({hasText:'客户来稿'}).first();
 await card.getByText('来稿待核对').waitFor();
 assert.equal(await card.getByText('用此模板',{exact:true}).count(),0);
 await b('查看来稿审查',card).click();await review.locator('details.cr-fields>summary').click();
 await review.getByText(/甲方单位名称/).waitFor();
 await review.getByRole('checkbox').check();await b('核对并启用模板',review).click();
 await b('完成',review).click();await b('用此模板',card).waitFor();await shot('review-library');
 await nav('工作台');await b('小星星操作提示').click();await shot('star');
 await b('经营问答设置',star).click();await star.getByText('开启智能分析').waitFor();await shot('star-settings');
 assert.equal(await star.getByLabel('开启智能分析').isChecked(),false);
 await star.getByLabel('开启智能分析').check();
 await b('保存问答设置',star).click();
 await star.getByText(/已保存。只有需要分析时/).waitFor();
 await b('返回对话',star).click();
 await ask(today+' 有没有活？',/查询日期/);
 assert.match(await article.innerText(),/确认主视觉初稿/);
 await shot('star-date');
 const dateCount=queries;
 const dateArticle=star.locator('article').last();
 const dateSwitch=b('查看原文',dateArticle);
 const surface=await dateArticle.boundingBox();
 const control=await dateSwitch.boundingBox();
 assert.ok(control.x-surface.x<40&&control.y>surface.y+85);
 await dateSwitch.click();
 await dateArticle.getByText(/安排/).first().waitFor();
 assert.equal(await dateArticle.locator('.is-board').count(),0);
 assert.equal(queries,dateCount);
 await ask('第二天呢？',/没查到明确指派/);
 assert.equal(await article.locator('.is-board').count(),0,'没有安排时只需如实说明');
 assert.match(await article.locator('.is-origin').innerText(),/未调用外部模型/);
 assert.equal(await star.locator('article').first().getByText('查看卡片').count(),1);
 assert.equal(await star.locator('article').last().getByText('查看原文').count(),0);
 await b('关闭操作提示',star).click();await nav('合作方');await b('小星星操作提示').click();
 await star.locator('article').last().waitFor();assert.equal(await star.locator('article').count(),2);
 assert.equal(await star.locator('article').first().getByText('查看卡片').count(),1,'跨页保留已切换的原文');
 await ask('这周跟进哪些线索？',/需要跟进/);
 await shot('star-ask');
 const firstAnswer=Date.now();
 await b('进一步分析',star).click();
 await star.getByText(/先核对到期安排/).first().waitFor();
 const firstDelta=Date.now()-firstAnswer;
 await star.getByText(/可在日历中调整优先顺序/).first().waitFor();
 console.log('隔离浏览器 · 局域查询含输入和渲染（毫秒）',times.join(','),'模拟流式首段', firstDelta,'结束',Date.now()-firstAnswer);
 await article.locator('.is-origin').filter({hasText:'已回复'}).waitFor();
 await article.getByText('查看分析依据',{exact:true}).click();
 assert.match(await article.locator('.is-use').innerText(),/商务跟进/);
 await shot('star-stream');await b('清空对话',star).click();
 await ask('本月回款多少？',/客户实收/);
 assert.match(await article.locator('.is-board').innerText(),/48,000\.00/);
 assert.match(await article.locator('.is-board').innerText(),/9,600\.00/);
 await shot('star-money');
 await b('查看原文',article).click();
 assert.match(await article.locator('.is-facts').innerText(),/48,000\.00/);
 assert.match(await article.locator('.is-facts').innerText(),/9,600\.00/);
 await shot('star-money-plain');
 await b('查看卡片',article).click();
 await page.setViewportSize({width:360,height:740});await shot('star-money-compact');
 assert.equal(await article.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 await page.setViewportSize({width:1440,height:920});
 await ask('本月税务还有什么？',/期限内/);
 await star.getByText('税务与月结',{exact:true}).click();await tax.waitFor();
 await nav('工作台');await b('隐藏首页金额').click();
 await b('小星星操作提示').click();
 const reveal=star.getByRole('button',{name:'仅显示这条金额'});
 await reveal.first().waitFor();
 assert.equal(await reveal.count(),2);
 const beforeVisibility=queries;
 await reveal.first().click();
 assert.equal(await star.locator('.is-board').count(),1);
 assert.equal(await reveal.count(),1);
 await b('隐藏这条金额',star).click();
 assert.equal(await reveal.count(),2);
 await reveal.last().click();await b('关闭操作提示',star).click();
 await b('小星星操作提示').click();await reveal.first().waitFor();
 assert.equal(await reveal.count(),2,'重开对话后金额重新隐藏');
 assert.equal(queries,beforeVisibility);
 await b('清空对话',star).click();
 await b('关闭操作提示',star).click();await b('显示首页金额').click();
 assert.equal((await app.public('/ledger/api/mobile/insights',{method:'POST',headers:{...headers,Origin:'https://outside.invalid'},body:{action:'settings'}})).status,403);
 // On phones the guide lives behind an explicit action, leaving the composer and thread in view.
 await page.setViewportSize({width:360,height:740});
 await b('小星星操作提示').click();
 await star.locator('.is-welcome').waitFor();
 const field=star.getByLabel('问小星星');
 const checkComposer=async (h=740)=>{
   const box=await field.boundingBox(), frame=await star.boundingBox();
   assert.ok(box.y+box.height<=h&&box.y+box.height>=h-42,JSON.stringify({box,frame,h}));
   assert.ok(frame.y>=0&&frame.y+frame.height<=h&&frame.x>=0);
   assert.equal(await star.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1),true);
 };
 await checkComposer();await shot('chat-welcome');
 await b('这页怎么用',star).click();await star.getByText('注意事项',{exact:true}).waitFor();
 await b('返回问答',star).click();
 await field.fill('再问一句');
 await b('明天我有活吗？',star).click();
 await article.locator('.is-origin').waitFor();
 assert.equal(await field.inputValue(),'再问一句');
 await b('清空对话',star).click();
 await ask('「山海之间」这个项目整体情况怎么样？',/下一项是/);
 await article.locator('.is-origin').filter({hasText:'已回复'}).waitFor();
 assert.equal(await article.locator('.is-board').count(),0);
 assert.match(await article.locator('.is-narrative').innerText(),/确认主视觉初稿/);
 await checkComposer();await shot('chat-story');
 await ask('你看一下这个项目的回款还有多少没回来？我需要开发票吗？你整体帮我评估一下吧',/开票差额/);
 assert.match(await article.locator('.is-board').innerText(),/72,000.00/);
 assert.match(await article.locator('.is-origin').innerText(),/未授权分析/);
 assert.doesNotMatch(await article.innerText(),/申报日程|期限内/);
 await checkComposer();await shot('chat-collection');
 // Same question with explicit private analysis enabled. Only this fixture's
 // loopback model sees the aggregate. Clearing previous turns must release scope.
 await b('经营问答设置',star).click();
 await star.getByLabel('允许分析金额和财税状态').check();
 await b('保存问答设置',star).click();
 await star.getByText(/已保存。只有需要分析时/).waitFor();
 await b('返回对话',star).click();
 await page.setViewportSize({width:412,height:880});
 await ask('你看一下「山海之间」的回款还有多少没回来？我需要开发票吗？你整体帮我评估一下吧',/开票差额/);
 await article.locator('.is-origin').filter({hasText:'已回复'}).waitFor({timeout:5000});
 assert.match(await article.locator('.is-advice').innerText(),/先把回款和合同逐项对应。.*没有找到已签合同/);
 assert.match(await article.locator('.is-board').innerText(),/72,000.00/);
 await checkComposer(880);await shot('chat-approved');
 await ask('为什么呢？',/开票差额/);
 await article.locator('.is-origin').filter({hasText:'已回复'}).waitFor({timeout:5000});
 assert.match(await article.innerText(),/72,000.00/);
 assert.doesNotMatch(await article.innerText(),/税务提醒|项目进度|未授权/);
 await checkComposer(880);
 await page.setViewportSize({width:320,height:740});
 await field.fill('还能看看\n下周的安排吗？');
 await checkComposer();
 // Reproduce a software keyboard that shrinks only the visual viewport.
 await page.evaluate(()=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,value:391});
   visualViewport.dispatchEvent(new Event('resize'));
 });
 await checkComposer(391);
 await page.evaluate(()=>{
   delete visualViewport.height;
   visualViewport.dispatchEvent(new Event('resize'));
 });
 await b('清空对话',star).click();await b('关闭操作提示',star).click();
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(source=>window.eval(source),fs.readFileSync('mobile/shared/workspace.js','utf8'));
 const native=(action,body={})=>page.evaluate(async ([action,body,id])=>{
   if(!BiinMobile.request(id,action,body))throw Error('bridge rejected');
   for(let n=0;n<300;n++){
     const text=BiinMobile.take(id);
     if(text)return JSON.parse(text);
     await new Promise(resolve=>setTimeout(resolve,25));
   }
   throw Error('bridge timeout');
 },[action,body,randomUUID()]);
 const list=await native('leads');
 assert.ok(list.studioActions&&list.canPitch);
 const sample=list.items.find(l=>l.title==='山野 · 品牌视觉更新');
 assert.equal(sample.status,'已提交');
 assert.equal((await native('studioAction',{operation:'timeline',id:sample.id})).ok,true);
 await page.locator('dialog.acrm-dialog').getByText('推进时间线',{exact:true}).first().waitFor();
 await shot('native-timeline');
 assert.equal((await native('studioAction',{operation:'review'})).status,409);
 await page.keyboard.press('Escape');
 assert.equal((await native('studioAction',{operation:'review',id:'p-sample'})).ok,true);
 await review.getByText('历史来稿',{exact:false}).waitFor();
 assert.equal(await review.getByLabel('来源项目').inputValue(),'p-sample');
 await shot('native-review');assert.ok(await review.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
 await b('关闭来稿审查',review).click();
 const state=await app.public('/ledger/api/calendar/state',{headers});
 const person=state.data.participants[0];
 assert.ok(person?.name);
 const assigned=await app.public('/ledger/api/calendar/task',{method:'POST',headers,body:{
   revision:state.data.revision,projectId:'p-sample',title:'复核主视觉',phase:'custom',start:today,end:today,
   assigneeId:person.id,tentative:true
 }});
 assert.equal(assigned.status,200);
 const schedule=await native('calendar');
 const event=schedule.items.find(e=>e.title==='复核主视觉');
 assert.equal(event.status,'暂占');
 assert.ok(event.subtitle.includes(person.name));
 assert.equal((await native('studioAction',{operation:'schedule',id:event.id})).ok,true);
 await page.getByLabel('节点负责人').waitFor();
 assert.equal(await page.getByLabel('节点负责人').inputValue(),person.id);
 await page.getByLabel('档期状态').selectOption('confirmed');
 await shot('native-schedule');
 assert.ok(await b('保存到项目').isDisabled(),'同日已有主视觉初稿，调整前必须确认档期');
 await page.getByLabel('已核对档期，仍可安排').check();
 await b('保存到项目').click();
 await b('保存到项目').waitFor({state:'detached'});
 const dayReply=await native('insight',{action:'ask',id:randomUUID(),text:today+' 有没有活？'});
 assert.match(dayReply.insight.summary,/你有 2 项已确认/);
 assert.equal((await native('studioAction',{operation:'day',id:'2026-02-31'})).status,400);
 assert.equal((await native('studioAction',{operation:'day',id:dayReply.insight.sources[0].id})).ok,true);
 const evidence=(await native('insight',{action:'ask',id:randomUUID(),text:'本月要催哪些票？'})).insight;
 assert.equal(evidence.sources[0].id,'evidence');
 assert.equal((await native('studioAction',{operation:'proof',id:evidence.sources[0].month})).ok,true);
 await tax.getByRole('button',{name:'催票清单',pressed:true}).waitFor();
 const pitchReply=(await native('insight',{action:'ask',id:randomUUID(),text:'我方垫付多少？',context:{leadId:sample.id}})).insight;
 assert.equal(pitchReply.sources[0].pitch,true);
 assert.equal((await native('studioAction',{operation:'localPitch',id:pitchReply.sources[0].id})).ok,true);
 await pitch.getByText('¥8,000').first().waitFor();
 await b('关闭线索协作',pitch).click();
 const reply=await native('insight',{action:'ask',id:randomUUID(),text:'这单回款多少？',context:{projectId:'p-sample'}});
 assert.match(reply.insight.scope,/品牌更新/);
 assert.equal((await native('insight',{action:'ask',raw:[],id:randomUUID(),text:'今天'})).status,400);
 const ledger=reply.insight.sources[0];
 assert.equal(ledger.page,'entries');
 assert.match(ledger.month,/^20\d\d-\d\d$/);
 assert.equal((await native('studioAction',{operation:'sourceEntries',id:ledger.id,month:'2026-13'})).status,400);
 assert.equal((await native('studioAction',{operation:'sourceEntries',id:ledger.id,month:'2026-09'})).ok,true);
 await page.locator('input[type=month]').first().waitFor();
 assert.equal(await page.locator('input[type=month]').first().inputValue(),'2026-09');
 const nativePeriod=(section,month,id='')=>page.evaluate(detail=>!window.dispatchEvent(new CustomEvent('biin-native-period',{cancelable:true,detail})),{section,month,id});
 assert.equal(await nativePeriod('reports','2026-08'),false);
 assert.equal(await nativePeriod('entries','2026-13'),false);
 assert.equal(await nativePeriod('entries','2026-08','missing'),false);
 assert.equal(await nativePeriod('entries','2026-08',ledger.id),true);
 await page.waitForFunction(()=>document.querySelector('input[type=month]')?.value==='2026-08');
 assert.equal((await native('studioAction',{operation:'sourceProject',id:reply.insight.sources[1].id})).ok,true);
 await page.locator('.project-detail').getByText(/品牌更新/).first().waitFor();
 assert.deepEqual(errors,[]);
});
