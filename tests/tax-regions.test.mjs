import test from 'node:test';
import assert from 'node:assert/strict';
import {taxRegions,parseTaxCity,formatTaxCity} from '../lib/tax-regions.mjs';

const check=(value,province='',city='')=>assert.deepEqual(parseTaxCity(value),{province,city},String(value));

test('所有省市选项有唯一存储值，并可从旧城市字段恢复',()=>{
 assert.equal(taxRegions.length,31);
 assert.equal(new Set(taxRegions.map(r=>r.slug)).size,31);
 const values=new Set();
 for(const {province,cities,slug} of taxRegions){
  assert.match(slug,/^[a-z]+$/);
  assert.ok(cities.length);
  assert.equal(formatTaxCity(province,''),province);
  for(const city of cities){
   const value=formatTaxCity(province,city);
   assert.ok(value);
   check(value,province,city);
   check(city,province,city);
   values.add(value);
  }
 }
 // 333 prefecture-level units + 4 municipalities + 1/4/15/12 direct units.
 assert.equal(values.size,369);
 assert.equal(formatTaxCity('上海市','上海市'),'上海市');
 assert.equal(formatTaxCity('浙江省','杭州市'),'浙江省杭州市');
 assert.equal(formatTaxCity('浙江省','深圳市'),'');
 assert.equal(formatTaxCity('不存在','杭州市'),'');
});

test('旧值兼容省市简称、区名及常用分隔符，直辖市无需再次填写',()=>{
 for(const v of ['杭州','杭州市','浙江杭州','浙江省 杭州','浙江 / 杭州市','浙江省杭州市西湖区','杭州市余杭区'])check(v,'浙江省','杭州市');
 for(const v of ['北京','北京市','北京市北京市','北京 朝阳区'])check(v,'北京市','北京市');
 check('天津','天津市','天津市');
 check('上海市浦东新区','上海市','上海市');
 check('重庆市渝北区','重庆市','重庆市');
 check('宁夏银川','宁夏回族自治区','银川市');
 check('内蒙古自治区/呼和浩特市','内蒙古自治区','呼和浩特市');
 check('广西南宁','广西壮族自治区','南宁市');
 check('陕西 西安','陕西省','西安市');
 check('山西太原','山西省','太原市');
 check('吉林','吉林省');
 check('吉林市','吉林省','吉林市');
 check('吉林市昌邑区','吉林省','吉林市');
 check('海南藏族自治州','青海省','海南藏族自治州');
 check('海南藏族自治州共和县','青海省','海南藏族自治州');
 check('海南','海南省');
});

test('五个单列市与省直管地区均能精确识别',()=>{
 check('辽宁大连','辽宁省','大连市');
 check('宁波','浙江省','宁波市');
 check('福建省厦门市思明区','福建省','厦门市');
 check('山东省-青岛市','山东省','青岛市');
 check('广东深圳','广东省','深圳市');
 check('新疆白杨','新疆维吾尔自治区','白杨市');
 check('湖北神农架林区','湖北省','神农架林区');
 check('海南临高县','海南省','临高县');
 check('河南济源','河南省','济源市');
 assert.equal(taxRegions.find(x=>x.province==='山西省').slug,'shanxi');
 assert.equal(taxRegions.find(x=>x.province==='陕西省').slug,'shaanxi');
});

test('未知、跨省及多城市混填不推断报税城市',()=>{
 for(const v of ['',null,undefined,{},false,3,'待核实','杭州市或宁波市','深圳/广州','税务登记地浙江杭州','https://example.org/杭州','朝阳区','<上海市>'])check(v);
 check('浙江省','浙江省');
 check('浙江省深圳市','浙江省');
 check('广东省-厦门','广东省');
 check('山东省青岛市和济南市','山东省');
 check('北京市杭州市','北京市');
});
