// Launched only by OpenSSH. The prompt is public. The response travels from
// the workspace's private Unix socket to OpenSSH's anonymous stdout pipe.
import {connect} from 'node:net';

process.exitCode=1;
if(process.argv.length===3&&process.env.SSH_ASKPASS){
  const peer=connect(process.env.SSH_ASKPASS+'.sock');
  const fail=()=>process.exit(1);
  process.stdout.on('error',fail);
  peer.on('error',fail).setTimeout(5000,fail);
  peer.once('data',()=>{process.exitCode=0});
  peer.pipe(process.stdout);
  peer.end(process.argv[2]);
}
