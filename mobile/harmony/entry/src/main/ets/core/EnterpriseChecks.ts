import { DataRecord, LedgerError, text } from './LedgerCore';
import { objectRecord, recordList, stringList } from './Collaboration';

export const COMPANY_API = '/ledger/api/opc/company';
export const SERVICES_API = '/ledger/api/opc/providers';

export const COMPANY_SCENES: Record<string, string> = {
  'search': '工商基础查询',
  'fuzzy': '在线模糊搜索',
  'verify': '企业信息核验',
  'identity': '深入尽调 KYC',
  'risk': '合作风险排查',
  'report': '综合调查报告'
};

export const SCENE_HINTS: Record<string, string> = {
  'search': '日常建档优先查工商登记信息。只输入企业登记全称。',
  'fuzzy': '只知道简称时按需查询，每页最多 5 家。查询和翻页都可能收费，不要填写无关个人信息。',
  'verify': '合同签署、开票前查询登记资料。由服务端核对企业全称和统一社会信用代码。',
  'identity': '重要客户需要深入识别时再做 KYC，核对登记资料、参保和尽调摘要。',
  'risk': '采购、合伙或重要付款前查合作风险，留意税务和异常记录。',
  'report': '先查询企业资料，再按需使用豆包分析。查询和生成报告分别确认。'
};

// Local filtering does not call a provider. Only explicit confirmation can send an edited keyword.
export function localCompanies(records: DataRecord[], filter: string): DataRecord[] {
  const needle = filter.trim().toLowerCase();
  if (!needle) return [];
  const matches: DataRecord[] = [];
  for (const row of records) {
    if (text(row, 'kind') !== 'contact') continue;
    const name = text(row, 'name').trim();
    if (name && name.toLowerCase().includes(needle)) {
      const candidate: DataRecord = { 'name': name, 'creditCode': text(row, 'taxId') };
      matches.push(candidate);
      if (matches.length === 5) break;
    }
  }
  return matches;
}

export const MAX_COMPANY_PAGE = 2147483647;

export function candidateCode(company: DataRecord): string {
  if (text(company, 'businessRegistrationNo')) return '';
  const code = text(company, 'creditCode').trim().toUpperCase();
  return /^[0-9A-HJ-NPQRTUWXY]{18}$/.test(code) ? code : '';
}

export function checkedCandidatePage(report: DataRecord, requested: number): void {
  const rows = report['companies'];
  const size = report['pageSize'];
  const total = report['totalRecords'];
  if (report['pageIndex'] !== requested || typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > 5 ||
    !Array.isArray(rows) || rows.length > size || typeof report['hasNext'] !== 'boolean' ||
    (total !== null && (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0))) {
    throw new LedgerError('候选页返回不完整，请先核对查询用量。');
  }
}

export function companyRequest(scene: string, keyword: string, code: string, pageIndex: number = 1): DataRecord {
  const name = keyword.trim();
  if (!Object.keys(COMPANY_SCENES).includes(scene)) throw new LedgerError('请先选择业务场景。');
  if (name.length < 2 || name.length > 160) {
    throw new LedgerError(scene === 'fuzzy' ? '请输入 2 至 160 字的搜索关键词。' : '请按营业执照填写 2 至 160 字的企业登记全称。');
  }
  const request: DataRecord = { 'scene': scene, 'keyword': name, 'confirmed': true };
  if (scene === 'fuzzy') {
    if (!Number.isInteger(pageIndex) || pageIndex < 1 || pageIndex > MAX_COMPANY_PAGE) throw new LedgerError('请核对候选页码。');
    request['pageIndex'] = pageIndex;
    return request;
  }
  if (scene !== 'search') request['companyName'] = name;
  if (scene === 'verify') {
    const value = code.trim().toUpperCase();
    if (!/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(value)) throw new LedgerError('请核对 18 位统一社会信用代码。');
    request['creditCode'] = value;
  }
  return request;
}

