// Public, read-only, built-in help. The allowlist contains no workspace paths or account data.
import fs from 'node:fs';
import {pipeline} from 'node:stream/promises';

const directory=new URL('./public/guide/',import.meta.url);
const files=new Map([
 ['index.html','text/html; charset=utf-8'],['reader.js','text/javascript; charset=utf-8'],
 ['reader.css','text/css; charset=utf-8'],['manual.pdf','application/pdf']
]);
for(const source of ['core','details']){
 const info=JSON.parse(fs.readFileSync(new URL(source+'.json',directory),'utf8'));
 for(const name of Object.keys(info)){
  if(/^[a-zA-Z][a-zA-Z0-9-]{0,48}$/.test(name))files.set(name+'.png','image/png');
 }
}
// Both readers use the same exact file names. The legacy offline shell
// only needs illustrations and the PDF, never the standalone reader scripts.
export async function guideAsset(name){
 const mime=files.get(name);
 if(!mime)return null;
 const file=new URL(name,directory);
 const stat=await fs.promises.lstat(file).catch(()=>null);
 return stat?.isFile()?{file,mime,size:stat.size}:null;
}
export async function publicGuide(req,res,pathname){
 const headers={
  'Cache-Control':'no-cache','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"
 };
 if(!['HEAD','GET'].includes(req.method)){res.writeHead(405,{...headers,Allow:'GET, HEAD'});return res.end()}
 if(pathname==='/guide'){res.writeHead(302,{...headers,Location:'/ledger/guide/'});return res.end()}
 const name=pathname.slice('/guide/'.length)||'index.html';
 const asset=await guideAsset(name);
 if(!asset){res.writeHead(404,headers);return res.end()}
 const {file,mime,size}=asset;
 if(name==='manual.pdf')headers['Content-Disposition']='attachment; filename="BIIN-OPC-Guide.pdf"';
 res.writeHead(200,{...headers,'Content-Type':mime,'Content-Length':size});
 if(req.method==='HEAD')return res.end();
 await pipeline(fs.createReadStream(file),res);
}
