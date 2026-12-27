const {chromium}=require('playwright-core');const [,,url,bin]=process.argv;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{
const p=await b.newPage({viewport:{width:1440,height:900}});const errs=[],bad=[];p.on('pageerror',e=>errs.push(e.message));p.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/api/me'))bad.push(r.status()+' '+r.url())});
const shot=async(n,full)=>{await p.waitForTimeout(700);await p.screenshot({path:`v-${n}.png`,fullPage:!!full})},close=()=>p.locator('#dlg [data-x]').first().click();
await p.goto(url);await shot('login');await p.fill('#u','admin');await p.fill('#p','scratch-pass-123');await p.click('#b');await p.waitForSelector('#rows tr');await p.waitForTimeout(500);
ok(await p.evaluate(()=>document.fonts.check('13px Plex')),'font loaded');
const y=await p.locator('#rows tr').first().evaluate(r=>r.getBoundingClientRect().top);ok(y<500,'server list starts at '+Math.round(y)+'px');await shot('inventory');
for(const w of [1024,1280,1366,1440,1920]){await p.setViewportSize({width:w,height:900});await p.waitForTimeout(150);const c=await p.evaluate(()=>[...document.querySelectorAll('#rows tr')].flatMap(r=>[...r.children].slice(3,6).concat(r.children[7]).filter(td=>td.scrollWidth>td.clientWidth+1||[...td.querySelectorAll('.chip')].some(x=>x.getBoundingClientRect().right>td.getBoundingClientRect().right+1)).map(td=>td.innerText.replace(/\s+/g,' '))));ok(!c.length,'no clipped capacity or status text at '+w+' '+c.slice(0,3).join(' | '))}await p.setViewportSize({width:1440,height:900});
// issue counts verified against data, worked out separately
const chk=await p.evaluate(()=>{const live=S.filter(s=>!['Not working','Decommissioned'].includes(s.status)),t=new Date(new Date().toISOString().slice(0,10)),d=x=>Math.ceil((new Date(x)-t)/864e5);
 const g=k=>+(document.querySelector(`[data-iss=${k}] b`)?.textContent||0);return {past:[g('eolpast'),live.filter(s=>s.osEol&&d(s.osEol)<0).length],soon:[g('eolsoon'),live.filter(s=>s.osEol&&d(s.osEol)>=0&&d(s.osEol)<=180).length],spare:[document.querySelector('#stats .cm b').textContent,String(live.filter(s=>s.capCpu).reduce((a,s)=>a+Math.max(0,s.capCpu-s.cpu),0))]}});
ok(chk.past[0]===chk.past[1]&&chk.soon[0]===chk.soon[1]&&chk.spare[0]===chk.spare[1],'issue counts and spare cores match the data '+JSON.stringify(chk));
await p.locator('[data-iss=eolsoon]').click();ok(await p.locator('#rows tr').count()===chk.soon[1]&&await p.locator('#invBanner').isVisible(),'clicking an issue filters the list');await p.waitForTimeout(400);await p.locator('#invClear').click();
await p.selectOption('#fType','Shared');ok(await p.locator('#rows tr').count()===3&&await p.locator('#clrF').isVisible(),'filter applies and Clear appears');await p.locator('#clrF').click();ok(await p.locator('#rows tr').count()===14,'Clear resets');
await p.keyboard.press('Control+k');await p.keyboard.type('hosting');await shot('jump');await p.keyboard.press('Enter');ok((await p.locator('#dlg h2').innerText())==='hosting-shared-03','Ctrl K opens a server');await shot('detail');
const spares=await p.locator('#dlg .cm b').allInnerTexts();ok(spares.join()==='28,32 GB,1 TB','details show spare capacity '+spares);
await p.locator('.secnav button',{hasText:'Containers'}).click();await p.waitForTimeout(700);ok(await p.locator('.secnav button.on').innerText()==='Containers','section tab follows scroll');await shot('detail2');
await p.locator('#dlg [data-edit]').click();ok(await p.locator('.secnav button').count()>=6,'form has section tabs');await shot('form');await p.locator('.secnav button',{hasText:'Hosting'}).click();await p.waitForTimeout(700);await shot('form2');await p.locator('#dlg [data-save]').click();ok(!(await p.locator('#dlg').isVisible()),'form saves');
await p.keyboard.press('Control+k');await p.keyboard.type('acme');ok((await p.locator('#cmdList button').first().innerText()).includes('Client on'),'Ctrl K finds clients');await p.keyboard.press('Escape');
await p.keyboard.press('/');ok(await p.evaluate(()=>document.activeElement.id==='q'),'/ focuses search');await p.evaluate(()=>document.activeElement.blur());
await p.locator('#ioMenu>summary').click();const [d]=await Promise.all([p.waitForEvent('download'),p.locator('#expc').click()]);ok(!!d&&!(await p.locator('#expc').isVisible()),'CSV export works and menu closes');
await p.locator('#colMenu>summary').click();await p.locator('#colList label',{hasText:'Owner'}).click();ok((await p.locator('#head').innerText()).includes('Owner'),'column can be added');await p.locator('#colList label',{hasText:'Owner'}).click();await p.keyboard.press('Escape');
await p.locator('.acct>summary').click();await shot('account');await p.locator('#usersBtn').click();await p.waitForSelector('#dlg h2:has-text("Manage users")');await shot('users');await close();
await p.locator('#ovWrap>summary').click();await shot('overview');await p.locator('#ovWrap>summary').click();
await p.locator('.tabs [data-tab=off]').click();await shot('inactive');
await p.locator('.tabs [data-tab=bill]').click();await shot('billing');await p.locator('#bNote summary').click();ok(await p.locator('#bNote button').count()===5,'servers with unnamed clients are listed');
await p.locator('.tabs [data-tab=ana]').click();await shot('analytics',true);for(const t of ['cap','cl','risk','tr','bill']){await p.locator(`#subTabs [data-st=${t}]`).click();await shot('ana-'+t,true)}
await p.locator('.acct>summary').click();await p.locator('#theme').click();await shot('dark-ana');await p.locator('.tabs [data-tab=inv]').click();await shot('dark');await p.locator('#rows tr').nth(3).click();await shot('dark-detail');await close();
await p.reload();await p.waitForSelector('#rows tr');ok(await p.evaluate(()=>document.documentElement.dataset.theme)==='dark','theme remembered');
await p.evaluate(()=>{document.documentElement.dataset.theme='light';localStorage.setItem('trk-theme','light')});
for(const w of [1280,1024,390]){await p.setViewportSize({width:w,height:844});await p.waitForTimeout(400);for(const t of ['inv','bill','ana']){if(w===390)await p.locator('#menuBtn').click();await p.locator(`.tabs [data-tab=${t}]`).click();await p.waitForTimeout(300);ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no sideways scroll: ${t} at ${w}`);if(t==='inv')await shot('w'+w)}}
await p.locator('#menuBtn').click();await shot('mobile-menu');await p.locator('.tabs [data-tab=inv]').click();await p.locator('#rows tr').first().click();await shot('mobile-detail');
ok(!errs.length,'no JavaScript errors '+errs.join('; '));ok(!bad.length,'no failed requests '+bad.slice(0,3).join('; '));
}finally{await b.close()}})().catch(e=>{console.error('CRASH',e.message.slice(0,500));process.exit(1)});
