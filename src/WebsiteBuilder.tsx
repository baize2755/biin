import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, ChevronRight, Cloud, Copy, Download,
  ExternalLink, Eye, EyeOff, Globe2, GripVertical, Images, Layers, Mail, Monitor, Palette,
  PanelsTopLeft, Pencil, Plus, RotateCcw, Save, Smartphone, Trash2, Type, UserRound, Video, X,
  BriefcaseBusiness, BadgeCheck, ContactRound, Link2, Presentation, Clapperboard, Sparkles, FileText, Building2
} from 'lucide-react'
import { Sortable } from '../lib/vendor/sortable.mjs'
import { DrivePicker } from './Drive'
import catalog from '../lib/services.json'
import {solutions as publicSolutions} from '../lib/categories.mjs'
import {setCommonLogo,useBrandLogo} from './BrandLogo'

type Props = { records:any[]; notify:(message:string)=>void; onProfile:()=>void }
type Service = {id:string;name:string;group:string;unit:string;priceCents:number;scope:string}
type Work = {solution?:string;title:string;url?:string;cover?:string;fileId?:string;description?:string}
type Bio = {name:string;city:string;headline:string;bio:string;avatar?:string;accent:string}
type Profile = Bio & {services:Service[];portfolio:Work[]}
type Solution = {id:string;name:string;description:string;fileId?:string}
type Kind = 'solutions'|'link'|'deck'|'hero'|'works'|'services'|'about'|'contact'|'text'|'media'
type Block = {url?:string;pdfId?:string;caption?:string;id:string;type:Kind;title?:string;text?:string;fileId?:string;hidden?:boolean}
type Theme = 'studio'|'paper'|'noir'
type Site = Profile & {
  logoId?:string;logoOnly?:boolean;motion?:boolean;workLayout?:'grid'|'reel';solutions:Solution[];showreelId?:string
  theme:Theme; avatarId?:string;heroId?:string;showPrices:boolean;contact:string
  email:string;phone:string;blocks:Block[]
}
type State = {revision:number;draft:Site|null;published:{url:string;publishedAt:string}|null;localOnly:boolean}
type Asset = {id:string;name:string;mime:string;url:string;private?:boolean}
type Assets = Record<string,Asset>
type Inspector = {solution:number}|{block:string}|{work:number}|{service:number}|'layout'|'brand'|'add'
type Change = (change:Partial<Site>)=>void
type ImportMode = 'profile'|'works'|'services'
const kinds:Kind[]=['hero','solutions','works','link','deck','about','contact','text','media','services']
const labels:Record<Kind,string>={solutions:'业务方案',link:'新片场与外链',deck:'公司介绍',hero:'首屏',works:'精选作品',services:'服务能力',about:'关于我们',contact:'联系我们',text:'标题与正文',media:'图片或视频'}
const icons={solutions:Sparkles,link:Link2,deck:Presentation,hero:PanelsTopLeft,works:Images,services:BriefcaseBusiness,about:UserRound,contact:Mail,text:Type,media:Video}
const themes:Record<Theme,string>={studio:'品牌空间',paper:'留白杂志',noir:'暗调电影'}
const palette=['#096c60','#3156c5','#713fa1','#a04030','#ca5c19','#223340']
const uid=()=>globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
const createBlock=(type:Kind):Block=>({id:uid(),type})
const featured=['film','stage','ai','marketing']
const publicOptions=publicSolutions as Solution[]
const suggestion=(v:Solution):Solution=>({id:v.id,name:v.name,description:v.description})
const introGroup=()=>featured.flatMap(id=>{const v=publicOptions.find(s=>s.id===id);return v?[suggestion(v)]:[]})
const extension=(name?:string)=>(name||'').split('.').pop()?.toLowerCase()
function blankSite(name:string):Site {
  return {name:name.trim().slice(0,60),city:'',headline:'',bio:'',avatar:'',accent:palette[0],theme:'studio',
    showPrices:false,contact:'',email:'',phone:'',services:[],portfolio:[],
    solutions:[],motion:true,workLayout:'grid',blocks:kinds.slice(0,7).map(createBlock)}
}
const explain=(err:unknown)=>err instanceof Error?err.message:'操作失败，请检查连接后重试'
const rate=(s:Service)=>s.priceCents?'¥'+(s.priceCents/100).toLocaleString('zh-CN')+' / '+s.unit:'面议'
const fileURL=(id:string,files:Assets)=>files[id]?.url||'/ledger/api/drive/file/'+encodeURIComponent(id)
const workKey=(w:Work)=>w.fileId||w.url||w.title
const isVisible=(s:Site,type:Kind)=>s.blocks.some(b=>b.type===type&&!b.hidden)
const titleOf=(b:Block,site:Site)=>b.title||(b.type==='hero'?site.name:b.type==='text'||b.type==='media'?'':b.type==='link'?(b.url?.split('/')[2]||labels.link):labels[b.type])
function validate(site:Site) {
  if(isVisible(site,'solutions')&&site.solutions.some(s=>!s.name.trim()))return '请填写每项业务方案名称'
  if(site.blocks.some(b=>!b.hidden&&b.type==='link'&&(b.title||b.text||b.caption||b.url)&&!/^https:\/\//i.test(b.url||'')))return '请检查外链模块，填写客户可访问的 HTTPS 地址'
  if(site.blocks.some(b=>!b.hidden&&b.type==='deck'&&(b.title||b.text||b.pdfId)&&!b.fileId))return '请为公司介绍选择云盘文件'

  if(!site.name.trim())return '请在「网站设置」填写网站名称'
  if(!site.blocks.some(b=>!b.hidden&&!(b.type==='services'&&!site.services.length)&&!(b.type==='works'&&!site.portfolio.length)))return '请保留至少一个有内容的可见模块'
  if(site.blocks.some(b=>!b.hidden&&b.type==='media'&&!b.fileId))return '请为图片或视频模块选择云盘文件，或先隐藏该模块'
  if(site.blocks.some(b=>!b.hidden&&b.type==='text'&&!b.title?.trim()&&!b.text?.trim()))return '请填写文字模块，或先隐藏该模块'
  if(isVisible(site,'works')&&site.portfolio.some(work=>!work.title.trim()))return '请填写作品名称'
  if(isVisible(site,'works')&&site.portfolio.some(work=>work.url&&!/^https:\/\//i.test(work.url)))return '作品链接请使用 HTTPS 地址'
  if(isVisible(site,'services')&&site.services.some(s=>!s.name.trim()))return '请填写服务名称'
  if(isVisible(site,'contact')&&site.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(site.email))return '请检查联系邮箱'
  return ''
}

function EditorField({label,value,onChange,limit=100,rows=0,hint='',type='text'}:{
  label:string;value?:string;onChange:(value:string)=>void;limit?:number;rows?:number;hint?:string;type?:string
}) {
  const shared={value:value||'',placeholder:hint,maxLength:limit,onChange:(e:{target:{value:string}})=>onChange(e.target.value)}
  return <label className="wb-field"><span>{label}</span>{rows?<textarea rows={rows} {...shared}/>:<input type={type} {...shared}/>}</label>
}

function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close()},[])
  return <dialog className="wb-modal" ref={ref} onCancel={e=>{e.preventDefault();onClose()}}>
    <div className="wb-line"><h3>{title}</h3><button aria-label="关闭" onClick={onClose}><X/></button></div>{children}
  </dialog>
}

function SortingList({blocks,onEdit,onChange}:{blocks:Block[];onEdit:(b:Block)=>void;onChange:(value:Block[])=>void}) {
  const list=useRef<HTMLDivElement>(null)
  const move=(from:number,to:number)=>{
    if(from===to||from<0||to<0||from>=blocks.length||to>=blocks.length)return
    const copy=[...blocks]
    copy.splice(to,0,copy.splice(from,1)[0])
    onChange(copy)
  }
  const moveRef=useRef(move)
  moveRef.current=move
  useEffect(()=>{
    const instance=new Sortable(list.current!,{
      draggable:'.wb-row',handle:'.wb-grip',animation:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:155,
      ghostClass:'wb-ghost',chosenClass:'wb-chosen',forceFallback:true,fallbackTolerance:4,
      onEnd(e:{item:HTMLElement;from:HTMLElement;oldIndex:number;newIndex:number}){
        const {item,from,oldIndex,newIndex}=e
        if(oldIndex===newIndex||!Number.isInteger(newIndex))return
        item.remove()
        from.insertBefore(item,from.children[oldIndex]||null)
        moveRef.current(oldIndex,newIndex)
      }
    })
    return ()=>instance.destroy()
  },[])
  return <div className="wb-stack" ref={list}>{blocks.map((block,i)=>{
    const Icon=icons[block.type]
    const name=block.title||labels[block.type]
    return <div key={block.id} className={'wb-row'+(block.hidden?' wb-muted':'')}>
      <span className="wb-grip" title="拖动排序"><GripVertical/></span>
      <button className="wb-row-name" onClick={()=>onEdit(block)} title={'编辑'+name}><Icon/><span>{name}</span></button>
      <button aria-label={'上移'+name} title="上移" disabled={!i} onClick={()=>move(i,i-1)}><ArrowUp/></button>
      <button aria-label={'下移'+name} title="下移" disabled={i===blocks.length-1} onClick={()=>move(i,i+1)}><ArrowDown/></button>
      <button aria-label={(block.hidden?'显示':'隐藏')+name} title={block.hidden?'显示':'隐藏'} onClick={()=>onChange(blocks.map((b,j)=>j===i?{...b,hidden:!b.hidden}:b))}>{block.hidden?<EyeOff/>:<Eye/>}</button>
      <button title="编辑模块" aria-label={'编辑'+name+'模块'} onClick={()=>onEdit(block)}><ChevronRight/></button>
    </div>
  })}</div>
}

function Media({id,files,alt='',fallback}:{id?:string;files:Assets;alt?:string;fallback?:string}) {
  const src=id?fileURL(id,files):fallback
  const [failed,setFailed]=useState('')
  if(!src)return null
  if(failed===src)return <span className="wb-file-fail"><Cloud/>素材暂不可用，请重新选择</span>
  if(id&&files[id]?.mime?.startsWith('video/'))return <video src={src} preload="metadata" muted playsInline aria-label={alt} onError={()=>setFailed(src)}/>
  return <img src={src} loading="lazy" alt={alt} onError={()=>setFailed(src)}/>
}

function Artwork(){
  return <div className="wb-art" aria-hidden="true">{Array.from({length:6},(_,i)=><i key={i} style={{left:(8+10*i)+'%',top:(-2-4*i)+'%'}}/>)}</div>
}
function Canvas({site,files,edit,phone}:{site:Site;files:Assets;edit:(panel:Inspector)=>void;phone:boolean}) {
  const cover=site.avatarId||site.avatar
  return <div className={'wb-canvas wb-'+site.theme+(phone?' wb-phone':'')} style={{'--wb-color':site.accent} as CSSProperties}>
    <div className="wb-mast" role="button" tabIndex={0} onClick={()=>edit('brand')} onKeyDown={e=>e.key==='Enter'&&edit('brand')}>
      {site.logoId?<Media id={site.logoId} files={files} alt={site.name}/>:<i/>}{!(site.logoId&&site.logoOnly)&&<strong>{site.name||'网站名称'}</strong>}
      <span>{site.blocks.filter(b=>!b.hidden&&['solutions','works','services','about','contact','deck'].includes(b.type)).map(b=>titleOf(b,site)).join('　')}</span>
    </div>
    {site.blocks.filter(b=>!b.hidden).map(b=>{
      const title=titleOf(b,site)
      const intro=b.text||(b.type==='hero'?site.headline:b.type==='about'?site.bio:b.type==='contact'?site.contact:'')
      const open=()=>edit({block:b.id})
      return <section key={b.id} className={'wb-zone wb-z-'+b.type} role="button" tabIndex={0} onClick={open}
        aria-label={'编辑'+labels[b.type]} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}}}>
        <span className="wb-edit"><Pencil/>编辑{labels[b.type]}</span>
        {b.type==='hero'?<>
          <div className="wb-lead">
            {(cover||site.city)&&<div className="wb-identity"><Media id={site.avatarId} fallback={site.avatar} alt={site.name} files={files}/>{site.city}</div>}
            <h3>{title||'网站名称'}</h3>
            {intro&&<p>{intro}</p>}
            {isVisible(site,'contact')&&<span className="wb-cta">洽谈合作　↘</span>}
          </div>
          <div className="wb-visual">{site.showreelId?<video muted playsInline preload="metadata" poster={site.heroId?fileURL(site.heroId,files):undefined} src={fileURL(site.showreelId,files)}/>:site.heroId?<Media id={site.heroId} alt={title} files={files}/>:<Artwork/>}</div>
        </>:<>
          {title&&<h3>{title}</h3>}
          {intro&&<p>{intro}</p>}
        </>}
        {b.type==='solutions'&&(site.solutions.length?<div className="wb-offers">{site.solutions.map((s,i)=><div key={s.id}>
          {s.fileId&&<Media id={s.fileId} files={files}/>}<small>{String(i+1).padStart(2,'0')}</small><strong>{s.name||'业务名称'}</strong><p>{s.description}</p>
          {isVisible(site,'works')&&site.portfolio.some(w=>w.solution===s.id)&&<em>查看相关案例 ↘</em>}
        </div>)}</div>:<div className="wb-missing"><Sparkles/>选择 TVC、晚会、AI 影片、整合营销等客户需求</div>)}
        {b.type==='link'&&(b.url?<span className="wb-jump">{b.caption||'前往主页'} ↗</span>:<div className="wb-missing"><Link2/>关联新片场主页或其他外部网站</div>)}
        {b.type==='deck'&&(b.fileId?<div className="wb-file-pills"><span>阅读介绍 ↗</span><span>下载 {extension(files[b.fileId]?.name)?.toUpperCase()} ↓</span></div>:<div className="wb-missing"><Presentation/>选择 PDF 或 PowerPoint</div>)}
        {b.type==='media'&&(b.fileId?<div className="wb-banner"><Media id={b.fileId} alt={title} files={files}/></div>:<div className="wb-missing"><Images/>从云盘选择图片或视频</div>)}
        {b.type==='text'&&!title&&!intro&&<div className="wb-missing"><Type/>添加标题或正文</div>}
        {b.type==='works'&&(site.portfolio.length?<div className={'wb-grid'+(site.workLayout==='reel'?' wb-reel':'')}>
          {site.portfolio.map((w,i)=><div key={i} className="wb-piece">
            <div>{w.fileId||w.cover?<Media id={w.fileId} fallback={w.cover} alt={w.title} files={files}/>:<Artwork/>}</div>
            {isVisible(site,'solutions')&&w.solution&&<small>{site.solutions.find(s=>s.id===w.solution)?.name}</small>}
            <strong>{w.title||'作品名称'}{w.url&&<ArrowUpRight/>}</strong>{w.description&&<p>{w.description}</p>}
          </div>)}
        </div>:<div className="wb-missing"><Images/>添加作品后展示</div>)}
        {b.type==='services'&&(site.services.length?site.services.map((s,i)=><div className="wb-rate" key={i}>
          <span>{s.group}</span><div><strong>{s.name}</strong>{s.scope&&<p>{s.scope}</p>}</div>
          {site.showPrices&&<b>{rate(s)}</b>}
        </div>):<div className="wb-missing"><BriefcaseBusiness/>添加服务后展示</div>)}
        {b.type==='contact'&&<div className="wb-contact">{site.email&&<strong>{site.email}</strong>}{site.phone&&<strong>{site.phone}</strong>}</div>}
      </section>
    })}
    {!site.blocks.some(b=>!b.hidden)&&<button className="wb-missing" onClick={()=>edit('add')}><Plus/>添加模块</button>}
  </div>
}

