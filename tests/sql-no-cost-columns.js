// Company tables without the cost columns: everything else still works, and a price is refused instead of lost
const {chromium}=require('playwright-core'),fs=require('fs');const [,,url,bin,T]=process.argv;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch({executablePath:bin});try{const p=await b.newPage({viewport:{width:1440,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
const stored=async()=>(await (await p.request.get(url+'/api/servers')).json()),put=(s,was)=>p.request.put(url+'/api/servers/'+s.id,{data:was?{...s,_was:was}:s,headers:{Origin:url}}),toast=()=>p.locator('#mode').textContent();
const until=async(f,ms=6000)=>{for(const t=Date.now();Date.now()-t<ms;){if(await f())return true;await p.waitForTimeout(150)}return false},save=()=>p.locator('#dlg [data-save]').click();
await p.goto(url);await p.locator('input').nth(0).fill('admin');await p.locator('input[type=password]').first().fill('scratch-pass-123');await p.keyboard.press('Enter');await p.waitForSelector('#rows tr');await p.waitForTimeout(300);
const edit=async id=>{await p.evaluate(id=>{form(id);const b=document.querySelector('#clAll');if(b?.textContent==='Open all')b.click()},id);await p.waitForSelector('#f_name')};
const all=await stored(),a=all[0];ok(all.length===15&&all.every(s=>s.costType===''&&s.cost===0),'reads tables without cost columns');
let r=await put({...a,owner:'New'},a);ok(r.status()===200,'other edits still save');const c=(await stored())[0];r=await put({...c,costType:'Billed',cost:10,currency:'NPR',costCycle:'Monthly'},c);ok(r.status()===400&&/no "Cost Type" column/.test((await r.json()).error),'price refused: '+await r.text());
const f=(await stored()).find(s=>s.clients.length);r=await put({...f,clientLog:[{client:f.clients[0],added:'',removed:'',billing:'Free of cost',billedFrom:'',billedTo:''}]},f);ok(r.status()===200&&(await stored()).find(s=>s.id===f.id).clientLog[0].billing==='Free of cost','client billing status needs no new column');
const g=(await stored()).find(s=>s.id===f.id);r=await put({...g,clientLog:g.clientLog.map(e=>({...e,vat:'601234567'}))},g);ok(r.status()===400&&/no "VAT\/PAN Number" column/.test((await r.json()).error)&&(await stored()).find(s=>s.id===f.id).clientLog.length===g.clientLog.length,'VAT/PAN refused with the reason, records kept');
{const h=(await stored()).find(s=>s.id===f.id);r=await put({...h,clientLog:h.clientLog.map(e=>({...e,cid:'C1'}))},h);ok(r.status()===400&&/no "Client ID" column/.test((await r.json()).error),'client ID refused with the reason')}
ok(!errs.length,'no JavaScript errors '+errs);
}finally{await b.close()}})().catch(e=>{console.error('Error '+e.message.slice(0,500));process.exit(1)});
