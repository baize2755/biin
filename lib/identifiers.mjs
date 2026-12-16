export function projectSequence(records,floor=0){
 let value=Number.isSafeInteger(floor)&&floor>=0?floor:0;
 for(const record of records){const m=record?.kind==='project'&&/^P(\d+)$/.exec(String(record.code||''));if(m){const n=Number(m[1]);if(Number.isSafeInteger(n))value=Math.max(value,n);}}
 return value;
}
export function projectCode(number){if(!Number.isSafeInteger(number)||number<1||number>999999999)throw Error('项目编号超出范围');return 'P'+String(number).padStart(3,'0');}
