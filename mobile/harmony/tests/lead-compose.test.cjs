const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const application = path.resolve(__dirname, '../entry/src/main/ets/pages/Leads.ets');
const source = readFileSync(application, 'utf8');
const start = source.indexOf('struct Leads {');
const controller = source.slice(start, source.indexOf('\n  @Builder', start))
  .replace('struct Leads', 'class Leads')
  .replace(/@(?:StorageLink|Watch)\('[^']+'\) /g, '').replace(/@State /g, '') + '\n}';
const compiled = ts.transpileModule(controller, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true
});
assert.deepEqual(compiled.diagnostics, []);
const helpers = require(path.join(process.env.CORE_BUILD_DIR,'Leads.js'));
const make = new Function('leadFollow', 'leadSuggestion', 'leadChoices', 'leadInbox', 'SOURCES', 'stageLabel','app', 'router', 'Scroller', 'Edge', '$r', 'canAttachLeadMaterials', 'util',
  compiled.outputText + '\nreturn new Leads();');

function fixture(create = false) {
  const scope = 'workspace-a';
  const rights = JSON.stringify([['admin'], ['sales.read', 'sales.write']]);
  const app = { scope, client: {
    session: { permissionKey: rights },
    leads: async () => ({ leads: [], clients: [], people: [], canWrite: true, revision: 4 }),
    workspaceGet: async () => ({ aiReady: true, intakeVersion: 2 })
  } };
  let backs = 0;
  let confirms = 0;
  let reply = 0;
  const router = { getParams: () => ({ create }), back: () => { backs += 1; } };
  const led = make(helpers.leadFollow, helpers.leadSuggestion, helpers.leadChoices, {first:()=>undefined}, ['微信','其他'], x=>x, app, router, class Scroller { scrollEdge() {} }, { Top: 0 }, value => value,
    () => true, { generateRandomUUID: () => 'lead-draft-id' });
  led.locked = false;
  led.getUIContext = () => ({
    getPromptAction: () => ({ showDialog: async () => { confirms += 1; return { index: reply }; } })
  });
  return { led, app, confirm: () => { reply = 1; }, backs: () => backs, confirms: () => confirms };
}

test('home shortcut opens the material path and returns to its caller from a clean draft', async () => {
  const { led, backs, confirms } = fixture(true);
  await led.onPageShow();
  assert.equal(led.mode, 'new');
  assert.equal(led.leadStep, 'materials');
  await led.goBack();
  assert.equal(backs(), 1);
  assert.equal(confirms(), 0);
});

test('manual back retains entered values and only asks before leaving the draft', async () => {
  const { led, backs, confirms, confirm } = fixture(true);
  await led.onPageShow();
  led.openFormFields();
  led.title = '示例品牌短片';
  led.company = '示例公司';
  await led.goBack();
  assert.equal(led.leadStep, 'materials');
  assert.equal(led.title, '示例品牌短片');
  assert.equal(led.company, '示例公司');
  assert.equal(confirms(), 0);

  await led.goBack();
  assert.equal(confirms(), 1);
  assert.equal(backs(), 0);
  confirm();
  await led.goBack();
  assert.equal(confirms(), 2);
  assert.equal(backs(), 1);
});

test('returning from materials opened from the form keeps inputs and selected material', async () => {
  const { led, confirms } = fixture(true);
  await led.onPageShow();
  led.openFormFields();
  led.title = '示例需求';
  led.openMaterialStep(true);
  led.materialText = '合成测试文字';
  led.materials = [{ id: 'material-one', name: '测试材料.txt', mime: 'text/plain', size: 16 }];
  await led.goBack();
  assert.equal(led.leadStep, 'fields');
  assert.equal(led.title, '示例需求');
  assert.equal(led.materialText, '合成测试文字');
  assert.equal(led.materials[0].id, 'material-one');
  assert.equal(confirms(), 0);
});

const live = {id:'lead-b',title:'春季提案',company:'合成创意',person:'原联系人',contact:'original@example.test',
  phase:'proposal',status:'open',next:'等反馈',followUpDate:'2027-02-01',materials:[{id:'prior'}]};
const offer = {intakeVersion:2, matches:[{id:live.id,type:'lead',reason:'客户名称相同'}],
  draft:{title:'新标题',company:'合成创意',person:'新联系人',contact:'other@example.test',notes:'补充'},
  follow:{note:'新需求待核对',phase:'submitted',next:'先核对样稿',followUpDate:'2027-04-04'}};

