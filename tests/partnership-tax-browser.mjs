// Standalone UI regression with synthetic responses. No external data, tokens or server.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const result = await build({
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client';
    import TaxDesk from './src/TaxDesk';
    import {calculate,DEFAULTS} from './lib/ledger.mjs';
    const settings={...DEFAULTS,kind:'settings',id:'settings',startDate:'2026-01-01'};
    const records=[settings,{kind:'project',id:'p',code:'P001',name:'测试',status:'制作中',budget:12000},
      {kind:'entry',id:'r',projectId:'p',type:'vendor_ap',doc:'F-10',amount:10000,vat:600,invoice:'INV-900',date:'2026-03-24'}];
    const month='2026-04';
    const root=createRoot(document.querySelector('main'));
    window.render=canLink=>root.render(<TaxDesk canLink={canLink} settings={settings} records={records}
      month={month} calc={calculate(records,month)} notify={()=>{}}/>);
    window.calls=[];
    window.filmledger={opc:async (...args)=>{
      window.calls.push(args);
      if (window.calls.length>1) throw Error('do-not-print-this');
      return {items:[{id:'p1',title:'品牌短片',owner:'130001',projectId:'p',status:'settled',expenseCents:1000000,
        my:{code:'130001',bps:8400,paidCents:840000,pendingCents:0,dueCents:0,expectedProfitCents:1680000,profitCents:1680000,payoutCents:2520000},
        expenses:[{id:'e',title:'场地费',ref:'entry-r',invoice:'received',taxCents:50000,amountCents:1000000,
          parts:[{code:'130001',amountCents:840000,state:'verified'}]}]}]};
    }};
    window.render(false);
  `},jsx:'automatic',bundle:true,minify:true,write:false,outdir:'out',define:{'process.env.NODE_ENV':'"production"'}
});
const executablePath = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
const browser = await chromium.launch({executablePath,headless:true});
try {
  const page = await browser.newPage({viewport:{width:360,height:760}});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<!doctype html><html lang="zh"><body><main></main></body></html>');
  await page.addStyleTag({content:result.outputFiles.find(f=>f.path.endsWith('.css')).text});
  await page.addScriptTag({content:result.outputFiles.find(f=>f.path.endsWith('.js')).text});
  await page.getByText('申报准备',{exact:false}).first().waitFor();
  const button=page.getByRole('button',{name:/合伙对账/});
  assert.equal(await button.count(),0);
  await page.evaluate(()=>window.render(true));
  await button.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  await button.click();
  await page.locator('.txd-profit-project summary').click();
  const region=page.locator('.txd-profit');
  assert.deepEqual(await page.evaluate(()=>window.calls),[['/partnerships',{action:'list'}]]);
  const visible=await region.innerText();
  for (const expected of ['项目全期','2026-03-24','INV-900','票面税额有差异','16,800.00','25,200.00']) assert.ok(visible.includes(expected), expected);
  for(const width of [360,1280]) {
    await page.setViewportSize({width,height:760});
    assert.ok(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await region.getByRole('button',{name:'刷新合伙清单'}).click();
  await region.getByRole('alert').waitFor();
  assert.doesNotMatch(await region.innerText(), /INV-900|do-not-print-this/);
  assert.deepEqual(errors,[]);
  console.log('PASS 合伙对账 · 管理权限、按需读取、跨期核对、移动端布局、失联清除旧数据');
} finally {await browser.close();}
