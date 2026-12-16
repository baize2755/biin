import {taxRegions,parseTaxCity} from './tax-regions.mjs';

// Only trusted constants determine the destination. No company data in URLs.
export const personalTaxUrl='https://etax.chinatax.gov.cn/';
const separate=new Map([
 ['大连市','dalian'],['宁波市','ningbo'],['厦门市','xiamen'],
 ['青岛市','qingdao'],['深圳市','shenzhen']
]);
const makeUrl=slug=>'https://etax.'+slug+'.chinatax.gov.cn/';
const trusted=new Set([personalTaxUrl,...taxRegions.map(row=>makeUrl(row.slug)),...[...separate.values()].map(makeUrl)]);
export function isTaxPortal(url){
 return trusted.has(url);
}
export function taxPortalFor(value){
 const {province,city}=parseTaxCity(value);
 const region=taxRegions.find(row=>row.province===province&&row.cities.includes(city));
 if(!region)return null;
 const own=separate.get(city);
 return {province,city,label:(own?city:province)+'电子税务局',url:makeUrl(own||region.slug)};
}