function Reuse({profile,mode,site,onClose,onApply}:{profile:Profile;mode:ImportMode;site:Site;onClose:()=>void;onApply:(site:Partial<Site>)=>void}) {
  const works=profile.portfolio||[], services=profile.services||[]
  const [intro,setIntro]=useState(mode==='profile')
  const [art,setArt]=useState<number[]>(mode==='services'?[]:works.map((_,i)=>i))
  const [offers,setOffers]=useState<number[]>([])
  const count=art.length+offers.length+(intro?1:0)
  const change=(list:number[],index:number)=>list.includes(index)?list.filter(i=>i!==index):[...list,index]
  function apply() {
    const items:Partial<Site>={}
    if(intro) {
      const {name,city,headline,bio,avatar,accent}=profile
      Object.assign(items,{name,city,headline,bio,avatar,avatarId:'',accent:/^#[a-f\d]{6}$/i.test(accent)?accent:site.accent})
    }
    if(art.length){
      const merged=[...site.portfolio]
      works.forEach((w,i)=>{
        if(!art.includes(i))return
        const {title,description,cover,fileId,url}=w
        const item={title,description,cover:fileId?'':cover,fileId,url:fileId?'':url}
        const index=merged.findIndex(other=>workKey(other)===workKey(w))
        if(index===-1)merged.push(item)
        else merged[index]={...merged[index],...item,description:description||merged[index].description}
      })
      items.portfolio=merged
    }
    if(offers.length) {
      const merged=[...site.services]
      services.forEach(({id,scope,group,unit,priceCents,name},i)=>{
        if(!offers.includes(i))return
        const index=merged.findIndex(other=>other.id===id)
        const value={id,scope,group,unit,priceCents,name}
        if(index===-1)merged.push(value)
        else merged[index]=value
      })
      items.services=merged
      items.showPrices=false
    }
    const ensure:Kind[]=[]
    if(intro)ensure.push('hero','about')
    if(art.length)ensure.push('works')
    if(offers.length)ensure.push('services')
    items.blocks=[...site.blocks,...ensure.filter(type=>!site.blocks.some(b=>b.type===type)).map(createBlock)]
    if(items.blocks.length>30||Number(items.services?.length)>200||Number(items.portfolio?.length)>30){
      setError('合并后超出容量，请减少勾选。最多可放 30 个模块、30 件作品、200 项服务。');return
    }
    onApply(items)
  }
  const [error,setError]=useState('')
  return <Modal title="复用个人能力卡" onClose={onClose}>
    <p>默认复用介绍和作品。客户通常按需求了解一家公司，建议在「业务方案」勾选服务方向。个人工种和内部单价不会自动带入。</p>
    <div className="wb-scroll">
      <label className="wb-mark"><input type="checkbox" checked={intro} onChange={e=>setIntro(e.target.checked)}/>
        <span><strong>{profile.name}</strong><small>替换名称、头像、城市、介绍与品牌色</small></span>
      </label>
      {!!works.length&&<div className="wb-line"><b>作品 · {art.length} / {works.length}</b><button onClick={()=>setArt(art.length===works.length?[]:works.map((_,i)=>i))}>{art.length===works.length?'取消全选':'全部选择'}</button></div>}
      {works.map((w,i)=><label className="wb-mark" key={i}><input type="checkbox" checked={art.includes(i)} onChange={()=>setArt(change(art,i))}/>{w.title}</label>)}
      {!!services.length&&<div className="wb-line"><b>按需导入工种 · {offers.length} / {services.length}</b><button onClick={()=>setOffers(offers.length===services.length?[]:services.map((_,i)=>i))}>{offers.length===services.length?'取消全选':'全部选择'}</button></div>}
      {services.map((s,i)=><label className="wb-mark" key={i}><input type="checkbox" checked={offers.includes(i)} onChange={()=>setOffers(change(offers,i))}/>{s.name}</label>)}
    </div>
    {!!offers.length&&<p>导入服务后，网站报价将恢复为隐藏。</p>}
    {error&&<p role="alert" className="wb-alert">{error}</p>}
    <div className="wb-actions"><button onClick={onClose}>取消</button><button className="wb-main" disabled={!count} onClick={apply}>应用到草稿</button></div>
  </Modal>
}

function FileControl({id,files,pick,remove,label,fallback}:{id?:string;files:Assets;pick:()=>void;remove:()=>void;label:string;fallback?:string}) {
  return <div className="wb-file"><b>{label}</b>
    {(id||fallback)&&<div className="wb-thumb"><Media id={id} fallback={fallback} alt={label} files={files}/><span>{id?(files[id]?.name||'云盘素材'):'来自能力卡'}</span><button title="移除此素材" onClick={remove}><X/></button></div>}
    <button className="wb-wide" onClick={pick}><Cloud/>{(id||fallback)?'从云盘更换':'从云盘选择'}</button>
  </div>
}

function DocControl({id,label,files,load,remove}:{id?:string;label:string;files:Assets;load:()=>void;remove:()=>void}){
 return <div className="wb-file"><b>{label}</b>
  {id&&<div className="wb-thumb"><FileText/><span>{files[id]?.name||'云盘文档'}</span><button aria-label={'移除'+label} onClick={remove}><X/></button></div>}
  <button className="wb-wide" onClick={load}><Cloud/>{id?'从云盘更换':'从云盘选择'}</button>
 </div>
}
type Picker={image:boolean;accept?:string;apply:(id:string)=>void}
function InspectorPanel({panel,site,change,files,edit,pick,reuse}:{
  panel:Inspector;site:Site;change:Change;files:Assets;edit:(panel:Inspector)=>void;pick:(picker:Picker)=>void;reuse:(mode:ImportMode)=>void
}) {
  const [category,setCategory]=useState(catalog[0].group)
  const brand=useBrandLogo(true)
  const [logoStatus,setLogoStatus]=useState('')
  const back=(title:string,to:Inspector='layout')=><div className="wb-line">
    <button onClick={()=>edit(to)}><ArrowLeft/>返回</button><strong>{title}</strong>
  </div>
  const open=(block:Block)=>edit({block:block.id})
  const blocks=site.blocks
  const active=typeof panel==='object'&&'block' in panel?blocks.find(b=>b.id===panel.block):undefined
  const child=(kind:Kind)=>({block:blocks.find(b=>b.type===kind)?.id||''})
  const service=(i:number)=>edit({service:i})
  const work=(i:number)=>edit({work:i})
  function addService(template?:typeof catalog[number]) {
    const item=template?{id:template.id,name:template.name,group:template.group,scope:template.scope,priceCents:template.base*100,unit:template.unit}:
      {id:uid(),name:'',group:'自定义',scope:'',priceCents:0,unit:'项'}
    change({services:[...site.services,item]})
    service(site.services.length)
  }
  if(panel==='brand')return <>
    {back('网站设置')}
    <EditorField label="网站名称" value={site.name} limit={60} onChange={name=>change({name})}/>
    <EditorField label="所在城市" value={site.city} limit={50} onChange={city=>change({city})}/>
    <FileControl label="网站 Logo" id={site.logoId} files={files} pick={()=>pick({image:true,apply:logoId=>change({logoId})})} remove={()=>change({logoId:'',logoOnly:false})}/>
    {brand?.id&&brand.id!==site.logoId&&<button className="wb-item" onClick={()=>change({logoId:brand.id})}><Building2/>复用企业 Logo</button>}
    {site.logoId&&<>
     <label className="wb-mark"><input type="checkbox" checked={!!site.logoOnly} onChange={e=>change({logoOnly:e.target.checked})}/>顶部只显示 Logo</label>
     {brand&&site.logoId!==brand.id&&<button className="wb-wide" onClick={async()=>{
       if(!confirm('更新工作台侧栏和新建门户使用的企业 Logo？已发布网站不会自动改变。'))return
       try{await setCommonLogo(site.logoId!,brand.revision);setLogoStatus('已保存到公司与设置')}catch(e){setLogoStatus(explain(e))}
     }}><Building2/>设为企业通用 Logo</button>}
    </>}
    {logoStatus&&<p role="status">{logoStatus}</p>}
    <FileControl id={site.avatarId} fallback={site.avatar} files={files} label="首屏头像（选填）"  pick={()=>pick({image:true,apply:avatarId=>change({avatarId,avatar:''})})} remove={()=>change({avatar:'',avatarId:''})}/>
    <label className="wb-color">品牌色<input type="color" value={site.accent} onChange={e=>change({accent:e.target.value})}/>{site.accent}</label>
    <div className="wb-swatches">{palette.map(color=><button key={color} aria-label={color} style={{background:color}} onClick={()=>change({accent:color})}>{site.accent===color&&<Check/>}</button>)}</div>
    <label className="wb-mark"><input type="checkbox" checked={site.motion!==false} onChange={e=>change({motion:e.target.checked})}/>启用轻动态和滚动展示</label>
    <p>客户设备设置「减少动态效果」时自动关闭。企业 Logo 独立于能力卡头像，已发布网站仅在更新发布后改变。</p>
  </>
  if(panel==='add')return <>
    {back('添加模块')}
    {kinds.map(type=>{
      const Icon=icons[type]
      const exists=!['text','media','deck','link'].includes(type)&&blocks.find(b=>b.type===type)
      return <button className="wb-item" key={type} disabled={!exists&&blocks.length>=30} onClick={()=>{
        if(exists){open(exists);return}
        const b=createBlock(type)
        change({blocks:[...blocks,b]});open(b)
      }}><Icon/>{labels[type]}{exists?<small>已添加 · 编辑</small>:<Plus/>}</button>
    })}
    <p>文字、媒体、外链和公司资料可重复添加。已添加 {blocks.length} / 30 个模块。</p>
  </>
  if(typeof panel==='object'&&'work' in panel&&site.portfolio[panel.work]){
    const i=panel.work,w=site.portfolio[i]
    const update=(fields:Partial<Work>)=>change({portfolio:site.portfolio.map((v,j)=>j===i?{...w,...fields}:v)})
    return <>
      {back('作品 '+(i+1),child('works'))}
      <EditorField label="作品名称" value={w.title} onChange={title=>update({title})}/>
      <FileControl label="作品图片或视频" id={w.fileId} fallback={w.cover} files={files}
        pick={()=>pick({image:false,apply:fileId=>update({fileId,cover:''})})}
        remove={()=>update({fileId:'',cover:''})}/>
      {!!site.solutions.length&&<label className="wb-field"><span>关联业务方案</span>
       <select value={w.solution||''} onChange={e=>update({solution:e.target.value})}>
        <option value="">不关联</option>{site.solutions.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
       </select>
      </label>}
      <EditorField label="作品说明"  rows={4} limit={500} value={w.description} onChange={description=>update({description})}/>
      <EditorField label="作品外链（选填）" hint="https://" type="url" limit={1200} value={w.url} onChange={url=>update({url:url.trim()})}/>
      <p>作品外链会向客户公开。视频建议选择 MP4，方便在手机上播放。</p>
      <button className="wb-danger" onClick={()=>{change({portfolio:site.portfolio.filter((_,j)=>j!==i)});edit(child('works'))}}><Trash2/>移除这件作品</button>
    </>
  }
  if(typeof panel==='object'&&'solution' in panel&&site.solutions[panel.solution]){
    const i=panel.solution,current=site.solutions[i]
    const update=(patch:Partial<Solution>)=>change({solutions:site.solutions.map((v,j)=>i===j?{...v,...patch}:v)})
    return <>
     {back('业务方案 '+(i+1),child('solutions'))}
     <EditorField label="业务名称" value={current.name} limit={60} onChange={name=>update({name})}/>
     <EditorField label="能为客户解决什么" rows={6} limit={500} value={current.description} onChange={description=>update({description})}/>
     <FileControl label="业务封面（选填）" id={current.fileId} files={files} pick={()=>pick({image:true,apply:fileId=>update({fileId})})} remove={()=>update({fileId:''})}/>
     <p>在精选作品中关联这项业务，客户可以从方案直达案例。</p>
     <button className="wb-danger" onClick={()=>{change({solutions:site.solutions.filter((_,j)=>j!==i),portfolio:site.portfolio.map(w=>w.solution===current.id?{...w,solution:''}:w)});edit(child('solutions'))}}><Trash2/>移除这项业务</button>
    </>
  }
  if(typeof panel==='object'&&'service' in panel&&site.services[panel.service]){
    const i=panel.service,s=site.services[i]
    const update=(fields:Partial<Service>)=>change({services:site.services.map((v,j)=>j===i?{...s,...fields}:v)})
    return <>
      {back('服务 '+(i+1),child('services'))}
      <EditorField label="名称" limit={60} value={s.name} onChange={name=>update({name})}/>
      <EditorField label="服务内容" rows={5} limit={300} value={s.scope} onChange={scope=>update({scope})}/>
      <EditorField label="计价单位" limit={10} value={s.unit} onChange={unit=>update({unit})}/>
      <label className="wb-field"><span>参考报价（元）</span>
        <input type="number" min="0" step="0.01" defaultValue={s.priceCents/100} onChange={e=>update({priceCents:Math.max(0,Math.round(Number(e.target.value)*100)||0)})}/>
      </label>
      <p>{site.showPrices?'当前已开启公开报价，填 0 显示面议。':'网站报价已隐藏。'}</p>
      <button className="wb-danger" onClick={()=>{change({services:site.services.filter((_,j)=>j!==i)});edit(child('services'))}}><Trash2/>移除这项服务</button>
    </>
  }
  if(active){
    const b=active,t=b.type
    const update=(props:Partial<Block>)=>change({blocks:blocks.map(v=>v.id===b.id?{...v,...props}:v)})
    const body=t==='hero'||t==='about'||t==='contact'
    const content=t==='hero'?'headline':t==='about'?'bio':'contact'
    return <>
      {back(labels[t])}
      {b.hidden&&<button className="wb-wide" onClick={()=>update({hidden:false})}><EyeOff/>已隐藏，点击恢复展示</button>}
      <EditorField label="模块标题" value={b.title} hint={titleOf({...b,title:''},site)||'选填'} onChange={title=>update({title})}/>
      {body?<EditorField label={t==='hero'?'一句话介绍':t==='about'?'品牌介绍':'联系说明'} value={b.text||site[content]}
         rows={t==='about'?7:3} limit={t==='hero'?180:t==='contact'?400:1800}
         onChange={value=>change({[content]:value,blocks:blocks.map(v=>v.id===b.id?{...v,text:''}:v)})}/>:
        <EditorField label={t==='text'?'正文':'模块说明（选填）'} rows={t==='text'?6:2} value={b.text} limit={1800} onChange={text=>update({text})}/>}
      {t==='hero'&&<FileControl label="首屏横幅" id={site.heroId} files={files} pick={()=>pick({image:true,apply:heroId=>change({heroId})})} remove={()=>change({heroId:''})}/>}
      {t==='hero'&&<>
        <FileControl label="首屏视频（选填）" id={site.showreelId} files={files} pick={()=>pick({image:false,accept:'video',apply:showreelId=>change({showreelId})})} remove={()=>change({showreelId:''})}/>
        <p>有视频时，横幅图片作为封面。由访客点播，建议使用 MP4。</p>
      </>}
      {t==='solutions'&&<>
        <p>按甲方希望完成的项目来展示。这里只复制公开介绍，独立于协作报价。</p>
        <button className="wb-main wb-wide" disabled={site.solutions.length>=32} onClick={()=>{
         const items=introGroup().filter(v=>!site.solutions.some(s=>s.id===v.id))
         change({solutions:site.solutions.concat(items).slice(0,32)})
        }}>添加四项主营业务</button>
        <small>TVC、晚会、AI 影片、整合营销</small>
        {site.solutions.map((v,i)=><div key={v.id} className="wb-solution">
         <button className="wb-item" onClick={()=>edit({solution:i})}><span>{v.name||'未命名业务'}</span><Pencil/></button>
         <button aria-label={'上移'+v.name} disabled={!i} onClick={()=>{const a=[...site.solutions];a.splice(i-1,0,a.splice(i,1)[0]);change({solutions:a})}}><ArrowUp/></button>
         <button aria-label={'下移'+v.name} disabled={i===site.solutions.length-1} onClick={()=>{const a=[...site.solutions];a.splice(i+1,0,a.splice(i,1)[0]);change({solutions:a})}}><ArrowDown/></button>
        </div>)}
        <select aria-label="按需求添加业务" value="" disabled={site.solutions.length>=32} onChange={e=>{
         const v=publicOptions.find(s=>s.id===e.target.value)
         if(v)change({solutions:site.solutions.concat(suggestion(v))})
        }}>
          <option value="">选择更多业务方案…</option>
          {publicOptions.map(v=><option key={v.id} disabled={site.solutions.some(s=>s.id===v.id)} value={v.id}>{v.name}</option>)}
        </select>
        <button className="wb-wide" disabled={site.solutions.length>=32} onClick={()=>{change({solutions:[...site.solutions,{name:'',description:'',id:uid()}]});edit({solution:site.solutions.length})}}><Plus/>自定义业务方向</button>
      </>}
      {t==='link'&&<>
        <EditorField type="url" label="新片场主页或其他 HTTPS 链接" value={b.url} hint="https://www.xinpianchang.com/u…" limit={1200} onChange={url=>update({url:url.trim()})}/>
        <EditorField label="按钮文案" value={b.caption} hint="前往主页" limit={40} onChange={caption=>update({caption})}/>
        <p>访客点击整行可跳转外部网站。请粘贴无需登录的公开地址，移除私有令牌和跟踪参数。</p>
      </>}
      {t==='deck'&&<>
        <DocControl id={b.fileId} label="公司介绍 · PDF / PPT / PPTX" files={files} load={()=>pick({image:false,accept:'.pdf,.ppt,.pptx',apply:fileId=>update({fileId,pdfId:''})})} remove={()=>update({fileId:'',pdfId:''})}/>
        {b.fileId&&extension(files[b.fileId]?.name)!=='pdf'&&<DocControl id={b.pdfId} label="同版 PDF 预览" files={files} load={()=>pick({image:false,accept:'.pdf',apply:pdfId=>update({pdfId})})} remove={()=>update({pdfId:''})}/>}
        <p>PDF 可在线阅读。24 MB 以内的标准 PPTX 可自动生成图文简读版，完整排版请另附 PDF。旧 PPT 和大文件需配套 PDF。</p>
        <p>客户可下载原件。上传前请移除演讲备注、隐藏页、客户隐私和嵌入文件。</p>
      </>}
      {t==='media'&&<FileControl label="图片或视频" id={b.fileId} files={files} pick={()=>pick({image:false,apply:fileId=>update({fileId})})} remove={()=>update({fileId:''})}/>}
      {t==='contact'&&<>
        <EditorField label="对外邮箱" value={site.email} limit={180} type="email" onChange={email=>change({email:email.trim()})}/>
        <EditorField label="联系电话" value={site.phone} limit={60} onChange={phone=>change({phone})}/>
        <p>这里填写的联系方式会直接显示给访客。</p>
      </>}
      {t==='works'&&<>
        <label className="wb-field"><span>作品布局</span><select value={site.workLayout||'grid'} onChange={e=>change({workLayout:e.target.value as Site['workLayout']})}>
          <option value="grid">杂志网格</option><option value="reel">横滑展映 · 两件及以上</option></select></label>
        <button className="wb-wide" onClick={()=>reuse('works')}><ContactRound/>复用能力卡作品</button>
        {site.portfolio.map((w,i)=><button className="wb-item" key={i} onClick={()=>work(i)}>
          <Media id={w.fileId} fallback={w.cover} files={files}/><span>{w.title||'未命名作品'}</span><ChevronRight/></button>)}
        <button className="wb-main wb-wide" disabled={site.portfolio.length>=30} onClick={()=>{change({portfolio:[...site.portfolio,{title:''}]});work(site.portfolio.length)}}><Plus/>添加作品</button>
      </>}
      {t==='services'&&<>
        <p>这一栏适合展示单项服务。TVC、AI 影片等客户需求可在「业务方案」独立展示，无需导入个人工种。</p>
        <button className="wb-wide" onClick={()=>reuse('services')}><ContactRound/>复用能力卡服务</button>
        <label className="wb-mark"><input type="checkbox" checked={site.showPrices} onChange={e=>change({showPrices:e.target.checked})}/>在网站公开全部服务报价</label>
        {site.services.map((s,i)=><button className="wb-item" key={i} onClick={()=>service(i)}><span>{s.name||'未命名服务'}</span>{site.showPrices&&<small>{rate(s)}</small>}<ChevronRight/></button>)}
        <select aria-label="服务分类" value={category} onChange={e=>setCategory(e.target.value)}>
          {[...new Set(catalog.map(c=>c.group))].map(group=><option key={group}>{group}</option>)}
        </select>
        <select aria-label="添加标准服务" value="" disabled={site.services.length>=200} onChange={e=>{const c=catalog.find(c=>c.id===e.target.value);if(c)addService(c)}}>
          <option value="">从价目表添加服务…</option>
          {catalog.filter(c=>c.group===category).map(c=><option key={c.id} value={c.id} disabled={site.services.some(s=>s.id===c.id)}>{c.name} · ¥{c.base}/{c.unit}</option>)}
        </select>
        <button className="wb-wide" disabled={site.services.length>=200} onClick={()=>addService()}><Plus/>自定义服务</button>
      </>}
      <button className="wb-danger" onClick={()=>{change({blocks:blocks.filter(v=>v.id!==b.id)});edit('layout')}}><Trash2/>移除模块</button>
    </>
  }
  return <>
    <div className="wb-line"><strong>选择模板</strong><button onClick={()=>edit('brand')}><Palette/>网站设置</button></div>
    <div className="wb-presets">{(Object.keys(themes) as Theme[]).map(id=>
      <button key={id} aria-pressed={site.theme===id} onClick={()=>change({theme:id})}>
        <span className={'wb-mini wb-mini-'+id} style={{'--wb-color':site.accent} as CSSProperties}><i/><b/><em/>{site.theme===id&&<Check/>}</span>{themes[id]}
      </button>)}</div>
    <div className="wb-line"><strong><Layers/>页面模块</strong><small>拖动左侧手柄排序</small></div>
    <SortingList blocks={blocks} onEdit={open} onChange={blocks=>change({blocks})}/>
    <button className="wb-wide" disabled={blocks.length>=30} onClick={()=>edit('add')}><Plus/>添加模块</button>
    <p>点击画面即可编辑。未填写的方案、作品、外链和资料模块将自动略过。</p>
  </>
}

export default function WebsiteBuilder({records,notify,onProfile}:Props) {
  const [state,setState]=useState<State|null>(null)
  const [draft,setDraft]=useState<Site|null>(null)
  const [history,setHistory]=useState<Site[]>([])
  const [files,setFiles]=useState<Assets>({})
  const [profile,setProfile]=useState<Profile|null>(null)
  const [loadProfile,setLoadProfile]=useState(true)
  const [error,setError]=useState('')
  const [reload,setReload]=useState(0)
  const [panel,setPanel]=useState<Inspector>('layout')
  const [reuse,setReuse]=useState<ImportMode|null>(null)
  const [picker,pick]=useState<Picker|null>(null)
  const [phone,setPhone]=useState(false)
  const [action,setAction]=useState<'publish'|'unpublish'|'export'|null>(null)
  const [busy,setBusy]=useState(false)
  const [dirty,setDirty]=useState(false)
  const rail=useRef<HTMLElement>(null)
  const workspace=records.find(r=>r.kind==='settings')?.workspaceName||'柏策'
  useEffect(()=>{
    let live=true
    setError('')
    const api=window.filmledger
    void (async()=>{
      try{
        const result:State=await api.website('/state')
        if(!live)return
        const loaded=result.draft?{...result.draft,solutions:result.draft.solutions||[]}:blankSite(workspace)
        if(!result.draft)try{const logo=await api.website('/brand');if(logo?.id)loaded.logoId=logo.id}catch{}
        if(!live)return
        setState(result);setDraft(loaded);setHistory([]);setDirty(false);setPanel('layout')
      }catch(e){if(live)setError(explain(e))}
    })()
    void (async()=>{
      setLoadProfile(true)
      try{
        const result=await api.opc('/state')
        if(live)setProfile(result?.me||null)
      }catch{if(live)setProfile(null)}
      finally{if(live)setLoadProfile(false)}
    })()
    void (async()=>{
      try{
        const result=await api.drive('/state')
        if(live)setFiles(current=>({...Object.fromEntries((result.files||[]).map((f:Asset)=>[f.id,f])),...current}))
      }catch{/* Preview images can also load directly from their authenticated file route. */}
    })()
    return ()=>{live=false}
  },[reload])
  useEffect(()=>{
    if(!dirty)return
    const leave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    const guard=(e:MouseEvent)=>{
      const target=(e.target as HTMLElement)?.closest?.('a,button')
      if(!target||target.closest('.wb-web,dialog,.ws34-close')||!target.closest('nav,aside,.sidebar'))return
      if(!window.confirm('门户草稿还未保存。确定放弃本次编辑并离开吗？')){e.preventDefault();e.stopImmediatePropagation()}
    }
    window.addEventListener('beforeunload',leave)
    document.addEventListener('click',guard,true)
    return ()=>{window.removeEventListener('beforeunload',leave);document.removeEventListener('click',guard,true)}
  },[dirty])
  if(!draft||!state)return <div className="wb-web wb-empty">{error?<><p role="alert">{error}</p><button onClick={()=>setReload(v=>v+1)}>重新加载</button></>:'正在打开门户网站…'}</div>
  const site=draft,published=state.published,revision=state.revision
  const local=state.localOnly
  const needsSave=dirty||!state.draft
  const patch:Change=part=>{
    if(busy)return
    setHistory(old=>[...old.slice(-49),site]);setDraft({...site,...part});setDirty(true);setError('')
  }
  const edit=(next:Inspector)=>{
    setPanel(next)
    rail.current?.scrollTo(0,0)
    if(window.innerWidth<850)rail.current?.scrollIntoView({block:'start'})
  }
  const request=async(task:'save'|'publish'|'unpublish'|'export'|'preview')=>{
    if(busy)return
    setAction(null);setError('')
    if(task!=='save'&&task!=='unpublish'){
      const invalid=validate(site)
      if(invalid){setError(invalid);notify(invalid);return}
    }
    let targetRevision=revision
    let tab:Window|null=null
    if(task==='preview'){
      tab=window.open('about:blank','_blank')
      if(tab)tab.opener=null
      else{setError('浏览器拦截了预览，请允许本站打开新窗口后重试。');return}
    }
    setBusy(true)
    try{
      if(task==='unpublish'){
        const result:State=await window.filmledger.website('/unpublish',{revision})
        setState(result);notify('已撤回线上网站，草稿已保留')
        return
      }
      if(task==='publish'||task==='save'||needsSave){
        const result:State=await window.filmledger.website(task==='publish'?'/publish':'/save',{revision,draft:site})
        targetRevision=result.revision
        setState(result);setDraft(result.draft||site);setDirty(false)
      }
      if(task==='preview'&&tab)tab.location.replace('/ledger/api/website/preview?revision='+targetRevision)
      if(task==='export'){
        const a=document.createElement('a')
        a.href='/ledger/api/website/export?revision='+targetRevision;a.download='';a.target='_blank';a.rel='noopener'
        document.body.appendChild(a);a.click();a.remove()
      }
      if(task==='save'||task==='publish')notify(task==='save'?'门户草稿已保存':local?'已在本机发布':'网站已发布')
    }catch(e){
      tab?.close()
      setError(explain(e));notify(explain(e))
    }finally{setBusy(false)}
  }
  const copy=async(url:string)=>{
    const value=new URL(url,(window as any).BAICE_PUBLIC_ORIGIN || window.location.origin).href
    try{await navigator.clipboard.writeText(value);notify(local?'已复制本机链接':'网站链接已复制')}
    catch{window.prompt('请手动复制网站地址',value)}
  }
  const panelKey=typeof panel==='string'?panel:JSON.stringify(panel)
  const hasServices=isVisible(site,'services')&&site.services.length>0
  return <div className="wb-web">
    <div className="wb-top">
      <div className="wb-title"><h2>门户网站</h2><span aria-live="polite">{busy?'处理中…':dirty?'未保存':state.draft?'草稿已保存':'新草稿'}</span></div>
      <div className="wb-actions">
        <button disabled={busy||loadProfile} onClick={()=>setReuse('profile')}><ContactRound/>复用能力卡</button>
        <button disabled={busy||!needsSave} onClick={()=>request('save')}><Save/>保存草稿</button>
        <button disabled={busy} onClick={()=>request('preview')} title="保存并预览客户看到的网站"><ExternalLink/>预览</button>
        <button disabled={busy} onClick={()=>setAction('export')}><Download/>导出网站</button>
        <button disabled={busy} className="wb-main" onClick={()=>setAction('publish')}><Globe2/>{published?'更新发布':'发布网站'}</button>
      </div>
    </div>
    {published?<div className="wb-status">
      <BadgeCheck/><strong>{local?'已在本机发布':'已发布'}</strong>
      <span>{local?'此链接仅供本机查看，发给客户请导出网站。':new Date(published.publishedAt).toLocaleString('zh-CN')}</span>
      <a href={published.url} target="_blank" rel="noopener noreferrer">查看网站<ArrowUpRight/></a>
      <button onClick={()=>copy(published.url)}><Copy/>{local?'复制本机链接':'复制链接'}</button>
      <button disabled={busy} onClick={()=>setAction('unpublish')}>撤回发布</button>
    </div>:local&&<div className="wb-local">当前为本机工作台。发布后可本机查看，导出的完整网站包可发给客户或部署到公网。</div>}
    {error&&<div className="wb-alert" role="alert">{error}
      <button onClick={()=>{if(!dirty||window.confirm('重新加载会舍弃本页未保存的修改，确定继续？'))setReload(n=>n+1)}}>重新加载草稿</button></div>}
    <div className="wb-layout" inert={busy}>
      <aside ref={rail} className="wb-rail">
        <InspectorPanel key={panelKey} panel={panel} site={site} change={patch} files={files} edit={edit} pick={pick} reuse={setReuse}/>
      </aside>
      <div className="wb-stage">
        <div className="wb-tools">
          <button disabled={!history.length} onClick={()=>{setDraft(history[history.length-1]);setHistory(history.slice(0,-1));setDirty(true);setError('');edit('layout')}} title="撤销上一次修改"><RotateCcw/>撤销</button>
          <div><button aria-label="电脑视图" aria-pressed={!phone} onClick={()=>setPhone(false)}><Monitor/></button><button aria-label="手机视图" aria-pressed={phone} onClick={()=>setPhone(true)}><Smartphone/></button></div>
          <span>点击模块编辑</span>
        </div>
        <div className="wb-paper-wrap"><Canvas site={site} phone={phone} files={files} edit={edit}/></div>
      </div>
    </div>
    {picker&&<DrivePicker records={records} accept={picker.accept||(picker.image?'image':'image,video')} notify={notify} onClose={()=>pick(null)} onPick={(file:Asset)=>{
      if(file.private){notify('请选择可公开的素材');return}
      if(picker.accept?.startsWith('.')){
        if(!picker.accept.split(',').includes('.'+extension(file.name))){notify('请选择 PDF 或 PowerPoint');return}
      }else if(picker.accept==='video'){
        if(!file.mime.startsWith('video/')){notify('请选择视频');return}
      }else if(!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.mime)&&(picker.image||!/^video\/(mp4|quicktime|webm)$/.test(file.mime))){
        notify(picker.image?'请选择 JPG、PNG、WebP、GIF 或 AVIF 图片':'请选择网页图片或 MP4、WebM、MOV 视频');return
      }
      setFiles(old=>({...old,[file.id]:file}));picker.apply(file.id);pick(null)
    }}/>}
    {reuse&&(profile?<Reuse profile={profile} mode={reuse} site={site} onClose={()=>setReuse(null)} onApply={items=>{patch(items);setReuse(null);notify('已复制到门户草稿，发布前请检查展示内容')}}/>:
      <Modal title="复用个人能力卡" onClose={()=>setReuse(null)}>
        <p>{loadProfile?'正在读取能力卡…':'暂未读取到个人能力卡。可先在个人主页完善资料，也可以直接编辑网站和选用云盘素材。'}</p>
        <div className="wb-actions"><button onClick={()=>setReuse(null)}>继续编辑</button>
          <button className="wb-main" onClick={()=>{if(!dirty||confirm('尚有未保存的修改。确定离开编辑器？'))onProfile()}}>前往个人主页</button></div>
      </Modal>)}
    {action&&<Modal title={action==='publish'?published?'更新已发布的网站':'发布网站':action==='unpublish'?'撤回网站':'导出完整网站'} onClose={()=>setAction(null)}>
      {action==='unpublish'?<p>原链接将失效，草稿会保留。已导出的网站包无法撤回。</p>:<>
        <p>{action==='export'?'保存草稿并下载 ZIP。解压后打开 index.html 即可查看，发送时请保留整个压缩包。':local?'当前链接只在本机可用。要让客户通过公网链接访问，请将导出的网站部署到公开域名。':'任何拿到链接的人都能查看公开内容。更新发布会替换原页面。'}</p>
        <div className="wb-review"><strong>{site.name||'未填写网站名称'}</strong>
          <span>{isVisible(site,'solutions')?site.solutions.length:0} 项业务方案 · {isVisible(site,'works')?site.portfolio.length:0} 件作品 · {hasServices?site.services.length:0} 项服务 · {site.showPrices&&hasServices?'公开服务报价':'不显示报价'}</span>
          {site.blocks.filter(b=>!b.hidden&&((b.type==='deck'&&b.fileId)||(b.type==='link'&&b.url))).map(b=><span key={b.id}>{b.type==='link'?'外部链接 · '+b.url:'开放下载 · '+(files[b.fileId!]?.name||'公司介绍')+(b.pdfId?' 和同版 PDF':'')}</span>)}
          {isVisible(site,'contact')&&<span>{[site.email,site.phone,site.contact].filter(Boolean).join(' · ')}</span>}
        </div>
        <p>可见模块中的文字、链接和所选云盘素材将一并对外提供。请确认已获授权，且不含客户隐私或内部信息。</p>
      </>}
      <div className="wb-actions"><button onClick={()=>setAction(null)}>取消</button>
        <button className={action==='unpublish'?'wb-danger':'wb-main'} onClick={()=>request(action)}>{action==='publish'?'确认发布':action==='export'?'下载 ZIP':'确认撤回'}</button>
      </div>
    </Modal>}
  </div>
}
