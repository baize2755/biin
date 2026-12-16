'use strict';
const {X509Certificate}=require('crypto');
const origin='https://192.0.2.1';
const endpoint=new URL(origin);
const pin='0000000000000000000000000000000000000000000000000000000000000000';
function ours(s){
 try{const u=new URL(s);return u.protocol==='https:'&&u.origin===origin&&!u.username&&!u.password}catch{return false}
}
function trust(r){
 if(r.hostname!==endpoint.hostname)return -3;
 try{
  const x=new X509Certificate(r.certificate.data);
  if(x.fingerprint256.replaceAll(':','').toLowerCase()!==pin||
     x.ca||!x.checkIP(endpoint.hostname)||Date.now()<Date.parse(x.validFrom)||Date.now()>=Date.parse(x.validTo)||
     !x.verify(x.publicKey)||!x.keyUsage?.includes('1.3.6.1.5.5.7.3.1'))return -2;
  if(r.errorCode===0)return -3;
  // Accept only the already pinned, self-verified leaf under the private IP deployment.
  return [-202,-207].includes(r.errorCode) ? 0 : -2
 }catch{return -2}
}
module.exports={ours,trust,origin}
