// Isolated process only. Never allow external model traffic in the browser fixture.
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
process.env.ARK_API_KEY=randomBytes(24).toString('hex');
const local=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 if(new URL(url).hostname==='127.0.0.1')return local(url,options);
 if(url!=='https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions')throw Error('Unexpected external URL');
 const {stream,messages}=JSON.parse(options.body);
 const msg=messages[1].content;
 const text=Array.isArray(msg)?msg[0].text:msg;
 if(stream){
  if(/机密|杭州|山野|青岚|为什么|原问题|今天|客户名称/.test(text))throw Error('Expected numeric summary only');
  const event=(s,finish_reason=null)=>new TextEncoder().encode('data: '+JSON.stringify({choices:[{index:0,delta:{content:s},finish_reason}]})+'\n\n');
  return new Response(new ReadableStream({async start(out){
   const project=text.includes('项目进度'), combined=text.includes('回款与销售开票');
   if(combined){
     const facts=JSON.parse(text);
     if(facts.项目未收差额!==7200000||facts.已签销售合同数!==0||/山海之间|你看一下|客户名|整体帮我|P001|公司/.test(text))throw Error('Expected anonymous, scoped numbers');
   }
   out.enqueue(event(combined?'先把回款和合同逐项对应。':project?'目前仍有未完成的节点。':'先核对到期安排。'));await sleep(450);
   out.enqueue(event(combined?'目前没有找到已签合同，需要补齐依据。':project?'可以先跟负责人确认下一步交付。':'可在日历中调整优先顺序。','stop'));out.close();
  }}),{headers:{'Content-Type':'text/event-stream'}});
 }
 let answer;
 if(messages[0].content.includes('初筛来稿合同')){
  const p=JSON.parse(text);
  if(p.paragraphs?.length!==5||text.includes('山野设计工作室'))throw Error('Only explicit paragraphs are expected');
  answer={
    name:'品牌设计服务合同',note:'用于品牌视觉设计与成品交付。',
    risks:[
     {level:'medium',title:'交付后未约定验收时限',row:3,quote:'甲方确认后付款',why:'确认时间不清，回款日期可能延后。',suggest:'约定反馈期限与验收方式。'},
     {level:'high',title:'修改轮次没有上限',row:2,quote:'乙方应免费修改至甲方满意',why:'可能产生超出报价范围的返工。',suggest:'写明包含的修改轮次，超出部分单独报价。'},
     {level:'check',title:'核对素材授权范围',row:-1,quote:'',why:'来稿文字未见完整授权附件。',suggest:'请对照素材清单和授权证明。'}
    ],
    fields:[{row:1,original:'示例创意社',label:'甲方单位名称',binding:'partyA.name'},{row:4,original:'8000',label:'含税金额',binding:'finance.gross'}]
  };
 }else answer={ok:true};
 return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});
};
