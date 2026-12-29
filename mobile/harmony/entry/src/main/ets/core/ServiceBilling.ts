import { DataRecord, LedgerError, localDate, text } from './LedgerCore';
import { cloudCents, objectRecord, recordList, stringList } from './Collaboration';
import { checkOrder } from './NetworkEnrollment';

export const BILLING_API = '/ledger/api/opc/billing';

export function checkedWallet(wallet: DataRecord): DataRecord {
  if (!/^[1-9][0-9]{5}$/.test(text(wallet, 'code')) || typeof wallet['free'] !== 'boolean' ||
    typeof wallet['accepted'] !== 'boolean' || !Number.isSafeInteger(cloudCents(wallet['revision'])) ||
    !Number.isSafeInteger(cloudCents(wallet['balance'])) || !Number.isSafeInteger(cloudCents(wallet['held'])) ||
    !Array.isArray(wallet['orders']) || !Array.isArray(wallet['ledger'])) {
    throw new LedgerError('服务点资料不完整，请刷新核对。');
  }
  return wallet;
}

export function hasPaidService(wallet: DataRecord): boolean {
  const rates = objectRecord(wallet['rates']);
  return wallet['enabled'] === true && wallet['paidAccess'] === true && wallet['free'] === false &&
    Object.keys(rates).some((key: string): boolean => cloudCents(rates[key]) > 0);
}

export function creditPlans(wallet: DataRecord): DataRecord[] {
  if (!hasPaidService(wallet) || !stringList(wallet['channels']).includes('huawei')) {
    return [];
  }
  const pending = objectRecord(wallet['pending']);
  return recordList(wallet['plans']).filter((row: DataRecord): boolean =>
    !!text(row, 'id') && !!text(row, 'productId').trim() && cloudCents(row['amountCents']) > 0 &&
    cloudCents(row['points']) > 0 && (!pending['id'] || (pending['channel'] === 'huawei' &&
    pending['platform'] === 'harmony' && pending['planId'] === row['id'] && pending['points'] === row['points'] &&
    pending['amountCents'] === row['amountCents'] && pending['productId'] === row['productId'])));
}

export function checkCreditOrder(order: DataRecord, plan: DataRecord, previous: DataRecord): void {
  checkOrder(order, plan);
  if (order['platform'] !== 'harmony' || order['planId'] !== plan['id'] || order['points'] !== plan['points'] ||
    !(cloudCents(order['points']) > 0) || !(cloudCents(order['amountCents']) > 0) ||
    (previous['id'] && previous['id'] !== order['id'])) {
    throw new LedgerError('订单已变化，请刷新。未发起支付。');
  }
}

export function rateLines(wallet: DataRecord): string[] {
  const names: Record<string, string> = {
    'doubao': '豆包', 'search': '工商信息', 'fuzzy': '模糊搜索', 'identity': '客户身份识别',
    'verify': '企业核验', 'risk': '风险排查'
  };
  const rates = objectRecord(wallet['rates']);
  return Object.keys(names).map((key: string): string => {
    const label = names[key] + '    ';
    const paid = cloudCents(rates[key]) > 0;
    if (rates[key] === 0 || (paid && wallet['free'] === true)) {
      return label + '免费';
    }
    return label + (paid ? text(rates, key) + (key === 'fuzzy' ? ' 点 / 页' : ' 点 / 次') : '暂不可用');
  });
}

export function billingDate(row: DataRecord): string {
  const created = new Date(Number(row['created']));
  return Number.isFinite(created.getTime()) ? localDate(created) : '日期待核对';
}

export function billState(row: DataRecord): string {
  const states: Record<string, string> = {
    'paid': '已支付', 'ordered': '待确认', 'closed': '已关闭', 'refunded': '已退款'
  };
  return states[text(row, 'status')] || '待核对';
}

export function invoiceInfo(row: DataRecord): string {
  if (row['status'] !== 'paid') {
    return '';
  }
  if (row['channel'] === 'huawei') {
    return '开票请在系统设置进入华为账号 → 付款与账单 → 购买记录 → 订单详情 → 申请发票。';
  }
  if (row['channel'] === 'apple') {
    return '请用原 Apple 账户查看购买记录，开票可咨询 Apple 支持。';
  }
  const info = objectRecord(row['invoice']);
  if (info['status'] === 'issued') {
    return '已开票  ' + text(info, 'number');
  }
  if (info['status'] === 'requested') {
    return '开票申请处理中';
  }
  return info['status'] === 'returned' ? '开票申请已退回，请在原渠道核对。' : '请在原渠道申请开票。';
}
