const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const core = name => require(path.join(process.env.CORE_BUILD_DIR, name+'.js'));
const studio = core('Studio');
const {readLeadOverview} = core('Leads');
const source = name => fs.readFileSync(path.join(__dirname, '../entry/src/main/ets', name + '.ets'), 'utf8');
const admin = ['settings.manage','accounts.manage','finance.read','finance.write','project.read','procurement.approve'];

test('鸿蒙问答逐条切换原文，流式序号、跨工作室、过期和遮罩分别生效',()=>{
  const answer = {topic:'money',cards:[{kind:'amount',label:'本月实收',value:'¥10,000'}],summary:'实收 1 万',
    lines:['本月实收一万元','明细'],analysis:''};
  const first = new studio.ChatTurn('one','本月回款',answer);
  const second = new studio.ChatTurn('two','这周有活吗',{topic:'calendar',cards:[{kind:'date'}],lines:['1','2','3','4']});
  assert.equal(first.showCards(),true);
  assert.equal(first.sensitive(),true);
  assert.deepEqual(first.details(),[]);
  assert.deepEqual(second.details(),['1','2','3']);
  first.plain=true;
  assert.deepEqual(first.details(),answer.lines);
  assert.equal(second.showCards(),true);
  first.appendReply({offset:3,chunk:'先核对'});
  assert.throws(()=>first.appendReply({offset:3,chunk:'重复'}),/片段/);
  assert.equal(first.analysis,'先核对');
  const memory = new studio.InsightMemory();
  memory.keep('studio',[second,first]);
  try {
    assert.deepEqual(memory.getRecent('studio'),[second,first]);
    assert.equal(memory.getRecent('studio',second.at+600000).length,0);
    memory.keep('studio',[first]);
    assert.deepEqual(memory.getRecent('other'),[]);
    assert.deepEqual(memory.getRecent('studio'),[]);
  } finally { memory.reset(); }
  const page = source('components/InsightConversation');
  assert.match(page,/查看原文/);
  assert.match(page,/查看卡片/);
  assert.match(page,/仅显示这条金额/);
  assert.match(page,/隐藏这条金额/);
  assert.doesNotMatch(page,/this\.masking = false/);
  assert.equal(new studio.ChatTurn('a','进展',{topic:'projects',cards:[{kind:'amount',value:'8000'}]}).sensitive(),true);
  assert.match(page,/this\.history\[0\]\.id/);
});

test('工作室约定用服务端表单，不遗漏同意及版本，不携带未声明的私有内容',async()=>{
  const {presentPitch,formValues}=await import('../../../cloud/pitch-present.mjs');
  const lead = {id:'lead-a',title:'内部真实名称',status:'open',followUpDate:'2027-01-02'};
  const [form]=presentPitch(null,'123456',lead);
  const values = studio.pitchFields(form);
  assert.equal(values.title,'');
  assert.equal(values.loss,'shared');
  Object.assign(values,{people:'234567 10'+'\n'+'345678 30',title:'品牌设计',budgetCents:'10000.00',private:'内部备注'});
  assert.equal(studio.shareHint(values.people),'发起方承担 60%');
  assert.match(studio.shareHint('234567 10,234567 30'),/重复/);
  assert.match(studio.shareHint('234567 100'),/留出/);
  assert.match(studio.sharePreview(' ',values.budgetCents).error,/填写/);
  assert.match(studio.sharePreview('123456 1',values.budgetCents,'123456').error,/我方/);
  const {splitCents}=await import('../../../lib/partnership-money.mjs');
  for(const total of [1,2,3,5,18,37,1000000,99999999999]){
    for(const lines of ['',values.people,'234567 50','234567 33.33,345678 33.33','234567 99.99']){
      const preview=studio.sharePreview(lines,(total/100).toFixed(2),'123456');
      assert.equal(preview.error,'');
      assert.deepEqual(preview.caps,splitCents(total,preview.bps.map(bps=>({bps}))));
    }
  }
  assert.throws(()=>studio.pitchPacket(form,{code:'123456',lead},'network','',values,'id'),/请确认/);
  values.confirmed='true';
  const request=studio.pitchPacket(form,{code:'123456',lead},'network','',values,'id');
  assert.equal(request.expectedCode,'123456');
  assert.equal(request.leadId,'lead-a');
  assert.equal(request.kind,'create');
  assert.doesNotMatch(JSON.stringify(request),/内部/);
  const clean=formValues(request);
  assert.deepEqual(clean.invitees,[{code:'234567',bps:1000},{code:'345678',bps:3000}]);
  assert.equal(clean.budgetCents,1000000);
  const item={id:'pitch-a',version:3,source:'lead-a',code:'123456',rounds:[{shares:[{code:'123456'},{code:'234567'},{code:'345678'}],
    lines:[{id:'demo',cents:[120000,20000,60000]}]}],display:{tasks:[{id:'demo',title:'AI 样片'}]}};
  const packet=studio.pitchPacket({kind:'approve',extra:{taskId:'demo'},fields:[]},{code:item.code,item},'network','',{},'req-2');
  assert.equal(packet.taskId,'demo');
  assert.equal(packet.id,'pitch-a');
  assert.equal(packet.version,3);
  assert.match(studio.splitLines(item)[0].text,/我方 +¥1200\.00\n234567 +¥200\.00\n345678 +¥600\.00/);
});

