import { DataRecord, LedgerError } from './LedgerCore';

export const COMPANY_API = '/ledger/api/opc/company';
export const SERVICES_API = '/ledger/api/opc/providers';

export const COMPANY_SCENES: Record<string, string> = {
  'search': '企业模糊搜索', 'identity': '客户身份识别', 'verify': '企业信息核验', 'risk': '合作风险排查', 'report': '综合调查报告'
};

export const SCENE_HINTS: Record<string, string> = {
  'search': '线索阶段优先查简称，只获取候选企业，不自动追加付费核验。',
  'identity': '客户建档时查工商登记资料，核对名称、登记状态和信用代码。',
  'verify': '合同签署、开票之前，用全称与统一社会信用代码核对同一主体。',
  'risk': '采购、合伙及重要付款前，查企业自身风险统计。',
  'report': '查询风险统计并复用已有工商资料。缺少的信息单独列出，不自动加购其他查询。'
};

export function companyRequest(scene: string, keyword: string, code: string): DataRecord {
  const name = keyword.trim();
  if (!Object.keys(COMPANY_SCENES).includes(scene)) throw new LedgerError('请先选择业务场景。');
  if (name.length < 2 || name.length > 160) throw new LedgerError('请输入 2 至 160 字的企业名称。');
  const request: DataRecord = { scene: scene, keyword: name, confirmed: true };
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
