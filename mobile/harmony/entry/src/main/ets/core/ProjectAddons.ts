import { DataRecord, LedgerError, parseCents, text, validDate } from './LedgerCore';

export const PROJECT_ADDON:string='projectAddon';
export const ADDON_STATES:string[]=['待确认','进行中','已完成','已取消'];

export function addonsForProject(records:DataRecord[],projectId:string):DataRecord[]{
  if(!projectId)return [];
  return records.filter((row:DataRecord)=>text(row,'kind')===PROJECT_ADDON&&text(row,'projectId')===projectId)
    .sort((a:DataRecord,b:DataRecord)=>text(b,'requestedOn').localeCompare(text(a,'requestedOn'))||text(a,'name').localeCompare(text(b,'name')));
}

export function addonForEntry(entry:DataRecord,records:DataRecord[]):string{
  const contract=records.find((row:DataRecord)=>text(row,'kind')==='contract'&&text(row,'id')===text(entry,'contractId'));
  return text(entry,'addonId')||(contract?text(contract,'addonId'):'');
}

export function makeAddon(input:DataRecord):DataRecord{
  const name=text(input,'name').trim(),note=text(input,'note').trim(),quoted=text(input,'quotedAmount').trim();
  const status=text(input,'status'),requestedOn=text(input,'requestedOn');
  if(!name||name.length>120)throw new LedgerError('填写 120 字以内的增项名称');
  if(!validDate(requestedOn)||!ADDON_STATES.includes(status))throw new LedgerError('请选择需求日期和增项状态');
  if(note.length>4000)throw new LedgerError('增项范围和备注最多 4000 字');
  const amount=quoted?(parseCents(quoted,true)/100).toFixed(2):'';
  return {'id':text(input,'id'),'kind':PROJECT_ADDON,'projectId':text(input,'projectId'),
    'name':name,'requestedOn':requestedOn,'status':status,'quotedAmount':amount,'note':note};
}