export function sourceRequest(provider: string, source: string): DataRecord {
  if (!['qcc', 'doubao'].includes(provider) || !['local', 'hub'].includes(source)) {
    throw new LedgerError('请核对服务来源。');
  }
  return { action: 'source', provider: provider, source: source, confirmed: true };
}

export interface ServiceView {
  current: string;
  usage: string;
  purposes: string;
  canSwitch: boolean;
}

export function serviceView(status: DataRecord, provider: string): ServiceView {
  const local = objectRecord(status[provider]);
  const source = text(local, 'source');
  const configured = local['configured'] === true;
  const grants = objectRecord(status['grants']);
  const total = grants[provider];
  const used = grants[provider === 'qcc' ? 'usedQcc' : 'usedDoubao'];
  const scenes = provider === 'qcc' ? stringList(grants['scenes']).filter((entry: string) =>
    Object.keys(COMPANY_SCENES).includes(entry)).map((entry: string) => COMPANY_SCENES[entry]) : [];
  const known = typeof total === 'number' && Number.isSafeInteger(total) && total >= 0;
  const granted = known && Number(total) > 0 && (provider !== 'qcc' || scenes.length > 0);
  const remote = source === 'hub';
  const current = remote ? (known && !granted ? '未连接' : '中台授权') :
    source === 'local' && configured ? '自有服务' : '未连接';
  let usage = '';
  if (granted && typeof used === 'number' && Number.isSafeInteger(used) && used >= 0) {
    usage = '中台今日已用 ' + used + ' 次  ·  剩余 ' + Math.max(0, Number(total) - used) + ' 次';
  } else if (remote) {
    usage = known && !granted ? '中台尚未授权' : '中台用量暂不可用';
  }
  const purposes = granted ? (provider === 'qcc' ? scenes.join('、') : '工作台助手与报告分析') : '';
  return { current: current, usage: usage, purposes: purposes,
    canSwitch: remote ? configured : source === 'local' && granted };
}

// Only render explicitly labelled fields. Keep each item (for example, one legal case)
// together and never infer a numerical zero from missing provider data.
export interface EnterpriseSection {
  title: string;
  fields: DataRecord[];
  records: DataRecord[][];
}

function reportText(row: DataRecord, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value.trim() : '';
}

function reportFields(value: Object): DataRecord[] {
  const fields: DataRecord[] = [];
  for (const field of recordList(value)) {
    const label = reportText(field, 'label');
    const raw = field['value'];
    if (!label) continue;
    const display = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : reportText(field, 'value');
    fields.push({ 'label': label, 'value': display || '未提供' });
  }
  return fields;
}

export function enterpriseSections(report: DataRecord): EnterpriseSection[] {
  const output: EnterpriseSection[] = [];
  for (const section of recordList(report['sections'])) {
    const title = reportText(section, 'title');
    if (!title) continue;
    const lines = section['records'];
    const records: DataRecord[][] = [];
    if (Array.isArray(lines)) {
      for (const row of lines as Object[]) {
        const fields = reportFields(row);
        if (fields.length) records.push(fields);
      }
    }
    output.push({ title: title, fields: reportFields(section['fields']), records: records });
  }
  return output;
}

// A fresh AI response must not reset the age of its source material.
export function enterpriseAge(asOf: string, now: number = Date.now()): string {
  const stamp = Date.parse(asOf);
  const hint = '合作前建议更新';
  if (!Number.isFinite(stamp) || stamp > now) return '查询时间待核对 · ' + hint;
  const days = Math.floor((now - stamp) / 86400000);
  return (days ? '距查询 ' + days + ' 天' : '查询未满 1 天') + ' · ' + hint;
}

function sectionCategory(title: string): string {
  if (['失信被执行人', '被执行人', '限制高消费', '股权冻结', '司法拍卖', '破产重整'].includes(title)) return '法律';
  if (['行政处罚', '经营异常', '动产抵押', '清算信息', '股权出质', '严重违法', '环保处罚', '公安通告'].includes(title)) return '经营';
  if (['纳税信用', '欠税公告', '税收违法', '税务非正常户', '税务催缴', '税务催报'].includes(title)) return '税务';
  return '企业资料';
}

