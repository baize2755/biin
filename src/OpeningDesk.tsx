import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,Cloud,FileSpreadsheet,Plus,Trash2,TriangleAlert} from 'lucide-react';
import {ACCOUNTS,addMonth,monthEnd,money,cents,openingBalance} from '../lib/ledger.mjs';
import {openingGroups,detailedAccounts,incomeAccounts,openingTotals,
  validOpeningMonth,validateOpening,openingBlocked,defaultCredit} from '../lib/opening.mjs';
import {DrivePicker} from './Drive';


type Row=Record<string,any>;
type SourceFile=File|{id:string;name:string;mime?:string;size?:number};
type Props={
  records:Row[];settings:Row;notify:(s:string)=>void;
  mutate:(ops:Row[],reason?:string)=>Promise<boolean>;
  canWrite:boolean;aiReady?:boolean;
  recognize?:(file:SourceFile,allowAI?:boolean)=>Promise<Row>;
  onOpen?:(kind:string,seed?:Row)=>void;
  onMonthChange?:(month:string)=>void;
};
const accountNames:Record<string,string>={...ACCOUNTS,'2221i':'增值税留抵'};
const groups=openingGroups as [string,string[]][];
const defaultLines=()=>[{account:'1002'},{account:'4001'}];
const hasValue=(v:any)=>v!==''&&v!==undefined&&v!==null;
const accept='.xlsx,.csv,.png,.webp,.jpg,.jpeg';
const asText=(v:unknown)=>String(v??'');
function exactId(records:Row[],name:string) {
  const matches=records.filter(r=>name&&name.trim()===r.name?.trim());
  return matches.length===1?matches[0].id:'';
}
function cleanLine(l:Row) {
  return {account:l.account,debit:l.debit??'',credit:l.credit??'',contactId:l.contactId||'',projectId:l.projectId||''};
}
function summary(lines:Row[],month:string,yearToDate:Row) {
  const totals=openingTotals(lines);
  const net=incomeAccounts.reduce((s,a)=>s+cents(yearToDate[a])*(a==='6001'?1:-1),0);
  return {totals,net,asOf:validOpeningMonth(month)?monthEnd(addMonth(month,-1)):'—'};
}
export default function OpeningDesk(props:Props){
  const saved=props.records.find(r=>r.kind==='opening');
  const blocked=openingBlocked(props.records);
  if(!saved&&(blocked||!props.canWrite))return <section className="opdesk op-locked">
    <h2>旧账启用</h2>
    <p>{blocked?'当前账套已有业务、税算或月结。为避免重复记账，不再接受期初导入。历史账套请在未录入财务业务的新工作台启用。':'只有拥有财务写入权限的成员才能设置期初余额。'}</p>
  </section>;
  return <OpeningForm key={(JSON.stringify(saved)||'new')+String(blocked)} {...props} saved={saved} blocked={blocked}/>;
}
function OpeningForm({records,settings,notify,mutate,canWrite,aiReady,recognize,onMonthChange,onOpen,blocked,saved}:Props&{saved?:Row;blocked:boolean}){
  const file=useRef<HTMLInputElement>(null);
  const [editable,edit]=useState(!saved);
  const [month,setMonth]=useState<string>(saved?.month||settings.startDate?.slice(0,7)||'');
  const [lines,setLines]=useState<Row[]>(()=>saved?.lines||defaultLines());
  const [ytd,setYtd]=useState<Row>(saved?.ytd||{});
  const [adjustment,setAdjustment]=useState<string>(saved?.adjustment||'');
  const [source,setSource]=useState<string>(saved?.source||'');
  const [reason,setReason]=useState('');
  const [check,setCheck]=useState(false);
  const [local,setLocal]=useState(false);
  const [active,setActive]=useState<boolean|undefined>(undefined);
  const configured=active??!!aiReady;
  const allowAI=configured&&!local;
  const version=useRef(0);
  const reading=useRef(false);
  useEffect(()=>{
    const changed=(event:Event)=>{
      setActive((event as CustomEvent).detail===true);
      if(reading.current){
        reading.current=false;
        version.current++;
        setBusy(false);setMessage('豆包配置已更新，请重新选择报表。');
      }
    };
    window.addEventListener('baice-ai-changed',changed);
    return ()=>{version.current++;window.removeEventListener('baice-ai-changed',changed)};
  },[]);
  const [busy,setBusy]=useState(false);
  const [pick,setPick]=useState(false);
  const [pending,setPending]=useState<Row|null>(null);
  const [message,setMessage]=useState('');
  const [warnings,setWarnings]=useState<string[]>([]);
  const [sourcePeriod,setSourcePeriod]=useState('');
  const contacts=records.filter(r=>r.kind==='contact');
  const projects=records.filter(r=>r.kind==='project');
  const midYear=!month.endsWith('-01');
  const {totals,net,asOf}=summary(lines,month,ytd);
  const start={...settings,id:'settings',kind:'settings',startDate:month+'-01'};
  const draft={kind:'opening',id:'opening',month,lines:lines.map(cleanLine),ytd:midYear?ytd:{},
    adjustment:midYear?adjustment:'',confirmed:true,source:source.trim()};
  const dataset=[...records.filter(r=>!['settings','opening'].includes(r.kind)),start,draft];
  const errors=validateOpening(draft,dataset);
  if(sourcePeriod&&sourcePeriod!==month)errors.push('报表对应 '+sourcePeriod+' 启用。请还原启用月或清空草稿后重新录入。');
  if(midYear===false&&Object.values(ytd).some(v=>cents(v)))errors.push('请移除上一年度损益，或选择对应的年中启用月。');
  if(saved&&!reason.trim())errors.push('请填写更正原因。');
  const preview=errors.length?null:openingBalance(dataset,month);
  const enabled=canWrite&&!blocked&&editable;
  const resetCheck=()=>{setCheck(false);setMessage('')};
  const update=(i:number,patch:Row)=>{setLines(lines.map((l,n)=>i===n?{...l,...patch}:l));resetCheck()};
  const add=(account:string)=>{if(lines.length>=1000)return notify('最多 1,000 行');setLines([...lines,{account}]);resetCheck()};
  async function read(f:SourceFile){
    if(!recognize||busy||reading.current||!enabled)return;
    setPick(false);resetCheck();
    const image=/\.(jpe?g|png|webp)$/i.test(f.name);
    if(!image&&!/\.(xlsx|csv)$/i.test(f.name))return setMessage('请选择 XLSX、CSV 或支持的报表图片。');
    if(f.size!==undefined&&(!f.size||f.size>8*1024*1024))return setMessage('文件须大于 0 且不超过 8 MB。');
    if(image&&!allowAI)return setMessage(configured?'仅本地模式支持 XLSX 和 CSV，报表图片请切回豆包识别。':'识别报表图片需先连接豆包，也可用 XLSX 或 CSV 本地读取。');
    const id=++version.current;
    reading.current=true;
    setBusy(true);setPending(null);
    try{
      const result=await recognize(f,image&&allowAI);
      if(id!==version.current)return;
      if(!Array.isArray(result.lines)||result.lines.length>1000)throw Error('报表明细无效或超过 1,000 行，请先核对原表。');
      if(!result.lines.length&&!Object.keys(result.ytd||{}).length)throw Error('未识别到可带入的余额或损益，请核对报表类型。');
      if(result.month&&!validOpeningMonth(result.month))throw Error('报表期间无效，请检查报表日期。');
      if(result.month?.endsWith('-01')&&Object.values(result.ytd||{}).some(v=>cents(v)))throw Error('1 月启用不能导入上年累计损益，请先核实报表期间。');
      if(Object.keys(result.ytd||{}).some(a=>!incomeAccounts.includes(a)))throw Error('报表含未支持的损益科目，请按原表手动核对录入。');
      setPending({...result,filename:f.name});
    }catch(e:any){if(id===version.current)setMessage(e.message||'读取失败，请检查报表格式。')}
    finally{if(id===version.current){reading.current=false;setBusy(false)}}
  }
  function useResult(r:Row){
    const changeMonth=r.month&&r.month!==month;
    if(changeMonth)setMonth(r.month);
    if(r.month)setSourcePeriod(r.month);
    if(r.lines.length)setLines(r.lines.map((l:Row)=>({
      account:asText(l.account),label:asText(l.label),debit:asText(l.debit),credit:asText(l.credit),
      contactId:exactId(contacts,l.contactName),projectId:exactId(projects,l.projectName),
      contactName:asText(l.contactName),projectName:asText(l.projectName)
    })));
    if(r.ytd&&Object.keys(r.ytd).length)setYtd(r.ytd);
    else if(r.month?.endsWith('-01'))setYtd({});
    if(changeMonth)setAdjustment('');
    setWarnings([...warnings,...(r.warnings||[]).map(asText)]);
    setSource([source,r.filename].filter(Boolean).join('、').slice(0,300));
    setPending(null);resetCheck();
  }
  async function save(){
    if(!enabled||!check||busy||pending||errors.length)return;
    setBusy(true);
    try{
      if(await mutate([{action:'save',record:start},{action:'save',record:draft}],saved?reason.trim():'核对原报表，启用历史余额')){
        edit(false);setCheck(false);onMonthChange?.(month);notify('期初已启用，余额与本年累计已分别衔接。');
      }else setMessage('期初未写入，请检查保存提示后重试。');
    }finally{setBusy(false)}
  }
  const mismatch=pending?.month&&pending.month!==month&&(
    lines.some(l=>hasValue(l.debit)||hasValue(l.credit))||Object.values(ytd).some(hasValue)||hasValue(adjustment));
  return <section className="opdesk">
    <div className="op-top"><div><h2>{saved?'期初余额':'旧账启用'}</h2>
      <p>{saved?'账套已于 '+saved.month+' 月启用。'+(blocked?'已有财务业务，原始期初已锁定。':'首次记账或税算前可注明原因更正。'):'已有财务报表？把上月末余额接到新账。新公司从零记账可跳过。'}</p></div>
      {saved&&!blocked&&canWrite&&<button type="button" disabled={busy} onClick={()=>{if(editable){setMonth(saved.month);setLines(saved.lines);setYtd(saved.ytd);setAdjustment(saved.adjustment||'');setSource(saved.source||'');setReason('');setWarnings([]);setPending(null);setSourcePeriod('');resetCheck()}edit(!editable)}}>{editable?'取消更正':'更正期初'}</button>}
    </div>
    <fieldset disabled={!enabled||busy}>
      <div className="op-top op-date"><label>启用月份 <input type="month" min="2000-01" max="2099-12" value={month} onChange={e=>{setMonth(e.target.value);resetCheck()}}/></label>
        <p>请用 <b>{asOf}</b> 结账后的余额，金额单位为元。</p></div>
      {enabled&&recognize&&<div className="op-import">
        <div className="op-actions">
          <button type="button" onClick={()=>file.current?.click()}><FileSpreadsheet size={16}/>{busy?'处理中…':'上传财务报表'}</button>
          <button type="button" onClick={()=>setPick(true)}><Cloud size={16}/>从私密云盘选择</button>
          <input ref={file} type="file" hidden accept={accept} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/>
        </div>
        <p>XLSX、CSV 在工作台内解析。上传的原件存入私密云盘，单份不超过 8 MB。余额表与利润表可分开读取。</p>
        {configured?<div className="op-mode">
          <small>{allowAI?'选择报表图片后自动发送给豆包识别，先预览再核对。':'仅在本地读取表格，图片不发送给豆包。'}</small>
          <button type="button" onClick={()=>{setLocal(!local);resetCheck()}}>{allowAI?'仅本地':'切回豆包识别'}</button>
        </div>:<small>连接豆包后，选择 JPG、PNG 或 WebP 图片即可自动识别。</small>}
        {reading.current&&<p role="status">正在读取报表，请稍候…</p>}
        {pending&&<div className="op-preview">
          <strong>{pending.filename}</strong><p>{pending.month?'建议启用月 '+pending.month:'未读取到期间，请手动核实启用月'} · {pending.lines.length} 行余额 · {Object.keys(pending.ytd||{}).length} 项损益</p>
          <p>{pending.lines.length?'替换下方余额明细。':''}{Object.keys(pending.ytd||{}).length?'替换下方累计损益。':''}其余内容保留，核对完成前不写入账套。</p>
          {(pending.warnings||[]).map((w:string,i:number)=><p key={i}>{asText(w)}</p>)}
          {mismatch&&<p className="op-danger">与已填数据的期间不一致。请核对原报表或清空表格后重新读取。</p>}
          <div className="op-actions">
            <button type="button" disabled={!!mismatch} onClick={()=>useResult(pending)}>带入下方核对</button>
            <button type="button" onClick={()=>setPending(null)}>放弃本次识别</button>
          </div>
        </div>}
        {!!warnings.length&&<div className="op-notice">{[...new Set(warnings)].map((w,i)=><p key={i}>{w}</p>)}</div>}
      </div>}
      <div className="op-top op-block"><h3>科目余额</h3>
        {enabled&&onOpen&&<div className="op-actions"><button type="button" onClick={()=>onOpen('contact')}>新增往来对象</button>
          <button type="button" onClick={()=>onOpen('project')}>新增项目</button></div>}</div>
      <p>往来款逐个对象登记，在制成本逐个项目登记。未分配利润填原表含本年净利润的余额，亏损填借方。</p>
      <div className="op-lines">
        <div className="op-grid op-head"><span>科目</span><span>往来 / 项目</span><span>借方（元）</span><span>贷方（元）</span></div>
        {lines.map((l,i)=>{
          const a=l.account,details=detailedAccounts.includes(a),needsProject=a==='1405';
          return <div className="op-grid" key={i}>
            <div>
              <select aria-label={'第'+(i+1)+'行科目'} value={a} onChange={e=>update(i,{account:e.target.value,contactId:'',projectId:''})}>
                <option value="">选择科目</option>
                {groups.map(([g,codes])=><optgroup key={g} label={g}>{codes.map(id=><option key={id} value={id}>{id} {accountNames[id]}</option>)}</optgroup>)}
              </select>
              {l.label&&<small>原表 · {l.label}</small>}
            </div>
            <div className="op-detail">
              {details&&<select aria-label={'第'+(i+1)+'行往来对象'} value={l.contactId||''} onChange={e=>update(i,{contactId:e.target.value})}>
                <option value="">选择往来对象</option>{contacts.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>}
              {(needsProject||details)&&<select aria-label={'第'+(i+1)+'行项目'} value={l.projectId||''} onChange={e=>update(i,{projectId:e.target.value})}>
                <option value="">{needsProject?'选择在制项目':'项目（可选）'}</option>{projects.map(r=><option key={r.id} value={r.id}>{r.name} · {r.code}</option>)}</select>}
              {(!details&&!needsProject)&&<small>{a==='2221i'?'上期可结转留抵':a==='1601'?'原值，不填净值':'—'}</small>}
              {(l.contactName||l.projectName)&&<small>原表 · {[l.contactName,l.projectName].filter(Boolean).join(' / ')}</small>}
            </div>
            {(['debit','credit'] as const).map((key,k)=><label className="op-money" key={key}><span>{k?'贷方':'借方'}</span>
              <input aria-label={'第'+(i+1)+'行'+(k?'贷方':'借方')} inputMode="decimal" placeholder={a&&defaultCredit(a)===Boolean(k)?"0.00":"—"} maxLength={16}
                value={l[key]??''} onChange={e=>update(i,{[key]:e.target.value})}/></label>)}
            {enabled&&<button type="button" className="op-remove" aria-label={'移除第'+(i+1)+'行'} onClick={()=>{setLines(lines.filter((_,n)=>i!==n));resetCheck()}}><Trash2 size={15}/></button>}
          </div>
        })}
      </div>
      {enabled&&<div className="op-actions op-add">{[['','科目'],['1122','应收'],['2202','应付'],['1405','在制成本'],['4104','未分配利润']].map(([a,name])=>
        <button type="button" onClick={()=>add(a)} key={a}><Plus size={14}/>{name}</button>)}</div>}
      <div className={'op-total'+(totals.diff?' warn':'')} aria-live="polite">
        <span>借方合计 <b>{money(totals.debit)}</b></span><span>贷方合计 <b>{money(totals.credit)}</b></span>
        <strong>{totals.diff?(totals.diff>0?'贷方少 ':'借方少 ')+money(Math.abs(totals.diff)):'借贷平衡'}</strong>
      </div>
      {(midYear||Object.values(ytd).some(v=>cents(v)))&&<>
        <div className="op-top op-block"><h3>本年累计损益</h3>{enabled&&<button type="button" onClick={()=>{
          setYtd(midYear?Object.fromEntries(incomeAccounts.map(a=>[a,hasValue(ytd[a])?ytd[a]:'0'])):{});resetCheck()
        }}>{midYear?'空项补 0':'移除上年损益'}</button>}</div>
        <p>填本年 1 月至上月累计，收入与费用按原表符号填写，冲减填负数。不会重复计入当月。</p>
        {midYear&&<div className="op-ytd">{incomeAccounts.map(a=><label key={a}>{accountNames[a]}
          <input inputMode="decimal" maxLength={16} placeholder="请核实" value={ytd[a]??''} onChange={e=>{setYtd({...ytd,[a]:e.target.value});resetCheck()}}/></label>)}
          <label>累计纳税调整（可选）<input inputMode="decimal" maxLength={16} value={adjustment} placeholder="0.00" onChange={e=>{setAdjustment(e.target.value);resetCheck()}}/></label>
        </div>}
        {midYear&&<p>启用前本年累计净利润 <b>¥ {money(net)}</b></p>}
      </>}
      <div className="op-text">
        <label>来源说明（可选）<input maxLength={300} placeholder="例如 10 月代账交接表" value={source} onChange={e=>{setSource(e.target.value);resetCheck()}}/></label>
        {saved&&enabled&&<label>更正原因<input maxLength={240} placeholder="说明原表的哪一项有变动" value={reason} onChange={e=>{setReason(e.target.value);resetCheck()}}/></label>}
      </div>
    </fieldset>
    {enabled&&<>
      <p>仅支持列表内科目。固定资产仅结转原值与折旧余额，后续折旧需按原卡片手工调整。历史工资扣缴、预缴税款和季度明细需另行核对。缺少科目余额表或明细时，请先向原代账人员索取，勿用其他科目凑平。</p>
      {errors.length>0?<div className="op-notice" role="status">
        <strong><TriangleAlert size={15}/> 还需核对 {errors.length} 项</strong>
        {errors.slice(0,5).map((s:string,i:number)=><p key={i}>{s}</p>)}
        {errors.length>5&&<details><summary>查看其余事项</summary>{errors.slice(5).map((s:string,i:number)=><p key={i}>{s}</p>)}</details>}
      </div>:preview&&<div className="op-pass">
        <strong><CheckCircle2 size={16}/> 期初试算平衡</strong>
        <p>资产 {money(preview.assets)} 元　负债 {money(preview.liabilities)} 元　所有者权益 {money(preview.equity)} 元</p>
      </div>}
      {message&&<p role="alert" className="op-danger">{message}</p>}
      <label className="op-check"><input type="checkbox" checked={check} disabled={busy||!!errors.length||!!pending} onChange={e=>setCheck(e.target.checked)}/>
        我已核对公司、期间、明细与原表合计。{month} 月 1 日开始记账，首次录入财务业务后将锁定期初。</label>
      <div className="op-actions">
        <button type="button" className="op-action" disabled={busy||!check||!!pending||!!errors.length} onClick={save}>{saved?'确认更正期初':'确认启用台账'}</button>
        <button type="button" disabled={busy} onClick={()=>{
          if(!window.confirm('清空当前未保存的期初草稿？已启用的账套不会受到影响。'))return;
          setLines(defaultLines());setYtd({});setSource('');setReason('');setAdjustment('');setWarnings([]);setPending(null);setSourcePeriod('');resetCheck()
        }}>清空草稿</button>
      </div>
    </>}
    {enabled&&pick&&<DrivePicker privateOnly records={records} accept={accept} notify={notify} onPick={(f:any)=>read(f)} onClose={()=>setPick(false)}/>}
  </section>
}
