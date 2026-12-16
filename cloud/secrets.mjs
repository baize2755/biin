import crypto from 'node:crypto';
export function cloudSecretStorage(bridgeToken){
 if(typeof bridgeToken!=='string'||bridgeToken.length<32)throw Error('账本联动凭据未就绪');
 const key=crypto.createHash('sha256').update('filmledger-secret:'+bridgeToken).digest();
 return {isEncryptionAvailable:()=>true,encryptString(value){const nonce=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,nonce);return Buffer.concat([nonce,...encrypt(c,value)]);},decryptString(bytes){const d=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAuthTag(bytes.subarray(12,28));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8')}};
}
function encrypt(cipher,value){const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [cipher.getAuthTag(),bytes];}
