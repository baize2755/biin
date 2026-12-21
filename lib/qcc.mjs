// Server only. Product mappings and remaining acceptance checks: docs/BIIN-022-QCC.md.
import {createHash} from 'node:crypto';

// Keep existing 410 grants exact-only. The additional 886 product has its own grant.
const riskProduct = ['/RiskControl/Scan', 'searchKey', '2006 合作风险排查'];
const products = new Map([
  ['search', ['/ECIV4/GetBasicDetailsByName', 'keyword', '410 企业工商信息']],
  ['fuzzy', ['/FuzzySearch/GetList', 'searchKey', '886 企业模糊搜索']],
  ['identity', ['/CustomerDueDiligence/KYC', 'searchKey', '2003 客户身份识别']],
  ['verify', ['/EnterpriseInfo/Verify', 'searchKey', '2001 企业信息核验']],
  ['risk', riskProduct],
  ['report', riskProduct]
]);
const taxNames = {
  TaxOweNotice:'欠税公告', TaxIllegal:'税收违法', TaxAbnormal:'税务非正常户',
  TaxHurry:'税务催缴', TaxReminder:'税务催报'
};
const riskNames = {
  ...taxNames, ShiXin:'失信被执行人', ZhiXing:'被执行人', AdminPenalty:'行政处罚',
  Exception:'经营异常', ChattelMortgage:'动产抵押', Liquidation:'清算信息',
  EquityPledge:'股权出质', SeriousIllegal:'严重违法', EquityFreeze:'股权冻结',
  JudicialSale:'司法拍卖', Bankruptcy:'破产重整', Sumptuary:'限制高消费',
  EnvPunishment:'环保处罚', PublicSecurityNotice:'公安通告'
};
const absent = '未提供';
const badShape = '企查查返回的数据不完整，请核对已开通的产品和资料范围。';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}

function field(value, max = 180) {
  if (typeof value !== 'string' || value.length > max || /[\p{Cc}\p{Cf}]/u.test(value)) return '';
  return value.trim();
}

function normalizeCompany(result) {
  const candidate = field(result?.CreditCode ?? result?.UnifiedSocialCreditCode).toUpperCase();
  return {
    name:field(result?.Name ?? result?.CompanyName),
    creditCode:/^[A-Z0-9]{18}$/.test(candidate) ? candidate : '',
    status:field(result?.Status, 80),
    legalPerson:field(result?.OperName ?? result?.LegalPerson, 100),
    address:field(result?.Address ?? result?.RegAddress, 400)
  };
}

