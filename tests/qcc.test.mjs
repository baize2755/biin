import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mergeQccReport, queryQcc} from '../lib/qcc.mjs';
import {companyInput,companyQueries} from '../lib/company-queries.mjs';

const credentials = {key:'synthetic-app',secret:'synthetic-secret'};
const Name = '样例创作工作室', CreditCode = '913456789012345678';
const company = {Name, CreditCode, OperName:'虚构人员', Status:'存续', Address:'示例园区', Phone:'must be dropped'};
const wrapped = Data => ({VerifyResult:1,Data});
const risk = wrapped({Name,TaxIllegal:{TotalCount:'0'},TaxOweNotice:{TotalCount:2},
  Exception:{TotalCount:'1'},ShiXin:{TotalCount:'0'}});
const call = (scene, send, extra={}) => queryQcc({...credentials,keyword:Name,companyName:Name,scene,...extra},send);
const reply = Result => async () => Response.json({Status:'200',Result});

test('QCC 410 只按全称查一次，固定 HTTPS 目的地，签名不包含其他业务数据，禁止跟随重定向', async () => {
  const requests = [];
  const result = await call('search',async (url,options) => {
    requests.push({url:new URL(url),options});
    return reply({...company,Name:'样例 & # 公司'})();
  }, {keyword:'样例 & # 公司',host:'http://untrusted.invalid/',notes:'private',creditCode:CreditCode});
  assert.equal(requests.length,1);
  const [{url, options}] = requests;
  assert.equal(url.origin,'https://api.qichacha.com');
  assert.equal(url.pathname,'/ECIV4/GetBasicDetailsByName');
  assert.deepEqual(Object.fromEntries(url.searchParams),{key:credentials.key,keyword:'样例 & # 公司'});
  assert.equal(options.redirect,'error');
  assert.equal(options.method,'GET');
  assert.ok(options.signal instanceof AbortSignal);
  const {Token, Timespan} = options.headers;
  assert.match(Timespan,/^\d{10}$/);
  assert.equal(Token,createHash('md5').update(credentials.key+Timespan+credentials.secret).digest('hex').toUpperCase());
  assert.deepEqual(result.companies,[{name:'样例 & # 公司',creditCode:CreditCode,status:company.Status,address:company.Address,legalPerson:company.OperName}]);
  assert.doesNotMatch(JSON.stringify(result),/private|synthetic|must be dropped/);
  await assert.rejects(call('search',reply([company])),{status:502});
  await assert.rejects(call('search',reply({...company,Name:'近似企业'})),{status:422});
  assert.equal((await call('search',reply(company))).insured,'未提供');
});

test('QCC 登记查询按企业全称直查，核验时在服务端比较名称与代码，缺字段不可判为通过', async () => {
  const paths = [];
  const send = async url => {
    paths.push(new URL(url));
    return reply(wrapped(company))();
  };
  const profile = await call('identity',send);
  const yes = await call('verify',send,{creditCode:CreditCode});
  assert.equal(yes.verified,true);
  assert.equal(profile.companies[0].name,Name);
  assert.equal(paths[0].pathname,'/CustomerDueDiligence/KYC');
  assert.equal(paths[0].searchParams.get('searchKey'),Name);
  assert.equal(paths[1].pathname,'/EnterpriseInfo/Verify');
  assert.equal(paths[1].searchParams.get('searchKey'),Name);
  assert.ok(!paths[1].href.includes(CreditCode));
  const changed = await call('verify',reply(wrapped({...company,CreditCode:'923456789012345678'})),{creditCode:CreditCode});
  assert.equal(changed.verified,false);
  assert.deepEqual(changed.companies,[]);
  assert.equal((await call('verify',reply(wrapped({Name})),{creditCode:CreditCode})).verified,null);
  await assert.rejects(call('identity',reply(wrapped({...company,Name:'同名有限公司'}))),{status:422});
});

