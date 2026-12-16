import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {writeZip} from '../desktop/archive.mjs';
import {detectBlanks, fillDocx, inspectDocx, unzipBytes} from '../desktop/docx.mjs';
import {useServer} from './reimbursement-fixture.mjs';

const doc = 'word/document.xml';
const header = 'word/header1.xml';
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

function sandbox(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'filmledger-word-fill-'));
  return Promise.resolve().then(() => run(root)).finally(() => {
    fs.rmSync(root,{recursive:true,force:true});
  });
}

function template(root) {
  const filename = path.join(root,'template.docx');
  const xml = `<w:document ${ns}><w:body>
    <w:p><w:pPr><w:spacing w:after="100"/></w:pPr>
    <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="default">费用 {{费用</w:t></w:r>
    <w:r><w:t>明细}} 金额 {{含税总价}}</w:t></w:r></w:p>
    <w:p><w:r><w:t>原有条款</w:t></w:r></w:p>
    </w:body></w:document>`;
  writeZip(filename,[
    {name:'[Content_Types].xml',bytes:Buffer.from('<Types/>')},
    {name:doc,bytes:Buffer.from(xml)},
    {name:header,bytes:Buffer.from(`<w:hdr ${ns}><w:p><w:r><w:t>页眉</w:t></w:r></w:p></w:hdr>`)},
  ]);
  return fs.readFileSync(filename);
}

test('跨文字样式的字段保留换行、制表和空格，同段其他字段保持正确', () => sandbox(root => {
  const bytes = template(root);
  const fields = detectBlanks(inspectDocx(bytes));
  assert.deepEqual(fields.map(row => row.label),['费用明细','含税总价']);
  const destination = path.join(root,'filled.docx');
  const value = '交通 & 设备\r\n人员 <两名>\r停车\n\n 加班\t300';
  const result = fillDocx(bytes,fields,{[fields[0].id]:value,[fields[1].id]:'900 元'},destination);
  assert.equal(result.changed,2);
  const output = fs.readFileSync(destination);
  const parts = unzipBytes(output);
  const xml = parts.get(doc).toString();
  assert.equal((xml.match(/<w:br\/>/g)||[]).length,4);
  assert.match(xml,/<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">费用 交通 &amp; 设备<\/w:t><w:br\/><w:t xml:space="preserve">人员 &lt;两名&gt;<\/w:t>/);
  assert.match(xml,/<w:br\/><w:br\/><w:t xml:space="preserve"> 加班<\/w:t><w:tab\/><w:t xml:space="preserve">300<\/w:t>/);
  assert.match(xml,/<w:t xml:space="preserve"> 金额 900 元<\/w:t>/);
  assert.match(xml,/<w:pPr><w:spacing w:after="100"\/><\/w:pPr>/);
  assert.deepEqual(parts.get(header),unzipBytes(bytes).get(header));
  assert.equal(inspectDocx(output).paragraphs[1].text,'原有条款');
  assert.equal(result.sha256,inspectDocx(output).sha256);
}));

test('无效字符或超长内容返回字段名，失败时不生成文件', () => sandbox(root => {
  const bytes = template(root);
  const fields = detectBlanks(inspectDocx(bytes));
  const destination = path.join(root,'invalid.docx');
  for(const value of ['前\u0000后','前\u000b后','前\ufffe后','前\ud800后','过'.repeat(4001)]) {
    assert.throws(() => fillDocx(bytes,fields,{[fields[0].id]:value},destination),
      error => error.status===422 && error.message.includes('「费用明细」'));
    assert.equal(fs.existsSync(destination),false);
  }
}));

test('鸿蒙会话从已保存的合同生成多行 Word，归档并可下载原件', {timeout:15000},
 () => sandbox(root => useServer(async h => {
  const bytes = process.env.FILMLEDGER_CONTRACT_TEST_TEMPLATE
    ? fs.readFileSync(process.env.FILMLEDGER_CONTRACT_TEST_TEMPLATE) : template(root);
  const form = new FormData();
  form.append('file',new File([bytes],'待填写模板.docx',{type:mime}));
  const upload = await h.ok(await h.request('/api/contracts/upload-template',{method:'POST',headers:h.phone,body:form}));
  const templateRecord = await h.put({...upload.record,role:'甲方'}).then(reply=>reply.records[0]);
  const field = templateRecord.fields.find(row => /交付物、数量及规格|费用明细/.test(row.label));
  assert.ok(field);
  const savedText = '第一行：现场拍摄\r\n第二行：交付素材';
  const contract = {id:'multiline-draft',kind:'contract',code:'',name:'测试多行填充',role:'甲方',status:'草稿',
    projectId:'project',contactId:'advancer',templateId:templateRecord.id,amount:6000,rate:6,values:{[field.id]:savedText}};
  await h.put(contract);
  assert.equal((await h.records()).records.find(row=>row.id===contract.id).values[field.id],savedText);
  const before = await h.records();
  const request = {arg:contract.id,native:true};
  const generated = await h.ok(await h.post('/api/contracts/generate',request,h.phone));
  assert.equal(generated.archived,true);
  assert.equal(generated.changed,1);
  assert.equal(generated.download.base64,undefined);
  const after = await h.records();
  const versions = after.records.filter(row=>row.eventType==='version'&&row.contractId===contract.id);
  assert.equal(versions.length,1);
  assert.deepEqual(after.records.find(row=>row.id===contract.id),before.records.find(row=>row.id===contract.id));
  const version = versions[0];
  assert.equal(version.values[field.id],savedText);
  assert.equal(version.templateHash,inspectDocx(bytes).sha256);
  const download = await h.request('/api/files/'+version.attachments[0].id,{headers:h.phone});
  assert.equal(download.status,200);
  const filled = Buffer.from(await download.arrayBuffer());
  assert.equal(inspectDocx(filled).sha256,version.outputHash);
  const xml = unzipBytes(filled).get(field.part).toString();
  assert.match(xml,/第一行：现场拍摄<\/w:t><w:br\/><w:t[^>]*>第二行：交付素材/);

  const original = await h.request('/api/files/'+templateRecord.fileId,{headers:h.phone});
  assert.equal(original.status,200);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
  const invalid = {...before.records.find(row=>row.id===contract.id),values:{[field.id]:'前\u0000后'}};
  await h.put(invalid);
  const beforeInvalid = await h.records();
  const failed = await h.post('/api/contracts/generate',request,h.phone);
  assert.equal(failed.status,422);
  assert.ok((await failed.json()).error.includes(field.label));
  assert.deepEqual(await h.records(),beforeInvalid);
 })));
