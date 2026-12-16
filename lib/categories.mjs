// Public solutions are short client-facing summaries. Internal jobs, vendors and prices never enter this list.
// Keep the stored id stable. New labels and aliases do not require migrating older records.
const index = [
 ['film','广告与品牌影片','TVC 与品牌影像','从创意脚本、实拍到调色和交付，统一品牌在电视、户外与数字渠道的影像表达。',[
  ['tvc','TVC 广告片','电视广告|电视商业广告|tvc|广告大片|广告片'],
  ['brand_film','品牌形象片','品牌片|品牌影片|品牌形象片|品牌故事片|品牌宣传片'],
  ['promo_film','企业宣传片','企业片|企业宣传片|企业介绍片|企业形象片|公司宣传片|宣传片'],
  ['product_film','产品广告 / 功能演示','产品片|产品影片|产品视频|产品广告|产品功能演示|产品宣传片|产品介绍片'],
  ['online_film','网络广告与贴片','贴片广告|网络广告片|otv广告|开屏视频|前贴片'],
  ['microfilm','微电影 / 剧情短片','微电影|剧情片|剧情短片|品牌微电影'],
  ['documentary','纪录片 / 纪实短片','纪录片|纪实片|纪实短片|人物纪录|跟拍纪实'],
  ['interview','人物专访与口述','人物专访|采访片|人物访谈|访谈片|口述史'],
  ['employer','雇主品牌 / 招聘片','雇主品牌片|雇主品牌|招聘片|校招宣传片'],
  ['public_service','公益 / 社会责任影片','公益广告|公益片|公益短片|公益纪录片|社会责任片|esg影片'],
  ['city_film','城市形象 / 文旅影片','城市形象片|文旅片|文旅宣传片|招商推介片'],
  ['training','培训 / 科普 / 教学视频','教学视频|培训视频|微课|科普视频|科普片|培训片'],
  ['music_video','音乐影像 MV','mv|音乐录像带|音乐短片|音乐视频']
 ]],
 ['event_media','活动影像与直播','活动影像与直播','覆盖活动预热、现场多机位拍摄、导播推流、当日快剪和会后回顾。',[
  ['event_video','活动视频 / 现场跟拍','活动视频|活动拍摄|活动跟拍|活动宣传片|活动回顾片|活动视频拍摄|活动回顾|现场录像|活动摄像|年会拍摄|会议跟拍|晚会跟拍|活动花絮'],
  ['on_site_edit','现场快剪 / 即时回顾','现场快剪|快剪快出|当日快剪|活动快剪|快剪|即拍即剪'],
  ['event_teaser','活动预热 / 邀请视频','活动预热片|活动预告片|视频邀请函|发布会预告'],
  ['stage_film','开场 / 暖场 / 颁奖视频','开场片|开场视频|颁奖视频|倒计时视频|晚会开场|年会开场|暖场片'],
  ['exhibition_video','展会探展 / 展位影像','探展视频|探展|展会拍摄|展会跟拍|展位视频|逛展视频'],
  ['event_live','活动直播 / 多机位转播','发布会直播|晚会直播|年会直播|活动直播|会议直播|多机位直播|直播推流|现场直播|转播|导播|直播'],
  ['sports_video','赛事直播 / 集锦','赛事视频|赛事跟拍|赛事直播|比赛集锦|赛事转播'],
  ['studio_live','直播间搭建 / 技术保障','直播间搭建|直播间改造|直播间调试|直播技术保障']
 ]],
 ['stage','晚会与演出','晚会与舞台演出','统筹晚会主题、节目编排、舞美、灯光与现场调度，让台上表演和屏幕内容协同呈现。',[
  ['gala','晚会 / 年会 / 盛典','晚会|年会|春晚|盛典|晚宴|颁奖礼|颁奖典礼|答谢宴|跨年夜'],
  ['concert','演唱会 / 音乐节','演唱会|音乐节|音乐会|乐队专场|演唱会巡演'],
  ['show','舞台演出 / 秀场','文艺演出|演出策划|舞台演出|舞台剧|戏剧演出|走秀|秀场|路演表演'],
  ['performance','节目创作 / 排演','节目编排|节目创作|节目策划|晚会彩排|节目排练|舞蹈编排'],
  ['stage_art','舞美设计 / 舞台搭建','舞美|舞台搭建|舞台设计|舞台灯光|舞台音响'],
  ['stage_screen','舞台视觉 / 大屏内容','舞台视觉|舞台视频|舞美视频|舞台大屏|大屏视频|led大屏内容|vj素材|演唱会视觉']
 ]],
 ['exhibition','会议与线下活动','会展与品牌体验','从发布会、展位到快闪与城市路演，设计空间、互动动线和执行方案。',[
  ['conference','会议 / 论坛 / 峰会','论坛|峰会|研讨会|行业会议|经销商大会|会议执行|行业大会'],
  ['launch','新品发布会 / 订货会','发布会|新品发布会|订货会|产品发布活动'],
  ['expo','展会策划 / 展台搭建','展台设计|展位设计|展台搭建|展会策划|展会执行|会展|参展'],
  ['pop_up','快闪 / 地推 / 路演','快闪店|快闪活动|线下快闪|路演|地推活动|巡展'],
  ['ceremony','庆典 / 开业 / 周年活动','周年庆典|周年庆|开业活动|开业仪式|开幕式|签约仪式|启动仪式'],
  ['activation','品牌体验 / 主题活动','品牌活动|线下活动|品鉴会|体验活动|粉丝见面会|沙龙|主题活动|品牌体验'],
  ['sports_event','赛事组织 / 体育营销','赛事执行|赛事组织|赛事赞助|体育营销|运动会策划'],
  ['exhibition_space','展厅 / 商业空间 / 导视','展馆|展厅|陈列空间|导视设计|商业空间|空间设计']
 ]],
 ['ai','AI 影像与内容','AI 影片与可控三维','可选生成式短片、实拍融合视效或逐镜控制的三维动画。先用样片验证风格和产品还原度，再确定制作方式。',[
  ['ai_film','AI 影片 / 生成式广告','ai影片|ai电影|ai短片|ai广告片|ai视频|ai广告|aigc视频|aigc影片|全ai制作|生成式视频|生成式影片|文生视频|图生视频|ai品牌片|ai制作影片'],
  ['ai_vfx','AI 视效 / 实拍融合','ai视效|ai视觉特效|ai特效|ai合成|ai实拍融合|ai换景|ai抠像|ai扩图|ai画面修复'],
  ['ai_3d','AI 辅助可控三维 / 程序动画','ai三维|ai3d|ai辅助三维|可控三维|程序动画|程序化动效|程序化动画|blender|c++|代码动画|代码驱动'],
  ['ai_previz','AI 创意试片 / 分镜预演','ai试片|ai分镜|ai预演|ai概念片|ai风格测试|ai试稿'],
  ['ai_image','AI 平面 / 商品图','ai海报|ai图片|ai修图|ai广告图|ai商品图|ai平面|ai生图|文生图'],
  ['ai_avatar','数字人 / 虚拟代言','数字人|虚拟代言|虚拟人|数字分身|虚拟主播'],
  ['ai_localization','AI 多语配音 / 口型适配','ai配音|ai翻译|口型同步|多语言配音|ai音色'],
  ['ai_tools','AI 互动 / 内容自动化','ai互动|营销智能体|ai工作流|ai智能体|自动化生产|ai应用']
 ]],
 ['animation','三维动画与后期','三维动画与视觉特效','用产品拆解、材质细节、动态图形和实拍合成，把复杂的功能与技术讲清楚。',[
  ['product_cg','产品三维 / CG 动画','产品三维|产品动画|3d动画|3d产品|产品cg|三维动画|三维制作|cg动画|三维动效|产品拆解动画|三维影片'],
  ['character','角色建模 / 动画','角色动画|角色建模|角色绑定|卡通动画|角色设计'],
  ['motion_design','MG 动画 / 二维动效','mg动画|二维动画|2d动画|扁平动画|motiongraphics|动态图形'],
  ['vfx','影视特效 / 合成','视觉特效|特效合成|影视特效|影视合成|后期合成|视效制作'],
  ['immersive','裸眼 3D / 沉浸式内容','裸眼3d|沉浸式|全息投影|投影映射|mapping秀'],
  ['post','剪辑 / 调色 / 包装','后期制作|精剪|混剪|剪辑|调色|视频包装|片头包装'],
  ['version','多版本适配 / 国际化','多版本|横竖版适配|字幕翻译|多语版本|国际版|本地化版本']
 ]],
 ['marketing','整合营销与创意','整合营销与创意策略','围绕品牌目标和受众，规划核心创意、内容、媒介节奏和效果复盘。',[
  ['integrated','整合营销 / 传播全案','整合营销|整合传播|整案营销|营销全案|传播全案|营销战役|campaign|imc'],
  ['creative_pitch','广告提案 / 投标创意整案','投标创意整案|创意整案|比稿方案|创意比稿|投标方案|创意投标|广告提案|竞标提案'],
  ['strategy','品牌策略 / 定位','定位策略|品牌策略|品牌定位|品牌升级|品牌咨询'],
  ['research','市场调研 / 消费者洞察','消费者洞察|用户调研|竞品分析|行业调研|品牌调研|受众洞察'],
  ['creative','广告创意 / 文案 / 脚本','广告创意|广告文案|广告语|文案策划|脚本创作|创意概念|广告脚本'],
  ['joint','联名 / 跨界 / IP 营销','品牌联名|跨界合作|ip联名|跨界营销|ip合作'],
  ['overseas','出海营销 / 跨境传播','海外投放|出海营销|海外传播|跨境营销|海外营销']
 ]],
 ['social','社交与内容运营','社交传播与内容运营','为品牌策划账号内容、短视频、达人合作与平台活动，让沟通可以长期持续。',[
  ['short_video','短视频 / 口播内容','短视频|抖音短视频|口播视频|口播短片|短片拍摄|信息流素材'],
  ['drama','品牌短剧 / 微短剧','短剧|微短剧|竖屏短剧|短剧植入'],
  ['influencer','KOL / KOC 达人营销','kol|koc|达人营销|达人合作|达人投放|达人探展|达人种草|博主合作'],
  ['account_ops','账号代运营 / 内容矩阵','代运营|账号运营|内容矩阵|账号矩阵|社媒运营|抖音运营|小红书运营|公众号运营|新媒体运营'],
  ['social_content','社交图文 / 种草笔记','小红书笔记|种草笔记|公众号推文|图文笔记|种草图文|图文策划|社媒内容'],
  ['private_growth','私域 / 社群 / 会员运营','私域运营|用户增长|会员运营|社群运营|私域增长']
 ]],
 ['commerce','电商与销售转化','电商内容与直播','围绕卖点搭建详情页、商品视频和直播内容，让客户从了解商品到购买更顺畅。',[
  ['commerce_video','电商视频 / 主图视频','电商视频|主图视频|带货视频|商品短视频|电商短视频|电商广告'],
  ['commerce_live','直播带货 / 品牌自播','直播带货|品牌自播|电商直播|跨境直播|店铺直播|带货直播|直播间运营'],
  ['commerce_design','店铺视觉 / 详情页','电商详情页|店铺装修|电商设计|商品详情页|主图设计|详情页设计'],
  ['sales','促销策划 / 渠道物料','销售物料|渠道物料|促销物料|双十一|大促策划|终端陈列|门店促销']
 ]],
 ['design','视觉设计与制作','品牌识别与平面设计','从品牌标志、视觉体系到包装、海报和销售资料，保持不同触点的一致表达。',[
  ['identity','品牌标志 / VI / IP 形象','logo设计|vi设计|视觉识别|品牌标志|企业标识|品牌ip|吉祥物'],
  ['kv','主视觉 / 海报 / 平面创意','kv|主视觉|海报|平面设计|广告图设计'],
  ['packaging','包装设计 / 礼盒','包装设计|礼盒设计|产品包装'],
  ['editorial','画册 / PPT / 公司介绍','企业画册|画册设计|公司介绍ppt|ppt美化|演示文稿|招商手册|产品手册'],
  ['production','印刷 / 物料制作','物料制作|印刷|喷绘|易拉宝|宣传单页|标识制作']
 ]],
 ['photo','商业摄影','商业摄影','安排产品、人物、美食和空间摄影，交付符合电商、社交和线下渠道规格的照片。',[
  ['product_photo','产品摄影 / 电商图','静物摄影|产品摄影|产品图拍摄|商品摄影|白底图|电商摄影|商品拍照'],
  ['food_photo','美食 / 餐饮摄影','菜品拍摄|餐饮摄影|美食摄影|菜品摄影'],
  ['portrait','商业人像 / 形象照','商务人像|形象照|人物摄影|肖像照|形象摄影'],
  ['fashion','服装 / 时尚摄影','时尚摄影|服装拍摄|服装摄影|时尚大片'],
  ['space_photo','建筑 / 空间摄影','酒店摄影|空间摄影|室内摄影|建筑摄影'],
  ['event_photo','活动摄影 / 照片直播','活动摄影|照片直播|现场摄影|会议摄影|活动拍照']
 ]],
 ['media','媒体投放与公关','媒介与品牌公关','制定媒体组合、投放节奏和公关方案，结合效果数据优化后续传播。',[
  ['media_plan','媒介策略 / 采买','媒介策略|媒介投放|媒介计划|媒介采买|媒体采买|广告投放'],
  ['performance_media','效果广告 / 信息流 / 搜索','信息流投放|效果广告|搜索广告|sem投放|投放优化|竞价推广'],
  ['outdoor','户外 / 交通 / 楼宇广告','户外广告|楼宇广告|电梯广告|地铁广告|大屏投放|公交广告'],
  ['pr','媒体关系 / 公关 / 新闻稿','公关活动|品牌公关|媒体邀约|媒体发布|新闻稿|危机公关|媒体传播'],
  ['analytics','传播评估 / 增长分析','归因分析|数据看板|营销分析|投放复盘|传播评估']
 ]],
 ['digital','数字产品与互动','网站与数字互动','搭建品牌门户、活动网页、小程序和现场互动体验，衔接品牌传播与线索获取。',[
  ['website','门户网站 / 落地页','门户网站|官网建设|网站制作|网站开发|落地页|官网设计'],
  ['interactive','H5 / 小程序 / 互动装置','h5|小程序|互动装置|互动游戏|数字互动'],
  ['experience','AR / VR / XR 体验','ar互动|vr体验|xr虚拟制作|vr展示|增强现实|虚拟现实'],
  ['software','应用开发 / 技术支持','app开发|应用开发|系统开发|技术开发|软件开发']
 ]],
 ['sound','声音与音乐','品牌音乐与声音','为广告、活动和品牌定制音乐、配音、音效与多语种版本。',[
  ['music','原创配乐 / 品牌歌曲','原创音乐|原创配乐|主题曲|品牌歌曲|歌曲创作|品牌音乐|音乐制作'],
  ['voice','配音 / 混音 / 音效','音效设计|配音|录音|声音设计|混音|音频制作'],
  ['podcast','播客 / 广播广告','播客|电台广告|广播广告|音频节目']
 ]],
 ['other','其他服务','专项制作','按项目需要提供单项制作支持。',[
  ['production_support','制作协助 / 选角 / 租赁','场地租赁|器材租赁|艺人经纪|选角|拍摄协助|制片统筹|勘景'],
  ['other','其他广告需求','其他广告需求']
 ]]
];
export const categoryGroups=index.map(item=>String(item[1]));
/** @type {{id:string,name:string,description:string,categoryIds:string[]}[]} */
export const solutions=[];
/** @type {{id:string,name:string,group:string,keywords:string[],description:string}[]} */
export const categories=[];
for(const [id,group,name,description,rows] of index){
 const ids=[];
 for(const [key,title,words] of rows){
  categories.push({id:key,name:title,group,keywords:words.split('|'),description:title+' · '+group});
  ids.push(key);
 }
 if(id!=='other')solutions.push({id,name,description,categoryIds:ids});
}
const map=new Map(categories.map(row=>[row.id,row]));
export const categoryById=id=>typeof id==='string'?map.get(id):undefined;
export const categoryName=id=>categoryById(id)?.name||'未分类';
export const isCategoryId=id=>!!categoryById(id);

