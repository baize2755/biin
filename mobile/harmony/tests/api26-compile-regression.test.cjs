// Narrow source type regressions derived from the reported API26 errors.
// These TypeScript and source checks complement Huawei's SDK compiler.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js')),root=path.resolve(__dirname,'..');
function diagnostics(source){const file=path.join(root,'.test-build/api26-boundaries.ts'),options={strict:true,noEmit:true,target:ts.ScriptTarget.ES2019,skipLibCheck:true};const host=ts.createCompilerHost(options);const get=host.getSourceFile.bind(host);host.getSourceFile=(name,version,...rest)=>path.resolve(name)===file?ts.createSourceFile(file,source,version,true):get(name,version,...rest);return ts.getPreEmitDiagnostics(ts.createProgram([file],options,host)).filter(d=>d.category===ts.DiagnosticCategory.Error);}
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

function parseNativeLogic(area, name) {
  const source = fs.readFileSync(path.join(root, 'entry/src/main/ets', area, name + '.ets'), 'utf8');
  const boundary = source.indexOf('  @Builder');
  const logic = boundary < 0 ? source : source.slice(0, boundary).replace('struct ' + name, 'class ' + name) + '\n}';
  return ts.createSourceFile(name + '.ts', logic, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function matchingNodes(rootNode, match) {
  const matches = [];
  function visit(node) {
    if (match(node)) matches.push(node);
    ts.forEachChild(node, visit);
  }
  visit(rootNode);
  return matches;
}

test('鸿蒙 multipart 文本参数使用显式 NetworkKit 类型', () => {
  const source = parseNativeLogic('services', 'CloudClient');
  const [form] = matchingNodes(source, node =>
    ts.isMethodDeclaration(node) && node.name.getText(source) === 'workspaceForm');
  assert.ok(form);
  const [part] = matchingNodes(form, node => ts.isObjectLiteralExpression(node) &&
    node.properties.some(property => ts.isPropertyAssignment(property) && property.name.getText(source) === 'contentType'));
  assert.ok(part, 'multipart 文本字段仍须生成明确的 MIME 类型和字段值');
  assert.ok(ts.isVariableDeclaration(part.parent) && part.parent.type?.getText(source) === 'http.MultiFormData',
    'ArkTS 不会从 map 的赋值上下文为匿名对象推断 NetworkKit 接口，需显式声明 multipart 对象类型');
  for (const callback of matchingNodes(form, node => ts.isArrowFunction(node) &&
    ts.isCallExpression(node.parent) && ts.isPropertyAccessExpression(node.parent.expression) &&
    node.parent.expression.name.text === 'map')) {
    assert.equal(callback.type?.getText(source), 'http.MultiFormData');
  }
});

test('鸿蒙线索上传保留自己分配的 ArrayBuffer', () => {
  const source = parseNativeLogic('services', 'LeadMaterials');
  const [upload] = matchingNodes(source, node =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'uploadLeadMaterial');
  assert.ok(upload);
  const [reader] = matchingNodes(source, node =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'readPrivateMaterial');
  assert.ok(reader);
  const boundary = `export {};
    type DataRecord = Record<string, Object>;
    interface LeadMaterial { id: string; name: string; mime: string; size: number }
    interface LeadSelection { uri: string; name: string; size: number; bytes?: ArrayBuffer }
    declare function leadMaterialFits(name: string, size: number): boolean;
    interface UploadedMaterial extends LeadMaterial { private: boolean; trash?: boolean }
    declare class LedgerError extends Error { constructor(message: string, status?: number); }
    declare class CloudClient { workspaceUploadBytes(path: string, bytes: ArrayBuffer): Promise<DataRecord>; }
    declare const fileIo: {
      OpenMode: { READ_ONLY: number };
      open(path: string, mode: number): Promise<{ fd: number }>;
      stat(fd: number): Promise<{ size: number }>;
      read(fd: number, buffer: ArrayBuffer, options: { offset: number; length: number }): Promise<number>;
      close(file: { fd: number }): Promise<void>;
    };
    // API 26 reports the view's .buffer as ArrayBufferLike. TS 5.9 may infer a
    // narrower buffer from its generic Uint8Array constructor, hiding the error.
    declare class HarmonyByteView {
      constructor(buffer: number | ArrayBuffer, offset?: number, length?: number);
      readonly buffer: ArrayBufferLike;
      set(view: HarmonyByteView, offset: number): void;
    }
    declare const Uint8Array: typeof HarmonyByteView;
  `;
  const [request] = matchingNodes(upload, node => ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'workspaceUploadBytes');
  assert.ok(request);
  const buffer = request.arguments[1];
  assert.ok(buffer && ts.isIdentifier(buffer), '将保留的原始缓冲区传给客户端');
  const [read] = matchingNodes(upload, node => ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) && node.name.text === buffer.text);
  assert.match(read.initializer.getText(source), /^await readPrivateMaterial\(selection, current\)$/);
  assert.match(reader.getText(source), /return current\(\) \? buffer : undefined/);
  const [allocation] = matchingNodes(reader, node => ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) && node.name.text === buffer.text);
  assert.equal(allocation?.type?.getText(source), 'ArrayBuffer');
  assert.ok(allocation.initializer && ts.isNewExpression(allocation.initializer) &&
    allocation.initializer.expression.getText(source) === 'ArrayBuffer');
  const errors = diagnostics(boundary + reader.getText(source) + upload.getText(source));
  assert.deepEqual(errors.map(error => ts.flattenDiagnosticMessageText(error.messageText, ' ')), []);
  const legacyErrors = diagnostics(boundary + `declare const client: CloudClient;
    const legacy = new Uint8Array(16);
    void client.workspaceUploadBytes('/ledger/api/drive/upload', legacy.buffer);
  `);
  assert.ok(legacyErrors.some(error => error.code === 2345), '应能复现原有 ArrayBufferLike 参数类型错误');
});

