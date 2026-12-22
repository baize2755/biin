import { DataRecord, text, validDate, parseCents, rateNumber } from './LedgerCore';
import { recordArray, copyRecord } from './ContractForms';

export interface ContractIssue { field: string; message: string; }
export function baseContractIssue(form: Record<string,string>, records: DataRecord[]): ContractIssue | undefined {
  if (!(form['name'] || '').trim()) return {field:'name',message:'请填写合同名称'};
  if ((form['name'] || '').trim().length > 240) return {field:'name',message:'合同名称不超过240字'};
  for (const key of ['projectId','contactId']) {
    const kind = key === 'projectId' ? 'project' : 'contact';
    if (!records.some((r:DataRecord)=>text(r,'kind') === kind && text(r,'id') === form[key])) return {field:key,message:key === 'projectId' ? '请选择所属项目' : '请选择合作方'};
  }
  try { parseCents(form['amount'] || '',true); } catch (_) { return {field:'amount',message:'请填写有效的含税金额，最多两位小数'}; }
  for (const key of ['rate','depositRate']) { try { rateNumber(form[key] || '0'); } catch (_) { return {field:key,message:key === 'rate' ? '税率范围为0至100' : '首款比例范围为0至100'}; } }
  if (form['signDate'] && !validDate(form['signDate'])) return {field:'signDate',message:'请重新选择有效的签约日期'};
  return undefined;
}
export function stableEditorValue(value: Object): string {
  return JSON.stringify(value); // editor fields are emitted in a fixed key order
}
export function dueMilestones(contracts: DataRecord[], today: string): DataRecord[] {
  const rows: DataRecord[] = [];
  for (const contract of contracts) {
    if (['已完结','已终止'].includes(text(contract,'status'))) continue;
    let position = 0;
    for (const milestone of recordArray(contract,'milestones')) {
      if (milestone['done'] !== true) {
        const row = copyRecord(milestone); row['contractId'] = text(contract,'id'); row['contractName'] = text(contract,'name'); row['position'] = position;
        row['overdue'] = !!text(milestone,'dueDate') && text(milestone,'dueDate') < today; rows.push(row);
      }
      position++;
    }
  }
  return rows.sort((a:DataRecord,b:DataRecord)=>(text(a,'dueDate') || '9999').localeCompare(text(b,'dueDate') || '9999'));
}
export function mergeLocatedFields(existing: DataRecord[], candidates: DataRecord[]): DataRecord[] {
  const result: DataRecord[] = existing.map((r:DataRecord)=>copyRecord(r));
  for (const candidate of candidates) {
    const exists = result.some((f:DataRecord)=>(!!text(candidate,'id') && text(f,'id') === text(candidate,'id')) || (text(f,'part') === text(candidate,'part') && Number(f['paragraph']) === Number(candidate['paragraph']) && Number(f['start']) < Number(candidate['start']) + text(candidate,'original').length && Number(candidate['start']) < Number(f['start']) + text(f,'original').length));
    if (!exists && result.length < 200) result.push(copyRecord(candidate));
  }
  return result;
}
