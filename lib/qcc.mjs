// Server only. Product mappings and remaining acceptance checks: docs/BIIN-022-QCC.md.
import {createHash} from 'node:crypto';

// Keep existing 410 grants exact-only. The additional 886 product has its own grant.
const riskProduct = ['/RiskControl/Scan', 'searchKey', '合作风险排查'];
const products = new Map([
  ['search', ['/ECIV4/GetBasicDetailsByName', 'keyword', '企业工商信息']],
  ['fuzzy', ['/FuzzySearch/GetList', 'searchKey', '企业模糊搜索']],
  ['identity', ['/CustomerDueDiligence/KYC', 'searchKey', '客户身份识别']],
  ['verify', ['/EnterpriseInfo/Verify', 'searchKey', '企业信息核验']],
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
  const candidate = field(pick(result,'CreditCode','UnifiedSocialCreditCode')).toUpperCase();
  return {
    name:field(pick(result,'Name','CompanyName')),
    creditCode:/^[A-Z0-9]{18}$/.test(candidate) ? candidate : '',
    status:field(pick(result,'Status','RegStatus'), 80),
    legalPerson:field(pick(result,'OperName','LegalPerson'), 100),
    address:field(pick(result,'Address','RegAddress'), 400)
  };
}

function count(value) {
  if (typeof value === 'string' && /^\d{1,12}$/.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

// Missing data, a verified zero and an undated figure have different meanings.
function insurance(data, missing) {
  const raw = pick(data,'InsuredCount');
  const total = count(typeof raw === 'string' ? raw.trim().replace(/\s*人$/,'') : raw);
  if (total === undefined) {
    missing.push('参保人数');
    return absent;
  }
  // No insurance year is promised. Never borrow a date from tax credit or financial statements.
  const year = count(pick(data,'InsuredYear'));
  if (year >= 1990 && year <= new Date().getUTCFullYear()) return total+' 人（'+year+' 年）';
  missing.push('参保年度');
  return total+' 人（年度未提供）';
}

// Only inspect named paths belonging to this subject. Do not recursively search
// the response: a branch, shareholder, bank or investment may have the same keys.
function pick(row, ...keys) {
  if (!isObject(row)) return;
  for (const key of keys) {
    for (const alias of [key, key[0].toLowerCase()+key.slice(1),
      key.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase(), key.toLowerCase()]) {
      if (Object.hasOwn(row,alias) && row[alias] != null) return row[alias];
    }
  }
}

function sameSubject(row, company) {
  if (!isObject(row)) return false;
  const name = pick(row,'Name','CompanyName'), code = pick(row,'CreditCode','UnifiedSocialCreditCode');
  return (!name || name === company.name) && (!code || !company.creditCode || code === company.creditCode);
}

function subjectData(source) {
  const basic = pick(source,'BasicInfo','BaseInfo','CompanyInfo','BasicDetails');
  if (!isObject(basic)) return source;
  const outer = normalizeCompany(source), inner = normalizeCompany(basic);
  if ((inner.name && outer.name && inner.name !== outer.name) ||
      (inner.creditCode && outer.creditCode && inner.creditCode !== outer.creditCode)) fail(badShape,502);
  return {...basic,...source};
}

// A bank account, personal identifier, URL or contact detail in unstructured
// text does not belong in the report. Omit the field instead of storing it.
function brief(value, max = 120) {
  const text = field(value,10000);
  if (!text || /^(?:-|--|null|undefined)$/i.test(text) ||
      /[<>@]|:\/\/|(?:\d[ -]?){11,}|身份证|手机号|开户行|银行账[户号]/u.test(text)) return '';
  return text.length <= max ? text : Array.from(text).slice(0,max-1).join('')+'…';
}

function decimal(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= Number.MAX_SAFE_INTEGER) raw = String(raw);
  return typeof raw === 'string' && /^\d{1,16}(?:\.\d{1,8})?$/.test(raw.trim()) ? raw.trim() : '';
}

function pair(label, value) { return {label,value}; }
const yuanFields = new Set(['Amount','NewAmount','OweAmount','TaxOwedAmt','BiaoDi','PunishAmt']);
function fieldsFor(row, schema) {
  const fields = [];
  for (const [key,label] of Object.entries(schema)) {
    const raw = pick(row,key);
    const value = yuanFields.has(key) ? decimal(raw) : brief(raw);
    if (value) fields.push(pair(label,value));
  }
  return fields;
}

function returnedList(value) {
  if (Array.isArray(value)) return value;
  const list = pick(value,'DataList','List','Records','Items','Data');
  return Array.isArray(list) ? list : undefined;
}

function taxCredits(data) {
  const list = returnedList(pick(data,'TaxCreditList','TaxCredit')) || [];
  const credits = [];
  for (const record of list.slice(0,100)) {
    const year = count(pick(record,'Year','CreditYear'));
    const grade = field(pick(record,'Level','Grade'),10);
    if (year >= 1990 && year <= new Date().getUTCFullYear() && /^[A-DM]$/.test(grade)) {
      credits.push({year,grade,office:brief(pick(record,'Org','Office'))});
    }
  }
  return credits.sort((a,b)=>b.year-a.year);
}

// The provider's currency table contains legacy currencies as well as CNY.
// Preserve the provider unit and code. Never infer CNY or convert to yuan.
const currencies = Object.freeze({
  AED:'阿联酋迪拉姆', AFN:'阿富汗尼', ALL:'阿尔巴尼亚列克', AMD:'亚美尼亚德拉姆',
  ANG:'荷属安的列斯盾', AOA:'安哥拉宽扎', ARS:'阿根廷比索', AUD:'澳元',
  AWG:'阿鲁巴弗罗林', AZN:'阿塞拜疆马纳特', BAM:'波斯尼亚和黑塞哥维那可兑换马克', BBD:'巴巴多斯元',
  BDT:'孟加拉塔卡', BGN:'保加利亚列弗', BHD:'巴林第纳尔', BIF:'布隆迪法郎',
  BMD:'百慕大元', BND:'文莱元', BOB:'玻利维亚诺', BRL:'巴西雷亚尔',
  BSD:'巴哈马元', BTN:'不丹努尔特鲁姆', BWP:'博茨瓦纳普拉', BYN:'白俄罗斯卢布',
  BZD:'伯利兹元', CAD:'加元', CDF:'刚果法郎', CHF:'瑞士法郎',
  CLP:'智利比索', CNY:'人民币', COP:'哥伦比亚比索', CRC:'哥斯达黎加科朗',
  CUC:'古巴可兑换比索', CUP:'古巴比索', CVE:'佛得角埃斯库多', CZK:'捷克克朗',
  DEM:'德国马克', DJF:'吉布提法郎', DKK:'丹麦克朗', DOP:'多米尼加比索',
  DZD:'阿尔及利亚第纳尔', EGP:'埃及镑', ERN:'厄立特里亚纳克法', ETB:'埃塞俄比亚比尔',
  EUR:'欧元', FJD:'斐济元', FKP:'福克兰群岛镑', FRF:'法国法郎',
  GBP:'英镑', GEL:'格鲁吉亚拉里', GIP:'直布罗陀镑', GMD:'冈比亚达拉西',
  GNF:'几内亚法郎', GTQ:'危地马拉格查尔', GYD:'圭亚那元', HKD:'港元',
  HNL:'洪都拉斯伦皮拉', HRK:'克罗地亚库纳', HTG:'海地古德', HUF:'匈牙利福林',
  IDR:'印尼盾', ILS:'以色列新谢克尔', INR:'印度卢比', IQD:'伊拉克第纳尔',
  IRR:'伊朗里亚尔', ISK:'冰岛克朗', JMD:'牙买加元', JOD:'约旦第纳尔',
  JPY:'日元', KES:'肯尼亚先令', KGS:'吉尔吉斯斯坦索姆', KHR:'柬埔寨瑞尔',
  KMF:'科摩罗法郎', KPW:'朝鲜圆', KRW:'韩元', KWD:'科威特第纳尔',
  KYD:'开曼群岛元', KZT:'哈萨克斯坦坚戈', LAK:'老挝基普', LBP:'黎巴嫩镑',
  LKR:'斯里兰卡卢比', LRD:'利比里亚元', LSL:'莱索托洛蒂', LYD:'利比亚第纳尔',
  MAD:'摩洛哥迪尔汗', MDL:'摩尔多瓦列伊', MGA:'马达加斯加阿里亚里', MKD:'马其顿代纳尔',
  MMK:'缅元', MNT:'蒙古图格里克', MOP:'澳门币', MUR:'毛里求斯卢比',
  MVR:'马尔代夫拉菲亚', MWK:'马拉维克瓦查', MXN:'墨西哥比索', MYR:'马来西亚令吉',
  MZN:'莫桑比克梅蒂卡尔', NAD:'纳米比亚元', NGN:'尼日利亚奈拉', NIO:'尼加拉瓜科多巴',
  NOK:'挪威克朗', NPR:'尼泊尔卢比', NZD:'新西兰元', OMR:'阿曼里亚尔',
  PAB:'巴拿马巴波亚', PEN:'秘鲁索尔', PGK:'巴布亚新几内亚基那', PHP:'菲律宾比索',
  PKR:'巴基斯坦卢比', PLN:'波兰兹罗提', PYG:'巴拉圭瓜拉尼', QAR:'卡塔尔里亚尔',
  RON:'罗马尼亚列伊', RUB:'俄罗斯卢布', RWF:'卢旺达法郎', SAR:'沙特里亚尔',
  SBD:'所罗门群岛元', SCR:'塞舌尔卢比', SDG:'苏丹镑', SEK:'瑞典克朗',
  SGD:'新加坡元', SHP:'圣赫勒拿镑', SLL:'塞拉利昂利昂', SOS:'索马里先令',
  SRD:'苏里南元', SSP:'南苏丹镑', SYP:'叙利亚镑', SZL:'斯威士兰里兰吉尼',
  THB:'泰铢', TJS:'塔吉克斯坦索莫尼', TND:'突尼斯第纳尔', TOP:'汤加潘加',
  TRY:'土耳其里拉', TTD:'特立尼达和多巴哥元', TWD:'新台币', TZS:'坦桑尼亚先令',
  UAH:'乌克兰格里夫纳', UGX:'乌干达先令', USD:'美元', UYU:'乌拉圭比索',
  UZS:'乌兹别克斯坦索姆', VES:'委内瑞拉玻利瓦尔', VND:'越南盾', VUV:'瓦努阿图瓦图',
  WST:'萨摩亚塔拉', XAF:'中非法郎', XCD:'东加勒比元', XOF:'西非法郎',
  XPF:'太平洋法郎', YER:'也门里亚尔', ZAR:'南非兰特', ZMW:'赞比亚克瓦查'
});

function capital(data, key, display) {
  const value = decimal(pick(data,key)), unit = field(pick(data,key+'Unit'),8);
  const code = field(pick(data,key+'CCY'),3).toUpperCase();
  const fallback = field(pick(data,display),80);
  if (value && /^(?:元|万|亿|万元|亿元|千|千元|百万|百万元)$/.test(unit) && /^[A-Z]{3}$/.test(code)) {
    if (!Object.hasOwn(currencies,code)) return value+' '+unit+' '+code;
    const multiplier = unit.replace(/元$/,'');
    return value+' '+multiplier+(code === 'CNY' ? '元人民币' : currencies[code]);
  }
  return brief(fallback,80) || (value ? value+'（单位或币种未提供）' : '');
}

const profileCounts = {
  PartnerList:'登记股东', ActualControllerList:'实际控制人', BeneficiaryList:'受益所有人',
  ChangeList:'登记变更', BranchList:'分支机构', InvestmentList:'对外投资', AdminLicenseList:'行政许可',
  SpotCheckList:'抽查检查', ApproveSiteList:'备案网站'
};

function profileSections(base, data) {
  const sections = [];
  function add(title, fields, records = []) {
    fields = fields.filter(f=>f.value);
    if (fields.length || records.length) sections.push({title,fields,...(records.length ? {records} : {})});
  }
  function path(row, names) {
    return [...new Set(names.map(key=>brief(pick(row,key))).filter(Boolean))].join(' · ');
  }
  const industry = pick(data,'Industry');
  const area = pick(data,'Area');
  add('工商登记',[
    ...fieldsFor(data,{EconKind:'企业类型',StartDate:'成立日期',CheckDate:'核准日期',BelongOrg:'登记机关',
      TermStart:'营业期限起',TermEnd:'营业期限止'}),
    pair('注册资本',capital(data,'RegisteredCapital','RegistCapi')),
    pair('实缴资本',capital(data,'PaidUpCapital','RealCapi')),
    pair('所属地区',path(area || data,['Province','City','County'])),
    ...fieldsFor(pick(data,'RevokeInfo'),{CancelDate:'注销日期',RevokeDate:'吊销日期'})
  ]);
  add('经营情况',[
    pair('国标行业',path(industry,['Industry','SubIndustry','MiddleCategory','SmallCategory']) || brief(industry)),
    pair('企业规模',({L:'大型',M:'中型',S:'小型',XS:'微型'})[field(pick(data,'Scale'),2)]),
    ...fieldsFor(data,{PersonScope:'人员规模',TaxpayerType:'纳税人资质'}),
    pair('经营范围',brief(pick(data,'Scope','BusinessScope'),420))
  ]);
  if (!['identity','risk','report'].includes(base.scene)) return sections;

  const credits = taxCredits(data);
  if (credits.length) {
    const {year,grade} = credits[0];
    base.taxRating = '最近返回的纳税信用等级为 '+year+' 年 '+grade+' 级。';
    add('纳税信用',[pair('最近返回的等级',year+' 年 '+grade+' 级')],
      credits.slice(0,5).map(({year,grade,office})=>[
        pair('评价年度',String(year)),pair('等级',grade),...(office ? [pair('评价单位',office)] : [])
      ]));
  }
  const counts = [];
  for (const [key,label] of Object.entries(profileCounts)) {
    const rows = returnedList(pick(data,key));
    if (rows && rows.length <= 100 && rows.every(isObject)) counts.push(pair(label,rows.length+' 条'));
  }
  add('本次返回的登记与公示记录',counts);

  const finance = pick(data,'FinancialInformation');
  const year = count(pick(finance,'Year'));
  const account = brief(pick(finance,'AccountTitle'),50);
  const amount = brief(pick(finance,'Amount'),50);
  if (year >= 1990 && year <= new Date().getUTCFullYear() && account && amount) {
    add('公开财务数据',[pair('年度',String(year)),pair('科目',account),pair('数额（按原单位）',amount)]);
  }
  for (const [key,title,schema] of [
    ['ChangeList','登记变更',{ChangeDate:'变更日期',ProjectName:'变更项目'}],
    ['AdminLicenseList','行政许可',{LicensDocName:'许可名称',LicensOffice:'许可机关',ValidityFrom:'有效期自',ValidityTo:'有效期至'}],
    ['SpotCheckList','抽查检查',{Date:'检查日期',Type:'检查类型',ExecutiveOrg:'检查机关',Consequence:'检查结果'}]
  ]) {
    const rows = returnedList(pick(data,key)) || [];
    add(title,[],rows.slice(0,3).map(row=>fieldsFor(row,schema)).filter(record=>record.length));
  }
  return sections;
}

function riskSummary(report) {
  const {name, status} = report.companies[0];
  const categories = report.risks.length;
  const unavailable = Object.values(riskNames).filter(label=>report.missing.includes(label)).length;
  const coverage = unavailable && unavailable < Object.keys(riskNames).length ?
    '有 '+unavailable+' 类风险统计未提供或待核对。' : '';
  const headline = categories ? '，有 '+categories+' 类记录需要复核。' :
    unavailable === Object.keys(riskNames).length ? '，本次未取得可核对的风险统计。' :
    '，此次未返回可列出的非零风险条目。';
  return name + (status ? '的登记状态为'+status : '') +
    headline + coverage +
    '参保人数'+(report.insured === absent ? '未提供' : '为 '+report.insured)+'。' +
    '税务记录'+(report.taxRisk === absent ? '未提供' : '包括'+report.taxRisk)+'。' +
    (report.taxRating || '') + '风险统计仅覆盖返回项目，不能据此认定无风险。';
}

// 2006 v2.5. Aggregate amounts are in 万元, selected detail amounts are in 元.
// Identity numbers, party names, unreviewed party lists and provider IDs stay out.
const penalty = {DocNo:'决定文书号',PunishDate:'处罚日期',PunishOffice:'处罚单位',PunishAmt:'处罚金额（元）',
  PunishReason:'违法事实',PunishResult:'处罚结果'};
const blacklist = {AddDate:'列入日期',AddOffice:'决定机关',AddReason:'列入原因'};
const court = {CaseNo:'案号',ExecuteCourt:'执行法院',RegisterDate:'立案日期'};
const taxPeriod = {TaxCategory:'税种',PeriodStartDate:'所属期起',PeriodEndDate:'所属期止',
  TaxAuthority:'主管税务机关',PublishDate:'发布日期'};
const riskFields = {
  ShiXin:{...court,ExecuteNo:'执行依据文号',PublicDate:'发布日期',Amount:'涉案金额（元）',
    ExecuteStatus:'履行情况',ActionRemark:'失信行为'},
  ZhiXing:{...court,BiaoDi:'执行标的（元）'},
  AdminPenalty:penalty, Exception:blacklist,
  ChattelMortgage:{RegisterNo:'登记编号',RegisterDate:'登记日期',Status:'状态',
    SecureClaimsAmount:'被担保主债权数额',DebtTerm:'履行期限'},
  EquityPledge:{RegisterNo:'登记编号',RegisterDate:'登记日期',Status:'状态',PledgedAmount:'出质股权数额'},
  SeriousIllegal:blacklist,
  EquityFreeze:{DocNo:'执行通知书文号',ExecuteCourt:'执行法院',Status:'类型与状态',
    EquityAmount:'股权数额',FreezeStartDate:'冻结开始日期',FreezeEndDate:'冻结结束日期'},
  JudicialSale:{CaseNo:'案号',AuctionTime:'拍卖时间',ExecuteGov:'处置单位'},
  Bankruptcy:{CaseNo:'案号',PublicDate:'公开日期'},
  Sumptuary:{...court,PublicDate:'发布日期',Amount:'涉案金额（元）'},
  EnvPunishment:penalty,
  TaxIllegal:{PublishDate:'发布日期',CaseNature:'案件性质',TaxGov:'所属税务机关',
    IllegalContent:'主要违法事实',PunishContent:'处理处罚情况'},
  TaxAbnormal:{AddOffice:'列入机关',AddDate:'列入日期'},
  TaxHurry:{...taxPeriod,TaxOwedAmt:'欠缴金额（元）',DeadlineDate:'缴款期限'},
  TaxReminder:taxPeriod,
  PublicSecurityNotice:{CaseReason:'案由',PublishOffice:'发布单位',PublishDate:'发布日期'}
};

const aggregateLabels = {ShiXin:'涉案总金额',ZhiXing:'被执行总金额',AdminPenalty:'罚款总金额',
  Sumptuary:'涉案总金额',EnvPunishment:'罚款总金额',TaxOweNotice:'累计新发生欠税'};

function overdueTaxFields(record) {
  const version = count(pick(record,'DataType'));
  const old = {Amount:'欠税余额（元）',NewAmount:'当期新发生欠税（元）',PublishDate:'发布日期'};
  const current = {TaxPeriodStart:'欠税所属期起',TaxPeriodEnd:'欠税所属期止',
    OweAmount:'欠税金额（元）',LateFee:'欠缴税款滞纳金',OweDate:'欠缴日期'};
  return fieldsFor(record,{Title:'欠税税种',PublishOffice:version === 1 ? '发布单位' : '公告机关',
    ...(version === 2 ? {} : old),...(version === 1 ? {} : current)});
}

function riskContainers(data, company) {
  const containers = [data];
  for (const key of ['RiskInfo','RiskData','Risk','RiskControl']) {
    const group = pick(data,key);
    if (sameSubject(group,company)) containers.push(group);
  }
  for (const row of containers.slice()) {
    for (const key of ['JudicialRisk','LegalRisk','BusinessRisk','OperatingRisk','TaxRisk','AdministrativeRisk']) {
      const group = pick(row,key);
      if (sameSubject(group,company)) containers.push(group);
    }
  }
  return containers;
}

function riskCategory(containers, key, label) {
  for (const row of containers) {
    // A direct documented block takes priority over optional group aliases.
    const block = pick(row,key,label);
    if (block != null) return block;
  }
}

function riskSection(base, tax, key, label, raw) {
  const inner = pick(raw,'Data');
  const block = isObject(inner) ? {...inner,...raw} : raw;
  const rows = returnedList(block) || [];
  const paging = pick(block,'Paging','Page');
  const total = count(pick(block,'TotalCount','TotalRecords','Count','Total') ??
    pick(paging,'TotalCount','TotalRecords'));
  const amount = aggregateLabels[key] && decimal(pick(block,'TotalAmount'));
  // Liquidation is a single object in 2006, not a truncated DataList. Expose
  // presence only. A group of people is not a count of liquidation events.
  const liquidation = key === 'Liquidation' &&
    ['Leader','Member'].some(fieldName=>!!brief(pick(block,fieldName)));
  const contradiction = total !== undefined && (rows.length > total ||
    (total === 0 && (liquidation || Number(amount) > 0)));
  const known = total !== undefined && !contradiction;
  const fields = [pair('总条数',known ? total+' 条' : absent)];
  const records = rows.slice(0,3).map(row=>key === 'TaxOweNotice' ? overdueTaxFields(row) :
    fieldsFor(row,riskFields[key] || {})).filter(record=>record.length);
  if (amount) fields.push(pair(aggregateLabels[key],amount+' 万元'));
  if (liquidation) fields.push(pair('清算资料','已返回清算组资料'));
  if (contradiction) fields.push(pair('明细说明','总条数与返回资料不符，请核对原始公告'));
  else if (records.length && (!known || total > records.length)) {
    fields.push(pair('明细说明','仅展示返回且可核对的 '+records.length+' 条明细'));
  } else if (total > 0 && !records.length) fields.push(pair('明细说明','未提供可展示的明细'));
  base.sections.push({title:label,fields,...(records.length ? {records} : {})});
  if (!known) {
    if (liquidation && !contradiction) base.risks.push(label+'（已返回清算组资料）');
    else {
      base.missing.push(label);
      if (records.length || Number(amount) > 0 || liquidation) {
        const item = label+'（已有记录，总条数待核对）';
        base.risks.push(item);
        if (Object.hasOwn(taxNames,key)) tax.push(item);
      }
    }
    return;
  }
  let item = label+' '+total+' 条';
  if (key === 'TaxOweNotice' && total > 0 && amount) item += '（累计新发生欠税 '+amount+' 万元）';
  if (Object.hasOwn(taxNames,key)) tax.push(item);
  if (total > 0) base.risks.push(item);
}

function readRisk(base, data) {
  const [company] = base.companies;
  const containers = riskContainers(data,company);
  const tax = [];
  for (const [key,label] of Object.entries(riskNames)) {
    riskSection(base,tax,key,label,riskCategory(containers,key,label));
  }
  base.taxRisk = tax.join('、') || absent;
  base.taxRating ||= '';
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
  const existence = pick(result,'VerifyResult');
  const base = {scene, source:'企查查 · '+source, asOf:new Date().toISOString(), companies:[],
    summary:'', insured:absent, taxRisk:absent, risks:[], missing:[]};
  if (scene === 'fuzzy') return readCandidates(base,payload,pageIndex);
  if (scene === 'risk' || scene === 'report') base.sections = [];
  if (empty || (scene !== 'search' && [0,'0'].includes(existence))) {
    base.summary = '未查到该企业的可用数据，请核对登记全称及接口覆盖范围。不能据此认定核验通过或没有风险。';
    if (scene === 'verify') base.verified = null;
    base.missing.push('企业资料');
    return base;
  }
  if (!isObject(result) || (scene !== 'search' && ![1,'1'].includes(existence))) fail(badShape,502);
  const data = scene === 'search' ? result : subjectData(pick(result,'Data'));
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
  base.sections = profileSections(base,data);
  if (scene !== 'search') base.insured = insurance(data,base.missing);
  if (scene === 'risk' || scene === 'report') return readRisk(base,data);
  if (!row.creditCode) base.missing.push('统一社会信用代码');
  if (!row.status) base.missing.push('登记状态');
  if (scene === 'identity') {
    const items = [];
    for (const [key,label] of Object.entries(profileCounts)) {
      const list = returnedList(pick(data,key));
      if (list?.length && list.length <= 100 && list.every(isObject)) items.push(label+' '+list.length+' 条');
    }
    if (items.length) base.summary += '本次返回'+items.join('、')+'，部分列表有条数上限。';
    base.summary += (base.taxRating || '')+'经办人的签约授权仍需另行核对。';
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
  // Only fill gaps. Never replace a current zero, mix records from different
  // response dates within a list, or mutate a risk result that shares this cache.
  const sections = [...(report.sections || [])];
  let extended = false;
  for (const extra of profile.sections || []) {
    const index = sections.findIndex(section=>section.title === extra.title);
    if (index < 0) {
      sections.push(extra);
      extended = true;
    } else if (['工商登记','经营情况'].includes(extra.title)) {
      const current = sections[index];
      const added = extra.fields.filter(field=>!current.fields.some(old=>old.label === field.label));
      if (added.length) {
        sections[index] = {...current,fields:[...current.fields,...added]};
        extended = true;
      }
    }
  }
  if (!extended && insured === report.insured && Object.keys(row).every(key => row[key] === a[key])) return report;
  const enriched = {...report, companies:[row], missing, insured, sections,
    taxRating:report.taxRating || profile.taxRating || '',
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
  const signal = AbortSignal.timeout(8500);
  let payload, http;
  try {
    const response = await fetchImpl(url.href,{method:'GET',headers:{Accept:'application/json',Timespan,Token},
      signal,redirect:'error',cache:'no-store'});
    http = response.status;
    payload = await readResponse(response);
  } catch (error) {
    // URL includes the AppKey. Never pass through the upstream error, URL or body.
    if (http === 401 || http === 403) fail('企查查鉴权未通过，请核对应用凭据、服务器时间和 IP 白名单。',422);
    if (http === 429) fail('企查查触发调用量或并发限制，请先核对余量。',429);
    if (signal.aborted || error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT' || http === 408 || http === 504)
      fail('企查查查询超时，请先查看服务商调用记录，再决定是否重试。',504);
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
  for (const section of result.sections || []) {
    for (const item of [...section.fields,...(section.records || []).flat()]) fields.push(item.value);
  }
  if ([key,secret,Token].some(s => fields.some(value => value.includes(s)))) fail(badShape,502);
  return result;
}
