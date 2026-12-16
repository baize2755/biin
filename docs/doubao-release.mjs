// Node 24. No network requests, package execution, token handling or Gitee writes.
import {createHash} from 'node:crypto';
import {createReadStream, lstatSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const version='3.5.1', tag='v'+version;
const specs = new Map([
  ['source/any', ['biin-3.5.1-source.zip', 'any']],
  ['ota/any', ['Baice-3.5.0.bup', 'any']]
]);
for(const [kind,name] of Object.entries({cloud:'柏策云端',local:'柏策本地版',hub:'柏应管理端'})){
  specs.set(kind+'/windows', [name+(kind==='cloud'?'-3.5.1-':'-3.5.0-')+'Windows-x64.msi','x64']);
  specs.set(kind+'/macos', [name+(kind==='cloud'?'-3.5.1-':'-3.5.0-')+'macOS.pkg','universal']);
}
function requireValue(ok,message){if(!ok)throw new Error(message)}
function fileInfo(file){
  const stat=lstatSync(file);
  requireValue(stat.isFile()&&!stat.isSymbolicLink(),'仅支持普通文件');
  return stat;
}
export function manifest(dir){
  const file=path.resolve(dir,'release-manifest.json');
  requireValue(fileInfo(file).size<1024*1024,'清单体积异常');
  const bytes=readFileSync(file);
  const digest=createHash('sha256').update(bytes).digest('hex');
  const data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
  requireValue(data?.version===version&&data.tag===tag,'版本或标签不匹配');
  requireValue(Array.isArray(data.artifacts)&&data.artifacts.length===specs.size,'清单必须恰好包含 8 个文件');
  const entries=new Map();
  for(const a of data.artifacts){
    requireValue(a&&typeof a.kind==='string'&&typeof a.os==='string','清单类型不正确');
    const key=a.kind+'/'+a.os;
    const spec=specs.get(key);
    requireValue(spec&&!entries.has(key)&&spec[0]===a.file&&spec[1]===a.arch,'清单文件名、平台、架构或唯一性校验失败');
    requireValue(Number.isSafeInteger(a.size)&&a.size>0&&typeof a.sha256==='string'&&/^[a-f0-9]{64}$/i.test(a.sha256),'文件大小或摘要无效');
    entries.set(key,{file:a.file,size:a.size,sha256:a.sha256.toLowerCase()});
  }
  return {entries,digest};
}
export async function checkFiles(dir,entries){
  for(const record of entries.values()){
    const file=path.join(dir,record.file);
    requireValue(fileInfo(file).size===record.size,'文件大小错误 '+record.file);
    const hash=createHash('sha256');
    for await(const part of createReadStream(file))hash.update(part);
    requireValue(hash.digest('hex')===record.sha256,'SHA-256 错误 '+record.file);
  }
}
export function select(entries,kind,system,arch){
  const valid=system==='windows'?arch==='x64':system==='macos'&&['arm64','x64'].includes(arch);
  requireValue(valid&&['cloud','local','hub'].includes(kind),'不支持该模式、系统或架构，不能自动选包');
  const record=entries.get(kind+'/'+system);
  requireValue(record,'未找到指定安装包');
  return record;
}
export function render(repo,release,commit,digest){
  requireValue(/^https:\/\/gitee\.com\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(repo)&&!repo.endsWith('.git'),'需要不含凭据的 Gitee 仓库网页地址');
  const prefix=repo+'/releases/';
  requireValue(typeof release==='string'&&release.startsWith(prefix)&&/^(?:tag\/)?(?:v3\.5\.1|[0-9]+)\/?$/.test(release.slice(prefix.length))&&new URL(release).href===release,'请核实同仓库的发行页链接，不能包含凭据或临时参数');
  requireValue(/^[0-9a-f]{40}$/i.test(commit)&&!/^(.)\1+$/.test(commit),'需要完整的 Git 提交号');
  requireValue(/^[0-9a-f]{64}$/i.test(digest),'清单 SHA-256 格式不正确');
  const values={REPO_URL:repo,RELEASE_URL:release,COMMIT_SHA:commit,MANIFEST_SHA256:digest};
  const t=readFileSync(new URL('./Doubao-Work-3.5.1.md',import.meta.url),'utf8');
  for(const key of Object.keys(values))requireValue(t.includes('{{'+key+'}}'),'缺少模板字段 '+key);
  const result=t.replace(/\{\{([A-Z0-9_]+)\}\}/g,(match,key)=>values[key]??match);
  requireValue(!result.includes('{{'),'模板字段未填全');
  return result;
}
async function run([action,dir,...args]){
  requireValue(['check','pick','prompt'].includes(action)&&dir,'用法见 docs/Doubao-Gitee-3.5.1.md');
  const {entries,digest}=manifest(dir);
  if(action==='pick'){
    const [trusted,mode,system,arch]=args;
    requireValue(args.length===4&&trusted.toLowerCase()===digest,'清单与发布者提供的摘要不符');
    const chosen=select(entries,mode,system,arch);
    await checkFiles(dir,new Map([['selected',chosen]]));
    console.log(JSON.stringify(chosen));return;
  }
  await checkFiles(dir,entries);
  if(action==='prompt'){
    requireValue(args.length===3,'需要仓库网页地址、发行页地址、完整提交号');
    process.stdout.write(render(...args,digest));return;
  }
  requireValue(args.length===0,'check 仅需文件目录');
  console.log(JSON.stringify({version,tag,files:entries.size,manifest_sha256:digest}));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  run(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
}
