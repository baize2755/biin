// Exercises native controllers in Node. This does not compile/render ArkUI.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js')),root=path.resolve(__dirname,'..'),out=process.env.CORE_BUILD_DIR;
function end(s,start){let depth=0,q='',line=false,block=false;for(let i=start;i<s.length;i++){const c=s[i],n=s[i+1];if(line){if(c==='\n')line=false;continue;}if(block){if(c==='*'&&n==='/'){block=false;i++;}continue;}if(q){if(c==='\\'){i++;continue;}if(c===q)q='';continue;}if(c==='/'&&n==='/'){line=true;i++;continue;}if(c==='/'&&n==='*'){block=true;i++;continue;}if(['"',"'",'`'].includes(c)){q=c;continue;}if(c==='{')depth++;if(c==='}'&&!--depth)return i+1;}throw Error('unclosed builder');}
let s=fs.readFileSync(path.join(root,'entry/src/main/ets/pages/ProjectLifecycle.ets'),'utf8');const positions=[...s.matchAll(/@Builder\b|\n  build\(\)\s*\{/g)].map(m=>m.index);for(const p of positions.sort((a,b)=>b-a)){const b=s.indexOf('{',p);s=s.slice(0,p)+s.slice(end(s,b));}s=s.replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'').replace(/\bstruct (\w+)/g,'class $1').replace('class ProjectLifecycle','export class ProjectLifecycle');
const compiled=ts.transpileModule(s,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});assert.equal((compiled.diagnostics||[]).filter(d=>d.category===1).length,0,JSON.stringify(compiled.diagnostics));
function harness(){const calls=[],dates=[],routes=[];const app={sessionViews:new (require(path.join(out,'SessionViews.js')).SessionViews)(),scope:'one',client:{async projectAction(action,payload){calls.push({action,payload});return {revision:5,plan:{},nodes:[]};}},async refresh(){},lock(){}};app.sessionViews.reset(app.scope);const mod={exports:{}};const req=id=>{if(id==='@kit.ArkUI')return {router:{pushUrl:p=>routes.push(p),back(){}},uiMaterial:{}};if(id==='@kit.ArkTS')return {util:{generateRandomUUID:()=> 'mutation-test-uuid'}};if(id==='../services/AppController')return {appController:app};if(id.startsWith('../core/'))return require(path.join(out,path.basename(id)+'.js'));return {};};vm.runInThisContext('(function(exports,require,module,Scroller,Edge,DatePickerMode,$r){'+compiled.outputText+'\n})')(mod.exports,req,mod,class{scrollEdge(){}},{Top:0},{DATE:0},name=>name);const p=new mod.exports.ProjectLifecycle();p.locked=false;p.visible=true;p.scope=app.scope;p.projectId='p';p.data={revision:4,plan:{tasks:[],nodes:[],calendar:{holidays:[],workdays:[]}},presets:[{id:'custom',name:'自定义',category:'custom',anchor:'manual',offsetDays:0}],nodes:[]};p.getUIContext=()=>({showDatePickerDialog:o=>dates.push(o),getPromptAction:()=>({async showDialog(){return {index:1};}})});return {p,app,calls,dates,routes};}
test('native lifecycle saves through authenticated project command with CAS and operation id',async()=>{const h=harness();h.p.open('task');h.p.set('title','前期');await h.p.saveForm();assert.equal(h.calls[0].action,'command');assert.equal(h.calls[0].payload.revision,4);assert.equal(h.calls[0].payload.action,'saveTask');assert.equal(h.calls[0].payload.input.title,'前期');assert.equal(h.p.sheet,false);});
test('native server conflict preserves form and operation id for review',async()=>{const h=harness();h.app.client.projectAction=async()=>{throw Object.assign(Error('账套已更新'),{status:409});};h.p.open('task');h.p.set('title','人工日期');const id=h.p.mutationId;await h.p.saveForm();assert.equal(h.p.form.title,'人工日期');assert.equal(h.p.sheet,true);assert.equal(h.p.mutationId,id);assert.match(h.p.message,/已更新/);});
test('unmatched conditions stay in saved rule; blank offset cannot become zero',async()=>{const h=harness();h.p.open('node');h.p.set('offsetDays','');await h.p.saveForm();assert.equal(h.calls.length,0);h.p.set('offsetDays','30');h.p.set('conditions',['invoiceAt']);h.p.set('anchor','acceptedAt');await h.p.saveForm();assert.deepEqual(h.calls[0].payload.input.conditions,['invoiceAt']);assert.equal(h.calls[0].payload.input.offsetDays,30);});
test('review edits update raw yuan fields without creating accounting entries',async()=>{const h=harness();h.p.draft={items:[{id:'i',name:'摄影',amount:'1060.00'}]};h.p.editReview('reviewItem',h.p.draft.items[0]);h.p.set('amount','1080.50');await h.p.saveForm();assert.equal(h.p.draft.items[0].amount,'1080.50');assert.equal(h.calls.length,0);});
test('recognition response is discarded after account scope changes',async()=>{const h=harness();let resolve;h.app.client.projectAction=()=>new Promise(r=>resolve=r);const work=h.p.recognize('file','timeline');h.app.scope='different';resolve({importId:'old',editable:{tasks:[]}});await work;assert.equal(h.p.preview.importId,undefined);});
test('native picker updates the current date field and stale callbacks do nothing',()=>{const h=harness();h.p.open('task');h.p.pickDate('startDate');h.dates[0].onDateAccept(new Date(2026,10,27,12));assert.equal(h.p.form.startDate,'2026-11-27');h.p.generation++;h.dates[0].onDateAccept(new Date(2026,10,28,12));assert.equal(h.p.form.startDate,'2026-11-27');});
test('confirm sends reviewed raw document and confirmation options',async()=>{const h=harness();h.p.preview={importId:'draft',revision:4};h.p.draft={items:[{id:'i',amount:'1060.00'}]};h.p.reviewOptions={confirmed:true,totalId:'total-0',contactId:'supplier'};await h.p.confirmImport();assert.equal(h.calls[0].action,'confirm');assert.equal(h.calls[0].payload.editedPayload.items[0].amount,'1060.00');assert.equal(h.calls[0].payload.contactId,'supplier');});
test('locking clears project data, imported drafts and open form',()=>{const h=harness();h.p.preview={importId:'private'};h.p.form={title:'private'};h.p.locked=true;h.p.privacyChanged();assert.deepEqual(h.p.data,{});assert.deepEqual(h.p.preview,{});assert.deepEqual(h.p.form,{});});