function normalize(value){return String(value??'').normalize('NFKC').slice(0,40000).toLowerCase().replace(/[\s·_—-]+/g,'');}
const lookup=categories.map(category=>({...category,terms:[...new Set([category.name,...category.keywords].map(normalize))]}));
/** A local suggestion only. An unrecognizable brief yields no category. */
export function suggestCategory(value){
 const raw=String(value??'').normalize('NFKC').slice(0,40000).toLowerCase();
 const text=normalize(raw);
 if(!text)return '';
 const result=[];
 for(const row of lookup){
  let top=0,count=0,first=Infinity;
  for(const term of row.terms){
   const at=text.indexOf(term);
   if(at<0)continue;
   if(/^[a-z]{1,4}$/.test(term)&&!new RegExp('(^|[^a-z])'+term+'(?:$|[^a-z])').test(raw))continue;
   count++;first=Math.min(at,first);
   top=Math.max(top,Math.min(term.length,6));
  }
  if(!top)continue;
  const score=top+Math.min(count-1,2)*0.25+(row.id==='tvc'&&text.includes('tvc')?1.5:0)+(row.id.startsWith('ai_')?0.55:0);
  result.push({id:row.id,score,first});
 }
 if(/(^|[^a-z])(?:ai|aigc)(?:$|[^a-z])|人工智能/.test(raw)){
  if(/blender|c\+\+|三维|3d|程序化动画/.test(text))return 'ai_3d';
  if(/特效|视效|换景/.test(text))return 'ai_vfx';
  if(/生成.{0,8}(视频|影片|广告片|动画|短片)|(?:ai|aigc|人工智能).{0,6}(视频|影片|广告片|短片)/.test(text))return 'ai_film';
 }
 return result.sort((a,b)=>b.score-a.score||a.first-b.first)[0]?.id||'';
}
