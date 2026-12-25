// front screen of every client and lawyer module, from the LOCAL demo app
import { APP, login, openBrowser, sleep } from "./recorder.mjs";
import fs from "node:fs";
const out="out/mods/";fs.mkdirSync(out,{recursive:true});
const J={client:["dashboard","intake","lawyers","appointments","tracking","chat","documents","agreements"].map(x=>["c-"+x,"/"+x]),
lawyer:[["l-dashboard","/lawyer"],...["appointments","cases","clients","causelist","ai-assistant","doc-automation","documents","vault","review-requests","agreements","caselaw","payments","tools"].map(x=>["l-"+x,"/lawyer/"+x])]};
const go=async(who,label)=>{const {browser,page}=await openBrowser();try{await page.setViewportSize({width:1440,height:900});await login(page,label);
for(const [n,u] of J[who]){await page.goto(APP+u,{waitUntil:"domcontentloaded"});await page.waitForLoadState("networkidle",{timeout:7000}).catch(()=>{});await page.evaluate(()=>document.fonts.ready);await sleep(1800);await page.addStyleTag({content:"#rec-cursor,[data-rec-cursor]{display:none!important}"});await page.screenshot({path:out+n+".png"});console.log(n,new URL(page.url()).pathname+new URL(page.url()).search)}}catch(e){console.log(who,"ERR",e.message.slice(0,300))}finally{await browser.close()}};
await Promise.all([go("client",process.argv[2]),go("lawyer","Demo lawyer (with data)")]);
