// Run with node tests/lead-auto-browser.cjs from the source root. No network calls or real customer records.
const {createRequire}=require('node:module');
const r=createRequire(process.cwd()+'/package.json'),{chromium}=r('playwright'),{build}=r('esbuild'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
const source=[
'import React from "react";import {createRoot} from "react-dom/client";',
'import LeadDesk from "./src/LeadDesk";import OpeningDesk from "./src/OpeningDesk";import {AssetAccess} from "./src/AssetButton";',
'const mockFile={id:"abc",name:"cloud.txt",size:15,mime:"text/plain",private:true};',
'window.calls=[];window.saved=[];window.filmledger={drive:async()=>({files:[mockFile]}),workspaceFetch:async(url,c)=>{',
'if(url.endsWith("status"))return Response.json({aiReady:true});if(url.includes("upload"))return Response.json({...mockFile,id:"upload",name:"brief.txt"});',
'const q={text:c.body.get("text"),ai:c.body.get("allowAI"),ids:c.body.getAll("id")};window.calls.push(q);',
'if(q.text==="slow")await new Promise(r=>setTimeout(r,1600));return Response.json({draft:{title:q.text||"来自材料",company:q.text||"测试客户",expectedCents:30000,categoryId:"tvc"},source:"模拟",warnings:[]})}};',
'const el=document.getElementById("app");const root=createRoot(el);const file=async(f,ai)=>{window.calls.push({name:f.name,ai});return {lines:[{account:"1002",debit:5}],month:"2026-02"}};',
'window.opening=()=>root.render(<OpeningDesk records={[]} settings={{startDate:"2026-02-01"}} canWrite notify={()=>{}} mutate={async()=>{throw Error("unexpected save")}} recognize={file} aiReady={false}/>);',
'root.render(<React.StrictMode><AssetAccess.Provider value={true}><LeadDesk quickAdd canWrite crm={{clients:[],people:[]}} today="2026-01-02" clearError={()=>{}} save={async v=>{window.saved.push(v);return true}}/></AssetAccess.Provider></React.StrictMode>);'
].join('\n');
const out=await build({loader:{'.webp':'dataurl'},stdin:{contents:source,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},platform:'browser'});
const browser=await chromium.launch({...(process.env.BIIN_TEST_CHROMIUM_PATH?{executablePath:process.env.BIIN_TEST_CHROMIUM_PATH}:{channel:'chrome'}),headless:true});try{
const a=await browser.newPage({viewport:{width:390,height:812}});a.setDefaultTimeout(4300);
const errors=[];a.on('pageerror',e=>{errors.push(e.message);console.error(e.message.slice(0,180))});
const css=['style','baice-brand','baice-refined','agency-crm','smart-lead','opening'].map(n=>fs.readFileSync('src/'+n+'.css','utf8').replace(/^@import.*$/gm,'')).join('\n');
await a.route('http://localhost/**',route=>route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><html lang=zh><head><style>'+css+' html,body{overflow:auto;padding:0}</style></head><body><main id=app class="acrm"></main></body></html>'}));
await a.goto('http://localhost/');await a.addScriptTag({content:out.outputFiles[0].text});
const btn=name=>a.getByRole('button',{name,exact:true}),calls=()=>a.evaluate(()=>window.calls);
await btn('仅本地').waitFor();assert.equal((await calls()).length,0);
await a.locator('.sl-card input[type=file][multiple]').setInputFiles({name:'brief.txt',mimeType:'text/plain',buffer:Buffer.from('brief')});
await a.locator('.sl-review').waitFor();
assert.deepEqual((await calls())[0],{text:'',ai:'true',ids:['upload']});
const title=a.locator('dialog input[name=title]');
assert.equal(await title.inputValue(),'来自材料');
await title.fill('保留我的编辑');
await btn('从云盘选择').click();await a.locator('.sl-cloud-list button').click();await btn('添加所选 1 份').click();
await a.locator('.sl-review').waitFor();assert.equal(await title.inputValue(),'保留我的编辑');assert.deepEqual((await calls())[1].ids,['upload','abc']);
await btn('粘贴聊天').click();
const clip=a.getByLabel('粘贴客户沟通文字');await clip.fill('one');await clip.fill('two');await clip.fill('slow');await a.waitForFunction(()=>window.calls.length===3);
await clip.fill('fast');await a.waitForFunction(()=>window.calls.length===4);await a.waitForTimeout(970);
assert.equal(await a.locator('#app dialog [list=acrm-company]').inputValue(),'fast');
assert.equal(await title.inputValue(),'保留我的编辑');assert.equal((await calls()).length,4);
assert.equal(await a.evaluate(()=>window.saved.length),0);
await btn('仅本地').click();await clip.fill('local');await a.waitForTimeout(1150);assert.equal((await calls()).length,4);
await btn('本地提取').click();await a.locator('.sl-review').waitFor();assert.equal((await calls()).at(-1).ai,'false');
await a.evaluate(()=>window.opening());const file=a.locator('.opdesk input[type=file]');await file.waitFor({state:'attached'});
const fill=async name=>file.setInputFiles({name,mimeType:'image/png',buffer:Buffer.from('fake')});
await a.evaluate(()=>window.dispatchEvent(new CustomEvent('baice-ai-changed',{detail:true})));await btn('仅本地').waitFor();
await fill('sheet.png');await a.locator('.op-preview').waitFor();
assert.equal((await calls()).at(-1).ai,true);
assert.equal(await a.getByLabel('第1行借方').inputValue(),'');
await btn('带入下方核对').click();assert.equal(await a.getByLabel('第1行借方').inputValue(),'5');
await fill('sheet2.png');await a.locator('.op-preview').waitFor();assert.equal((await calls()).at(-1).ai,true);
await btn('仅本地').click();await fill('sheet3.png');await a.waitForTimeout(120);assert.equal((await calls()).at(-1).name,'sheet2.png');
await fill('sheet.csv');await a.waitForTimeout(150);assert.equal((await calls()).at(-1).ai,false);
assert.deepEqual(errors,[]);
console.log('PASS Chrome auto upload, drive, typing debounce, stale reply rejection, manual edits, local-only, setup event, report preview and explicit apply.');
}finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,400),e.stack?.split('\n').find(l=>l.includes('lead-auto-browser.cjs')));process.exitCode=1});
