import { DataRecord, LedgerError, formatMoney, parseCents, text, validDate } from './LedgerCore';

const MAX_OPC_CENTS = 100000000000;
const WORKING = ['accepted', 'revision', 'delivered'];

export interface OpcState {
  connected: boolean;
  revoked: boolean;
  previousCode: string;
  origin: string;
  me: DataRecord;
  members: DataRecord[];
  orders: DataRecord[];
  capabilities: DataRecord;
  canInvite: boolean;
  cardError: string;
  availabilityPending: boolean;
}

export function objectRecord(value: Object): DataRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as DataRecord : {};
}

export function recordList(value: Object): DataRecord[] {
  if (!Array.isArray(value)) return [];
  return (value as Object[]).filter((row: Object) => !!row && typeof row === 'object' && !Array.isArray(row)) as DataRecord[];
}

export function stringList(value: Object): string[] {
  if (!Array.isArray(value)) return [];
  return (value as Object[]).filter((row: Object) => typeof row === 'string') as string[];
}

export function cloudCents(value: Object): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : NaN;
}

export function amountText(value: Object): string {
  const cents = cloudCents(value);
  return Number.isSafeInteger(cents) ? '¥ ' + formatMoney(cents) : '待核对';
}

export function readOpcState(value: DataRecord): OpcState {
  if (typeof value['connected'] !== 'boolean' || !Array.isArray(value['members']) || !Array.isArray(value['orders'])) {
    throw new LedgerError('协作网络返回的资料不完整，请刷新。');
  }
  const me = objectRecord(value['me']);
  const origin = text(value, 'origin');
  const previousCode = text(objectRecord(value['previous']), 'code');
  if (value['connected'] && (!/^[1-9]\d{5}$/.test(text(me, 'code')) || !origin)) {
    throw new LedgerError('协作网络身份未核实，请刷新。');
  }
  return {
    connected: value['connected'] === true, revoked: value['revoked'] === true, origin: origin, me: me,
    previousCode: !value['connected'] && /^[1-9]\d{5}$/.test(previousCode) ? previousCode : '',
    members: recordList(value['members']), orders: recordList(value['orders']), capabilities: objectRecord(value['capabilities']),
    canInvite: value['canInvite'] === true, cardError: text(value, 'cardError'), availabilityPending: value['availabilityPending'] === true
  };
}

export function closedOrder(order: DataRecord): boolean {
  return ['settled', 'declined', 'cancelled'].includes(text(order, 'status'));
}

export function orderStatus(order: DataRecord): string {
  if (order['change']) return '待确认变更';
  if (order['pendingCost']) return '待核对成本';
  if (order['quote']) return '待确认报价';
  const state = text(order, 'status');
  if (state === 'approved' && Number(order['paidCents']) > 0) return '部分已付';
  const names: Record<string, string> = {
    'invited': '待接单', 'accepted': '待交付', 'delivered': '待验收', 'revision': '待修改',
    'approved': '待付款', 'paid': '待确认到账', 'settled': '已结清', 'cancelled': '已撤回', 'declined': '已谢绝'
  };
  return names[state] || '状态待核对';
}

export function orderActions(order: DataRecord, code: string): string[] {
  const from = text(order, 'from');
  const to = text(order, 'to');
  if (!code || from === to || (from !== code && to !== code)) return [];
  const receiving = to === code;
  const status = text(order, 'status');
  if (status === 'invited') {
    if (receiving) return order['quote'] ? ['withdrawQuote'] : ['accept', 'quote', 'decline'];
    return order['quote'] ? ['acceptQuote', 'rejectQuote', 'cancel'] : ['cancel'];
  }
  if (WORKING.includes(status)) {
    if (order['change']) return text(objectRecord(order['change']), 'by') === (receiving ? from : to) ?
      ['acceptChange', 'rejectChange'] : [];
    if (!receiving && order['pendingCost'] && objectRecord(order['projectView'])['allowCost'] === true) {
      return ['costApprove', 'costReject', 'propose'];
    }
    if (status === 'delivered') return receiving ? ['propose'] : ['approve', 'revise', 'propose'];
    return receiving ? ['deliver', 'propose'] : ['propose'];
  }
  if (!receiving && status === 'approved') return ['pay'];
  if (receiving && status === 'paid') return ['receipt'];
  return [];
}

export function pendingOrder(order: DataRecord, code: string): boolean {
  const first = orderActions(order, code)[0];
  return ['accept', 'acceptQuote', 'acceptChange', 'costApprove', 'deliver', 'approve', 'pay', 'receipt'].includes(first);
}

export function actionLabel(action: string): string {
  const labels: Record<string, string> = {
    'accept': '接受委托', 'decline': '谢绝委托', 'cancel': '撤回委托', 'quote': '提交新报价',
    'withdrawQuote': '撤回报价', 'acceptQuote': '接受新报价', 'rejectQuote': '退回报价',
    'propose': '申请变更', 'acceptChange': '接受变更', 'rejectChange': '退回变更',
    'deliver': '提交交付成果', 'revise': '要求修改', 'approve': '确认验收', 'pay': '登记付款', 'receipt': '确认到账',
    'share': '更新共享资料', 'unshare': '停止共享', 'costPermission': '制作报价权限', 'costSubmit': '提交制作报价',
    'costApprove': '确认制作预算', 'costReject': '退回制作报价', 'bind': '关联本工作室项目'
  };
  return labels[action] || '确认操作';
}