function count(value) {
  if (typeof value === 'string' && /^\d{1,12}$/.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

// Missing data, a verified zero and an undated figure have different meanings.
function insurance(data, missing) {
  const total = count(data.InsuredCount);
  if (total === undefined) {
    missing.push('参保人数');
    return absent;
  }
  // No insurance year is promised. Never borrow a date from tax credit or financial statements.
  const year = count(data.InsuredYear);
  if (year >= 1990 && year <= new Date().getUTCFullYear()) return total+' 人（'+year+' 年）';
  missing.push('参保年度');
  return total+' 人（年度未提供）';
}

function taxRating(data) {
  if (!Array.isArray(data.TaxCreditList)) return '';
  let year = 0, level = '';
  for (const record of data.TaxCreditList) {
    const y = count(record?.Year), grade = field(record?.Level,10);
    if (y > year && y >= 1990 && y <= new Date().getUTCFullYear() && /^[A-DM]$/.test(grade)) {
      year = y;
      level = grade;
    }
  }
  return level ? '最近返回的纳税信用等级为 '+year+' 年 '+level+' 级。' : '';
}

function riskSummary(report) {
  const {name, status} = report.companies[0];
  const categories = report.risks.length;
  return name + (status ? '的登记状态为'+status : '') +
    (categories ? '，有 '+categories+' 类记录需要复核。' : '，此次未返回可列出的非零风险条目。') +
    '参保人数'+(report.insured === absent ? '未提供' : '为 '+report.insured)+'。' +
    '税务记录'+(report.taxRisk === absent ? '未提供' : '包括'+report.taxRisk)+'。' +
    (report.taxRating || '') + '风险统计仅覆盖返回项目，不能据此认定无风险。';
}

function readRisk(base, data) {
  const tax = [];
  for (const [key,label] of Object.entries(riskNames)) {
    // DataList can be limited to the first three. Do not use its length as a total.
    const value = count(data[key]?.TotalCount);
    if (value === undefined || (value === 0 && data[key]?.DataList?.length)) {
      base.missing.push(label);
      continue;
    }
    let item = label+' '+value+' 条';
    if (key === 'TaxOweNotice' && value > 0) {
      const amount = field(data[key].TotalAmount,32);
      if (/^\d{1,16}(?:\.\d{1,8})?$/.test(amount)) item += '（累计新发生欠税 '+amount+' 万元）';
    }
    if (Object.hasOwn(taxNames,key)) tax.push(item);
    if (value > 0) base.risks.push(item);
  }
  base.taxRisk = tax.join('、') || absent;
  base.taxRating = taxRating(data);
  const [company] = base.companies;
  if (!company.status || !company.creditCode) base.missing.push('完整工商资料');
  base.summary = riskSummary(base);
  return base;
}

const pageLimit = 2147483647;
const fuzzySize = 5;

export function fuzzyPageIndex(value = 1) {
  if (!Number.isSafeInteger(value) || value < 1 || value > pageLimit) fail('请核对企业搜索页码。');
  return value;
}

function fuzzyCandidate(item) {
  if (!isObject(item)) fail(badShape,502);
  const name = field(item.Name,1000);
  if (!name) fail(badShape,502);
  const identifier = field(item.CreditCode,50).toUpperCase();
  // A business registration number must never be used as a mainland credit code.
  const creditCode = /^[0-9A-HJ-NPQRTUWXY]{18}$/.test(identifier) ? identifier : '';
  const businessRegistrationNo = identifier.length !== 18 && /^\d{8}(?:-\d{3}(?:-\d{2}-\d{2}-[A-Z0-9])?)?$/.test(identifier)
    ? identifier : '';
  return {name, creditCode, businessRegistrationNo, registrationNo:field(item.No,200),
    startDate:field(item.StartDate,50), status:field(item.Status,100),
    legalPerson:field(item.OperName,1000), address:field(item.Address,1000)};
}

function readCandidates(base, payload, pageIndex) {
  const items = payload.Status === '201' ? [] : payload.Result;
  if (!Array.isArray(items) || items.length > fuzzySize) fail(badShape,502);
  // Some no-match responses contain a zeroed Paging object. They carry no rows
  // or reliable totals. Retain the requested page so the caller can return.
  const paging = payload.Status === '201' ? {} : (payload.Paging ?? {});
  if (!isObject(paging)) fail(badShape,502);
  const size = paging.PageSize == null ? fuzzySize : count(paging.PageSize);
  const total = paging.TotalRecords == null ? null : count(paging.TotalRecords);
  // Never cache results returned for a different page under the requested key.
  if ((paging.PageIndex != null && count(paging.PageIndex) !== pageIndex) ||
      !size || size > fuzzySize || items.length > size || total === undefined || total > pageLimit) fail(badShape,502);
  const companies = items.map(fuzzyCandidate);
  const hasNext = pageIndex < pageLimit && items.length > 0 &&
    (total === null ? items.length === size : pageIndex * size < total);
  const summary = companies.length ? '请核对候选企业的全称、登记资料和地址。选用前请确认是同一家企业。'
    : '本页没有匹配企业，请核对关键词。';
  return {...base, summary, companies, pageIndex, pageSize:size, totalRecords:total, hasNext};
}

function readProduct(scene, source, payload, subject, code, pageIndex) {
  const result = payload.Result;
  const empty = payload.Status === '201';
  const base = {scene, source:'企查查 · '+source, asOf:new Date().toISOString(), companies:[],
    summary:'', insured:absent, taxRisk:absent, risks:[], missing:[]};
  if (scene === 'fuzzy') return readCandidates(base,payload,pageIndex);
  if (empty || (scene !== 'search' && [0,'0'].includes(result?.VerifyResult))) {
    base.summary = '未查到该企业的可用数据，请核对登记全称及接口覆盖范围。不能据此认定核验通过或没有风险。';
    if (scene === 'verify') base.verified = null;
    base.missing.push('企业资料');
    return base;
  }
  if (!isObject(result) || (scene !== 'search' && ![1,'1'].includes(result.VerifyResult))) fail(badShape,502);
  const data = scene === 'search' ? result : result.Data;
  if (!isObject(data)) fail(badShape,502);
  const row = normalizeCompany(data);
  if (!row.name) fail(badShape,502);
  if (scene === 'verify') {
    if (row.name !== subject || (row.creditCode && row.creditCode !== code)) {
      return {...base,verified:false,summary:'企业全称或统一社会信用代码不一致。请核对合同、发票抬头和营业执照后再继续。'};
    }
    base.verified = row.creditCode ? true : null;
    base.summary = base.verified ? '企业全称与统一社会信用代码两项一致，请另行核对登记状态。' : '未取得统一社会信用代码，无法完成两项核验。';
  } else {
    if (row.name !== subject) fail('返回的登记名称与输入不符，请核对企业全称。未采用本次结果。',422);
    base.summary = '查到'+row.name+'的工商资料。'+(row.status ? '登记状态为'+row.status+'。' : '');
  }
  base.companies.push(row);
  if (scene !== 'search') base.insured = insurance(data,base.missing);
  if (scene === 'risk' || scene === 'report') return readRisk(base,data);
  if (!row.creditCode) base.missing.push('统一社会信用代码');
  if (!row.status) base.missing.push('登记状态');
  if (scene === 'identity') {
    const items = [];
    for (const [key,label] of Object.entries({PartnerList:'登记股东',ActualControllerList:'实际控制人',
      BeneficiaryList:'受益所有人',ChangeList:'登记变更',BranchList:'分支机构'})) {
      const list = data[key];
      if (Array.isArray(list) && list.length > 0) items.push(label+' '+list.length+' 条');
    }
    if (items.length) base.summary += '本次返回'+items.join('、')+'，部分列表有条数上限。';
    base.summary += taxRating(data)+'经办人的签约授权仍需另行核对。';
  }
  return base;
}

// The caller scopes cached profiles to the same service credential and member.
// Do not mutate the underlying risk result shared between risk/report views.
export function mergeQccReport(report, profile) {
  if (report?.scene !== 'report' || !['identity','verify'].includes(profile?.scene) ||
      (profile.scene === 'verify' && profile.verified !== true) ||
      report.companies?.length !== 1 || profile.companies?.length !== 1) return report;
  const age = Date.now() - Date.parse(profile.asOf);
  if (!Number.isFinite(age) || age < 0 || age >= 86_400_000) return report;
  const a = report.companies[0], b = profile.companies[0];
  if (!a || !b || !a.name || !b.name) return report;
  const match = a.name === b.name && (!a.creditCode || !b.creditCode || a.creditCode === b.creditCode);
  if (!match) return report;
  const row = {...a};
  for (const key of ['creditCode','status','address','legalPerson']) {
    if (!row[key]) row[key] = b[key] || '';
  }
  const insured = report.insured === absent && profile.insured ? profile.insured : report.insured;
  const missing = report.missing.filter(label =>
    !(label === '完整工商资料' && row.creditCode && row.status) &&
    !(label === '参保人数' && insured !== absent));
  if (insured !== report.insured && profile.missing?.includes('参保年度')) missing.push('参保年度');
  if (insured === report.insured && Object.keys(row).every(key => row[key] === a[key])) return report;
  const enriched = {...report, companies:[row], missing, insured,
    source:report.source+'，并复用'+profile.source+'（'+profile.asOf+' 查询）'};
  enriched.summary = riskSummary(enriched);
  return enriched;
}

async function readResponse(response) {
  const maxBytes = 4 * 1024 * 1024;
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw Error();
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw Error();
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
}

export async function queryQcc({key,secret,scene,keyword,creditCode,companyName,pageIndex}, fetchImpl = fetch) {
  const product = products.get(scene);
  if (!product) fail('不支持该企业查询用途。');
  const fuzzy = scene === 'fuzzy';
  const subject = field(scene === 'search' || fuzzy ? keyword : companyName || keyword, 160);
  if (subject.length < 2) fail(fuzzy ? '请填写至少两个字的企业搜索关键词。' : '请填写企业登记全称。');
  const code = field(creditCode).toUpperCase();
  if (scene === 'verify' && !/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(code)) fail('核验须填写 18 位统一社会信用代码。');
  if (![key,secret].every(s => typeof s === 'string' && /^[!-~]{6,512}$/.test(s))) fail('请核对企查查应用凭据。');

  const [path, parameter, source] = product;
  const url = new URL(path,'https://api.qichacha.com');
  url.searchParams.set('key',key);
  url.searchParams.set(parameter,subject);
  if (fuzzy) {
    pageIndex = fuzzyPageIndex(pageIndex);
    url.searchParams.set('pageIndex',String(pageIndex));
  }
  const Timespan = String(Math.floor(Date.now()/1000));
  const Token = createHash('md5').update(key+Timespan+secret).digest('hex').toUpperCase();
  let payload;
  try {
    const response = await fetchImpl(url.href,{method:'GET',headers:{Accept:'application/json',Timespan,Token},
      signal:AbortSignal.timeout(8500),redirect:'error',cache:'no-store'});
    payload = await readResponse(response);
  } catch {
    // URL includes the AppKey. Never pass through the upstream error, URL or body.
    fail('企查查查询未完成，请先查看服务商调用记录，再决定是否重试。',502);
  }
  // A successful HTTP status is not a successful business query. Preserve only
  // fixed, actionable messages. Never expose the provider response or credentials.
  const status = payload?.Status;
  if (status !== '200' && status !== '201') {
    if (['109','116','122'].includes(status)) fail('企查查触发调用量或并发限制，请先核对余量。',429);
    if (status === '107') fail('企查查鉴权未通过，请核对应用凭据、服务器时间和 IP 白名单。',422);
    if (status === '121') fail('该数据不允许跨境传输。请停止调用并核对服务部署地区。',422);
    if (['111','214','123'].includes(status)) fail('请核对企查查企业认证及本项接口的开通权限。',422);
    if (status === '223') fail('企业名称不够明确，请核对登记全称。',422);
    if (status === '110') fail('企查查提示连续查询异常，请等待两小时后再评估是否重试。',429);
    fail('企查查未返回可用结果，请核对查询条件、产品授权及余量。',422);
  }
  const result = readProduct(scene,source,payload,subject,code,pageIndex);
  const fields = result.companies.flatMap(row => Object.values(row));
  if ([key,secret,Token].some(s => fields.some(value => value.includes(s)))) fail(badShape,502);
  return result;
}
