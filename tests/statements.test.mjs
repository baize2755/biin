import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeZip} from '../desktop/archive.mjs';
import {recognizeStatement,statementAIReady,statementMaxBytes} from '../cloud/statements.mjs';

const csv = (text,opts={})=>recognizeStatement({name:'账表.csv', bytes:Buffer.from(text), ...opts});

// Build a real, deflated Office Open XML workbook, with relationships and inline cells.
// Cells supplied as {formula: "..."} intentionally have no cached value.
function workbook(sheets) {
  const dir=mkdtempSync(join(tmpdir(),'baice-statement-'));
  const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/package/2006/relationships';
  const type='application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const parts=[];
  const put=(name,xml)=>parts.push({name,bytes:Buffer.from('<?xml version="1.0" encoding="UTF-8"?>'+xml)});
  const idList=Object.keys(sheets).map((_,i)=>i+1);
  put('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+
    '<Override PartName="/xl/workbook.xml" ContentType="'+type+'sheet.main+xml"/>'+
    idList.map(i=>'<Override PartName="/xl/worksheets/sheet'+i+'.xml" ContentType="'+type+'worksheet+xml"/>').join('')+'</Types>');
  put('_rels/.rels','<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+office+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  put('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+office+'"><sheets>'+
    Object.keys(sheets).map((k,i)=>'<sheet name="'+k+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
  put('xl/_rels/workbook.xml.rels','<Relationships xmlns="'+rel+'">'+idList.map(i=>
    '<Relationship Id="rId'+i+'" Type="'+office+'/worksheet" Target="worksheets/sheet'+i+'.xml"/>').join('')+'</Relationships>');
  Object.values(sheets).forEach((rows,i)=>{
    const xml=rows.map((r,k)=>'<row r="'+(k+1)+'">'+r.map((v,j)=>{
      const ref=String.fromCharCode(65+j)+(k+1);
      if (v==null) return '';
      if (typeof v==='number') return '<c r="'+ref+'"><v>'+v+'</v></c>';
      if (v.formula) return '<c r="'+ref+'"><f>'+v.formula+'</f></c>';
      return '<c r="'+ref+'" t="inlineStr"><is><t>'+v+'</t></is></c>';
    }).join('')+'</row>').join('');
    put('xl/worksheets/sheet'+(i+1)+'.xml','<worksheet xmlns="'+main+'"><sheetData>'+xml+'</sheetData></worksheet>');
  });
  try {
    const path=join(dir,'账表.xlsx');
    writeZip(path,parts,{compress:true});
    return {name:'账表.xlsx',bytes:readFileSync(path)};
  } finally {rmSync(dir,{recursive:true,force:true});}
}

const trial=[
  ['科目余额表'],['2026年1月至2026年11月','单位：人民币元'],
  ['科目编码','科目名称','期初余额',null,'本期发生额',null,'期末余额',null,'客户名称','项目名称'],
  [null,null,'借方','贷方','借方','贷方','借方','贷方'],
  ['1002','银行存款',123,0,999,0,800.2,null],
  ['1002.01','甲银行',123,0,999,0,500.1,null],
  ['1002.02','乙银行',123,0,999,0,300.1,null],
  ['1122','应收账款',10,0,999,0,100,0,'甲客户','项目一'],
  ['4001','实收资本',0,5,0,100,0,800],
  ['4104','未分配利润',0,5,0,100,0,105.2],
  ['4103','本年利润',0,5,0,100,5,0],
  [null,'合计',0,0,0,0,905.2,905.2]
];
const balance=[
  ['资产负债表'],['2026年11月30日','单位：元'],
  ['资 产','行次','期末余额','年初余额','负债和所有者权益（或股东权益）','行次','期末余额','年初余额'],
  ['货币资金',1,980,123,'应付账款',41,20,0],
  ['应收账款',2,40,60,'应交税费',42,85,5],
  ['固定资产原价',3,50,60,'实收资本（或股本）',60,900,0],
  ['减：累计折旧',4,15,60,'未分配利润',65,50,60],
  ['固定资产账面价值',5,35,0],
  ['资产总计',30,1055,60,'负债和所有者权益合计',70,1055,60]
];
const income=[
  ['利润表'],['2026年11月','金额单位：元'],
  ['项 目','行次','本月金额','本年累计金额'],
  ['一、营业收入',1,10,2000],['减：营业成本',2,1,1800],
  ['税金及附加',3,0,1],['销售费用',4,0,0],['管理费用',5,0,90],
  ['财务费用',6,0,'(0.95)'],['减：所得税费用',7,0,10.5],['四、净利润',8,0,99.45]
];

test('XLSX 多层期末列、末级科目核对合并、4103 结转及同月利润表',async()=>{
  const r=await recognizeStatement(workbook({科目余额表:trial,资产负债表:balance,利润表:income}));
  assert.equal(r.month,'2026-12');
  assert.deepEqual(r.lines.map(l=>[l.account,l.debit??-l.credit]),[['1002',800.2],['1122',100],['4001',-800],['4104',-100.2]]);
  assert.equal(r.lines[1].contactName,'甲客户');
  assert.equal(r.lines[1].projectName,'项目一');
  assert.deepEqual(r.ytd,{'6001':2000,'6401':1800,'6403':1,'6601':0,'6602':90,'6603':-0.95,'6801':10.5});
  assert.ok(!r.warnings.join().includes('不平'));
});

test('XLSX 左右两侧期末余额，不误用年初、不猜货币资金或应交税费',async()=>{
  const r=await recognizeStatement(workbook({资产负债表:balance,利润表:income}));
  assert.deepEqual(r.lines.map(l=>[l.account,l.debit??-l.credit]),
    [['',980],['2202',-20],['1122',40],['',-85],['1601',50],['4001',-900],['1602',-15],['4104',-50]]);
  assert.equal(r.lines[0].label,'货币资金');
  assert.equal(r.ytd['6001'],2000);
  assert.ok(!r.warnings.join().includes('不平'));
});

test('XLSX 跨年不结转上年损益，单独利润表可以只导入本年累计',async()=>{
  const change=rows=>[rows[0],['2026年12月31日','单位：元'],...rows.slice(2)];
  const r=await recognizeStatement(workbook({资产负债表:change(balance),利润表:change(income)}));
  assert.equal(r.month,'2027-01');
  assert.equal(r.ytd,undefined);
  const ytd=await recognizeStatement(workbook({利润表:income}));
  assert.equal(ytd.lines.length,0);
  assert.equal(ytd.ytd['6401'],1800);
});

test('XLSX 拒绝同一类型多表、跨期混合、缺失缓存的公式和篡改的上级汇总',async()=>{
  await assert.rejects(recognizeStatement(workbook({A:trial,B:trial})),/多张/);
  await assert.rejects(recognizeStatement(workbook({A:trial,B:[['2025-07'],...income.slice(2)]})),/期间不一致/);
  const noCache=structuredClone(balance);
  noCache[3][2]={formula:'D4+1'};
  await assert.rejects(recognizeStatement(workbook({无缓存:noCache})),/缓存数值/);
  const conflict=structuredClone(trial);
  conflict[4][6]=900;
  await assert.rejects(recognizeStatement(workbook({总账:conflict})),/下级科目/);
});

test('CSV 引号和千分位、换行、往来辅助、借贷方向、单位换算',async()=>{
  const r=await csv('\ufeff2026-11-30,单位：万元\r\n科目代码,科目名称,方向,期末余额,往来单位\r\n1002,银行存款,借,"1,234.50",\r\n2202,应付账款,贷,0.000003,"甲,乙""传媒"""\r\n');
  assert.equal(r.month,'2026-12');
  assert.equal(r.lines[0].debit,12345000);
  assert.equal(r.lines[1].credit,0.03);
  assert.equal(r.lines[1].contactName,'甲,乙"传媒"');
  const opening=await csv('2026年11月\n科目,期初借方余额,期初贷方余额\n银行存款,11,\n实收资本,,11');
  assert.equal(opening.month,'2026-11');
});

test('CSV 不将库存商品、销项税额和应交税费误配，不漏累计折旧',async()=>{
  const r=await csv('科目代码,科目名称,借方,贷方\n1405,库存商品,1,\n2221o,增值税销项,,5\n1602,累计折旧,,9\n222101,增值税进项,2,\n222102,待认证进项税额,1,\n222103,期末留抵税额,10,\n');
  assert.deepEqual(r.lines.map(l=>l.account),['','','1602','','2221p','2221i']);
  assert.equal(r.month,undefined);
});

test('方向随期末列，且同月不同企业禁止混用',async()=>{
  const r=await csv('科目代码,科目名称,方向,期初余额,本期借方,本期贷方,方向,期末余额\n4104,未分配利润,借,102,0,301,贷,199');
  assert.equal(r.lines[0].credit,199);
  const different=workbook({资产负债表:[['编制单位：甲方'],...balance],利润表:[['编制单位：乙方'],...income]});
  await assert.rejects(recognizeStatement(different),/企业名称/);
});

test('拒绝不清晰的金额、发生额、文件格式、外币及超限输入',async()=>{
  await assert.rejects(csv('科目,借方,贷方\n银行存款,12.001,0'),/整分/);
  await assert.rejects(csv('科目,借方,贷方\n银行存款,=1000,0'),/金额/);
  await assert.rejects(csv('科目,本期借方发生额,本期贷方发生额\n银行存款,1000,0'),/未能识别/);
  await assert.rejects(csv('单位：美元\n科目,借方,贷方\n银行存款,1,0'),/本位币/);
  await assert.rejects(csv('a',{name:'旧格式.xls'}),{status:415});
  await assert.rejects(csv('a',{bytes:Buffer.alloc(statementMaxBytes+1)}),{status:413});
});

test('视觉识别仅在显式确认且服务端已配置时发送，AI 响应只作为原始表格读取',async t=>{
  const orig={key:process.env.ARK_API_KEY, model:process.env.BAICE_STATEMENT_ARK_MODEL};
  delete process.env.ARK_API_KEY;
  delete process.env.BAICE_STATEMENT_ARK_MODEL;
  t.after(()=>{
    if (orig.key!==undefined) process.env.ARK_API_KEY=orig.key;
    else delete process.env.ARK_API_KEY;
    if (orig.model!==undefined) process.env.BAICE_STATEMENT_ARK_MODEL=orig.model;
    else delete process.env.BAICE_STATEMENT_ARK_MODEL;
  });
  const file={name:'公司私密报表.png',mime:'image/png',
    bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAwUBAScY42YAAAAASUVORK5CYII=','base64')};
  const fetchMock=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions');
    assert.equal(options.redirect,'error');
    assert.ok(!options.body.includes(file.name));
    const body=JSON.parse(options.body);
    assert.equal(body.messages.at(-1).content.find(x=>x.type==="image_url").image_url.url,'data:image/png;base64,'+file.bytes.toString('base64'));
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({rows:balance,lines:[{account:'1002',debit:555}]})}}]});
  });
  assert.equal(statementAIReady(),false);
  await assert.rejects(recognizeStatement({...file,allowAI:true}),{status:503});
  process.env.ARK_API_KEY='mock-test-only';
  process.env.BAICE_STATEMENT_ARK_MODEL='mock-vision-id';
  assert.equal(statementAIReady(),true);
  await assert.rejects(recognizeStatement(file),{status:403});
  await assert.rejects(recognizeStatement({...file,allowAI:'true'}),{status:403});
  await assert.rejects(recognizeStatement({...file,bytes:Buffer.from('test'),allowAI:true}),{status:415});
  await csv('科目,借方,贷方\n银行存款,1,0',{allowAI:true});
  await recognizeStatement({...workbook({资产负债表:balance}),allowAI:true});
  assert.equal(fetchMock.mock.callCount(),0);
  const r=await recognizeStatement({...file,allowAI:true});
  assert.equal(fetchMock.mock.callCount(),1);
  assert.equal(r.lines[0].account,'');
  assert.equal(r.lines[0].debit,980);
  fetchMock.mock.mockImplementation(async()=>Response.json({choices:[{finish_reason:'length',message:{content:'{}'}}]}));
  await assert.rejects(recognizeStatement({...file,allowAI:true}),/不完整/);
  fetchMock.mock.mockImplementation(async()=>Response.json({error:'hidden provider detail'},{status:401}));
  await assert.rejects(recognizeStatement({...file,allowAI:true}),e=>e.status===502 && !e.message.includes('hidden'));
});
