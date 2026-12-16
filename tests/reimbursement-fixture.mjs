import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {DEFAULTS} from '../lib/ledger.mjs';

export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
export const railway = {
    kind:'receipt',voucherType:'receipt',documentTitle:'电子发票（铁路电子客票）',invoiceNumber:'00123456789012345678',
    issueDate:'2026-11-25',serviceDate:'2026年11月22日',currency:'￥',totalAmount:'￥299.00',taxAmount:null,
    travel:{from:'杭州',to:'北京',train:'D18'},confidence:{invoiceNumber:.97,issueDate:.96,serviceDate:.98,totalAmount:.99,travel:.95},
};
export const parkingReceipt = {
    kind:'receipt',voucherType:'receipt',documentTitle:'停车收费收据',paymentDate:'2026-11-20',
    payee:{name:'样例停车场'},payer:{name:'样例垫付人'},summary:'剧组停车费',totalAmount:30,taxAmount:1.7,currency:'CNY',
    confidence:{paymentDate:.96,totalAmount:.99,payee:.96,payer:.98,summary:.97,taxAmount:.97},
};
export const transferProof = {
    kind:'other',documentTitle:'支付成功',paymentDate:'2026-11-22',payee:{name:'样例道具店'},summary:'道具付款',
    totalAmount:70,currency:'RMB',paymentState:'paid',confidence:{paymentDate:.96,totalAmount:.99,payee:.96,summary:.97},
};
const mixedVouchers = {1:railway,2:parkingReceipt,4:transferProof};
const receiptReply = (marker) => {
    const amounts = {6:600,3:320,9:30};const total=amounts[marker];
    return {model:'测试豆包',result:{warnings:[],documents:[{kind:'invoice',invoiceNumber:'0000000000000000000'+marker,
        issueDate:'2026-11-07',currency:'CNY',totalAmount:total,netAmount:total-6,taxAmount:6,seller:{name:'测试商家 '+marker},
        confidence:{totalAmount:1,taxAmount:1,invoiceNumber:1,date:1,seller:1,summary:1},summary:{6:'摄制组住宿',3:'拍摄道具',9:'剧组停车'}[marker]||'费用凭证'}]}};
};

export async function useServer(fn) {
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'filmledger-reimburse-'));
    let modelCalls=0, pdfCalls=0;
    const ai=http.createServer(async(req,res)=>{
        res.setHeader('content-type','application/json');
        if(req.url==='/internal/ledger/external-receipt'){
            if(req.headers['x-ledger-bridge']!=='t'.repeat(48)||req.headers.authorization||req.headers.cookie){res.statusCode=401;return res.end('{}');}
            const chunks=[];for await(const chunk of req)chunks.push(chunk);
            const input=JSON.parse(Buffer.concat(chunks));
            assert.deepEqual(Object.keys(input),['images']);
            assert.deepEqual(Object.keys(input.images[0]).sort(),['data','mime']);
            const marker=Buffer.from(input.images[0].data,'base64').at(-1);
            modelCalls++;
            if(marker===7){res.statusCode=503;return res.end('{}');}
            if(marker===5){
                const response=receiptReply(6);response.result.documents.push(receiptReply(3).result.documents[0]);
                return res.end(JSON.stringify(response));
            }
            if(mixedVouchers[marker])return res.end(JSON.stringify({result:{documents:[mixedVouchers[marker]],warnings:[]}}));
            const fixture=[6,3,9].includes(marker)?marker:(pdfCalls++%2===0?6:3);
            await new Promise(resolve=>setTimeout(resolve,220));
            return res.end(JSON.stringify(receiptReply(fixture)));
        }
        const role=req.headers.authorization==='Bearer companion'?'companion':
            req.headers.authorization==='Bearer web-test' || (req.headers.cookie==='test=harmony' && (req.method==='GET' || req.headers['x-csrf-token']==='harmony-test')) ? 'admin' : '';
        if(!role){res.statusCode=401;return res.end('{}');}
        if(req.url.endsWith('/auth'))return res.end(JSON.stringify({id:req.headers.cookie?'phone-reviewer':'web-reviewer',role}));
        if(req.url.endsWith('/receipt-status'))return res.end(JSON.stringify({configured:true,model:'测试豆包',connection_id:'test-only'}));
        if(req.url.endsWith('/receipts')){
            const chunks=[];for await(const chunk of req)chunks.push(chunk);
            const input=JSON.parse(Buffer.concat(chunks));const marker=Buffer.from(input.images[0].data,'base64').at(-1);
            modelCalls++;
            return res.end(JSON.stringify(receiptReply(marker)));
        }
        res.statusCode=404;res.end('{}');
    });
    ai.listen(0,'127.0.0.1');await once(ai,'listening');
    const child=spawn(process.execPath,['cloud/server.mjs'],{cwd:new URL('..',import.meta.url),
        env:{...process.env,LEDGER_DATA_DIR:dir,LEDGER_BRIDGE_TOKEN:'t'.repeat(48),AI_INTERNAL_URL:'http://127.0.0.1:'+ai.address().port,LEDGER_PORT:'0'},stdio:['ignore','pipe','pipe']});
    let error='';child.stderr.on('data',chunk=>{error+=chunk;});
    try {
        const port=await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>reject(Error(error||'ledger startup timed out')),8000);
            child.once('exit',()=>{clearTimeout(timer);reject(Error(error));});
            child.stdout.on('data',value=>{const match=String(value).match(/port=(\d+)/);if(match){clearTimeout(timer);resolve(Number(match[1]));}});
        });
        const web={Authorization:'Bearer web-test'},phone={Cookie:'test=harmony','X-CSRF-Token':'harmony-test'};
        async function request(route, options={}){return fetch('http://127.0.0.1:'+port+route,{...options,headers:options.headers??web,signal:AbortSignal.timeout(6000)});}
        function post(route,body,headers=web){return request(route,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});}
        async function ok(response){const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));return body;}
        async function records(){return ok(await request('/api/data'));}
        async function put(...rows){const {revision}=await records();return ok(await post('/api/data',{revision,ops:rows.map(record=>({action:'save',record}))}));}
        async function upload(name,marker,headers=web){const form=new FormData();form.append('file',new File([png,Uint8Array.of(marker)],name,{type:'image/png'}));
            return ok(await request('/api/files',{method:'POST',headers,body:form}));}
        await put({...DEFAULTS,id:'settings',kind:'settings',name:'测试制作公司',taxId:'910000TEST',city:'杭州',accounting:'小企业会计准则',
            small:'否',half:'否',eduExempt:'否',taxConfirmed:true,startDate:'2026-10-01'},
            {id:'advancer',kind:'contact',name:'垫付人甲',role:'制片 / 员工'},
            {id:'project',kind:'project',code:'pending',name:'样例拍摄',contract:0,budget:10000,rate:6,status:'制作中'},
            {id:'capital',kind:'entry',doc:'CAP-001',type:'capital',date:'2026-10-01',amount:'3000',contactId:'advancer',evidence:'齐全'});
        await fn({port,dir,request,post,ok,records,put,upload,web,phone,modelCalls:()=>modelCalls});
    } finally {
        if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await once(child,'exit').catch(()=>{});}
        ai.closeAllConnections();await new Promise(resolve=>ai.close(resolve));fs.rmSync(dir,{recursive:true,force:true});
    }
}

