import {chapters as sections, type Topic} from './guideContent';
export const aiOverview:Topic={
 id:'intelligence',name:'AI 能帮我做什么',title:'一条广告片，哪些事可以交给 AI？',
 page:'projects',path:'项目详情 → 项目预算与合伙',keywords:'AI 亮点 智能化 豆包 识别 组队 智能 自动 预算 立项 催票 税务分析 小星星 经营问答 线索查数 来稿审查',
 steps:[
  ['从需求到跟进','聊天文字可在工作台提取，截图可交给豆包识别。先看相似记录，再选择新建或追加跟进，核对联系人和日期。','followMaterial'],
  ['赢单立项，自动做第一版方案','连接豆包后，新建项目或赢单立项自动进入 AI 队列。到项目看总览、预算和组队建议。','assessment'],
  ['改了脚本，重新估一次','先更新项目资料，点「重新评估该项目」。例如预算一万元，筹备占 45%，执行还剩 5,500 元。拖动滑块，试算新的安排。','budget'],
  ['收尾时，先核票再催票','用小星星查收款和开票缺口。核对报销金额和税额后，主账号可在「税务提醒 → AI 分析」请豆包排出核对顺序。','taxEvidence']
 ],
 qa:['哪些事情还需要我确认？','AI 提供草稿和建议。收到对方合同时，先确认授权再送审，启用模板前核对原文。发邀请、确认付款、审批报销、财务入账都要按权限核对。']
};
export const chapters=sections.map((s,i)=>i?s:{...s,topics:[aiOverview,...s.topics]});
export const allTopics=chapters.flatMap(c=>c.topics);
