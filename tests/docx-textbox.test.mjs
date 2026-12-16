import {editParagraph,writeRevisedDocx} from '../desktop/template-text.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {writeZip} from '../desktop/archive.mjs';
import {inspectDocx,paragraphs,unzipBytes,makeField,fillDocx,detectBlanks,normalizeAI} from '../desktop/docx.mjs';
import {xmlParagraphs} from '../desktop/docx-text.mjs';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'filmledger-textbox-'));
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
const ns='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
const esc=t=>t.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const run=(t,props='')=>`<w:r>${props}<w:t>${esc(t)}</w:t></w:r>`;
const para=(t,props='')=>`<w:p>${run(t,props)}</w:p>`;
const modern=inside=>`<w:drawing><wp:anchor behindDoc="0"><wps:wsp><wps:txbx><w:txbxContent>${inside}</w:txbxContent></wps:txbx></wps:wsp></wp:anchor></w:drawing>`;
const vml=inside=>`<w:pict><v:shape style="position:absolute;width:200pt;height:80pt"><v:textbox><w:txbxContent>${inside}</w:txbxContent></v:textbox></v:shape></w:pict>`;
const alt=(a,b)=>`<mc:AlternateContent><mc:Choice Requires="wps">${a}</mc:Choice><mc:Fallback>${b}</mc:Fallback></mc:AlternateContent>`;
const doc=body=>`<?xml version="1.0" encoding="UTF-8"?><w:document ${ns}><w:body>${body}<w:sectPr/></w:body></w:document>`;
function pack(body,extras=[]){const filename=path.join(dir,`${fs.readdirSync(dir).length}.docx`);writeZip(filename,[{name:'[Content_Types].xml',bytes:Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')},{name:'word/document.xml',bytes:Buffer.from(doc(body))},{name:'word/styles.xml',bytes:Buffer.from('<w:styles '+ns+'/>')},{name:'word/media/keep.png',bytes:Buffer.from('unchanged-image-original')},...extras]);return fs.readFileSync(filename);}
function fill(bytes,chosen,value){const info=inspectDocx(bytes),p=info.paragraphs.find(p=>p.text===chosen);assert.ok(p,chosen);const marker=p.text.match(/\{\{[^}]+\}\}|_{2,}/)[0],field=makeField(p,p.text.indexOf(marker),marker),file=path.join(dir,`filled-${fs.readdirSync(dir).length}.docx`);const result=fillDocx(bytes,[field],{[field.id]:value},file);return {bytes:fs.readFileSync(file),result};}

test('接受现代DrawingML文本框，外层正文不重复包含框内文字',()=>{
 const b=pack(`<w:p>${run('正文前') }<w:r>${modern(para('甲方：{{公司}}'))}</w:r>${run('正文后')}</w:p>${para('付款条款原文')}`);
 assert.deepEqual(inspectDocx(b).paragraphs.map(p=>p.text),['正文前正文后','甲方：{{公司}}','付款条款原文']);
 assert.equal(detectBlanks(inspectDocx(b)).length,1);
});
test('接受传统VML文本框及其中的表格、内容控件和多个段落',()=>{
 const inner=para('姓名：____')+'<w:tbl><w:tr><w:tc>'+para('金额：{{金额}}')+'</w:tc></w:tr></w:tbl><w:sdt><w:sdtContent>'+para('日期：____')+'</w:sdtContent></w:sdt>';
 const b=pack(`<w:p><w:r>${vml(inner)}</w:r></w:p>`);
 assert.deepEqual(inspectDocx(b).paragraphs.map(p=>p.text),['','姓名：____','金额：{{金额}}','日期：____']);
 assert.equal(detectBlanks(inspectDocx(b)).length,3);
});
test('多层文本框及相邻正文分别定位，填充不会改掉父段落或相邻合同条款',()=>{
 const b=pack(`<w:p>${run('外层') }<w:r>${modern(`<w:p>${run('框内标题')}<w:r>${vml(para('名称：{{客户}}'))}</w:r>${run('框内尾注')}</w:p>`)}</w:r></w:p>${para('责任条款完整保留')}`);
 const result=fill(b,'名称：{{客户}}','小柏测试客户');
 assert.deepEqual(inspectDocx(result.bytes).paragraphs.map(p=>p.text),['外层','框内标题框内尾注','名称：小柏测试客户','责任条款完整保留']);
});
test('框内跨字体run选字替换，图片、样式、定位、其余包文件逐字节保留',()=>{
 const content='<w:p><w:pPr><w:jc w:val="left"/></w:pPr>'+run('甲方：{{公','<w:rPr><w:b/></w:rPr>')+run('司}}','<w:rPr><w:sz w:val="22"/></w:rPr>')+'</w:p>';
 const b=pack(`<w:p><w:r>${modern(content)}</w:r></w:p>${para('其他法律条款不变')}`),before=unzipBytes(b),result=fill(b,'甲方：{{公司}}','杭州 & <测试> 🌲'),after=unzipBytes(result.bytes);
 assert.equal(result.result.changed,1);assert.ok(inspectDocx(result.bytes).paragraphs.some(p=>p.text==='甲方：杭州 & <测试> 🌲'));
 for(const [n,bytes]of before)if(n!=='word/document.xml')assert.deepEqual(after.get(n),bytes,n);
 const xml=after.get('word/document.xml').toString();assert.ok(xml.includes('<w:rPr><w:b/></w:rPr>'));assert.ok(xml.includes('behindDoc="0"'));assert.ok(xml.includes('<w:rPr><w:sz w:val="22"/></w:rPr>'));assert.ok(xml.includes('其他法律条款不变'));
});
test('现代与兼容版文本框只识别一次，跨不同run同时填充两个原始表示',()=>{
 const a='<w:p>'+run('甲方：{{公')+run('司}}')+'</w:p>',b=para('甲方：{{公司}}');
 const original=pack(`<w:p><w:r>${alt(modern(a),vml(b))}</w:r></w:p>${para('下一段')}`),info=inspectDocx(original);
 assert.equal(detectBlanks(info).length,1);assert.equal(info.paragraphs.filter(p=>p.text==='甲方：{{公司}}').length,1);
 const r=fill(original,'甲方：{{公司}}','测试公司'),xml=unzipBytes(r.bytes).get('word/document.xml').toString();
 assert.equal((xml.match(/测试公司/g)||[]).length,2);assert.ok(!xml.includes('{{公'));assert.ok(inspectDocx(r.bytes).paragraphs.some(p=>p.text==='甲方：测试公司'));
});
test('兼容文本框含两段及多个字段时不串位，每个字段只计算一次',()=>{
 const inner=para('甲方：{{甲方}}')+para('乙方：{{乙方}}');const b=pack(`<w:p><w:r>${alt(modern(inner),vml(inner))}</w:r></w:p>`),info=inspectDocx(b),fields=detectBlanks(info),dest=path.join(dir,'both.docx');
 assert.equal(fields.length,2);fillDocx(b,fields,Object.fromEntries(fields.map((f,i)=>[f.id,['公司A','公司B'][i]])),dest);
 const xml=unzipBytes(fs.readFileSync(dest)).get('word/document.xml').toString();for(const value of ['公司A','公司B'])assert.equal((xml.match(new RegExp(value,'g'))||[]).length,2);
});
test('嵌套兼容块的所有文本副本均填充，不增加指数数量的段落',()=>{
 const inner=alt(modern(para('{{姓名}}')),vml(para('{{姓名}}'))),nested=`<w:p><w:r>${inner}</w:r></w:p>`;
 const b=pack(`<w:p><w:r>${alt(modern(nested),vml(nested))}</w:r></w:p>`),info=inspectDocx(b);
 assert.equal(detectBlanks(info).length,1);const r=fill(b,'{{姓名}}','测试甲');
 assert.equal((unzipBytes(r.bytes).get('word/document.xml').toString().match(/测试甲/g)||[]).length,4);
});
test('已有段落中的内联兼容文字，在嵌套文档中同步更新且保留前后文字',()=>{
 const b=pack(`<w:p>${run('前：')}${alt(run('{{名字}}'),run('{{名字}}'))}${run('：后')}<w:r>${modern(para('框内原文'))}</w:r></w:p>`);
 const r=fill(b,'前：{{名字}}：后','小柏'),xml=unzipBytes(r.bytes).get('word/document.xml').toString();assert.equal((xml.match(/小柏/g)||[]).length,2);assert.deepEqual(inspectDocx(r.bytes).paragraphs.map(p=>p.text),['前：小柏：后','框内原文']);
});
test('字段横跨内联兼容文字边界时仅在正确位置插入，兼容文字不重复',()=>{
 const body=`<w:p>${run('AA')}${alt(run('BB'),run('BB'))}${run('CC')}<w:r>${modern(para('框内'))}</w:r></w:p>`,b=pack(body),p=inspectDocx(b).paragraphs.find(p=>p.text==='AABBCC');
 for(const [start,original]of [[1,'AB'],[2,'BBC']]){const f=makeField(p,start,original),file=path.join(dir,`span-${start}.docx`);fillDocx(b,[f],{[f.id]:'X'},file);assert.equal(inspectDocx(fs.readFileSync(file)).paragraphs[0].text,'AABBCC'.slice(0,start)+'X'+'AABBCC'.slice(start+original.length));}
});
test('只有旧兼容版含可编辑文字时可以读取并填充',()=>{
 const b=pack(`<w:p><w:r>${alt('<w:drawing/>',vml(para('{{客户}}')))}</w:r></w:p>`);assert.equal(detectBlanks(inspectDocx(b)).length,1);assert.ok(inspectDocx(fill(b,'{{客户}}','客户A').bytes).paragraphs.some(p=>p.text==='客户A'));
});
test('页眉和页脚内的文本框可识别填充，正文不变',()=>{
 for(const part of ['word/header1.xml','word/footer1.xml']){
  const xml=`<w:${part.includes('header')?'hdr':'ftr'} ${ns}><w:p><w:r>${vml(para('编号：{{编号}}'))}</w:r></w:p></w:${part.includes('header')?'hdr':'ftr'}>`;
  const b=pack(para('正文原文'),[{name:part,bytes:Buffer.from(xml)}]),r=fill(b,'编号：{{编号}}','HT-A');assert.deepEqual(unzipBytes(b).get('word/document.xml'),unzipBytes(r.bytes).get('word/document.xml'));assert.ok(inspectDocx(r.bytes).paragraphs.some(p=>p.part===part&&p.text==='编号：HT-A'));
 }
});
test('新解析结果仍能按原有人工与AI字段锚定流程定位',()=>{
 const b=pack(`<w:p><w:r>${modern(para('甲方：小柏公司'))}</w:r></w:p>`),info=inspectDocx(b),p=info.paragraphs.find(p=>p.text==='甲方：小柏公司');
 const result=normalizeAI(info,{fields:[{paragraph:p.index,original:'小柏公司',label:'甲方名称',binding:'partyA.name'}]});assert.equal(result.fields[0].start,3);assert.equal(result.fields[0].binding,'partyA.name');
});
test('兼容副本不同的文字不静默覆盖，给出重新另存而非拆成普通段落的说明',()=>{
 const b=pack(`<w:p><w:r>${alt(modern(para('合同价1000')),vml(para('合同价2000')))}</w:r></w:p>`);assert.throws(()=>inspectDocx(b),/兼容副本文字不一致/);
});
test('XML注释中的标签不当作嵌套段落，已有普通段落锚点一致',()=>{
 const original=fs.readFileSync(new URL('../assets/sample-contract.docx',import.meta.url)),parts=unzipBytes(original),text=parts.get('word/document.xml').toString();
 const baseline=[];let index=0;for(const pm of text.matchAll(/<w:p(?:\s[^>]*|)>[\s\S]*?<\/w:p>/g)){let text='';for(const t of pm[0].matchAll(/<w:t(?:\s[^>]*|)>([\s\S]*?)<\/w:t>/g))text+=t[1].replaceAll('&amp;','&');baseline.push({index:index++,text});}
 assert.deepEqual(inspectDocx(original).paragraphs.filter(p=>p.part==='word/document.xml').map(({index,text})=>({index,text})),baseline);
 assert.deepEqual(xmlParagraphs('<w:p><!-- <w:p attr="sample"> -->'+run('正文')+'</w:p>').map(p=>p.text),['正文']);
});
test('带引号内大于号的属性、XML实体、emoji字符不破坏偏移',()=>{
 const b=pack(`<w:p><w:r>${modern('<w:p data-note="a>b">'+run('🌲甲方：{{姓名}} & 日期')+'</w:p>')}</w:r></w:p>`),r=fill(b,'🌲甲方：{{姓名}} & 日期','测试甲');assert.ok(inspectDocx(r.bytes).paragraphs.some(p=>p.text==='🌲甲方：测试甲 & 日期'));
});
test('畸形XML、DTD、自定义实体和过深嵌套仍拒绝，不靠取消检查放行',()=>{
 assert.throws(()=>xmlParagraphs('<w:p><w:r></w:p>'),/XML/);assert.throws(()=>xmlParagraphs('<!DOCTYPE x><w:p/>'),/自定义XML实体/);assert.throws(()=>xmlParagraphs('<w:p><w:r>'),/XML/);assert.throws(()=>xmlParagraphs('<w:r>'.repeat(260)+'</w:r>'.repeat(260)),/过于复杂/);
});

test('条款修订保留强调、表格、双文本框、页眉、图件和动态字段定位',()=>{
 const part='<w:p><w:pPr><w:jc w:val="left"/></w:pPr>'+run('甲方 {{客户}} ')+run('应于','<w:rPr><w:b/></w:rPr>')+run('交片后15日内付款。')+'</w:p>';
 const body='<w:tbl><w:tr><w:tc><w:p><w:r>'+alt(modern(part),vml(part))+'</w:r></w:p></w:tc></w:tr></w:tbl>';
 const bytes=pack(body,[{name:'word/header1.xml',bytes:Buffer.from('<w:hdr '+ns+'>'+para('旧页眉')+'</w:hdr>')}]);
 const info=inspectDocx(bytes),p=info.paragraphs.find(p=>p.text.includes('{{客户}}')),head=info.paragraphs.find(p=>p.part.includes('header'));
 const source={fields:detectBlanks(info)},text='委托方 {{客户}} 应于验收后30日内付款。';
 const draft=editParagraph(info,source,{...p,before:p.text,after:text});
 assert.equal(draft.record.fields[0].id,source.fields[0].id);
 assert.equal(draft.record.fields[0].start,text.indexOf('{{客户}}'));
 const next=editParagraph(info,draft.record,{...head,before:head.text,after:'新版页眉'});
 const target=path.join(dir,'revised-text.docx');
 writeRevisedDocx(bytes,next.record.textEdits,next.record.fields,target);
 const revised=fs.readFileSync(target),updated=inspectDocx(revised),parts=unzipBytes(revised);
 assert.deepEqual(updated.paragraphs,next.info.paragraphs);
 const xml=parts.get('word/document.xml').toString();
 assert.equal((xml.match(/<w:rPr><w:b\/><\/w:rPr><w:t>应于<\/w:t>/g)||[]).length,2);
 assert.ok(xml.includes('<w:tbl>'));assert.ok(xml.includes('<w:jc w:val="left"/>'));
 assert.deepEqual(parts.get('word/media/keep.png'),unzipBytes(bytes).get('word/media/keep.png'));
 assert.throws(()=>editParagraph(info,draft.record,{...p,before:text,after:text.replace('{{客户}}','')}),/填充字段/);
 const back=editParagraph(info,draft.record,{...p,before:text,after:p.text});
 assert.deepEqual(back.record.fields,source.fields);assert.equal(back.record.textEdits,undefined);
 const filled=path.join(dir,'revised-filled.docx');
 fillDocx(revised,next.record.fields,{[source.fields[0].id]:'星空公司'},filled);
 assert.ok(inspectDocx(fs.readFileSync(filled)).paragraphs.some(row=>row.text==='委托方 星空公司 应于验收后30日内付款。'));
});
