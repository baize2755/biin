// Verified notices locate orders. The caller must still verifyPayment against
// the immutable checkout before delivery. A refund only queues manual review.
import {X509Certificate} from 'node:crypto';
import {queryHuaweiOrder, validateGateway, verifiedReceipt} from './payment-gateways.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const identifier = value => matches(value, /^[\x21-\x7e]{1,256}$/);
const timestamp = value => Number.isSafeInteger(value) && value > 0 && value <= Date.now() + 300000;
const amount = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const inactive = (eventId, event = 'ignore') => ({event,eventId,orderId:'',transactionId:''});

function check(valid) {
  if (!valid) throw new Error('支付通知核验失败。');
}

// App Store Server Notifications V2. The envelope and transaction are distinct JWSs.
function appleNotice(notice, config, root, sandbox) {
  const {notificationUUID:eventId,notificationType:type,data} = notice;
  const environment = sandbox ? 'Sandbox' : 'Production';
  const app = data ?? notice.summary ?? notice.appData;
  check(notice.version === '2.0' && matches(eventId,uuid) && timestamp(notice.signedDate)
    && identifier(type) && app?.bundleId === config.bundleId && app.environment === environment);
  if (!sandbox && config.appAppleId) {
    check(Number.isSafeInteger(app.appAppleId) && String(app.appAppleId) === String(config.appAppleId));
  }
  if (type === 'TEST') return inactive(eventId,'test');
  if (type !== 'ONE_TIME_CHARGE' && type !== 'REFUND') return inactive(eventId);

  const tx = verifiedReceipt(data.signedTransactionInfo,root,true);
  check(tx.bundleId === config.bundleId && tx.environment === environment);
  if (!['Consumable','Non-Renewing Subscription'].includes(tx.type)) return inactive(eventId);
  const {transactionId,appAccountToken} = tx;
  check(matches(transactionId,/^\d{1,32}$/) && matches(appAccountToken,uuid)
    && tx.inAppOwnershipType === 'PURCHASED' && tx.quantity === 1
    && tx.currency === 'CNY' && Number.isSafeInteger(tx.price) && amount(tx.price / 10));
  const orderId = appAccountToken.replaceAll('-','').toLowerCase();
  const result = {eventId,orderId,transactionId,amountCents:tx.price / 10};
  if (type === 'REFUND') {
    check(timestamp(tx.revocationDate));
    // Percentages can be rounded. Never turn a prorated refund into the full price.
    const full = tx.revocationType === 'REFUND_FULL'
      && (tx.revocationPercentage == null || tx.revocationPercentage === 100000);
    return {...result,event:'refund',...(full ? {refundCents:result.amountCents} : {})};
  }
  check(tx.revocationDate == null && tx.revocationReason == null
    && tx.revocationType == null && tx.revocationPercentage == null);
  return {...result,event:'paid',proof:{transactionId}};
}

async function huaweiNotice(notice, config, sandbox) {
  const {notificationRequestId:eventId,notificationType:type,notificationSubtype:subtype,notificationMetaData:meta} = notice;
  check(notice.notificationVersion === 'v3' && identifier(eventId) && timestamp(notice.signedTime)
    && identifier(type) && meta?.applicationId === config.appId && meta.environment === (sandbox ? 'SANDBOX' : 'NORMAL'));
  if (type === 'TEST') {
    check(!sandbox);
    return inactive(eventId,'test');
  }
  const purchase = type === 'DID_NEW_TRANSACTION' && (subtype === undefined || subtype === 'INITIAL_BUY');
  const refund = type === 'REVOKE' && (subtype === undefined || subtype === 'REFUND_TRANSACTION');
  if (!purchase && !refund) return inactive(eventId);
  check(Number.isInteger(meta.type));
  if (meta.type !== 0 && meta.type !== 3) return inactive(eventId);
  const {purchaseOrderId,purchaseToken} = meta;
  check(identifier(purchaseOrderId) && identifier(purchaseToken));
  const proof = {purchaseOrderId,purchaseToken};

  // HarmonyOS IAP v3 notifications contain no developerPayload or amount.
  // Read them only from the signed status query bound to this token and order.
  let tx;
  try { tx = await queryHuaweiOrder(config,proof) }
  catch { throw Object.assign(new Error('暂时无法核对华为订单。'), {status:503}) }
  check(tx.environment === meta.environment && tx.productType === String(meta.type)
    && matches(tx.developerPayload,/^[a-f0-9]{32}$/) && tx.currency === 'CNY' && amount(tx.price)
    && (tx.quantity === undefined || tx.quantity === 1));
  const result = {eventId,orderId:tx.developerPayload,transactionId:purchaseOrderId,amountCents:tx.price};
  // Delivery may be delayed until after a refund. Never grant on a stale purchase.
  if (refund || tx.revocationTime != null || tx.purchaseOrderRevocationReasonCode != null) {
    return {...result,event:'refund'};
  }
  check(tx.purchaseState === undefined || tx.purchaseState === 0);
  return {...result,event:'paid',proof};
}

export async function parseStoreNotification(channel, config, {headers,raw,sandbox = false} = {}) {
  try {
    check((channel === 'apple' || channel === 'huawei') && typeof sandbox === 'boolean'
      && Buffer.isBuffer(raw) && raw.length <= 256 * 1024
      && matches(headers?.['content-type'],/^application\/json(?:\s*;|$)/i));
    const body = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
    validateGateway(channel,config);
    const root = new X509Certificate(config.rootCert);
    const apple = channel === 'apple';
    const notice = verifiedReceipt(apple ? body.signedPayload : body.jwsNotification,root,apple);
    return apple ? appleNotice(notice,config,root,sandbox) : await huaweiNotice(notice,config,sandbox);
  } catch (error) {
    // Parsing and signature errors may contain raw input. Never forward them.
    if (error?.status === 503) throw error;
    throw Object.assign(new Error('支付通知核验失败。'), {status:400});
  }
}
