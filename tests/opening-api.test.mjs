import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import {initializeStore,OWNER} from '../desktop/store.mjs';
import {DEFAULTS,calculate} from '../lib/ledger.mjs';

// Exercise the actual write route against a disposable SQLite DB without touching the shipped renderer.
const path=new URL('../desktop/data-route-source.ts',import.meta.url);
const source=readFileSync(path,'utf8').replace("from 'cloudflare:workers'","from './store.mjs'")
 .replace("from '../../../lib/ledger.mjs'","from '../lib/ledger.mjs'")
 .replace(/from '([.][^']+)'/g,(_,p)=>"from '"+new URL(p,path).href+"'");
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}}).outputText;
const route=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
test('期初通过真实 SQLite 事务保存，回滚错误批次，防止引用丢失或覆盖已起账数据',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'opening-api-'));
 const db=initializeStore(directory);
 t.after(()=>{db.close();rmSync(directory,{recursive:true,force:true})});
 const send=async(records,reason='',action='save',revision=db.revision())=>{
   const response=await route.POST(new Request('http://local.test/api/data',{method:'POST',
     headers:{'oai-authenticated-user-id':OWNER,'Content-Type':'application/json'},
     body:JSON.stringify({revision,reason,ops:records.map(record=>({action,record}))})}));
   return {status:response.status,body:await response.json()};
 };
 const settings={...DEFAULTS,kind:'settings',id:'settings',startDate:'2026-01-01'};
 const contact={kind:'contact',id:'c',name:'期初测试客户'};
 const opening={id:'opening',kind:'opening',month:'2026-01',ytd:{},confirmed:true,
   lines:[{account:'1122',contactId:'c',debit:1000},{account:'4104',credit:1000}]};
 const fail=await send([settings,contact,{...opening,lines:opening.lines.slice(0,1)}]);
 assert.equal(fail.status,400);assert.match(fail.body.error,/借贷不平衡/);
 assert.equal(db.snapshot().records.length,0);
 const result=await send([settings,contact,opening]);
 assert.equal(result.status,200,JSON.stringify(result));
 assert.equal((await send([opening],'','save',0)).status,409);
 assert.equal((await send([contact],'误删引用','delete')).status,400);
 assert.equal((await send([opening],'误删期初','delete')).status,400);
 assert.equal((await send([{...settings,startDate:'2025-10-01'}])).status,400);
 assert.equal((await send([{...opening,source:'原表'}])).status,400);
 assert.equal((await send([{...opening,source:'原表'}],'核实源文件')).status,200);
 assert.equal((await send([{kind:'entry',id:'r',doc:'r',type:'receive_ar',date:'2026-01-04',contactId:'c',amount:400}])).status,200);
 assert.equal((await send([opening],'覆盖已起账数据')).status,400);
 const snapshot=db.snapshot();
 assert.ok(snapshot.audit.some(a=>a.action.includes('核实源文件')));
 const calc=calculate(snapshot.records,'2026-01');
 assert.equal(calc.contacts[0].ar,60000);assert.equal(calc.balance.bank,40000);
 assert.equal(calc.pl.revenue,0);assert.equal(calc.balance.diff,0);
});