export function newOrderDraft(day: string, projectId: string = ''): DataRecord {
  return { 'projectId': projectId, 'title': '', 'scope': '', 'workStart': day, 'workEnd': day,
    'due': day, 'payDue': day, 'brief': '', 'publicName': '', 'timeline': false, 'allowCost': false };
}

export function updateRecord(row: DataRecord, key: string, value: Object): DataRecord {
  const next: DataRecord = {};
  Object.keys(row).forEach((name: string) => { next[name] = row[name]; });
  next[key] = value;
  return next;
}

export function checkSchedule(row: DataRecord): void {
  const start = text(row, 'workStart');
  const end = text(row, 'workEnd');
  const due = text(row, 'due');
  const pay = text(row, 'payDue');
  if (![start, end, due, pay].every((value: string) => validDate(value)) || start > end || end > due || due > pay) {
    throw new LedgerError('请依次核对开工、完工、交付和约定付款日期。');
  }
}

export function checkedAmount(value: string, allowZero: boolean = false): number {
  const amount = parseCents(value, allowZero);
  if (amount > MAX_OPC_CENTS) throw new LedgerError('金额超过协作网络允许的上限。');
  return amount;
}

export function signedDelta(value: string): number {
  const clean = value.trim();
  return clean.startsWith('-') ? -checkedAmount(clean.slice(1), true) : checkedAmount(clean, true);
}

export function lineTotal(member: DataRecord, lines: DataRecord[]): number {
  const services = recordList(member['services']);
  const groups: string[] = [];
  let total = 0;
  if (!lines.length || lines.length > 40) throw new LedgerError('请为本单选择 1 至 40 项服务。');
  for (const row of lines) {
    const service = services.find((s: DataRecord) => text(s, 'id') === text(row, 'id'));
    if (!service) throw new LedgerError('伙伴服务已变化，请重新选择。');
    const group = text(service, 'parentId') || text(service, 'id');
    if (groups.includes(group)) throw new LedgerError('同一项服务请只选择一个报价档。');
    const quantity = cloudCents(row['qty']);
    const price = cloudCents(service['priceCents']);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 9999 || !Number.isSafeInteger(price) || price < 0) {
      throw new LedgerError('请填写正确数量并核对服务报价。');
    }
    groups.push(group);
    total += quantity * price;
  }
  if (!Number.isSafeInteger(total) || total > MAX_OPC_CENTS) throw new LedgerError('总金额超出协作网络允许的范围。');
  return total;
}

export function orderSubmission(draft: DataRecord, member: DataRecord, lines: DataRecord[], requestId: string,
  files: DataRecord[]): DataRecord {
  const to = text(member, 'code');
  const version = cloudCents(member['version']);
  const title = text(draft, 'title').trim();
  const scope = text(draft, 'scope').trim();
  const projectId = text(draft, 'projectId');
  if (!projectId) throw new LedgerError('请先选择本次协作的项目。');
  if (!/^[1-9]\d{5}$/.test(to) || !version || member['available'] !== true) {
    throw new LedgerError('伙伴暂不可接单，请刷新后核对。');
  }
  if (!title || title.length > 100 || !scope || scope.length > 1500) {
    throw new LedgerError('请填写委托名称、工作范围与验收约定。');
  }
  checkSchedule(draft);
  const cents = lineTotal(member, lines);
  const manual = text(draft, 'amount').trim();
  const services = recordList(member['services']);
  const negotiated = lines.some((line: DataRecord) => services.some((service: DataRecord) =>
    text(service, 'id') === text(line, 'id') && service['priceCents'] === 0));
  if (negotiated && !manual) throw new LedgerError('所选服务包含面议，请填写双方商定的总价。');
  const share: DataRecord = { 'name': text(draft, 'publicName').trim() || title, 'brief': text(draft, 'brief').trim(),
    'allowCost': draft['allowCost'] === true, 'files': [] };
  if (draft['timeline'] !== true) share['timeline'] = JSON.parse('null') as Object;
  const packet: DataRecord = { 'projectId': projectId, 'requestId': requestId, 'to': to, 'title': title, 'scope': scope,
    'workStart': text(draft, 'workStart'), 'workEnd': text(draft, 'workEnd'), 'due': text(draft, 'due'), 'payDue': text(draft, 'payDue'),
    'profileVersion': version, 'amountCents': manual ? checkedAmount(manual) : cents, 'lines': lines, 'projectView': share };
  if (files.length > 0) {
    const selection: DataRecord = { 'to': to, 'confirmed': true, 'files': files };
    packet['orderMaterials'] = selection;
  }
  return packet;
}
