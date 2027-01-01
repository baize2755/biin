// A verified notification locates an order. The caller must check the order snapshot,
// deduplicate the event and confirm a payment via verifyPayment before granting it.
import {createDecipheriv} from 'node:crypto';
import {aliBinding, aliCents, merchantNotificationKey, rsaVerify, verifyWechatMessage} from './payment-gateways.mjs';

const utf8 = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const matches = (value, expression) => typeof value === 'string' && expression.test(value);
function check(ok) {
  if (!ok) throw new Error('Invalid notification');
}

function notification(event, eventId, orderId, transactionId, amountCents, refundCents) {
  check(matches(eventId,/^[\w.-]{1,128}$/) && matches(orderId,/^[a-f0-9]{32}$/)
    && matches(transactionId,/^\d{1,64}$/)
    && Number.isSafeInteger(amountCents) && amountCents > 0 && amountCents <= 2147483647);
  const result = {event,eventId,orderId,transactionId,amountCents};
  if (event === 'refund') {
    check(Number.isSafeInteger(refundCents) && refundCents > 0 && refundCents <= amountCents);
    result.refundCents = refundCents;
  }
  return result;
}

function wechat(config, publicKey, headers, raw) {
  verifyWechatMessage(config,publicKey,name => headers['wechatpay-'+name],raw);
  const {id,event_type,resource_type,resource} = JSON.parse(utf8.decode(raw));
  const {algorithm,original_type,nonce,ciphertext,associated_data = ''} = resource;
  const paid = event_type === 'TRANSACTION.SUCCESS';
  check(paid || ['REFUND.SUCCESS','REFUND.CLOSED','REFUND.ABNORMAL'].includes(event_type));
  check(resource_type === 'encrypt-resource' && algorithm === 'AEAD_AES_256_GCM'
    && original_type === (paid ? 'transaction' : 'refund') && matches(nonce,/^[\x21-\x7e]{12}$/)
    && typeof associated_data === 'string' && associated_data.length <= 16
    && matches(ciphertext,/^[A-Za-z0-9+/]+={0,2}$/));
  const bytes = Buffer.from(ciphertext,'base64');
  check(bytes.length > 16 && bytes.toString('base64') === ciphertext);
  const decipher = createDecipheriv('aes-256-gcm',Buffer.from(config.apiV3Key),Buffer.from(nonce),{authTagLength:16});
  decipher.setAAD(Buffer.from(associated_data));
  decipher.setAuthTag(bytes.subarray(-16));
  const plaintext = Buffer.concat([decipher.update(bytes.subarray(0,-16)),decipher.final()]);
  const tx = JSON.parse(utf8.decode(plaintext));
  check(tx.mchid === config.mchId);
  if (paid) {
    check(tx.appid === config.appId && tx.trade_state === 'SUCCESS'
      && ['APP','NATIVE','MWEB'].includes(tx.trade_type) && tx.amount.currency === 'CNY');
    return notification('paid',id,tx.out_trade_no,tx.transaction_id,tx.amount.total);
  }
  // Domestic refund notifications do not always include appid or currency.
  check((tx.appid === undefined || tx.appid === config.appId)
    && (tx.amount.currency === undefined || tx.amount.currency === 'CNY')
    && tx.refund_status === event_type.slice('REFUND.'.length) && matches(tx.refund_id,/^\d{1,64}$/));
  return notification(tx.refund_status === 'SUCCESS' ? 'refund' : 'ignore',
    id,tx.out_trade_no,tx.transaction_id,tx.amount.total,tx.amount.refund);
}

// Decode form fields exactly once. Reject duplicates (including encoded aliases),
// invalid escapes and ambiguous separators before building the RSA2 signing string.
function alipayForm(raw, publicKey) {
  const fields = Object.create(null);
  const decode = value => decodeURIComponent(value.replace(/\+/g,' '));
  for (const part of utf8.decode(raw).split('&')) {
    const split = part.indexOf('=');
    check(split > 0);
    const key = decode(part.slice(0,split)), value = decode(part.slice(split+1));
    check(/^[a-z][a-z0-9_]{0,63}$/.test(key) && !Object.hasOwn(fields,key) && !/&[a-z][a-z0-9_]*=/.test(value));
    fields[key] = value;
  }
  check(fields.sign_type === 'RSA2');
  const data = Object.keys(fields).filter(k => k !== 'sign' && k !== 'sign_type')
    .sort().map(k => k + '=' + fields[k]).join('&');
  check(rsaVerify(publicKey,data,fields.sign));
  return fields;
}

function alipay(config, publicKey, raw) {
  const tx = alipayForm(raw,publicKey);
  check(tx.notify_type === 'trade_status_sync' && tx.app_id === config.appId && tx.seller_id === config.sellerId
    && (tx.auth_app_id === undefined || tx.auth_app_id === config.appId)
    && (tx.charset === undefined || /^utf-8$/i.test(tx.charset))
    && ['currency','trans_currency','settle_currency'].every(k => tx[k] === undefined || tx[k] === 'CNY')
    && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(tx.notify_time));
  const sent = Date.parse(tx.notify_time.replace(' ','T')+'+08:00');
  check(Math.abs(Date.now()-sent) <= 300000);
  const amountCents = aliCents(tx.total_amount);
  if (tx.passback_params !== undefined) {
    check(['android','web'].some(platform =>
      tx.passback_params === aliBinding({id:tx.out_trade_no,platform,amountCents},config)));
  }
  // A partial refund may still have TRADE_SUCCESS. A closed unpaid trade is not a refund.
  const paid = ['TRADE_SUCCESS','TRADE_FINISHED'].includes(tx.trade_status);
  check(paid || ['TRADE_CLOSED','WAIT_BUYER_PAY'].includes(tx.trade_status));
  // refund_fee is cumulative. Never sum it across notifications or with refund_amount.
  const refunded = tx.refund_amount === undefined ? 0 : aliCents(tx.refund_amount);
  const refundCents = tx.refund_fee === undefined ? refunded : aliCents(tx.refund_fee);
  check(refunded <= refundCents && (!tx.gmt_refund || refundCents > 0)
    && (!refundCents || tx.trade_status !== 'WAIT_BUYER_PAY'));
  const event = refundCents ? 'refund' : paid ? 'paid' : 'ignore';
  return notification(event,tx.notify_id,tx.out_trade_no,tx.trade_no,amountCents,refundCents);
}

export async function parseMerchantNotification(channel, config, request) {
  try {
    const {headers,raw} = request;
    check(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 256*1024);
    const type = headers['content-type']?.split(';',1)[0].trim().toLowerCase();
    check(type === (channel === 'wechat' ? 'application/json' : 'application/x-www-form-urlencoded'));
    const publicKey = merchantNotificationKey(channel,config);
    return channel === 'wechat' ? wechat(config,publicKey,headers,raw) : alipay(config,publicKey,raw);
  } catch {
    // Parsing and crypto exceptions may include request data. Never expose them to the caller.
    throw Object.assign(new Error('支付平台通知未通过核验。'),{status:400});
  }
}
