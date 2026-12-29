import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { iap } from '@kit.IAPKit';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { objectRecord } from '../core/Collaboration';
import { purchaseReference } from '../core/NetworkEnrollment';

const MEMBERSHIP = iap.ProductType.NONRENEWABLE;

// Parsing only routes this device's pending references to the correct
// workspace. Neither the JWS payload nor createPurchase grants membership.
function reference(data: string, order: DataRecord): DataRecord | undefined {
  try {
    const source = JSON.parse(data) as DataRecord;
    const parts = text(source, 'jwsPurchaseOrder').split('.');
    if (parts.length !== 3 || !parts[1] || parts[1].length > 65536) return undefined;
    const encoded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const buffer = new util.Base64Helper().decodeSync(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '='));
    const payload = util.TextDecoder.create('utf-8').decodeToString(buffer);
    return purchaseReference(JSON.parse(payload) as DataRecord, order);
  } catch (_) { return undefined; }
}

export async function pendingPurchase(host: common.UIAbilityContext, order: DataRecord,
  active: () => boolean, type: iap.ProductType = MEMBERSHIP): Promise<DataRecord | undefined> {
  await iap.queryEnvironmentStatus(host);
  const query: iap.QueryPurchasesParameter = { productType: type, queryType: iap.PurchaseQueryType.UNFINISHED };
  for (let page = 0; page < 20 && active(); page++) {
    const result = await iap.queryPurchases(host, query);
    for (const row of result.purchaseDataList) {
      const proof = reference(row, order);
      if (proof) return proof;
    }
    if (!result.continuationToken) return undefined;
    query.continuationToken = result.continuationToken;
  }
  throw new LedgerError('未能核对全部待确认订单，请稍后重试。');
}

export async function buyProduct(host: common.UIAbilityContext, order: DataRecord,
  active: () => boolean, type: iap.ProductType = MEMBERSHIP): Promise<DataRecord> {
  const payload = objectRecord(order['payload']);
  if (payload['sandbox'] === true && !await iap.isSandboxActivated(host)) {
    throw new LedgerError('当前是测试订单，请先在手机登录并启用华为沙盒测试账号。未发起付款。');
  }
  const productId = text(order, 'productId');
  const products = await iap.queryProducts(host, { productType: type, productIds: [productId] });
  const product = products.find((item: iap.Product) => item.id === productId && item.type === type);
  if (!product || (product.status !== undefined && product.status !== iap.ProductStatus.VALID) ||
      product.currency !== 'CNY' || product.microPrice !== Number(order['amountCents']) * 10000) {
    throw new LedgerError('华为商品未上架或价格与所选方案不一致，未发起支付。请联系柏应核对。');
  }
  if (!active()) throw new LedgerError('请返回原工作台继续。');
  const request: iap.PurchaseParameter = { productId: productId, productType: type,
    developerPayload: text(payload, 'developerPayload') };
  const purchase = await iap.createPurchase(host, request);
  const proof = reference(purchase.purchaseData, order);
  if (!proof) throw new LedgerError('付款凭据待核对，请点「恢复购买」，不要重复付款。');
  return proof;
}

export async function finishProduct(host: common.UIAbilityContext, proof: DataRecord,
  type: iap.ProductType = MEMBERSHIP): Promise<void> {
  await iap.finishPurchase(host, { productType: type, purchaseOrderId: text(proof, 'purchaseOrderId'),
    purchaseToken: text(proof, 'purchaseToken') });
}

// Existing membership orders retain non-renewable subscription semantics.
export async function buyMembership(host: common.UIAbilityContext, order: DataRecord,
  active: () => boolean): Promise<DataRecord> {
  return buyProduct(host, order, active, MEMBERSHIP);
}

export async function finishMembership(host: common.UIAbilityContext, proof: DataRecord): Promise<void> {
  return finishProduct(host, proof, MEMBERSHIP);
}