test('QCC 风险明细区分零、缺项和非零，摘要不将记录数量等同于最终判定',async () => {
  let path;
  const result = await call('risk',async url=>{
    path = new URL(url);
    return reply(risk)();
  });
  assert.equal(path.pathname,'/RiskControl/Scan');
  assert.equal(path.searchParams.get('searchKey'),Name);
  assert.equal(result.taxRisk,'欠税公告 2 条、税收违法 0 条');
  assert.deepEqual(result.risks,['欠税公告 2 条','经营异常 1 条']);
  assert.ok(result.missing.includes('参保人数'));
  assert.match(result.summary,/需要复核/);
  const partial = await call('report',reply(wrapped({Name,Exception:{TotalCount:0},TaxIllegal:{TotalCount:-1},TaxOweNotice:{TotalCount:'未知'},InsuredCount:'0'})));
  assert.ok(partial.missing.includes('税收违法') && partial.missing.includes('欠税公告'));
  assert.equal(partial.taxRisk,'未提供');
  assert.equal(partial.insured,'0 人（年度未提供）');
  assert.equal(partial.risks.length,0);
  assert.deepEqual((await call('risk',reply({...risk,VerifyResult:0}))).companies,[]);
  await assert.rejects(call('risk',reply(wrapped({...risk.Data,Name:'其他企业'}))),{status:422});
  await assert.rejects(call('risk',reply({Data:{UnknownCount:0}})),{status:502});
});

test('QCC 仅可并入有效期内同一主体的已授权资料，代码冲突、未通过核验或过期均不合并',async () => {
  const report = await call('report',reply(wrapped({...risk.Data,CreditCode})));
  const profile = await call('identity',reply(wrapped({...company,InsuredCount:42,InsuredYear:2024})));
  const combined = mergeQccReport(report,profile);
  assert.match(combined.summary,/42 人（2024 年）/);
  assert.equal(combined.companies[0].status,'存续');
  assert.equal(report.insured,'未提供');
  assert.ok(!combined.missing.includes('参保人数'));
  assert.ok(!combined.missing.includes('完整工商资料'));
  assert.match(combined.source,/复用/);
  for (const changes of [
    {companies:[{name:Name,creditCode:'923456789012345678'}]},
    {companies:[{name:'同名企业',creditCode:''}]},
    {scene:'verify',verified:false}, {scene:'search'},
    {asOf:'2000-01-01T00:00:00Z'},{asOf:'3000-01-01T00:00:00Z'}
  ]) assert.strictEqual(mergeQccReport(report,{...profile,...changes}),report);
});

test('QCC 综合调查先查风险时可复用同主体统计和工商缓存，换成员或无工商授权不合并',async () => {
  let calls = 0, reserved = 0;
  const lookup = companyQueries(input=>queryQcc(input,async url=>{
    calls++;
    return reply(url.includes('/KYC') ? wrapped({...company,InsuredCount:14}) : risk)();
  }));
  const request = (scene,scope='A',allowProfile=true) => lookup({
    input:companyInput({keyword:Name,scene,confirmed:true}),scope,credentials,allowProfile,reserve:()=>reserved++
  });
  const [first,second] = await Promise.all([request('risk'),request('report')]);
  assert.equal(calls,1);
  assert.equal(first.scene,'risk');
  assert.equal(second.scene,'report');
  assert.equal(second.insured,'未提供');
  await request('identity');
  assert.match((await request('report')).insured,/14 人/);
  assert.equal((await request('report','A',false)).insured,'未提供');
  assert.equal((await request('risk')).insured,'未提供');
  assert.equal(calls,2);
  assert.equal((await request('report','B')).insured,'未提供');
  assert.equal(calls,3);
  assert.equal(reserved,3);
});

test('QCC 未授权路径、格式错误、失效凭证不能发请求，异常不重试、不回显原文或密钥',async () => {
  let calls = 0;
  const broken = async url => {
    calls++;
    throw Error(url+credentials.secret);
  };
  for (const [scene,input] of [['verify',{}],['search',{keyword:'甲'}],['__proto__',{}],
    ['constructor',{}],['https://untrusted.invalid/',{}],['risk',{secret:''}]]) {
    await assert.rejects(call(scene,broken,input),{status:400});
  }
  assert.equal(calls,0);
  await assert.rejects(call('report',broken),error=>error.status===502 && !/synthetic|https:/.test(error.message));
  assert.equal(calls,1);
  for (const response of [
    Response.json({Status:'500',Message:credentials.key}),
    Response.json({Status:'200',Result:[{Name:credentials.secret}]}),
    new Response(credentials.secret,{status:429}),
    new Response(' '.repeat(524289)),new Response('bad json')
  ]) await assert.rejects(call('search',async()=>response),error=>![credentials.key,credentials.secret].some(t=>error.message.includes(t)));
});

