import { DataRecord, LedgerError, text } from './LedgerCore';

export const COMPANY_API = '/ledger/api/opc/company';
export const SERVICES_API = '/ledger/api/opc/providers';

export const COMPANY_SCENES: Record<string, string> = {
  'search': '工商基础查询 · 410',
  'verify': '企业信息核验 · 2001',
  'identity': '深入尽调 KYC · 2003',
  'risk': '合作风险排查 · 2006',
  'report': '综合调查报告 · 2006'
};

export const SCENE_HINTS: Record<string, string> = {
  'search': '日常建档优先查工商登记信息。只输入企业登记全称。',
  'verify': '合同签署、开票前查询登记资料。由服务端核对企业全称和统一社会信用代码。',
  'identity': '重要客户需要深入识别时再做 KYC，核对登记资料、参保和尽调摘要。',
  'risk': '采购、合伙或重要付款前查合作风险，留意税务和异常记录。',
  'report': '用一次合作风险排查结果生成报告。缺项会注明，不追加其他接口。'
};

// Only select from this user's local snapshot. Never include the filter or a contact record in an external query.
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

export function companyRequest(scene: string, keyword: string, code: string): DataRecord {
  const name = keyword.trim();
  if (!Object.keys(COMPANY_SCENES).includes(scene)) throw new LedgerError('请先选择业务场景。');
  if (name.length < 2 || name.length > 160) throw new LedgerError('请按营业执照填写 2 至 160 字的企业登记全称。');
  const request: DataRecord = { 'scene': scene, 'keyword': name, 'confirmed': true };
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
