import { DataRecord, LedgerError, text } from './LedgerCore';
import { objectRecord, recordList, stringList } from './Collaboration';

export const ENROLL_API = '/ledger/api/opc/enroll';

export function identityLabel(kind: string): string {
  return kind === 'personal' ? '个人' : kind === 'company' ? '企业 / 组织' : '';
}

export function enrollBody(action: string, data: DataRecord): DataRecord {
  data['action'] = action;
  data['platform'] = 'harmony';
  return data;
}

// Reconcile an existing direct-merchant order only. Never close a pending store purchase.
export function canCancelDirect(order: DataRecord): boolean {
  return ['wechat', 'alipay'].includes(text(order, 'channel')) && ['android', 'web'].includes(text(order, 'platform')) &&
    /^[a-f0-9]{32}$/.test(text(order, 'id'));
}

export function cancelDirect(order: DataRecord): DataRecord {
  if (!canCancelDirect(order)) throw new LedgerError('请在原渠道核对购买记录。');
  return { 'action': 'cancel', 'confirmed': true, 'orderId': order['id'], 'platform': order['platform'],
    'channel': order['channel'], 'wechatH5': order['wechatH5'] === true };
}

export function validPlans(catalog: DataRecord): DataRecord[] {
  if (catalog['mode'] !== 'paid') return [];
  return recordList(catalog['plans']).filter((item: DataRecord): boolean => {
    const months = item['months'];
    const amount = item['amountCents'];
    const listPrice = item['priceCents'];
    return !!text(item, 'id') && !!text(item, 'title') && typeof months === 'number' &&
      Number.isSafeInteger(months) && months > 0 && typeof amount === 'number' &&
      Number.isSafeInteger(amount) && amount > 0 && typeof listPrice === 'number' &&
      Number.isSafeInteger(listPrice) && listPrice >= amount;
  });
}

export function allowedPlan(catalog: DataRecord, plan: DataRecord): boolean {
  return catalog['mode'] === 'paid' && stringList(catalog['channels']).includes('huawei') &&
    typeof plan['productId'] === 'string' && !!text(plan, 'productId').trim() &&
    validPlans(catalog).some((item: DataRecord) => item['id'] === plan['id'] &&
      item['amountCents'] === plan['amountCents'] && item['productId'] === plan['productId']);
}

export function activationReady(catalog: DataRecord): boolean {
  const state = objectRecord(catalog['application'])['status'];
  return (state === 'approved' && catalog['mode'] === 'free') || state === 'paid' || state === 'joined';
}

export function checkOrder(order: DataRecord, plan: DataRecord): void {
  const payload = objectRecord(order['payload']);
  if (!/^[a-f0-9]{32}$/.test(text(order, 'id')) || order['channel'] !== 'huawei' ||
      !plan['productId'] || order['productId'] !== plan['productId'] ||
      (order['planId'] !== undefined && order['planId'] !== plan['id']) ||
      order['amountCents'] !== plan['amountCents'] || payload['productId'] !== plan['productId'] ||
      payload['developerPayload'] !== order['id']) {
    throw new LedgerError('订单信息与所选方案不一致。请刷新后核对，尚未发起支付。');
  }
}

// The payload is untrusted. Use only the two reference fields to locate the
// order. The hub independently queries Huawei and verifies the purchase.
export function purchaseReference(claims: DataRecord, order: DataRecord): DataRecord | undefined {
  if (order['channel'] !== 'huawei' || !/^[a-f0-9]{32}$/.test(text(order, 'id')) ||
      claims['developerPayload'] !== order['id'] || !order['productId'] ||
      claims['productId'] !== order['productId'] || typeof claims['purchaseOrderId'] !== 'string' ||
      typeof claims['purchaseToken'] !== 'string' || !claims['purchaseToken'] || !claims['purchaseOrderId']) return undefined;
  return { 'purchaseOrderId': claims['purchaseOrderId'], 'purchaseToken': claims['purchaseToken'] };
}

export function feedbackAddress(info: DataRecord): string {
  const email = text(info, 'email').trim();
  return email.length <= 254 && /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email) ? email : '';
}

export function feishuAddress(info: DataRecord): string {
  const link = text(info, 'feishu').trim();
  return link.length <= 500 && !/\/bot\/|webhook/i.test(link) && /^https:\/\/(?:[a-z0-9-]+\.)*feishu\.cn\/[^\s\\]*$/i.test(link) ? link : '';
}
