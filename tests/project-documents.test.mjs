import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {writeZip} from '../desktop/archive.mjs';import {workbookText,prepareProjectDocument} from '../cloud/project-documents.mjs';
function zipped(parts){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'project-doc-test-')),file=path.join(dir,'doc.zip');try{writeZip(file,Object.entries(parts).map(([name,bytes])=>({name,bytes:Buffer.from(bytes)})));return fs.readFileSync(file);}finally{fs.rmSync(dir,{recursive:true,force:true});}}
const workbook=(extra={})=>zipped({'xl/workbook.xml':'<workbook><sheets><sheet name="明细费用 " r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>制作金额</t></is></c><c r="B1"><f>100*1.06</f><v>106</v></c><c r="C1"><f>NOW()</f></c></row></sheetData></worksheet>',...extra});
test('XLSX retains sheet names, cell locations and cached values without executing formulas',()=>{const text=workbookText(workbook());assert.match(text,/明细费用 /);assert.match(text,/B1=106/);assert.match(text,/NOW\(\).*缓存缺失/);});
test('XLSX external links and macros are rejected',()=>{assert.throws(()=>workbookText(workbook({'xl/externalLinks/externalLink1.xml':'test'})),/外部工作簿/);assert.throws(()=>workbookText(workbook({'xl/vbaProject.bin':'test'})),/宏/);});
test('Word tables preserve spans and image-only DOCX reaches Doubao vision input',async()=>{const png=Buffer.from('89504e470d0a1a0a','hex'),xml='<w:document><w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>11月27日—12月4日 拍摄</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:document>';const result=await prepareProjectDocument(zipped({'word/document.xml':xml,'word/media/image1.png':png}),'timeline.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document');assert.match(result.text,/跨2列/);assert.equal(result.images.length,1);const imageOnly=await prepareProjectDocument(zipped({'word/document.xml':'<w:document/>','word/media/image1.png':png}),'image.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document');assert.equal(imageOnly.images.length,1);});
test('unknown formats, fake PDFs and oversize input fail before provider billing',async()=>{await assert.rejects(prepareProjectDocument(Buffer.from('test'),'bad.pdf','application/pdf'),/无效/);await assert.rejects(prepareProjectDocument(Buffer.from('test'),'bad.exe','application/octet-stream'),/支持/);await assert.rejects(prepareProjectDocument(Buffer.alloc(24*1024*1024+1),'large.png','image/png'),/24MB/);});

test('multiple quote tables preserve more than 500 fee rows and exclude category subtotals', async () => {
 const cell = (ref,value) => typeof value === 'number'
   ? '<c r="'+ref+'"><v>'+value+'</v></c>'
   : '<c r="'+ref+'" t="inlineStr"><is><t>'+value+'</t></is></c>';
 const sheet = groups => {
   const rows = [];
   const row = values => {
     const number = rows.length+1;
     rows.push('<row r="'+number+'">'+values.map((value,i)=>cell(String.fromCharCode(65+i)+number,value)).join('')+'</row>');
   };
   for (const [code, title, count] of groups) {
     row([code+'./'+title]);
     row(['项目名称','单位','数量','单价','金额','备注']);
     for (let i=0;i<count;i++) row([title+'-'+i,'项',1,i,i,'测试备注']);
     row(['Total '+code,'',0,0,999999,'分类小计']);
   }
   return '<worksheet><sheetData>'+rows.join('')+'</sheetData></worksheet>';
 };
 const bytes = zipped({
   'xl/workbook.xml':'<workbook><sheets><sheet name="费用A" r:id="rId1"/><sheet name="费用B" r:id="rId2"/></sheets></workbook>',
   'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
   'xl/worksheets/sheet1.xml':sheet([['A','前期筹备及善后',320],['B','拍摄',290]]),
   'xl/worksheets/sheet2.xml':sheet([['C','后期',45]])
 });
 const prepared = await prepareProjectDocument(bytes,'multi-table.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{type:'quote'});
 assert.equal(prepared.workbook.items.length,655);
 assert.deepEqual([...new Set(prepared.workbook.items.map(item=>item.categoryCode))],['A','B','C']);
 assert.equal(prepared.workbook.items[0].category,'前期筹备及善后');
 assert.equal(prepared.workbook.items[0].amount,'0.00');
 assert.equal(prepared.workbook.items[0].source,'费用A!A3:E3');
 assert.equal(prepared.workbook.items.at(-1).sheet,'费用B');
 assert.equal(prepared.workbook.totals.length,0);
 assert.equal(prepared.parts.length,1);
 assert.equal(prepared.parts[0].mode,'quote-summary');
 assert.doesNotMatch(prepared.parts[0].text,/拍摄-289/);
});

test('Word quotation keeps two table numbers and sends each detail row once',async()=>{
 const table=value=>'<w:tbl><w:tr><w:tc><w:p><w:r><w:t>'+value+'</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
 const bytes=zipped({'word/document.xml':'<w:document><w:body><w:p><w:r><w:t>测试报价说明</w:t></w:r></w:p>'+
   table('费用项目一')+table('费用项目二')+'</w:body></w:document>'});
 const prepared=await prepareProjectDocument(bytes,'报价.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document',{type:'quote'});
 assert.match(prepared.text,/测试报价说明/);
 assert.match(prepared.text,/表1 行1:.*费用项目一/);
 assert.match(prepared.text,/表2 行1:.*费用项目二/);
 assert.equal(prepared.text.match(/费用项目一/g).length,1);
});
