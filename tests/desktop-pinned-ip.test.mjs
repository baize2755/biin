import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import {once} from 'node:events';
import {generateKeyPairSync, sign, X509Certificate} from 'node:crypto';
import connection from '../install/connection.cjs';

const ip='127.0.0.1';

// Recreate a legacy single-leaf deployment entirely in memory. The signer is
// the leaf key, but the issuer CN differs. No CA or machine trust changes.
function issueLeaf(){
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const hex=s=>Buffer.from(s,'hex');
 const der=(tag,...parts)=>{
  const body=Buffer.concat(parts),n=body.length;
  const head=n<128?[tag,n]:n<256?[tag,129,n]:[tag,130,n>>8,n&255];
  return Buffer.concat([Buffer.from(head),body]);
 };
 const seq=(...parts)=>der(48,...parts);
 const algorithm=hex('300a06082a8648ce3d040302'); // ECDSA with SHA-256
 const cn=name=>seq(der(49,seq(hex('0603550403'),der(12,Buffer.from(name)))));
 const stamp=time=>der(23,Buffer.from(new Date(time).toISOString().replace(/\D/g,'').slice(2,14)+'Z'));
 const ext=(id,data)=>seq(hex(id),der(4,data));
 const extensions=seq(
  ext('0603551d130101ff',seq()),                         // critical CA:FALSE
  ext('0603551d0f0101ff',hex('03020780')),              // critical digitalSignature
  ext('0603551d11',seq(der(135,hex('7f000001')))),      // IPv4 SAN
  ext('0603551d25',seq(hex('06082b06010505070301')))    // serverAuth
 );
 const signed=seq(hex('a003020102020101'),algorithm,cn('Legacy issuer'),
  seq(stamp(Date.now()-60000),stamp(Date.now()+3600000)),cn(ip),
  publicKey.export({format:'der',type:'spki'}),der(163,extensions));
 const signature=sign('sha256',signed,privateKey);
 const leaf=new X509Certificate(seq(signed,algorithm,der(3,Buffer.from([0]),signature)));
 assert.notEqual(leaf.issuer,leaf.subject);
 assert.equal(leaf.ca,false);
 assert.equal(leaf.checkIP(ip),ip);
 assert.ok(leaf.verify(leaf.publicKey));
 return {
  cert:leaf.toString(),
  key:privateKey.export({format:'pem',type:'pkcs8'}),
  pin:leaf.fingerprint256.replaceAll(':','').toLowerCase()
 };
}

async function fixture(t,protocol='TLSv1.3'){
 const {cert,key,pin}=issueLeaf(),requests=[];
 const server=https.createServer({cert,key,minVersion:protocol,maxVersion:protocol},(req,res)=>{
  requests.push(req.url);
  res.writeHead(200,{'content-type':'text/html','connection':'close'});
  res.end('<script src="./access.js"></script><input name="username"><input name="password">');
 });
 t.after(()=>{server.close();server.closeAllConnections()});
 server.listen(0,ip);await once(server,'listening');
 const address='https://'+ip+':'+server.address().port;
 const profile=value=>connection.parse('cloud',{address,pin:value}).profile;
 return {server,cert,address,pin,requests,profile};
}

function request(address,options){
 return new Promise((resolve,reject)=>{
  const req=https.get(address+'/ledger/access/',{signal:AbortSignal.timeout(5000),...options},res=>{
   res.resume();resolve(res.statusCode);
  });
  req.on('error',reject);
 });
}

test('legacy IPv4 leaf fails standard chain validation and succeeds only with the correct pin',async t=>{
 const {cert,address,pin,requests,profile}=await fixture(t);
 // This reproduces the former agent configuration, including an explicit CA.
 await assert.rejects(request(address,{agent:false,ca:cert,rejectUnauthorized:true}),
  {code:'UNABLE_TO_VERIFY_LEAF_SIGNATURE'});
 await assert.rejects(connection.verify(profile('')));
 const other=(pin[0]==='0'?'1':'0')+pin.slice(1);
 await assert.rejects(connection.verify(profile(other)),/证书/);
 assert.deepEqual(requests,[]);
 const client=await connection.verify(profile(pin));
 t.after(()=>client.agent.destroy());
 assert.deepEqual(requests,['/ledger/access/']);
 assert.equal(client.agent.options.rejectUnauthorized,true);
 assert.equal(client.agent.maxCachedSessions,0);
});

for(const protocol of ['TLSv1.2','TLSv1.3']){
 test(protocol+' blocks a different leaf between the certificate probe and the first HTTP request',async t=>{
  const {server,pin,profile,requests}=await fixture(t,protocol);
  const {cert,key}=issueLeaf();
  let connections=0;
  // The server TLS listener has already created the first socket using its
  // original context. Replace the context for the next handshake only.
  server.on('connection',()=>{if(++connections===1)server.setSecureContext({cert,key})});
  await assert.rejects(connection.verify(profile(pin)));
  assert.equal(connections,2);
  assert.deepEqual(requests,[]);
 });

 test(protocol+' checks the next connection again after a successful login-page probe',async t=>{
  const {server,address,pin,profile,requests}=await fixture(t,protocol);
  const client=await connection.verify(profile(pin));
  t.after(()=>client.agent.destroy());
  const {cert,key}=issueLeaf();
  server.setSecureContext({cert,key});
  await assert.rejects(request(address,{agent:client.agent}));
  assert.deepEqual(requests,['/ledger/access/']);
 });
}
