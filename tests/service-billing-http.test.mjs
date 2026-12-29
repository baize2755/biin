// The local workbench alone authenticates browser roles. A non-owner must not
// reach any network billing operation, even if they can manage company settings.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {firstOwnerFixture,firstOwnerForm,setupPath} from './first-owner-https-fixture.mjs';
const post=(body,headers)=>({method:'POST',headers,body});
function session(response,prefix='/ledger'){
  assert.equal(response.status,200);
  const cookie=response.headers['set-cookie'].find(value=>value.split(/;\s*/).includes('Path='+prefix));
  return {Cookie:cookie.split(';')[0]};
}
test('服务点仅允许主账号同源请求，其他管理员和跨站访问均不能读取或操作账单', {timeout:60000},async t=>{
  const app=await firstOwnerFixture(t);
  if(!app)return;
  const setup=session(await app.public(setupPath,post({token:await app.issue()})),setupPath);
  const owner=session(await app.public(setupPath+'/complete',post(firstOwnerForm,setup)));
  const invite=await app.public('/ledger/api/accounts',post({action:'invite',username:'billing-admin',displayName:'合成管理账号',roles:['admin']},owner));
  const admin=session(await app.public('/ledger/auth/activate',post({token:invite.data.activationToken,password:'QA-synthetic-billing-role-42'})));
  const path='/ledger/api/opc/billing';
  const request=(headers,action='status')=>app.public(path,post({action,platform:'web'},headers));
  assert.equal((await request()).status,401);
  assert.equal((await request({...owner,Origin:'https://example.invalid'})).status,403);
  assert.equal((await request({...owner,'Sec-Fetch-Site':'cross-site'})).status,403);
  assert.equal((await app.public(path+'?payment=1',post({action:'status',platform:'web'},owner))).status,403);
  assert.equal((await request({...owner,'Content-Type':'text/plain'})).status,415);
  assert.equal((await app.public(path,{headers:owner})).status,405);
  for(const action of ['status','order','verify','invoice','accept']){
    const response=await request(admin,action);
    assert.equal(response.status,403);
    assert(!Object.hasOwn(response.data,'orders'));
  }
  assert.equal((await request(owner)).status,409); // valid account, no connected network yet
});
