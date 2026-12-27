const {chromium}=require('playwright-core');const [,,url,bin]=process.argv;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{
const p=await b.newPage({viewport:{width:1440,height:900},acceptDownloads:true});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.addInitScript(()=>localStorage.setItem('trk-psz','0')); /* all rows on one page */
await p.goto(url);await p.locator('input').nth(0).fill('admin');await p.locator('input[type=password]').first().fill('scratch-pass-123');await p.keyboard.press('Enter');await p.waitForSelector('#rows tr');
const api=async()=>(await (await p.request.get(url+'/api/servers')).json());
// seed varied billing records in the copy
const h=(await api()).find(s=>s.name==='hosting-shared-03'),n=h.clients,was=JSON.parse(JSON.stringify(h));
const rec=(client,billing,from,to,removed='')=>({client,added:'2026-01-01',removed,billing,billedFrom:from,billedTo:to});
h.clientLog=[rec(n[0],'Yes','2026-02-01',''),rec(n[1],'Yes','2026-02-01',new Date(Date.now()+14*864e5).toISOString().slice(0,10)),rec(n[2],'Yes','2026-02-01','2026-06-30'),rec(n[3],'No','',''),rec('Old Co','Yes','2026-02-01','','2026-03-01')];
await p.request.put(url+'/api/servers/'+h.id,{data:{...h,_was:was},headers:{Origin:url}});await p.reload();await p.waitForSelector('#rows tr');
await p.locator('.tabs [data-tab=bill]').click();
ok(await p.locator('#billMain').isVisible()&&!(await p.locator('#invMain').isVisible())&&!(await p.locator('#anaMain').isVisible()),'Billing page shows on its own');
const rows=()=>p.locator('#bRows tr[data-sid]').count(),card=k=>p.locator(`[data-bst="${k}"] b`).innerText();
const all=await rows();ok(all>=5,'lists '+all+' records');
console.log('GOT',await card('Enabled'),await card('Ending soon'),await card('Ended'),await card('Stopped'),'| not set up',await card('Not set up'));const extra=+await card('Not set up');
ok(await card('Enabled')==='2'&&await card('Ending soon')==='1'&&await card('Ended')==='1'&&await card('Stopped')==='1','status cards count correctly');
await p.screenshot({path:'12-billing.png'});
await p.locator('[data-bst="Ended"]').click();ok(await rows()===1,'card filters the table');await p.locator('[data-bst="Ended"]').click();ok(await rows()===all,'click again clears');
await p.fill('#bq','old co');ok(await rows()===1,'search');await p.fill('#bq','');
await p.selectOption('#bSrv',h.id);ok(await rows()===5+extra,'server filter');
await p.locator('[data-bk="billedTo"]').click();ok(await rows()===5+extra,'sorting');
const [d]=await Promise.all([p.waitForEvent('download'),p.locator('#bCsv').click()]);ok(require('fs').readFileSync(await d.path(),'utf8').split('\n').length===6+extra,'CSV export has header + all filtered rows');
await p.locator('#bRows tr[data-sid]').first().click();ok((await p.locator('#dlg h2').innerText()).includes(h.name),'row opens the server');await p.locator('#dlg [data-x]').first().click();
await p.locator('.tabs [data-tab=ana]').click();ok(await p.locator('#anaMain').isVisible()&&!(await p.locator('#billMain').isVisible()),'Analytics still works');
await p.locator('.tabs [data-tab=off]').click();ok(await p.locator('#invMain').isVisible()&&!(await p.locator('#billMain').isVisible()),'Inactive servers still works');
await p.locator('.tabs [data-tab=inv]').click();ok(await p.locator('#rows tr').count()>0,'Inventory still works');
ok(!errs.length,'no JavaScript errors '+errs.join('; '));
}finally{await b.close()}})().catch(e=>{console.error(e.message.slice(0,500));process.exit(1)});
