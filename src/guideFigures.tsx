import {ArrowRight, ZoomIn, X, MousePointerClick} from 'lucide-react';
import {useRef} from 'react';
import core from '../cloud/public/guide/core.json';
import details from '../cloud/public/guide/details.json';
import {pages,type Topic} from './guideContent';

type Point={x:number;y:number;label:string;caption:string};
const shots:Record<string,Point>={...core,...details};
const aliases:Record<string,string>={intelligence:'cost',setup:'settings',verify:'qcc',budget:'cost',cost:'',quote:'won'};
export const guideRoot='/ledger/guide/';
export function pathFor(t:Topic){
 if(t.id==='mobile')return ['鸿蒙、iOS 和 Android','总览'];
 return [...(t.page==='website'?['公司与设置']:[]),pages[t.page],...(t.path?.split(' → ')||[])];
}

// Tips are placed in image coordinates, so the arrow remains anchored when zoomed or printed.
function Frame({shot,title}:{shot:string;title:string}){
 const {x,y,label}=shots[shot];
 const dx=shot==='qcc'?0:14,dy=shot==='qcc'?10:22;
 return <div className="gm-frame">
  <img src={guideRoot+shot+'.png'} alt={title+'，箭头指向「'+label+'」'}/>
  <span className="gm-pointer" style={{left:x+'%',top:y+'%',transform:'translate('+(x<50?dx:-100-dx)+'%,'+(y<50?dy:-100-dy)+'%)'}} aria-hidden="true">
   <svg viewBox="0 0 100 100" style={{transform:'scale('+(x<50?-1:1)+', '+(y<50?-1:1)+')'}}>
    <path d="M4 9Q60 5 87 76M56 66L91 86L96 46" stroke="#fff" strokeWidth="15" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
    <path d="M4 9Q60 5 87 76M56 66L91 86L96 46" stroke="#e34f20" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
   </svg>
  </span>
 </div>;
}

const routes:Record<string,string[]> = {
 services:['选择豆包或企查查','查看可用授权','选定服务来源'],
 clients:['线索','商机跟进','客户档案'],
 procure:['采购需求','供应商报价','确认采购'],
 delivery:['提交交付物','核对版本','记录验收结果'],
 screen:['设项目简称','检查公开范围','复制大屏链接'],
 addons:['客户提出增项','确认增项报价','核对合同变更'],
 profile:['编辑能力卡','填写计价单位','发布报价'],
 send:['选择伙伴','约定工作与费用','对方确认接单'],
 receive:['收到委托','确认交付要求','提交成果'],
 cost:['对照服务报价','核算数量和天数','核对项目成本'],
 claim:['开放 20%','首位认领 11%','还可认领 9%'],
 remit:['实际银行转账','付款方登记','收款方确认'],
 posting:['核对发票抬头','选择本方合作方','检查本方凭证'],
 settle:['检查未结事项','核对收支','确认各方结算'],
 drive:['选择工作文件','设定分享范围','使用后撤回'],
 driveRefs:['查找引用','解除关联','确认永久删除'],
 external:['创建填报链接','对方提交票据','审核后入账'],
 teamPay:['区分雇佣与劳务','核对税费','登记付款'],
 assets:['购入设备','登记原值和年限','每月核对折旧'],
 portalTax:['核对所属地区','打开电子税务局','核对申报结果'],
 member:['登录个人账号','看分配的项目','更新获准的排期'],
 filmledger:['选择完整备份','核对项目与附件','确认导入'],
 migrate:['选择搬迁范围','检查新工作台','确认切换']
};

export function GuideIllustration({topic,print=false,variant}:{topic:Topic;print?:boolean;variant?:string}){
 const modal=useRef<HTMLDialogElement>(null);
 const shot=variant??aliases[topic.id]??topic.id;
 const point=shots[shot];
 if(!point){
  const flow=routes[topic.id]??topic.steps.slice(0,3).map(step=>step[0]);
  return <div className="gm-flow" aria-label="操作顺序">{flow.map((step,i)=>
   <div key={step}><span>{step}</span>{i!==flow.length-1&&<ArrowRight aria-hidden="true" size={19}/>}</div>)}</div>;
 }
 const frame=<Frame shot={shot} title={topic.name}/>;
 return <figure className="gm-example">
  {print?frame:<button type="button" className="gm-enlarge" aria-label={'放大示例图 · '+point.label} onClick={()=>{
   const dialog=modal.current;
   if(!dialog)return;
   dialog.showModal();
   const area=dialog.querySelector('section');
   if(area)area.scrollLeft=area.scrollWidth*point.x/100-area.clientWidth/2;
  }}>{frame}<ZoomIn size={18}/></button>}
  <figcaption><MousePointerClick size={17} aria-hidden="true"/><strong>{point.label}</strong><span>{point.caption}</span></figcaption>
  {!print&&<dialog className="gm-dialog" ref={modal} aria-label={point.label+'操作示例'} onClick={e=>{if(e.target===modal.current)modal.current.close()}}>
   <div><strong>{point.label}</strong><button type="button" aria-label="关闭示例图" onClick={()=>modal.current?.close()}><X size={20}/></button></div>
   <section>{frame}</section><p>{point.caption}</p>
  </dialog>}
 </figure>;
}
