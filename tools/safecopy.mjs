// Keep the offline CLI and its public API compatible with existing installs.
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { backup, restore, verify, here, checkPassword, stamp, entry, check, newPath } from '../lib/safecopy.mjs';
export { backup, restore, verify };

function unquote(value){
  const s=value.trim();
  return /^(['"]).*\1$/.test(s)?s.slice(1,-1):s;
}
async function cli(){
  const [mode,archivePath,restorePath]=process.argv.slice(2);
  if(!['backup','restore','verify'].includes(mode))throw Error('用法：node tools/safecopy.mjs backup | restore | verify');
  if(!(process.stdin.isTTY&&process.stdout.isTTY))throw Error('请使用交互式终端，备份密码不能从命令行或管道传入。');
  let muted=false;
  const output=new Writable({write(chunk,_enc,done){if(muted)done();else process.stdout.write(chunk,done)}});
  output.columns=process.stdout.columns||80;
  const rl=createInterface({input:process.stdin,output,terminal:true,historySize:0});
  rl.on('SIGINT',()=>{rl.close();process.exitCode=1});
  async function password(question){
    process.stdout.write(question);muted=true;
    try{return await rl.question('')}finally{muted=false;process.stdout.write('\n')}
  }
  try{
    console.log('柏策 · 工作台全量备份与恢复\n请先退出工作台，数据与访问凭据须妥善保管。');
    let archive=archivePath, dest=restorePath;
    if(mode==='backup'){
      console.log('数据目录　'+here());
      console.log('默认备份到同级 BaiceBackups 文件夹。密码至少 12 个字符，遗失后无法找回。');
    }else{
      archive=archive||unquote(await rl.question('拖入 .baice 文件或输入完整路径后回车　'));
      check(archive&&entry(archive)?.isFile(),'未找到该备份文件。');
      if(mode==='restore'){
        const suggested=entry(here())?here()+'-Restore-'+stamp():here();
        if(!dest){
          console.log('默认恢复到　'+suggested);
          dest=unquote(await rl.question('可输入新目录的完整路径，父目录须存在。直接回车使用默认位置　'))||suggested;
        }
        newPath(dest);
      }
    }
    const pass=await password('输入备份密码（输入时无显示）　');
    checkPassword(pass);
    if(mode==='backup'){
      check(pass===await password('再次输入相同的备份密码　'),'两次密码不同，未生成备份。');
      console.log('正在备份并逐份核验，请保留窗口…');
      const info=backup({archive,password:pass});
      console.log('备份已核验，包含 '+info.files+' 个文件。\n保存位置　'+info.archive);
    }else if(mode==='restore'){
      console.log('正在验证密码、文件与数据库，请保留窗口…');
      const info=restore({archive,destination:dest,password:pass});
      console.log('恢复完成，共 '+info.files+' 个文件，登录会话已清除。\n恢复位置　'+info.destination);
      if(path.relative(here(),info.destination)==='')console.log('用 start.cmd 启动并重新登录。');
      else console.log('尚未切换工作台。确认旧服务保持关闭，再按 docs/备份恢复.md 设置 LEDGER_DATA_DIR 启用新目录。');
    }else{
      const info=verify({archive,password:pass});
      console.log('备份通过校验，包含 '+info.files+' 个文件，创建于 '+new Date(info.created).toLocaleString('zh-CN')+'。');
    }
  }finally{rl.close()}
}
if(import.meta.main)cli().catch(e=>{console.error('未完成　'+e.message);process.exitCode=1});
