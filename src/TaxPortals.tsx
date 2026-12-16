import {ArrowUpRight,ChevronRight,Landmark,MapPin,UserRound} from 'lucide-react';
import {taxRegions,parseTaxCity,formatTaxCity} from '../lib/tax-regions.mjs';
import {personalTaxUrl,taxPortalFor} from '../lib/tax-portals.mjs';

export function TaxCityFields({value,onChange,edited,confirming}:{
 value:string;onChange:(value:string)=>void;edited:boolean;confirming:boolean
}){
 const {province,city}=parseTaxCity(value);
 const cities=taxRegions.find(row=>row.province===province)?.cities||[];
 const target=taxPortalFor(value);
 const legacy=!edited&&value&&!city&&!['待核实','待填写','未设置'].includes(value);
 const selectProvince=(name:string)=>{
   const choices=taxRegions.find(row=>row.province===name)?.cities;
   onChange(formatTaxCity(name,choices?.length===1?choices[0]:''));
 };
 return <div className="full tx-reg" role="group" aria-label="税务登记地">
  <label className="field"><span>税务登记省份</span><div className="input-wrap">
   <select required={confirming} aria-label="税务登记省份" value={province} onChange={e=>selectProvince(e.currentTarget.value)}>
    <option value="">请选择省份或直辖市</option>
    {taxRegions.map(row=><option key={row.slug} value={row.province}>{row.province}</option>)}
   </select>
  </div></label>
  <label className="field"><span>税务登记城市</span><div className="input-wrap">
   <select aria-label="税务登记城市" disabled={!province||cities.length===1} required={!!province&&(edited||confirming)}
    value={city} onChange={e=>onChange(formatTaxCity(province,e.currentTarget.value))}>
    <option value="" disabled>{province?'请选择城市或地区':'请先选择省份'}</option>
    {cities.map(name=><option key={name} value={name}>{name}</option>)}
   </select>
  </div></label>
  <div className="tx-reg-line" aria-live="polite"><MapPin size={14}/>
   <span>{target?<>报税入口 · <b>{target.label}</b></>:legacy?
    <>原登记地「{value}」未能完整匹配，请重新选择省市。</>:
    '选择登记地后，「税务与月结」会显示对应的电子税务局。'}</span>
  </div>
 </div>;
}

export function TaxPortals({city,onConfigure}:{city:string;onConfigure?:()=>void}){
 const target=taxPortalFor(city);
 const linkAttrs={target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'} as const;
 const locationIcon=<span className="tx-portal-icon"><Landmark size={19}/></span>;
 const setup=<>{locationIcon}<span><strong>属地电子税务局</strong><small>{onConfigure?'设置税务登记省市':'请联系管理员设置税务登记省市'}</small></span></>;
 return <div className="tx-portals" role="group" aria-label="报税快捷入口">
  {target?<a {...linkAttrs} className="tx-portal" href={target.url} title={target.url}>
    {locationIcon}<span><strong>{target.label}</strong><small>企业办税 · {target.city}</small></span><ArrowUpRight size={17}/>
   </a>:onConfigure?<button type="button" className="tx-portal" onClick={onConfigure}>{setup}<ChevronRight size={17}/></button>:
   <div className="tx-portal tx-readonly">{setup}</div>}
  <a {...linkAttrs} className="tx-portal" href={personalTaxUrl} title={personalTaxUrl}>
    <span className="tx-portal-icon"><UserRound size={19}/></span>
    <span><strong>自然人电子税务局</strong><small>个人所得税 · 全国统一入口</small></span><ArrowUpRight size={17}/>
  </a>
 </div>;
}
