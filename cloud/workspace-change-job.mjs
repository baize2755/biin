import {parentPort,workerData} from 'node:worker_threads';
import {targetStamp,prepareReplacement} from '../lib/workspace-replacement.mjs';

try {
 const {root,mode,owner,check}=workerData;
 const result=check?targetStamp(root,mode,owner):await prepareReplacement(workerData);
 parentPort.postMessage({result});
} catch(e) {
 const safe=[400,409].includes(e.status);
 const fallback=workerData.check?'无法安全核对工作台，请检查数据和磁盘空间。':
   '未能验证备份。请核对备份密码、文件是否完整和新站版本。原工作台保持不变。';
 parentPort.postMessage({error:safe?e.message:e.code==='ENOSPC'?'磁盘空间不足，请释放空间。':fallback});
} finally {workerData.password=null}
