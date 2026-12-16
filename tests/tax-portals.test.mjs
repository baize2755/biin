import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taxRegions,formatTaxCity} from '../lib/tax-regions.mjs';
import {taxPortalFor,personalTaxUrl,isTaxPortal} from '../lib/tax-portals.mjs';

test('37 个官方入口均为固定 HTTPS 根地址，城市与省份采用独立校验表',()=>{
 const cases={
  北京:'beijing',天津:'tianjin',石家庄:'hebei',太原:'shanxi',呼和浩特:'neimenggu',
  沈阳:'liaoning',大连:'dalian',长春:'jilin',哈尔滨:'heilongjiang',
  上海:'shanghai',南京:'jiangsu',杭州:'zhejiang',宁波:'ningbo',合肥:'anhui',
  福州:'fujian',厦门:'xiamen',南昌:'jiangxi',济南:'shandong',青岛:'qingdao',
  郑州:'henan',武汉:'hubei',长沙:'hunan',广州:'guangdong',深圳:'shenzhen',
  南宁:'guangxi',海口:'hainan',重庆:'chongqing',成都:'sichuan',贵阳:'guizhou',
  昆明:'yunnan',拉萨:'xizang',西安:'shaanxi',兰州:'gansu',西宁:'qinghai',
  银川:'ningxia',乌鲁木齐:'xinjiang'
 };
 const urls=new Set();
 for(const [city,code] of Object.entries(cases)){
  const {url}=taxPortalFor(city);
  assert.equal(url,'https://etax.'+code+'.chinatax.gov.cn/',city);
  assert.ok(isTaxPortal(url));
  urls.add(url);
 }
 assert.equal(urls.size,36);
 assert.equal(personalTaxUrl,'https://etax.chinatax.gov.cn/');
 assert.ok(isTaxPortal(personalTaxUrl));
 for(const {province,cities} of taxRegions)for(const city of cities){
   const info=taxPortalFor(formatTaxCity(province,city));
   assert.ok(urls.has(info.url));
   assert.equal(info.city,city);
   const separate=['大连市','宁波市','厦门市','青岛市','深圳市'].includes(city);
   assert.equal(info.label,(separate?city:province)+'电子税务局');
   assert.equal(info.url,taxPortalFor(city).url);
 }
});
test('空白、未细化或冲突的登记地不生成错误的跳转链接',()=>{
 for(const name of ['','浙江省','山东','广东省杭州市','杭州/宁波','待核实',null,'宁波市和杭州市','https://example.com/深圳'])assert.equal(taxPortalFor(name),null);
 assert.equal(taxPortalFor('杭州').label,'浙江省电子税务局');
 assert.equal(taxPortalFor('浙江省宁波市鄞州区').label,'宁波市电子税务局');
});
test('旧客户端仅允许登记的税务根地址，不允许带其他端口、参数和路径',()=>{
 for(const s of ['http://etax.chinatax.gov.cn/','https://etax.chinatax.gov.cn.fake.org/','https://etax.chinatax.gov.cn:8888/',personalTaxUrl+'?abc=11',personalTaxUrl+'#id',personalTaxUrl+'test',undefined])assert.ok(!isTaxPortal(s));
});