function hasEntries(section: EnterpriseSection): boolean {
  return section.fields.some((field: DataRecord) => {
    const label = text(field, 'label');
    const value = text(field, 'value');
    return label === '总条数' && (/^[1-9]/.test(value) || value === '未提供' && section.records.length > 0) ||
      label === '清算资料' || label === '明细说明' && value.includes('不符');
  });
}

export function sectionCategories(rows: EnterpriseSection[]): string[] {
  return ['法律', '经营', '税务', '企业资料'].filter((name: string) =>
    rows.some((row: EnterpriseSection) => sectionCategory(row.title) === name));
}

export function activeCategory(rows: EnterpriseSection[], selected: string): string {
  const names = sectionCategories(rows);
  if (names.includes(selected)) return selected;
  return names.find((name: string) => rows.some((row: EnterpriseSection) =>
    sectionCategory(row.title) === name && hasEntries(row))) || names[0] || '';
}

export function categoryRows(rows: EnterpriseSection[], selected: string): EnterpriseSection[] {
  const name = activeCategory(rows, selected);
  return rows.filter((row: EnterpriseSection) => sectionCategory(row.title) === name)
    .sort((a: EnterpriseSection, b: EnterpriseSection) => Number(hasEntries(b)) - Number(hasEntries(a)));
}

export function sectionSummary(section: EnterpriseSection): string {
  const count = section.fields.find((field: DataRecord) => text(field, 'label') === '总条数');
  const known = count && text(count, 'value') !== '未提供';
  const unknown = section.fields.some((field: DataRecord) => text(field, 'label') === '清算资料') ?
    '已返回清算组资料' : '未提供总数';
  const summary = count ? (known ? '共 ' + text(count, 'value') : unknown) : section.fields.length ?
    text(section.fields[0], 'label') + ' · ' + text(section.fields[0], 'value') : '';
  if (!section.records.length) return summary || '本次查询未提供明细';
  return (summary ? summary + '  ·  ' : '') + '可查看 ' + section.records.length + ' 条明细';
}

export function reportRecipient(result: DataRecord, contactId: string): DataRecord {
  if (!reportText(result, 'reportId') || !['report', 'risk', 'identity', 'search', 'verify'].includes(text(result, 'scene'))) return {};
  const rows = recordList(result['matches']).filter((row: DataRecord) =>
    !!reportText(row, 'id') && !!reportText(row, 'name') && (!contactId || text(row, 'id') === contactId));
  return rows.length === 1 ? rows[0] : {};
}

export function savedReportRows(response: DataRecord): DataRecord[] {
  if (!Array.isArray(response['items'])) throw new LedgerError('未能读取已存报告，请刷新。');
  return recordList(response['items']).filter((row: DataRecord) =>
    !!reportText(row, 'id') && !!reportText(row, 'name') && !!reportText(row, 'asOf'));
}

export function checkedEnterpriseReport(response: DataRecord, contactId: string, expectedId: string = ''): DataRecord {
  const report = objectRecord(response['report']);
  const analysis = objectRecord(report['analysis']);
  const evidence = objectRecord(report['evidence']);
  if (!contactId || reportText(report, 'contactId') !== contactId || !reportText(report, 'id') ||
    (expectedId && reportText(report, 'id') !== expectedId) || !reportText(report, 'name') ||
    !reportText(report, 'asOf') || !reportText(report, 'generatedAt') || !reportText(analysis, 'overview') ||
    !Array.isArray(analysis['focus']) || !Array.isArray(analysis['steps']) || !reportText(evidence, 'summary')) {
    throw new LedgerError('无法核对报告及所属往来方，请刷新已存报告。');
  }
  return report;
}
