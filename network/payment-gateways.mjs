// Only the hub calls these adapters. An SDK response is an order locator, never a receipt.
// The caller owns the immutable order snapshot and enforces one grant per provider transaction.
import {
  createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify, X509Certificate
} from 'node:crypto';
import {BlockList, isIP} from 'node:net';

const platforms = {apple:['ios'], huawei:['harmony'], wechat:['android','web'], alipay:['android','web']};
// A separate review hub uses a separate database. Client input and individual
// merchant configurations can never choose the environment or trigger fallback.
const storeSandbox = process.env.BIIN_STORE_SANDBOX === '1';
const pending = () => ({paid:false});
const sha256 = value => createHash('sha256').update(value).digest('hex');
const seconds = () => Math.floor(Date.now() / 1000);
const nonce = () => randomBytes(16).toString('hex');
const subject = order => order.kind === 'credits' ? '柏应企业服务点' : '柏应协作网络会员服务';
const matches = (value, expression) => typeof value === 'string' && expression.test(value);
const publicPem = /^-----BEGIN (?:RSA )?PUBLIC KEY-----/;
const privatePem = /^-----BEGIN (?:(?:EC|RSA) )?PRIVATE KEY-----/;
const rsa = key => key.asymmetricKeyType === 'rsa' && key.asymmetricKeyDetails.modulusLength >= 2048;
const p256 = key => key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails.namedCurve === 'prime256v1';
const current = cert => cert.validFromDate.getTime() <= Date.now() && Date.now() <= cert.validToDate.getTime();

class PaymentError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

function requireMatch(ok) {
  if (!ok) throw new PaymentError('支付平台返回的交易与订单不符，暂未开通。已付款请勿重复支付，请联系运营方核对。', 422);
}

function checkConfig(ok) {
  if (!ok) throw new PaymentError('支付渠道配置不完整或格式不正确，请核对应用、商户、密钥与平台证书。', 400);
}

