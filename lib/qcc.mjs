// Server only. Product mappings and remaining acceptance checks: docs/BIIN-022-QCC.md.
import {createHash} from 'node:crypto';

const riskProduct = ['/CompanySelfRiskCount/GetInfo', 'searchKey', '企业自身风险统计'];
const products = new Map([
  ['search', ['/FuzzySearch/GetList', 'searchKey', '企业模糊搜索']],
  ['identity', ['/ECIV4/GetBasicDetailsByName', 'keyword', '工商登记资料']],
  ['verify', ['/ECIInfoVerify/GetInfo', 'searchKey', '工商照面核对']],
  ['risk', riskProduct],
  ['report', riskProduct]
]);
const riskNames = {
  TICount:'税收违法', TOCount:'欠税公告', SXCount:'失信被执行', ZXCount:'被执行人',
  EXCount:'经营异常', SVCount:'严重违法', APCount:'行政处罚', STCount:'限制消费',
  BRYCount:'破产重整', JUDCount:'裁判文书', LACount:'立案', CSACount:'开庭公告',
  JSCount:'司法拍卖', ASCount:'股权冻结', PLECount:'股权出质', MLECount:'动产抵押',
  DWCount:'对外担保', EPCount:'环保处罚', ELQCount:'注销备案', SCCount:'简易注销',
  CTACount:'法院公告', LMCount:'土地抵押', DLNCount:'送达公告', PNCount:'公示催告',
  WGCount:'违规处理', STPCount:'股权质押', ENCCount:'终本案件', INECount:'询价评估结果',
  LOCount:'限制出境'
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
  const total = count(data.InsuredCount ?? data.InsuredNumber ?? data.InsuredPersonCount ?? data.InsuredPeopleNum);
  if (total === undefined) {
    missing.push('参保人数');
    return absent;
  }
  const year = count(data.InsuredYear ?? data.InsuredCountYear);
  if (year >= 1990 && year <= new Date().getUTCFullYear()) return total+' 人（'+year+' 年）';
  missing.push('参保年度');
  return total+' 人（年度未提供）';
}

function riskSummary(report) {
  const {name, status} = report.companies[0];
  const categories = report.risks.length;
  return name + (status ? '的登记状态为'+status : '') +
    (categories ? '，有 '+categories+' 类记录需要复核。' : '，此次未返回可列出的非零风险条目。') +
    '参保人数'+(report.insured === absent ? '未提供' : '为 '+report.insured)+'。' +
    '税务记录'+(report.taxRisk === absent ? '未提供' : '包括'+report.taxRisk)+'。' +
    '风险统计仅覆盖返回项目，不能据此认定无风险。';
}

function readRisk(base, result, subject) {
  if (String(result.VerifyResult) === '0') fail('未能定位风险查询主体，请核对企业全称和接口适用范围。', 422);
  if (!isObject(result.Data)) fail(badShape, 502);
  const data = result.Data;
  const company = normalizeCompany({...result,...data});
  if (company.name && company.name !== subject) fail('风险结果与查询主体不匹配，请核对企业全称。', 422);
  // The risk service may only return counts. Use the requested subject for display,
  // never treat the caller's submitted credit code as provider evidence.
  if (!company.name) company.name = subject;
  base.companies.push(company);
  const tax = [];
  let dimensions = 0;
  for (const [key, label] of Object.entries(riskNames)) {
    const value = count(data[key]);
    const isTax = key === 'TICount' || key === 'TOCount';
    if (value === undefined) {
      if (isTax) base.missing.push(label);
      continue;
    }
    dimensions++;
    const item = label+' '+value+' 条';
    if (isTax) tax.push(item);
    if (value > 0) base.risks.push(item);
  }
  if (!dimensions) fail(badShape, 502);
  base.taxRisk = tax.join('、') || absent;
  base.insured = insurance(data, base.missing);
  if (!company.status || !company.creditCode) base.missing.push('完整工商资料');
  base.summary = riskSummary(base);
  return base;
}

function readProduct(scene, source, result, subject, code) {
  const base = {scene, source:'企查查 · '+source, asOf:new Date().toISOString(), companies:[],
    summary:'', insured:absent, taxRisk:absent, risks:[], missing:[]};
  if (scene === 'search') {
    if (!Array.isArray(result)) fail(badShape, 502);
    base.companies = result.map(normalizeCompany).filter(row => row.name).slice(0,20);
    if (result.length && !base.companies.length) fail(badShape, 502);
    base.summary = base.companies.length ? '请从候选企业中核对全称及信用代码，模糊匹配仅供选择。' : '未找到匹配的企业。';
    return base;
  }
  if (!isObject(result)) fail(badShape, 502);
  if (scene === 'risk' || scene === 'report') return readRisk(base, result, subject);
  const data = isObject(result.Data) ? {...result,...result.Data} : result;
  const row = normalizeCompany(data);
  if (!row.name) fail(badShape, 502);
  if (scene === 'verify') {
    if (String(result.VerifyResult) === '0' || row.name !== subject || (row.creditCode && row.creditCode !== code)) {
      return {...base,verified:false,summary:'企业全称或统一社会信用代码不一致。请核对合同、发票抬头和营业执照后再继续。'};
    }
    base.verified = row.creditCode ? true : null;
    base.summary = base.verified ? '企业全称与统一社会信用代码两项一致，请另行核对登记状态。' : '未取得统一社会信用代码，无法完成两项核验。';
  } else {
    if (row.name !== subject) fail('登记名称与查询全称不符，请先核对企业。', 422);
    base.summary = '查到'+row.name+'的工商资料。'+(row.status ? '登记状态为'+row.status+'。' : '');
  }
  if (!row.creditCode) base.missing.push('统一社会信用代码');
  if (!row.status) base.missing.push('登记状态');
  base.companies.push(row);
  base.insured = insurance(data,base.missing);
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
  const match = a.creditCode && b.creditCode ? a.creditCode === b.creditCode : a.name === b.name;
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
  const enriched = {...report, companies:[row], missing, insured,
    source:report.source+'，并复用'+profile.source+'（'+profile.asOf+' 查询）'};
  enriched.summary = riskSummary(enriched);
  return enriched;
}

async function readResponse(response) {
  const maxBytes = 512 * 1024;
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

export async function queryQcc({key,secret,scene,keyword,creditCode,companyName}, fetchImpl = fetch) {
  const product = products.get(scene);
  if (!product) fail('不支持该企业查询用途。');
  const subject = field(scene === 'search' ? keyword : companyName || keyword, 160);
  if (subject.length < 2) fail('请填写企业关键词或全称。');
  const code = field(creditCode).toUpperCase();
  if (scene === 'verify' && !/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(code)) fail('核验须填写 18 位统一社会信用代码。');
  if (![key,secret].every(s => typeof s === 'string' && /^[!-~]{6,512}$/.test(s))) fail('请核对企查查应用凭据。');

  const [path, parameter, source] = product;
  const url = new URL(path,'https://api.qichacha.com');
  url.searchParams.set('key',key);
  url.searchParams.set(parameter,subject);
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
  if (String(payload?.Status) !== '200') fail('企查查未返回可用结果，请核对查询条件、产品授权及余量。',422);
  const result = readProduct(scene,source,payload.Result,subject,code);
  const fields = result.companies.flatMap(row => Object.values(row));
  if ([key,secret,Token].some(s => fields.some(value => value.includes(s)))) fail(badShape,502);
  return result;
}
