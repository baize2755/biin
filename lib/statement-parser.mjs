// Recognition produces a reviewable draft only. Keep money in integer fen until the API boundary.
import {ACCOUNTS} from './ledger.mjs';
import {detailedAccounts,incomeAccounts} from './opening.mjs';

export function problem(message, status = 422) {
  throw Object.assign(new Error(message), {status});
}
const clean = v => String(v ?? '').normalize('NFKC').replace(/\s/g, '').replace(/帐/g,'账');
const item = v => clean(v)
  .replace(/^([一二三四五六七八九十\d]+[、.])/, '')
  .replace(/^(加|减):/, '')
  .replace(/\((损失|亏损|净亏损|或股本|或股东权益).*$/, '');
const nameToCode = new Map(Object.entries(ACCOUNTS).map(([k,v]) => [v,k]));
for (const [k, names] of Object.entries({
  '1123':['预付款项'], '2203':['预收款项'], '1601':['固定资产原价','固定资产原值'],
  '4001':['股本'], '4104':['利润分配未分配利润','本年利润'],
  '2221i':['期末留抵税额','增值税留抵税额','留抵税额','期末留抵','留抵进项税额'],
  '2221p':['待认证进项税额'], '2221d':['待转销项税额'],
  '2222':['代扣代缴个人所得税','应交个人所得税'], '2224':['企业所得税'],
  '6001':['营业收入'], '6401':['营业成本'], '6403':['营业税金及附加','营业税金及附加费'],
})) for (const n of names) nameToCode.set(n,k);
// The names for ordinary input/output VAT and the ledger's retained VAT must never be conflated.
nameToCode.delete('增值税进项');
nameToCode.delete('增值税销项');
const plCodes = new Set(incomeAccounts);
const noCodeOnly = new Set(['1405','2212','2222','2223','2224','2225','2221o']);
const hasCode = code => Object.hasOwn(ACCOUNTS,code) && !noCodeOnly.has(code);
const naturalDebit = code => code === '2221i' || code === '2221p' || (code.startsWith('1') && code !== '1602');

function identify(label, code, balanceSheet) {
  if (code === '2221o') return '';
  const title = item(label).replace(/^应交税费[-_—/·.:]*/, '').replace(/^利润分配[-_—/·.:]+未分配利润$/, '未分配利润');
  if (balanceSheet && title === '固定资产') return ''; // Usually net carrying amount.
  const byName = nameToCode.get(title);
  if (byName) {
    if (code && hasCode(code) && byName !== code) return '';
    return byName;
  }
  if (balanceSheet) return '';
  // Preserve auxiliary accounts under well-known parent codes only.
  const root = code.slice(0,4);
  if (code.length > 4 && hasCode(root) && /^(1002|1122|1123|1221|2202|2203|2241|2211|1601|1602|4001)$/.test(root)) return root;
  if (!title) return code === '4103' ? '4104' : hasCode(code) ? code : '';
  if (code === '2221i' && title === '增值税进项') return '2221i';
  if (hasCode(code) && title.startsWith(ACCOUNTS[code]) && /^[-_—/·.:(]/.test(title.slice(ACCOUNTS[code].length))) return code;
  return '';
}

function amount(v, factor, at) {
  let s = clean(v).replace(/^[￥¥]/,'').replace(/[−﹣]/g,'-');
  if (!s || /^[-—–]+$/.test(s)) return null;
  if (/^\(.*\)$/.test(s)) s = '-' + s.slice(1,-1);
  if (s.length > 40 || !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:[eE][+-]?\d{1,2})?$/.test(s)) {
    problem(at+' 的金额无法识别，请核对数字与千分位，并将含公式的表格保存为数值。');
  }
  const raw = Number(s.replaceAll(',','')) * factor * 100;
  const fen = Math.round(raw);
  if (!Number.isSafeInteger(fen) || Math.abs(raw-fen) > 0.001 || Math.abs(fen)>1e12 || (fen===0 && raw!==0)) {
    problem(at+' 的数额过大或换算后不足整分，请先核对原表与金额单位。');
  }
  return fen;
}

function periodInfo(s, opening, warn) {
  if (/(?:单位|币种|币别)[:：]?(?:美元|港元|欧元|日元|英镑|USD|HKD|EUR|JPY|GBP)|(?:万|千|亿)(?:美元|港元|欧元|日元)/i.test(s)) {
    problem('请先按原账本提供人民币本位币报表。系统不会推算汇率。');
  }
  const units = [...s.matchAll(/(?:单位[:：]?|[（(])(?:人民币)?(亿|百万|十万|万|千|百)?元/g)].map(m=>m[1]||'元');
  if (new Set(units).size > 1) problem('同一张表出现多种金额单位，请分开导入。');
  const factor = ({亿:1e8,百万:1e6,十万:1e5,万:1e4,千:1e3,百:1e2})[units[0]] || 1;
  if (!units.length) warn('未识别金额单位，暂按人民币元读取，请核对。');
  if (factor!==1) warn('原表单位为'+units[0]+'元，已换算为元，请复核小数点。');
  s=s.replace(/(?:制表|打印|生成|导出)(?:时间|日期)?[:：]?\s*20\d\d[年./-]\d{1,2}[^ ]*/g,'');
  const dates = [...s.matchAll(/(20\d\d)[年./-](1[0-2]|0?[1-9])(?:月|期|(?=[^\d]|$))/g)];
  if (!dates.length) {
    const annual=s.match(/(20\d\d)年度/);
    return annual ? {factor,month:(Number(annual[1])+(opening?0:1))+'-01'} : {factor};
  }
  const last = dates.at(-1);
  let year = +last[1], month = +last[2];
  const end = s.slice(last.index + last[0].length).match(/^(?:[-~—至到])(1[0-2]|0?[1-9])(?:月|期)/);
  if (end) month = +end[1];
  if (!opening && !/启用(?:年月|月|期间|日期)?[:：]?$/.test(s.slice(0,last.index))) month++;
  if (month > 12) {year++; month=1;}
  return {factor, month:year+'-'+String(month).padStart(2,'0')};
}

const titleRx = /^(?:会计)?科目(?:名称|全称|名|编码及名称|代码及名称|编码和名称|代码和名称)?$/;
const codeRx = /^(?:(?:会计)?科目)?(?:编码|编号|代码|代号|科目号)$/;
const endingRx = /期末|月末|年末|末级余额/;
const beginningRx = /期初|月初|年初/;
const flowRx = /发生|本期|本月|累计|本年/;
const amtRx = /^(期末|年末|月末|期初|年初|月初)?(?:余额|金额)$/;
const dirRx = /^(期末|年末|月末|期初|年初|月初)?(?:余额)?(?:方向|借贷方向|借或贷|借贷|借\/贷)$/;
const plRx = /^(?:本年|本年内|本年实际|本年度|年初至(?:本月末|报告期末|本期末|今))(?:累计|累积)?(?:发生额|金额|数|额)?$/;
const balanceRx = /^(期末|年末|月末)(?:余额|金额|数)$/;
const stripHeader = s => clean(s).replace(/(?:\((人民币|本位币|原币|人民币元|元|万元|千元)\)|本位币)/g,'');

function trialHeader(rows, index, first) {
  const name = first.findIndex(t=>titleRx.test(t));
  const code = first.findIndex(t=>codeRx.test(t));
  if (name < 0 && code < 0) return;
  const child = Array.from(rows[index+1]||[],stripHeader);
  const two = child.some(t=>/^(借|贷)(?:方|方金额|方余额)?$/.test(t) || dirRx.test(t))
    && !child.some(t=>/^[+-]?[\d,.]+$/.test(t));
  let group = '';
  const heads = [];
  for (let i=0; i<Math.max(first.length,two?child.length:0); i++) {
    const h = first[i]||'';
    if (h) group = h;
    heads.push(two && child[i] ? (group+child[i]).replace(/余额(?:余额|金额)$/,'余额') : h);
  }
  const cols = heads.map((h,i)=>({h,i})).filter(({h})=>!(/原币|数量|单价|外币/.test(h)));
  const bucket = ({h})=> endingRx.test(h)?'end':beginningRx.test(h)?'begin':flowRx.test(h)?'flow':'plain';
  const kind = cols.some(c=>bucket(c)==='end') ? 'end' : cols.some(c=>bucket(c)==='begin') ? 'begin' : 'plain';
  const use = cols.filter(c=>bucket(c)===kind);
  function pick(rx) {
    const hit = use.filter(({h})=>rx.test(h));
    if (hit.length>1) problem('余额列不唯一，请导出只含本位币期末借方、期末贷方的科目余额表。');
    return hit[0]?.i ?? -1;
  }
  const debit = pick(/借(?:方(?:金额|余额|数)?|$)/);
  const credit = pick(/(?<!借|\/)贷(?:方(?:金额|余额|数)?|$)/);
  const sum = pick(amtRx);
  let direction = -1;
  if (sum>=0) {
    direction=pick(dirRx);
    if (direction<0) {
      const plain=cols.filter(c=>dirRx.test(c.h) && bucket(c)==='plain');
      const adjacent=plain.filter(c=>Math.abs(c.i-sum)===1);
      if (plain.length===1) direction=plain[0].i;
      else if (adjacent.length===1) direction=adjacent[0].i;
      else if (plain.length) problem('同一表内有多个余额方向，请将期末列标题明确写为「期末方向」。');
    }
  }
  if (debit<0 && credit<0 && sum<0) return;
  if ((debit<0)!==(credit<0) && sum<0) problem('请同时保留借方与贷方余额列，或提供余额和方向列。');
  const contact = heads.findIndex(t=>/^(?:辅助核算|单位名称|往来单位|客户|供应商|客商|往来对象|往来单位名称|客户名称|供应商名称)$/.test(t));
  const project = heads.findIndex(t=>/^项目(?:名称)?$/.test(t));
  return {type:'trial', start:index+(two?2:1), opening:kind==='begin',name,code,debit,credit,sum,direction,contact,project};
}

function detect(rows) {
  for (let row=0;row<Math.min(rows.length,40);row++) {
    const first = Array.from(rows[row],stripHeader);
    const trial = trialHeader(rows,row,first);
    if (trial) return trial;
    const labelCols = first.flatMap((t,i)=> /^(?:项目|资产项目|资产|负债.*|所有者权益.*)$/.test(t) ? [i] : []);
    if (!labelCols.length) continue;
    const ytd = first.findIndex(t=>plRx.test(t));
    if (ytd>=0 && labelCols.length===1 && first[labelCols[0]]==='项目') {
      const before = rows.slice(0,row).flat().map(clean).join('');
      if (!/现金流量表|所有者权益变动表/.test(before)) return {type:'profit',start:row+1,label:labelCols[0],ytd};
    }
    const groups = labelCols.map((label,i)=>{
      const end = labelCols[i+1]??first.length;
      const amount = first.findIndex((s,j)=>j>label && j<end && balanceRx.test(s));
      return {label,amount,liability:/^(?:负债|所有者权益)/.test(first[label]) || i>0};
    }).filter(g=>g.amount>=0);
    if (groups.length) return {type:'balance',start:row+1,groups};
  }
}

function trialRows(rows, h, factor, warn) {
  const entries=[];
  if (h.opening) warn('仅检测到期初余额，暂按表头月份启用，请核对年月。');
  for (const row of rows.slice(h.start)) {
    let code = clean(row[h.code]).replace(/[-_.]/g,'');
    let label = String(row[h.name]||'').trim();
    const joined = clean(label).match(/^(\d{4,}(?:[.-]\d+)*[ipoud]?)[_—./-]?(.*)$/);
    if (joined && !code) {code=joined[1].replace(/[-_.]/g,'');label=joined[2];}
    const title = clean(label);
    if ((!title && !code) || /^(本页|累计合计|总计|合计|小计|结转下页|承前页)|合计$/.test(title||code) || titleRx.test(title) || codeRx.test(code)) continue;
    if (code.length>48) problem('科目编码过长，请检查表头是否对齐。');
    const at = (code+' '+label).trim().slice(0,80);
    const account = identify(label,code,false);
    let value;
    if (h.debit>=0 && h.credit>=0) {
      const dr = amount(row[h.debit],factor,at);
      const cr = amount(row[h.credit],factor,at);
      if (dr && cr) problem(at+' 同时有借贷余额，请拆成两行，避免抵销不同明细。');
      value = (dr||0)-(cr||0);
    } else {
      const raw = amount(row[h.sum],factor,at);
      if (!raw) continue;
      const dir = clean(row[h.direction]);
      if (dir==='借' || dir==='借方') value=raw;
      else if (dir==='贷' || dir==='贷方') value=-raw;
      else if (!dir && account) {
        value=naturalDebit(account)?raw:-raw;
        warn('余额列缺少方向，已按已知科目常用方向暂填，请复核借贷方向。');
      } else problem(at+' 缺少有效借贷方向，请在原表补充「借」或「贷」。');
    }
    if (!value) continue;
    if (plCodes.has(account) || code.startsWith('6')) {
      warn('发现未结转损益科目，未将其计入期初。请先确认已经结账，并另用利润表导入本年累计。');
      continue;
    }
    if (title==='本年利润' || code==='4103') warn('本年利润按未分配利润导入，请核对是否已经结转，避免重复。');
    const contact = detailedAccounts.includes(account) ? String(row[h.contact]||'').trim() : '';
    const project = account==='1405' || detailedAccounts.includes(account) ? String(row[h.project]||'').trim() : '';
    if (contact.length>120 || project.length>120) problem(at+' 的往来单位或项目名称超过 120 字，请在原表缩短后再导入。');
    entries.push({value,account,code,label:at,...(contact?{contactName:contact}:{}),...(project?{projectName:project}:{})});
  }
  // A trial balance often prints both parents and their details. Only remove an
  // aggregate after its direct children reconcile exactly, including reversed balances.
  const nodes = new Map();
  for (const e of entries) {
    if (!/^\d{4,}$/.test(e.code)) continue;
    if (!nodes.has(e.code)) nodes.set(e.code,{total:0,children:[]});
    nodes.get(e.code).total+=e.value;
  }
  for (const [key,node] of nodes) {
    for (let n=key.length-1; n>=4; n--) {
      const parent = nodes.get(key.slice(0,n));
      if (parent) {parent.children.push(node); break;}
    }
  }
  return entries.filter(e=>{
    const node = nodes.get(e.code);
    if (!node?.children.length) return true;
    if (node.total!==node.children.reduce((a,c)=>a+c.total,0)) problem('科目 '+e.code+' 与下级科目合计不符，请只导出末级余额后重试。');
    warn('已核对上下级科目合计，仅保留末级明细。');
    return false;
  });
}

function balanceRows(rows, h, factor, warn) {
  warn('资产负债表通常仅列汇总值，请用科目余额表核对现金与银行、应收应付、固定资产原值与折旧、各项税费等明细。');
  const entries=[];
  for (const row of rows.slice(h.start)) for (const {label,amount:col,liability} of h.groups) {
    const title=item(row[label]);
    if (!title || /(?:合计|总计)$|^其中|^附注|^编制|^项目$/.test(title)) continue;
    if (/^固定资产(?:净值|净额|账面价值)$/.test(title) && entries.some(e=>e.account==='1601')) continue;
    const raw = amount(row[col],factor,title.slice(0,65));
    if (!raw) continue;
    const account=identify(title,'',true);
    if (plCodes.has(account)) continue;
    const dr = account ? naturalDebit(account) : !liability;
    entries.push({value:dr?raw:-raw,account,label:title.slice(0,80)});
  }
  return entries;
}

function profitRows(rows, h, factor, warn) {
  const out={};
  for (const row of rows.slice(h.start)) {
    const title=item(row[h.label]);
    if (!title || /^其中|利润总额|净利润|^营业利润|^综合收益|^合计|^项目$|^每股收益|^编制/.test(title)) continue;
    const code = nameToCode.get(title);
    const raw = amount(row[h.ytd],factor,title.slice(0,65));
    if (raw===null) continue;
    if (!plCodes.has(code)) {
      if (raw) warn('本年累计有其他损益项目未映射，请核对利润表并保留原始报表。');
      continue;
    }
    if (Object.hasOwn(out,code)) problem('利润表中 '+ACCOUNTS[code]+' 有多项累计数，请仅保留一行合计。');
    out[code]=raw/100;
    if (title==='营业收入' || title==='营业成本') warn('营业收入与营业成本按主营业务暂填，如包含其他业务请核对。');
  }
  return out;
}

function combine(entries,warn) {
  const seen=new Map(), out=[];
  for (const e of entries) {
    // Unmapped balances and unassigned clients/projects need separate user decisions.
    if (!e.account || (detailedAccounts.includes(e.account) && !e.contactName)
        || (e.account==='1405' && !e.projectName)) {out.push(e);continue;}
    const key=JSON.stringify([e.account,e.contactName,e.projectName]);
    const prior=seen.get(key);
    if (!prior) {seen.set(key,e);out.push(e);continue;}
    if (e.account!=='4104' && Math.sign(prior.value)!==Math.sign(e.value)) {
      problem(ACCOUNTS[e.account]+' 存在方向相反的多笔金额，请核对明细并按实际情况重分类后重试。');
    }
    prior.value+=e.value;
    prior.label=ACCOUNTS[e.account]+'（合并明细）';
    warn('同一科目、往来对象及项目的多行余额已合并，请核对是否包含重复明细。');
  }
  const lines=out.filter(e=>e.value);
  if (lines.some(e=>Math.abs(e.value)>1e12)) problem('合并后有单笔余额超过 100 亿元，无法录入此账套。');
  if (lines.length>1000) problem('明细超过 1,000 行，请按科目、往来对象及项目汇总后重试。');
  return lines;
}

export function parseStatementTables(tables,source) {
  const warnings = new Set();
  const warn = note=>warnings.add(note);
  const kinds = new Map();
  const companies = new Set();
  for (const table of tables) {
    const {name,rows} = table;
    const h = detect(rows);
    if (!h) {
      if (/利润表|损益表/.test(name+rows.slice(0,5).flat().join(''))) warn('利润表未找到「本年累计金额」，未读取本月或上年金额。');
      continue;
    }
    if (kinds.has(h.type)) problem('发现多张同类报表，请只保留同一家企业同一期间的一套可见工作表。');
    const header = [name,...rows.slice(0,h.start).flat()].map(clean).join(' ');
    const company=header.match(/(?:编制单位|企业名称|纳税人名称|公司名称)[:：]\s*([^ ]+?)(?=单位[:：]|金额单位[:：]|币种[:：]|20\d\d[年./-]| |$)/)?.[1];
    if (company) companies.add(company);
    if (companies.size>1) problem('表头企业名称不一致，请仅保留同一企业的报表。');
    const {factor,month} = periodInfo(header,h.opening,warn);
    kinds.set(h.type,{h,rows,factor,month});
  }
  const selected = kinds.get('trial') || kinds.get('balance');
  const profit = kinds.get('profit');
  const months = new Set([...kinds.values()].map(r=>r.month).filter(Boolean));
  if (months.size>1) problem('报表期间不一致，请只保留同一月份的报表。');
  const [month] = months;
  if (!month) warn('未识别出报表月份，请手动核对启用月，期末余额一般对应下一月期初。');
  else if ([...kinds.values()].some(r=>!r.month)) warn('部分表格缺少期间，请核实各表月份一致。');
  if (kinds.has('trial') && kinds.has('balance')) warn('同一文件含科目余额表和资产负债表，期初仅取科目余额表，避免重复。');
  let entries = [];
  if (selected) {
    const {h,rows,factor}=selected;
    entries = combine(h.type==='trial'?trialRows(rows,h,factor,warn):balanceRows(rows,h,factor,warn),warn);
    if (entries.some(e=>!e.account)) warn('有汇总项或无法匹配的科目，已保留原名称和金额，请对照明细拆分并选择科目。');
    if (entries.reduce((sum,e)=>sum+e.value,0)!==0) warn('已识别的借贷金额不平，请在启用前对照原账核对补齐。');
    if (entries.some(e=>detailedAccounts.includes(e.account) && !e.contactName)) warn('部分往来款缺少单位名称，请按客户或供应商补全。');
    if (entries.some(e=>e.account==='1405' && !e.projectName)) warn('在制项目成本缺少项目名称，请按项目补全。');
  }
  let ytd;
  if (profit) {
    const {rows,h,factor}=profit;
    ytd=profitRows(rows,h,factor,warn);
    if (month?.endsWith('-01')) {
      warn('次年一月启用，本年度累计从零开始，上年利润表不带入。');
      ytd=undefined;
    } else if (!Object.keys(ytd).length) {
      warn('未读取到支持的本年累计项目，请手动填写。');
      ytd=undefined;
    }
  }
  if (!entries.length && !ytd) problem('未能识别可导入的期末余额或本年累计。请提供含表头的科目余额表、资产负债表或利润表。'+[...warnings].join(' '));
  const lines = entries.map(({code,value,...e})=>({...e,...(value>0?{debit:value/100}:{credit:-value/100})}));
  return {source,month,lines,ytd,warnings:[...warnings]};
}
