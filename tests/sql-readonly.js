const {chromium}=require('playwright-core'),fs=require('fs');const [,,url,bin,T]=process.argv;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{const p=await b.newPage({viewport:{width:1440,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto(url);await p.locator('input').nth(0).fill('admin');await p.locator('input[type=password]').first().fill('scratch-pass-123');await p.keyboard.press('Enter');await p.waitForSelector('#rows tr');await p.waitForTimeout(400);
ok(!(await p.locator('#add').isVisible()),'read-only: Add server hidden');ok((await p.locator('#me').innerText()).includes('read-only data'),'read-only shown under the name');
await p.locator('#rows tr').first().click();ok(!(await p.locator('#dlg [data-edit]').isVisible())&&await p.locator('#dlg [data-close],#dlg button').first().count()===1,'details open without Edit');await p.keyboard.press('Escape');
await p.locator('.acct').click();ok(await p.locator('#usersBtn').isVisible(),'admin can still manage users');await p.locator('.acct').first().click({position:{x:20,y:10}}).catch(()=>{});
fs.writeFileSync(T+'/down','');await p.reload();await p.waitForTimeout(900);const t=await p.locator('#alerts').innerText();ok(/Cannot reach SQL Server/.test(t),'database down is shown on the page: '+t);await p.screenshot({path:'v-sql-down.png'});ok(!errs.length,'no JavaScript errors '+errs);
}finally{await b.close()}})().catch(e=>{console.error('Error '+e.message.slice(0,400));process.exit(1)});
