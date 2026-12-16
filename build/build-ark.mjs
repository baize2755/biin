import {build} from 'esbuild';
import fs from 'node:fs';
await build({
 stdin:{contents:'export {default} from "openai";',resolveDir:process.cwd(),sourcefile:'ark-sdk.mjs'},
 platform:'node',target:'node24',bundle:true,format:'esm',minify:true,legalComments:'inline',
 banner:{js:'import {createRequire as sdkRequire} from "node:module";const require=sdkRequire(import.meta.url);'},
 outfile:'desktop/vendor/openai-sdk.mjs'
});
fs.copyFileSync('node_modules/openai/LICENSE','desktop/vendor/openai-LICENSE.txt');
