// Narrow source type regressions derived from the reported API26 errors.
// These TypeScript and source checks complement Huawei's SDK compiler.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js')),root=path.resolve(__dirname,'..');
function diagnostics(source){const file=path.join(root,'.test-build/api26-boundaries.ts'),options={strict:true,noEmit:true,target:ts.ScriptTarget.ES2019,skipLibCheck:true};const host=ts.createCompilerHost(options);const get=host.getSourceFile.bind(host);host.getSourceFile=(name,version,...rest)=>path.resolve(name)===file?ts.createSourceFile(file,source,version,true):get(name,version,...rest);return ts.getPreEmitDiagnostics(ts.createProgram([file],options,host)).filter(d=>d.category===ts.DiagnosticCategory.Error);}
function page(name){const source=fs.readFileSync(path.join(root,'entry/src/main/ets/pages',name+'.ets'),'utf8');return ts.createSourceFile(name+'.ts',source.slice(0,source.indexOf('  @Builder'))+'\n}',ts.ScriptTarget.Latest,true);}
function contract(){const s=fs.readFileSync(path.join(root,'entry/src/main/ets/pages/Contracts.ets'),'utf8'),head=s.slice(0,s.indexOf('  @Builder')).replace('struct Contracts','class Contracts');const parsed=ts.createSourceFile('Contracts.ts',head+'\n}',ts.ScriptTarget.Latest,true);const node=parsed.statements.find(ts.isClassDeclaration);assert.ok(node);return{parsed,node,head};}
test('source attachment conversion and preview identifier satisfy semantic type boundaries',()=>{const {parsed,node}=contract();const member=name=>node.members.find(m=>m.name?.getText(parsed)===name);const attachmentType=member('eventAttachments').type.getText(parsed);const methods=['openEvent','attachEvent'].map(name=>member(name).getText(parsed)).join('\n');const preview=fs.readFileSync(path.join(root,'entry/src/main/ets/pages/AttachmentPreview.ets'),'utf8');const identifier=preview.match(/private (?:id|attachmentId): string = '';/);assert.ok(identifier);const source=`type DataRecord=Record<string,Object>;
interface Attachment {id:string;name:string;size:number}
declare const util:{generateRandomUUID():string};declare const app:{client:Object};
declare function localDate():string;declare function copyRecord(r:DataRecord):DataRecord;declare function text(r:DataRecord,key:string):string;declare function recordArray(r:DataRecord,key:string):DataRecord[];declare function chooseAttachment(context:Object,client:Object):Promise<Attachment|undefined>;
class CustomComponent {id(value:string):CustomComponent{return this;}}
class PreviewBoundary extends CustomComponent {${identifier[0]}}
class ContractBoundary {
records:DataRecord[]=[];eventRecord:DataRecord={};eventAttachments:${attachmentType}=[];eventValues:Record<string,string>={};selectedId='';originalJSON='';deleteReason='';mode='';message='';noticeKind='info';context:Object|undefined;
go(value:string):void{this.mode=value;}active():boolean{return true;}async run(action:()=>Promise<void>):Promise<void>{await action();}
${methods}
}`;const errors=diagnostics(source);assert.equal(errors.length,0,errors.map(d=>d.code+': '+ts.flattenDiagnosticMessageText(d.messageText,' ')).join('\n'));});
test('new contract event literals carry an explicit Record type before assignment',()=>{const {parsed,node}=contract(),method=node.members.find(m=>m.name?.getText(parsed)==='openEvent');let count=0;function visit(n){if(ts.isObjectLiteralExpression(n)&&n.properties.some(p=>ts.isPropertyAssignment(p)&&p.name.getText(parsed)==='kind'&&p.initializer.getText(parsed)==="'contractEvent'")){count++;assert.ok(ts.isVariableDeclaration(n.parent)&&n.parent.type,'Fresh event literal must have a typed variable declaration');}ts.forEachChild(n,visit);}visit(method);assert.equal(count,1);});
test('semantic checker detects the originally reported unsafe array and component-id conflicts',()=>{const errors=diagnostics("type DataRecord=Record<string,Object>;interface Attachment{id:string;name:string;size:number}declare const rows:DataRecord[];const bad=rows as Attachment[];class CustomComponent{id(value:string):void{}}class Preview extends CustomComponent{private id:string='';}");assert.ok(errors.some(d=>d.code===2352));assert.ok(errors.some(d=>d.code===2416));});

test('DevEco 26 report patterns stay out of the affected native sources', () => {
  const source = relative => fs.readFileSync(path.join(root, 'entry/src/main/ets', relative), 'utf8');
  const forms = [
    'components/ProjectAddons.ets', 'pages/Index.ets', 'pages/Contracts.ets',
    'pages/ProjectLifecycle.ets', 'pages/Reimbursements.ets', 'core/ContractForms.ts'
  ];
  for (const file of forms) {
    const text = source(file);
    assert.doesNotMatch(text, /\bInputType\s*\.\s*NumberDecimal\b/, file);
    assert.doesNotMatch(text, /\bdelete\s+\w+\s*\[/, file);
    assert.doesNotMatch(text, /\[\s*\{\s*value\s*:[^{}]*\}\s*\]\s*\.concat\(/, file);
  }
  assert.doesNotMatch(source('services/AttachmentFiles.ets'), /const\s+stop\s*=\s*\(\s*error\s*:\s*Error\b/);
  assert.doesNotMatch(source('components/LedgerUI.ets'), /\}\s*;\s*Image\(\$r\('app\.media\.contract_forward'\)\)/);
});
