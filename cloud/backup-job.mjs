import {parentPort,workerData} from 'node:worker_threads';
import {onlineBackup} from '../lib/online-backup.mjs';

// Password travels only through the worker channel; never echo a filesystem error.
try {
  const progress = ({phase,done,total,files}) => parentPort.postMessage({phase,done,total,files});
  const {purpose,root,owner}=workerData;
  const {targetStamp,verifyPortableBackup}=purpose?await import('../lib/workspace-replacement.mjs'):{};
  const stamp=purpose==='reset'?targetStamp(root,'reset',owner):undefined;
  const {files} = await onlineBackup({...workerData,progress});
  if(purpose)await verifyPortableBackup(workerData);
  if(stamp&&targetStamp(root,'reset',owner)!==stamp)throw Error('数据变化');
  parentPort.postMessage({ready:true,files,stamp});
} catch (e) {
  const space = e.code==='ENOSPC' || /空间不足/.test(e.message);
  parentPort.postMessage({failed:true,space,changed:e.message==='数据变化'});
} finally {
  workerData.password=null;
}
