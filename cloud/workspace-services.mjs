import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fail,obj,digest} from '../network/protocol.mjs';
import {companyInput,providerCredentials,companyQueries} from '../lib/company-queries.mjs';
import {companyReports} from './company-reports.mjs';
import {projectBudgets} from './project-budget.mjs';
import {localAIConfigured} from './workspace-ai.mjs';

// Prices are a studio's display-only estimates, never provider credentials or billing instructions.
function priceList(raw){
  const next={local:{},hub:{}};
  for(const [source,rates] of Object.entries(obj(raw))){
    if(!Object.hasOwn(next,source))fail('请核对计费来源。');
    for(const [key,value] of Object.entries(obj(rates))){
      if(!['search','fuzzy','identity','verify','risk'].includes(key)||typeof value!=='number'||
        !Number.isFinite(value)||value<0||value>999999||Number(value.toFixed(4))!==value)
        fail('请核对用途和参考单价，金额最多四位小数。');
      next[source][key]=value;
    }
  }
  return next;
}

export function workspaceServices({store,root,safe,opc,query,canReport=()=>false}){
  const file=path.join(root,'workspace-providers.bin');
  const lookup=companyQueries(query),budget=projectBudgets(store);
  function load(){
    if(!fs.existsSync(file))return {};
    try{return JSON.parse(safe.decryptString(fs.readFileSync(file)))}
    catch{fail('无法解密工作室的服务设置，请核对备份。',409)}
  }
  function save(data){
    if(!safe.isEncryptionAvailable())fail('工作室安全存储不可用。',409);
    const tmp=file+'.'+randomUUID();
    try{
      fs.writeFileSync(tmp,safe.encryptString(JSON.stringify(data)),{mode:0o600,flag:'wx',flush:true});
      fs.renameSync(tmp,file);
    }finally{fs.rmSync(tmp,{force:true})}
  }
  const selected=(data,provider)=>data[provider+'Hub']?'hub':'local';
  function sourceId(){return load().doubaoHub||''}
  async function chat({messages,maxTokens,responseFormat,cancel,onChunk}){
    const identity=sourceId();
    if(cancel?.aborted)fail('任务已停止。',409);
    if(typeof onChunk==='function'){
      const token=randomUUID(),provider='doubao';
      const request=data=>opc.callProvider({token,provider,...data},identity);
      let stopping;
      const stop=()=>{stopping??=request({action:'streamCancel'}).catch(()=>{})};
      cancel?.addEventListener('abort',stop,{once:true});
      try{
        let text='',reply=await request({action:'stream',input:{messages,maxTokens}});
        for(;;){
          if(identity!==sourceId()||cancel?.aborted)fail('任务已停止或服务来源已变更。',409);
          if(typeof reply?.chunk!=='string'||reply.offset!==text.length+reply.chunk.length||reply.offset>16000||
             typeof reply.done!=='boolean')fail('请核对中台流式服务版本。',409);
          if(reply.chunk){text+=reply.chunk;await onChunk(reply.chunk)}
          if(reply.done){
            if(!text.trim())fail('未收到可用回复。',422);
            return {text:text.trim(),usage:reply.usage};
          }
          reply=await request({action:'streamRead',offset:text.length});
        }
      }catch(error){stop();throw error}
      finally{cancel?.removeEventListener('abort',stop)}
    }
    const result=await opc.callProvider({action:'use',provider:'doubao',input:{messages,maxTokens,responseFormat}},identity);
    if(identity!==sourceId()||cancel?.aborted)fail('任务已停止或服务来源已变更。',409);
    if(typeof result.text!=='string'||!result.text.trim())fail('中台未返回有效的模型响应。',422);
    return result;
  }
  const names=['qcc','doubao'];
  const entitled=(g,p)=>Number.isSafeInteger(g?.[p])&&g[p]>0&&
    (p!=='qcc'||Array.isArray(g.scenes)&&g.scenes.length>0);
  const ready=(g,p)=>entitled(g,p)&&(!g.readiness||g.readiness[p]==='ready');
  function session(){
    return opc?.providerSession?opc.providerSession():{id:opc?.providerIdentity?.()};
  }
  function stale(data,p,binding){
    return !!data[p+'Hub']&&data[p+'Hub']!==binding?.id;
  }
  function issue(data,p,binding,grants){
    if(!data[p+'Hub'])return '';
    if(!binding?.id)return '请先在协作网络核对工作室的连接。';
    if(grants&&!entitled(grants,p))return '中台尚未授权当前柏应号使用这项服务。';
    if(grants&&!ready(grants,p))return '中台凭据不可用，请运营方检查服务配置。';
    if(stale(data,p,binding))return '连接身份已更新，请核对柏应号并恢复授权。';
    return '';
  }
  function status(data,grants,notice){
    const binding=session();
    const service=(provider,configured)=>{
      const problem=issue(data,provider,binding,grants);
      return {configured,source:selected(data,provider),...(problem?{problem}:{})};
    };
    const affected=names.filter(p=>stale(data,p,binding)&&ready(grants,p));
    const recovery=affected.length&&binding?.revision?
      {origin:binding.origin,code:binding.code,revision:binding.revision,providers:affected}:null;
    return {qcc:{...service('qcc',!!data.credentials),prices:data.prices??{local:{},hub:{}}},
      doubao:service('doubao',localAIConfigured()),...(grants?{grants}:{}),...(grants?.billing?{billing:grants.billing}:{}),
      ...(notice?{notice}:{}),...(recovery?{recovery}:{})};
  }
  function aiProblem(){
    const data=load();
    if(!data.doubaoHub)return '';
    const current=session();
    const g=current?.id===lastIdentity&&Date.now()-checkedAt<60000?lastGrants:null;
    return issue(data,'doubao',current,g);
  }
  async function reconnect(body,owner){
    const binding=session();
    if(!owner||!canReport(owner)||!binding?.revision||body.confirmed!==true||
       body.revision!==binding.revision)fail('请使用主账号重新核对柏应号。',403);
    const data=load(), requested=body.providers;
    if(!Array.isArray(requested)||!requested.length||requested.length>2||new Set(requested).size!==requested.length||
       requested.some(p=>!names.includes(p)||!stale(data,p,binding)))fail('服务来源已更改，请刷新。',409);
    const {grants}=await opc.callProvider({action:'grants'},binding.id);
    const latest=load();
    if(!canReport(owner)||session()?.id!==binding.id||grants?.code!==binding.code||
        requested.some(p=>!ready(grants,p)||data[p+'Hub']!==latest[p+'Hub']||latest[p+'Local']))
      fail('工作室或授权已变化，请刷新后核对。',409);
    for(const p of requested)latest[p+'Hub']=binding.id;
    save(latest);
    rememberGrants(binding.id,grants);
    return status(latest,grants);
  }
  // A grant check is free. Pin the first authorized service to this exact
  // studio membership. A user's local choice wins even if a grant arrives late.
  let checking,checkedAt=0,lastIdentity='',lastGrants,offlineId='',retryAfter=0;
  function rememberGrants(id,grants){
    lastIdentity=id;checkedAt=Date.now();lastGrants=grants;offlineId='';retryAfter=0;
  }
  async function discover(strict=false,owner){
    const id=opc?.providerIdentity?.();
    if(!id){
      if(strict)fail('请先在协作网络接入工作室。',403);
      return;
    }
    if(!checking||checking.id!==id){
      const request=opc.callProvider({action:'grants'},id).finally(()=>{
        if(checking?.request===request)checking=undefined;
      });
      checking={id,request};
    }
    let grants;
    try{({grants}=await checking.request)}
    catch(error){
      // Back off only background discovery for this membership, never manual checks.
      if(!strict){offlineId=id;retryAfter=Date.now()+15000;return}
      throw error;
    }
    if(id!==opc.providerIdentity()||(owner&&!canReport(owner)))fail('工作室身份已变化，请刷新。',403);
    if(!grants||!Number.isSafeInteger(grants.qcc)||!Number.isSafeInteger(grants.doubao)){
      if(strict)fail('中台授权信息不完整。',409);
      return;
    }
    const current=load(),binding=session();
    let changed=false;
    for(const provider of names){
      if(!ready(grants,provider)||current[provider+'Local'])continue;
      const pin=current[provider+'Hub'];
      if(pin){
        // Carry an earlier opt-in only through a verified same-number restore.
        if(pin!==id&&binding?.restoredFrom===pin&&grants.code===binding.code&&owner&&canReport(owner)){
          current[provider+'Hub']=id;
          changed=true;
        }
        continue;
      }
      // Older releases represented a deliberate local selection by removing
      // the Hub key. Do not reroute an existing connection or revive disabled AI.
      if(provider==='qcc'&&current.credentials)continue;
      if(provider==='doubao'&&(localAIConfigured()||fs.existsSync(path.join(root,'workspace-plan.json'))))continue;
      current[provider+'Hub']=id;
      changed=true;
    }
    if(changed)save(current);
    rememberGrants(id,grants);
    return grants;
  }
  async function defaults(owner){
    if(!owner||!canReport(owner))return;
    const data=load();
    if(data.doubaoLocal&&data.qccLocal)return;
    const id=opc?.providerIdentity?.();
    if(!id||(lastIdentity===id&&Date.now()-checkedAt<60000)||(id===offlineId&&Date.now()<retryAfter))return;
    await discover(false,owner);
  }
  async function manage(raw,owner){
    const body=obj(raw),data=load();
    if(body.action==='status'||body.action==='grants'){
      let grants;
      const connected=!!opc?.providerIdentity?.();
      try{grants=await discover(connected||body.action==='grants',owner)}
      catch(error){
        if(body.action==='grants'||(owner&&!canReport(owner)))throw error;
        const notice=error?.status===422&&error.message?.includes('[OPC-')?error.message:
          '暂时无法核对授权。请点「查看中台授权」检查当前连接。';
        return status(load(),null,notice);
      }
      return status(load(),grants);
    }
    if(body.action==='reconnect')return reconnect(body,owner);
    if(body.action==='prices')data.prices=priceList(body.prices);
    else if(body.action==='save')data.credentials=providerCredentials(body,'qcc');
    else if(body.action==='clear')delete data.credentials;
    else if(body.action==='source'){
      const {provider,source}=body;
      if(!['qcc','doubao'].includes(provider)||!['hub','local'].includes(source)||body.confirmed!==true)fail('请选择并确认服务来源。');
      if(source==='hub'){
        const id=opc.providerIdentity();
        const {grants}=await opc.callProvider({action:'grants'},id);
        if(!entitled(grants,provider))fail('中台尚未开通这项服务，可保留使用自有凭据。',403);
        if(!ready(grants,provider))fail('中台服务凭据不可用，请联系运营方。',409);
        const current=load();
        if(id!==opc.providerIdentity()||(owner&&!canReport(owner)))fail('工作室身份已变化，请刷新。',403);
        current[provider+'Hub']=id;
        delete current[provider+'Local'];
        save(current);
        rememberGrants(id,grants);
        return status(current,grants);
      }
      delete data[provider+'Hub'];
      data[provider+'Local']=true;
    }else fail('无此服务操作。');
    save(data);
    return status(data);
  }
  function reportSource(){
    const data=load();
    return digest(JSON.stringify(data.qccHub?['hub',data.qccHub]:['local',data.credentials]));
  }
  const reports=companyReports({store,safe,source:reportSource,authorize:async(owner,evidence,expectedAiSource)=>{
    if(expectedAiSource!==undefined&&expectedAiSource!==selected(load(),'doubao'))fail('豆包服务来源已变更，请重新确认。',409);
    const hub=load().qccHub;
    if(hub){
      const {grants}=await opc.callProvider({action:'grants'},hub);
      if(!grants?.qcc||!grants.scenes?.includes(evidence.scene)||
        (evidence.scene==='report'&&evidence.source?.includes('并复用')&&!grants.scenes.includes('identity')))
        fail('企查查授权已变化，请重新核对。',403);
    }
    if(!canReport(owner))fail('请使用工作台主账号重新登录。',403);
  }});
  async function company(raw,owner,verify){
    if(obj(raw).action!==undefined){
      if(!canReport(owner))fail('仅限工作室主账号查看企业报告。',403);
      return reports.handle(raw,owner,verify);
    }
    const input=companyInput(raw),data=load();
    if(raw.expectedSource!==undefined&&raw.expectedSource!==selected(data,'qcc'))fail('企业查询来源已变更，请核对后重新确认。',409);
    if(!data.qccHub&&!data.credentials)fail('请先在企业设置配置企查查，或选择已获授权的中台服务。',409);
    const response=data.qccHub?await opc.callProvider({action:'use',provider:'qcc',input},data.qccHub):
      await lookup({scope:digest(JSON.stringify(data.credentials)),credentials:data.credentials,input});
    const current=load();
    if(current.qccHub!==data.qccHub||JSON.stringify(current.credentials)!==JSON.stringify(data.credentials))fail('服务配置已变更，请重新查询。',409);
    if(verify)await verify();
    if(owner&&!canReport(owner))fail('请使用工作台主账号重新登录。',403);
    return reports.offer(response,owner);
  }
  return {sourceId,chat,manage,company,budget,defaults,aiProblem};
}