test('native upload acknowledgement leaves the project usable and review opens only on request',async()=>{
 const h=harness(),job={id:'job',fileId:'file',type:'terms',state:'ready'};
 h.app.client.projectAction=async(action,payload)=>{
   h.calls.push({action,payload});
   if(action==='startJob')return {job:{...job,state:'queued'}};
   if(action==='preview')return {importId:job.id,editable:{clauses:[{title:'尾款',offsetDays:10}]}};
   throw Error('unexpected '+action);
 };
 await h.p.recognize(job.fileId,job.type);
 assert.equal(h.p.tab,3);
 assert.equal(h.p.mode,'overview');
 assert.equal(h.p.busy,false);
 assert.deepEqual(h.calls.map(call=>call.action),['startJob']);
 h.p.onPageHide();
 await h.p.openJob(job);
 assert.equal(h.p.mode,'review');
 assert.equal(h.p.draft.clauses[0].title,'尾款');
});

test('a selected calendar day keeps cross-month production ranges and weekdays',()=>{
 const display=require(path.join(out,'ProjectDisplay.js'));
 const task={id:'shoot',title:'开拍',phase:'shoot',startDate:'2026-11-27',endDate:'2026-12-04'};
 const calendar=display.calendarWeeks([task],'2026-12');
 assert.equal(calendar[0].days[0].date,'2026-11-30');
 assert.equal(calendar[0].days[1].date,'2026-12-01');
 assert.equal(calendar[0].days[1].tasks[0].id,task.id);
 assert.equal(display.scheduleRange(task),'11月27日 周五 — 12月4日 周五');
 assert.equal(display.scheduleTone(task),'shoot');
 assert.equal(display.monthSelection([task],'2026-11','2026-11-11'),'2026-11-27');
});

test('grouped quote search preserves zero yuan, unknown values, and separate sheet groups',()=>{
 const display=require(path.join(out,'ProjectDisplay.js'));
 const rows=[
   {id:'one',category:'A. 前期筹备及善后',sheet:'明细A',name:'制片会议',amount:'0.00'},
   {id:'two',category:'A. 前期筹备及善后',sheet:'明细A',name:'车辆',amount:null},
   {id:'three',category:'A. 前期筹备及善后',sheet:'明细B',name:'餐费',amountCents:150000}
 ];
 const groups=display.quoteGroups(rows);
 assert.equal(groups.length,2);
 assert.equal(groups[0].unknown,1);
 assert.equal(groups[0].amountCents,0);
 assert.equal(groups[1].amountCents,150000);
 assert.deepEqual(display.quoteGroups(rows,'车辆')[0].matches.map(row=>row.id),['two']);
});

