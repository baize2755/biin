// Ship the same bounded image readers with the offline, cloud and OTA distributions.
import fs from 'node:fs';
import {build} from 'esbuild';
const dir='desktop/vendor/thumbnail';
fs.mkdirSync(dir,{recursive:true});
await build({stdin:{contents:`
  export {default as decodeJpeg} from 'jpeg-js/lib/decoder.js';
  export {default as decodePng} from 'pngjs/lib/parser-sync.js';
  export {init as initWebp,default as decodeWebp} from '@jsquash/webp/decode.js';
`,resolveDir:process.cwd(),sourcefile:'thumbnail.mjs'},platform:'node',target:'node24',bundle:true,
 format:'esm',minify:true,legalComments:'inline',banner:{js:'import {createRequire} from "node:module";const require=createRequire(import.meta.url);'},
 outfile:dir+'/decoders.mjs'});
fs.copyFileSync('node_modules/@jsquash/webp/codec/dec/webp_dec.wasm',dir+'/webp_dec.wasm');
fs.chmodSync(dir+'/webp_dec.wasm',0o644);
const notices=['jpeg-js','pngjs','@jsquash/webp'].map(pkg=>pkg+'\n'+fs.readFileSync('node_modules/'+pkg+'/LICENSE','utf8'));
notices.push('libwebp\n'+fs.readFileSync('node_modules/@jsquash/webp/codec/LICENSE.codec.md','utf8'));
fs.writeFileSync(dir+'/LICENSE',notices.join('\n\n').replace(/[ \t]+$/gm,'').trimEnd()+'\n');
