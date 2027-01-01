import { DataRecord, LedgerError, text } from './LedgerCore';
import { objectAt } from './ProjectWorkspace';
import { recordArray } from './ContractForms';
import { homeText } from './Today';

export const QUESTIONS: string = '/ledger/api/mobile/insights';
export const PITCHES: string = '/ledger/api/opc/pitches';
export const INCOMING: string = '/ledger/api/mobile/contract-review';
export const MODULE_KEYS: string[] = ['calendar', 'projects', 'leads', 'pitch', 'money', 'tax'];
export const MODULE_TITLES: string[] = ['工作日历', '项目进度', '线索', '前期投入', '实际收付', '税务提醒'];

function grants(key: string, extra: string[]): boolean {
  try {
    const access = JSON.parse(key) as string[][];
    const required = ['accounts.manage', 'settings.manage', 'finance.read',
      'finance.write', 'project.read'].concat(extra);
    return Array.isArray(access[0]) && Array.isArray(access[1]) && access[0].includes('admin') &&
      !access[0].includes('employee') && !access[0].includes('contractor') &&
      required.every((p: string): boolean => access[1].includes(p));
  } catch (_) {
    return false;
  }
}

export function pitchAccess(key: string): boolean {
  return grants(key, ['sales.read', 'sales.approve', 'procurement.approve']);
}

export function reviewAccess(key: string, owner: boolean): boolean {
  return owner && grants(key, ['procurement.approve']);
}

export function stringsOf(row: DataRecord, key: string): string[] {
  const items = row[key];
  return Array.isArray(items) ? (items as string[]).filter((v: string): boolean => typeof v === 'string') : [];
}

export function stageLabel(key: string): string {
  const names: Record<string, string> = { 'brief': '需求沟通', 'proposal': '准备方案', 'submitted': '已提交',
    'waiting': '待反馈', 'paused': '暂停', 'cancelled': '已取消', 'lost': '未中选', 'won': '已中选', 'converted': '已转商机', 'archived': '已归档' };
  return names[key] || '跟进中';
}

export class ChatTurn {
  id: string = '';
  query: string = '';
  result: DataRecord = {};
  analysis: string = '';
  warning: string = '';
  used: string = '';
  expanded: boolean = false;
  plain: boolean = false;
  at: number = Date.now();

  constructor(id: string, query: string, result: DataRecord) {
    this.id = id;
    this.query = query;
    this.result = result;
    this.analysis = text(result, 'analysis');
    this.used = text(result, 'used');
    this.warning = text(result, 'warning');
  }

  appendReply(part: DataRecord): void {
    const delta = text(part, 'chunk');
    if (this.analysis.length + delta.length !== part['offset'] || this.analysis.length + delta.length > 16000) {
      throw new LedgerError('分析片段不连续，请重新核对。');
    }
    this.analysis += delta;
    this.warning = text(part, 'warning');
    this.used = text(part, 'used') || this.used;
  }

  sensitive(): boolean {
    if (['money', 'tax', 'pitch'].includes(text(this.result, 'topic')) ||
      recordArray(this.result, 'cards').some((item: DataRecord): boolean => item['kind'] === 'amount')) {
      return true;
    }
    const visible = this.query + JSON.stringify(this.result) + this.analysis;
    return visible !== homeText(visible, true);
  }

  showCards(): boolean {
    return !this.plain && recordArray(this.result, 'cards').length > 0;
  }

  details(): string[] {
    const lines = stringsOf(this.result, 'lines');
    if (!this.showCards()) {
      return lines;
    }
    return ['money', 'pitch'].includes(text(this.result, 'topic')) ? [] : lines.slice(0, 3);
  }
}

// Kept in process only, separate from ledger snapshots, the draft queue and disk.
export class InsightMemory {
  private scope: string = '';
  private turns: ChatTurn[] = [];
  private timer: number = -1;

  reset(): void {
    this.scope = '';
    this.turns = [];
    if (this.timer !== -1) {
      clearTimeout(this.timer);
      this.timer = -1;
    }
  }

  getRecent(scope: string, now: number = Date.now()): ChatTurn[] {
    if (!scope || this.scope !== scope) {
      this.reset();
      return [];
    }
    this.turns = this.turns.filter((turn: ChatTurn): boolean => now >= turn.at && now - turn.at < 595000);
    return this.turns.slice();
  }

  keep(scope: string, values: ChatTurn[]): void {
    this.reset();
    if (scope && values.length) {
      this.scope = scope;
      this.turns = values.slice(0, 10);
      this.timer = Number(setTimeout((): void => { this.reset(); }, 600000));
    }
  }
}

export function pitchFields(form: DataRecord): Record<string, string> {
  const result: Record<string, string> = {};
  for (const field of recordArray(form, 'fields')) {
    result[text(field, 'key')] = text(field, 'kind') === 'check' ? 'false' : text(field, 'value');
  }
  return result;
}

