// Tax desk works only on the user's existing ledger snapshot. All internal money values are integer fen.
import {addMonth,cents,monthOf,typeInfo} from './ledger.mjs';

export const reconcileKeys = [
 ['output','销项税额','发票及未开票收入'],
 ['input','净进项','抵扣确认及进项转出'],
 ['carry','期末留抵','申报端期末留抵'],
 ['due','增值税测算','一般计税应纳税额，核实特殊调整'],
 ['pit','工资劳务个税','扣缴端本期实扣合计'],
 ['bank','银行期末余额','全部对公账户的期末合计']
];
export function parseFen(raw) {
  const s=String(raw??'').trim();
  if(s==='')return null;
  if(!/^-?\d{1,12}(\.\d{1,2})?$/.test(s))throw Error('核对金额请按元填写，最多两位小数。');
  const [yuan,fen='']=s.replace('-','').split('.');
  return (s[0]==='-'?-1:1)*(Number(yuan)*100+Number(fen.padEnd(2,'0')));
}
export function reconciliations(totals,inputs={}) {
  return reconcileKeys.map(([key,label,hint])=>{
    const ledger=totals[key]??null;
    let external=null,error='';
    try{external=parseFen(inputs[key]);}catch(e){error=e.message;}
    return {key,label,hint,ledger,external,error,diff:external==null||ledger==null?null:external-ledger};
  });
}
export function collectReview(input={}) {
  const fields={};
  for(const [k] of reconcileKeys) {
    const v=parseFen(input[k]);
    if(v!=null) fields[k]=(v/100).toFixed(2);
  }
  fields.note=String(input.note??'').trim().slice(0,300);
  return fields;
}
export function mergeReview(records,month,input) {
  const existing=records.find(r=>r.kind==='taxPeriod'&&r.month===month);
  const sheet={kind:'taxPeriod',id:'tax-'+month,month,adjustment:0,otherTaxes:0,vatSales:'',priorLoss:'',...existing};
  // A changed external figure must never silently preserve a prior review sign-off.
  const before=sheet.deskReview||{};
  const now=collectReview(input);
  if(reconcileKeys.some(([k])=>String(before[k]??'')!==String(now[k]??'')))sheet.confirmed=false;
  return {...sheet,deskReview:now};
}
export function referenceDeadline(month) {
  const dueMonth=addMonth(month,1);
  // STA 2026 notices. No guessed deadlines outside the published range.
  return dueMonth.startsWith('2026-')?dueMonth+'-'+[20,24,16,20,22,15,15,17,15,26,16,15][Number(dueMonth.slice(-2))-1]:'';
}
export function adServiceFee({gross,eligible,reduction}) {
  const amount=parseFen(gross),deduct=parseFen(eligible),rebate=parseFen(reduction);
  if([amount,deduct,rebate].some(n=>n==null))return null;
  if(amount<0||deduct<0||amount<deduct||rebate<0||rebate>5000)throw Error('请核对计费收入、允许扣减的发布费与减征比例。');
  const raw=Math.round((amount-deduct)*3/100);
  return {net:amount-deduct,raw,estimate:Math.round(raw*(10000-rebate)/10000)};
}
const invoiceKey=x=>String(x??'').normalize('NFKC').trim().toUpperCase().replace(/\s/g,'');
const total=(list,map)=>list.reduce((a,x)=>a+(map(x)||0),0);
const taxItem=(lines,account)=>total(lines,l=>l.account===account?l.amount:0);
const taxLedger=new Set(['2221i','2221o','2221p','2221d','2221u','2222','2223','2224','2225','6801']);
const sales=new Set(['sale_ar','sale_bank','advance_sale','early_invoice','discount']);
const taxOnly=new Set(['advance_vat','defer_vat']);
const fmt=x=>x==null?'':x/100;
const hasNum=x=>x!=null&&x!==''&&Number.isFinite(Number(x));
const roundVat=e=>Math.round(cents(e.amount)*Number(e.rate||0)/(100+Number(e.rate||0)));
export function taxReview(records,calc,month) {
  const year=month.slice(0,4),quarter=Math.ceil(Number(month.slice(5))/3),
   qStart=year+'-'+String((quarter-1)*3+1).padStart(2,'0');
  const settings=calc.settings,from=settings.startDate,end=calc.end;
  const ref=new Map(records.map(r=>[r.id,r]));
  const issues=[],items=[],payments=[],staff=[],receipts=[],months=[];
  const tax=calc.tax;
  const monthActive=!!tax;
  const projectName=id=>ref.get(id)?.name||'';
  const fromDate=month+'-01'<from?from:month+'-01';
  const inMonth=d=>!!d&&d>=fromDate&&d<=end;
  function mark(level,title,detail,record=null,target='entries',source='') {
    issues.push({level,title,detail,recordId:record?.id||'',target,source:source||record?.doc||record?.code||record?.name||'本期'});
  }
  if(!monthActive)mark('检查','账套尚未启用','当前月份早于启用日 '+from+'。请切换月份或核对公司资料。',null,'settings');
  if(!settings.taxConfirmed||!settings.city||!settings.taxId)mark('检查','公司税务参数待确认','复核税号、登记地、一般计税适用性和优惠资格。',null,'settings');
  if(monthActive&&!tax.confirmed)mark('核对','月度税算待确认','核实其他税种、优惠和调整后，在本月税算中签认。',null,'tax');
  if(Number(year)>2027)mark('检查','需更新政策依据','请先核实税费规则及优惠有效期，再采用测算结果。',null,'tax');
  if(from>year+'-01-01'&&monthActive)mark('核对','本年账套从 '+from+' 启用','如有启用前业务，核对期初余额、留抵、预缴和本年累计数据。',null,'settings');
  for(const issue of calc.issues.filter(x=>x.level==='error'))mark('检查','账务检查未通过',issue.text,null,'reports');
  const reclassed=new Set(records.filter(r=>r.kind==='adjustment'&&r.vatSourceId&&r.date<=end).map(r=>r.vatSourceId));
  for(const r of records.filter(r=>r.kind==='adjustment'&&r.vatSourceId&&inMonth(r.date))){
    const s=ref.get(r.vatSourceId);
    items.push({date:r.date,doc:r.doc,type:'报销进项确认',project:projectName(r.projectId),contact:s?.merchant||ref.get(r.contactId)?.name||'',invoice:r.invoice,rate:'',gross:null,base:0,output:0,pending:0,input:cents(r.lines[0].debit),evidence:'齐全'});
  }
  const bills=records.filter(r=>r.kind==='projectReimbursement');
  const represented=new Set(),invoiceGroups=new Map();
  function invoiceMeta(way,no,source,record,target) {
    const clean=invoiceKey(no);
    if(!clean||!/[0-9]/.test(clean))return;
    const key=way+'|'+clean;
    if(!invoiceGroups.has(key))invoiceGroups.set(key,[]);
    invoiceGroups.get(key).push({source,record,target,date:record.date});
  }
  for(const bill of bills) {
    for(const [i,l] of (bill.lines||[]).entries()) {
      if(l.entryId)represented.add(l.entryId);
      if(!l.date||l.date>end)continue;
      const source=(bill.code||bill.id)+' / '+(i+1);
      invoiceMeta('采购',l.invoiceNumber,source,{...bill,date:l.date},'bill');
      if(!inMonth(l.date))continue;
      const obtained=l.receiptStatus==='已取得发票',markLine=(level,title,detail)=>mark(level,title,detail,bill,'bill',source);
      receipts.push([l.date,source,projectName(bill.projectId),l.category,l.merchant,fmt(cents(l.amount)),l.receiptStatus,l.invoiceNumber,hasNum(l.invoiceTax)?fmt(cents(l.invoiceTax)):'',l.vatReview,l.incomeTaxReview,bill.status==='draft'?'草稿，未入账':'已入账']);
      if(bill.status==='draft'){markLine('核对','报销单仍为草稿','单据未形成账务记录，核实是否需要入账。');continue;}
      if(!obtained)markLine('补证','报销票据待补','核对 '+(l.merchant||l.category||'报销项目')+' 的发票或其他合规凭证。');
      if(l.incomeTaxReview==='不可扣除')markLine('核对','所得税扣除受限','检查是否需纳税调增，系统不会自动修改企业所得税。');
      if(obtained&&(l.vatReview==='待确认'||l.incomeTaxReview==='待确认'))markLine('核对','报销税务判断未完成','分别核实进项抵扣与所得税税前扣除。');
      if(l.vatReview==='可抵扣'&&!reclassed.has(l.entryId)&&!ref.get(l.entryId)?.deductible)markLine('核对','核实报销进项入账','报销单标记可抵扣，关联明细未直接计入待认证。先核查是否已有汇总或调整凭证，避免重复。');
      if(l.category==='餐饮'&&l.vatReview==='可抵扣')markLine('检查','餐饮进项需复核','购进并直接用于消费的餐饮服务不能抵扣。请核对用途和税务判断。');
    }
  }
  for(const e of records.filter(r=>r.kind==='entry'&&r.date<=end)) {
    const info=typeInfo(e.type),cost=info?.[4]==='cost',sale=sales.has(e.type),only=taxOnly.has(e.type);
    const billChild=represented.has(e.id);
    if((sale||cost)&&!billChild)invoiceMeta(sale?'销售':'采购',e.invoice,e.doc||e.id,e,'entries');
    if(!inMonth(e.date))continue;
    const manualVat=hasNum(e.vat),v=manualVat?cents(e.vat):roundVat(e);
    const amount=cents(e.amount),sign=e.type==='discount'?-1:1;
    const name=projectName(e.projectId);
    const externalParty=ref.get(e.contactId)?.name||'';
    if(e.evidence==='待补'&&!billChild)mark('补证','凭证待补',(info?.[1]||'业务')+' · '+(name||externalParty||e.date),e);
    else if((sale||cost)&&!e.invoice&&!billChild)mark('核对','未填票号','核对未开票收入或合法扣除凭证，必要时补录票号。',e);
    if(sale&&manualVat&&Math.abs(v-roundVat(e))>1)mark('核对','销项税额与税率换算不符','票面金额与按含税额换算相差超过 1 分，请核对差额与红字记录。',e);
    if(cost&&e.deductible&&(!e.invoice||!v))mark('检查','待认证进项依据不完整','核对扣税凭证号码、税额、用途及所属期，不要仅凭支出金额确认抵扣。',e);
    if(sale||cost||only||['defer_sale','early_revenue','deduct_vat','transfer_vat'].includes(e.type)) {
      const base=sale?(amount-v)*sign:only&&Number(e.rate)>0?Math.round(amount*100/Number(e.rate)):0;
      const output=sale?v*sign:only?amount:0;
      const pending=cost&&e.deductible?v:0;
      const input=e.type==='deduct_vat'?amount:e.type==='transfer_vat'?-amount:0;
      const gross=only||input!==0?null:amount*sign;
      items.push({date:e.date,doc:e.doc||e.id,type:info?.[1]||e.type,project:name,contact:externalParty,invoice:e.invoice||'',rate:sale||only||cost?String(e.rate??''):'',gross,base,output,pending,input,evidence:e.evidence||''});
    }
    if(['pay_vat','pay_surcharge','pay_cit','pay_pit','pay_social'].includes(e.type))payments.push([e.date,e.doc||e.id,info?.[1],fmt(amount),e.evidence||'']);
    if(['advance_vat','early_invoice','defer_sale','defer_vat','discount','receive_advance'].includes(e.type))mark('核对','复核纳税时点或红字凭证',info?.[1]+' · 请核对合同、履约、开票及收款时间。',e);
  }
  for(const [key,list] of invoiceGroups) {
    if(list.length<2)continue;
    const recent=list.find(x=>inMonth(x.date));
    if(!recent)continue;
    mark('检查','同一'+key.split('|')[0]+'票号出现 '+list.length+' 次','票号 '+key.slice(key.indexOf('|')+1)+' · '+list.map(x=>x.source).slice(0,4).join('、')+'。请区分分摊与重复记账。',recent.record,recent.target,recent.source);
  }
  let pit=0;
  for(const group of ['payroll','labor'])for(const r of calc.people[group]){
    const salary=group==='payroll',date=salary?r.payDate:r.date;
    if(!inMonth(date))continue;
    pit+=r.tax||0;
    staff.push([date,salary?'工资':'劳务',r.doc||r.id,projectName(r.projectId),fmt(salary?r.grossCents:cents(r.gross)),fmt(r.tax),fmt(r.net),hasNum(r.actualPit)?'已录实扣':'依账本测算']);
    if(!hasNum(r.actualPit))mark('核对','个税实扣额未填写','核对扣缴端及实际付款，当前采用账本测算。',r,'people',r.doc||r.id);
    if(!salary&&r.evidence==='待补')mark('补证','劳务凭证待补','请补齐劳务凭证与实际付款资料。',r,'people',r.doc||r.id);
  }
  const totals={output:tax?.output,input:tax?.input,carry:tax?.carry,due:tax?.due,pit:monthActive?pit:null,bank:monthActive?calc.balance.bank:null};
  const ledger=[];
  for(const j of calc.journals.filter(j=>inMonth(j.date))) {
    const e=ref.get(j.source),taxLines=j.lines.filter(l=>taxLedger.has(l.account));
    if(!taxLines.length)continue;
    if(e?.kind==='adjustment'&&!e.vatSourceId)mark('核对','手工凭证涉及税费','复核税额、调整方向和销售额覆盖值。',e);
    for(const l of taxLines)ledger.push([j.date,e?.doc||j.source,e?.kind==='entry'?typeInfo(e.type)?.[1]:e?.kind==='labor'?'劳务':e?.kind==='payroll'?'工资':e?.kind==='adjustment'?(e.vatSourceId?'报销进项确认':'手工调整'):'系统计提或结转',l.account,fmt(Math.max(l.amount,0)),fmt(Math.max(-l.amount,0))]);
  }
  if(tax&&(total(items,i=>i.output)!==tax.output||total(items,i=>i.input)!==tax.input||total(items,i=>i.base)!==tax.sales))mark('检查','税务汇总与业务明细存在差额','核对手工凭证、销售额覆盖、启用日及转出。先解释差额，再采用数字。',null,'tax');
  for(const m of calc.taxes.filter(t=>t.month.startsWith(year))){
    months.push([m.month,fmt(m.sales),fmt(m.output),fmt(m.input),fmt(m.openingCarry),fmt(m.due),fmt(m.carry),fmt(m.surcharge),fmt(m.other),fmt(m.profit),fmt(m.adjustment),fmt(m.taxable),fmt(m.citCumulative),fmt(m.citProvision),m.confirmed?'已核对':'待核对']);
  }
  const qJournals=calc.journals.filter(j=>monthOf(j.date)>=qStart);
  const qTurnover=-total(qJournals,j=>taxItem(j.lines,'6001'));
  const qCost=total(qJournals,j=>taxItem(j.lines,'6401'));
  const quarterToDate={qTurnover,qCost,quarter,from:from>qStart+'-01'?from:qStart+'-01',complete:Number(month.slice(-2))%3===0&&from<=qStart+'-01'};
  const before=records.find(r=>r.kind==='taxPeriod'&&r.month===month)?.deskReview||{};
  const review={};
  for(const key of [...reconcileKeys.map(([k])=>k),'note'])review[key]=String(before[key]??'');
  issues.sort((a,b)=>['检查','补证','核对'].indexOf(a.level)-['检查','补证','核对'].indexOf(b.level));
  return {month,quarterToDate,monthActive,deadline:referenceDeadline(month),issues,items,payments,receipts,staff,totals,months,ledger,review,tax,ytd:calc.ytd,name:settings.name,fromDate,end};
}

