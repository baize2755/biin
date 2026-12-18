const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const out=process.env.CORE_BUILD_DIR;
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
const drive=require(path.join(out,'Drive.js'));

const id='310be082-e431-4cce-9efd-616c369aa56d';
const adoptedId='d177c492-fc1a-4918-85ab-d685891a0020';
const another='a227f143-545b-4c05-8b9b-fe51b5b83a36';
const item={id,name:'住宿发票.pdf',mime:'application/pdf',size:3072,private:true,folderId:'folder',at:'2026-11-26T12:00:00Z'};
const grants=['accounts.manage','settings.manage','finance.read','procurement.approve'];

test('云盘按工作室管理员权限开放，员工和权限不完整账号无法打开',()=>{
 assert.equal(drive.driveGrant(JSON.stringify([['admin'],grants])),true);
 assert.equal(drive.driveGrant(JSON.stringify([['employee'],grants])),false);
 assert.equal(drive.driveGrant(JSON.stringify([['admin'],grants.slice(0,3)])),false);
 assert.equal(drive.driveGrant('corrupt'),false);
});

test('资料列表保留项目关联，票据筛选排除回收站和不支持的原件',()=>{
 const data=drive.driveState({files:[{...item,originalName:'旅店票据.pdf',autoTags:['差旅']},
  {...item,id:another,private:false,trash:true},{...item,id:'../../foreign'}],
  projectFolders:[{id:'project',name:'合成项目'}],links:[{fileId:id,projectId:'project'}]});
 assert.deepEqual(drive.filterDrive(data,'internal','folder','project','发票').map(file=>file.id),[id]);
 assert.deepEqual(drive.filterDrive(data,'trash','','','').map(file=>file.id),[another]);
 assert.deepEqual(drive.filterDrive(data,'all','','another-project',''),[]);
 assert.deepEqual(drive.filterDrive(data,'all','','','旅店').map(file=>file.id),[id]);
 assert.deepEqual(drive.filterDrive(data,'all','','','差旅').map(file=>file.id),[id]);
 const file=data.files[0];
 assert.equal(drive.pickerAccepts(file,true,true,false),true);
 assert.equal(drive.pickerAccepts(file,true,true,true),false);
 assert.equal(drive.pickerAccepts({...file,size:9*1024*1024},true,true,false),false);
 assert.equal(drive.pickerAccepts({...file,size:9*1024*1024},true,true,false,drive.DRIVE_LIMIT),true);
 assert.equal(drive.pickerAccepts({...file,mime:'text/html'},true,true,false),false);
 assert.equal(drive.pickerAccepts({...file,trash:true},false,false,false),false);
 assert.equal(drive.sameDriveItem(file,{...file,internal:false}),false);
});

function clientService(){
 const file=path.join(__dirname,'../entry/src/main/ets/services/DriveService.ets');
 const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:'DriveService.ts',reportDiagnostics:true,
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
 assert.deepEqual(compiled.diagnostics,[]);
 const resolve=name=>name.startsWith('@kit.')||name==='./AppController'||name==='./CloudClient' ? {} :
  require(path.join(out,path.basename(name)+'.js'));
 const module={exports:{}};
 vm.runInThisContext('(function(exports, require, module){'+compiled.outputText+'\n})')(module.exports,resolve,module);
 return module.exports;
}

test('云盘附件选择仅提交原件 ID，服务端转换为独立财务附件记录',async()=>{
 const {adoptDriveFile,sharedDriveLink}=clientService();
 const calls=[];
 const file=drive.driveState({files:[item]}).files[0];
 const client={async workspacePost(url,data){calls.push([url,data]);return {id:adoptedId,name:item.name,size:item.size};}};
 assert.deepEqual(await adoptDriveFile(client,file),{id:adoptedId,name:item.name,size:item.size});
 assert.deepEqual(calls,[['/ledger/api/drive/adopt',{id}]]);
 await assert.rejects(()=>adoptDriveFile(client,{...file,trash:true}),/已移除/);
 await assert.rejects(()=>adoptDriveFile(client,{...file,size:item.size+1}),/已经改变/);
 const origin='https://work.example';
 const link=origin+'/ledger/share/d/'+'x'.repeat(43);
 assert.equal(sharedDriveLink({url:link},origin),link);
 assert.throws(()=>sharedDriveLink({url:link},'https://different.example'),/不一致/);
});
