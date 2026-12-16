import {parentPort,workerData} from 'node:worker_threads';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {once} from 'node:events';
const base=workerData.program;
const {server,initialActivation,shutdownForUpdate}=await import(pathToFileURL(path.join(base,'cloud','server.mjs')).href);
if(!server.listening)await once(server,'listening');
const {VERSION}=await import(pathToFileURL(path.join(base,'lib','ledger.mjs')).href);
parentPort.postMessage({type:'ready',initialActivation,version:VERSION});
parentPort.on('message',async m=>{
 if(m==='stop'){await shutdownForUpdate();parentPort.postMessage({type:'stopped'});process.exit(0)}
});