import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {LocalStore} from '../desktop/store.mjs';
import {createAgencyAccounts} from '../cloud/agency-accounts.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {onlineBackup} from '../lib/online-backup.mjs';
import {DB} from '../lib/safecopy.mjs';
import {stageRelease} from '../cloud/move-bundle.mjs';
import {programFile} from '../lib/update-format.mjs';
import {VERSION} from '../lib/ledger.mjs';
import {installOta} from './move-ota-fixture.mjs';

const linux={skip:process.platform!=='linux'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=name=>fs.readFileSync(name,'utf8');
const tool=name=>text(new URL('../tools/'+name,import.meta.url));
const join=(...chunks)=>Buffer.concat(chunks.map(chunk=>Buffer.from(chunk)));

// Exercise the actual bash -c framing, tar, digest, lock, held retry, renewal
// and unprivileged receiver in a temporary tree. There is no production
// test mode. PATH contains only local file tools and explicit service stubs.
function sandbox(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-target-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=name=>path.join(dir,name);
 function write(name,body='',mode=0o600){
  fs.mkdirSync(path.dirname(file(name)),{recursive:true});
  fs.writeFileSync(file(name),body,{mode});
 }
 for(const name of ['bin','opt','etc/systemd/system','run/systemd/system','var/lib','usr']){
  fs.mkdirSync(file(name),{recursive:true,mode:0o755});
 }
 for(const cmd of ['bash','cat','mkdir','mv','rm','cp','ln','chmod','grep','flock','sha256sum','tar','gzip','dd',
    'awk','find','install','mktemp','cmp','diff','readlink']){
  fs.symlinkSync('/usr/bin/'+cmd,file('bin/'+cmd));
 }
 const stub=(cmd,body)=>write('bin/'+cmd,'#!/bin/bash\nset -eu\n'+body+'\n',0o700);
 stub('stat',`
  case "$2" in
   '%u') echo 0 ;;
   '%u %a') echo "0 $(/usr/bin/stat -c %a "$3")" ;;
   '%U %G %a') echo 'biin-opc biin-opc 700' ;;
   *) exec /usr/bin/stat "$@" ;;
  esac`);
 stub('uname','if [[ $1 == -s ]]; then echo Linux; else echo x86_64; fi');
 stub('df','echo Available; echo 10000000000');
 stub('getent','echo nobody:x:0:0');
 stub('sync','exit 0');
 stub('apt-get',`echo "$*" >>${dir}/packages`);
 stub('systemctl',`
  case "$1" in
   list-unit-files|daemon-reload|is-active) ;;
   show)
    case "$4" in
     ActiveState) echo inactive ;;
     UnitFileState) echo disabled ;;
     FragmentPath) echo "${dir}/etc/systemd/system/$2" ;;
     *) exit 1 ;;
    esac ;;
   enable)
    [[ ! -e ${dir}/etc/biin-opc/transfer.hold && -s ${dir}/var/lib/biin-opc/data/bridge.secret ]]
    echo "$*" >${dir}/enabled ;;
   *) exit 1 ;;
  esac`);
 stub('python3',`
  if [[ "$*" == '-I -c from certbot.main import main' ]]; then exit 0; fi
  [[ "$*" == *--standalone* && "$*" == *--keep-until-expiring* && "$*" == *'-d new.example.org'* ]]
  [[ ! -e ${dir}/fail-acme ]]
  echo "$*" >>${dir}/issued
  dest=${dir}/opt/biin-move/private/acme/live/biin-opc
  mkdir -p "$dest"
  echo issued >"$dest/fullchain.pem"
  echo synthetic >"$dest/privkey.pem"`);
 stub('openssl',`
  case "$1" in
   verify) ;;
   x509) if [[ $3 == */current/* ]]; then echo notAfter=2026-01-01; else echo notAfter=2026-02-01; fi ;;
   *) exit 1 ;;
  esac`);
 fs.symlinkSync('/usr/bin/date',file('bin/date'));
 const code=`import {receiveMove} from "${new URL('../tools/move-receive.mjs',import.meta.url)}";
  process.umask(0o077);
  try{await receiveMove({home:"${dir}/var/lib/biin-opc",input:0,output:1})}catch{process.exitCode=1}`;
 stub('runuser',`
  [[ $1 == -u && $2 == biin-opc && $3 == -- && "$*" == *'/tools/move-receive.mjs' ]]
  exec '${process.execPath}' --no-warnings --input-type=module -e '${code}'`);
 function isolate(script){
  return script.replaceAll('PATH=/usr/sbin:/usr/bin:/sbin:/bin','PATH='+file('bin'))
   .replaceAll('-uid 0','-uid '+process.getuid())
   .replaceAll('$EUID','0').replaceAll('/proc/net/',dir+'/proc/net/')
   .replace(/\/(etc|var|opt|run|root|home|usr)(?=\/|\s|;)/g,(_,folder)=>dir+'/'+folder);
 }
 write('etc/os-release','ID=debian\n');
 write('proc/net/tcp');
 write('release/runtime/node','#!/bin/bash\nexit 0\n');
 write('release/tools/move-renew.sh',isolate(tool('move-renew.sh')));
 write('release/tools/move-receive.mjs',tool('move-receive.mjs'));
 for(const item of ['start.mjs','cloud/server.mjs','desktop/store.mjs','network/operate.mjs','lib/safecopy.mjs',
    'deploy/cloud/front.mjs','deploy/cloud/preflight.mjs'])write('release/'+item,'// synthetic\n');
 write('release/deploy/cloud/setup.sh',`#!/bin/bash
  set -eu
  base=${dir}/opt/biin-opc
  cfg=${dir}/etc/biin-opc
  case "$1" in
   check) ;;
   prepare-target)
    [[ $2 == https://new.example.org && $3 == --cert && $5 == --key && $7 == --node && $9 == --outside-mainland ]]
    mkdir -m 755 "$base"
    mkdir -m 711 "$cfg"
    mkdir "$cfg/current" "$base/app" ${dir}/var/lib/biin-opc
    echo "$2" >"$cfg/current/origin"
    echo "BAICE_PUBLIC_ORIGIN=$2" >"$cfg/current/common"
    echo "LEDGER_DATA_DIR=${dir}/var/lib/biin-opc/data" >>"$cfg/current/common"
    cp "$4" "$cfg/current/tls.crt"
    cp "$6" "$cfg/current/tls.key"
    ln -s "$8" "$base/node"
    echo biin-opc >"$base/.biin-350"
    echo recipient >"$cfg/transfer.hold"
    cd "\${0%/*}/../.."
    cp -R start.mjs tools cloud desktop network lib "$base/app/"
    cp deploy/cloud/* "$base/"
    install -m 0644 deploy/cloud/setup.sh "$base/move-setup.sh"
    ;;
   status) [[ -f ${dir}/enabled ]] ;;
   switch) echo "$*" >${dir}/switched ;;
   *) exit 1 ;;
  esac`);
 const script=isolate(tool('move-target.sh'));
 const release=execFileSync('/usr/bin/tar',['-czf','-','-C',file('release'),'.']);
 const header='new.example.org outside x64 524288 '+sha(release)+'\n';
 const install=join(header,'INSTALL '+release.length+'\n',release);
 function run(...parts){
  const child=spawnSync('/bin/bash',['--noprofile','--norc','-c',script],{
   input:join(...parts),cwd:dir,timeout:30000,env:{PATH:file('bin')}
  });
  assert.ifError(child.error);
  assert.equal(child.stderr.toString(),'');
  assert.equal(child.signal,null);
  assert.equal(child.status,child.stdout.toString().endsWith('ACTIVE\n')?0:1);
  return child.stdout.toString();
 }
 function renew(){
  return spawnSync('/bin/bash',[file('opt/biin-opc/app/tools/move-renew.sh'),'renew'],{
   cwd:dir,timeout:5000,env:{PATH:file('bin')}
  }).status;
 }
 return {file,write,run,renew,header,install};
}

test('OTA 搬家沿用受管安装器，新机严格检查并安装当前签名版，拒绝退回老版',linux,t=>{
 const {file,write,run}=sandbox(t);
 const base=file('managed'),root=file('home/data'),folder=file('outgoing');
 fs.mkdirSync(folder,{mode:0o700});
 // Keep the actual installer checks intact. Only systemd, package installation
 // and certificate issuance are simulated by the existing isolated target.
 const source=text(new URL('../deploy/cloud/setup.sh',import.meta.url));
 const verify=source.match(/^parts=\([^\n]+\)\nverify_source\(\)\{[\s\S]*?^\}$/m)[0]
  .replaceAll(VERSION.replaceAll('.','\\.'),'3\\.6\\.0').replaceAll(VERSION,'3.6.0');
 const installer=text(file('release/deploy/cloud/setup.sh')).replace('   check) ;;',`   check)
    source_root="\${0%/*}/../.."
    die(){ exit 1; }
    ${verify}
    verify_source
    ;;`);
 write('managed/move-setup.sh',installer);
 for(const name of ['front.mjs','preflight.mjs'])write('managed/'+name,text(file('release/deploy/cloud/'+name)));
 const required=verify.match(/for f in (.*?); do/)[1].split(' ');
 for(const name of required){
  if(name.startsWith('deploy/'))continue;
  write('managed/app/'+name,'base\n');
  if(programFile(name))write('new/'+name,'current\n');
 }
 for(const name of ['move-renew.sh','move-receive.mjs']){
  write('managed/app/tools/'+name,text(file('release/tools/'+name)));
 }
 write('managed/app/lib/ledger.mjs',"export const VERSION = '3.6.0';\n");
 write('new/lib/ledger.mjs',`export const VERSION = '${VERSION}';\n`);
 for(const name of ['cloud/updates.mjs','network/protocol.mjs','desktop/store.mjs','desktop/data-route.mjs']){
  write('new/'+name,'current\n');
 }
 const {program}=installOta({root,source:file('new')});
 const packed=stageRelease({base,folder,root,program,runtime:file('release/runtime/node'),uid:process.getuid(),trustRoot:file('')});
 const bytes=fs.readFileSync(packed);
 const input=join('new.example.org outside x64 524288 '+sha(bytes)+'\n','INSTALL '+bytes.length+'\n',bytes);
 // Stop after installation to inspect the new, still-held server.
 assert.equal(run(input),'READY\nINSTALLED\nERROR BACKUP\n');
 assert.equal(text(file('etc/biin-opc/transfer.hold')),'recipient\n');
 assert.equal(text(file('opt/biin-opc/app/cloud/server.mjs')),'current\n');
 assert.equal(text(file('opt/biin-opc/app/network/control.html')),'base\n');
 const ledger=file('opt/biin-opc/app/lib/ledger.mjs');
 assert.equal(text(ledger),text(file('new/lib/ledger.mjs')));
 assert.equal(text(file('managed/move-setup.sh')),installer);
 // Reuse the staged installer with its expected deployment tree.
 const staged=file('outgoing/program');
 const preflight=()=>spawnSync('/bin/bash',[path.join(staged,'deploy/cloud/setup.sh'),'check'],{
  env:{PATH:file('bin')},timeout:5000
 }).status;
 assert.equal(preflight(),0);
 write('outgoing/program/lib/ledger.mjs',text(file('managed/app/lib/ledger.mjs')));
 assert.equal(preflight(),1);
});

test('新机先只读核对系统、身份参数、空间、端口及已有安装，确认前不写文件',linux,t=>{
 const {file,write,run,header}=sandbox(t);
 for(const domain of ['-arg.example.org','bad..org','127.0.0.1','bad.org/path','a.local','evil;id.org']){
  assert.equal(run(header.replace('new.example.org',domain)),'ERROR INPUT\n');
 }
 assert.equal(run(header.replace('x64','arm64')),'ERROR CPU\n');
 assert.equal(run(header.replace('524288','9999999999')),'ERROR DISK\n');
 for(const port of ['0050','01BB','2253','2256']){
  write('proc/net/tcp6','0: 00000000:'+port+' 00000000:0000 0A\n');
  assert.equal(run(header),'ERROR PORT\n');
 }
 write('proc/net/tcp6');
 write('var/lib/biin-net/keep','untouched');
 assert.equal(run(header),'ERROR TARGET\n');
 assert.equal(text(file('var/lib/biin-net/keep')),'untouched');
 fs.renameSync(file('var/lib/biin-net'),file('keep'));
 assert.equal(run(header),'READY\nERROR INPUT\n');
 assert.equal(run(header,'INSTALL 1073741825\n'),'READY\nERROR INPUT\n');
 assert.deepEqual(fs.readdirSync(file('opt')),[]);
 assert.equal(fs.existsSync(file('run/biin-deploy.lock')),false);
 write('etc/os-release','ID=unknown\n');
 assert.equal(run(header),'ERROR SYSTEM\n');
});

test('损坏的程序无法安装，同版本空目标可在证书或传输中断后重试，拒绝覆盖已有资料',linux,t=>{
 const {file,write,run,header,install,renew}=sandbox(t);
 assert.equal(run(header,'INSTALL 3\nabc'),'READY\nERROR PROGRAM\n');
 assert.equal(fs.existsSync(file('packages')),false);
 write('fail-acme');
 assert.equal(run(install),'READY\nERROR TLS\n');
 fs.unlinkSync(file('fail-acme'));
 const ready='READY\nINSTALLED\n';
 assert.equal(run(install),ready+'ERROR BACKUP\n');
 assert.equal(renew(),1);
 assert.equal(text(file('etc/biin-opc/transfer.hold')),'recipient\n');
 assert.equal(run(header.replace('new.','other.')),'ERROR TARGET\n');
 assert.equal(run(header.replace('outside','mainland')),'ERROR TARGET\n');
 assert.equal(run(header.replace(/[0-9a-f]{64}/,'f'.repeat(64))),'ERROR TARGET\n');
 const invalid='BACKUP 500 '+sha('x')+' '+randomBytes(32).toString('base64url')+'\n';
 assert.equal(run(install,invalid,'short'),ready+'ERROR BACKUP\n');
 assert.equal(run(install,invalid,'x'.repeat(500)),ready+'ERROR BACKUP\n');
 assert.deepEqual(fs.readdirSync(file('var/lib/biin-opc')),[]);
 assert.equal(fs.existsSync(file('enabled')),false);
 const installer=file('opt/biin-opc/move-setup.sh');
 fs.chmodSync(installer,0o666);
 assert.equal(run(install),'READY\nERROR PROGRAM\n');
 fs.chmodSync(installer,0o644);
 write('opt/biin-opc/app/start.mjs','changed');
 assert.equal(run(install),'READY\nERROR PROGRAM\n');
 write('var/lib/biin-opc/data/keep','untouched');
 assert.equal(run(header),'ERROR TARGET\n');
 assert.equal(text(file('var/lib/biin-opc/data/keep')),'untouched');
});

test('新机校验加密整站、原件和主账号后等待启用，断线仍停用，启用后清理会话且不能重复迁入',linux,async t=>{
 const {file,write,run,header,install,renew}=sandbox(t);
 const root=file('source'),archive=file('source.baice'),password=randomBytes(32).toString('base64url');
 const store=new LocalStore(path.join(root,'data'));
 const media=join('%PDF-1.4\n',randomBytes(300000));
 let owner,id;
 try{
  write('source/bridge.secret',randomBytes(48).toString('hex'));
  write('source/release-trust.json','synthetic-trust');
  const accounts=createAgencyAccounts({store}),session=accounts.exchangeSetup(accounts.issueSetup().token);
  const login=await accounts.completeSetup({username:'qa-'+randomUUID(),password:'B9'+randomBytes(32).toString('hex'),
   brand:'合成新站',month:'2026-12'},{token:session.token});
  owner=login.actor.id;
  id=createDrive({root,store,extraReferences:()=>[]}).put({name:'测试.pdf',bytes:media}).id;
  await onlineBackup({root,archive,password});
 }finally{store.close()}
 const bytes=fs.readFileSync(archive);
 const backup=key=>join('BACKUP '+bytes.length+' '+sha(bytes)+' '+Buffer.from(key).toString('base64url')+'\n',bytes);
 const ready='READY\nINSTALLED\n',verified=ready+'VERIFIED\n';
 assert.equal(run(install,backup(randomBytes(32).toString('hex'))),ready+'ERROR BACKUP\n');
 assert.equal(run(install,backup(password)),verified+'ERROR BACKUP\n');
 assert.deepEqual(fs.readdirSync(file('var/lib/biin-opc')),[]);
 assert.equal(fs.existsSync(file('enabled')),false);
 assert.equal(run(install,backup(password),'ACTIVATE\n'),verified+'ACTIVE\n');
 const dest=file('var/lib/biin-opc/data');
 assert.deepEqual(fs.readFileSync(path.join(dest,'drive',id)),media);
 assert.equal(text(path.join(dest,'release-trust.json')),'synthetic-trust');
 const db=new DatabaseSync(path.join(dest,DB),{readOnly:true});
 try{
  assert.equal(db.prepare('SELECT id FROM agency_accounts').get().id,owner);
  assert.equal(db.prepare('SELECT 1 FROM agency_account_sessions').get(),undefined);
 }finally{db.close()}
 assert.match(text(file('enabled')),/biin-opc\.service biin-opc-edge\.service biin-opc-renew\.timer/);
 assert.equal(run(header),'ERROR TARGET\n');
 assert.equal(text(file('issued')).trim().split('\n').length,1);
 assert.equal(renew(),0);
 assert.equal(fs.existsSync(file('switched')),false);
 write('etc/biin-opc/current/tls.crt','older');
 assert.equal(renew(),0);
 assert.match(text(file('switched')),/^switch https:\/\/new\.example\.org .* --outside-mainland/);
});
