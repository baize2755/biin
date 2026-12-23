// Produce a single offline page containing the workspace's own ledger checks.
import fs from 'node:fs';
import {build} from 'esbuild';
const base=new URL('../tools/片场账本备份自检.html',import.meta.url);
const validation=await build({entryPoints:['tools/filmledger-compat-check.mjs'],platform:'browser',bundle:true,
 globalName:'localChecks',format:'iife',minify:true,write:false,legalComments:'none'});
let page=fs.readFileSync(base,'utf8');
function replace(from,to){
 if(!page.includes(from))throw Error('自检页模板已改变');
 page=page.replaceAll(from,()=>to);
}
replace('片场账本备份自检','片场账本兼容检查 · 第二版');
replace('BIIN-FL-1','BIIN-FL-2');
replace('BIIN-备份自检诊断.json','BIIN-兼容诊断-2.json');
replace('<script>', '<script>'+validation.outputFiles[0].text+'<\/script>\n<script>');
replace("  const stats=checkLedger(json(await load('data.json'),'schema'),entries,report);",`
  const data=json(await load('data.json'),'schema');
  report.checks=localChecks.diagnose(data);
  let stats,problem;
  try{stats=checkLedger(data,entries,report)}catch(e){problem=e}
  const originals=entries.size-2;`);
replace("'+stats.files,20+Math.floor(79*i/stats.files)","'+originals,20+Math.floor(79*i/originals)");
replace("  report.stage='done';",`  report.originals='verified';
  if(problem){report.stage='data';throw problem}
  if(report.checks.length){report.stage='data';throw new CheckError('business')}
  report.stage='done';`);
replace('  environment: ', "  business: '这里有需要复核的旧版字段，请保存脱敏诊断，暂时不要手工修改原账。',\n  environment: ");
replace('const result=JSON.stringify({version,code,stage,zip,manifest,app,schema,arrays}', 'const result=JSON.stringify({version,code,stage,zip,manifest,app,schema,arrays,checks:report.checks,originals:report.originals}');
replace('<details id="info">','<details id="info" open>');
replace("  $('result').hidden=false;", "  $('info').open=true;\n  $('result').hidden=false;");
replace('备份结构与完整性检查通过','原件、账套结构与业务检查通过');
replace('查看并保存脱敏诊断','脱敏诊断');
replace('保存诊断文件','保存第二版诊断');
replace('检查文件格式、附件和记录关联','逐项核对操作历史、业务记录和附件');
replace('如果检查未通过，可以只把下面的诊断文件发给技术人员。','请点「保存第二版诊断」，只需发回生成的小文件。');
replace('<pre id="report"></pre>','<pre id="report" hidden></pre>');
replace('<a id="save"','<a style="display:inline-block;padding:8px 18px;border-radius:10px;color:white;background:#244680;text-decoration:none;" id="save"');
fs.mkdirSync('renderer',{recursive:true});
fs.writeFileSync('renderer/片场账本兼容检查-2.html',page);
