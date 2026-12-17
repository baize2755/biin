const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const modulePath=path.join(process.env.CORE_BUILD_DIR||path.join(__dirname,'../.test-build'),'DateFields.js');
const {pickerDate,pickedValue,calendarStart,calendarEnd}=require(modulePath);

test('date picker seeds existing leap dates and month filters without inventing a day',()=>{
 assert.equal(pickedValue(pickerDate('2024-02-29')),'2024-02-29');
 const month=pickerDate('2026-11',true);assert.equal(month.getDate(),1);assert.equal(pickedValue(month,true),'2026-11');
});
test('empty, malformed and impossible dates only change the picker seed, never normalize the form',()=>{
 const today=new Date(2026,10,4,12);
 for(const value of ['', '2026-02-30', '2026-13-01', '2026-1-01', 'invoice.pdf']) assert.equal(pickedValue(pickerDate(value,false,today)),'2026-11-04');
 assert.equal(pickedValue(new Date(NaN)),'');assert.equal(pickedValue(new Date(2200,0,1)),'');
});
test('picker seed stays inside the system calendar range',()=>{
 assert.equal(pickerDate('1800-01-01').getTime(),calendarStart().getTime());
 assert.equal(pickerDate('2200-01-01').getTime(),calendarEnd().getTime());
});
for(const zone of ['Asia/Shanghai','America/Los_Angeles','Pacific/Auckland']) test('local calendar dates do not shift a day in '+zone,()=>{
 const code='const d=require(process.argv[1]); console.log(d.pickedValue(d.pickerDate("2026-11-04"))); console.log(d.pickedValue(new Date(2026,10,4,0,0)));';
 const r=spawnSync(process.execPath,['-e',code,modulePath],{encoding:'utf8',env:{...process.env,TZ:zone}});
 assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'2026-11-04\n2026-11-04');
});
