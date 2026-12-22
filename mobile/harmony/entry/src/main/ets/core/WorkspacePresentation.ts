import { projectBucket } from './ProjectDisplay';
import { DataRecord, text } from './LedgerCore';

export function workspaceSteps(kind: string): string[] {
  if (kind === 'entry') return ['业务信息','关联资料','票据附件'];
  if (kind === 'project') return ['项目资料','金额合作','制作进度'];
  return ['基本资料','开票收款','联系邮寄'];
}
export function filterProjects(records: DataRecord[], query: string, status: string): DataRecord[] {
  const needle = query.trim().toLowerCase();
  return records.filter((r:DataRecord)=>(status === '全部项目' || projectBucket(r) === status) && (!needle || (text(r,'name')+' '+text(r,'code')).toLowerCase().includes(needle)));
}
export function projectActivity(records: DataRecord[], kind: string, id: string): DataRecord[] {
  if (!id || !['project','contact'].includes(kind)) return [];
  return records.filter((r:DataRecord)=>text(r,'kind') === 'entry' && text(r,kind === 'project' ? 'projectId' : 'contactId') === id).sort((a:DataRecord,b:DataRecord)=>text(b,'date').localeCompare(text(a,'date')));
}
export function entrySummary(records: DataRecord[]): string { return records.length + ' 笔业务 · 金额按实际业务分别查看'; }