export function reviewSheets(data,fields={}){
  const tax=data.tax,quarter=data.quarterToDate;
  const compare=reconciliations(data.totals,fields);
  if(compare.some(x=>x.error))throw Error('请先修正核对栏的金额。');
  const header=['所属期',data.month,'金额单位','人民币元'];
  const main=[
    ['项目','结果','来源与范围','复核提示'],header,
    ['账套',data.name,'导出时的业务快照','仅用于核对，不能直接申报'],
    ['所属期起点',data.fromDate,'按账套启用日截取','未含启用日前数据'],
    ['次月参考期限',data.deadline||'请查主管税务机关','限适用通知的税种','特殊延期按当地通知'],
    ['异常清单',data.issues.length,'含缺证、复核和参数提示','另查账实核对表的差额'],
    ['本月账面计税销售额',fmt(tax?.sales),'按纳税时点业务或人工覆盖','不一定等于会计收入'],
    ['本月销项税额',fmt(tax?.output),'依据已入账业务','核查提前开票与红字'],
    ['本月净进项',fmt(tax?.input),'已确认抵扣减转出及调整','待认证不计入'],
    ['上期留抵',fmt(tax?.openingCarry),'账本内部滚存','核对上期申报表'],
    ['本月增值税测算',fmt(tax?.due),'按一般计税简化测算','核对减免、预缴和特殊业务'],
    ['期末留抵测算',fmt(tax?.carry),'按账本测算','核对发票用途确认'],
    ['附加测算',fmt(tax?.surcharge),'按本期政策设置','核实地区与优惠'],
    ['工资和劳务个税',fmt(data.totals.pit),'按实际支付日','实际扣缴优先'],
    ['本季账面收入',fmt(quarter.qTurnover),'从 '+quarter.from+' 起',quarter.complete?'本季截至季末':'期间不完整'],
    ['本季账面营业成本',fmt(quarter.qCost),'已结转的主营业务成本','在制成本不在此列'],
    ['年内账面营业收入',fmt(data.ytd.revenue),'截至本月末','与利润表交叉复核'],
    ['年内账面营业成本',fmt(data.ytd.cost),'截至本月末','与利润表交叉复核'],
    ['年内利润总额',fmt(tax?.profit),'截至本月末','核对差异与亏损'],
    ['累计企业所得税测算',fmt(tax?.citCumulative),'账本估算的计提目标','未扣已预缴，不是申报应补税额'],
    ['本月所得税计提',fmt(tax?.citProvision),'账本本月增量','核查预缴、减免与亏损'],
    ['本期备注',String(fields.note||'').slice(0,300),'含当前尚未保存的输入','核对后留档']
  ];
  return [
    ['本期底稿',[28,34,36,40],main],
    ['账实核对',[24,25,24,24,22,40],[['核对项目','账本金额','外部核对值','外部减账本','核对状态','对照资料'],...compare.map(x=>[x.label,fmt(x.ledger),fmt(x.external),fmt(x.diff),x.diff==null?'待核对':x.diff?'有差额':'一致',x.hint])]],
    ['待办检查',[15,35,34,88],[['类别','事项','单据或范围','说明'],...data.issues.map(i=>[i.level,i.title,i.source,i.detail])]],
    ['业务与发票',[16,32,31,32,35,32,12,18,20,16,19,18,18],[['日期','内部单号','业务类型','项目','往来方','票号','税率 %','含税金额','计税销售额','销项','新增待认证','净进项变动','凭证状态'],...data.items.map(i=>[i.date,i.doc,i.type,i.project,i.contact,i.invoice,i.rate,fmt(i.gross),fmt(i.base),fmt(i.output),fmt(i.pending),fmt(i.input),i.evidence])]],
    ['报销核对',[16,32,30,15,30,18,18,32,18,18,18,20],[['发生日','单号与行号','项目','类型','原商家','报销金额','票据状态','发票号码','票面税额','进项抵扣','税前扣除','状态'],...data.receipts]],
    ['工资与劳务',[16,16,40,32,22,22,22,22],[['支付日','类型','内部记录号','项目','税前金额','个税','实发','个税来源'],...data.staff]],
    ['年内各月',[15,...Array(14).fill(22)],[['月份','计税销售额','销项','净进项','上期留抵','增值税测算','期末留抵','附加测算','其他税费','累计利润','本月纳税调整','累计应税估算','累计所得税估算','当月所得税计提','本月核对'],...data.months]],
    ['税费分录',[16,40,32,22,22,22],[['日期','来源编号','类别','会计科目编码','借方金额','贷方金额'],...data.ledger]],
    ['本月缴款记录',[16,32,32,22,20],[['支付日','内部单号','缴款业务','实付金额','凭证状态'],...data.payments]]
  ];
}

