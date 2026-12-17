import { ENTRY_TYPES, EntryType, requiresOriginalRate } from './BusinessCatalog';
export { ENTRY_TYPES, EntryType } from './BusinessCatalog';
// Platform-independent business boundary; also executed by Node's TypeScript loader.
// Keep the full cloud record: fields unknown to this client survive every edit.
export type DataRecord = Record<string, Object>;

export class LedgerError extends Error {
  status: number;
  constructor(message: string, status: number = 0) { super(message); this.status = status; }
}
export interface LedgerPage { records: DataRecord[]; revision: number; next: string | null; }
export interface Snapshot { records: DataRecord[]; revision: number; fetchedAt: number; }
export interface Gateway {
  page(cursor: string): Promise<LedgerPage>;
  save(revision: number, record: DataRecord): Promise<number>;
}
export interface DraftRepository {
  put(draft: Draft): Promise<void>;
  list(scope: string): Promise<Draft[]>;
  remove(id: string, scope: string): Promise<void>;
}
export class Draft {
  id: string = '';
  scope: string = '';
  recordJSON: string = '';
  baseJSON: string = '';
  state: string = 'pending';
  error: string = '';
  createdAt: number = 0;
}
export class EntryInput {
  id: string = '';
  date: string = '';
  doc: string = '';
  type: string = 'receive_advance';
  amount: string = '';
  contactId: string = '';
  projectId: string = '';
  contractId: string = '';
  rate: string = '';
  vat: string = '';
  invoice: string = '';
  deductible: boolean = false;
  evidence: string = '待补';
  memo: string = '';
}
export function text(record: DataRecord, key: string): string {
  const value = record[key]; return value === undefined || value === null ? '' : String(value);
}
export function localDate(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function parseCents(input: string, allowZero: boolean = false): number {
  const value = input.trim();
  if (!/^(0|[1-9]\d{0,10})(\.\d{1,2})?$/.test(value)) throw new LedgerError('金额请填正数，最多两位小数');
  const parts = value.split('.');
  const cents = Number(parts[0]) * 100 + Number((parts[1] || '').padEnd(2, '0'));
  if ((!allowZero && cents === 0) || cents > 1000000000000) throw new LedgerError('金额超出允许范围');
  return cents;
}
export function formatMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(Math.round(cents));
  return sign + String(Math.floor(absolute / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + String(absolute % 100).padStart(2, '0');
}
export function rateNumber(value: string): number {
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(value.trim())) throw new LedgerError('请按票面填写税率，范围 0–100');
  const rate = Number(value); if (rate > 100) throw new LedgerError('税率不能大于 100'); return rate;
}
export function entryType(key: string): EntryType {
  const type = ENTRY_TYPES.find((item: EntryType) => item.key === key);
  if (!type) throw new LedgerError('请选择有效的业务场景'); return type;
}
export function buildEntry(originalJSON: string, input: EntryInput, records: DataRecord[]): DataRecord {
  if (!input.type) throw new LedgerError('请按实际业务选择场景');
  const type = entryType(input.type);
  if (!/^[\w-]{1,100}$/.test(input.id)) throw new LedgerError('记录编号无效');
  if (!validDate(input.date)) throw new LedgerError('日期格式为 YYYY-MM-DD，且必须是有效日期');
  const original: DataRecord = originalJSON ? JSON.parse(originalJSON) as DataRecord : {};
  const doc: string = text(original, 'doc') || input.doc.trim();
  if (!doc) throw new LedgerError('内部单据号尚未生成，请重新打开表单');
  if (!records.some((r: DataRecord) => text(r, 'id') === input.contactId && text(r, 'kind') === 'contact')) throw new LedgerError('请先选择往来方');
  if (type.project && !input.projectId) throw new LedgerError('此业务必须关联项目');
  if (input.projectId && !records.some((r: DataRecord) => text(r, 'id') === input.projectId && text(r, 'kind') === 'project')) throw new LedgerError('关联项目不存在');
  if (input.contractId) {
    const contract = records.find((r: DataRecord) => text(r, 'id') === input.contractId && text(r, 'kind') === 'contract');
    if (!contract || (text(contract, 'projectId') && text(contract, 'projectId') !== input.projectId) ||
      (text(contract, 'contactId') && text(contract, 'contactId') !== input.contactId)) throw new LedgerError('关联合同与当前项目或往来方不一致');
  }
  if (!['齐全', '待补', '无需发票'].includes(input.evidence)) throw new LedgerError('请选择有效的凭证状态');
  if (records.some((r: DataRecord) => ['entry', 'labor', 'adjustment'].includes(text(r, 'kind')) && text(r, 'doc') === doc && text(r, 'id') !== input.id)) throw new LedgerError('凭证编号已使用');
  const record: DataRecord = originalJSON ? JSON.parse(originalJSON) as DataRecord : {};
  if (originalJSON && (text(record, 'id') !== input.id || text(record, 'kind') !== 'entry')) throw new LedgerError('原记录不匹配');
  const previousType: string = text(record, 'type');
  record['id'] = input.id; record['kind'] = 'entry'; record['date'] = input.date;
  record['doc'] = doc; record['type'] = input.type; record['amount'] = (parseCents(input.amount) / 100).toFixed(2);
  record['contactId'] = input.contactId; record['projectId'] = input.projectId;
  record['contractId'] = input.contractId;
  record['memo'] = input.memo.trim(); record['evidence'] = input.evidence;
  record['invoice'] = input.invoice.trim();
  if (type.mode === 'sale' || type.mode === 'cost') {
    record['rate'] = rateNumber(input.rate);
    record['vat'] = input.vat.trim() ? (parseCents(input.vat, true) / 100).toFixed(2) : '';
    if (input.vat.trim() && parseCents(input.vat, true) > parseCents(input.amount)) throw new LedgerError('本行票面税额不能大于含税金额');
    record['deductible'] = type.mode === 'cost' && input.deductible;
  } else if (requiresOriginalRate(type.key)) {
    const rate: number = rateNumber(input.rate);
    if (rate <= 0) throw new LedgerError('此税额业务需要填写大于零的原适用税率');
    record['rate'] = rate; record['vat'] = ''; record['deductible'] = false;
  } else if (!originalJSON || previousType !== input.type) {
    record['rate'] = 0; record['vat'] = ''; record['deductible'] = false;
  }
  if (!record['attachments']) record['attachments'] = [];
  return record;
}
export function buildProject(id: string, name: string, code: string, contract: string, budget: string, rate: string): DataRecord {
  if (!name.trim() || !code.trim()) throw new LedgerError('请填写项目名称和唯一编号');
  return { id: id, kind: 'project', name: name.trim(), code: code.trim(), status: '制作中', contract: (parseCents(contract || '0', true) / 100).toFixed(2), budget: (parseCents(budget || '0', true) / 100).toFixed(2), rate: rateNumber(rate || '0') };
}
export function buildContact(id: string, name: string, role: string): DataRecord {
  if (!name.trim()) throw new LedgerError('请填写往来方名称');
  if (!['客户', '供应商', '制片 / 员工', '股东', '其他'].includes(role)) throw new LedgerError('往来方角色无效');
  return { id: id, kind: 'contact', name: name.trim(), role: role };
}
export function canonical(value: Object): string {
  if (Array.isArray(value)) return '[' + (value as Object[]).map((v: Object) => canonical(v)).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const object = value as DataRecord;
    return '{' + Object.keys(object).sort().map((key: string) => JSON.stringify(key) + ':' + canonical(object[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
export function draftFor(scope: string, record: DataRecord, baseJSON: string = ''): Draft {
  const draft = new Draft(); draft.id = text(record, 'id'); draft.scope = scope;
  draft.recordJSON = JSON.stringify(record); draft.baseJSON = baseJSON; draft.createdAt = Date.now(); return draft;
}
export function monthlyFlow(records: DataRecord[], month: string): number[] {
  let receipts = 0; let payments = 0;
  records.filter((r: DataRecord) => text(r, 'kind') === 'entry' && text(r, 'date').startsWith(month)).forEach((r: DataRecord) => {
    const value = Math.round(Number(r['amount']) * 100); if (!Number.isFinite(value)) return;
    const type = text(r, 'type');
    if (['sale_bank', 'receive_ar', 'receive_advance'].includes(type)) receipts += value;
    if (['refund_client', 'refund_advance'].includes(type)) receipts -= value;
    if (['vendor_bank', 'pay_vendor', 'prepay_vendor'].includes(type)) payments += value;
    if (type === 'refund_vendor') payments -= value;
  }); return [receipts, payments];
}
export async function pullSnapshot(gateway: Gateway): Promise<Snapshot> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let cursor = ''; let revision = -1; let changed = false; const records: DataRecord[] = []; const cursors: string[] = []; const ids: string[] = [];
    for (let pageNo = 0; pageNo < 1000; pageNo++) {
      const page = await gateway.page(cursor);
      if (!Number.isInteger(page.revision) || page.revision < 0 || !Array.isArray(page.records)) throw new LedgerError('云端账套响应无效');
      if (revision === -1) revision = page.revision;
      if (revision !== page.revision) { changed = true; break; }
      page.records.forEach((record: DataRecord) => {
        const id = text(record, 'id'); if (!id || ids.includes(id)) throw new LedgerError('云端分页记录重复或缺少编号');
        ids.push(id); records.push(record);
      });
      if (!page.next) return { records: records, revision: revision, fetchedAt: Date.now() };
      if (cursors.includes(page.next)) throw new LedgerError('云端分页游标重复');
      cursors.push(page.next); cursor = page.next;
    }
    if (!changed) throw new LedgerError('账套分页超出上限，请使用完整工作台');
  }
  throw new LedgerError('云端正在持续更新，请稍后刷新');
}
// New management records receive their human-readable code at the cloud commit.
export function sameServerAssignedRecord(local: DataRecord, remote: DataRecord, baseJSON: string): boolean {
  if (baseJSON || text(local, 'code') || text(local, 'id') !== text(remote, 'id') || text(local, 'kind') !== text(remote, 'kind')) return false;
  const kind: string = text(local, 'kind');
  if (!(kind === 'project' && /^P\d{3,}$/.test(text(remote, 'code'))) && !(kind === 'contract' && /^HT-\d{8}-\d{4,}$/.test(text(remote, 'code')))) return false;
  const acknowledged: DataRecord = JSON.parse(JSON.stringify(remote)) as DataRecord;
  acknowledged['code'] = '';
  return canonical(acknowledged) === canonical(local);
}
export class SyncEngine {
  gateway: Gateway;
  repository: DraftRepository;
  running: boolean = false;
  constructor(gateway: Gateway, repository: DraftRepository) { this.gateway = gateway; this.repository = repository; }
  async sync(scope: string): Promise<Snapshot> {
    if (this.running) throw new LedgerError('同步正在进行');
    this.running = true;
    try {
      let snapshot = await pullSnapshot(this.gateway);
      const drafts = await this.repository.list(scope);
      const priority = (d: Draft): number => text(JSON.parse(d.recordJSON) as DataRecord, 'kind') === 'contact' ? 0 : text(JSON.parse(d.recordJSON) as DataRecord, 'kind') === 'project' ? 1 : 2;
      drafts.sort((a: Draft, b: Draft) => priority(a) - priority(b) || a.createdAt - b.createdAt);
      for (const draft of drafts) {
        if (draft.scope !== scope) continue;
        const record = JSON.parse(draft.recordJSON) as DataRecord;
        for (let attempt = 0; attempt < 2; attempt++) {
          const remote = snapshot.records.find((r: DataRecord) => text(r, 'id') === draft.id);
          if (remote && (canonical(remote) === canonical(record) || sameServerAssignedRecord(record, remote, draft.baseJSON))) { await this.repository.remove(draft.id, scope); break; }
          const unchanged = draft.baseJSON ? remote && canonical(remote) === canonical(JSON.parse(draft.baseJSON) as DataRecord) : !remote;
          if (!unchanged) { draft.state = 'conflict'; draft.error = '云端记录已变化，草稿已保留。请在工作台核对后处理。'; await this.repository.put(draft); break; }
          const missing = ['contactId', 'projectId'].find((key: string) => text(record, key) && !snapshot.records.some((r: DataRecord) => text(r, 'id') === text(record, key)));
          if (missing) { draft.state = 'blocked'; draft.error = '关联的项目或往来方尚未同步，请先处理关联草稿'; await this.repository.put(draft); break; }
          // Persist uncertainty before sending: a killed process cannot turn an ambiguous write into a new ID.
          draft.state = 'uncertain'; draft.error = '等待云端确认'; await this.repository.put(draft);
          try {
            const revision = await this.gateway.save(snapshot.revision, record);
            snapshot.records = snapshot.records.filter((r: DataRecord) => text(r, 'id') !== draft.id);
            snapshot.records.push(record); snapshot.revision = revision;
            await this.repository.remove(draft.id, scope); break;
          } catch (error) {
            const failure = error as LedgerError;
            if (failure.status === 401 || failure.status === 403) throw failure;
            if (failure.status === 409 && attempt === 0) { snapshot = await pullSnapshot(this.gateway); continue; }
            draft.state = failure.status === 409 ? 'conflict' : failure.status === 423 || failure.status === 400 ? 'blocked' : 'uncertain';
            draft.error = failure.status === 423 ? '所属月份已结账，请在工作台核对' : failure.status ? failure.message : '网络未能确认结果。再次同步会先查云端，避免重复记账。';
            await this.repository.put(draft);
            if (!failure.status || failure.status >= 500) throw new LedgerError(draft.error, failure.status);
            break;
          }
        }
      }
      // A full new snapshot is essential: concurrent writers may have changed unrelated records.
      return await pullSnapshot(this.gateway);
    } finally { this.running = false; }
  }
}
