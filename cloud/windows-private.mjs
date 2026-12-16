import {execFileSync} from 'node:child_process';
import path from 'node:path';
const system=name=>path.join(process.env.SystemRoot,'System32',name+'.exe');
const options={encoding:'utf8',windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']};
export function ownerOnly(file,isDirectory=false){
 if(process.platform!=='win32')return;
 const uid=execFileSync(system('whoami'),['/user','/fo','csv','/nh'],options).match(/S-1-[0-9-]+/i)?.[0];
 if(!uid)throw Error('无法确认当前 Windows 账号。');
 execFileSync(system('icacls'),[file,'/inheritance:r','/grant:r','*'+uid+':'+(isDirectory?'(OI)(CI)':'')+'(F)'],options);
}