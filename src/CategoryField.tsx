import React,{useState,useId} from 'react';
import {Search,X} from 'lucide-react';
import {categories,categoryGroups,categoryById} from '../lib/categories.mjs';

type Props={value?:string;initial?:string;name?:string;label?:string;placeholder?:string;onChange?:(id:string)=>void;required?:boolean;disabled?:boolean;compact?:boolean;className?:string};
const normalize=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[\s·_—-]+/g,'');
const available=categories.map(row=>({...row,match:normalize([row.name,row.group,...row.keywords].join(' '))}));
export default function CategoryField({value,initial='',name='categoryId',label='项目类别',placeholder,required=false,disabled=false,compact=false,onChange,className=''}:Props){
 const [local,setLocal]=useState(initial);
 const [search,setSearch]=useState(false);
 const [keyword,setKeyword]=useState('');
 const current=value??local;
 const active=categoryById(current);
 const needle=normalize(keyword);
 const choices=needle?available.filter(row=>row.match.includes(needle)):available;
 const selectId=useId();
 function apply(id:string){
  setKeyword('');setSearch(false);setLocal(id);onChange?.(id);
 }
 return <div className={'ct-field '+(compact?'ct-compact ':'')+className}>
   {!compact&&label&&<label htmlFor={selectId}>{label}{required?' *':''}</label>}
   {search&&<input type="search" aria-label="搜索项目类别" value={keyword} autoFocus placeholder="搜 TVC、年会、抖音、AI…" maxLength={60} onChange={e=>setKeyword(e.currentTarget.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(choices.length===1)apply(choices[0].id)}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setSearch(false);setKeyword('')}}}/>}
   <div className="ct-choice">
    <select id={selectId} aria-label={label||'项目类别'} name={name} disabled={disabled} value={current} required={required} onChange={e=>apply(e.target.value)}>
     <option value="">{placeholder??(compact?'全部类别':'请选择项目类别')}</option>
     {active&&needle&&!choices.some(c=>c.id===active.id)&&<option value={active.id}>{active.name}（当前）</option>}
     {categoryGroups.map(group=>{
      const options=choices.filter(row=>row.group===group);
      return options.length?<optgroup key={group} label={group}>{options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</optgroup>:null;
     })}
    </select>
    {!compact&&!disabled&&<button type="button" className="ct-toggle" aria-label={search?'关闭类别搜索':'搜索项目类别'} title={search?'关闭搜索':'搜索类别'} aria-pressed={search} onClick={()=>{setKeyword('');setSearch(!search)}}>{search?<X size={16}/>:<Search size={16}/>}</button>}
   </div>
   {search&&needle&&<div className="ct-results"><small aria-live="polite">{choices.length?'找到 '+choices.length+' 项，点选或展开列表':'暂无匹配，可换个关键词或选择其他广告需求'}</small>{choices.slice(0,5).map(row=><button type="button" key={row.id} onClick={()=>apply(row.id)}>{row.name}</button>)}</div>}
 </div>
}
