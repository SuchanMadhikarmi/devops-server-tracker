// Edits must survive the app being unreachable, a write error, and being signed out by a restart
const {chromium}=require('playwright-core');const [,,url,bin]=process.argv;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{const p=await b.newPage({viewport:{width:1440,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
const login=async()=>{await p.locator('input').nth(0).fill('admin');await p.locator('input[type=password]').first().fill('scratch-pass-123');await p.keyboard.press('Enter');await p.waitForSelector('#rows tr')};
const stored=async()=>(await (await p.request.get(url+'/api/servers')).json()),owner=async id=>(await stored()).find(s=>s.id===id)?.owner,toast=()=>p.locator('#mode').textContent();
const edit=async(id,v)=>{await p.evaluate(id=>detail(id),id);await p.locator('#dlg [data-edit]').first().click();await p.locator('#f_owner').fill(v);await p.locator('#dlg button',{hasText:/^Save$/}).click()};
const until=async(f,ms=9000)=>{for(const t=Date.now();Date.now()-t<ms;){if(await f())return true;await p.waitForTimeout(200)}return false};
await p.goto(url);await login();await p.waitForTimeout(300);const [a,c]=(await stored()).map(s=>s.id);
await edit(a,'Normal');ok(await until(async()=>await owner(a)==='Normal')&&/^Saved to/.test(await toast()),'normal save: '+await toast());
await p.route('**/api/servers**',r=>r.abort());await edit(a,'While down');await p.waitForTimeout(500);ok(/Not saved yet/.test(await toast()),'app unreachable: '+await toast());
await p.evaluate(()=>pull());await p.waitForTimeout(400);ok(await p.evaluate(id=>S.find(s=>s.id===id).owner,a)==='While down','refresh does not throw the edit away');
await p.unroute('**/api/servers**');ok(await until(async()=>await owner(a)==='While down'),'saved by itself once the app is back');await p.waitForTimeout(200);ok(/^Saved to/.test(await toast()),'warning replaced: '+await toast());
let n=0;await p.route('**/api/servers/**',r=>r.request().method()==='PUT'&&n++===0?r.fulfill({status:500,contentType:'application/json',body:'{"error":"Server error"}'}):r.continue());await edit(a,'After 500');await p.waitForTimeout(400);ok(/Not saved yet/.test(await toast()),'write error: '+await toast());ok(await until(async()=>await owner(a)==='After 500'),'write error: saved on the next try');await p.unroute('**/api/servers/**');
const g=p.route('**/api/servers/**',async r=>{await new Promise(x=>setTimeout(x,500));r.continue()});await g;await edit(a,'First');await edit(a,'Second');ok(await until(async()=>await owner(a)==='Second'),'two quick edits: the last one is kept');await p.unroute('**/api/servers/**');await p.waitForTimeout(700);
await p.request.post(url+'/api/logout',{headers:{Origin:url}});await edit(c,'Signed out');await p.waitForURL('**/login.html');await login();ok(await until(async()=>await owner(c)==='Signed out'),'signed out while saving: the edit is saved after signing in again');
ok((await stored()).length===15,'no server lost or added');ok(!errs.length,'no JavaScript errors '+errs);
}finally{await b.close()}})().catch(e=>{console.error('Error '+e.message.slice(0,500));process.exit(1)});
