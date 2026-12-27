const {chromium}=require('playwright-core');const [,,url,bin]=process.argv;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{
const p=await b.newPage({viewport:{width:1440,height:1300}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto(url);await p.locator('input').nth(0).fill('admin');await p.locator('input[type=password]').first().fill('scratch-pass-123');await p.keyboard.press('Enter');await p.waitForSelector('#rows tr');
await p.locator('.tabs [data-tab=ana]').click();await p.locator('#subTabs [data-st=bill]').click();await p.waitForTimeout(1500);
ok(await p.locator('#p_bill').isVisible(),'Analytics Billing tab opens');
const stat=l=>p.locator('#anBillStats .stat',{hasText:l}).locator('b').innerText();
console.log('GOT billed',await stat('Being billed'),'| inactive billed',await stat('Billed on inactive').catch(()=>0),'| not set up',await stat('Not set up'));
ok(await p.locator('.cw.empty #c_bem').count()===1&&!(await p.locator('#c_bem').isVisible()),'no end dates: message instead of an empty chart');
for(const id of ['c_bst','c_bsv','c_bpr'])ok(await p.locator('#'+id).isVisible(),'chart '+id);
await p.screenshot({path:'14-anabill.png'});
const before=await stat('Servers without');await p.locator('#fmenus [data-k=type] summary').click();await p.locator('#fmenus [data-k=type] input[value=Shared]').check();await p.waitForTimeout(500);
ok(await stat('Servers without')==='0'&&before!=='0','filters apply to billing');
for(const t of ['ov','cap','cl','risk','tr','bill']){await p.locator(`#subTabs [data-st=${t}]`).click();await p.waitForTimeout(300);ok(await p.locator('#p_'+t).isVisible(),'tab '+t)}
await p.locator('.tabs [data-tab=bill]').click();ok(await p.locator('#bRows tr[data-sid]').count()>0,'Billing page still works');
await p.evaluate(()=>{const s=S.find(s=>s.type==='Shared'&&logOf(s).length);const L=logOf(s).map(e=>({...e}));Object.assign(L[0],{billing:'Yes',removed:'',billedFrom:'2026-01-01',billedTo:'2027-02-15'});s.clientLog=L;});
const k=await p.evaluate(()=>S.flatMap(billRows).filter(r=>r.billedTo).length);
await p.locator('.tabs [data-tab=ana]').click();await p.locator('#subTabs [data-st=bill]').click();await p.waitForTimeout(500);ok(k===1&&await p.locator('#c_bem').isVisible(),'with an end date the chart appears');
ok(!errs.length,'no JavaScript errors '+errs.join('; '));
}finally{await b.close()}})().catch(e=>{console.error(e.message.slice(0,500));process.exit(1)});
