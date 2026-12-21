import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mergeQccReport, queryQcc} from '../lib/qcc.mjs';
import {companyInput,companyQueries} from '../lib/company-queries.mjs';

const credentials = {key:'synthetic-app',secret:'synthetic-secret'};
const Name = '样例创作工作室', CreditCode = '913456789012345678';
const company = {Name, CreditCode, OperName:'虚构人员', Status:'存续', Address:'示例园区', Phone:'must be dropped'};
const risk = {VerifyResult:1,Data:{TICount:'0',TOCount:2,EXCount:'1',SXCount:'0'}};
const call = (scene, send, extra={}) => queryQcc({...credentials,keyword:Name,companyName:Name,scene,...extra},send);
const reply = Result => async () => Response.json({Status:'200',Result});

test('QCC 模糊搜索只查一次，固定 HTTPS 目的地，签名不包含其他业务数据，禁止跟随重定向', async () => {
  const requests = [];
  const result = await call('search',async (url,options) => {
    requests.push({url:new URL(url),options});
    return reply([company])();
  }, {keyword:'样例 & # 公司',host:'http://untrusted.invalid/',notes:'private',creditCode:CreditCode});
  assert.equal(requests.length,1);
  const [{url, options}] = requests;
  assert.equal(url.origin,'https://api.qichacha.com');
  assert.equal(url.pathname,'/FuzzySearch/GetList');
  assert.deepEqual(Object.fromEntries(url.searchParams),{key:credentials.key,searchKey:'样例 & # 公司'});
  assert.equal(options.redirect,'error');
  assert.equal(options.method,'GET');
  assert.ok(options.signal instanceof AbortSignal);
  const {Token, Timespan} = options.headers;
  assert.match(Timespan,/^\d{10}$/);
  assert.equal(Token,createHash('md5').update(credentials.key+Timespan+credentials.secret).digest('hex').toUpperCase());
  assert.deepEqual(result.companies,[{name:Name,creditCode:CreditCode,status:company.Status,address:company.Address,legalPerson:company.OperName}]);
  assert.doesNotMatch(JSON.stringify(result),/private|synthetic|must be dropped/);
  assert.deepEqual((await call('search',reply([]))).companies,[]);
});

test('QCC 登记查询按企业全称直查，核验时在服务端比较名称与代码，缺字段不可判为通过', async () => {
  const paths = [];
  const send = async url => {
    paths.push(new URL(url));
    return reply(company)();
  };
  const profile = await call('identity',send);
  const yes = await call('verify',send,{creditCode:CreditCode});
  assert.equal(yes.verified,true);
  assert.equal(profile.companies[0].name,Name);
  assert.equal(paths[0].pathname,'/ECIV4/GetBasicDetailsByName');
  assert.equal(paths[0].searchParams.get('keyword'),Name);
  assert.equal(paths[1].pathname,'/ECIInfoVerify/GetInfo');
  assert.equal(paths[1].searchParams.get('searchKey'),Name);
  assert.ok(!paths[1].href.includes(CreditCode));
  const changed = await call('verify',reply({...company,CreditCode:'923456789012345678'}),{creditCode:CreditCode});
  assert.equal(changed.verified,false);
  assert.deepEqual(changed.companies,[]);
  assert.equal((await call('verify',reply({Name}),{creditCode:CreditCode})).verified,null);
  await assert.rejects(call('identity',reply({...company,Name:'同名有限公司'})),{status:422});
});

test('QCC 风险明细区分零、缺项和非零，摘要不将记录数量等同于最终判定',async () => {
  let path;
  const result = await call('risk',async url=>{
    path = new URL(url);
    return reply(risk)();
  });
  assert.equal(path.pathname,'/CompanySelfRiskCount/GetInfo');
  assert.equal(path.searchParams.get('searchKey'),Name);
  assert.equal(result.taxRisk,'税收违法 0 条、欠税公告 2 条');
  assert.deepEqual(result.risks,['欠税公告 2 条','经营异常 1 条']);
  assert.ok(result.missing.includes('参保人数'));
  assert.match(result.summary,/需要复核/);
  const partial = await call('report',reply({Data:{EXCount:0,TICount:-1,TOCount:'未知',InsuredCount:'0'}}));
  assert.ok(partial.missing.includes('税收违法') && partial.missing.includes('欠税公告'));
  assert.equal(partial.taxRisk,'未提供');
  assert.equal(partial.insured,'0 人（年度未提供）');
  assert.equal(partial.risks.length,0);
  await assert.rejects(call('risk',reply({...risk,VerifyResult:0})),{status:422});
  await assert.rejects(call('risk',reply({...risk,Name:'其他企业'})),{status:422});
  await assert.rejects(call('risk',reply({Data:{UnknownCount:0}})),{status:502});
});

test('QCC 仅可并入有效期内同一主体的已授权资料，代码冲突、未通过核验或过期均不合并',async () => {
  const report = await call('report',reply({...risk,CreditCode}));
  const profile = await call('identity',reply({...company,InsuredCount:42,InsuredYear:2024}));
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
    return reply(url.includes('ECIV4') ? {...company,InsuredCount:14} : risk)();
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