test('production label follows dated work while completion and archiving are independent',()=>{
 const {projectStage,projectBucket}=require(path.join(out,'ProjectDisplay.js'));
 const tasks=[
   {phase:'creative',title:'脚本',startDate:'2026-10-12'},
   {phase:'preproduction',title:'前期',startDate:'2026-10-14',endDate:'2026-10-17'},
   {phase:'shoot',title:'开拍',startDate:'2026-10-17'},
   {phase:'edit',title:'剪辑',startDate:'2026-10-18'},
   {phase:'delivery',title:'交片',startDate:'2026-10-27'}
 ];
 const records=[{kind:'projectPlan',projectId:'p',tasks}];
 assert.deepEqual(['12','14','17','18','27'].map(day=>projectStage('p',records,'2026-10-'+day)),['脚本','前期','拍摄','后期','交付']);
 assert.equal(projectBucket({status:'制作中'}),'进行中');
 assert.equal(projectBucket({status:'已完工'}),'已完工');
 assert.equal(projectBucket({status:'已归档',completionDate:'2026-10-27'}),'已归档');
});

async function assignedHarness(permissions) {
  const { projectProductionView, staffCommand } = await import('../../../cloud/agency-authority.mjs');
  const h = harness();
  const actor = {
    source: 'local',
    roles: ['contractor'],
    permissions: ['project.read', 'project.schedule', ...permissions.map(permission => 'project.' + permission)],
    assignedProjects: ['p']
  };
  h.app.client.session = { permissionKey: JSON.stringify([actor.roles, actor.permissions]) };
  const overview = {
    ok: true, revision: 4, project: { id: 'p', code: 'P001', name: '分配项目' },
    plan: { tasks: [{
      id: 'existing-task', title: '原节点', phase: 'shoot', done: true,
      actualDate: '2026-12-16', remind: true, startDate: '2026-12-15', endDate: '2026-12-16'
    }] }
  };
  const projected = () => projectProductionView(overview, {}, actor);
  h.p.data = projected();
  h.app.client.projectAction = async (action, payload) => {
    h.calls.push({ action, payload });
    if (action === 'overview') return projectProductionView({ ...overview, project: { id: payload.projectId } }, {}, actor);
    const command = staffCommand(actor, payload, overview);
    assert.equal(command.revision, overview.revision);
    const task = overview.plan.tasks.find(row => row.id === command.input.id);
    if (command.action === 'archiveTask') task.archived = true;
    else if (task) Object.assign(task, command.input);
    else overview.plan.tasks.push({ id: 'new-task', ...command.input });
    overview.revision += 1;
    return projected();
  };
  return { ...h, actor, overview };
}

test('assigned create and edit pass the real allowlist without overwriting existing progress or reminders', async () => {
  const h = await assignedHarness(['createTask', 'editTask']);
  h.p.open('task');
  h.p.set('title', ' 新节点 ');
  h.p.set('remind', true);
  await h.p.saveForm();
  assert.deepEqual(h.calls[0].payload.input, {
    title: '新节点', phase: 'custom', startDate: '', endDate: '', location: ''
  });
  assert.equal(h.p.data.plan.tasks.at(-1).title, '新节点');

  h.p.open('task', h.p.data.plan.tasks[0]);
  h.p.set('title', '更新节点');
  h.p.set('done', false);
  h.p.set('actualDate', '2026-12-01');
  h.p.set('remind', false);
  await h.p.saveForm();
  assert.equal(h.calls[1].payload.action, 'saveTask');
  assert.equal(h.calls[1].payload.revision, 5);
  assert.equal(h.calls[1].payload.input.title, '更新节点');
  assert.equal('done' in h.calls[1].payload.input, false);
  assert.equal('actualDate' in h.calls[1].payload.input, false);
  assert.equal('remind' in h.calls[1].payload.input, false);
  assert.deepEqual(
    [h.overview.plan.tasks[0].done, h.overview.plan.tasks[0].actualDate, h.overview.plan.tasks[0].remind],
    [true, '2026-12-16', true]
  );
});

