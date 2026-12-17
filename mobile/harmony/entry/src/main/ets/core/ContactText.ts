import { DataRecord, LedgerError, text } from './LedgerCore';

export const CONTACT_TEXT_KEYS: string[] = ['name', 'role', 'taxId', 'address', 'phone', 'bank', 'bankAccount', 'representative', 'contactName', 'contactPhone', 'email', 'mailAddress', 'postcode'];
export const CONTACT_TEXT_LABELS: Record<string, string> = {
  "name": '名称/姓名', "role": '角色', "taxId": '税号', "address": '注册地址', "phone": '开票电话', "bank": '开户银行',
  "bankAccount": '银行账号', "representative": '签约代表', "contactName": '联系人', "contactPhone": '联系手机', "email": '邮箱', "mailAddress": '邮寄地址', "postcode": '邮编'
};
const ALIASES: Record<string, string> = {
  '往来方名称/姓名': 'name', '往来方名称': 'name', '来方名称/姓名': 'name', '名称/姓名': 'name', '公司全称/姓名': 'name', '公司名称': 'name',
  '公司全称': 'name', '单位名称': 'name', '企业名称': 'name', '开户名称': 'name', '账户名称': 'name', '户名': 'name', '姓名': 'name', '名称': 'name',
  '税号/统一社会信用代码': 'taxId', '统一社会信用代码': 'taxId', '纳税人识别号': 'taxId', '税号': 'taxId',
  '注册地址': 'address', '开票地址': 'address', '单位地址': 'address', '地址': 'address',
  '开票电话': 'phone', '注册电话': 'phone', '单位电话': 'phone',
  '开户银行': 'bank', '开户行': 'bank', '银行名称': 'bank',
  '银行账号': 'bankAccount', '银行账户': 'bankAccount', '收款账号': 'bankAccount', '银行卡号': 'bankAccount', '卡号': 'bankAccount', '账号': 'bankAccount',
  '签约代表': 'representative', '法定代表人': 'representative', '法人代表': 'representative',
  '联系人/收件人': 'contactName', '联系人': 'contactName', '收件人': 'contactName',
  '联系手机': 'contactPhone', '联系电话': 'contactPhone', '手机号码': 'contactPhone', '手机号': 'contactPhone', '手机': 'contactPhone', '电话': 'contactPhone',
  '电子邮箱': 'email', '电子邮件': 'email', '联系邮箱': 'email', '邮箱': 'email', 'email': 'email', 'Email': 'email', 'E-mail': 'email',
  '邮寄地址': 'mailAddress', '收件地址': 'mailAddress', '收货地址': 'mailAddress', '邮编': 'postcode', '邮政编码': 'postcode', '角色': 'role'
};

export function parseContactText(source: string): DataRecord {
  if (source.length > 16000) throw new LedgerError('资料文字不超过 16000 字');
  const normalized = source.replace(/：/g, ':').replace(/／/g, '/').replace(/\r/g, '');
  const names = Object.keys(ALIASES).sort((a: string, b: string) => b.length - a.length);
  const pattern = new RegExp('(' + names.join('|') + ')\\s*:', 'g');
  const result: DataRecord = {};
  const matches: RegExpExecArray[] = []; let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized)) !== null) matches.push(match);
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i]; const key = ALIASES[current[1]];
    let value = normalized.slice(current.index + current[0].length, i + 1 < matches.length ? matches[i + 1].index : normalized.length)
      .split('\n')[0].replace(/^[\s;；|]+|[\s;；|,，]+$/g, '').trim();
    if (key === 'bankAccount') value = value.replace(/[\s-]/g, '');
    if (!value || /^(?:\.{2,}|…+|待填|请填写|选填|无|暂无|-)$/.test(value)) continue;
    if (key === 'role') {
      value = value.replace(/\s*\/\s*/g, ' / ');
      if (!['客户', '供应商', '制片 / 员工', '股东', '其他'].includes(value)) continue;
    }
    if (!result[key]) result[key] = value;
  }
  // Unlabelled company/bank lines are useful, but do not guess personal names,
  // tax ids or account numbers from arbitrary text.
  if (!result['name']) {
    const line = normalized.split('\n').map((v: string) => v.trim()).find((v: string) => !v.includes(':') && /^[\u4e00-\u9fa5A-Za-z0-9（）()· ]{3,100}(有限公司|工作室)$/.test(v));
    if (line) result['name'] = line;
  }
  return result;
}

export function contactShareText(record: DataRecord): string {
  const role = text(record, 'role') || '往来方';
  const keys = role === '制片 / 员工' ? ['name', 'contactPhone', 'bank', 'bankAccount'] : ['name', 'taxId', 'address', 'phone', 'bank', 'bankAccount', 'contactName', 'contactPhone', 'email'];
  if (role === '制片 / 员工' && text(record,'email')) keys.push('email');
  return role + '，请补充资料，保留冒号前标题：\n' + keys.map((key: string) => CONTACT_TEXT_LABELS[key] + '：' + text(record, key)).join('\n');
}
