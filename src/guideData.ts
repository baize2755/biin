import {chapters as sections, type Topic} from './guideContent';
export const aiOverview:Topic={
 id:'intelligence',name:'AI 能帮我做什么',title:'一条广告片，哪些事可以交给 AI？',
 page:'projects',path:'项目详情 → 项目预算与合伙',keywords:'AI 亮点 智能化 豆包 识别 组队 智能 自动 预算 立项',
 steps:[
  ['收到需求，让豆包先读','把获准使用的聊天截图或 Brief 放进「从材料识别」。核对客户、交片日和预算，保存线索。','lead'],
  ['赢单立项，自动做第一版方案','主账号连接豆包后，新建项目或赢单立项会自动进入 AI 队列。打开项目看总览、预算分项和组队建议。','assessment'],
  ['改了脚本，重新估一次','先更新项目资料，点「重新评估该项目」。例如预算一万元，筹备占 45%，执行还剩 5,500 元。拖动滑块，试算新的安排。','budget'],
  ['收尾时，少抄几张票','在报销单里选择票据，核对识别出的金额和税额。文件多时，去工作云盘查看智能整理建议。','expense']
 ],
 qa:['哪些事情还需要我确认？','先连接豆包或选已授权的服务。AI 提供草稿和建议。对外发邀请、确认付款、审批报销、财务入账都要由有权限的人核对。']
};
export const chapters=sections.map((s,i)=>i?s:{...s,topics:[aiOverview,...s.topics]});
export const allTopics=chapters.flatMap(c=>c.topics);
