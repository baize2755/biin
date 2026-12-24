import { DataRecord, LedgerError, text, validDate } from './LedgerCore';
import { objectRecord, recordList, stringList } from './Collaboration';

export const TAX_API: string = '/ledger/api/mobile/tax-reminders';
const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

export function taxPath(month: string = ''): string {
  if (month && !MONTH.test(month)) {
    throw new LedgerError('核算月份无效。', 400);
  }
  return month ? TAX_API + '?month=' + month : TAX_API;
}

export function checkedDashboard(value: DataRecord): DataRecord {
  const profile = objectRecord(value['profile']);
  const period = taxPeriodProfile(value);
  const revision = value['revision'];
  const evidence = objectRecord(value['evidence']);
  if (!validDate(text(value, 'today')) || !MONTH.test(text(value, 'month')) ||
      !['unknown', 'general', 'small'].includes(text(profile, 'vatType')) ||
      !['unknown', 'general', 'small'].includes(text(period, 'vatType')) ||
      !Array.isArray(value['events']) || !Array.isArray(evidence['rows']) ||
      typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
    throw new LedgerError('工作台返回的税务提醒不完整，请刷新或核对服务版本。', 422);
  }
  return value;
}

// A prior month can still have a different filing cycle or VAT identity.
// Settings and event overrides always belong to the current profile.
export function taxPeriodProfile(data: DataRecord): DataRecord {
  return objectRecord(data['periodProfile'] || data['profile']);
}

export function taxIdentity(profile: DataRecord): string {
  const type = text(profile, 'vatType');
  if (type !== 'general' && type !== 'small') {
    return '请先核对纳税人身份';
  }
  return (type === 'general' ? '一般纳税人' : '小规模纳税人') +
    (profile['vatCycle'] === 'quarter' ? ' · 增值税按季' : ' · 增值税按月');
}

export function taxEvents(value: DataRecord, done: boolean): DataRecord[] {
  return recordList(value['events']).filter((event: DataRecord): boolean =>
    event['done'] === done && !!text(event, 'id') && validDate(text(event, 'dueDate')));
}

export function taxStatus(event: DataRecord): string {
  const status = text(event, 'status');
  if (event['done'] === true) {
    return '已登记';
  }
  if (status === 'overdue') {
    return '已过参考日';
  }
  if (status === 'today') {
    return '今天';
  }
  return status === 'soon' ? '还剩 ' + text(event, 'days') + ' 天' : '待核对';
}

export function taxTeaser(data: DataRecord): string {
  const profile = objectRecord(data['profile']);
  const events = taxEvents(data, false);
  if (text(profile, 'vatType') === 'unknown') {
    return data['canConfigure'] === true ? '按核定信息设置纳税身份与周期' : '请管理员核对纳税身份和申报周期';
  }
  if (!events.length) {
    return taxIdentity(profile) + ' · 暂无待办';
  }
  const first = events[0];
  return text(first, 'dueDate') + '  ' + text(first, 'title') + ' · ' + taxStatus(first);
}

export interface TaxCalendarChoice {
  key: string;
  label: string;
}

export const TAX_CALENDAR_CHOICES: TaxCalendarChoice[] = [
  { key: 'vat', label: '增值税及附加' },
  { key: 'cit', label: '企业所得税预缴' },
  { key: 'pit', label: '个税扣缴' },
  { key: 'stamp', label: '印花税' },
  { key: 'ad', label: '文化事业建设费' },
  { key: 'input', label: '进项票催收' },
  { key: 'yearend', label: '年末凭证盘点' },
  { key: 'annual', label: '年度汇算' },
  { key: 'evidence', label: '汇算前复核凭证' }
];

// Only expose the editor when the server declares a calendar policy we understand.
// Preserve disabled selections and use a stable order for draft comparisons.
export function taxCalendarChoice(value: DataRecord): DataRecord {
  const calendar = objectRecord(value['calendar']);
  const kinds = calendar['kinds'];
  if (typeof calendar['enabled'] !== 'boolean' || !Array.isArray(kinds)) {
    return {};
  }
  const keys = TAX_CALENDAR_CHOICES.map((choice: TaxCalendarChoice): string => choice.key);
  const selected = stringList(kinds);
  if (selected.length !== kinds.length || selected.some((key: string): boolean => !keys.includes(key))) {
    return {};
  }
  const result: DataRecord = {
    'enabled': calendar['enabled'], 'kinds': keys.filter((key: string): boolean => selected.includes(key))
  };
  return result;
}

