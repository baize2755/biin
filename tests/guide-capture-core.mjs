// Run explicitly after building the workspace, using an empty, local HTTPS fixture.
// No deployed site, production account, external URL or user-provided storage is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {chromium} from 'playwright';
import {firstOwnerFixture, firstOwnerForm} from './first-owner-https-fixture.mjs';
test('独立工作台 · 使用指南界面', {timeout:240000},async t=>{
  const out=new URL('../cloud/public/guide/',import.meta.url);
  const app=await firstOwnerFixture(t,{managed:true});
  if(!app)return;
  const executablePath=process.env.BROWSER_EXECUTABLE||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
  const browser=await chromium.launch({headless:true,executablePath,args:['--ignore-certificate-errors-spki-list='+app.spki]});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1180,height:970},deviceScaleFactor:1.5,locale:'zh-CN'});
  page.setDefaultTimeout(20000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===app.origin ? route.continue():route.abort());
  const btn=(name,root=page)=>root.getByRole('button',{name,exact:true}).first();
  const nav=name=>btn(name,page.locator('.sidebar')).click();
  async function settle(){
    await page.waitForLoadState('networkidle',{timeout:1250}).catch(()=>{});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(100);
  }
  async function setup(){
    try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('初始化临时工作台失败')}
    const sample={...firstOwnerForm,brand:'样片工作室',confirmPassword:firstOwnerForm.password};
    for(const [name,value] of Object.entries(sample))await page.locator('input[name="'+name+'"]').fill(value);
    await btn('创建工作台').click();
    await page.locator('.sidebar').waitFor();
  }

  const info={};
  const clip=(y,height,x=248,width=912)=>({x,y,width,height});
  const text=name=>page.getByText(name,{exact:true}).first();
  const center=locator=>locator.evaluate(el=>el.scrollIntoView({block:'center'}));
  async function capture(id,target,label,caption,bounds){
    if(process.env.BIIN_CAPTURE_LOG)t.diagnostic('核对图例 '+id);
    await target.waitFor();
    await settle();
    const area=typeof bounds==='function'?await bounds():bounds;
    assert(!Object.hasOwn(info,id));
    assert.equal(await target.isVisible(),true,id+' action hidden');
    const box=await target.boundingBox();
    const x=(box.x+box.width/2-area.x)/area.width*100;
    const y=(box.y+box.height/2-area.y)/area.height*100;
    assert(x>2&&x<98&&y>2&&y<98,id+' action outside capture '+x+','+y);
    // Catch credentials, the fixture owner and development origins before a screenshot can be published.
    const privateText=await page.evaluate(({area,owner})=>{
      const visible=rect=>rect.width>0&&rect.height>0&&rect.x<area.x+area.width&&
        rect.y<area.y+area.height&&rect.bottom>area.y&&rect.right>area.x;
      for(const el of document.body.querySelectorAll('input,textarea')){
        if(!visible(el.getBoundingClientRect()))continue;
        if((el.type==='password'&&el.value)||el.value===owner)return true;
      }
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const node=walker.currentNode;
        if(!node.data.includes(owner)&&!/127\.0\.0\.1|localhost|#(?:setup|activate)=/.test(node.data))continue;
        const range=new Range();
        range.selectNodeContents(node);
        if(visible(range.getBoundingClientRect()))return true;
      }
      return false;
    },{area,owner:firstOwnerForm.username});
    assert(!privateText,id+' contains private text');
    const bytes=await page.screenshot({clip:area,animations:'disabled',caret:'hide'});
    assert.equal(bytes.readUInt32BE(16),area.width*1.5,id+' width');
    assert.equal(bytes.readUInt32BE(20),area.height*1.5,id+' height');
    info[id]={x:Number(x.toFixed(2)),y:Number(y.toFixed(2)),label,caption,bytes};
  }

  await page.setViewportSize({width:830,height:720});
  await page.goto(app.origin+'/ledger/access/');
  await page.locator('input[name=username]').fill('');
  await capture('login',btn('登录'),'登录','输入自己的账号和工作台密码，进入工作台。',clip(110,454,0,830));
  await page.setViewportSize({width:1180,height:970});
  await page.goto('about:blank');
  await setup();
  await capture('navigation',btn('收起侧栏'),'收起侧栏','点这里切换图标模式，也可以拖动侧栏右侧边缘。',clip(0,288,0,904));
  await capture('first',btn('记线索'),'记线索','客户刚发来需求，在首页就能记下来。',clip(76,370));
  await capture('morning',btn('隐藏首页金额'),'小眼睛','点小眼睛隐藏金额，点右上方天气可选择城市或使用当前位置。',clip(76,390));
  await capture('star',btn('小星星操作提示'),'小星星','点小星星查经营数据，或查看这页的填写提示。',clip(0,288));
  if(process.env.BIIN_GUIDE_CAPTURE_HOME==='1'){
    const manifest=new URL('core.json',out);
    const current=JSON.parse(fs.readFileSync(manifest,'utf8'));
    for(const [id,{bytes,...marker}] of Object.entries(info)){
      fs.writeFileSync(new URL(id+'.png',out),bytes);
      current[id]=marker;
    }
    fs.writeFileSync(manifest,JSON.stringify(current,null,2)+'\n');
    return;
  }
  await capture('today',btn('新增日程'),'新增日程','把要跟进的事放进本周日历。',async()=>clip(Math.round((await page.locator('.ac-mini').boundingBox()).y)-4,220));
  await btn('AI 任务').click();
  await capture('queue',btn('已完成'),'已完成','在任务列表查看已经生成的结果。',clip(276,418,168,844));
  await btn('关闭任务队列').click();


  async function seed(){
    const project={id:'p-guide-a',kind:'project',name:'气泡水广告片',code:'P001',status:'制作中',contactId:'c-guide-a',rate:6,budget:38000,contract:50000};
    const customer={id:project.contactId,kind:'contact',name:'示例饮品',role:'客户'};
    const companion={...project,id:'p-guide-b',name:'春日海报拍摄',code:'P002',budget:12000,contract:18000};
    const supplier={id:'s-guide-a',kind:'contact',name:'样片灯光工作室',role:'供应商'};
    const headers={Cookie:(await page.context().cookies(app.origin+'/ledger/api/data')).map(c=>c.name+'='+c.value).join('; ')};
    const api='/ledger/api/data';
    const payment={kind:'entry',id:'pay-guide-a',doc:'YW-001',date:'2026-04-21',type:'receive_advance',
      contactId:customer.id,projectId:project.id,amount:18000,evidence:'无需发票'};
    const current=await app.public(api,{headers});
    assert.equal(current.status,200);
    const updated=await app.public(api,{method:'POST',headers,body:{
      revision:current.data.revision,ops:[customer,supplier,companion,project,payment].map(record=>({action:'save',record}))
    }});
    assert.equal(updated.status,200);
    for(const [title,phase,next] of [['夏日海报设计','waiting','等客户选稿'],['礼盒包装改版','proposal','确认打样'],['门店展陈提案','submitted','约反馈时间']]){
      const run=async body=>{
        const response=await app.public('/ledger/api/crm',{method:'POST',headers,body});
        assert.equal(response.status,200);return response.data;
      };
      const {id}=await run({action:'save_lead',title});
      await run({action:'touch_lead',id,phase,next,note:'收到第一轮需求'});
    }
    await page.reload();
    await page.locator('.sidebar').waitFor();
  }
  await seed();
  await btn('小星星操作提示').click();
  const star=page.locator('dialog.is-panel');
  await star.getByLabel('问小星星').fill('2026 年 4 月客户实收多少？');
  await btn('发送问题',star).click();
  const flip=btn('查看原文',star);
  await flip.waitFor();
  assert.match(await star.locator('.is-facts').innerText(),/18,000/);
  await capture('askStudio',flip,'查看原文','金额、日期和数量可以按条切换。切换不重新请求，也不消耗点数。',async()=>{
    const box=await star.locator('.is-facts').boundingBox();
    return clip(2*Math.floor((box.y-8)/2),2*Math.ceil((box.height+16)/2),2*Math.floor((box.x-10)/2),2*Math.ceil((box.width+20)/2));
  });
  await btn('关闭操作提示',star).click();
  await nav('商务与客户');
  await btn('线索池').click();
  const stage=btn('准备方案，查看推进时间线');
  await stage.waitFor();
  await capture('pitchStage',stage,'准备方案','点彩色阶段看推进时间线，点标题看线索详情。',async()=>{
    const box=await page.locator('.pitch-card').first().boundingBox();
    return clip(2*Math.floor((box.y-92)/2),2*Math.ceil((box.height+108)/2));
  });
  await stage.click();
  await capture('pitch',btn('前期投入与协作'),'前期投入与协作','在这条线索下登记投入，或与协作网络的伙伴一起负责。',async()=>{
    const box=await page.locator('dialog.acrm-dialog').boundingBox();
    return clip(2*Math.floor(box.y/2),2*Math.ceil(Math.min(box.height,390)/2),2*Math.floor(box.x/2),2*Math.ceil(box.width/2));
  });
  await page.keyboard.press('Escape');
  await capture('lead',btn('从材料识别'),'从材料识别','把聊天截图或客户需求书整理成一条线索。',clip(78,280));
  await btn('从材料识别').click();
  async function around(target,height=290){
    const card=await page.locator('dialog.acrm-dialog').boundingBox();
    const pin=await target.boundingBox();
    const left=2*Math.floor(card.x/2),width=2*Math.ceil(card.width/2);
    return clip(2*Math.floor(Math.max(card.y,Math.min(pin.y-height*.46,970-height))/2),height,left,width);
  }
  const addMaterial=btn('上传材料');
  await capture('material',addMaterial,'上传材料','选择截图、Word 或 PDF。也可粘贴聊天。先看清当前使用本地提取还是豆包。',()=>around(addMaterial,298));
  await page.getByLabel('客户或品牌').fill('示例映像');
  const lookup=btn('核查企业');
  await capture('qcc',lookup,'核查企业','点客户名称右侧的小图标，选择核查用途。',()=>around(lookup,294));
  await btn('粘贴聊天').click();
  await page.getByLabel('粘贴客户沟通文字').fill('项目：礼盒包装改版\n联系人：顾老师\n下一步：确认纸样\n下次联系：2027-03-16');
  await btn('本地提取').click();
  const append=btn('追加跟进');
  await append.waitFor();
  await center(append);
  await capture('followMaterial',append,'追加跟进','先核对匹配理由和上次进展。确认是同一需求，再把本次沟通记到这条线索。',()=>around(append,286));
  if(process.env.BIIN_GUIDE_CAPTURE_INTAKE==='1'){
    const file=new URL('core.json',out),current=JSON.parse(fs.readFileSync(file,'utf8'));
    for(const id of ['askStudio','pitchStage','pitch','lead','material','qcc','followMaterial']){
      const {bytes,...pointer}=info[id];
      fs.writeFileSync(new URL(id+'.png',out),bytes);
      current[id]=pointer;
    }
    fs.writeFileSync(file,JSON.stringify(current,null,2)+'\n');
    return;
  }
  await btn('取消').click();
  await btn('客户档案').click();
  await capture('clients',btn('新建客户'),'新建客户','先查重，没有对应档案时再添加客户。',clip(78,224));
  await btn('采购协作').click();
  await capture('procure',btn('登记报价'),'登记报价','选好当前项目，再逐家登记供应商的报价。',clip(78,366));
  await btn('交付验收').click();
  await capture('delivery',btn('登记交付物'),'登记交付物','为当前项目添加交付版本与预览链接。',clip(78,366));

  await nav('项目管理');
  await capture('project',btn('新建项目'),'新建项目','直接立项时，先填项目名称和客户。',clip(76,158));
  await capture('send',btn('委托伙伴'),'委托伙伴','从项目进入协作网络，选择伙伴和服务。',clip(228,396));
  await nav('全局日历');
  await capture('calendar',btn('新增日程'),'新增日程','选择日期、类型和时间，安排工作。',clip(76,310));
  await btn('日历大屏').click();
  await capture('screen',btn('生成大屏链接'),'生成大屏链接','核对可见内容和有效期，再生成链接。',clip(364,394,144,892));
  await btn('关闭日历弹窗').click();
  await nav('合同中心');
  await capture('contracts',btn('新建合同'),'新建合同','选择关联项目和签约角色，开始准备合同。',clip(168,408));
  await near('incoming',btn('审查对方合同'),'审查对方合同','选择客户或供应商拟好的文件，关联项目并核对我方角色。',246);
  await nav('协作网络');
  await capture('network',page.getByPlaceholder('粘贴运营方发来的完整邀请'),'邀请链接','粘贴运营方发来的完整邀请，核对公开名称后再加入。',clip(260,406));
  await nav('工作云盘');
  await capture('files',btn('上传文件'),'上传文件','从电脑选择资料，上传前先核对是否仅内部使用。',clip(78,268));
  await btn('智能整理').click();
  await capture('organize',btn('开始整理'),'开始整理','选择需要整理的文件范围，确认后再开始。',clip(268,342,206,768));
  await btn('关闭智能整理').click();
  await nav('账号与权限');
  await capture('rights',btn('创建账号'),'创建账号','为同事创建独立账号并分配工作范围。',clip(78,206));

  await nav('收支与报销');
  await capture('income',btn('记一笔'),'记一笔','先选择业务类型，再填写收支和关联项目。',clip(78,318));
  await btn('项目报销单').click();
  await capture('expense',btn('新建报销单'),'新建报销单','选好项目和报销人，再逐笔添加费用。',clip(336,294,122,936));
  await btn('关闭项目报销单').click();
  await nav('发票与凭证');
  await capture('invoices',btn('登记进项抵扣'),'登记进项抵扣','核对进项发票后，登记实际抵扣情况。',clip(78,336));
  await nav('财务报表');
  await capture('reports',btn('银行流水'),'银行流水','切换到银行流水页，查看当期银行收支。',clip(78,224));
  await nav('合作方');
  await capture('contacts',btn('示例饮品的信息报告'),'信息报告','点报告图标查看这个合作方已有的企业信息报告。',clip(78,436));
  await nav('税务与月结');
  async function near(id,target,label,caption,height=310){
    await center(target);
    await capture(id,target,label,caption,async()=>{
      const box=await target.boundingBox();
      return clip(Math.min(960-height,Math.max(78,2*Math.round((box.y-height*.42)/2))),height);
    });
  }
  const desk=page.getByRole('region',{name:'智能税务提醒'});
  await btn('提醒设置',desk).click();
  await desk.getByLabel('增值税纳税人身份').selectOption('general');
  const toggle=desk.getByRole('switch',{name:'加入全局日历和待办'});
  await desk.getByRole('button',{name:/选择事项/}).click();
  await center(desk.locator('.tr29-calendar'));
  await capture('taxAlerts',toggle,'加入全局日历和待办','选择要显示的税务事项，保存提醒设置。关闭后保留选择。',async()=>{
    const box=await desk.locator('.tr29-calendar').boundingBox();
    return clip(2*Math.floor((box.y-6)/2),2*Math.ceil((box.height+12)/2));
  });
  if(process.env.BIIN_GUIDE_CAPTURE_TAX){
    const manifest=new URL('core.json',out);
    const {bytes,...pointer}=info.taxAlerts;
    fs.writeFileSync(new URL('taxAlerts.png',out),bytes);
    fs.writeFileSync(manifest,JSON.stringify({...JSON.parse(fs.readFileSync(manifest,'utf8')),taxAlerts:pointer},null,2)+'\n');
    return;
  }
  await btn('保存提醒设置',desk).click();
  await near('taxEvidence',btn('催票清单',desk),'催票清单','查看待补凭证与待确认进项。按需切到 AI 分析。',320);
  await near('close',page.getByRole('button',{name:/查漏补缺/}).first(),'查漏补缺','查看缺项，核对账实，准备月结。');
  await near('portalTax',text('属地电子税务局'),'属地电子税务局','先设置税务登记地，确认后打开当地税务网站。');
  await nav('工资与劳务');
  await capture('teamPay',btn('个人劳务'),'个人劳务','切换到个人劳务，区分外聘人员与本公司员工。',clip(78,226));
  await nav('固定资产');
  await capture('assets',btn('记录设备购置'),'记录设备购置','首次录入设备时，从购置业务开始。',clip(164,360));

  await nav('公司与设置');
  await capture('settingsIndex',page.getByRole('button',{name:/数据与升级.*版本/}),'数据与升级','可从这里定位版本、备份和维护操作。',async()=>{
    const nav=await page.locator('.settings-nav').boundingBox();
    return clip(Math.floor(nav.y)-8,2*Math.ceil(nav.height/2)+16);
  });
  await near('billing',text('服务点与订单'),'服务点与订单','用主账号核对收费标准和余额，可按原订单申请开票。',300);
  await near('settings',text('旧账启用'),'旧账启用','在录入第一笔业务前接续已有余额。',314);
  await near('backup',btn('导出完整备份'),'导出完整备份','核对身份并设置独立备份密码，等待后台校验。',326);
  await text('高级维护').click();
  const importButton=btn('导入片场账本');
  await center(importButton);
  await capture('filmledger',importButton,'导入片场账本','在空白工作台选择原始备份，先检查，再决定是否写入。',async()=>{
    const top=Math.floor((await page.locator('.bw-safe.bkp').boundingBox()).y)-6;
    return clip(top,2*Math.floor(((await text('迁移到新服务器').boundingBox()).y-top-4)/2));
  });
  const move=page.locator('.ws-move'),reset=page.locator('.ws-reset');
  await center(move);
  await capture('migrate',btn('搬到空白服务器'),'搬到空白服务器','换云服务商时从旧站开始。已有备份时，也可以直接选择对应的文件导入入口。',async()=>{
    const top=Math.floor((await text('迁移到新服务器').boundingBox()).y)-9;
    const block=await move.boundingBox();
    return clip(top,2*Math.ceil((block.y+block.height-top+12)/2));
  });
  await center(reset);
  await capture('reset',btn('重置工作台'),'重置工作台','先下载备份，最后一步确认重置才会清空当前工作台。',async()=>{
    const top=Math.floor((await page.locator('.fl-move').boundingBox()).y)-8;
    const block=await reset.boundingBox();
    return clip(top,2*Math.ceil((block.y+block.height-top+18)/2));
  });
  await text('高级维护').click();
  await text('版本与升级').click();
  await center(btn('检查更新'));
  await capture('updates',btn('检查更新'),'检查更新','查看当前工作台版本和可用更新。',async()=>clip(Math.round((await btn('检查更新').boundingBox()).y)-104,274));
  await text('版本与升级').click();
  await text('豆包助手').click();
  await center(btn('连接并保存'));
  await capture('ai',btn('连接并保存'),'连接并保存','使用本工作台的豆包订阅时，在这里连接。',async()=>clip(Math.round((await btn('连接并保存').boundingBox()).y)-204,322));
  await text('豆包助手').click();
  await text('企业核验与服务来源').click();
  const provider=btn('管理企查查');
  await center(provider);
  await capture('services',provider,'管理','平时看来源和余量。需要更换服务时，再点右侧的管理。',async()=>clip(Math.round((await provider.boundingBox()).y)-146,304));
  await text('企业核验与服务来源').click();
  await text('门户网站').click();
  await capture('portal',btn('预览'),'预览','发布前先检查客户将看到的内容。',clip(82,310));

  if(process.env.BIIN_GUIDE_CAPTURE_SERVICES){
    const all=new URL('core.json',out);
    const previous=JSON.parse(fs.readFileSync(all,'utf8'));
    const {bytes,...pointer}=info.services;
    fs.writeFileSync(new URL('services.png',out),bytes);
    fs.writeFileSync(all,JSON.stringify({...previous,services:pointer},null,2)+'\n');
    return;
  }
  fs.mkdirSync(out,{recursive:true});
  for(const [id,item] of Object.entries(info)){
    fs.writeFileSync(new URL(id+'.png',out),item.bytes);
    delete item.bytes;
  }
  fs.writeFileSync(new URL('core.json',out),JSON.stringify(info,null,2)+'\n');
  t.diagnostic('录制指南界面 '+Object.keys(info).length+' 张');
});
