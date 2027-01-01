// Run after Android native host tests with synthetic data, from the repository root.
import {chromium} from 'playwright'
import fs from 'node:fs'
const shots = [['projects','项目','右下角新建'],['project','项目详情','核对后记业务'],['insight-welcome','小星星','查数和操作提示']]
;(async()=>{
 const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium'})
 const page = await browser.newPage({viewport:{width:1420,height:910},deviceScaleFactor:1.5})
 const columns=shots.map(([name,title,caption])=>'<div><header>'+title+'<span>'+caption+'</span></header><img src="data:image/png;base64,'+fs.readFileSync((process.env.BIIN_GUIDE_ANDROID_SHOTS||'mobile/android/app/build/biin-host/screenshots')+'/'+name+'.png').toString('base64')+'"></div>').join("")
 await page.setContent('<!doctype html><meta charset="utf-8"><style>body{margin:0;display:flex;justify-content:space-evenly;font-family:"Noto Sans CJK SC";background:#f4f6fa;color:#162958}div{width:390px}header{font-weight:700;font-size:28px;height:82px;display:flex;align-items:center;gap:19px}span{font-size:23px;color:#465676;font-weight:400}img{display:block;box-sizing:border-box;width:366px;margin:auto;outline:2px solid #b8c4d9;border-radius:22px;box-shadow:0 5px 12px #10294b13}header{padding-left:14px}</style>'+columns)
 await page.evaluate(async()=>{ await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode())) })
 await page.screenshot({path:'cloud/public/guide/mobile.png'})
 await browser.close()
})()
