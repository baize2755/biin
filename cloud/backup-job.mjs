import {parentPort,workerData} from 'node:worker_threads';
import {onlineBackup} from '../lib/online-backup.mjs';

// Password travels only through the worker channel; never echo a filesystem error.
try {
  const progress = ({phase,done,total,files}) => parentPort.postMessage({phase,done,total,files});
  const {files} = await onlineBackup({...workerData,progress});
  parentPort.postMessage({ready:true,files});
} catch (e) {
  const space = e.code==='ENOSPC' || /空间不足/.test(e.message);
  parentPort.postMessage({failed:true,space});
} finally {
  workerData.password=null;
}