export function pitchPacket(form: DataRecord, reply: DataRecord, audience: string, leadId: string,
  values: Record<string, string>, requestId: string): DataRecord {
  const item = objectAt(reply, 'item');
  const extra = objectAt(form, 'extra');
  const payload: DataRecord = {};
  const checked: Record<string, string> = {};
  for (const key of Object.keys(extra)) {
    payload[key] = extra[key];
  }
  for (const field of recordArray(form, 'fields')) {
    const key = text(field, 'key');
    const value = (values[key] || '').trim();
    if ((field['required'] === true && !value) || (text(field, 'kind') === 'check' && value !== 'true')) {
      throw new LedgerError('请确认「' + text(field, 'label') + '」。');
    }
    checked[key] = value;
  }
  if (checked['people'] !== undefined) {
    const plan = sharePreview(values['people'], checked['budgetCents'], text(reply, 'code'));
    if (plan.error) throw new LedgerError(plan.error);
  }
  payload['kind'] = text(form, 'kind');
  payload['audience'] = audience;
  payload['requestId'] = requestId;
  payload['expectedCode'] = text(reply, 'code');
  payload['values'] = checked;
  if (text(item, 'id')) {
    payload['id'] = text(item, 'id');
    payload['version'] = item['version'];
  }
  const lead = text(item, 'source') || leadId || text(objectAt(reply, 'lead'), 'id');
  if (lead) {
    payload['leadId'] = lead;
  }
  return payload;
}

export function pendingScreening(record: DataRecord): boolean {
  const info = objectAt(record, 'screening');
  return Object.keys(info).length > 0 && !text(info, 'confirmedAt');
}

export interface SharePreview {
  error: string;
  codes: string[];
  bps: number[];
  caps: number[];
  budget: number;
}

export function sharePreview(lines: string, budget: string = '', self: string = ''): SharePreview {
  const result: SharePreview = { error: '', codes: ['我方'], bps: [10000], caps: [], budget: 0 };
  // A newly added row contains a blank separator until both fields are
  // complete. Never treat such a row as a choice to fund the bid alone.
  const rows: string[] = lines ? lines.split(/[\n,，;；]/) : [];
  if (rows.length > 12) {
    result.error = '最多邀请 12 位伙伴';
    return result;
  }
  for (const row of rows) {
    const m = row.trim().match(/^([1-9]\d{5})[\s:：]+((?:0|[1-9]\d*)(?:\.\d{1,2})?)%?$/);
    if (!m || !Number.isFinite(Number(m[2])) || Number(m[2]) <= 0) {
      result.error = '请填写 6 位柏应号和比例，比例最多两位小数';
      return result;
    }
    if (result.codes.includes(m[1]) || m[1] === self) {
      result.error = m[1] === self ? '我方份额会自动计算，无需填写自己的柏应号' : '伙伴柏应号重复';
      return result;
    }
    result.codes.push(m[1]);
    const bps = Math.round(Number(m[2]) * 100);
    result.bps[0] -= bps;
    result.bps.push(bps);
  }
  if (result.bps[0] <= 0) result.error = '请为发起方留出承担比例';
  if (result.error || !budget) return result;
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(budget) || Number(budget) <= 0) {
    result.error = '金额须大于 0，最多九位整数和两位小数';
    return result;
  }
  // Match splitCents in lib/partnership-money.mjs, including equal remainders.
  result.budget = Math.round(Number(budget) * 100);
  const order: number[] = [];
  const rests: number[] = [];
  let remaining = result.budget;
  for (let i = 0; i < result.bps.length; i++) {
    const numerator = result.budget * result.bps[i];
    const cents = Math.floor(numerator / 10000);
    result.caps.push(cents);
    rests.push(numerator % 10000);
    order.push(i);
    remaining -= cents;
  }
  order.sort((a: number, b: number): number => rests[b] - rests[a] || a - b);
  for (let i = 0; i < remaining; i++) result.caps[order[i]]++;
  return result;
}

export function shareHint(lines: string): string {
  const plan = sharePreview(lines);
  return plan.error || '发起方承担 ' + String(plan.bps[0] / 100) + '%';
}

export function splitLines(item: DataRecord): DataRecord[] {
  const rows: DataRecord[] = [];
  const services = recordArray(objectAt(item, 'display'), 'tasks');
  for (const round of recordArray(item, 'rounds')) {
    const shares = recordArray(round, 'shares');
    for (const payment of recordArray(round, 'lines')) {
      const cents = payment['cents'] as number[];
      const service = services.find((row: DataRecord): boolean => text(row, 'id') === text(payment, 'id'));
      if (!Array.isArray(cents) || cents.length !== shares.length || !service) continue;
      const parts: string[] = shares.map((row: DataRecord, i: number): string =>
        (text(row, 'code') === text(item, 'code') ? '我方' : text(row, 'code')) + '   ¥' + (cents[i] / 100).toFixed(2));
      const detail: DataRecord = { 'title': text(service, 'title'), 'text': parts.join('\n') };
      rows.push(detail);
    }
  }
  return rows;
}