function profileDraft(data: DataRecord): DataRecord {
  const p = objectRecord(data['profile']);
  const draft: DataRecord = {
    'vatType': text(p, 'vatType'), 'vatCycle': text(p, 'vatCycle'), 'citCycle': text(p, 'citCycle'),
    'pit': p['pit'] === true, 'stamp': p['stamp'] === true, 'ad': p['ad'] === true, 'leadDays': text(p, 'leadDays')
  };
  return draft;
}

export function taxDraft(data: DataRecord): DataRecord {
  const draft = profileDraft(data);
  const calendar = taxCalendarChoice(data);
  if (data['canConfigure'] === true && typeof calendar['enabled'] === 'boolean') {
    draft['calendar'] = calendar;
  }
  return draft;
}

export function taxSettingsAction(data: DataRecord, draft: DataRecord): string {
  const input: DataRecord = { 'profile': draft };
  const changed = JSON.stringify(taxCalendarChoice(data)) !== JSON.stringify(taxCalendarChoice(draft));
  return changed && text(objectRecord(data['profile']), 'vatType') !== 'unknown' &&
    JSON.stringify(profileDraft(data)) === JSON.stringify(profileDraft(input)) ? 'calendar' : 'configure';
}

function calendarRequest(data: DataRecord, draft: DataRecord): DataRecord {
  if (typeof taxCalendarChoice(data)['enabled'] !== 'boolean') {
    throw new LedgerError('请更新工作台后再设置日历提醒。', 409);
  }
  const calendar = taxCalendarChoice(draft);
  if (typeof calendar['enabled'] !== 'boolean' || (calendar['enabled'] && !stringList(calendar['kinds']).length)) {
    throw new LedgerError('请至少选一项提醒，或关闭「加入全局日历和待办」。', 400);
  }
  return calendar;
}

// The server owns all calculations and filing history. Send only explicit choices.
export function taxRequest(data: DataRecord, action: string, eventId: string = '',
  date: string = '', draft: DataRecord = {}): DataRecord {
  checkedDashboard(data);
  const month = text(data, 'month');
  if (data['canConfigure'] !== true) {
    throw new LedgerError('当前账号仅可查看提醒。', 403);
  }
  if (action === 'analyze') {
    if (data['canAnalyze'] !== true || taxPeriodProfile(data)['vatType'] === 'unknown') {
      throw new LedgerError('请主账号先确认纳税人身份并连接豆包。', 403);
    }
    const analysis: DataRecord = { 'action': 'analyze', 'month': month };
    return analysis;
  }
  const revision = data['revision'];
  if (action === 'calendar') {
    if (text(objectRecord(data['profile']), 'vatType') === 'unknown') {
      throw new LedgerError('请先确认纳税人身份。', 400);
    }
    const update: DataRecord = {
      'action': action, 'month': month, 'revision': revision, 'calendar': calendarRequest(data, draft)
    };
    return update;
  }
  if (action === 'configure') {
    const input: DataRecord = { 'profile': draft };
    const profile = profileDraft(input);
    const days = text(profile, 'leadDays');
    if (!['general', 'small'].includes(text(profile, 'vatType')) ||
        !['month', 'quarter'].includes(text(profile, 'vatCycle')) ||
        !['month', 'quarter', 'off'].includes(text(profile, 'citCycle')) ||
        !/^([1-9]|[12][0-9]|30)$/.test(days)) {
      throw new LedgerError('请选择核定身份、申报周期和提前天数（1 至 30 天）。', 400);
    }
    profile['leadDays'] = Number(days);
    const settings: DataRecord = { 'action': action, 'month': month, 'revision': revision, 'profile': profile };
    if (draft['calendar'] && JSON.stringify(taxCalendarChoice(data)) !== JSON.stringify(taxCalendarChoice(draft))) {
      settings['calendar'] = calendarRequest(data, draft);
    }
    return settings;
  }
  const item = recordList(data['events']).find((entry: DataRecord): boolean => text(entry, 'id') === eventId);
  if (!item || !eventId) {
    throw new LedgerError('提醒已变化，请刷新。', 409);
  }
  if (action === 'mark') {
    const mark: DataRecord = {
      'action': action, 'month': month, 'revision': revision, 'id': eventId, 'done': item['done'] !== true
    };
    return mark;
  }
  if (action === 'date' && (!date || (/^20/.test(date) && validDate(date)))) {
    const changeDate: DataRecord = {
      'action': action, 'month': month, 'revision': revision, 'id': eventId, 'dueDate': date
    };
    return changeDate;
  }
  throw new LedgerError('请求无效，请核对日期与操作权限。', 400);
}
