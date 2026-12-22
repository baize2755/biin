import React,{useEffect,useState} from 'react';
import {HardDrive,FolderOpen,Download,RotateCcw,ShieldCheck,LoaderCircle,FileArchive,RefreshCw} from 'lucide-react';

type Backup={
 id:string,state:'idle'|'running'|'failed'|'ready',phase?:'snapshot'|'pack'|'verify',percent?:number,
 etaSeconds?:number,files?:number,records?:number,size?:number,expiresAt?:number,path?:string,message?:string
};
const sizes=(bytes:number)=>bytes<1048576?Math.ceil(bytes/1024)+' KB':(bytes/1048576).toFixed(1)+' MB';
const remaining=(seconds?:number)=>!seconds?'正在估算剩余时间':seconds>=60?'预计还需约 '+Math.ceil(seconds/60)+' 分钟':'预计还需约 '+seconds+' 秒';

export default function OfflineControls({onReload,notify,mode}:any){
 const [info,setInfo]=useState<any>(null),[busy,setBusy]=useState('');
 const [job,setJob]=useState<Backup>(),[connection,setConnection]=useState('');
 const [transfer,setTransfer]=useState('');
 const ledger=window.filmledger,cloud=!!ledger?.cloud,running=job?.state==='running';
 useEffect(()=>{ledger?.getInfo().then(setInfo).catch(()=>{})},[ledger]);
 useEffect(()=>{
  if(!ledger?.backupStatus||busy)return;
  let stopped=false,timer:number;
  async function read(){
   try{
    const next:Backup=await ledger.backupStatus();
    if(stopped)return;
    setJob(next);setConnection('');
    if(next.state==='running')timer=window.setTimeout(read,1000);
    else if(next.expiresAt)timer=window.setTimeout(read,Math.max(1000,Math.min(60000,next.expiresAt-Date.now()+100)));
   }catch{
    if(!stopped&&running){setConnection('连接暂时中断，正在重新获取进度。');timer=window.setTimeout(read,4000)}
   }
  }
  void read();
  return ()=>{stopped=true;clearTimeout(timer)};
 },[ledger,busy,running]);
 async function action(key:string){
  if(!ledger){notify('请从安装后的桌面程序打开');return}
  setBusy(key);setConnection('');setTransfer('');
  try{
   if(key==='download'){
    const result=await ledger.downloadBackup(job?.id,(done:number,total:number)=>setTransfer('下载中 '+sizes(done)+' / '+sizes(total)));
    setTransfer(result.saved?'文件已保存到本机。':result.canceled?'已取消下载。':'已请求下载，请在浏览器下载列表中确认保存结果。');
    return;
   }
   const result=await ledger[key]();
   if(result?.canceled)return;
   if(key==='backup'){
    if(result?.state)setJob(result);
    else if(result?.ok)notify('备份已生成。');
    return;
   }
   if(key==='restore'){
    await onReload();
    notify(`已恢复 ${result.records} 条账务记录与 ${result.files} 个附件。恢复前的账套也已自动备份。`);
   }
   setInfo(await ledger.getInfo());
  }catch(e:any){setTransfer('');notify(e.message||'操作未完成')}
  finally{setBusy('')}
 }
 return <section className="panel offline-panel">
  <div className="panel-head"><div><h2><HardDrive size={17}/>本机数据与完整备份</h2>
   <p>无需登录 · 无需网络 · 账务与附件保存在本机</p></div><span className="badge green">离线桌面版</span></div>
  <div className="local-path"><span>正式账套目录</span><code>{info?.data||'正在读取账套位置'}</code>
   <button className="button" disabled={!!busy} onClick={()=>action('openDataFolder')}><FolderOpen size={14}/>打开文件夹</button></div>
  <div className="settings-actions">
   <button className="setting-tile" disabled={!!busy||running} onClick={()=>action('backup')}>
    {running||busy==='backup'?<LoaderCircle className="spin" size={22}/>:<FileArchive size={22}/>}
    <b>{running?'正在后台导出':job?.state==='ready'?'重新导出完整备份':'导出完整备份'}</b>
    <p>账务、操作记录与凭证附件，打包为 .flbackup。{cloud?'生成后请下载到本机。':'选择本机保存位置。'}</p>
   </button>
   <button className="setting-tile" disabled={!!busy||running} onClick={()=>action('restore')}><RotateCcw size={22}/>
    <b>从完整备份恢复</b><p>恢复前自动保留原账套。请先核对备份时间与内容。</p></button>
   {!cloud&&<button className="setting-tile" disabled={!!busy} onClick={()=>action('openBackups')}><ShieldCheck size={22}/>
    <b>查看自动备份</b><p>账务变更后及退出时更新本日快照，保留最近30天的本机备份。</p></button>}
   <button className="setting-tile" disabled={!!busy} onClick={()=>{onReload();notify('已重新读取本机正式账套')}}>
    <RefreshCw size={22}/><b>重新读取账套</b><p>正式数据由本机数据库管理，退出程序、重启电脑后仍保留。</p></button>
  </div>
  {job&&job.state!=='idle'&&<div className="local-path" role="status" aria-live="polite">
   {running&&<div style={{width:'100%'}}>
    <b>{job.phase==='verify'?'校验备份':job.phase==='pack'?'打包账务与附件':'读取账套快照'} {job.percent!=null&&job.percent+'%'}</b>
    <progress aria-label="账务备份进度" max={100} value={job.percent} style={{width:'100%',display:'block',accentColor:'#304c88',margin:'8px 0'}}/>
    <small>{connection||remaining(job.etaSeconds)} · {cloud?'可以关闭页面，稍后回到这里下载。':'可以继续工作，请保持程序运行。'}</small>
   </div>}
   {job.state==='failed'&&<p>{job.message}</p>}
   {job.state==='ready'&&<>
    <div><b>{cloud?'备份已生成，等待下载':'备份已保存到本机'}</b><p>{job.records} 条记录 · {job.files} 个附件 · {sizes(job.size||0)}</p>
     {cloud?<small>请在 {new Date(job.expiresAt!).toLocaleTimeString('zh-CN')} 前下载，重新导出将替换临时文件。</small>:<code>{job.path}</code>}</div>
    {cloud&&<button className="button" disabled={!!busy} onClick={()=>action('download')}><Download size={15}/>下载到本机</button>}
    {transfer&&<small>{transfer}</small>}
    {cloud&&(job.size||0)>=256*1024*1024&&<small>超过网页恢复大小限制，请在本地恢复核验。</small>}
   </>}
  </div>}
  {info?.lastBackupError&&<div className="note warn">自动备份待处理，{info.lastBackupError}</div>}
  <div className="offline-backup-note"><ShieldCheck size={15}/><p>完整备份始终针对正式账套，{mode==='demo'?'练习改动不会混入。':''}
   .flbackup 未加密，请保存在私人设备中。迁移整套工作台还需要备份客户关系、云盘和账号配置。</p></div>
 </section>
}