test('QCC 2006 取总数和万元金额，不将前三条当总数，五项税务与参保分别核实',async () => {
  const data = {...company,InsuredCount:'81',TaxCreditList:[{Year:'2023',Level:'B'},{Year:'2025',Level:'A'}],
    TaxOweNotice:{TotalCount:'12',TotalAmount:'51.96',DataList:[{Id:'private'}]},
    TaxIllegal:{TotalCount:'0'},TaxAbnormal:{TotalCount:'1'},TaxHurry:{TotalCount:'2'},TaxReminder:{TotalCount:'3'},
    ZhiXing:{TotalCount:'525',DataList:[{Id:'hidden'}]},Liquidation:{TotalCount:'0',DataList:[{}]}};
  const r = await call('report',reply(wrapped(data)));
  assert.equal(r.insured,'81 人（年度未提供）');
  assert.match(r.taxRisk,/欠税公告 12 条（累计新发生欠税 51.96 万元）、税收违法 0 条、税务非正常户 1 条、税务催缴 2 条、税务催报 3 条/);
  assert.ok(r.missing.includes('清算信息'));
  assert.match(r.summary,/2025 年 A 级/);
  assert.ok(r.risks.includes('被执行人 525 条'));
  assert.doesNotMatch(JSON.stringify(r),/private|hidden|must be dropped/);
});

test('QCC 2003 只展示尽调摘要，2001 不将查到主体视为代码相符',async () => {
  const data={...company,InsuredCount:'7',PartnerList:[{Name:'private'}],ActualControllerList:[{Name:'hidden'}],
    TaxCreditList:[{Year:'2023',Level:'M'}],ContactInfo:{Phone:'hidden'}};
  const r=await call('identity',reply(wrapped(data)));
  assert.match(r.summary,/登记股东 1 条、实际控制人 1 条/);
  assert.match(r.summary,/2023 年 M 级/);
  assert.doesNotMatch(JSON.stringify(r),/hidden|private|must be dropped/);
  assert.equal((await call('verify',reply(wrapped({...data,CreditCode:'masked'})),{creditCode:CreditCode})).verified,null);
  assert.equal((await call('verify',reply({VerifyResult:0,Data:data}),{creditCode:CreditCode})).verified,null);
  await assert.rejects(call('verify',reply(data),{creditCode:CreditCode}),{status:502});
});

test('QCC 201 空结果复用，不重试、不自动追加接口，鉴权、限流和跨境拒绝不透传原文',async () => {
  let count=0;
  const lookup=companyQueries(req=>queryQcc(req,async()=>{
    count++;
    return Response.json({Status:'201',Message:credentials.secret,Result:null});
  }));
  for (const scene of ['report','risk']) {
    const r=await lookup({input:companyInput({scene,keyword:Name,confirmed:true}),scope:'A',credentials});
    assert.deepEqual(r.companies,[]);
    assert.match(r.summary,/未查到/);
    assert.ok(!r.summary.includes(credentials.secret));
  }
  assert.equal(count,1);
  for (const [Status,http] of [['107',422],['111',422],['109',429],['116',429],['122',429],['121',422],[200,422]]){
    await assert.rejects(call('search',async()=>Response.json({Status,Message:credentials.key,Result:company})),
      e=>e.status===http && !e.message.includes(credentials.key));
  }
});

const fuzzyRow = {...company,StartDate:'2024-01-30',No:'00102030',KeyNo:'never-return-id'};
const fuzzyFive = Array.from({length:5},(_,i)=>({...fuzzyRow,Name:'示例企业'+(i+1)}));
const fuzzyReply = (Result,Paging,Status='200') => async()=>Response.json({Status,Result,Paging,OrderNumber:'private-order'});

test('QCC 886 独立关键词查询，按页请求，允许候选名与关键词不同，限定可用字段',async()=>{
  const urls=[];
  const keyword='试验 & # 品牌';
  const r=await call('fuzzy',async (url,opts)=>{
    urls.push(new URL(url));
    assert.equal(opts.method,'GET');
    assert.equal(opts.redirect,'error');
    return fuzzyReply([fuzzyRow,{...company,Name:'示例第二企业',CreditCode:'01234567',No:'00119'}],
      {PageSize:5,PageIndex:1,TotalRecords:2})();
  },{keyword,creditCode:CreditCode,companyName:'不发送此字段',notes:'private'});
  assert.equal(urls.length,1);
  assert.equal(urls[0].origin,'https://api.qichacha.com');
  assert.equal(urls[0].pathname,'/FuzzySearch/GetList');
  assert.deepEqual(Object.fromEntries(urls[0].searchParams),{key:credentials.key,searchKey:keyword,pageIndex:'1'});
  assert.equal(r.source,'企查查 · 886 企业模糊搜索');
  assert.equal(r.companies[0].name,Name);
  assert.equal(r.companies[0].startDate,'2024-01-30');
  assert.equal(r.companies[0].registrationNo,'00102030');
  assert.equal(r.companies[0].creditCode,CreditCode);
  assert.equal(r.companies[1].businessRegistrationNo,'01234567');
  assert.equal(r.companies[1].creditCode,'');
  assert.equal(r.hasNext,false);
  assert.equal(r.verified,undefined);
  assert.doesNotMatch(JSON.stringify(r),/never-return-id|must be dropped|private-order|synthetic/);
});

