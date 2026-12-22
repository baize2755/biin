// Exercise the shared Windows/macOS desktop protocol and native download manager.
// The only service is the isolated HTTPS fixture with its own temporary account.
import {chromium} from 'playwright';
import {test} from 'node:test';
import {randomBytes,X509Certificate} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import desktop from '../install/connection.cjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
import {restore} from '../lib/safecopy.mjs';

test('Windows/macOS 共用桌面连接层经 HTTPS 导出并下载可恢复的 .baice 加密备份',{timeout:90000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const base=path.dirname(app.dataRoot);
 const pin=new X509Certificate(fs.readFileSync(path.join(base,'tls.crt'))).fingerprint256;
 const client=await desktop.verify(desktop.parse('cloud',{address:app.origin,pin}).profile);
 const bridge=await desktop.bridge(client);
 t.after(()=>bridge.close());
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage({acceptDownloads:true});
 page.setDefaultTimeout(15000);
 const errors=[];
 page.on('pageerror',()=>errors.push('page-error'));
 fs.writeFileSync(path.join(app.dataRoot,'bridge.secret'),app.bearer.Authorization.slice(7),{flag:'wx',mode:0o600});
 const sample=randomBytes(256*1024);
 fs.writeFileSync(path.join(app.dataRoot,'fixture.bin'),sample,{flag:'wx',mode:0o600});
 try{await page.goto(bridge.open('#setup='+await app.issue()))}catch{throw Error('隔离开通失败。')}
 for(const [name,value] of Object.entries({...firstOwnerForm,confirmPassword:firstOwnerForm.password}))
  await page.locator('input[name="'+name+'"]').fill(value);
 const press=name=>page.getByRole('button',{name,exact:true}).click();
 await press('创建工作台');
 await press('公司与设置');
 await press('导出完整备份');
 const password=randomBytes(24).toString('hex');
 const form=page.getByRole('region',{name:'工作台与备份'});
 for(const [name,value] of Object.entries({currentPassword:firstOwnerForm.password,password,repeat:password}))
  await form.locator('input[name="'+name+'"]').fill(value);
 await press('开始后台备份');
 const link=form.getByRole('link',{name:'下载到本机',exact:true});
 await link.waitFor();
 const [transfer]=await Promise.all([page.waitForEvent('download'),link.click()]);
 assert.match(transfer.suggestedFilename(),/^BIIN-.*\.baice$/);
 const archive=path.join(base,'desktop.baice'),destination=path.join(base,'restore');
 await transfer.saveAs(archive);
 restore({archive,destination,password});
 assert.deepEqual(fs.readFileSync(path.join(destination,'fixture.bin')),sample);
 assert.deepEqual(errors,[]);
});
