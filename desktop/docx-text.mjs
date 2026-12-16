// Read nested Word text without flattening/re-serializing the original XML.
// Offsets and lengths are JS UTF-16 positions, matching the saved field anchors.
const decode=s=>s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,v)=>v[0]==='#'?String.fromCodePoint(v[1].toLowerCase()==='x'?parseInt(v.slice(2),16):Number(v.slice(1))):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[v.toLowerCase()]);

function tree(xml){
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('不支持含自定义XML实体的模板');
 const root={name:'',children:[]},stack=[root];let count=0,previous=0,paragraphDepth=0,nested=false;
 const tokens=/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[A-Za-z_][\w:.-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
 for(const m of xml.matchAll(tokens)){
  if(xml.slice(previous,m.index).includes('<'))throw Error('Word XML结构不完整，请另存为.docx后重试');
  const raw=m[0];previous=m.index+raw.length;
  if(raw.startsWith('<!--')||raw.startsWith('<?')||raw.startsWith('<![CDATA['))continue;
  const name=/^<\/?([A-Za-z_][\w:.-]*)/.exec(raw)[1];
  if(raw.startsWith('</')){
   if(!/^<\/[\w:.-]+\s*>$/.test(raw)||stack.length===1||stack.at(-1).name!==name)throw Error('Word XML标签不匹配，请另存为.docx后重试');
   const node=stack.pop();node.closeStart=m.index;node.end=previous;if(name==='w:p')paragraphDepth--;
  }else{
   if(++count>250000||stack.length>256)throw Error('Word结构过于复杂，请拆分合同后上传');
   const selfClosing=/\/\s*>$/.test(raw),node={name,offset:m.index,openEnd:previous,closeStart:previous,end:previous,children:[],selfClosing};
   stack.at(-1).children.push(node);
   if(!selfClosing){if(name==='w:p'){if(paragraphDepth)nested=true;paragraphDepth++;}stack.push(node);}
  }
 }
 if(stack.length!==1||xml.slice(previous).includes('<'))throw Error('Word XML结构不完整，请另存为.docx后重试');
 return {root,nested};
}

function textValue(raw){
 // CDATA is text; only ordinary text portions decode XML entities.
 let value='',pos=0;
 for(const m of raw.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)){value+=decode(raw.slice(pos,m.index))+m[1];pos=m.index+m[0].length;}
 value+=decode(raw.slice(pos));return value;
}

function joinText(parts){
 const out={kind:'text',text:'',runs:[],mirrors:[]};
 for(const p of parts){const shift=out.text.length;out.text+=p.text;out.runs.push(...p.runs.map(r=>({...r,start:r.start+shift,end:r.end+shift})));out.mirrors.push(...p.mirrors.map(m=>({...m,start:m.start+shift,end:m.end+shift,runs:m.runs.map(r=>({...r,start:r.start+shift,end:r.end+shift}))})));}
 return out;
}
function compact(parts){
 const out=[];let text=[];
 const flush=()=>{if(text.length){out.push(joinText(text));text=[];}};
 for(const p of parts){if(p.kind==='text')text.push(p);else{flush();out.push(p);}}flush();return out;
}
const signature=parts=>JSON.stringify(parts.map(p=>p.kind==='text'?['text',p.text]:['paragraph',p.text,signature(p.children)]));
const hasText=parts=>parts.some(p=>p.text.length||(p.children&&hasText(p.children)));
function mergeCopies(primary,copy){
 // Equivalent compatibility branches can split the same text across different runs.
 // Keep every physical XML range so exporting fills both Word representations.
 for(let i=0;i<primary.length;i++){
  const a=primary[i],b=copy[i];
  if(b.text.length)a.mirrors.push({start:0,end:b.text.length,runs:b.runs});
  a.mirrors.push(...b.mirrors);
  if(a.kind==='paragraph')mergeCopies(a.children,b.children);
 }
}
function render(node,xml){
 if(node.name==='w:t'){
  if(node.selfClosing)return [];
  const inner=xml.slice(node.openEnd,node.closeStart);
  if(inner.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g,'').includes('<'))throw Error('Word文字节点结构异常，请另存为.docx后重试');
  const value=textValue(inner),run={start:0,end:value.length,value,offset:node.offset,raw:xml.slice(node.offset,node.end),innerOffset:node.openEnd-node.offset};
  return [{kind:'text',text:value,runs:[run],mirrors:[]}];
 }
 if(node.name==='mc:AlternateContent'){
  const branches=node.children.filter(n=>n.name==='mc:Choice'||n.name==='mc:Fallback').map(n=>compact(n.children.flatMap(c=>render(c,xml))));
  // A branch containing only a raster/vector drawing contributes no editable text.
  const populated=branches.filter(hasText);if(!populated.length)return branches[0]||[];
  const primary=populated[0],key=signature(primary);
  for(const copy of populated.slice(1)){
   if(signature(copy)!==key)throw Error('文本框的Word兼容副本文字不一致，请用Word重新另存为.docx后上传');
   mergeCopies(primary,copy);
  }
  return primary;
 }
 const children=compact(node.children.flatMap(c=>render(c,xml)));
 if(node.name!=='w:p')return children;
 const own=joinText(children.filter(p=>p.kind==='text'));
 return [{...own,kind:'paragraph',children:children.filter(p=>p.kind==='paragraph')}];
}
function flatten(parts,out=[]){for(const p of parts)if(p.kind==='paragraph'){out.push({text:p.text,runs:p.runs,mirrors:p.mirrors});flatten(p.children,out);}return out;}

export function xmlParagraphs(xml){
 const parsed=tree(xml);
 if(parsed.nested)return flatten(render(parsed.root,xml));
 // Existing saved templates used these paragraph indices and text concatenation.
 // Keep their anchors unchanged; only previously rejected nested documents use
 // the structural path and compatibility-copy handling above.
 const out=[];
 for(const pm of xml.matchAll(/<w:p(?:\s[^>]*|)>[\s\S]*?<\/w:p>/g)){
  const runs=[];let text='';
  for(const t of pm[0].matchAll(/<w:t(?:\s[^>]*|)>([\s\S]*?)<\/w:t>/g)){
   const value=decode(t[1]);runs.push({start:text.length,end:text.length+value.length,value,offset:pm.index+t.index,raw:t[0],innerOffset:t[0].indexOf('>')+1});text+=value;
  }
  out.push({text,runs,mirrors:[]});
 }
 return out;
}
