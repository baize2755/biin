const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
function harness(parse,infoFails=false){
 const src=fs.readFileSync(path.join(__dirname,'../entry/src/main/ets/pages/AttachmentPreview.ets'),'utf8');
 let text=src.slice(0,src.indexOf('  @Builder'))+'\n}';
 text=text.replace(/^\s*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'').replace('struct AttachmentPreview','export class AttachmentPreview');
 const result=ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
 assert.equal(result.diagnostics.length,0);
 const calls={open:0,copy:0,info:0},cache={complete:true,ready:Promise.resolve('/cache/test')},app={scope:'s',originals:{open(){calls.open++;return cache},release(){}},client:{session:{cookie:'session'},async attachmentInfo(){calls.info++;if(infoFails)throw Error('元数据读取失败');return {previewKind:'pdf'}}}};
 let p;class Picker{async save(){p.visible=false;p.privacyChanged();return ['user://target']}}
 const modules={'@kit.ArkUI':{},'@kit.CoreFileKit':{picker:{DocumentViewPicker:Picker},fileIo:{OpenMode:{},openSync:()=>({fd:4}),closeSync(){},statSync:()=>({size:13}),async copyFile(){calls.copy++}}},
 '@kit.ArkWeb':{webview:{WebviewController:class{}}},'@kit.PDFKit':{pdfService:{ParseResult:{PARSE_SUCCESS:0}},pdfViewManager:{PdfController:class{releaseDocument(){} async loadDocument(){return await parse()}}}},
 '../services/AppController':{appController:app},'../core/LedgerCore':{text:(o,k)=>String(o[k]||'')}};
 const m={exports:{}};vm.runInThisContext('(function(module,exports,require){'+result.outputText+'\n})')(m,m.exports,id=>modules[id]||{});
 p=new m.exports.AttachmentPreview();Object.assign(p,{alive:true,scope:'s',locked:false,visible:true,attachmentId:'test',name:'合同.pdf',context:{}});
 return {p,calls,cache,app};
}
test('failed or indefinitely pending PDF rendering never blocks exporting the cached original',async()=>{
 let resolve;const h=harness(()=>new Promise(r=>resolve=r));await h.p.load();const rendering=h.p.loadPdf();
 await h.p.saveOriginal();assert.equal(h.calls.copy,1);assert.match(h.p.saveMessage,/已保存/);assert.equal(h.calls.open,1);
 resolve(5);await rendering;h.p.visible=true;h.p.privacyChanged();
 const bad=harness(async()=>5);await bad.p.load();await bad.p.loadPdf();assert.equal(bad.p.renderFailed,true);
 await bad.p.saveOriginal();assert.equal(bad.calls.copy,1);assert.equal(bad.calls.open,1);assert.equal(bad.calls.info,0);
});
test('save during transfer waits for the same original; metadata failure on another file permits independent save',async()=>{
 const h=harness(async()=>0);let finish;h.cache.ready=new Promise(r=>finish=r);
 const viewing=h.p.load(),saving=h.p.saveOriginal();assert.equal(h.calls.open,1);finish('/cache/test');
 await Promise.all([viewing,saving]);assert.equal(h.calls.copy,1);
 const bad=harness(async()=>0,true);bad.p.name='资料.docx';await bad.p.load();assert.equal(bad.p.renderFailed,true);await bad.p.saveOriginal();assert.equal(bad.calls.copy,1);
});
test('failed native PDF can open page images; views and original export have separate lifetimes',async()=>{
 const h=harness(async()=>2);let apiCalls=[];
 // Replace the mocked app client via the harness binding used by the controller.
 h.app.client.pdfPage=async(id,index)=>{apiCalls.push(index);return {page:index,pages:3,base64:'cGFnZQ=='}};
 await h.p.load();await h.p.loadPdf();
 await h.p.showPage(1);assert.equal(h.p.pageIndex,1);await h.p.showPage(2);assert.equal(h.p.pageIndex,2);
 assert.deepEqual(apiCalls,[1,2]);assert.equal(h.p.pageCount,3);
 await h.p.saveOriginal();assert.equal(h.calls.copy,1);assert.equal(h.calls.open,1);
 h.p.locked=true;h.p.privacyChanged();assert.equal(h.p.pageImage,'');
});
