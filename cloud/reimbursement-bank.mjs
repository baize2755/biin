import {ownerOnly} from './windows-private.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createCipheriv, createDecipheriv, randomBytes, randomUUID} from 'node:crypto';

const fail = (message,status=400) => Object.assign(Error(message),{status});
const association = receipt => Buffer.from('filmledger-reimbursement-bank-v1:'+receipt);

export function paymentDetails(input,now) {
    const text = value => typeof value==='string' ? value.trim() : '';
    const holderName=text(input?.holderName), bankName=text(input?.bankName);
    const accountNumber=text(input?.accountNumber).normalize('NFKC').replace(/[\s-]/g,'');
    const control=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
    if (!holderName || holderName.length>120 || control.test(holderName) ||
        !bankName || bankName.length>120 || control.test(bankName) || !/^\d{8,35}$/.test(accountNumber)) {
        throw fail('请填写收款户名、开户行及完整的银行卡号或对公账号。');
    }
    if (input.consent!==true) throw fail('请确认同意将收款资料用于本次报销打款。');
    return {holderName,bankName,accountNumber,consentedAt:new Date(now).toISOString()};
}

// The key stays in the ledger data volume, independent of the model bridge.
export function createReimbursementBank(root) {
    let key;
    function encryptionKey(create) {
        if (key) return key;
        const file=path.join(root,'reimbursement-bank.key');
        if (create && !fs.existsSync(file) && process.platform==='win32') {
            // Windows inherits the private data directory ACL. Exclusive create also works
            // on Windows filesystems without hard-link support. Never overwrite a key.
            try {
                const fd=fs.openSync(file,'wx');
                try{ownerOnly(file);fs.writeFileSync(fd,randomBytes(32));fs.fsyncSync(fd)}
                finally{fs.closeSync(fd)}
            }
            catch(error){ if(error.code!=='EEXIST')throw error; }
        } else if (create && !fs.existsSync(file)) {
            const staged=file+'.'+randomUUID()+'.tmp';
            try {
                fs.writeFileSync(staged,randomBytes(32),{flag:'wx',mode:0o600,flush:true});
                try { fs.linkSync(staged,file); } catch(error) { if(error.code!=='EEXIST')throw error; }
            } finally { fs.rmSync(staged,{force:true}); }
        }
        const stat=fs.lstatSync(file,{throwIfNoEntry:false});
        if (!stat?.isFile() || stat.size!==32 || (process.platform!=='win32' && (stat.mode & 0o077))) throw fail('账本收款资料密钥不可读，请联系管理员。',503);
        ownerOnly(file);key=fs.readFileSync(file);
        return key;
    }
    function seal(details,receipt) {
        const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',encryptionKey(true),iv);
        cipher.setAAD(association(receipt));
        const value=Buffer.concat([cipher.update(JSON.stringify(details),'utf8'),cipher.final()]);
        return Buffer.concat([iv,cipher.getAuthTag(),value]).toString('base64url');
    }
    function read(envelope,receipt) {
        if (!envelope) return null;
        try {
            const bytes=Buffer.from(envelope,'base64url');
            const cipher=createDecipheriv('aes-256-gcm',encryptionKey(false),bytes.subarray(0,12));
            cipher.setAAD(association(receipt));
            cipher.setAuthTag(bytes.subarray(12,28));
            const {holderName,bankName,accountNumber}=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]));
            return {holderName,bankName,accountNumber};
        } catch {
            throw fail('收款资料暂时无法解密，请管理员核对账本数据卷与收款密钥。',503);
        }
    }
    function summary(envelope,receipt) {
        try {
            const account=read(envelope,receipt);
            if (!account) return null;
            const {holderName,bankName,accountNumber}=account;
            return {holderName,bankName,lastFour:accountNumber.slice(-4)};
        } catch { return {unavailable:true}; }
    }
    return {seal,read,summary};
}
