import React,{useState,useEffect} from 'react'
import {RefreshCw,Download,ShieldCheck,ArrowUpRight,ChevronRight,PackageCheck} from 'lucide-react'
import {VERSION} from '../lib/ledger.mjs'
const api=(path:string,body?:any)=>(window as any).filmledger.updates(path,body)
const channels=[
 {id:'cloud',name:'云端客户端',hint:'已部署工作室服务器时选择此版。首次打开先填写服务器 HTTPS 地址，再登录工作台。',platforms:['windows-cloud','macos-cloud']},
 {id:'local',name:'纯本地版',hint:'工作台和数据保存在这台电脑上。安装不会自动复制或迁移现有云端数据。',platforms:['windows-local','macos-local']},
 {id:'mobile',name:'移动端应用',hint:'需要开发者提供与设备匹配的签名包或官方商店地址。iOS 建议使用 App Store 或 TestFlight。',platforms:['harmony','android','ios']}
]
const names:Record<string,string>={windows:'Windows',macos:'macOS',harmony:'鸿蒙',android:'Android',ios:'iOS'}
const newer=(a:string,b:string)=>a.localeCompare(b,'en',{numeric:true})>0
type Release={id:string;platform:string;version:string;sha256:string;url?:string;size:number;notes:string;at:string}
type Status={connected:boolean;current:string;items:Release[];installEnabled:boolean;mode?:'cloud'|'local';origin?:string;trusted?:boolean;fingerprint?:string;last?:{version:string,status:string,archive:string,note:string}}
export default function UpdateDesk({notify}:{notify:(s:string)=>void}){
 const [platformGroup,chooseGroup]=useState('');
 const [open,toggle]=useState(false),[busy,wait]=useState(false),[info,setInfo]=useState<Status|null>(null),[error,err]=useState(''),[message,say]=useState(''),[pin,setPin]=useState(''),[selected,select]=useState<Release|null>(null),[pw,setPw]=useState(''),[repeat,setRepeat]=useState('')
 async function request(task:()=>Promise<void>){if(busy)return;wait(true);err('');say('');try{await task()}catch(e:any){say('');err(e.message||'暂时无法完成请求。')}finally{wait(false)}}
 function check(){request(async()=>{setInfo(null);select(null);setPw('');setRepeat('');setPin('');setInfo(await api('/status'))})}
 useEffect(()=>{if(open&&!info&&!busy&&!error)check()},[open])
 function trust(){request(async()=>{setInfo(await api('/trust',{origin:info?.origin,fingerprint:pin.replace(/\s/g,'').toUpperCase(),verified:true}));notify('已保存该网络的发布指纹。')})}
 function install(){if(!selected||!pw||pw!==repeat)return
  if(!window.confirm('确认现在升级到 '+selected.version+'？将停止本工作台，完成加密备份并重启。请确认其他页面的编辑已保存。'))return
  request(async()=>{
   say('正在下载并核对升级包…')
   const result=await api('/install',{id:selected.id,sha256:selected.sha256,password:pw,confirm:true})
   setPw('');setRepeat('');say('正在自检、备份和切换程序。请勿关闭服务，完成后页面会自动重载。')
   let offline=false
   for(let n=0;n<200;n++){
    await new Promise(r=>setTimeout(r,1500))
    try{
     const response=await (window as any).filmledger.workspaceFetch('/ledger/health',{cache:'no-store',signal:AbortSignal.timeout(2400)})
     const h=await response.json()
     if(response.ok&&h.version===result.version){location.reload();return}
     if(offline||n%7===6){
      const s=await api('/status')
      if(s.last?.status==='failed'&&s.last.version===result.version){say('');setInfo(s);err(s.last.note);return}
     }
    }catch{offline=true}
   }
   say('暂未收到重启确认。可稍后刷新本页或查看启动窗口，不要重复提交。')
  })
 }
 const desktop=info?.items.find(m=>m.platform==='workspace')
 const can=desktop&&newer(desktop.version,VERSION)
 const currentGroup=platformGroup||info?.mode||'cloud'
 return <details className="w31-entry up32" onToggle={e=>toggle(e.currentTarget.open)}>
  <summary><span><PackageCheck size={18}/>版本与升级</span><small>工作台 {VERSION}　·　OTA 升级与应用下载</small><ChevronRight size={18}/></summary>
  {open&&<div className="up32-in">
   <div className="up32-bar"><div><small>{info?.mode==='local'?'本地工作台':info?.mode==='cloud'?'云端工作台':'工作台服务'} · 当前版本</small><h2>{VERSION}</h2><p>{!info?'正在获取版本信息':!info.connected?'连接柏应后，可获取本网络发布的版本。':can?'可升级至 '+desktop.version:desktop?'已是当前可用版本':'尚无可用更新'}</p></div><button type="button" disabled={busy} onClick={check}><RefreshCw size={15}/>检查更新</button></div>
   {info&&(info.last||info.origin)&&<details className="up65-history"><summary>发布来源与上次升级</summary><p>{info.origin}</p>{info.last&&<p>版本 {info.last.version}　{info.last.note} {info.last.archive}</p>}</details>}
   {busy&&!message&&<p>正在核对版本…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
   {info?.connected&&<>
   {desktop&&<div className="up32-row up65-notes"><div><b>{can?'升级工作台服务':'版本说明'} · {desktop.version}</b><p>{desktop.notes}</p></div>{can&&<button type="button" className="up32-primary" disabled={!info.trusted||!info.installEnabled||busy} onClick={()=>select(desktop)}>升级工作台</button>}</div>}
   {can&&!info.installEnabled&&<p>当前实例由外部运维管理，不能在页面中切换程序。</p>}
   {!info.trusted&&info.items.length>0&&<div className="up32-verify"><b><ShieldCheck size={16}/>首次安装，核对发布方</b><p>向柏应运营人索取完整签名指纹，核对网络地址后粘贴。不要使用陌生人提供的指纹。</p><input aria-label="发布方签名指纹" value={pin} placeholder="64 位签名指纹" onChange={e=>setPin(e.target.value)}/><button type="button" disabled={busy||pin.replace(/\s/g,'').length!==64} onClick={trust}>核对并信任</button></div>}
   {selected&&<div className="up32-verify"><b>升级到 {selected.version}</b><p>请先保存其他页面。备份密码由你保管，用于恢复本次自动生成的整套加密备份。密码不会发给柏应。</p>
    <input type="password" autoComplete="new-password" value={pw} onChange={e=>setPw(e.target.value)} aria-label="备份密码" placeholder="备份密码，至少 12 位"/><input type="password" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)} aria-label="确认备份密码" placeholder="再次输入备份密码"/>
    <button type="button" disabled={busy||pw.trim().length<12||pw!==repeat} onClick={install} className="up32-primary">备份并升级</button> <button type="button" disabled={busy} onClick={()=>{select(null);setPw('');setRepeat('')}}>取消</button></div>}
   <h3>应用下载</h3>
   <div className="up65-groups" role="group" aria-label="安装包类型">{channels.map(item=><button type="button" key={item.id} aria-pressed={currentGroup===item.id} onClick={()=>chooseGroup(item.id)}>{item.name}</button>)}</div>
   {channels.filter(x=>x.id===currentGroup).map(channel=><section key={channel.id}>
    <p>{channel.hint}</p>
    <div className="up65-platforms">{channel.platforms.map(p=>{
     const row=info.items.find(m=>m.platform===p)
     return <div key={p} className="up32-row"><div>
      <b>{names[p.split('-')[0]]}　{row?.version}</b>{!row&&<p>暂无发布</p>}
      {row&&<small>{row.url?new URL(row.url).hostname:(row.size/1048576).toFixed(1)+' MB'}</small>}
      {row&&<details><summary>安装说明{(!row.url||channel.id!=='mobile')?'与校验值':''}</summary><p>{row.notes}</p>{(!row.url||channel.id!=='mobile')&&<><small>SHA-256</small><code>{row.sha256}</code>{row.url&&<p>外部链接文件请在安装前自行核对。</p>}</>}</details>}
     </div>
     {row&&info.trusted&&(row.url?<a href={row.url} target="_blank" rel="noreferrer noopener">前往下载 <ArrowUpRight size={14}/></a>:<a href={'/ledger/api/updates/download?id='+encodeURIComponent(row.id)} download><Download size={15}/>下载安装包</a>)}
     </div>
    })}</div>
   </section>)}
   </>}
  </div>}
 </details>
}