test('private intake switches back without losing the original draft and saves only the new event files',async()=>{
  const {led,app,confirm}=fixture(true);
  app.client.leads=async()=>({leads:[live],clients:[],people:[],categories:[],canWrite:true,revision:4});
  app.client.workspaceForm=async()=>offer;
  const writes=[];
  app.client.touchLead=async(...args)=>{writes.push(args);return {revision:5,id:live.id}};
  await led.onPageShow();
  led.title='手填内容';
  led.materialText='本次沟通';
  led.materials=[{id:'new-file'}];
  await led.recognizeMaterials(false);
  assert.equal(led.choices[0].title,live.title);
  led.applyMatch(led.choices[0]);
  assert.equal(led.mode,'touch');
  assert.equal(led.leadPhase,'proposal');
  assert.equal(led.followUpDate,live.followUpDate);
  assert.equal(led.nextStep,live.next);
  assert.equal(led.notes,'新需求待核对');
  assert.equal(led.person,'新联系人');
  assert.deepEqual(writes,[]);
  await led.goBack();
  assert.equal(led.mode,'new');
  assert.equal(led.title,'手填内容');
  assert.equal(led.person,'');
  assert.equal(led.materials[0].id,'new-file');
  led.applyMatch(led.choices[0]);
  await led.submit();
  assert.deepEqual(writes,[]);
  led.nextStep=led.follow.next;
  confirm();
  await led.submit();
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0].slice(0,6),[4,live.id,'新需求待核对',live.followUpDate,'proposal','先核对样稿']);
  assert.deepEqual(writes[0][6].materialIds,['new-file']);
  assert.equal(writes[0][6].contact,'other@example.test');
  assert.equal(led.timeline,true);
});

test('native follow-up starts clean, stops stale recognition and ignores work after a scope change',async()=>{
  const {led,app}=fixture();
  await led.onPageShow();
  led.openDetail(live);
  led.startForm('touch');
  assert.deepEqual(led.materials,[]);
  assert.equal(led.person,'');
  await led.checkRecognition();
  led.materialText='仅本次';
  let finish;
  app.client.workspaceForm=async()=>new Promise(resolve=>{finish=resolve});
  const pending=led.recognizeMaterials(false);
  led.resetReview();
  led.notes='最新手填';
  finish(offer);
  await pending;
  assert.equal(led.recognition,undefined);
  assert.equal(led.notes,'最新手填');
  const stale=led.recognizeMaterials(false);
  app.scope='workspace-b';
  led.clearWorkspace();
  finish(offer);
  await stale;
  assert.equal(led.recognition,undefined);
  assert.equal(led.materialText,'');
  assert.deepEqual(led.choices,[]);
});

test('system sharing stages only granted selections, with bounded file count and a one hour expiry',async()=>{
  const content=readFileSync(path.join(path.dirname(application),'../services/LeadShare.ets'),'utf8')
    .replace(/^import .*;$/gm,'').replace('export const leadInbox','const leadInbox');
  const code=ts.transpileModule(content,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
  const expires=[],opened=[];
  const inbox=new Function('exports','systemShare','AppStorage','setTimeout','leadIncomingText','LEAD_BATCH_LIMIT',
    'inspectLeadUris','readPrivateMaterial', code+'\nreturn leadInbox;')({},
      {getSharedData:async({records})=>({getRecords:()=>records})},{setOrCreate(){}},
      (fn,delay)=>expires.push({fn,delay}),helpers.leadIncomingText,helpers.LEAD_BATCH_LIMIT,
      async(uris)=>uris.map(uri=>({name:'客户材料.docx',uri,size:10})),
      async entry=>{opened.push(entry.uri);return new ArrayBuffer(10)});
  const action='ohos.want.action.sendData';
  for (const uri of ['https://example.test/a.pdf','file:///data/a.pdf','file://com.biin.workspace/private']) {
    await inbox.receive({action,records:[{uri}]});
    assert.equal(inbox.first(),undefined);
  }
  await inbox.receive({action,records:Array.from({length:9},(_,i)=>({uri:'file://docs/a'+i+'.pdf'}))});
  assert.deepEqual(opened,[]);
  const uri='file://docs/test.docx';
  await inbox.receive({action,records:[{uri},{uri},{content:'合成对话'}]});
  assert.deepEqual(opened,[uri]);
  assert.equal(inbox.first().files[0].uri,'');
  assert.equal(inbox.first().files[0].bytes.byteLength,10);
  assert.equal(inbox.first().text,'合成对话');
  assert.equal(expires[0].delay,3600000);
  expires[0].fn();
  assert.equal(inbox.first(),undefined);
});