test('QCC 886 有分页、无分页和无结果都只请求当页，不自动重试或选定',async()=>{
  const first=await call('fuzzy',fuzzyReply(fuzzyFive,{PageIndex:1,TotalRecords:6,PageSize:5}));
  assert.deepEqual([first.pageIndex,first.pageSize,first.totalRecords,first.hasNext],[1,5,6,true]);
  const last=await call('fuzzy',async url=>{
    assert.equal(new URL(url).searchParams.get('pageIndex'),'2');
    return fuzzyReply([company],{PageIndex:2,TotalRecords:6,PageSize:5})();
  },{pageIndex:2});
  assert.deepEqual([last.pageIndex,last.hasNext],[2,false]);
  const unknown=await call('fuzzy',fuzzyReply(fuzzyFive));
  assert.equal(unknown.totalRecords,null);
  assert.equal(unknown.hasNext,true);
  assert.equal((await call('fuzzy',fuzzyReply([company]))).hasNext,false);
  for (const send of [fuzzyReply([]),fuzzyReply(null,null,'201'),fuzzyReply(null,{PageSize:0,PageIndex:0},'201'),fuzzyReply([],{TotalRecords:0})]) {
    const empty=await call('fuzzy',send);
    assert.equal(empty.hasNext,false);
    assert.deepEqual(empty.companies,[]);
  }
});

test('QCC 886 拒绝错误页码、过多条目、跨页或异常结构，不消耗无效请求额度',async()=>{
  const raw={scene:'fuzzy',keyword:'样例',confirmed:true};
  const unused=()=>assert.fail('不应调用服务商');
  for(const pageIndex of [0,-1,1.2,'2',null,2147483648,Number.NaN]){
    assert.throws(()=>companyInput({...raw,pageIndex}),{status:400});
    await assert.rejects(call('fuzzy',unused,{pageIndex}),{status:400});
  }
  for(const extra of [{confirmed:false},{keyword:'甲'},{keyword:'\n'},{keyword:'甲\n乙'}]){
    assert.throws(()=>companyInput({...raw,...extra}),{status:400});
  }
  const safe=companyInput({...raw,contact:'不发送',companyName:Name,creditCode:CreditCode});
  assert.deepEqual(safe,{...raw,pageIndex:1});
  for(const send of [fuzzyReply([company],{PageIndex:2}),fuzzyReply([company],{TotalRecords:-1}),
    fuzzyReply([company],{PageSize:8}),fuzzyReply([company,...fuzzyFive]),fuzzyReply({Data:fuzzyFive}),
    fuzzyReply([{Name:''}]),fuzzyReply([{Name:credentials.secret}])]) {
    await assert.rejects(call('fuzzy',send),e=>e.status===502&&!e.message.includes(credentials.secret));
  }
});

test('QCC 886 同一页并发复用，换页、换词、换授权或切换 410 不串缓存',async()=>{
  const calls=[];
  let now=0;
  const lookup=companyQueries(async input=>{
    calls.push([input.scene,input.keyword,input.pageIndex]);
    return {companies:[{name:input.scene+input.keyword+input.pageIndex}]};
  },()=>now);
  const ask=(pageIndex,scope='甲',keyword=Name,scene='fuzzy')=>lookup({
    input:companyInput({scene,keyword,confirmed:true,pageIndex}),scope,credentials});
  await Promise.all([ask(),ask(1),ask(2)]);
  assert.equal(calls.length,2);
  assert.equal((await ask(1)).cached,true);
  assert.notEqual((await ask(1)).companies[0].name,(await ask(2)).companies[0].name);
  await ask(1,'甲','替换词');
  await ask(1,'乙');
  await ask(1,'甲',Name,'search');
  assert.equal(calls.length,5);
  now+=86400001;
  assert.equal((await ask(1)).cached,false);
  assert.equal(calls.length,6);
});
