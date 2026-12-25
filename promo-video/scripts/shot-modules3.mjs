import { APP, login, openBrowser, sleep } from "./recorder.mjs";
const {browser,page}=await openBrowser();try{await page.setViewportSize({width:1440,height:900});await login(page,"Demo lawyer (with data)");
const snap=async n=>{await page.mouse.move(1430,200);await sleep(1500);await page.addStyleTag({content:"#rec-cursor,[data-rec-cursor],#__cursor{display:none!important}"});await page.screenshot({path:"out/mods/"+n+".png"});console.log(n)};
await page.goto(APP+"/lawyer/tools/bail");await sleep(2500);await page.locator("main input, input").last().fill("489-F");await snap("l-bail");
await page.goto(APP+"/lawyer/tools/calculators");await sleep(2500);await page.getByPlaceholder(/ad valorem/).fill("800000");await page.locator("button",{hasText:"Calculate court fee"}).click();await snap("l-calc")}catch(e){console.log("ERR",e.message.slice(0,300))}finally{await browser.close()}
