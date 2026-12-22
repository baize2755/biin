import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {guideAsset} from '../cloud/guide.mjs';
import {VERSION} from '../lib/ledger.mjs';
import {firstOwnerFixture} from './first-owner-https-fixture.mjs';

const dir=new URL('../cloud/public/guide/',import.meta.url);
const version=JSON.parse(fs.readFileSync(new URL('../docs/guide-version.json',import.meta.url)));

test('指南 PDF、版本与截图清单一致，拒绝未列出的文件',async()=>{
 const pdf=fs.readFileSync(new URL('manual.pdf',dir));
 assert.equal(version.version,VERSION);
 assert.equal(version.pdf,createHash('sha256').update(pdf).digest('hex'));
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 assert.equal(version.pages,version.topics+2);
 assert.equal((await guideAsset('manual.pdf')).size,pdf.length);
 const images=fs.readdirSync(dir).filter(name=>name.endsWith('.png'));
 assert.equal(images.length,version.images);
 for(const name of images)assert.equal((await guideAsset(name)).mime,'image/png');
 for(const name of ['core.json','details.json','../index.html','../../server.mjs','manual.pdf/','./manual.pdf','a.png','__proto__'])
  assert.equal(await guideAsset(name),null);
});

test('独立工作台匿名指南只读，公开路径不提供用户会话、脚本桥接或业务权限',async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const base='/ledger/guide/';
 const page=await app.public(base);
 assert.equal(page.status,200);
 assert.equal(page.headers['set-cookie'],undefined);
 assert.match(page.headers['content-security-policy'],/connect-src 'none'/);
 assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
 assert.match(page.data,/reader\.js/);
 assert.doesNotMatch(page.data,/account-session|bridge\.js|app\.js/);
 for(const file of ['core.json','app.js','bridge.js','account-session.js','api/data','%2e%2e%2fapp.js','manual.pdf.tmp'])
  assert.equal((await app.public(base+file)).status,404,file);
 const pdf=await app.public(base+'manual.pdf',{method:'HEAD'});
 assert.equal(pdf.status,200);
 assert.equal(pdf.headers['content-type'],'application/pdf');
 assert.match(pdf.headers['content-disposition'],/^attachment/);
 assert.equal(pdf.data,'');
 assert.equal((await app.public(base,{method:'POST'})).status,405);
 for(const name of ['data','maintenance','accounts','guide/manual.pdf'])
  assert.equal((await app.public('/ledger/api/'+name)).status,401,name);
});
