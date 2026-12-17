import { DataRecord, text, formatMoney } from './LedgerCore';
export const PHASE_KEYS: string[] = ['creative','preproduction','shoot','edit','finish','delivery','custom'];
export const PHASE_NAMES: string[] = ['创意脚本','前期筹备','拍摄','剪辑','后期制作','交付','自定义'];
export const ANCHOR_KEYS: string[] = ['shootStart','shootEnd','editLock','plannedDelivery','actualDelivery','acceptedAt','invoiceAt','signedAt','manual'];
export const ANCHOR_NAMES: string[] = ['计划开拍','计划拍摄结束','计划定剪','计划交付','实际交付','实际验收','实际收票 / 开票','合同签署','指定日期'];
export const DOCUMENT_KEYS: string[] = ['timeline','quote','cost','terms'];
export const DOCUMENT_NAMES: string[] = ['制片排期 timeline','客户报价单','供应商成本表','合同付款条款'];
export const CATEGORY_KEYS: string[] = ['receivable','payable','invoice','acceptance','custom'];
export const CATEGORY_NAMES: string[] = ['客户应收','供应商应付','开票','交付验收','其他履约'];
export function objectAt(record: DataRecord, key: string): DataRecord { const value=record[key];return value && typeof value === 'object' && !Array.isArray(value) ? value as DataRecord : {}; }
export function numeric(record: DataRecord,key: string): number { const n=Number(record[key]);return Number.isFinite(n) ? n : 0; }
export function amountText(record: DataRecord,key: string): string { return '¥ '+formatMoney(numeric(record,key)); }
export function yuanText(record: DataRecord,key: string): string { return record[key] === null || record[key] === undefined ? '' : (numeric(record,key)/100).toFixed(2); }
export function named(keys: string[],names: string[],key: string): string { return names[keys.indexOf(key)] || '未确定'; }
export function nodeState(node: DataRecord): string { if(text(node,'status')==='cancelled')return '已取消';if(node['refundReview']===true)return '存在退款 · 需复核';if(text(node,'settlementStatus')==='paid')return '实际款项已匹配';if(numeric(node,'allocatedCents')>0)return '已匹配 '+amountText(node,'allocatedCents');return text(node,'status')==='done' ? '已跟进 · 款项待匹配' : '等待跟进'; }
export function dateLists(value: string): string[] { return value.split(/[\s,，]+/).filter((x:string)=>!!x); }

export interface AssignedScheduleAccess {
  scoped: boolean;
  permissions: string[];
}

export function assignedScheduleAccess(permissionKey: string): AssignedScheduleAccess {
  try {
    const grant = JSON.parse(permissionKey) as string[][];
    if (Array.isArray(grant[0]) && Array.isArray(grant[1])) {
      return { scoped: grant[0].includes('employee') || grant[0].includes('contractor'), permissions: grant[1] };
    }
  } catch (_) {}
  return { scoped: false, permissions: [] };
}

export function assignedTaskInput(form: DataRecord): DataRecord {
  const input: DataRecord = {
    'title': text(form, 'title').trim(), 'phase': text(form, 'phase'),
    'startDate': text(form, 'startDate'), 'endDate': text(form, 'endDate'), 'location': text(form, 'location')
  };
  const id = text(form, 'id');
  if (id) input['id'] = id;
  return input;
}