test('外部报销组件避免使用保留的 create 方法名并维持服务端操作', () => {
  const source = parseNativeLogic('pages', 'ExternalIntake');
  const [component] = matchingNodes(source, node =>
    ts.isClassDeclaration(node) && node.name?.text === 'ExternalIntake');
  assert.ok(component);
  const names = component.members.filter(ts.isMethodDeclaration).map(method => method.name.getText(source));
  assert.ok(!names.includes('create'), '组件的业务方法不能占用 ArkUI create');
  const calls = matchingNodes(component, node => ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'externalCommand');
  const sendsCreate = calls.some(call => {
    const [payload] = call.arguments;
    return payload && ts.isObjectLiteralExpression(payload) && payload.properties.some(property =>
      ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name) && property.name.text === 'action' &&
      ts.isStringLiteral(property.initializer) && property.initializer.text === 'create');
  });
  assert.ok(sendsCreate, '生成填写链接继续使用原有服务端 create 操作');
});

test('鸿蒙版本页的宿主上下文和返回操作通过当前 UIContext 获取', () => {
  const source = fs.readFileSync(path.join(root, 'entry/src/main/ets/pages/Updates.ets'), 'utf8');
  assert.match(source, /\bthis\s*\.\s*getUIContext\(\)\s*\.\s*getHostContext\(\)/);
  assert.match(source, /\bthis\s*\.\s*getUIContext\(\)\s*\.\s*getRouter\(\)\s*\.\s*back\(\)/);
  assert.doesNotMatch(source, /\bgetContext\s*\(\s*this\s*\)/);
  assert.doesNotMatch(source, /\bimport\s*\{[^}]*\brouter\b[^}]*\}\s*from\s*['"]@kit\.ArkUI['"]/);
});

test('ArkUI 组件的自定义 Builder 不与内置方向属性重名', () => {
  const ets = path.join(root, 'entry/src/main/ets');
  for (const file of fs.readdirSync(ets, { recursive: true }).filter(name => name.endsWith('.ets'))) {
    const source = fs.readFileSync(path.join(ets, file), 'utf8');
    const conflict = /@Builder\s+(?:(?:public|protected|private)\s+)?direction\s*\(/.exec(source);
    if (conflict) assert.fail(file + ':' + source.slice(0, conflict.index + conflict[0].indexOf('direction')).split('\n').length +
      ' 请给自定义 Builder 使用业务名称，保留 ArkUI direction 属性');
  }
});

test('协作页收发入口成对调用，关键中文标签与读屏提示保持完整', () => {
  const bytes = fs.readFileSync(path.join(root, 'entry/src/main/ets/pages/OpcNetwork.ets'));
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  assert.ok(!/[\u0000\uFFFD]/.test(source), '协作页包含损坏的字符');
  assert.ok(/@Builder\s+directionTab\(received: boolean\)/.test(source));
  assert.deepEqual(source.match(/this\.directionTab\((?:true|false)\)/g),
    ['this.directionTab(true)', 'this.directionTab(false)']);
  assert.ok(!/this\.direction\s*\(\s*(?:true|false)\s*\)/.test(source));
  for (const text of [
    "FILTERS: string[] = ['全部', '待处理', '履约中', '结算中', '已结束']",
    "NAVIGATION: string[] = ['协作单', '找伙伴', '我的主页']",
    "this.note('此步只在本机检查格式。不要把邀请转发给其他工作室。')",
    "FormField({ label: '工作室公开名称'", "Button('显示全部')",
    "Button('解除协作连接'", "accessibilityText('筛选委托状态，当前' + this.filter)",
    "accessibilityText((received ? '收到的委托 ' : '发出的委托 ') + this.shownOrders(received).length + ' 单')"
  ]) assert.ok(source.includes(text), '请检查协作页文案或编码 · ' + text);
});