function gatewayKeys(channel, config) {
  try {
    checkConfig(!storeSandbox || channel === 'apple' || channel === 'huawei');
    checkConfig(Object.hasOwn(platforms, channel) && config && matches(config.privateKey, privatePem));
    // No passphrase prompt, local paths, user-selected algorithms or third party endpoints.
    const privateKey = createPrivateKey({key:config.privateKey, format:'pem', passphrase:''});
    if (channel === 'apple' || channel === 'huawei') {
      checkConfig(p256(privateKey) && matches(config.issuerId,/^[a-zA-Z0-9_-]{6,128}$/)
        && matches(config.keyId,/^[a-zA-Z0-9_-]{5,128}$/));
      if (channel === 'apple') {
        checkConfig(matches(config.bundleId,/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/)
          && matches(config.issuerId,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)
          && matches(config.keyId,/^[A-Z0-9]{10}$/));
      } else checkConfig(matches(config.appId,/^[0-9]{5,32}$/));
      checkConfig(matches(config.rootCert,/^-----BEGIN CERTIFICATE-----/));
      const root = new X509Certificate(config.rootCert);
      const cn = channel === 'apple' ? 'Apple Root CA - G3' : 'Huawei CBG Root CA G2';
      checkConfig(root.subject.split('\n').includes('CN=' + cn) && root.ca && current(root)
        && root.checkIssued(root) && root.verify(root.publicKey));
      return {privateKey, root};
    }
    checkConfig(matches(config.publicKey, publicPem));
    const publicKey = createPublicKey(config.publicKey);
    checkConfig(rsa(privateKey) && rsa(publicKey) && !createPublicKey(privateKey).equals(publicKey));
    if (channel === 'wechat') {
      checkConfig(matches(config.appId,/^wx[a-z0-9]{16}$/i) && matches(config.mchId,/^[0-9]{6,32}$/)
        && matches(config.serialNo,/^[a-fA-F0-9]{8,64}$/) && matches(config.publicKeyId,/^PUB_KEY_ID_\d{6,64}$/));
      // Orders created before notification support have no APIv3 key.
      checkConfig(config.apiV3Key === undefined || matches(config.apiV3Key,/^[a-zA-Z0-9]{32}$/));
    } else {
      checkConfig(matches(config.appId,/^[0-9]{16}$/) && matches(config.sellerId,/^2088[0-9]{12}$/));
    }
    if (channel === 'wechat' || config.notifyUrl !== undefined) {
      const notify = new URL(config.notifyUrl);
      checkConfig(notify.protocol === 'https:' && !notify.username && !notify.password
        && !notify.search && !notify.hash && matches(config.notifyUrl,/^https:\/\/[^\s?#]{1,248}$/));
    }
    return {privateKey, publicKey};
  } catch { checkConfig(false) }
}

export function validateGateway(channel, config) {
  gatewayKeys(channel, config);
  return true;
}

export function merchantNotificationKey(channel, config) {
  checkConfig((channel === 'wechat' || channel === 'alipay') && config?.notifyUrl
    && (channel !== 'wechat' || config.apiV3Key));
  return gatewayKeys(channel, config).publicKey;
}

function validateOrder(order) {
  if (!order || !Object.hasOwn(platforms,order.channel) || !platforms[order.channel].includes(order.platform)
    || (order.wechatH5 != null && (typeof order.wechatH5 !== 'boolean'
      || (order.wechatH5 && (order.channel !== 'wechat' || order.platform !== 'web'))))
    || !matches(order.id,/^[a-f0-9]{32}$/)
    || !Number.isSafeInteger(order.amountCents) || order.amountCents <= 0 || order.amountCents > 2147483647
    || !Number.isSafeInteger(order.createdAt) || order.createdAt < 1 || order.createdAt > Date.now() + 300000
    || (order.currency !== undefined && order.currency !== 'CNY')
    || (['apple','huawei'].includes(order.channel) && !matches(order.productId,/^[\w.-]{1,128}$/))) {
    throw new PaymentError('请核对订单金额、商品和支付平台。', 400);
  }
}

// Do not log request bodies, signed URLs, upstream error bodies, receipts or credentials.
async function request(url, options, wechat = false) {
  const response = await fetch(url, {...options, redirect:'error', signal:AbortSignal.timeout(10000)});
  if (wechat && response.status === 204) return {status:204,headers:response.headers,raw:Buffer.alloc(0),body:''};
  if ((!wechat && !response.ok) || !response.body) {
    await response.body?.cancel();
    throw new PaymentError('支付平台暂未完成核验，请稍后重新查询原订单。', 503);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    requireMatch(size <= 256 * 1024);
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks);
  return {status:response.status, headers:response.headers, raw, body:new TextDecoder('utf-8', {fatal:true}).decode(raw)};
}

async function safely(order, config, operation) {
  validateOrder(order);
  const keys = gatewayKeys(order.channel, config);
  try { return await operation(keys) }
  catch (error) {
    if (order.channel === 'wechat' && (!(error instanceof PaymentError) || error.status === 503)) wxFail('NET');
    if (error instanceof PaymentError) throw error;
    throw new PaymentError('支付平台暂时无法核验交易，请稍后重新查询原订单，勿重复支付。', 503);
  }
}

function expiry(order) {
  const at = order.expiresAt ?? order.createdAt + 30 * 60 * 1000;
  if (!Number.isSafeInteger(at) || at < Date.now() + 60000)
    throw new PaymentError('付款时间不足，请核对原订单状态后重新申请。', 409);
  return at;
}

const chinaTime = ms => new Date(ms + 8 * 3600000).toISOString().slice(0,19);
const rsaSign = (key, data) => sign('sha256', Buffer.from(data), key).toString('base64');
export const rsaVerify = (key, data, signature) => matches(signature,/^[A-Za-z0-9+/]+={0,2}$/)
  && verify('sha256', typeof data === 'string' ? Buffer.from(data) : data, key, Buffer.from(signature,'base64'));

// Direct merchant, domestic Alipay, public-key mode (RSA2).
const aliEndpoint = 'https://openapi.alipay.com/gateway.do';
export const aliBinding = (order, config) => sha256([config.appId, config.sellerId, order.id, order.platform, 'CNY', order.amountCents].join('|'));

export function aliCents(amount) {
  requireMatch(matches(amount,/^\d{1,10}(?:\.\d{1,2})?$/));
  const [whole, fraction = ''] = amount.split('.');
  return Number(whole)*100 + Number(fraction.padEnd(2,'0'));
}

function aliForm(config, keys, method, content, notifyUrl) {
  const params = {app_id:config.appId, method, charset:'utf-8', format:'JSON', sign_type:'RSA2',
    timestamp:chinaTime(Date.now()).replace('T',' '), version:'1.0', biz_content:JSON.stringify(content)};
  if (notifyUrl) params.notify_url = notifyUrl;
  const names = Object.keys(params).sort();
  const signature = rsaSign(keys.privateKey, names.map(k => k + '=' + params[k]).join('&'));
  params.sign = signature;
  return [...names, 'sign'].map(k => k + '=' + encodeURIComponent(params[k])).join('&');
}

function aliCreate(order, config, keys) {
  const app = order.platform === 'android';
  const form = aliForm(config, keys, app ? 'alipay.trade.app.pay' : 'alipay.trade.page.pay', {
    subject:subject(order), out_trade_no:order.id, product_code:app ? 'QUICK_MSECURITY_PAY' : 'FAST_INSTANT_TRADE_PAY',
    ...(app ? {seller_id:config.sellerId} : {}),
    total_amount:Math.floor(order.amountCents/100) + '.' + String(order.amountCents % 100).padStart(2,'0'),
    time_expire:chinaTime(expiry(order)).replace('T',' '), passback_params:aliBinding(order, config)
  },config.notifyUrl);
  return app ? {orderInfo:form} : {url:aliEndpoint + '?' + form};
}

async function aliTrade(order,config,keys,operation) {
  const {body} = await request(aliEndpoint, {method:'POST',headers:{'content-type':'application/x-www-form-urlencoded;charset=utf-8'},
    body:aliForm(config, keys, 'alipay.trade.'+operation, {out_trade_no:order.id})});
  // Verify the exact object bytes in the RSA2 response, then parse that same object.
  // Re-serializing parsed JSON would change escapes, whitespace and possibly key order.
  const envelope = /^\s*\{\s*"alipay_trade_(query|close)_response"\s*:\s*(\{[\s\S]*\})\s*,\s*"sign"\s*:\s*("[A-Za-z0-9+/=\\]+")\s*\}\s*$/.exec(body);
  requireMatch(envelope && envelope[1] === operation && rsaVerify(keys.publicKey, envelope[2], JSON.parse(envelope[3])));
  return JSON.parse(envelope[2]);
}

async function aliCheck(order, config, keys, canClose, cancelRequested, afterClose=false) {
  const tx = await aliTrade(order,config,keys,'query');
  // A signed checkout URL can still be used if the buyer has never opened it.
  if (tx.code === '40004' && tx.sub_code === 'ACQ.TRADE_NOT_EXIST')
    return !afterClose && Number.isSafeInteger(order.expiresAt) && order.expiresAt <= Date.now()
      ? {paid:false,closed:true} : pending();
  requireMatch(tx.code === '10000' && tx.out_trade_no === order.id);
  if (tx.trade_status === 'WAIT_BUYER_PAY') {
    if (afterClose || !cancelRequested || !canClose()) return pending();
    requireMatch((tx.seller_id === undefined || tx.seller_id===config.sellerId) &&
      (tx.app_id === undefined || tx.app_id===config.appId) && aliCents(tx.total_amount)===order.amountCents);
    const attempted = await aliTrade(order,config,keys,'close');
    requireMatch(attempted.code==='40004' || (attempted.code==='10000' && attempted.out_trade_no===order.id));
    return aliCheck(order,config,keys,canClose,true,true);
  }
  if (tx.trade_status === 'TRADE_CLOSED') return {paid:false,closed:true};
  // Domestic page payments are scoped to app_id by Alipay and the query does not always echo seller_id.
  // Require the merchant/order binding sent with the original signed request on both payment methods.
  requireMatch(['TRADE_SUCCESS','TRADE_FINISHED'].includes(tx.trade_status)
    && matches(tx.trade_no,/^[0-9]{1,64}$/) && tx.passback_params === aliBinding(order, config)
    && (tx.app_id === undefined || tx.app_id === config.appId)
    && (tx.seller_id === undefined || tx.seller_id === config.sellerId)
    && (tx.trans_currency === undefined || tx.trans_currency === 'CNY')
    && (tx.settle_currency === undefined || tx.settle_currency === 'CNY')
    && (tx.currency === undefined || tx.currency === 'CNY')
    && aliCents(tx.total_amount) === order.amountCents);
  return tx.trade_no;
}

// WeChat Pay API v3, direct merchant with pinned WeChat Pay public key (not platform certificate mode).
export function verifyWechatMessage(config, publicKey, header, raw) {
  const timestamp = header('timestamp'), random = header('nonce'), type = header('signature-type');
  requireMatch(header('serial') === config.publicKeyId && matches(timestamp,/^\d{10}$/)
    && (type == null || type === 'WECHATPAY2-SHA256-RSA2048')
    && Math.abs(seconds()-Number(timestamp)) <= 300 && matches(random,/^[\x21-\x7e]{1,128}$/)
    && rsaVerify(publicKey, Buffer.concat([Buffer.from(timestamp+'\n'+random+'\n'),raw,Buffer.from('\n')]),
      header('signature')));
}

// Never return the upstream error text, a header or a merchant value to an OPC.
// 424 passes through the collaboration bridge without posing as a hub outage.
const wxHints = {
  SIGN:'微信未通过商户签名校验。请运营方核对证书序列号、配套私钥和中台时间。',
  KEY:'无法核验微信应答。请运营方核对微信支付公钥和公钥 ID，再查询原单。',
  AUTH:'微信未允许此次请求。请运营方核对商户状态及对应的支付产品权限。',
  BIND:'请运营方核对微信应用 AppID 与收款商户的绑定关系。',
  PARAM:'微信未接受请求参数。请运营方核对商户、应用和支付场景。',
  ORDER:'微信订单状态有变化，请先核对原订单，勿重复付款。',
  NET:'微信暂未返回可核验的结果，请稍后核对原订单，勿重复付款。'
};
function wxFail(reason) {
  throw new PaymentError(wxHints[reason]+' [WX-'+reason+']',424);
}
function wxFailure(code,status) {
  if (code==='SIGN_ERROR') wxFail('SIGN');
  if (['APPID_MCHID_NOT_MATCH','APPID_NOT_EXIST','MCH_NOT_EXISTS','MCH_NOT_EXIST'].includes(code)) wxFail('BIND');
  if (['ORDERPAID','ORDER_PAID','ORDERCLOSED','ORDER_CLOSED','OUT_TRADE_NO_USED','ORDER_NOT_EXIST'].includes(code)) wxFail('ORDER');
  if (['NO_AUTH','NOT_AUTH','MCH_NOT_AUTHORIZED','PRODUCT_NOT_OPEN','MCH_NOT_SUPPORT','MCH_ACCOUNT_ABNORMAL'].includes(code)||status===403) wxFail('AUTH');
  if (['PARAM_ERROR','INVALID_REQUEST'].includes(code)) wxFail('PARAM');
  wxFail('NET');
}

async function wxCall(config, keys, path, data, allowNotFound = false) {
  const method = data ? 'POST' : 'GET';
  const body = data ? JSON.stringify(data) : '';
  const ts = seconds(), value = nonce();
  const signature = rsaSign(keys.privateKey, [method,path,ts,value,body,''].join('\n'));
  const auth = 'WECHATPAY2-SHA256-RSA2048 mchid="' + config.mchId + '",nonce_str="' + value
    + '",timestamp="' + ts + '",serial_no="' + config.serialNo + '",signature="' + signature + '"';
  const result = await request('https://api.mch.weixin.qq.com' + path, {method, body:data ? body : undefined,
    headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:auth,'Wechatpay-Serial':config.publicKeyId}},
    true);
  // Unverified failures can inform the operator, never change an order.
  const reply = result.status === 204 ? null : JSON.parse(result.body);
  if (result.status !== 200 && result.status !== 204 && !(allowNotFound && result.status===404 && reply?.code==='ORDER_NOT_EXIST'))
    wxFailure(reply?.code,result.status);
  try {
    verifyWechatMessage(config, keys.publicKey, name => result.headers.get('wechatpay-' + name), result.raw);
  } catch { wxFail('KEY') }
  return {status:result.status, data:reply};
}

// Only the first-party cashier supplies the current device's IP. It is not a
// checkout credential or part of the permanent order snapshot.
const localAddresses = new BlockList();
for (const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['224.0.0.0',3]])
  localAddresses.addSubnet(address,prefix);
for (const [address,prefix] of [['::',96],['fc00::',7],['fe80::',10],['ff00::',8]])
  localAddresses.addSubnet(address,prefix,'ipv6');

export function wxSceneInfo(ip) {
  const family = typeof ip === 'string' && isIP(ip);
  if (!family || ip.includes('%') || localAddresses.check(ip,family === 6 ? 'ipv6' : 'ipv4'))
    throw new PaymentError('未获取到有效的付款设备地址，请重新打开收银台。',400);
  return {payer_client_ip:ip, h5_info:{type:'Wap'}};
}

async function wxCreate(order, config, keys) {
  const app = order.platform === 'android', h5 = order.wechatH5 === true;
  const {data:prepay} = await wxCall(config, keys, '/v3/pay/transactions/' + (app ? 'app' : h5 ? 'h5' : 'native'), {
    appid:config.appId, mchid:config.mchId, out_trade_no:order.id, description:subject(order), notify_url:config.notifyUrl,
    ...(h5 ? {scene_info:wxSceneInfo(order.payerClientIp)} : {}),
    amount:{total:order.amountCents,currency:'CNY'}, time_expire:chinaTime(expiry(order)) + '+08:00'
  });
  if (h5) {
    // Keep the signed, short-lived link byte-for-byte intact. The cashier
    // returns to its originating page, never to a supplied redirect.
    requireMatch(matches(prepay.h5_url,/^https:\/\/wx\.tenpay\.com\/cgi-bin\/mmpayweb-bin\/checkmweb\?[a-zA-Z0-9_.~%=&+\/-]{1,2048}$/)
      && !new URL(prepay.h5_url).searchParams.has('redirect_url'));
    return {h5Url:prepay.h5_url};
  }
  if (!app) {
    requireMatch(matches(prepay.code_url,/^weixin:\/\/wxpay\/bizpayurl\?[a-zA-Z0-9_.~%=&+-]{1,512}$/));
    return {codeUrl:prepay.code_url};
  }
  requireMatch(matches(prepay.prepay_id,/^[\w-]{1,128}$/));
  const nonceStr = nonce(), timeStamp = String(seconds());
  return {appId:config.appId, partnerId:config.mchId, prepayId:prepay.prepay_id, packageValue:'Sign=WXPay',
    nonceStr,timeStamp,sign:rsaSign(keys.privateKey,[config.appId,timeStamp,nonceStr,prepay.prepay_id,''].join('\n'))};
}

async function wxCheck(order, config, keys, canClose, cancelRequested) {
  const type = order.platform === 'android' ? 'APP' : order.wechatH5 ? 'MWEB' : 'NATIVE';
  const expired = Number.isSafeInteger(order.expiresAt) && order.expiresAt <= Date.now();
  const path = '/v3/pay/transactions/out-trade-no/' + order.id;
  async function query(afterClose) {
    const {status,data:tx} = await wxCall(config,keys,path+'?mchid='+config.mchId,undefined,true);
    // A prepay error can leave an order solely on the hub. Require signed
    // absence, never infer it from a timeout, a bare 404 or a missing header.
    if (status === 404) {
      requireMatch(!afterClose && tx.code === 'ORDER_NOT_EXIST');
      return expired || (cancelRequested && canClose()) ? {paid:false,closed:true} : pending();
    }
    requireMatch(status===200 && tx?.out_trade_no === order.id && tx.appid === config.appId && tx.mchid === config.mchId);
    if (tx.trade_type !== undefined) requireMatch(tx.trade_type === type);
    if (tx.amount != null) requireMatch(tx.amount.currency==='CNY' && tx.amount.total===order.amountCents);
    if (tx.trade_state === 'NOTPAY') {
      if (afterClose || (!cancelRequested && (!expired || Date.now()-order.createdAt < 300000)) || !canClose()) return pending();
      // A payer may win this race. Even a 204 is not the final state.
      try {
        const closed = await wxCall(config,keys,path+'/close',{mchid:config.mchId});
        requireMatch(closed.status===204);
      } catch (error) {
        if (!(error instanceof PaymentError && error.message.endsWith('[WX-ORDER]'))) throw error;
      }
      return query(true);
    }
    if (tx.trade_state === 'USERPAYING') return pending();
    if (tx.trade_state === 'CLOSED') return {paid:false,closed:true};
    requireMatch(tx.trade_state === 'SUCCESS' && tx.trade_type === type && tx.amount?.currency === 'CNY'
      && tx.amount.total === order.amountCents && matches(tx.transaction_id,/^[0-9]{1,64}$/));
    return tx.transaction_id;
  }
  return query(false);
}

// Apple and Huawei IAP. JWS is obtained from the vendor over TLS, never accepted from a client.
const accountToken = id => id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
const decode = part => JSON.parse(Buffer.from(part,'base64url').toString('utf8'));

function bearer(config, keys, body) {
  const iat = seconds();
  const header = {alg:'ES256', kid:config.keyId, typ:'JWT'};
  const payload = {iss:config.issuerId, iat, exp:iat+300, ...(body
    ? {aud:'iap-v1',aid:config.appId,digest:sha256(body)}
    : {aud:'appstoreconnect-v1',bid:config.bundleId})};
  const data = encode(header) + '.' + encode(payload);
  return 'Bearer ' + data + '.' + sign('sha256',Buffer.from(data),
    {key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
}

// X509Certificate validates signatures and issuer relationships. Node does not expose
// arbitrary extension OIDs. Read only the extnID field, never search raw certificate bytes.
function derChildren(bytes) {
  const nodes = [];
  for (let i=0; i<bytes.length;) {
    requireMatch(i+2 <= bytes.length);
    const tag = bytes[i++];
    let length = bytes[i++];
    if (length >= 128) {
      const count = length-128;
      requireMatch(count > 0 && count <= 4 && i+count <= bytes.length);
      length = bytes.readUIntBE(i,count);
      i += count;
    }
    requireMatch(i+length <= bytes.length);
    nodes.push({tag, value:bytes.subarray(i,i+length)});
    i += length;
  }
  return nodes;
}

function hasExtension(cert, oid) {
  const [certificate] = derChildren(cert.raw);
  const [tbs] = derChildren(certificate.value);
  const ext = derChildren(tbs.value).find(node => node.tag === 0xa3);
  if (!ext) return false;
  const [extensions] = derChildren(ext.value);
  return derChildren(extensions.value).some(item => {
    const [id] = derChildren(item.value);
    return item.tag === 0x30 && id.tag === 0x06 && id.value.toString('hex') === oid;
  });
}

export function verifiedReceipt(jws, root, apple) {
  requireMatch(matches(jws,/^[\w-]+\.[\w-]+\.[\w-]+$/));
  const [header, payload, signature] = jws.split('.');
  const {alg,x5c,crit} = decode(header);
  requireMatch(alg === 'ES256' && crit === undefined && Array.isArray(x5c) && x5c.length === 3);
  const [leaf,issuer,anchor] = x5c.map(der => new X509Certificate(Buffer.from(der,'base64')));
  requireMatch(anchor.raw.equals(root.raw) && current(leaf) && current(issuer) && !leaf.ca && issuer.ca
    && p256(leaf.publicKey) && issuer.checkIssued(root) && issuer.verify(root.publicKey)
    && leaf.checkIssued(issuer) && leaf.verify(issuer.publicKey));
  // Apple purchase signing 1.2.840.113635.100.6.11.1 and WWDR 1.2.840.113635.100.6.2.1.
  // Huawei IAP 1.3.6.1.4.1.2011.2.415.1.1.
  requireMatch(apple
    ? hasExtension(leaf,'2a864886f76364060b01') && hasExtension(issuer,'2a864886f76364060201')
    : hasExtension(leaf,'2b060104018f5b02831f0101'));
  requireMatch(verify('sha256',Buffer.from(header + '.' + payload),
    {key:leaf.publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')));
  return decode(payload);
}

function paidDuringOrder(order, time) {
  requireMatch(Number.isSafeInteger(time) && time >= order.createdAt - 300000 && time <= Date.now() + 300000);
}

async function appleCheck(order, config, keys, proof) {
  if (!matches(proof?.transactionId,/^\d{1,32}$/)) throw new PaymentError('请在原设备恢复 App Store 购买记录。',400);
  const origin = storeSandbox ? 'https://api.storekit-sandbox.apple.com' : 'https://api.storekit.apple.com';
  const response = await request(origin + '/inApps/v1/transactions/' + proof.transactionId,
    {headers:{Authorization:bearer(config, keys)}});
  const tx = verifiedReceipt(JSON.parse(response.body).signedTransactionInfo, keys.root, true);
  requireMatch(tx.environment === (storeSandbox ? 'Sandbox' : 'Production') && tx.type === (order.kind === 'credits' ? 'Consumable' : 'Non-Renewing Subscription')
    && tx.bundleId === config.bundleId && tx.productId === order.productId && tx.transactionId === proof.transactionId
    && tx.appAccountToken?.toLowerCase() === accountToken(order.id)
    && tx.currency === 'CNY' && tx.price === order.amountCents*10 && tx.quantity === 1
    && tx.inAppOwnershipType === 'PURCHASED' && tx.revocationDate == null && tx.revocationReason == null && tx.revocationType == null && tx.revocationPercentage == null);
  paidDuringOrder(order,tx.purchaseDate);
  return tx.transactionId;
}

export async function queryHuaweiOrder(config, proof, keys = gatewayKeys('huawei',config)) {
  if (!matches(proof?.purchaseOrderId,/^[\x21-\x7e]{1,256}$/) || !matches(proof?.purchaseToken,/^[\x21-\x7e]{1,256}$/))
    throw new PaymentError('请在原设备恢复华为应用内支付的购买记录。',400);
  const body = JSON.stringify({purchaseOrderId:proof.purchaseOrderId,purchaseToken:proof.purchaseToken});
  const response = await request('https://iap.cloud.huawei.com/order/harmony/v1/application/order/status/query',
    {method:'POST',body,headers:{'Content-Type':'application/json;charset=UTF-8',Authorization:bearer(config,keys,body)}});
  const result = JSON.parse(response.body);
  requireMatch(result.responseCode === '0');
  const tx = verifiedReceipt(result.jwsPurchaseOrder, keys.root, false);
  requireMatch(tx.environment === (storeSandbox ? 'SANDBOX' : 'NORMAL') && tx.applicationId === config.appId
    && tx.purchaseOrderId === proof.purchaseOrderId && tx.purchaseToken === proof.purchaseToken);
  return tx;
}

async function huaweiCheck(order, config, keys, proof) {
  const tx = await queryHuaweiOrder(config,proof,keys);
  requireMatch(tx.productType === (order.kind === 'credits' ? '0' : '3')
    && tx.applicationId === config.appId && tx.productId === order.productId && tx.developerPayload === order.id
    && tx.purchaseOrderId === proof.purchaseOrderId && tx.purchaseToken === proof.purchaseToken
    && tx.currency === 'CNY' && tx.price === order.amountCents && (tx.quantity === undefined || tx.quantity === 1)
    && tx.purchaseOrderRevocationReasonCode == null && tx.revocationTime == null
    && (tx.purchaseState === undefined || tx.purchaseState === 0));
  paidDuringOrder(order,tx.purchaseTime);
  return tx.purchaseOrderId;
}

export async function createPayment(order, config) {
  return safely(order, config, keys => {
    const environment = storeSandbox ? {sandbox:true} : {};
    if (order.channel === 'apple') return {productId:order.productId,appAccountToken:accountToken(order.id),...environment};
    if (order.channel === 'huawei') return {productId:order.productId,developerPayload:order.id,...environment};
    if (order.channel === 'wechat') return wxCreate(order,config,keys);
    return aliCreate(order,config,keys);
  });
}

export async function verifyPayment(order, config, proof = {}, canClose = () => false, cancelRequested = false) {
  return safely(order, config, async keys => {
    const check = {apple:appleCheck,huawei:huaweiCheck,wechat:wxCheck,alipay:aliCheck}[order.channel];
    const transactionId = await check(order,config,keys,['wechat','alipay'].includes(order.channel) ? canClose : proof, cancelRequested===true);
    if (transactionId?.paid === false) return transactionId;
    requireMatch(typeof transactionId === 'string' && transactionId.length > 0);
    return {paid:true,transactionId,amountCents:order.amountCents};
  });
}
