import {isIPv4} from 'node:net';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function endpoint(input){
 if(typeof input!=='string'||!/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]{1,5})?\/?$/.test(input))
   throw Error('请提供 HTTPS 根地址，不含路径、用户名、参数或片段。');
 let url;
 try{url=new URL(input)}catch{throw Error('服务器地址或端口格式不正确。')}
 const host=url.hostname,port=Number(url.port||443),source=input.slice(8).split(/[:/]/)[0];
 if(source.toLowerCase()!==host)throw Error('请使用完整的 IPv4 地址或规范域名。');
 const kind=isIPv4(host)?'ip':'domain';
 if(kind==='domain'&&(!host.includes('.')||host.length>253||
  host.split('.').some(x=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))))
   throw Error('域名无效。国际化域名请提供 Punycode。');
 if(port!==443&&(port<1024||port>65535)||[8787,8790].includes(port))throw Error('HTTPS 请使用 443 或未占用的 1024 到 65535 端口，排除 8787 与 8790。');
 return {origin:url.origin,kind,host,port}
}
export function adminEndpoint(networkOrigin,input){
 const network=endpoint(networkOrigin),admin=endpoint(input);
 if(network.kind!=='domain'||admin.kind!=='domain'||network.host===admin.host||network.port!==admin.port){
  throw Error('运营管理地址须使用与签名接口不同的 HTTPS 域名，并使用同一端口。');
 }
 return admin;
}
export function checkTLS(target,cert,key){
 const x=new X509Certificate(readFileSync(cert));
 if(x.ca||!x.checkPrivateKey(createPrivateKey(readFileSync(key))))throw Error('需要配套的服务器证书与私钥。');
 if(!(Date.parse(x.validFrom)<=Date.now()&&Date.now()+86400000<Date.parse(x.validTo)))throw Error('证书时间无效，或剩余有效期不足一天。');
 if(target.kind==='ip'){
  if(!x.checkIP(target.host)||!x.verify(x.publicKey)||!x.keyUsage?.includes('1.3.6.1.5.5.7.3.1'))throw Error('IP 内测证书未通过主机、用途或签名校验。');
 }else if(!x.checkHost(target.host,{subject:'never'})||x.verify(x.publicKey))throw Error('公信证书不匹配，或使用了自签名证书。');
 return x.fingerprint256.replaceAll(':','').toLowerCase();
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=process.argv.slice(2);
  const target=args[0]==='admin'?adminEndpoint(args[1],args[2]):endpoint(args[0]);
  const [cert,key]=args.slice(args[0]==='admin'?3:1);
  if(!!cert!==!!key)throw Error('请同时提供服务器证书与私钥。');
  if(cert&&key)console.log(checkTLS(target,cert,key));
  else console.log(target.origin,target.kind,target.host,target.port);
 }catch(err){console.error('地址或证书检查未通过。'+err.message);process.exitCode=1;}
}
