// Run after npm run build:workspace. All upstream responses and secrets are synthetic.
import {freeTestStudio} from './free-services-fixture.mjs';
import {queryQcc} from '../lib/qcc.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {chromium} from 'playwright';
import {openHub,hubServer} from '../network/hub.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const click=(scope,name)=>scope.getByRole('button',{name,exact:true}).click();
const secret=()=>randomBytes(24).toString('hex');
const studio='虚构工作室甲';
const company={name:'示例映像有限公司',creditCode:'913100000000000000',status:'存续',legalPerson:'演示人'};
const wait=(scope,text)=>scope.getByText(text,{exact:true}).first().waitFor();

test('Chromium · 工作台查询和中台服务授权、限额及撤权', {timeout:210000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const directory=mkdtempSync(join(tmpdir(),'biin-company-browser-'));
 const generated=[];
 const analysis={overview:'企业登记状态为存续。返回资料中有一条欠税公告，签约前建议核实对应期间和处理情况。',
  focus:['税务公告的发生时间与当前处理状态。','参保人数有记录，但未提供对应年度。'],
  steps:['向对方索取相关公告的处理凭据，核实是否已经结清。','签署合同前，再核对企业登记状态和收款主体。']};
 const queries=[],subjects=[],pages=[],errors=[],credentials=Array.from({length:5},secret);
 let hub;
 const server=hubServer(new Proxy({}, {get:(_,key)=>hub[key]}));
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  hub?.close();
  rmSync(directory,{recursive:true,force:true,maxRetries:3});
 });
 const origin='http://127.0.0.1:'+server.address().port;
 hub=openHub(directory,{origin,query:async input=>{
  queries.push(input.scene);subjects.push(input.keyword);
  return queryQcc(input,async url=>{
   const info={Name:company.name,CreditCode:company.creditCode,OperName:company.legalPerson,Status:company.status};
   const route=new URL(url).pathname;
   if(route==='/FuzzySearch/GetList'){
    const params=new URL(url).searchParams;
    const keyword=params.get('searchKey'),page=Number(params.get('pageIndex'));
    pages.push([keyword,page]);
    const standard=keyword==='示例映像';
    const rows=page===1?[
     info,{...info,Name:'示例映像香港有限公司',CreditCode:'33445566',No:'HK01234',StartDate:'2023-06-12',Address:'香港示例地址'},
     ...[1,2,3].map(i=>({Name:keyword+i+'有限公司'}))
    ]:[{Name:'示例映像第六家有限公司'}];
    return Response.json({Status:'200',Paging:{PageSize:5,PageIndex:page,...(standard?{TotalRecords:6}:{})},Result:rows});
   }
   if(route==='/ECIV4/GetBasicDetailsByName')return Response.json({Status:'200',Result:info});
   let data={...info,EconKind:'有限责任公司',Scale:'S'};
   if(route==='/RiskControl/Scan'){
    const counters=['TaxIllegal','TaxAbnormal','TaxHurry','TaxReminder','ShiXin','ZhiXing','Exception','ChattelMortgage',
     'Liquidation','EquityPledge','SeriousIllegal','EquityFreeze','JudicialSale','Bankruptcy','Sumptuary','EnvPunishment','PublicSecurityNotice','AdminPenalty'];
    data={...data,InsuredCount:'23',TaxCreditList:[{Year:'2025',Level:'B'}],TaxOweNotice:{TotalCount:'1',DataList:[{DataType:1,PublishOffice:'演示公告机关',Title:'增值税',PublishDate:'2026-02-01'}]},
     ...Object.fromEntries(counters.map(key=>[key,{TotalCount:'0'}]))};
   }else if(route==='/EnterpriseInfo/Verify'||route==='/CustomerDueDiligence/KYC'){
    data={...data,InsuredCount:route==='/EnterpriseInfo/Verify'?'21':'22'};
   }else throw Error('不可使用未授权接口');
   return Response.json({Status:'200',Result:{VerifyResult:1,Data:data}});
  });
 },chat:async request=>{
  generated.push(JSON.stringify(request.messages));
  return {text:JSON.stringify(analysis)};
 }});
 const executablePath=process.env.BROWSER_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({headless:true,executablePath,args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const admin=await browser.newPage(),opc=await browser.newPage();
 const noApiNumbers=async scope=>assert.doesNotMatch(await scope.innerText(),/\b(?:410|886|2001|2003|2006)\b/);
 for(const page of [admin,opc]){
  page.setDefaultTimeout(22000);
  page.on('pageerror',e=>errors.push(e.message));
 }
 try{await opc.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('工作台私密开通页不可用')}
 for(const [field,value] of Object.entries({...firstOwnerForm,confirmPassword:firstOwnerForm.password})){
  await opc.locator('input[name="'+field+'"]').fill(value);
 }
 await click(opc,'创建工作台');
 await opc.locator('.bw-home').waitFor();
 await opc.evaluate(invitation=>window.filmledger.opc('/join',invitation),{invitation:hub.invite(),name:studio});
 freeTestStudio(hub,hub.list()[0].code);
 try{await admin.goto(hub.issueSetup())}catch{throw Error('中台开通页不可用')}
 const pw=secret();
 await admin.locator('input[name=password]').fill(pw);
 await admin.locator('input[name=check]').fill(pw);
 await click(admin,'开通并登录');
 await click(admin,'服务与计费');
 const form=admin.locator('#by-dialog');
 async function setKey(provider,key,second){
  await click(admin,'配置'+provider);
  await form.locator('[name=key]').fill(key);
  if(second)await form.locator('[name=secret]').fill(second);
  await click(form,'保存凭据');
  await form.waitFor({state:'hidden'});
  assert.ok(!(await admin.content()).includes(key));
 }
 await setKey('企查查',credentials[0],credentials[1]);
 await setKey('豆包',credentials[2]);
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('3');
 await form.locator('[name=doubao]').fill('1');
 assert.equal(await form.locator('[name=terms]').count(),0);
 await click(form,'保存授权');
 await wait(form,'开通企查查时，请至少勾选一项允许的查询。');
 for(const [id,purpose] of Object.entries({search:'工商基础查询',fuzzy:'企业模糊搜索',verify:'企业信息核验',identity:'客户身份识别',risk:'合作风险排查',report:'综合调查报告'})){
  const label=await form.locator('[name='+id+']').evaluate(e=>e.closest('label').textContent);
  assert.ok(label.includes(purpose));
 }
 await noApiNumbers(form);
 for(const key of ['search','identity','risk','report'])await form.locator('[name='+key+']').check();
 assert.equal(await form.locator('[name=fuzzy]').isChecked(),false);
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await wait(admin,'0 / 3 次');
 await click(opc,'公司与设置');
 const settings=opc.locator('#company-services');
 await settings.locator('summary').click();
 // No origin change is needed on first use. Explicit local choices must survive a fresh status read.
 await settings.getByRole('button',{name:'管理企查查'}).waitFor();
 assert.deepEqual(await settings.locator('.qcc-source').allTextContents(),['中台授权','中台授权']);
 assert.equal(await settings.locator('.qcc-service select').count(),0);
 await wait(settings,'剩余 3 次');
 // Reproduce a pre-upgrade workspace with both pins left on a previous key.
 const file=join(app.dataRoot,'workspace-providers.bin');
 const safe=cloudSecretStorage(app.bearer.Authorization.slice('Bearer '.length));
 const prior=JSON.parse(safe.decryptString(readFileSync(file)));
 assert.ok(prior.qccHub&&prior.doubaoHub);
 prior.qccHub=prior.doubaoHub=secret();
 writeFileSync(file,safe.encryptString(JSON.stringify(prior)));
 await click(settings,'查看中台授权');
 const confirm=settings.getByRole('button',{name:'确认并恢复授权'});
 await confirm.waitFor();
 assert.deepEqual(await settings.locator('.qcc-source').allTextContents(),['待恢复','待恢复']);
 if(process.env.BIIN_COMPANY_SHOTS){
  await opc.setViewportSize({width:360,height:820});
  await settings.screenshot({path:join(process.env.BIIN_COMPANY_SHOTS,'recovery-narrow.png')});
 }
 await confirm.click();
 await wait(settings,'已恢复当前柏应号的中台授权。');
 assert.equal(await confirm.count(),0);
 assert.deepEqual(await settings.locator('.qcc-source').allTextContents(),['中台授权','中台授权']);
 assert.equal(queries.length+generated.length,0);
 if(process.env.BIIN_COMPANY_SHOTS){
  await opc.setViewportSize({width:390,height:844});
  await settings.screenshot({path:join(process.env.BIIN_COMPANY_SHOTS,'services-narrow.png')});
  await opc.setViewportSize({width:1280,height:950});
 }
 for(const service of ['豆包','企查查']){
  await click(settings,'管理'+service);
  assert.equal(await settings.getByLabel(service+'使用来源').inputValue(),'hub');
  assert.equal(await settings.locator('.qcc-service select').count(),1);
 }
 await settings.getByLabel('企查查使用来源').selectOption('local');
 await settings.locator('.qcc-consent input').check();
 await click(settings,'确认切换企查查');
 await wait(settings,'企查查已切换到工作台自有。');
 const sources=await opc.evaluate(()=>window.filmledger.opc('/providers',{action:'status'}));
 assert.equal(sources.qcc.source,'local');
 assert.equal(sources.doubao.source,'hub');
 await click(settings,'配置自有企查查');
 await settings.getByLabel('企查查 API Key').fill(credentials[3]);
 await settings.getByLabel('企查查 Secret').fill(credentials[4]);
 await click(settings,'保存凭据');
 await wait(settings,'企查查凭据已保存，尚未发起付费查询。');
 assert.equal(await settings.locator('input[type=password]').count(),0);
 opc.once('dialog',d=>d.accept());
 await click(settings,'清除凭据');
 await wait(settings,'已清除工作台自有企查查凭据。');
 const prices=settings.locator('.qcc-price-editor');
 await prices.locator('summary').click();
 await prices.getByLabel('工作台自有 工商基础查询（元/次）').fill('0.01');
 await prices.getByLabel('柏应中台 工商基础查询（元/次）').fill('0');
 await prices.getByLabel('柏应中台 企业模糊搜索（元/页）').fill('0.1234');
 await prices.getByLabel('柏应中台 风险排查与报告（元/次）').fill('2.5');
 await click(prices,'保存参考价');
 await wait(settings,'已更新查询参考价。');
 await click(settings,'查询企业');
 await wait(opc,'参考价 ¥0.01 / 次 · 以实际套餐为准');
 await click(opc,'关闭企业查询');
 await click(settings,'查看中台授权');
 await wait(settings,'已读取当前工作室的中台授权。');
 await settings.getByLabel('企查查使用来源').selectOption('hub');
 const switchQuery=settings.getByRole('button',{name:'确认切换企查查'});
 assert.equal(await switchQuery.isDisabled(),true);
 await settings.locator('.qcc-consent input').check();
 await switchQuery.click();
 await wait(settings,'企查查已切换到柏应中台。');
 await wait(opc,'柏应中台 · 按授权使用');
 await noApiNumbers(settings);
 assert.deepEqual(queries,[]);
 await opc.setViewportSize({width:390,height:844});
 await click(settings,'查询企业');
 const dialog=opc.locator('dialog.qcc-dialog');
 await wait(dialog,'本工作室使用中台服务免扣点');
 await noApiNumbers(dialog);
 const ask=async()=>{
  await dialog.getByRole('checkbox').check();
  await dialog.locator('button[type=submit]').click();
 };
 await dialog.getByLabel('本地查找').fill('示例映像');
 await dialog.getByLabel('本地查找').press('Enter');
 assert.equal(await dialog.getByLabel('企业全称',{exact:true}).inputValue(),'');
 assert.equal(await dialog.getByRole('button',{name:'确认查询'}).isDisabled(),true);
 assert.deepEqual(queries,[]);
 // A 410 grant does not let a member submit a local keyword to 886.
 await click(dialog,'改用企业模糊搜索');
 assert.equal(await dialog.getByLabel('企业搜索词').inputValue(),'示例映像');
 assert.equal(await dialog.getByRole('button',{name:'确认查询'}).isDisabled(),true);
 await dialog.getByText(/未获授权或定价已暂停/).waitFor();
 assert.equal(await dialog.getByRole('checkbox').count(),0);assert.ok(await dialog.getByRole('button',{name:'确认查询'}).isDisabled());
 assert.deepEqual(queries,[]);
 await dialog.getByLabel('查询用途').selectOption('search');
 await dialog.getByLabel('企业全称',{exact:true}).fill(company.name);
 await ask();
 await wait(dialog,company.name);
 await click(dialog,'填写核验资料');
 assert.equal(await dialog.getByLabel('统一社会信用代码').inputValue(),company.creditCode);
 await dialog.getByText(/未获授权或定价已暂停/).waitFor();
 assert.ok(await dialog.getByRole('button',{name:'确认查询'}).isDisabled());
 assert.deepEqual(queries,['search']);
 await dialog.getByLabel('查询用途').selectOption('identity');
 await wait(dialog,'本工作室使用中台服务免扣点');
 await ask();
 await wait(dialog,'22 人（年度未提供）');
 await wait(dialog,'客户身份识别结果');
 await dialog.getByLabel('查询用途').selectOption('risk');
 await wait(dialog,'本工作室使用中台服务免扣点');
 await ask();
 await wait(dialog,'合作风险排查结果');
 await dialog.getByText(/没有匹配的往来方/).waitFor();
 assert.equal(await dialog.getByRole('button',{name:'生成并保存报告'}).count(),0);
 const write=await opc.evaluate(async record=>{
  const data=body=>window.filmledger.request({route:'/api/data',method:body?'POST':'GET',body});
  return data({revision:(await data()).body.revision,ops:[{action:'save',record}]});
 },{kind:'contact',id:'report-contact',name:company.name,taxId:company.creditCode,role:'客户'});
 assert.equal(write.status,200,write.body.error);
 await dialog.getByLabel('查询用途').selectOption('report');
 await wait(dialog,'本工作室使用中台服务免扣点');
 await ask();
 await wait(dialog,'23 人（年度未提供）');
 await wait(dialog,'本次未提供 参保年度');
 await wait(dialog,'欠税公告 1 条');
 await noApiNumbers(dialog);
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await ask();
 await dialog.getByText(/复用已有结果/).waitFor();
 assert.deepEqual(queries,['search','identity','risk']);
 await click(dialog,'法律风险');
 await wait(dialog,'被执行人');
 await click(dialog,'经营风险');
 await wait(dialog,'清算信息');
 await click(dialog,'税务信用');
 await wait(dialog,'演示公告机关');
 await click(dialog,'企业资料');
 await wait(dialog,'有限责任公司');
 const sheet=opc.locator('dialog.qcc-sheet');
 await dialog.getByText(/脱敏企业资料.*本工作室免扣点/).waitFor();
 assert.equal(generated.length,0);
 await click(dialog,'生成并保存报告');
 await wait(sheet,analysis.overview);
 assert.equal(generated.length,1);
 for(const privateField of [company.name,company.creditCode,company.legalPerson,'演示公告机关'])assert.ok(!generated[0].includes(privateField));
 const shot=async name=>{
  if(process.env.BIIN_COMPANY_SHOTS)await opc.screenshot({path:join(process.env.BIIN_COMPANY_SHOTS,name+'.png')});
 };
 assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await shot('report-narrow');
 await opc.setViewportSize({width:1360,height:1024});
 await shot('report-wide');
 await click(sheet,'法律风险');
 await sheet.locator('.qcc-sections').scrollIntoViewIfNeeded();
 await shot('report-sections');
 await click(sheet,'关闭信息报告');
 await click(dialog,'查看历史报告');
 await sheet.getByText(/合作前建议重新核查/).waitFor();
 await wait(sheet,analysis.overview);
 await click(sheet,'历史报告');
 await sheet.locator('.qcc-list button').waitFor();
 await click(sheet,'关闭信息报告');
 await opc.setViewportSize({width:390,height:844});
 await dialog.getByLabel('企业全称',{exact:true}).fill('另一家示例有限公司');
 await ask();
 await dialog.getByText(/额度已用完/).waitFor();
 await click(dialog,'关闭企业查询');
 await opc.setViewportSize({width:1220,height:880});
 await click(opc,'商务与客户');
 await click(opc,'记线索');
 const lead=opc.locator('dialog.sl-modal');
 const icon=lead.getByRole('button',{name:'核查企业'});
 const checkIcon=async()=>{
  assert.equal(await icon.textContent(),'');
  const isInset=await icon.evaluate(node=>{
   const input=node.parentElement.querySelector('input').getBoundingClientRect();
   const button=node.getBoundingClientRect();
   return button.x>input.x+input.width/2&&button.right<=input.right&&
    button.y>=input.y&&button.bottom<=input.bottom&&button.width<=44;
  });
  assert.ok(isInset);
 };
 await lead.getByLabel('客户或品牌').fill('示例映像');
 await checkIcon();
 await click(lead,'核查企业');
 assert.equal(await dialog.getByLabel('本地查找').inputValue(),'示例映像');
 assert.equal(await dialog.getByLabel('企业全称',{exact:true}).inputValue(),'');
 await dialog.getByLabel('企业全称',{exact:true}).fill(company.name);
 await ask();
 await dialog.getByText(/复用已有结果/).waitFor();
 await click(dialog,'带入草稿');
 assert.equal(await lead.getByLabel('客户或品牌').inputValue(),company.name);
 assert.equal(await opc.evaluate(async()=>(await window.filmledger.agency.overview()).leads.length),0);
 await click(lead,'取消');
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('4');
 await form.locator('[name=verify]').check();
 assert.equal(await form.locator('[name=terms]').count(),0);
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await click(opc,'公司与设置');
 await settings.locator('summary').click();
 await click(settings,'查询企业');
 await dialog.getByLabel('查询用途').selectOption('verify');
 await dialog.getByLabel('企业全称',{exact:true}).fill(company.name);
 await dialog.getByLabel('统一社会信用代码').fill(company.creditCode);
 await ask();
 await wait(dialog,'21 人（年度未提供）');
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('0');
 await form.locator('[name=doubao]').fill('0');
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await ask();
 await dialog.getByText(/未授权|授权已变更/).waitFor();
 assert.deepEqual(queries,['search','identity','risk','verify']);
 assert.deepEqual(subjects,Array(4).fill(company.name));
 // A source switch on another device must invalidate the dialog's prior consent.
 await opc.evaluate(()=>window.filmledger.opc('/providers',{action:'source',provider:'qcc',source:'local',confirmed:true}));
 await ask();
 await dialog.getByText(/查询来源已变更/).waitFor();
 assert.deepEqual(queries,['search','identity','risk','verify']);
 await click(dialog,'关闭企业查询');
 // Enable only 886. Inspect the candidate list without spending an extra query on the selected company.
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('7');
 await form.locator('[name=fuzzy]').check();
 assert.equal(await form.locator('[name=search]').isChecked(),false);
 assert.equal(await form.locator('[name=terms]').count(),0);
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await opc.evaluate(()=>window.filmledger.opc('/providers',{action:'source',provider:'qcc',source:'hub',confirmed:true}));
 await click(settings,'查看中台授权');
 await wait(settings,'中台今日已用 4 次');
 await wait(settings,'剩余 3 次');
 await wait(settings,'中台授权用途 · 企业模糊搜索');
 await click(opc,'商务与客户');
 await click(opc,'记线索');
 await lead.getByLabel('客户或品牌').fill('示例映像');
 await opc.setViewportSize({width:360,height:780});
 await checkIcon();
 await click(lead,'核查企业');
 await dialog.getByLabel('企业全称',{exact:true}).fill(company.name);
 await dialog.getByText(/未获授权或定价已暂停/).waitFor();
 assert.equal(await dialog.getByRole('checkbox').count(),0);assert.ok(await dialog.getByRole('button',{name:'确认查询'}).isDisabled());
 await dialog.getByLabel('本地查找').fill('示例映像');
 await click(dialog,'改用企业模糊搜索');
 const keyword=dialog.getByLabel('企业搜索词'),cards=dialog.locator('.qcc-result article');
 await wait(dialog,'本工作室使用中台服务免扣点');
 await keyword.press('Enter');
 assert.deepEqual(pages,[]);
 await ask();
 await wait(dialog,'第 1 页 · 共 6 家');
 assert.equal(await cards.count(),5);
 await wait(dialog,'商业登记号 33445566（仅供参考）');
 await wait(dialog,'注册号 HK01234');
 await dialog.getByText(/成立于 2023-06-12/).waitFor();
 await wait(dialog,'香港示例地址');
 await noApiNumbers(dialog);
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await click(dialog,'下一页');
 await wait(dialog.locator('.qcc-pages'),'本工作室使用中台服务免扣点');
 await click(dialog,'取消翻页');
 await click(dialog,'下一页');
 assert.deepEqual(pages,[['示例映像',1]]);
 await click(dialog,'确认查询第 2 页');
 await wait(dialog,'第 2 页 · 共 6 家');
 await wait(dialog,'示例映像第六家有限公司');
 assert.equal(await cards.count(),1);
 assert.equal(await dialog.getByRole('button',{name:'下一页'}).count(),0);
 await click(dialog,'上一页');
 assert.deepEqual(pages,[['示例映像',1],['示例映像',2]]);
 await click(dialog,'确认查询第 1 页');
 await dialog.getByText(/复用已有结果/).waitFor();
 await click(cards.nth(1),'填写核验资料');
 assert.equal(await dialog.getByLabel('企业全称',{exact:true}).inputValue(),'示例映像香港有限公司');
 assert.equal(await dialog.getByLabel('统一社会信用代码').inputValue(),'');
 assert.equal(await dialog.getByRole('checkbox').count(),0);
 await dialog.getByLabel('查询用途').selectOption('fuzzy');
 await ask();
 await dialog.getByText(/复用已有结果/).waitFor();
 await click(cards.first(),'填写核验资料');
 assert.equal(await dialog.getByLabel('统一社会信用代码').inputValue(),company.creditCode);
 await dialog.getByLabel('查询用途').selectOption('fuzzy');
 await ask();
 await click(dialog,'下一页');
 await click(dialog,'确认查询第 2 页');
 await wait(dialog,'第 2 页 · 共 6 家');
 await click(dialog,'上一页');
 await keyword.fill('另一家');
 assert.equal(await dialog.getByRole('button',{name:'确认查询第 1 页'}).count(),0);
 assert.equal(await cards.count(),0);
 assert.equal(await dialog.getByRole('checkbox').isChecked(),false);
 assert.deepEqual(pages,[['示例映像',1],['示例映像',2]]);
 await ask();
 await wait(dialog,'第 1 页 · 总数未提供');
 await wait(dialog,'可以尝试查询下一页，可能没有更多结果。');
 await click(cards.nth(2),'带入草稿');
 await opc.setViewportSize({width:1220,height:880});
 assert.equal(await lead.getByLabel('客户或品牌').inputValue(),'另一家1有限公司');
 assert.equal(await opc.evaluate(async()=>(await window.filmledger.agency.overview()).leads.length),0);
 // Even a cached page must be denied after the administrator revokes the grant.
 await click(lead,'核查企业');
 await dialog.getByLabel('本地查找').fill('另一家');
 await click(dialog,'改用企业模糊搜索');
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('0');
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await ask();
 await dialog.getByText(/未授权|授权已变更/).waitFor();
 assert.equal(await cards.count(),0);
 await click(dialog,'关闭企业查询');
 await click(lead,'取消');
 assert.deepEqual(pages,[['示例映像',1],['示例映像',2],['另一家',1]]);
 assert.deepEqual(queries,['search','identity','risk','verify','fuzzy','fuzzy','fuzzy']);
 // The original contact survives a refresh and revocation of the provider grant.
 await opc.setViewportSize({width:1220,height:880});
 await opc.reload();
 await click(opc.locator('.sidebar'),'合作方');
 await click(opc,company.name+'的信息报告');
 await wait(sheet,analysis.overview);
 await click(sheet,'历史报告');
 await sheet.locator('.qcc-list button').waitFor();
 await shot('report-history');
 await sheet.locator('.qcc-list button').click();
 await wait(sheet,analysis.overview);
 await click(sheet,'重新核查');
 assert.equal(await dialog.getByLabel('查询用途').inputValue(),'report');
 assert.equal(await dialog.getByLabel('企业全称',{exact:true}).inputValue(),company.name);
 assert.equal(await dialog.locator('form button.qcc-query[type="submit"]').isDisabled(),true);
 await click(dialog,'关闭企业查询');
 assert.equal(generated.length,1);
 assert.deepEqual(queries,['search','identity','risk','verify','fuzzy','fuzzy','fuzzy']);
 for(const key of credentials)assert.ok(!(await opc.content()).includes(key)&&!app.logs().includes(key));
 assert.deepEqual(errors,[]);
});
