import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {makeBackup,inspectBackup} from '../desktop/backup.mjs';
import {sha256,writeZip} from '../desktop/archive.mjs';
import {demoRecords} from '../lib/ledger.mjs';

const source=new URL('../tools/片场账本备份自检.html',import.meta.url);
const pageURL='http://127.0.0.1/backup-check.html';
const marker='private-marker-never-share';
const at='2025-03-14T10:00:00.000Z';

function createLargeFixture(dir){
  const originals=path.join(dir,'originals');
  fs.mkdirSync(originals);
  const records=demoRecords();
  const uploads=[17,17].map(size=>{
    const id=randomUUID(),owner='local-owner';
    const bytes=Buffer.alloc(size*1024*1024,45);
    bytes.write('%PDF-1.4\n'+marker);
    fs.writeFileSync(path.join(originals,id),bytes);
    return {owner,id,size:bytes.length,object_key:owner+'/'+id,name:marker+'.pdf',mime:'application/pdf',at};
  });
  const record=records.find(row=>row.kind==='entry');
  record.attachments=uploads.map(({name,size,id})=>({name,size,id}));
  const audit=[{owner:'local-owner',id:randomUUID(),record_id:record.id,action:'create',at,before:null,after:JSON.stringify(record)}];
  const store={
    filePath:key=>path.join(originals,key.split('/')[1]),
    snapshot:()=>({records,uploads,audit})
  };
  const file=path.join(dir,marker+'.flbackup');
  makeBackup(store,file);
  assert.ok(fs.statSync(file).size>32*1024*1024);
  const inspected=inspectBackup(file);
  inspected.zip.close();
  return file;
}
function createVariant(dir,type){
  const id=randomUUID(),bytes=Buffer.from('small '+marker),owner=marker;
  const entry={id,object_key:owner+'/'+id,size:bytes.length,name:marker,mime:'text/plain',at};
  const data={app:'filmledger-cloud',schema:1,createdAt:at,records:demoRecords(),audit:[],uploads:[entry]};
  data.records[2].name='<img src=x onerror="window.bad=true">';
  data.records[2].attachments=[{id}];
  if(type==='schema')data.app=marker;
  if(type==='owner')entry.owner='not-the-owner';
  if(type==='reference')data.records[2].attachments=[{id:randomUUID()}];
  if(type==='nested')data.records.push({kind:'projectReimbursement',id:'nested',lines:[{attachments:[{id:'unknown'}]}]});
  if(type==='duplicate')data.records.push(data.records[2]);
  if(type==='unsupported')data.records[2].kind=marker;
  if(type==='settings')data.records=data.records.filter(r=>r.kind!=='settings');
  if(type==='empty')data.records=data.records.filter(r=>r.kind==='settings');
  if(type==='external')data.records[2].driveId='private';
  if(type==='audit')data.audit=[{id:'test.id',record_id:'document',at,action:'create',before:'',after:'null'}];
  if(type==='history')data.audit=[{id:randomUUID(),record_id:'document',at,action:'create',before:null,after:'[bad-json]'}];
  if(type==='contract')data.records.push({id:'c1',kind:'contractEvent',outputHash:'0'.repeat(64),attachments:[{id}]});
  if(type==='metadata')entry.size+=1;
  const rows=[{name:'data.json',bytes:Buffer.from(JSON.stringify(data))},{name:'attachments/'+id,bytes}];
  const files=rows.map(({name,bytes})=>({name,sha256:sha256(bytes),size:bytes.length}));
  if(type==='hash')files[1].sha256='0'.repeat(64);
  const manifest={format:'filmledger-full-backup',version:1,files};
  if(type==='manifest')manifest.files.push(files[1]);
  rows.push({name:'manifest.json',bytes:Buffer.from(JSON.stringify(manifest))});
  if(type==='path')rows.push({name:'../unsafe',bytes});
  const file=path.join(dir,type+'.flbackup');
  writeZip(file,rows,{compress:type==='compressed'});
  if(type==='crc'||type==='header'){
    const raw=fs.readFileSync(file);
    raw[type==='crc'?raw.indexOf(bytes):30]^=1;
    fs.writeFileSync(file,raw);
  }
  return file;
}