test('assigned progress uses separate permission, preserves reminders, and records or clears completion dates', async () => {
  const h = await assignedHarness(['progress']);
  await h.p.showRecord('task', h.p.data.plan.tasks[0]);
  await h.p.changeAssignedProgress();
  assert.deepEqual(h.calls[0].payload.input, { id: 'existing-task', done: false, actualDate: '' });

  await h.p.showRecord('task', h.p.data.plan.tasks[0]);
  await h.p.changeAssignedProgress();
  h.p.set('actualDate', '2026-02-30');
  await h.p.saveForm();
  assert.match(h.p.message, /实际完成日期/);
  assert.equal(h.calls.length, 1);
  h.p.set('actualDate', '2026-12-18');
  await h.p.saveForm();
  assert.equal(h.calls[1].payload.action, 'updateProgress');
  assert.deepEqual(h.calls[1].payload.input, { id: 'existing-task', done: true, actualDate: '2026-12-18' });
  assert.equal(h.overview.plan.tasks[0].remind, true);
});

test('assigned archive is permission-limited, and unassigned project access clears the old view', async () => {
  const h = await assignedHarness(['archiveTask']);
  h.p.open('task', h.p.data.plan.tasks[0]);
  assert.equal(h.p.sheet, false);
  await h.p.showRecord('task', h.p.data.plan.tasks[0]);
  await h.p.changeAssignedProgress();
  assert.equal(h.calls.length, 0);
  await h.p.archiveAssignedTask();
  assert.equal(h.calls[0].payload.action, 'archiveTask');
  assert.deepEqual(h.calls[0].payload.input, { id: 'existing-task' });
  assert.deepEqual(h.p.data.plan.tasks, []);
  h.p.projectId = 'unassigned';
  await assert.rejects(h.p.load(), { status: 403 });
  assert.deepEqual(h.p.data, {});
  assert.deepEqual(h.p.selected, {});
});

function reloadProject(p, app, projectId = 'p') {
  const page = new p.constructor();
  Object.assign(page, { locked:false, visible:true, scope:app.scope, projectId });
  return page;
}

test('全周期打开先显示上次排期，未同步前不恢复财务与编辑数据，后续只保留最新任务', async () => {
  const { p, app } = harness();
  const response = title => ({ project:{id:'p'}, revision:7, finance:{paid:50},
    plan:{tasks:[{id:'task',title},{id:'hidden',archived:true}] } });
  app.client.projectAction = async () => response('前期');
  await p.load();
  assert.deepEqual(app.sessionViews.read(app.scope, 'schedule:p'), { tasks:[{id:'task',title:'前期'}] });
  let finish;
  app.client.projectAction = () => new Promise(resolve => { finish = resolve; });
  const page = reloadProject(p, app);
  const loading = page.load();
  assert.equal(page.schedulePreview[0].title, '前期');
  assert.deepEqual(page.data, {});
  assert.equal(page.schedulePending, true);
  finish(response('后期'));
  await loading;
  assert.equal(page.schedulePreview, undefined);
  assert.equal(page.tasks()[0].title, '后期');
  app.client.projectAction = async () => { throw new Error('offline'); };
  const same = reloadProject(p, app);
  await assert.rejects(same.load(), /offline/);
  assert.equal(same.schedulePreview[0].title, '后期');
  const other = reloadProject(p, app, 'other');
  await assert.rejects(other.load(), /offline/);
  assert.equal(other.schedulePreview, undefined);
  app.client.projectAction = async () => { throw Object.assign(new Error('forbidden'), {status:403}); };
  await assert.rejects(same.load(), {status:403});
  assert.equal(same.schedulePreview, undefined);
  assert.equal(app.sessionViews.read(app.scope, 'schedule:p'), undefined);
});

test('受限项目每次进入均核对实时授权，不能显示上次缓存的排期', async () => {
  const { p, app } = await assignedHarness(['progress']);
  await p.load();
  assert.equal(app.sessionViews.read(app.scope, 'schedule:p'), undefined);
  app.client.projectAction = async () => { throw new Error('offline'); };
  const next = reloadProject(p, app);
  await assert.rejects(next.load(), /offline/);
  assert.equal(next.schedulePreview, undefined);
  assert.deepEqual(next.data, {});
});

test('不完整的排期响应不能覆盖有效快照，错项目响应不展示', async () => {
  const {p,app}=harness();
  app.client.projectAction=async()=>({project:{id:'p'},plan:{tasks:[{title:'开拍',id:'a'}]}});
  await p.load();
  const page=reloadProject(p,app);
  app.client.projectAction=async()=>({project:{id:'p'},plan:{}});
  await assert.rejects(page.load(),{status:422});
  assert.equal(page.schedulePreview[0].title,'开拍');
  app.client.projectAction=async()=>({project:{id:'wrong'},plan:{tasks:[]}});
  await assert.rejects(page.load(),{status:403});
  assert.equal(page.schedulePreview,undefined);
  assert.deepEqual(page.data,{});
});