test('来稿仅限有授权的主账号，待核对模板不可用于合同生成，普通旧模板不受影响',()=>{
  const key=JSON.stringify([['admin'],admin]);
  assert.equal(studio.reviewAccess(key,true),true);
  assert.equal(studio.reviewAccess(key,false),false);
  assert.equal(studio.reviewAccess(JSON.stringify([['admin','employee'],admin]),true),false);
  assert.equal(studio.pitchAccess(key),false);
  assert.equal(studio.pitchAccess(JSON.stringify([['admin'],admin.concat('sales.approve','sales.read')])),true);
  assert.equal(studio.pendingScreening({name:'旧模板'}),false);
  assert.equal(studio.pendingScreening({screening:{role:'甲方'}}),true);
  assert.equal(studio.pendingScreening({screening:{role:'乙方',confirmedAt:'2027-01-10'}}),false);
  assert.match(source('pages/Contracts'),/templateCandidates\(\).*?!pendingScreening/);
  const incoming=source('pages/IncomingReview');
  assert.match(incoming,/!this\.accepted[\s\S]*?await incomingBody[\s\S]*?'proof': text\(this\.statusInfo, 'proof'\)/);
  assert.match(incoming,/!this\.verified[\s\S]*?'digest': text\(this\.current, 'digest'\)/);
});

test('线索时间线包括改期、报价和转商机，不重复计算沟通，旧线索仍可展示',()=>{
  const input={ok:true,revision:4,clients:[],people:[],leads:[
    {id:'a',title:'产品包装',status:'converted',opportunityId:'opp',createdAt:'2026-11-01',
      history:[{id:'touch',date:'2026-11-02',note:'回访'}],changes:[{id:'move',date:'2026-11-03',summary:'改期'}]},
    {id:'old',title:'旧版',status:'open'}],opportunities:[{id:'opp',title:'设计需求',stage:'won',projectId:'p',updatedAt:'2026-12-10'}],
    activities:[{id:'touch',date:'2026-11-02',note:'回访',opportunityId:'opp'}],
    quotes:[{id:'quote',title:'审核',status:'approved',opportunityId:'opp',updatedAt:'2026-12-06'}]};
  const [a,old]=readLeadOverview(JSON.stringify(input)).leads;
  assert.equal(a.phase,'won');
  assert.equal(a.history.length,1);
  assert.deepEqual(a.timeline.map(e=>e.id),['opp','quote','move','touch','a']);
  assert.equal(old.phase,'brief');
  assert.equal(old.timeline.length,1);
});

