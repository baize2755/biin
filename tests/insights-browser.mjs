// Isolated workspace. No external URLs, model calls, billing or live credentials.
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
import {taxToday} from '../lib/tax-reminders.mjs';
test('经营问答及工作台界面 · 合成工作室',{timeout:130000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true});if(!app)return;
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
  {kind:'project',id:'p-sample',name:'山海之间 · 品牌更新',status:'制作中',code:'P018',contactId:'c-sample',rate:6,contract:120000,budget:72000}];
 const saved=await app.public(api,{method:'POST',headers,body:{revision:(await app.public(api,{headers})).data.revision,ops:records.map(record=>({action:'save',record}))}});
 assert.equal(saved.status,200);
 await page.reload();await page.locator('.bw-home').waitFor();
 await nav('税务与月结');
 const tax=page.getByRole('region',{name:'智能税务提醒'});
 await b('提醒设置',tax).click();await tax.getByLabel('增值税纳税人身份').selectOption('general');
 await b('保存提醒设置',tax).click();await tax.locator('.tr29-row').first().waitFor();
 await shot('tax');await tax.locator('article button[aria-expanded]').first().click();await shot('tax-detail');
 await nav('合作方');await page.getByText(records[0].name,{exact:true}).first().waitFor();await shot('contacts');
 await nav('公司与设置');await shot('settings');
 await page.getByText('版本与升级',{exact:true}).first().click();
 await b('检查更新').waitFor();await page.locator('details.up32').evaluate(e=>e.scrollIntoView({block:'center'}));await shot('updates');
 await nav('商务与客户');await shot('leads');
 await nav('合同中心');await shot('contracts');
 await nav('工作台');await b('小星星操作提示').click();await shot('star');
 assert.deepEqual(errors,[]);
});
