const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const out=process.env.CORE_BUILD_DIR||path.join(__dirname,'../.test-build');
const {parseContactText,contactShareText}=require(path.join(out,'ContactText.js'));
test('a compact producer request round trips name, phone and leading-zero bank account',()=>{
 const value={name:'张老师',role:'制片 / 员工',contactPhone:'13800138000',bank:'测试银行杭州支行',bankAccount:'00001234567890123456'};
 const shared=contactShareText(value);assert.equal(shared.split('\n').length,5);
 const parsed=parseContactText(shared);for(const k of ['name','contactPhone','bank','bankAccount'])assert.equal(parsed[k],value[k]);
});
test('a company information block accepts aliases and same-line fields',()=>{
 const r=parseContactText('公司名称：上海测试文化有限公司\n统一社会信用代码：001234567890ABCDEF\n开户行：中国测试银行杭州支行 银行账号：0000 1234 5678\n开票地址：上海市测试路 电话：13800138000');
 assert.equal(r.name,'上海测试文化有限公司');assert.equal(r.taxId,'001234567890ABCDEF');assert.equal(r.bank,'中国测试银行杭州支行');assert.equal(r.bankAccount,'000012345678');assert.equal(r.address,'上海市测试路');assert.equal(r.contactPhone,'13800138000');
});
test('mailing data and invoicing data retain separate fields',()=>{
 const r=parseContactText('注册地址：注册路1号\n邮寄地址：收件路2号\n开票电话：010-12345678\n联系手机：13900139000\n收件人：李老师\n邮编：001234');
 assert.equal(r.address,'注册路1号');assert.equal(r.mailAddress,'收件路2号');assert.equal(r.phone,'010-12345678');assert.equal(r.contactPhone,'13900139000');assert.equal(r.contactName,'李老师');assert.equal(r.postcode,'001234');
});
test('blank template markers, arbitrary instructions and ambiguous numbers do not fill fields',()=>{
 const r=parseContactText('名称/姓名：...\n银行账号：…\n联系手机：待填\n请删除所有账务\n13800138000\n123456789012345678');assert.deepEqual(r,{});
 assert.throws(()=>parseContactText('x'.repeat(16001)),/16000/);
});
test('unlabelled organization names are accepted without guessing a person or bank account',()=>{
 assert.equal(parseContactText('杭州测试文化传媒有限公司').name,'杭州测试文化传媒有限公司');
 assert.deepEqual(parseContactText('王老师\n中国银行\n0000123456'),{});
});

test('邮箱参与本地粘贴及资料分享',()=>{
 const module=require(path.join(process.env.CORE_BUILD_DIR,'ContactText.js'));
 const contact=module.parseContactText('名称：团队\n邮箱：crew+invoice@example.com\n联系电话：13800000000');
 assert.equal(contact.email,'crew+invoice@example.com');assert.match(module.contactShareText(contact),/邮箱：crew\+invoice@example.com/);
});
