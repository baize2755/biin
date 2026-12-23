// Approximate city centres, never the user's location. Only these coordinates
// can be sent to MET Norway's Locationforecast 2.0 endpoint.
const cities=new Map(Object.entries({
 杭州:[30.27,120.16],北京:[39.91,116.40],上海:[31.23,121.47],广州:[23.13,113.26],深圳:[22.54,114.06],
 成都:[30.66,104.07],重庆:[29.56,106.55],南京:[32.06,118.80],武汉:[30.59,114.30],西安:[34.26,108.94],
 天津:[39.12,117.20],苏州:[31.30,120.59],长沙:[28.23,112.94],青岛:[36.07,120.38],厦门:[24.48,118.09],
 郑州:[34.75,113.62],合肥:[31.82,117.23],福州:[26.08,119.30],南昌:[28.68,115.86],济南:[36.65,117.12],
 昆明:[25.04,102.71],贵阳:[26.65,106.63],南宁:[22.82,108.37],海口:[20.04,110.33],三亚:[18.25,109.51],
 石家庄:[38.04,114.51],太原:[37.87,112.55],沈阳:[41.81,123.43],大连:[38.91,121.61],长春:[43.82,125.32],
 哈尔滨:[45.80,126.53],呼和浩特:[40.84,111.75],兰州:[36.06,103.83],银川:[38.49,106.23],西宁:[36.62,101.78],
 乌鲁木齐:[43.83,87.62],拉萨:[29.65,91.12],香港:[22.32,114.17],澳门:[22.20,113.55],台北:[25.04,121.56],
 宁波:[29.87,121.55],温州:[27.99,120.70],嘉兴:[30.75,120.76],绍兴:[30.00,120.58],金华:[29.08,119.65],
 义乌:[29.30,120.08],横店:[29.16,120.31],湖州:[30.89,120.09],台州:[28.66,121.42],舟山:[29.99,122.21],
 丽水:[28.47,119.92],衢州:[28.94,118.87],无锡:[31.49,120.31],常州:[31.81,119.97],扬州:[32.39,119.42],
 南通:[31.98,120.89],徐州:[34.20,117.28],镇江:[32.19,119.43],盐城:[33.35,120.16],泰州:[32.46,119.92],
 淮安:[33.55,119.02],连云港:[34.60,119.22],宿迁:[33.96,118.28],芜湖:[31.35,118.38],黄山:[29.71,118.34],
 东莞:[23.02,113.75],佛山:[23.02,113.12],珠海:[22.27,113.58],惠州:[23.11,114.42],中山:[22.52,113.39],
 汕头:[23.35,116.68],潮州:[23.66,116.62],江门:[22.58,113.08],湛江:[21.27,110.36],肇庆:[23.05,112.46],
 泉州:[24.87,118.68],漳州:[24.51,117.65],桂林:[25.27,110.29],柳州:[24.33,109.42],景德镇:[29.27,117.18],
 大理:[25.61,100.27],丽江:[26.87,100.23],西双版纳:[22.01,100.80],香格里拉:[27.83,99.70],张家界:[29.12,110.48],
 宜昌:[30.69,111.29],襄阳:[32.01,112.12],洛阳:[34.62,112.45],开封:[34.80,114.31],南阳:[32.99,112.53],
 烟台:[37.46,121.45],威海:[37.51,122.12],潍坊:[36.71,119.16],临沂:[35.10,118.36],淄博:[36.81,118.05],
 保定:[38.87,115.46],廊坊:[39.52,116.68],秦皇岛:[39.94,119.60],唐山:[39.63,118.18],张家口:[40.77,114.89],
 大同:[40.08,113.30],包头:[40.66,109.84],延吉:[42.90,129.51],敦煌:[40.14,94.66],喀什:[39.47,75.99],
 东京:[35.68,139.76],大阪:[34.69,135.50],首尔:[37.57,126.98],新加坡:[1.29,103.85],曼谷:[13.75,100.50],
 伦敦:[51.51,-0.13],巴黎:[48.86,2.35],纽约:[40.71,-74.01],洛杉矶:[34.05,-118.24],悉尼:[-33.87,151.21]
}));
const conditions=[
 [/thunder/,'storm','雷雨'],[/sleet/,'snow','雨夹雪'],[/snow/,'snow','雪'],
 [/rainshowers/,'rain','阵雨'],[/heavyrain/,'rain','大雨'],[/lightrain/,'rain','小雨'],[/rain/,'rain','雨'],
 [/fog/,'fog','雾'],[/^cloudy/,'cloudy','阴'],[/partlycloudy|fair/,'cloudy','多云'],[/clearsky/,'sun','晴']
];
const fail=(message,status)=>{throw Object.assign(Error(message),{status})};
export function currentForecast(rows,now){
 const point=Array.isArray(rows)&&rows.find(r=>Date.parse(r?.time)<=now&&now<Date.parse(r.time)+3600000);
 const degrees=point?.data?.instant?.details?.air_temperature;
 const symbol=point?.data?.next_1_hours?.summary?.symbol_code;
 const match=typeof symbol==='string'&&conditions.find(([pattern])=>pattern.test(symbol));
 if(!match||!Number.isFinite(degrees)||Math.abs(degrees)>95)fail('暂无本小时天气。',503);
 return {asOf:point.time,temperature:Math.round(degrees),condition:match[1],label:match[2]};
}

export function createWeather({fetcher=fetch,clock=Date.now}={}){
 const cache=new Map(),jobs=new Map();
 let next=0;
 async function load(city,old){
  const [lat,lon]=cities.get(city);
  const headers={'User-Agent':'BIIN/3.6 github.com/baize2755/biin'};
  if(old?.modified)headers['If-Modified-Since']=old.modified;
  const response=await fetcher('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat='+lat+'&lon='+lon,
   {headers,redirect:'error',signal:AbortSignal.timeout(6000)});
  const expires=Math.max(clock()+10*60000,Date.parse(response.headers.get('expires'))||0);
  if(response.status===304&&old?.rows)return {...old,expires};
  if(!response.ok)throw Error('forecast');
  const data=await response.json();
  const rows=data.properties.timeseries.slice(0,48);
  return {rows,expires,modified:response.headers.get('last-modified')};
 }
 return async name=>{
  if(name===null)return {cities:[...cities.keys()],places:Array.from(cities,([city,[lat,lon]])=>({city,lat,lon}))};
  const city=name.trim().replace(/市$/,'');
  if(!cities.has(city))fail('暂不支持该城市，请从城市列表选择。',400);
  let entry=cache.get(city);
  if(!entry||entry.expires<=clock()){
   if(!jobs.has(city)){
    if(jobs.size>=4||clock()<next)fail('请稍后刷新天气。',429);
    next=clock()+250;
    jobs.set(city,load(city,entry).catch(()=>({expires:clock()+60000})).then(value=>{
     cache.set(city,value);
     return value;
    }).finally(()=>jobs.delete(city)));
   }
   entry=await jobs.get(city);
  }
  if(!entry.rows)fail('天气暂不可用，请稍后刷新。',503);
  return {city,...currentForecast(entry.rows,clock())};
 };
}
