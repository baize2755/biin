// Browser smoke test for the opening form, using only synthetic CSV values and a temporary browser profile.
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('..',import.meta.url));
const app=await build({
  stdin:{resolveDir:root,loader:'tsx',contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import OpeningDesk from './src/OpeningDesk';
    import {parseStatementTables} from './lib/statement-parser.mjs';
    import {DEFAULTS,calculate} from './lib/ledger.mjs';
    const Demo=()=>{
      const [records,set]=React.useState([]);
      return <OpeningDesk settings={{...DEFAULTS,startDate:'2026-11-01'}} records={records} canWrite={true}
        notify={m=>document.title=m}
        recognize={async f=>parseStatementTables([{name:f.name,rows:(await f.text()).trim().split('\\n').map(r=>r.split(','))}],f.name)}
        mutate={async ops=>{const records=ops.map(o=>o.record);window.calc=calculate(records,'2026-11');set(records);return true}}/>
    };
    createRoot(document.querySelector('main')).render(<Demo/>);`},
  bundle:true,write:false,jsx:'automatic',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'test-style',setup(b){b.onLoad({filter:/[.]css$/},()=>({contents:'',loader:'js'}));b.onResolve({filter:/[.]css$/},args=>({path:args.path,namespace:'mock'}))}}]
});
const exe=process.env.CHROME_BIN||process.env.BROWSER_EXECUTABLE||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser=await chromium.launch({executablePath:exe,headless:true});
try{
 const p=await browser.newPage({viewport:{width:1090,height:900}});
 p.setDefaultTimeout(4000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.setContent('<meta charset="utf-8"><main></main>');
 for(const name of ['style','baice-refined','work','opening'])await p.addStyleTag({content:readFileSync(new URL('../src/'+name+'.css',import.meta.url),'utf8').replace(/^@import.*$/gm,'')});
 await p.addScriptTag({content:app.outputFiles[0].text});
 const choose=async(name,contents)=>p.locator('input[type=file]').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(contents)});
 const press=async(name)=>p.getByRole('button',{name,exact:true}).click();
 const check=p.locator('.opdesk > label input[type=checkbox]');
 const save=p.getByRole('button',{name:'确认启用台账'});
 await p.getByLabel('第1行借方').fill('323.01');
 await p.getByLabel('第2行贷方').fill('323');
 await press('空项补 0');
 assert.equal(await check.isDisabled(),true);
 await p.getByLabel('第2行贷方').fill('323.01');
 await check.check();
 assert.equal(await save.isEnabled(),true);
 await p.getByLabel('第1行借方').fill('323.02');
 assert.equal(await save.isDisabled(),true);
 const balance='科目余额表 2026年10月\n科目编码,科目名称,期末借方余额,期末贷方余额\n1002,银行存款,1500,\n4001,实收资本,,1200\n4104,未分配利润,,300';
 const profit='利润表 2026年10月\n项目,本年累计金额\n营业收入,400\n所得税费用,100';
 await choose('余额表.csv',balance);
 await press('带入下方核对');
 await choose('利润表.csv',profit.replace('10月','09月'));
 assert.equal(await p.getByRole('button',{name:'带入下方核对'}).isDisabled(),true);
 await press('放弃本次识别');
 await choose('利润表.csv',profit);
 await press('带入下方核对');
 await press('空项补 0');
 await check.check();
 await save.click();
 await p.getByRole('button',{name:'更正期初'}).waitFor();
 const result=await p.evaluate(()=>window.calc);
 assert.equal(result.balance.bank,150000);assert.equal(result.ytd.net,30000);assert.equal(result.pl.revenue,0);
 for(const width of [390,940]){
   await p.setViewportSize({width,height:800});
   assert.ok(await p.locator('.opdesk').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 }
 assert.deepEqual(errors,[]);
 console.log('期初表浏览器通过：手填勾稽、期间冲突、分表导入、确认启用、桌面和手机宽度。');
}finally{await browser.close()}
