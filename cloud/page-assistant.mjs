import {isGuideTopic,pageGuide} from '../lib/page-guides.mjs';

const reject=(status,message)=>{throw Object.assign(new Error(message),{status})};

// One instance per workspace process. Requests use only reviewed copy from the topic catalog.
export function createPageAssistant({ask,clock=Date.now}){
 const tips=new Map();
 let next=0,busy=false;
 return async function guide({topic,owner,connection,generate=false,verify}){
  if(!isGuideTopic(topic))reject(400,'暂未提供这项操作提示。');
  const [title,step,check]=pageGuide(topic);
  const canAsk=!!(owner&&connection);
  const local={summary:step+check,canAsk,ai:false};
  if(!generate)return local;
  if(!canAsk)reject(403,'请由已连接豆包的工作台主账号生成提示。');
  const previous=tips.get(topic);
  const rendered=tip=>({summary:tip,canAsk:true,ai:true});
  if(previous?.owner===owner&&previous.connection===connection&&previous.until>clock())return rendered(previous.tip);
  if(busy||clock()<next)reject(429,'请稍后再生成提示。');
  busy=true;next=clock()+15000;
  try{
   const value=await ask({
    system:'你是影视工作室操作助手。只依据提供的页面指南，用一个虚构的拍摄场景解释最容易填错或忽略的一处。不要复述原文。不要发明按钮、金额、税率、账号或成功状态，不得指示确认、删除、转账、授权或外发。只返回 {"tip":"一句中文示例"}，不超过八十个汉字。',
    text:JSON.stringify({页面:title,操作:step,注意:check}),timeout:12000
   });
   const tip=typeof value?.tip==='string'&&Object.keys(value).length===1?value.tip.trim():'';
   if(!/^[\p{Script=Han} ，。；、！：？“”「」（）]{6,80}$/u.test(tip)||
     /密码|密钥|验证码|发送|外发|支付|付款给|打款|提交|上传|汇款|转账|授权|删除|重置|清空|已提交|已保存|已发送|已入账|点击确认|直接确认/.test(tip)){
     reject(422,'示例暂不可用，请先看本页操作提示。');
   }
   await verify();
   tips.set(topic,{owner,connection,until:clock()+30*60000,tip});
   return rendered(tip);
  }finally{busy=false}
 };
}
