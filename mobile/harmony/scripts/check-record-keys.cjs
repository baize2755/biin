// Huawei arkts-no-untyped-obj-literals: explicit Record literals need string keys.
// This focused AST rule is not a substitute for Huawei's ArkTS compiler.
const fs=require('node:fs'),path=require('node:path');
const tsc=process.env.TSC_PATH?path.resolve(process.env.TSC_PATH):path.resolve(__dirname,'../../../node_modules/typescript/lib/tsc.js');
const ts=require(path.join(path.dirname(tsc),'typescript.js'));
function recordKeyProblems(file,source){
 const adapted=source.replace(/\bstruct(?=\s+\w+\s*\{)/g,'class '); // same length, keeps diagnostic positions
 const tree=ts.createSourceFile(file,adapted,ts.ScriptTarget.Latest,true),problems=[];
 function visit(node){
  if((ts.isVariableDeclaration(node)||ts.isPropertyDeclaration(node)||ts.isParameter(node))&&node.type&&ts.isTypeReferenceNode(node.type)&&node.type.typeName.getText(tree)==='Record'&&node.initializer&&ts.isObjectLiteralExpression(node.initializer)){
   const bare=node.initializer.properties.filter(p=>(ts.isPropertyAssignment(p)||ts.isShorthandPropertyAssignment(p))&&ts.isIdentifier(p.name));
   if(bare.length){const at=tree.getLineAndCharacterOfPosition(node.initializer.getStart(tree));problems.push({file,line:at.line+1,column:at.character+1,keys:bare.map(p=>p.name.text),replacements:bare.map(p=>({start:p.getStart(tree),end:ts.isShorthandPropertyAssignment(p)?p.end:p.name.end,value:JSON.stringify(p.name.text)+(ts.isShorthandPropertyAssignment(p)?':'+p.name.text:'')}))});}
  }
  ts.forEachChild(node,visit);
 }
 visit(tree);return problems;
}
function appSources(root){return fs.readdirSync(root,{withFileTypes:true}).flatMap(e=>e.isDirectory()?appSources(path.join(root,e.name)):/\.(ets|ts)$/.test(e.name)?[path.join(root,e.name)]:[]);}
module.exports={recordKeyProblems,appSources};
if(require.main===module){const root=path.resolve(__dirname,'../entry/src/main/ets'),files=appSources(root),problems=files.flatMap(f=>recordKeyProblems(f,fs.readFileSync(f,'utf8')));for(const p of problems)console.error(path.relative(root,p.file)+':'+p.line+':'+p.column+' Record键名需加引号：'+p.keys.join(','));if(problems.length)process.exitCode=1;else console.log('Record键名专项检查通过：扫描'+files.length+'个应用源文件。该检查不等于真实ArkTS构建。');}