test('出处按原答复打开日历、线索时间线和指定月份，工作台未接受定位时保留等待',()=>{
  const vm=require('node:vm');
  const {workspaceReadyScript}=core('ContractWorkspace');
  for(const [section,month,project,shouldMove] of [
    ['entries','2026-09','p-sample',true],['reports','2026-09','',true],
    ['entries','2026-13','',false],['reports','2026-09/01','',false],['contacts','2026-09','',false]
  ]){
    const events=[];
    const global={
      document:{getElementById:()=>({children:[{}]}),querySelectorAll:()=>[],querySelector:()=>({})},
      window:{location:{hash:'#'+section},__nativeCodeObserver:{},dispatchEvent:event=>{events.push(event);return events.length===1;}},
      CustomEvent:class{constructor(type,options){this.type=type;this.detail={...options.detail};this.cancelable=options.cancelable;}}
    };
    const script=workspaceReadyScript(section,'p-sample','',month);
    assert.equal(vm.runInNewContext(script,global),shouldMove?0:1);
    assert.equal(vm.runInNewContext(script,global),1);
    assert.equal(vm.runInNewContext(script,global),1);
    assert.equal(events.length,shouldMove?2:0);
    if(shouldMove){
      assert.equal(events[0].type,'biin-native-period');
      assert.equal(events[0].cancelable,true);
      assert.deepEqual(events[0].detail,{section,month,id:project});
    }
  }
  const panel=source('components/InsightConversation');
  assert.match(panel,/validDisplayDay\(id\).*pages\/AnswerDay/);
  assert.match(source('pages/AnswerDay'),/WorkspaceCalendar\(\{ active: this.active, requestedDay: this.day/);
  assert.match(source('pages/Leads'),/this.openDetail\(target, route.timeline === true\)/);
  assert.match(source('pages/Workbench'),/workspaceReadyScript\(.+this.sourceMonth/);
});

test('经营问答先讲结论，按需要展示指标，输入区在消息列表外，来源按实际回执更新',()=>{
  const turn = new studio.ChatTurn('check','项目整体情况怎么样？',{
    topic:'projects',summary:'暂未排期。',cards:[],used:'工作台核对 · 正在请求方舟'
  });
  assert.equal(turn.showCards(),false);
  turn.appendReply({chunk:'建议先核对。',offset:6,done:true,used:'工作台核对 · 火山方舟已回复'});
  assert.match(turn.used,/已回复/);
  assert.equal(turn.showCards(),false);
  assert.throws(()=>turn.appendReply({chunk:'错误',offset:3,used:'不可信'}));
  assert.match(turn.used,/已回复/);
  const s=source('components/InsightConversation');
  const answer=s.slice(s.indexOf('  response(turn:'),s.indexOf('  bubble(value:'));
  assert.ok(answer.indexOf("'summary'")>=0&&answer.indexOf("'summary'")<answer.indexOf('turn.showCards()'));
  assert.match(answer,/turn\.expanded[\s\S]*查看分析依据/);
  assert.match(s,/this\.topBar\(\)[\s\S]*this\.conversation\(\)\s*this\.composer\(\)/);
  assert.match(s,/List\(\{ scroller: this\.feed[\s\S]*history\.slice\(\)\.reverse\(\)[\s\S]*layoutWeight\(1\)/);
  assert.match(s,/TextArea\([\s\S]*maxLines\(4\)[\s\S]*EnterKeyType.Send/);
  assert.doesNotMatch(s,/Circle\(\)|this\.focusedScope = true;\s*const turn/);
  assert.equal((source('components/PageGuide').match(/SheetKeyboardAvoidMode\.RESIZE_ONLY/g)||[]).length,2);
});

test('协作网络和合伙标题、分栏、底部操作不随空态居中，正文单独滚动',()=>{
  const network=source('pages/OpcNetwork').split('  build() {').at(-1);
  assert.match(network,/this\.dashboardBar\(\)[\s\S]+Scroll\(this\.body\)[\s\S]+layoutWeight\(1\)[^\n]*align\(Alignment.Top\)[\s\S]+this\.tools\(\)[\s\S]+this\.safeBottom/);
  const agreements=source('pages/Partnerships').split('  build() {').at(-1);
  assert.match(agreements,/Scroll\(this\.scroller\)[\s\S]+align\(Alignment.Top\)[\s\S]+this\.footer\(\)[\s\S]+this\.safeBottom/);
});

test('逐个检查短内容纵向 Scroll 的顶部锚点，水平滑动与媒体查看器独立',()=>{
  let count=0;
  for(const dir of ['components','pages']){
    for(const file of fs.readdirSync(path.join(__dirname,'../entry/src/main/ets',dir)).filter(f=>f.endsWith('.ets'))){
      const raw=source(dir+'/'+file.slice(0,-4));
      const code=raw.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,x=>' '.repeat(x.length));
      for(const match of code.matchAll(/\bScroll\([^{};]*?\)\s*\{/g)){
        const start=match.index+match[0].length;
        let depth=1,k=start;
        for(;depth&&k<code.length;++k){
          if(code[k]==='{')depth++;
          if(code[k]==='}')depth--;
        }
        const modifiers=raw.slice(k).match(/^[^\n;}]*(?:\n[ \t]*\.[^\n;}]*)*/)[0];
        if(modifiers.includes('ScrollDirection.Horizontal'))continue;
        if(file==='AttachmentPreview.ets'&&/^\s*Image\(/.test(code.slice(start,k)))continue;
        assert.match(modifiers,/\.align\(Alignment\.Top/,file+' line '+raw.slice(0,start).split('\n').length);
        count++;
      }
    }
  }
  assert.ok(count>=39);
});
