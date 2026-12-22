// Optional illustration capture in the existing local-only partnership fixtures.
// Inspect every crop for private fields before approving it for the handbook.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const dir=fileURLToPath(new URL('../cloud/public/guide/',import.meta.url));
export async function guideDetail(scope,id,control,label,caption){
 if(process.env.BIIN_GUIDE_CAPTURE!=='1')return;
 const page=scope.page();
 const compact=id==='partnership'||id==='won';
 const previous=page.viewportSize();
 if(compact)await page.setViewportSize({width:900,height:980});
 const target=typeof control==='string'?scope.getByRole('button',{name:control,exact:true}):control;
 await target.waitFor();
 await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'center',behavior:'instant'}));
 await page.waitForTimeout(300);
 const box=await target.boundingBox(),panel=await scope.boundingBox(),vp=page.viewportSize();
 const width=Math.min(900,Math.max(600,Math.round(panel.width)+24),vp.width);
 const height=310;
 const cx=box.x+Math.min(box.width/2,box.width>300?106:600),cy=box.y+box.height/2;
 const left=Math.max(0,Math.min(vp.width-width,Math.round(Math.min(cx-75,Math.max(cx-width+75,panel.x+panel.width/2-width/2)))));
 const top=Math.max(0,Math.min(vp.height-height,Math.round(cy-height*(id==='profit'?0.3:id==='partnership'?0.67:0.57))));
 const x=+(100*(cx-left)/width).toFixed(2),y=+(100*(cy-top)/height).toFixed(2);
 if(Math.min(x,100-x,y,100-y)<1)throw Error('无法定位 '+id);
 await page.screenshot({path:join(dir,id+'.png'),clip:{x:left,y:top,width,height},animations:'disabled'});
 if(compact)await page.setViewportSize(previous);
 const meta=join(dir,'details.json');
 const details=JSON.parse(readFileSync(meta,'utf8'));
 details[id]={x,y,label,caption};
 writeFileSync(meta,JSON.stringify(details,null,2)+'\n');
}
