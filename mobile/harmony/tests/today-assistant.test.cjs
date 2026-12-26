// Run controller and Location Kit adapter logic with a synthetic current account.
// ArkUI measurement, runtime permissions and animation still require a device.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
const root=path.resolve(__dirname,'../entry/src/main');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const core=name=>require(path.join(process.env.CORE_BUILD_DIR,name+'.js'));
const {BRIEF_API,WEATHER_API,weatherPlaces,nearestWeatherCity,localGreeting,localWeather,dailyBrief}=core('Today');
const {chinaToday}=core('ProjectDisplay');
const {LedgerError}=core('LedgerCore');
const choices={cities:['杭州','上海'],places:[{city:'杭州',lat:30.27,lon:120.16},{city:'上海',lat:31.23,lon:121.47}]};
const manual=city=>WEATHER_API+'?city='+encodeURIComponent(city);
const brief={date:chinaToday(),summary:'今天有三项测试安排。',greeting:'早上好',ai:false,canAsk:true};
const sample=city=>({city,asOf:new Date().toISOString(),condition:'rain',temperature:0,label:'小雨'});

function compile(file,mocks,onlyLogic=false) {
  let source=read('ets/'+file+'.ets');
  if(onlyLogic) source=source.slice(0,source.indexOf('  @Builder')).replace('struct TodayAssistant','class TodayAssistant')
    .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'')+'\n}';
  const result=ts.transpileModule(source,{fileName:file+'.ts',reportDiagnostics:true,
    compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
  assert.deepEqual(result.diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')),[]);
  const module={exports:{}};
  const load=id=>{
    if (Object.hasOwn(mocks,id))return mocks[id];
    if (id.startsWith('../core/'))return core(path.basename(id));
    throw Error('Unexpected dependency '+id);
  };
  vm.runInThisContext('(function(exports,require,module){\n'+result.outputText+'\n})')(module.exports,load,module);
  return module.exports;
}

function harness() {
  const data=new Map(),calls=[],posts=[],state={granted:false,allow:true,on:true,prompts:0,fixes:0};
  const authority={
    checkAccessTokenSync:()=>state.granted?0:-1,
    async requestPermissionsFromUser(context,permissions) {
      assert.deepEqual(permissions,['ohos.permission.APPROXIMATELY_LOCATION']);
      state.prompts++;
      state.granted=state.allow;
      return {authResults:[state.granted?0:-1]};
    }
  };
  const location=compile('services/WeatherLocation',{
    '@kit.AbilityKit':{abilityAccessCtrl:{GrantStatus:{PERMISSION_GRANTED:0},createAtManager:()=>authority}},
    '@kit.LocationKit':{geoLocationManager:{
      isLocationEnabled:()=>state.on,LocatingPriority:{PRIORITY_LOCATING_SPEED:1},
      async getCurrentLocation(){
        state.fixes++;
        return state.resolveFix?state.resolveFix():{latitude:30.2823534,longitude:120.1545678};
      }
    }}
  });
  const app={sessionViews:new (core('SessionViews').SessionViews)(),scope:'first',context:{applicationInfo:{accessTokenId:1}},
    lock(){this.scope='';},
    vault:{async write(key,value){data.set(key,value);},async read(key){return data.get(key)||'';},async remove(key){data.delete(key);}},
    client:{
      async workspaceGet(route){
        calls.push(route);
        if(route===BRIEF_API)return state.brief?state.brief():brief;
        if(route===WEATHER_API)return choices;
        for(const city of choices.cities)if(route===manual(city))return sample(city);
        throw Error('Unexpected request');
      },
      async workspacePost(route,payload){
        posts.push([route,payload]);
        return state.ask?state.ask():{...brief,ai:true,summary:'可以先核对日程。'};
      }
    }};
  const {TodayAssistant}=compile('components/TodayAssistant',{
    '../services/AppController':{appController:app},
    '../services/HomePreferences':{weatherPreferenceKey:scope=>'key-'+scope},
    '../services/WeatherLocation':location
  },true);
  app.sessionViews.reset(app.scope);
  const page=new TodayAssistant();
  Object.assign(page,{active:true,locked:false,visible:true});
  page.aboutToAppear();
  return{app,page,data,calls,posts,state};
}
const tick=()=>new Promise(setImmediate);

test('简报按北京时间展示，拒绝旧日回包及无效温度',()=>{
  assert.equal(localGreeting(Date.parse('2026-01-02T02:00Z')),'早上好');
  assert.equal(localGreeting(Date.parse('2026-01-02T03:00Z')),'中午好');
  assert.throws(()=>dailyBrief({...brief,date:'2025-01-02'},'2026-01-02'));
  assert.throws(()=>localWeather({...sample('杭州'),temperature:null},'杭州'));
  assert.throws(()=>localWeather(sample('上海'),'杭州'));
  assert.equal(localWeather(sample('杭州'),'杭州').temperature,0);
});

test('AI 简报需主动请求，仅提交空对象，失败保留摘要，过期响应不显示',async()=>{
  const {page,state,calls,posts,app}=harness();
  await tick();
  assert.deepEqual(calls,[BRIEF_API]);
  assert.deepEqual(posts,[]);
  state.ask=()=>{throw new LedgerError('合成超时',503);};
  await page.loadBrief(true);
  assert.equal(page.brief.summary,brief.summary);
  assert.deepEqual(posts,[[BRIEF_API,{}]]);
  let finish;
  state.ask=()=>new Promise(resolve=>{finish=resolve;});
  const loading=page.loadBrief(true);
  await page.loadBrief(true);
  assert.equal(posts.length,2);
  app.scope='another-account';
  app.sessionViews.reset(app.scope);
  page.sync();
  finish({...brief,ai:true,summary:'旧账号'});
  await loading;
  await tick();
  assert.equal(page.brief.summary,brief.summary);
  assert.equal(page.asking,false);
  page.locked=true;
  page.sync();
  assert.equal(page.brief,undefined);
});

test('定位在本机匹配最近城市，排除超出 65 公里、无效点与未支持的城市',()=>{
  const places=weatherPlaces({...choices,places:[...choices.places,{city:'误报',lat:30.28,lon:120.15},
    {city:'上海',lat:999,lon:0},{city:'杭州',lat:null,lon:0}]});
  assert.deepEqual(places,choices.places);
  assert.equal(nearestWeatherCity(30.28,120.15,places),'杭州');
  assert.equal(nearestWeatherCity(31.24,121.44,places),'上海');
  assert.equal(nearestWeatherCity(30.85,120.16,places),'杭州');
  assert.equal(nearestWeatherCity(30.86,120.16,places),'');
  assert.equal(nearestWeatherCity(Infinity,120.16,places),'');
});

test('仅主动申请一次前台模糊定位。匹配后只请求城市名，只保存自动模式，切至手动或关闭后不再定位',async()=>{
  const {page,state,calls,data}=harness();
  await tick();
  assert.equal(state.prompts,0);
  await page.editCity();
  assert.equal(state.prompts,0);
  await page.chooseCity(false,true);
  assert.equal(state.prompts,1);
  assert.equal(state.fixes,1);
  assert.equal(page.weatherTitle(),'0° 小雨');
  assert.deepEqual(calls,[BRIEF_API,WEATHER_API,manual('杭州')]);
  assert.deepEqual([...data],[['key-first','@nearby']]);
  page.visible=false;page.sync();
  assert.equal(page.weather,undefined);
  page.visible=true;page.sync();
  await tick();
  assert.equal(state.prompts,1);
  assert.equal(state.fixes,2);
  await page.editCity();
  page.draftCity='上海市';
  await page.chooseCity(false);
  assert.equal(page.automatic,false);
  assert.equal(data.get('key-first'),'上海');
  page.active=false;page.sync();
  page.active=true;page.sync();
  await tick();
  assert.equal(state.fixes,2);
  assert.equal(page.city,'上海');
  await page.editCity();
  await page.chooseCity(true);
  assert.equal(data.size,0);
  assert.equal(page.city,'');
  assert.equal(page.weatherTitle(),'添加天气');
});

test('预报服务暂不可用时选取目录城市仍可关闭自动定位',async()=>{
  const {app,page,state,data}=harness();
  await tick();
  await page.editCity();
  await page.chooseCity(false,true);
  const get=app.client.workspaceGet;
  app.client.workspaceGet=async route=>{
    if(route===manual('上海'))throw Error('Offline');
    return get(route);
  };
  await page.editCity();
  page.draftCity='上海';
  await page.chooseCity(false);
  assert.equal(page.automatic,false);
  assert.equal(data.get('key-first'),'上海');
  assert.equal(page.savingCity,false);
  assert.equal(page.weatherTitle(),'暂不可用');
  page.visible=false;page.sync();
  page.visible=true;page.sync();
  await tick();
  assert.equal(state.fixes,1);
  assert.equal(page.city,'上海');
});

test('拒绝或关闭位置服务后可手动选择。撤回权限后不重复弹窗、不沿用旧位置',async()=>{
  const {page,state,calls,data}=harness();
  await tick();
  state.allow=false;
  await page.editCity();
  await page.chooseCity(false,true);
  assert.equal(state.fixes,0);
  assert.match(page.pickerError,/手动选择/);
  page.draftCity='杭州';
  await page.chooseCity(false);
  assert.equal(page.city,'杭州');
  state.granted=true;state.on=false;
  await page.editCity();
  await page.chooseCity(false,true);
  assert.equal(state.fixes,0);
  assert.equal(data.get('key-first'),'杭州');
  page.active=false;page.sync();
  data.set('key-first','@nearby');
  state.granted=false;
  page.active=true;page.sync();
  await tick();
  assert.equal(state.prompts,1);
  assert.equal(page.city,'');
  assert.equal(page.weather,undefined);
  state.granted=true;state.on=true;
  await page.loadWeather();
  assert.equal(state.fixes,0);
  assert.equal(calls.filter(c=>c.includes('?city=')).length,1);
});

test('切换账号后迟到的位置结果不能触发查询或修改选择',async()=>{
  const {app,page,state,calls,data}=harness();
  await tick();
  let finish;
  state.resolveFix=()=>new Promise(resolve=>{finish=resolve;});
  await page.editCity();
  const request=page.chooseCity(false,true);
  await tick();
  app.scope='second';
  page.sync();
  finish({latitude:30.27,longitude:120.16});
  await request;
  assert.deepEqual(calls.filter(c=>c.includes('?city=')),[]);
  assert.equal(data.size,0);
});

test('首页使用深浅色语义资源，仅声明使用期间位置权限',()=>{
  const permissions=JSON.parse(read('module.json5')).module.requestPermissions.filter(row=>row.name.includes('LOCATION'));
  assert.deepEqual(permissions,[{name:'ohos.permission.APPROXIMATELY_LOCATION',reason:'$string:weather_location_reason',
    usedScene:{abilities:['EntryAbility'],when:'inuse'}}]);
  assert.ok(JSON.parse(read('resources/base/element/string.json')).string.some(s=>s.name==='weather_location_reason'));
  const files=['pages/Index','components/WeatherGlyph','components/TodayAssistant','components/WorkspaceCalendar']
    .map(name=>read('ets/'+name+'.ets'));
  for(const mode of ['base','dark']){
    const colors=JSON.parse(read('resources/'+mode+'/element/color.json')).color;
    for(const file of files)for(const [,name] of file.matchAll(/app\.color\.(\w+)/g)){
      assert.ok(colors.some(row=>row.name===name),mode+':'+name);
    }
  }
  assert.match(files[1],/!this\.reducedMotion/);
  assert.match(files[0],/maxLines\(1\).*minFontSize/);
  assert.ok(files[0].indexOf('this.homeFinancePanel()')<files[0].indexOf("Text('记线索')"));
});

test('总览金额遮挡同时处理财务待办、排期标题、读屏和税务提醒，保留日期与数量',()=>{
  const {homeText}=core('Today');
  const source='12-22 日程 3 项 · 应收余额 ¥12,345.60 · 差额 -1,000.00 元 · ￥0.00';
  assert.equal(homeText(source,false),source);
  assert.equal(homeText(source,true),'12-22 日程 3 项 · 应收余额 •••• · 差额 •••• · ••••');
  const page=read('ets/pages/Index.ets');
  assert.match(page,/accessibilityText\(this\.displayedMetric\(key\)\)/);
  assert.match(page,/this\.maskHome\(\) \? '显示首页金额' : '隐藏首页金额'/);
  const history=page.slice(page.indexOf('  overviewProject('),page.indexOf('  overview()'));
  assert.match(history,/this\.maskHome\(\) \? HIDDEN_AMOUNT : this\.projectContractValue/);
  assert.match(history,/this\.maskHome\(\) \? HIDDEN_AMOUNT : this\.projectBudgetValue/);
  assert.match(history,/this\.maskHome\(\) \? HIDDEN_AMOUNT : '¥ ' \+ this\.recordMoney/);
  assert.match(read('ets/components/TaxSummary.ets'),/Text\(homeText\(this\.label/);
  assert.match(read('ets/components/WorkspaceCalendar.ets'),/accessibilityText\(homeText/);
});

test('简报仅复用当日同一会话的数据，后台更新不自动消耗 AI 额度，拒权即清空', async () => {
  const {page,state,app,posts}=harness();
  await tick();
  page.active=false;
  page.sync();
  let finish;
  state.brief=()=>new Promise(resolve=>{finish=resolve;});
  page.active=true;
  page.sync();
  assert.equal(page.brief.summary,brief.summary);
  finish({...brief,summary:'刷新后的简报'});
  await tick();
  assert.equal(page.brief.summary,'刷新后的简报');
  assert.deepEqual(posts,[]);
  state.brief=async()=>{throw new LedgerError('已停用',403);};
  await page.loadBrief(false);
  assert.equal(page.brief,undefined);
  assert.equal(app.sessionViews.read(app.scope,'brief'),undefined);
});
