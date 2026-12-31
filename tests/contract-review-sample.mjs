import {writeZip} from '../desktop/archive.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
export function sampleContract(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'incoming-'));
 try{
  const file=path.join(dir,'sample.docx');
  const rows=['品牌设计服务合同','甲方：示例创意社　乙方：________','乙方应免费修改至甲方满意。','甲方确认后付款。','合同总额为人民币 8000 元。'];
  const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+rows.map(t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>';
  writeZip(file,[{name:'[Content_Types].xml',bytes:Buffer.from('<Types/>')},{name:'word/document.xml',bytes:Buffer.from(xml)}]);
  return fs.readFileSync(file);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