test('local .flbackup check reads the official exporter, diagnoses damaged archives and exports no business data',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-offline-check-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,args:['--no-sandbox']});
  t.after(()=>browser.close());
  const page=await browser.newPage({acceptDownloads:true});
  const errors=[],network=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',r=>{if(r.url()!==pageURL)network.push(r.url())});
  // Fulfil the initial document in memory without starting a server or requiring file: navigation.
  await page.route(pageURL,route=>route.fulfill({contentType:'text/html; charset=UTF-8',body:fs.readFileSync(source)}),{times:1});
  await page.context().setOffline(true);
  await page.goto(pageURL);
  page.setDefaultTimeout(15000);
  const pick=page.locator('#file');
  const result=page.locator('#result');
  async function check(file,expected){
    await pick.setInputFiles(file);
    await result.waitFor({state:'visible'});
    const json=await page.locator('#report').textContent();
    const report=JSON.parse(json);
    assert.equal(report.code,expected);
    assert.equal(await page.locator('#stats').isVisible(),expected==='ok');
    assert.doesNotMatch(await result.textContent(),/private-marker|never-share|img src=|onerror/);
    assert.ok(!await page.evaluate(()=>window.bad));
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
    return report;
  }
  const large=createLargeFixture(dir);
  const before=sha256(fs.readFileSync(large));
  // Cancel synchronously after the picker event so the check cannot win the race on a fast disk.
  await page.evaluate(()=>document.querySelector('#file').addEventListener('change',()=>document.querySelector('#stop').click(),{once:true}));
  await pick.setInputFiles(large);
  await page.locator('#choose').waitFor({state:'visible'});
  assert.deepEqual(await check(large,'ok'),{version:'BIIN-FL-1',code:'ok',stage:'done',zip:'stored',manifest:'v1',app:'offline',schema:'v1',arrays:'present'});
  for(const [id,total] of Object.entries({projects:1,entries:12,audit:1,files:2})){
    assert.equal(await page.locator('#'+id).textContent(),String(total));
  }
  assert.equal(sha256(fs.readFileSync(large)),before);
  await page.setViewportSize({width:360,height:720});
  const variants={cloud:'ok',crc:'integrity',hash:'integrity',schema:'schema',owner:'owner',metadata:'metadata',reference:'reference',nested:'reference',duplicate:'records',path:'directory',header:'directory',manifest:'manifest',compressed:'method',settings:'settings',empty:'empty',external:'external',history:'records',contract:'reference',unsupported:'unsupported'};
  for(const [type,expected] of Object.entries(variants)){
    await page.locator('#again').click();
    assert.equal(await page.locator('#report').textContent(),'');
    const report=await check(createVariant(dir,type),expected);
    if(type==='schema'){
      await page.locator('#info summary').click();
      const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()]);
      const json=fs.readFileSync(await download.path(),'utf8');
      assert.deepEqual(JSON.parse(json),{version:'BIIN-FL-1',code:'schema',stage:'data',zip:'stored',manifest:'v1',app:'unknown',schema:'v1',arrays:'present'});
      assert.deepEqual(JSON.parse(json),report);
      assert.equal(download.suggestedFilename(),'BIIN-备份自检诊断.json');
    }
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(network,[]);
});

test('第二版脱敏诊断继续检查附件，区分操作历史的空字段、重复引用和业务校验',async t=>{
  await import('../build/filmledger-doctor.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-second-check-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({acceptDownloads:true});
  const errors=[],network=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',r=>{if(r.url()!==pageURL)network.push(r.url())});
  const body=fs.readFileSync(new URL('../renderer/片场账本兼容检查-2.html',import.meta.url));
  await page.route(pageURL,route=>route.fulfill({contentType:'text/html; charset=UTF-8',body}),{times:1});
  await page.context().setOffline(true);
  await page.goto(pageURL);
  page.setDefaultTimeout(12000);
  for(const name of ['large','duplicate','history','hash','schema','audit']){
   const file=name==='large'?createLargeFixture(dir):createVariant(dir,name);
   await page.locator('#file').setInputFiles(file);
   await page.locator('#result').waitFor();
   const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()]);
   assert.equal(download.suggestedFilename(),'BIIN-兼容诊断-2.json');
   const raw=fs.readFileSync(await download.path(),'utf8');
   assert.doesNotMatch(raw,/private-marker|never-share|<img|onerror|2025|content/);
   const result=JSON.parse(raw);
   assert.equal(result.version,'BIIN-FL-2');
   if(name==='large'){assert.equal(result.code,'ok');assert.deepEqual(result.checks,[])}
   if(name==='history')assert.deepEqual(result.checks,['audit.after.nonJson']);
   if(name==='duplicate')assert.ok(result.checks.includes('row.duplicate'));
   if(name==='hash')assert.equal(result.code,'integrity');
   if(name==='schema')assert.equal(result.code,'schema');
   if(name==='audit')assert.deepEqual(result.checks,['audit.after.json-null','audit.before.empty','audit.id.qualified']);
   if(name!=='hash')assert.equal(result.originals,'verified');
   await page.locator('#again').click();
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(network,[]);
});
