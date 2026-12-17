import { DataRecord, text, localDate, validDate, parseCents, rateNumber, LedgerError } from './LedgerCore';

export const PARTY_KEYS: string[] = ['name','taxId','address','phone','bank','bankAccount','representative','mailAddress','contactName','contactPhone','email','postcode'];
export const PARTY_LABELS: string[] = ['单位名称','税号','注册地址','开票电话','开户银行','银行账号','签约代表','邮寄地址','联系人 / 收件人','联系手机','邮箱','邮编'];
export const CONTRACT_FIELDS: string[] = ['name','role','status','projectId','contactId','addonId','baseContractId','amount','rate','depositRate','signDate','bodyNumber','templateId','note'];
export const CONTRACT_STATES: string[] = ['草稿','待签署','已签署','履约中','已完结','已终止'];
export const IN_PAY: string[] = ['sale_bank','receive_ar','receive_advance'];
export const OUT_PAY: string[] = ['vendor_bank','pay_vendor','prepay_vendor'];
export function copyRecord(record: DataRecord): DataRecord { return JSON.parse(JSON.stringify(record)) as DataRecord; }
export function withoutKeys(record: DataRecord, keys: string[]): DataRecord {
  const result: DataRecord = {};
  for (const key of Object.keys(record)) {
    if (!keys.includes(key)) result[key] = record[key];
  }
  return result;
}
export function recordArray(record: DataRecord, key: string): DataRecord[] { return Array.isArray(record[key]) ? record[key] as DataRecord[] : []; }
export function stringValues(record: DataRecord, key: string): Record<string,string> { return record[key] && typeof record[key] === 'object' ? record[key] as Record<string,string> : {}; }
export function newContract(id: string, projectId: string = ''): DataRecord {
  return { id:id, kind:'contract', code:'', name:'', role:'乙方', status:'草稿', projectId:projectId, contactId:'', templateId:'', amount:'', rate:'6', depositRate:'20', signDate:'', bodyNumber:'', values:{}, milestones:[], note:'' };
}
export function contractForm(record: DataRecord): Record<string,string> {
  const values: Record<string,string> = {};
  for (const key of CONTRACT_FIELDS) values[key] = text(record,key);
  return values;
}
export function buildContract(original: DataRecord, values: Record<string,string>, fill: Record<string,string>, milestones: DataRecord[], records: DataRecord[]): DataRecord {
  const result = copyRecord(original);
  if (!text(original,'id') || text(original,'kind') !== 'contract') throw new LedgerError('合同记录无效');
  for (const key of CONTRACT_FIELDS) result[key] = (values[key] || '').trim();
  if (!text(result,'name') || text(result,'name').length > 240) throw new LedgerError('请填写240字以内的合同名称');
  if (!['甲方','乙方'].includes(text(result,'role')) || !CONTRACT_STATES.includes(text(result,'status'))) throw new LedgerError('合同角色或状态无效');
  for (const pair of [['projectId','project'],['contactId','contact']]) {
    if (!records.some((r:DataRecord) => text(r,'id') === text(result,pair[0]) && text(r,'kind') === pair[1])) throw new LedgerError('请选择已同步的项目与合作方');
  }
  const addonId=text(result,'addonId'),baseContractId=text(result,'baseContractId');
  if(addonId&&!records.some((row:DataRecord)=>text(row,'kind')==='projectAddon'&&text(row,'id')===addonId&&text(row,'projectId')===text(result,'projectId')))
    throw new LedgerError('所选增项必须归属本项目');
  if(baseContractId){
    const base=records.find((row:DataRecord)=>text(row,'kind')==='contract'&&text(row,'id')===baseContractId);
    if(!addonId||!base||text(base,'id')===text(result,'id')||text(base,'addonId')||['projectId','contactId','role'].some((key:string)=>text(base,key)!==text(result,key)))
      throw new LedgerError('主合同须与增补合同属于同一项目、合作方和我方角色');
  }
  const omitted: string[] = [];
  if (!addonId) omitted.push('addonId');
  if (!baseContractId) omitted.push('baseContractId');
  result['amount'] = (parseCents(text(result,'amount'),true) / 100).toFixed(2);
  result['rate'] = rateNumber(text(result,'rate') || '0'); result['depositRate'] = rateNumber(text(result,'depositRate') || '0');
  if (text(result,'signDate') && !validDate(text(result,'signDate'))) throw new LedgerError('签约日期无效');
  if (text(result,'note').length > 4000 || text(result,'bodyNumber').length > 240) throw new LedgerError('合同备注或正文编号过长');
  const template = records.find((r:DataRecord) => text(r,'kind') === 'contractTemplate' && text(r,'id') === text(result,'templateId'));
  if (text(result,'templateId') && (!template || (text(template,'role') !== '通用' && text(template,'role') !== text(result,'role')))) throw new LedgerError('模板不存在或适用角色不符');
  if (template && template['archived'] === true && text(original,'templateId') !== text(template,'id')) throw new LedgerError('请先恢复已归档模板');
  const allValues: Record<string,string> = {};
  for (const key of Object.keys(fill)) { if (typeof fill[key] !== 'string' || fill[key].length > 4000) throw new LedgerError('单项填充文字不超过4000字'); allValues[key] = fill[key]; }
  if (milestones.length > 30) throw new LedgerError('最多30个履约节点');
  let total = 0;
  for (const milestone of milestones) {
    if (!text(milestone,'name').trim()) throw new LedgerError('请填写履约节点名称');
    total += parseCents(text(milestone,'amount') || '0',true);
    if (text(milestone,'dueDate') && !validDate(text(milestone,'dueDate'))) throw new LedgerError('履约日期无效');
  }
  if (total > parseCents(text(result,'amount'),true)) throw new LedgerError('履约节点合计不能超过合同含税总额');
  result['values'] = allValues; result['milestones'] = milestones;
  return omitted.length ? withoutKeys(result, omitted) : result;
}
export function templateUsage(template: DataRecord, records: DataRecord[]): number {
  const id = text(template,'id'), hash = text(template,'sha256');
  const ids: string[] = records.filter((r:DataRecord) => text(r,'kind') === 'contract' && text(r,'templateId') === id).map((r:DataRecord) => text(r,'id'));
  for (const r of records) if (text(r,'kind') === 'contractEvent' && text(r,'eventType') === 'version' && (text(r,'templateId') === id || (!text(r,'templateId') && !!hash && text(r,'templateHash') === hash)) && !ids.includes(text(r,'contractId'))) ids.push(text(r,'contractId'));
  return ids.length;
}
export function upperMoney(amount: string): string {
  let n: number; try { n=parseCents(amount,true); } catch (_) { return ''; }
  const digits='零壹贰叁肆伍陆柒捌玖', integer=Math.floor(n/100), s=String(integer); let value='';
  for(let i=0;i<s.length;i++){const k=s.length-i-1,d=Number(s[i]);if(d)value+=digits[d]+['','拾','佰','仟'][k%4];else if(value&&!value.endsWith('零')&&k%4)value+='零';if(k%4===0){value=value.replace(/零$/,'');if(k===8)value+='亿';if(k===4&&Number(s.slice(Math.max(0,i-3),i+1)))value+='万';}}
  value=(value||'零')+'元';const j=Math.floor(n%100/10),f=n%10;if(j)value+=digits[j]+'角';else if(f)value+='零';if(f)value+=digits[f]+'分';else value+='整';return value;
}
export function bindingKeys(): string[] {
  const result: string[] = [''];
  for(const party of ['partyA','partyB'])for(const key of PARTY_KEYS)result.push(party+'.'+key);
  return result.concat(['project.name','contract.name','contract.amount','contract.bodyNumber','contract.signDate','finance.gross','finance.net','finance.grossUpper','finance.netUpper','finance.taxRate','finance.depositRate','finance.deposit','finance.depositUpper','finance.balanceRate','finance.balance','finance.balanceUpper']);
}
export function bindingLabel(binding: string): string {
  if (!binding) return '手工填写';
  const pair=binding.split('.'), index=PARTY_KEYS.indexOf(pair[1]);
  if (['partyA','partyB'].includes(pair[0]) && index>=0) return (pair[0]==='partyA'?'甲方':'乙方')+' · '+PARTY_LABELS[index];
  const labels: Record<string,string> = {'project.name':'项目名称','contract.name':'合同名称','contract.amount':'合同含税额','contract.bodyNumber':'合同正文编号','contract.signDate':'签约日期','finance.gross':'含税总价','finance.net':'不含税总价','finance.grossUpper':'含税大写','finance.netUpper':'不含税大写','finance.taxRate':'税率','finance.depositRate':'首款比例','finance.deposit':'首款金额','finance.depositUpper':'首款大写','finance.balanceRate':'尾款比例','finance.balance':'尾款金额','finance.balanceUpper':'尾款大写'};
  return labels[binding] || binding;
}
export function autofillContract(contract: DataRecord, fields: DataRecord[], records: DataRecord[], current: Record<string,string>, replace: boolean = false): Record<string,string> {
  const result: Record<string,string> = JSON.parse(JSON.stringify(current)) as Record<string,string>;
  const company=records.find((r:DataRecord)=>text(r,'kind')==='settings') || {};
  const contact=records.find((r:DataRecord)=>text(r,'id')===text(contract,'contactId')) || {};
  const project=records.find((r:DataRecord)=>text(r,'id')===text(contract,'projectId')) || {};
  let gross=0;try{gross=parseCents(text(contract,'amount'),true);}catch(_){}
  const rate=Number(contract['rate']||0),pct=Number(contract['depositRate']||0),net=Math.round(gross*100/(100+rate)),deposit=Math.round(gross*pct/100);
  const finances: Record<string,string> = { "gross":(gross/100).toFixed(2),"net":(net/100).toFixed(2),"grossUpper":upperMoney((gross/100).toFixed(2)),"netUpper":upperMoney((net/100).toFixed(2)),"taxRate":rate+'%',"depositRate":pct+'%',"deposit":(deposit/100).toFixed(2),"depositUpper":upperMoney((deposit/100).toFixed(2)),"balanceRate":(100-pct)+'%',"balance":((gross-deposit)/100).toFixed(2),"balanceUpper":upperMoney(((gross-deposit)/100).toFixed(2)) };
  for(const field of fields){
    const id=text(field,'id');if(field['enabled']===false || (!replace && result[id] && result[id]!==text(field,'original')))continue;
    const pair=text(field,'binding').split('.');let candidate='';
    if(['partyA','partyB'].includes(pair[0])){const ours=(pair[0]==='partyA'&&text(contract,'role')==='甲方')||(pair[0]==='partyB'&&text(contract,'role')==='乙方');if(!ours || company['profileVerified']===true || !['address','bank'].includes(pair[1]))candidate=text(ours?company:contact,pair[1]);}
    else if(pair[0]==='project')candidate=text(project,pair[1]);
    else if(pair[0]==='contract'&&['name','amount','bodyNumber','signDate'].includes(pair[1]))candidate=text(contract,pair[1]);
    else if(pair[0]==='finance')candidate=finances[pair[1]] || '';
    if(candidate){const prefix=text(field,'original').match(/^(￥|¥|人民币)/);result[id]=prefix && !/^(￥|¥|人民币)/.test(candidate)?prefix[1]+candidate:candidate;}
  }
  return result;
}
export function addTemplateField(template: DataRecord, paragraph: DataRecord, original: string, label: string, start: number, binding: string, id: string): DataRecord {
  if(!original || !label.trim() || !Number.isInteger(start) || start<0 || text(paragraph,'text').slice(start,start+original.length)!==original)throw new LedgerError('请从所选段落定位连续原文，并填写字段名称');
  const fields=recordArray(template,'fields');
  if(fields.length>=200)throw new LedgerError('模板最多200个字段');
  if(fields.some((f:DataRecord)=>text(f,'part')===text(paragraph,'part')&&Number(f['paragraph'])===Number(paragraph['index'])&&start<Number(f['start'])+text(f,'original').length&&start+original.length>Number(f['start'])))throw new LedgerError('字段与已有位置重叠');
  const result=copyRecord(template);const field: DataRecord = { id:id,part:text(paragraph,'part'),paragraph:Number(paragraph['index']),start:start,original:original,label:label.trim(),binding:binding,enabled:true };
  result['fields']=fields.concat([field]);return result;
}
export function paymentSources(contract: DataRecord, records: DataRecord[]): DataRecord[] {
  const types=text(contract,'role')==='乙方'?IN_PAY.concat(['refund_client','refund_advance']):OUT_PAY.concat(['refund_vendor']);
  return records.filter((r:DataRecord)=>text(r,'kind')==='entry'&&text(r,'projectId')===text(contract,'projectId')&&text(r,'contactId')===text(contract,'contactId')&&types.includes(text(r,'type')));
}
export function allocationAvailable(entry: DataRecord, records: DataRecord[], eventId: string = '', type: string = 'payment'): number {
  const used=records.filter((r:DataRecord)=>text(r,'kind')==='contractEvent'&&text(r,'eventType')===type&&text(r,'id')!==eventId&&(type==='payment'?text(r,'entryId')===text(entry,'id'):text(r,'invoiceEntryId')===text(entry,'id')&&text(r,'status')==='有效')).reduce((sum:number,r:DataRecord)=>sum+parseCents(text(r,'amount'),true),0);
  return parseCents(text(entry,'amount'),true)-used;
}
export function buildContractEvent(original: DataRecord, values: Record<string,string>, contract: DataRecord, records: DataRecord[], attachments: Object[] = []): DataRecord {
  const result=copyRecord(original);let evidence=attachments;for(const key of ['date','number','amount','color','status','entryId','invoiceEntryId','note'])if(values[key]!==undefined)result[key]=values[key].trim();
  if(!validDate(text(result,'date')))throw new LedgerError('登记日期无效');
  const kind=text(result,'eventType');if(!['payment','invoice','note'].includes(kind))throw new LedgerError('此记录不能覆盖，请新增版本或原件');
  result['contractId']=text(contract,'id');
  if(kind==='invoice'){
    if(!text(result,'number')||!['蓝字','红字'].includes(text(result,'color'))||!['有效','作废'].includes(text(result,'status')))throw new LedgerError('请填写发票号、红蓝字和状态');
    const existing=records.some((r:DataRecord)=>text(r,'id')!==text(result,'id')&&text(r,'kind')==='contractEvent'&&text(r,'eventType')==='invoice'&&text(r,'contractId')===text(contract,'id')&&text(r,'number')===text(result,'number')&&text(r,'status')==='有效');
    if(existing&&text(result,'status')==='有效')throw new LedgerError('本合同已登记同一发票号');
  }
  if(kind!=='note'){
    const amount=parseCents(text(result,'amount'));result['amount']=(amount/100).toFixed(2);
    const sourceId=text(result,kind==='payment'?'entryId':'invoiceEntryId');
    if(kind==='payment'||sourceId){
      const source=records.find((r:DataRecord)=>text(r,'kind')==='entry'&&text(r,'id')===sourceId);
      if(!source||text(source,'projectId')!==text(contract,'projectId')||text(source,'contactId')!==text(contract,'contactId'))throw new LedgerError('请选择同项目、同合作方的原流水');
      if(kind==='payment'&&!paymentSources(contract,records).some((r:DataRecord)=>text(r,'id')===sourceId))throw new LedgerError('流水方向与合同角色不符');
      if(kind==='invoice'){if(text(source,'invoice')!==text(result,'number'))throw new LedgerError('发票号与关联账务不一致');evidence=recordArray(source,'attachments');}
      if((kind==='payment'||text(result,'status')==='有效')&&amount>allocationAvailable(source,records,text(result,'id'),kind))throw new LedgerError('分摊金额超过原流水尚可分配的金额');
    }
  }
  if(text(result,'note').length>4000)throw new LedgerError('备注不超过4000字');
  result['attachments']=evidence;return result;
}
