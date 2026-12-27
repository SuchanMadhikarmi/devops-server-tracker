const {chromium}=require('playwright-core');const [,,url,bin]=process.argv;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{
const p=await b.newPage({viewport:{width:1440,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.addInitScript(()=>localStorage.setItem('trk-psz','0')); /* all rows on one page */
await p.goto(url);await p.locator('input').nth(0).fill('admin');await p.locator('input[type=password]').first().fill('scratch-pass-123');await p.keyboard.press('Enter');await p.waitForSelector('#rows tr');
const api=async()=>(await (await p.request.get(url+'/api/servers')).json());const data=await api();
await p.locator('.tabs [data-tab=bill]').click();
const sids=await p.locator('#bRows tr[data-sid]').evaluateAll(r=>new Set(r.map(x=>x.dataset.sid)).size);
ok(sids===data.length,`all ${data.length} servers shown (got ${sids})`);
ok(await p.locator('#bSrv option').count()===data.length+1,'server dropdown lists all servers');
const card=k=>p.locator(`[data-bst="${k}"] b`).innerText();
console.log('cards: not set up',await card('Not set up'),'| servers without clients',await card('No clients'));
await p.screenshot({path:'13-billing.png'});
const h=data.find(s=>s.name==='hosting-shared-03'),before=+await card('Not set up');
await p.selectOption('#bSrv',h.id);await p.locator('#bRows tr[data-sid]').first().click();await p.locator('#dlg [data-edit]').click();
await p.locator('[data-clfound]').click();ok(await p.locator('#clt tr').count()===h.clients.length+before,'button adds the missing clients to the form');
await p.locator('#dlg [data-save]').click();await p.waitForTimeout(2000);
const a=(await api()).find(s=>s.id===h.id);ok(a.clients.length===h.clients.length+before&&a.containers.length===h.containers.length,`saved: ${a.clients.length} clients, containers intact`);
ok(await card('Not set up')==='0','none left as Not set up');
ok(!errs.length,'no JavaScript errors '+errs.join('; '));
}finally{await b.close()}})().catch(e=>{console.error(e.message.slice(0,500));process.exit(1)});
