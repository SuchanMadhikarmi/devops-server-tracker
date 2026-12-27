const {chromium}=require('playwright-core');const [,,url,bin]=process.argv;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{const p=await b.newPage({viewport:{width:1440,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.addInitScript(()=>localStorage.setItem('trk-psz','0')); /* all rows on one page */
await p.goto(url);await p.locator('input').nth(0).fill('admin');await p.locator('input[type=password]').first().fill('scratch-pass-123');await p.keyboard.press('Enter');await p.waitForSelector('#rows tr');
await p.locator('.tabs [data-tab=bill]').click();const all=()=>p.locator('#billStats [data-bst=""] b').innerText().then(Number),rows=()=>p.locator('#bRows tr[data-sid]').count(),types=()=>p.locator('#bRows tr[data-sid] td:nth-child(3)').allInnerTexts();
const tot=await all();ok(await p.locator('#bHead th').nth(2).innerText()==='Type','Type column shown');ok(await rows()===tot,'all rows '+tot);
await p.locator('#bType').selectOption('Shared');const sh=await rows();ok(sh>0&&(await types()).every(t=>t==='Shared'),'Shared only '+sh);ok(await all()===sh,'counts follow the type');
const names=await p.locator('#bSrv option').allInnerTexts();ok(names[0]==='All shared servers'&&names.length===4,'server list narrowed '+names.join(', '));await p.screenshot({path:'v-bill-type.png'});
await p.locator('#bSrv').selectOption({index:1});ok(await all()===await rows(),'counts follow the server');
await p.locator('#bType').selectOption('Dedicated');ok(await p.locator('#bSrv').inputValue()==='','a server of the other type is cleared');const de=await rows();ok((await types()).every(t=>t==='Dedicated')&&sh+de===tot,'Dedicated only '+de);
const [d]=await Promise.all([p.waitForEvent('download'),p.locator('#bCsv').click()]);const csv=require('fs').readFileSync(await d.path(),'utf8').split('\n');ok(csv[0].includes('"Type"')&&csv.length===de+1&&!csv.some(l=>l.includes('"Shared"')),'CSV has type and follows the filter');
ok(await p.evaluate(()=>[...document.querySelectorAll('#bRows td')].every(t=>t.scrollWidth<=t.clientWidth+1)),'nothing clipped');ok(!errs.length,'no JavaScript errors '+errs);
}finally{await b.close()}})().catch(e=>{console.error('Error '+e.message.slice(0,400));process.exit(1)});
