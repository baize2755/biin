import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {readPortablePdf} from '../cloud/portable-pdf.mjs';
import {prepareProjectDocument} from '../cloud/project-documents.mjs';
import {previewPdfPage} from '../cloud/file-preview.mjs';
import {createReceiptService,recognizeReimbursementVoucher} from '../cloud/receipts.mjs';

const number='00000000000012345678';
const lines=[
 '电子发票（增值税专用发票）',
 '发票号码：'+number,
 '开票日期：2026年12月16日',
 '项目名称    金额    税率    税额',
 '器材租赁    1000.00    6%    60.00',
 '合计 ￥1000.00 ￥60.00',
 '价税合计（大写）壹仟零陆拾元整（小写）￥1060.00'
];
// A self-contained fixture. The table links the synthetic font's character
// codes to Unicode, like the text layer in a digitally generated PDF.
function sample(rows=lines){
 const data=rows.length?'BT /F1 12 Tf 30 350 Td 24 TL '+rows.map(row=>'<'+Buffer.from(row,'utf16le').swap16().toString('hex')+'> Tj T*').join('\n')+' ET':'0 0 0 rg 30 300 220 15 re f';
 const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Unity def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
 const stream=text=>'<< /Length '+Buffer.byteLength(text)+' >>\nstream\n'+text+'\nendstream';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 680 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R >>',
  '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 6 0 R >>',
  '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 >>',
  stream(cmap),stream(data)];
 let src='%PDF-1.4\n',offsets=[];
 for(const object of objects){offsets.push(src.length);src+=offsets.length+' 0 obj\n'+object+'\nendobj\n'}
 const start=src.length;
 src+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
 return Buffer.from(src);
}
function fixture(t,bytes,bridge){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portable-pdf-')),object=path.join(dir,'doc.pdf');
 fs.writeFileSync(object,bytes);
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file={id:randomUUID(),size:bytes.length,mime:'application/pdf',name:'模拟.pdf'};
 const store={sqlite:{prepare:()=>({get:()=>file})},filePath:()=>object,snapshot:()=>({records:[]})};
 const service=createReceiptService({store,bridge:{status:async()=>({configured:true,connection_id:'synthetic'}),...bridge}});
 return {store,file,recognize:()=>service.recognize({kind:'entry',fileId:file.id,entryType:'vendor_ap'})};
}
const doc={kind:'invoice',currency:'CNY',invoiceNumber:number,totalAmount:1060,netAmount:1000,taxAmount:60,confidence:{totalAmount:1,netAmount:1,taxAmount:1,invoiceNumber:1,date:1}};
const response=(d=doc)=>({model:'fixture',result:{documents:[d]}});
test('电子发票逐字读取，单次传文字，补全模型缺失的20位票号，缓存保留来源',async t=>{
 let calls=0,actual='';
 const f=fixture(t,sample(),{recognizeText:async text=>{calls++;actual=text;return response({...doc,invoiceNumber:'',taxAmount:null})}});
 const result=await f.recognize();
 assert.equal(result.source,'pdf-and-ai');
 assert.ok(actual.includes(number));assert.ok(actual.includes('器材租赁'));
 const fields=result.documents[0].fields;
 assert.equal(fields.invoice,number);
 assert.equal(fields.date,'2026-12-16');assert.equal(fields.amount,1060);assert.equal(fields.vat,60);
 assert.equal((await f.recognize()).cached,true);assert.equal(calls,1);
});
test('单页票面信息完整时遇到模型不可达可保留本地草稿，标明实际来源',async t=>{
 const f=fixture(t,sample(),{recognizeText:async()=>{throw Object.assign(Error('模拟连接超时'),{status:504,arkSafe:true})}});
 const result=await f.recognize();
 assert.equal(result.source,'pdf-text');assert.equal(result.documents[0].fields.invoice,number);
 assert.equal(result.documents[0].fields.amount,1060);assert.match(result.warnings[0],/模拟连接超时/);
});
test('模型合计与票面冲突时提示核对，不自动回填金额和税额',async t=>{
 const f=fixture(t,sample(),{recognizeText:async()=>response({...doc,totalAmount:2120,netAmount:2000,taxAmount:120})});
 const result=await f.recognize(),entry=result.documents[0];
 assert.equal(entry.inconsistent,true);assert.equal(entry.fields.amount,undefined);assert.equal(entry.fields.vat,undefined);
});
test('图片型 PDF 送 PNG 而非原 PDF。安全错误提示及缓存保留原因，内部异常不外泄',async t=>{
 const seen=[];
 const f=fixture(t,sample([]),{recognizeText:async()=>assert.fail('无文字层'),recognize:async images=>{
  seen.push(images[0]);throw Object.assign(Error('该模型暂不支持图片'),{status:502,arkSafe:true})
 }});
 for(let i=0;i<2;i++)await assert.rejects(f.recognize(),e=>e.arkSafe&&e.receiptSafe&&e.message.includes('不支持图片'));
 assert.equal(seen.length,1);assert.equal(seen[0].mime,'image/png');assert.ok(seen[0].bytes.length>500);
 const g=fixture(t,sample([]),{recognize:async()=>{throw Error('PRIVATE_PDF_CONTENT')}});
 await assert.rejects(g.recognize(),e=>e.receiptSafe&&!e.message.includes('PRIVATE_PDF_CONTENT'));
});
test('仅本地的外部报销入口停留在本机，内部报销优先向模型发送文字',async()=>{
 const pdf=sample(),today='2026-12-17';let calls=0;
 const bridge={recognizeText:async()=>{calls++;return response()}};
 const local=await recognizeReimbursementVoucher(pdf,'application/pdf',today,{...bridge,localOnly:true});
 assert.equal(calls,0);assert.equal(local.fields.invoiceNumber,number);
 const internal=await recognizeReimbursementVoucher(pdf,'application/pdf',today,bridge);
 assert.equal(calls,1);assert.equal(internal.fields.amount,'1060.00');
});
test('空 PATH 环境中的项目 PDF 及预览可用，不要求 Python 或系统 PDF 命令',async t=>{
 const original=process.env.PATH;process.env.PATH='';
 try{
  const pdf=sample(),f=fixture(t,pdf,{});
  const {parts}=await prepareProjectDocument(pdf,'测试.pdf','application/pdf',{type:'terms'});
  assert.ok(parts[0].text.includes(number));
  const preview=await previewPdfPage(f.store,f.file.id,1);
  assert.equal(preview.pages,1);assert.equal(Buffer.from(preview.base64,'base64').readUInt16BE(0),0xffd8);
  await assert.rejects(readPortablePdf(pdf,{mode:'preview',page:2}),/页码/);
 }finally{process.env.PATH=original}
});

test('来稿 PDF 提取完整文字另排可填 Word，扫描页没有文字时明确停止',async()=>{
 const {prepareIncoming,normalizeReview}=await import('../cloud/contract-screen.mjs');
 const {inspectDocx}=await import('../desktop/docx.mjs');
 const source=sample(['合同名称：设计服务合同','甲方：示例文化','乙方：_____','合同金额：8000 元']);
 const input=await prepareIncoming(source,'合同.pdf');
 assert.ok(input.pdf);
 assert.equal(inspectDocx(input.word).paragraphs.length,4);
 assert.equal(input.lines.length,4);
 const review=normalizeReview(input,{fields:[],risks:[{title:'核对付款安排',level:'medium',quote:'合同金额',row:3,why:'未列付款日',suggest:'补足付款约定'}]});
 assert.match(review.risks[0].location,/原 PDF 第 1 页/);
 assert.equal(review.fields[0].original,'_____');
 await assert.rejects(prepareIncoming(sample([]),'扫描版.pdf'),/无法完整读取/);
});