// Dependency-free OOXML, user text is always an inline string, never an executable formula.
const enc=new TextEncoder();
function textCell(v){
  return String(v??'').slice(0,32767).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'').replace(/_x([0-9a-f]{4})_/gi,'_x005F_x$1_').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0;});
function checksum(bytes){
  let crc=0xffffffff;
  for(const b of bytes)crc=(crc>>>8)^crcTable[(crc^b)&255];
  return (~crc)>>>0;
}
function zip(documents){
  const files=[],dir=[];let offset=0,dirSize=0;
  const header=(size,fields)=>{
    let bytes=new Uint8Array(size);const view=new DataView(bytes.buffer);
    for(const [at,value,bits] of fields)if(bits===32)view.setUint32(at,value,true);else view.setUint16(at,value,true);
    return bytes;
  };
  for(const [path,xml] of Object.entries(documents)){
    const filename=enc.encode(path),body=enc.encode(xml),n=body.length;
    const attributes=[[4,20],[6,0x800],[8,0],[10,0],[12,33],[14,checksum(body),32],[18,n,32],[22,n,32],[26,filename.length]];
    files.push(header(30,[[0,0x04034b50,32],...attributes]),filename,body);
    dir.push(header(46,[[0,0x02014b50,32],[4,20],...attributes.map(([at,...row])=>[at+2,...row]),[42,offset,32]]),filename);
    offset+=30+filename.length+n;dirSize+=46+filename.length;
    if(offset>0xf0000000)throw Error('数据过多，请分别按月导出。');
  }
  const count=dir.length/2;
  const end=header(22,[[0,0x06054b50,32],[8,count],[10,count],[12,dirSize,32],[16,offset,32]]);
  const bytes=new Uint8Array(offset+dirSize+22);
  let start=0;
  for(const part of [...files,...dir,end]){bytes.set(part,start);start+=part.length;}
  return bytes;
}
const mainNS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relPkg='http://schemas.openxmlformats.org/package/2006/relationships';
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
const pre='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const styles=pre+'<styleSheet xmlns="'+mainNS+'"><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF086B5C"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFF7F4"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">'+[0,1,2,3,4].map(i=>'<xf fontId="'+(i===1?1:0)+'" fillId="'+(i===1?2:i>2?3:0)+'" borderId="0" numFmtId="'+(i===2||i===4?4:0)+'" xfId="0" applyFill="1" applyFont="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>').join('')+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
export function taxWorkbook(data,fields={}){
  if(!data.monthActive)throw Error('当前月份早于账套启用日。');
  const sheets=reviewSheets(data,fields);
  const docs={
    '[Content_Types].xml':pre+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+mime+'styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+mime+'worksheet+xml"/>').join('')+'</Types>',
    '_rels/.rels':pre+'<Relationships xmlns="'+relPkg+'"><Relationship Id="rId1" Type="'+relNS+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':pre+'<workbook xmlns="'+mainNS+'" xmlns:r="'+relNS+'"><sheets>'+sheets.map(([name],i)=>'<sheet name="'+textCell(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':pre+'<Relationships xmlns="'+relPkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+relNS+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rIdStyles" Type="'+relNS+'/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':styles
  };
  for(const [i,[name,widths,rows]] of sheets.entries()){
    if(rows.length>1048576)throw Error('明细超过工作表行数上限。');
    const col=j=>String.fromCharCode(65+j);
    const dataXml=rows.map((row,r)=>{
      const lines=Math.max(1,...row.map((v,j)=>Math.ceil([...String(v??'')].reduce((x,c)=>x+(c.charCodeAt(0)>255?2:1),0)/(widths[j]-3))));
      return '<row r="'+(r+1)+'" ht="'+Math.min(406,Math.max(24,lines*18+6))+'" customHeight="1">'+row.map((v,j)=>{
        const isNumber=typeof v==='number'&&Number.isFinite(v);
        const style=r===0?1:(isNumber?2:0)+(r%2===0?2:0);
        const attrs='r="'+col(j)+(r+1)+'" s="'+style+'"';
        return isNumber?'<c '+attrs+'><v>'+v+'</v></c>':'<c '+attrs+' t="inlineStr"><is><t xml:space="preserve">'+textCell(v)+'</t></is></c>';
      }).join('')+'</row>';
    }).join('');
    docs['xl/worksheets/sheet'+(i+1)+'.xml']=pre+'<worksheet xmlns="'+mainNS+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+widths.map((width,j)=>'<col min="'+(j+1)+'" max="'+(j+1)+'" width="'+width+'" customWidth="1"/>').join('')+'</cols><sheetData>'+dataXml+'</sheetData>'+(i>0&&rows.length>1?'<autoFilter ref="A1:'+col(widths.length-1)+rows.length+'"/>':'')+'</worksheet>';
  }
  return zip(docs);
}
