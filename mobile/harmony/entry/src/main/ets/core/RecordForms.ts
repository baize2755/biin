import { DataRecord, LedgerError, buildContact, buildProject, text, validDate } from './LedgerCore';
import { generatedIdentifier, immutableIdentifier } from './Identifiers';

export const CONTACT_ROLES: string[] = ['客户', '供应商', '制片 / 员工', '股东', '其他'];
export const PROJECT_STATUSES: string[] = ['制作中', '待交付', '已完工', '已归档'];
export class ContactInput {
  id: string = ''; name: string = ''; role: string = '供应商';
  taxId: string = ''; address: string = ''; phone: string = ''; bank: string = ''; bankAccount: string = '';
  representative: string = ''; mailAddress: string = ''; contactName: string = ''; contactPhone: string = '';
  email: string = ''; postcode: string = ''; note: string = '';
}
export class ProjectInput {
  id: string = ''; name: string = ''; code: string = ''; contactId: string = '';
  contract: string = ''; budget: string = ''; rate: string = ''; status: string = '制作中';
  completionDate: string = ''; note: string = '';
}
function existingRecord(originalJSON: string, id: string, kind: string): DataRecord {
  if (!/^[\w-]{1,100}$/.test(id)) throw new LedgerError('记录编号无效');
  const record: DataRecord = originalJSON ? JSON.parse(originalJSON) as DataRecord : {};
  if (originalJSON && (text(record, 'id') !== id || text(record, 'kind') !== kind)) throw new LedgerError('编辑记录不匹配');
  return record;
}
function field(value: string, label: string, maximum: number = 240): string {
  const result: string = value.trim();
  if (result.length > maximum) throw new LedgerError(label + '最多 ' + maximum + ' 字');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(result)) throw new LedgerError(label + '包含无效字符');
  return result;
}
export function buildContactRecord(originalJSON: string, input: ContactInput, records: DataRecord[]): DataRecord {
  const record: DataRecord = existingRecord(originalJSON, input.id, 'contact');
  const base: DataRecord = buildContact(input.id, field(input.name, '名称'), input.role);
  if (records.some((r: DataRecord) => text(r, 'kind') === 'contact' && text(r, 'id') !== input.id && text(r, 'name').trim() === input.name.trim())) {
    throw new LedgerError('同名往来方已存在，请编辑已有资料或核对完整名称');
  }
  for (const key of Object.keys(base)) record[key] = base[key];
  record['taxId'] = field(input.taxId, '税号', 80);
  record['address'] = field(input.address, '注册地址', 500);
  record['phone'] = field(input.phone, '开票电话', 80);
  record['bank'] = field(input.bank, '开户银行');
  record['bankAccount'] = field(input.bankAccount, '银行账号', 100);
  record['representative'] = field(input.representative, '签约代表', 100);
  record['mailAddress'] = field(input.mailAddress, '邮寄地址', 500);
  record['contactName'] = field(input.contactName, '联系人', 100);
  record['contactPhone'] = field(input.contactPhone, '联系手机', 80);
  const email = field(input.email || '', '邮箱', 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new LedgerError('请填写有效的邮箱，例如 name@example.com');
  record['email'] = email;
  record['postcode'] = field(input.postcode, '邮编', 30);
  record['note'] = field(input.note, '备注', 4000);
  return record;
}
export function buildProjectRecord(originalJSON: string, input: ProjectInput, records: DataRecord[]): DataRecord {
  const record: DataRecord = existingRecord(originalJSON, input.id, 'project');
  const code = originalJSON ? immutableIdentifier(record, 'code', input.code) : '';
  if (code && records.some((r: DataRecord) => text(r, 'kind') === 'project' && text(r, 'id') !== input.id && text(r, 'code') === code)) throw new LedgerError('项目编号已存在');
  if (input.contactId && !records.some((r: DataRecord) => text(r, 'kind') === 'contact' && text(r, 'id') === input.contactId)) throw new LedgerError('请选择有效的客户 / 代理');
  if (input.completionDate && !validDate(input.completionDate)) throw new LedgerError('完工成本结转日无效');
  if (!PROJECT_STATUSES.includes(input.status) && (!originalJSON || text(record, 'status') !== input.status)) throw new LedgerError('项目状态无效');
  const base: DataRecord = buildProject(input.id, field(input.name, '项目名称'), field(code || '待云端分配', '项目编号', 100), input.contract, input.budget, input.rate);
  for (const key of Object.keys(base)) record[key] = base[key];
  record['code'] = code;
  record['contactId'] = input.contactId; record['status'] = input.status;
  record['completionDate'] = input.completionDate; record['note'] = field(input.note, '项目备注', 4000);
  return record;
}
export function referenceRecords(records: DataRecord[], pending: DataRecord[]): DataRecord[] {
  const result: DataRecord[] = records.slice();
  for (const record of pending) {
    if (!['contact', 'project'].includes(text(record, 'kind'))) continue;
    const index: number = result.findIndex((r: DataRecord) => text(r, 'id') === text(record, 'id'));
    if (index >= 0) result[index] = record; else result.push(record);
  }
  return result;
}
