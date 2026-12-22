import { DataRecord, LedgerError, text, validDate } from './LedgerCore';
import { copyRecord } from './ContractForms';

export const PROJECT_ADDON:string='projectAddon';
export const ADDON_STATES:string[]=['待确认','进行中','已完成','已取消'];

const SOURCE_LABELS:Record<string,string>={
  'signed':'按已签客户增补计入',
  'provisional':'按增项报价暂计',
  'pending':'待确认，未计入',
  'cancelled':'已取消，未计入',
  'terminated':'客户增补已终止，未计入',
  'future':'尚未生效，未计入'
};
const SIGNED_STATES:string[]=['已签署','履约中','已完结'];

export interface IncludedAddonAmount {
  id:string;
  source:string;
  cents:number;
}

export interface ProjectContractAmounts {
  baseCents:number;
  signedCents:number;
  provisionalCents:number;
  pendingCents:number;
  totalCents:number;
  addons:IncludedAddonAmount[];
}

export function addonInclusionLabel(source:string):string{
  const label=SOURCE_LABELS[source];
  return typeof label==='string'?label:'';
}

export function addonDate(now:Date=new Date()):string{
  return new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
}

export function addonsForProject(records:DataRecord[],projectId:string):DataRecord[]{
  if(!projectId)return [];
  return records.filter((row:DataRecord)=>text(row,'kind')===PROJECT_ADDON&&text(row,'projectId')===projectId)
    .sort((a:DataRecord,b:DataRecord)=>text(b,'requestedOn').localeCompare(text(a,'requestedOn'))||text(a,'name').localeCompare(text(b,'name')));
}

export function addonForEntry(entry:DataRecord,records:DataRecord[]):string{
  const contract=records.find((row:DataRecord)=>text(row,'kind')==='contract'&&text(row,'id')===text(entry,'contractId'));
  return text(entry,'addonId')||(contract?text(contract,'addonId'):'');
}

export function addonQuoteCents(quote:string):number{
  if(!/^\d{1,11}(?:\.\d{1,2})?$/.test(quote))return NaN;
  const cents=Math.round(Number(quote)*100);
  return cents<=1000000000000?cents:NaN;
}

// For the read-only headline and for older servers that lack the projected
// summary. Write validation and journal attribution remain on the server.
export function addonContractAmounts(records:DataRecord[],projectId:string,asOf:string=addonDate()):ProjectContractAmounts|undefined{
  const project=records.find((row:DataRecord)=>text(row,'kind')==='project'&&text(row,'id')===projectId);
  if(!project||!text(project,'contract'))return undefined;
  const baseCents=Math.round((Number(project['contract'])||0)*100);
  const result:ProjectContractAmounts={baseCents:baseCents,signedCents:0,provisionalCents:0,pendingCents:0,totalCents:baseCents,addons:[]};
  const linked=new Map<string,Map<string,DataRecord>>();
  for(const row of records){
    const addonId=text(row,'addonId');
    if(text(row,'kind')!=='contract'||text(row,'role')!=='乙方'||!addonId)continue;
    const group=linked.get(addonId)||new Map<string,DataRecord>();
    group.set(text(row,'id'),row);
    linked.set(addonId,group);
  }
  const seen=new Set<string>();
  for(const addon of records){
    const id=text(addon,'id');
    if(text(addon,'kind')!==PROJECT_ADDON||text(addon,'projectId')!==projectId||seen.has(id))continue;
    seen.add(id);
    const customers=Array.from((linked.get(id)||new Map<string,DataRecord>()).values())
      .filter((row:DataRecord)=>text(row,'projectId')===projectId);
    const signed=customers.filter((row:DataRecord)=>SIGNED_STATES.includes(text(row,'status')));
    const effective=signed.filter((row:DataRecord)=>!text(row,'signDate')||text(row,'signDate')<=asOf);
    const quote=addonQuoteCents(text(addon,'quotedAmount'))||0;
    const status=text(addon,'status');
    let source='pending',cents=0;
    if(status==='已取消')source='cancelled';
    else if(effective.length){
      source='signed';
      cents=effective.reduce((sum:number,row:DataRecord)=>sum+Math.round(Number(row['amount'])*100),0);
      result.signedCents+=cents;
    }else if(customers.some((row:DataRecord)=>text(row,'status')==='已终止'))source='terminated';
    else if(signed.length||text(addon,'requestedOn')>asOf)source='future';
    else if(['进行中','已完成'].includes(status)){
      source='provisional';
      cents=quote;
      result.provisionalCents+=cents;
    }else result.pendingCents+=quote;
    result.addons.push({id:id,source:source,cents:cents});
    result.totalCents+=cents;
  }
  return result;
}

