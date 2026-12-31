import {ArrowUpRight,Building2,SlidersHorizontal,HardDrive,PanelsTopLeft} from 'lucide-react';
const entries=[
 {id:'public',name:'品牌与门户',hint:'企业 Logo、对外网站',icon:PanelsTopLeft,network:true},
 {id:'services',name:'智能与服务',hint:'豆包、企查查、服务点与订单',icon:SlidersHorizontal,network:true},
 {id:'finance',name:'公司与税务',hint:'公司资料、期初与税务提醒',icon:Building2,network:false},
 {id:'maintenance',name:'数据与升级',hint:'版本、备份与操作记录',icon:HardDrive,network:false}
];
export function SettingsIndex({connected,company}:{connected:boolean;company:string}){
 return <nav className="settings-nav" aria-label="设置分类">
  <strong>{company||'当前工作室'}</strong>
  <div>{entries.filter(v=>connected||!v.network).map(({id,name,hint,icon:Icon})=>
   <button key={id} type="button" aria-controls={'ws-'+id} onClick={()=>{
    const target=document.getElementById('ws-'+id);
    if(target){target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'})}
   }}><Icon size={19}/><span><b>{name}</b><small>{hint}</small></span><ArrowUpRight size={15}/></button>)}</div>
 </nav>
}