export function makeAddon(input:DataRecord,records:DataRecord[]):DataRecord{
  const projectId=text(input,'projectId');
  if(!records.some((row:DataRecord)=>text(row,'kind')==='project'&&text(row,'id')===projectId)){
    throw new LedgerError('请选择增项所属的主项目');
  }
  const name=text(input,'name').trim(),note=text(input,'note').trim(),quoted=text(input,'quotedAmount').trim();
  const status=text(input,'status'),requestedOn=text(input,'requestedOn');
  if(!name||name.length>120)throw new LedgerError('请填写 120 字以内的增项名称');
  if(!validDate(requestedOn)||!ADDON_STATES.includes(status))throw new LedgerError('请选择有效的需求日期和增项状态');
  if(note.length>4000)throw new LedgerError('增项范围和备注最多 4000 字');
  const cents=addonQuoteCents(quoted);
  if(quoted&&!Number.isFinite(cents))throw new LedgerError('增项报价须为有效金额，最多两位小数');
  const result=copyRecord(input);
  result['kind']=PROJECT_ADDON;
  result['name']=name;
  result['quotedAmount']=quoted?(cents/100).toFixed(2):'';
  result['note']=note;
  return result;
}

export function addonCandidates(records:DataRecord[],addon:DataRecord):DataRecord[]{
  const id=text(addon,'id'),projectId=text(addon,'projectId');
  if(!id||!projectId)return [];
  const parents=new Set<string>(),conflicts=new Set<string>();
  for(const row of records){
    const kind=text(row,'kind'),baseId=text(row,'baseContractId');
    if(kind==='contract'&&baseId)parents.add(baseId);
    const entryAddon=text(row,'addonId'),contractId=text(row,'contractId');
    if(kind==='entry'&&contractId&&entryAddon&&entryAddon!==id)conflicts.add(contractId);
  }
  return records.filter((row:DataRecord)=>{
    const contractId=text(row,'id');
    return text(row,'kind')==='contract'&&text(row,'projectId')===projectId&&!text(row,'addonId')&&
      !text(row,'baseContractId')&&!parents.has(contractId)&&!conflicts.has(contractId)&&text(row,'status')!=='已终止';
  });
}

function matchesMainContract(row:DataRecord,candidate:DataRecord):boolean{
  return text(row,'kind')==='contract'&&text(row,'id')!==text(candidate,'id')&&!text(row,'addonId')&&
    text(row,'projectId')===text(candidate,'projectId')&&text(row,'contactId')===text(candidate,'contactId')&&
    text(row,'role')===text(candidate,'role');
}

export function addonMainContracts(records:DataRecord[],candidate:DataRecord):DataRecord[]{
  return records.filter((row:DataRecord)=>matchesMainContract(row,candidate)&&text(row,'status')!=='已终止');
}

export function linkAddonContract(records:DataRecord[],addonId:string,contractId:string,baseId:string=''):DataRecord{
  const addon=records.find((row:DataRecord)=>text(row,'kind')===PROJECT_ADDON&&text(row,'id')===addonId);
  const candidate=addon?addonCandidates(records,addon).find((row:DataRecord)=>text(row,'id')===contractId):undefined;
  if(!candidate)throw new LedgerError('请重新选择同项目、未关联增项的合同。');
  if(baseId&&!records.some((row:DataRecord)=>text(row,'id')===baseId&&matchesMainContract(row,candidate))){
    throw new LedgerError('请选择同项目、同合作方和同我方角色的主合同');
  }
  const result=copyRecord(candidate);
  result['addonId']=addonId;
  result['baseContractId']=baseId;
  return result;
}
