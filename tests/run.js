// npm test                      every suite on Excel, then on the SQL Server stand-in
// npm test -- ui billing        only these suites (on both)
// npm test -- --excel ui        one storage type only (--excel or --sql)
// npm test -- --keep ...        keep the screenshots and logs
// Each suite gets its own temporary copy of the app with the demo data, so data/ is never touched. Suites run one at a time to save memory.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), ExcelJS = require('exceljs'), { SHEETS } = require('../schema');
const SHARED = ['clients', 'overview', 'billing', 'billing-all-servers', 'analytics-billing', 'analytics-billing-filters', 'billing-type', 'ui', 'saving', 'cost', 'vat', 'paging', 'roles-api', 'profit', 'finance', 'lists', 'server-costs', 'roles', 'own-lists', 'email'], SQL_ONLY = ['sql-api', 'sql-readonly', 'sql-no-cost-columns'];
const args = process.argv.slice(2), pick = args.filter(a => !a.startsWith('--')), want = n => !pick.length || pick.includes(n);
const unknown = pick.filter(n => ![...SHARED, ...SQL_ONLY].includes(n)); if (unknown.length) { console.error(`Unknown: ${unknown}. Suites: ${[...SHARED, ...SQL_ONLY].join(', ')}`); process.exit(1); }
const jobs = [];
if (!args.includes('--sql')) SHARED.filter(want).forEach(n => jobs.push([n, 'excel']));
if (!args.includes('--excel')) { [...SHARED, 'sql-api', 'sql-no-cost-columns'].filter(want).forEach(n => jobs.push([n, 'sql'])); ['sql-api', 'sql-readonly'].filter(want).forEach(n => jobs.push([n, 'sql read-only'])); }

function browser() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(os.homedir(), '.cache/ms-playwright');
  for (const d of fs.existsSync(base) ? fs.readdirSync(base).filter(x => x.startsWith('chromium')).sort().reverse() : [])
    for (const f of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux64/chrome', 'chrome-linux/headless_shell', 'chrome-linux/chrome']) if (fs.existsSync(path.join(base, d, f))) return path.join(base, d, f);
  console.error('No browser found. Run: npx playwright-core install chromium-headless-shell   (or set CHROME to a Chrome or Chromium program)'); process.exit(1);
}

async function seedFile(file) { // the demo workbook as plain rows, for the stand-in
  const wb = new ExcelJS.Workbook(), out = {}; await wb.xlsx.readFile(path.join(ROOT, 'demo-data/servers-demo.xlsx'));
  for (const [key, [name, cols]] of Object.entries(SHEETS)) {
    const ws = wb.getWorksheet(name), pos = {}; out[key] = []; if (!ws) continue;
    ws.getRow(1).eachCell((c, i) => { pos[String(c.value).trim().toLowerCase()] = i; });
    ws.eachRow((r, i) => {
      if (i === 1) return;
      const o = Object.fromEntries(cols.map(([k, h]) => { let v = pos[h.toLowerCase()] ? r.getCell(pos[h.toLowerCase()]).value : ''; if (v instanceof Date) v = v.toISOString().slice(0, 10); else if (v && typeof v === 'object') v = v.text ?? v.result ?? ''; return [k, v ?? '']; }));
      if (Object.values(o).some(x => x !== '')) out[key].push(o);
    });
  }
  fs.writeFileSync(file, JSON.stringify(out));
}

async function run(name, mode, tmp, chrome) {
  const T = path.join(tmp, `${name}-${mode.replace(' ', '-')}`); fs.mkdirSync(path.join(T, 'data'), { recursive: true });
  for (const f of ['server.js', 'schema.js', 'mail.js', 'mssql-store.js', 'config.json', 'public']) fs.cpSync(path.join(ROOT, f), path.join(T, f), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(T, 'node_modules'), 'junction');
  const env = { ...process.env, DATA_DIR: path.join(T, 'data'), PORT: 'auto', ADMIN_PASSWORD: 'scratch-pass-123', FAKE_SEED: path.join(tmp, 'seed.json') }; delete env.MSSQL_PASSWORD;
  const srvEnv = { ...env, FAKE_MAIL: path.join(T, 'mail.log'), NODE_OPTIONS: `--require "${path.join(__dirname, 'fake-mail.js')}"` }; // no suite can send a real email
  if (mode === 'excel') fs.copyFileSync(path.join(ROOT, 'demo-data/servers-demo.xlsx'), path.join(T, 'data/servers.xlsx'));
  else {
    fs.writeFileSync(path.join(T, 'data/mssql.json'), JSON.stringify({ enabled: true, readOnly: mode !== 'sql', server: 'fake', database: 'Demo', user: 'u', password: 'p' }));
    Object.assign(srvEnv, { NODE_OPTIONS: `${srvEnv.NODE_OPTIONS} --require "${path.join(__dirname, 'fake-mssql/hook.js')}"`, FAKE_LOG: path.join(T, 'sql.log'), FAKE_DOWN: path.join(T, 'down'), FAKE_BAD: '1', ...(name === 'sql-no-cost-columns' ? { FAKE_OLD: '1' } : {}) });
  }
  const srv = spawn(process.execPath, ['server.js'], { cwd: T, env: srvEnv }); let log = '', out = '';
  srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  try {
    let url; for (let i = 0; i < 75 && !url; i++) { url = /http:\/\/localhost:\d+/.exec(log)?.[0]; if (!url) await new Promise(r => setTimeout(r, 200)); }
    if (!url) return { pass: 0, bad: ['the app did not start: ' + log.slice(0, 400)] };
    const code = await new Promise(done => { const p = spawn(process.execPath, [path.join(__dirname, name + '.js'), url, chrome, T], { cwd: T, env, timeout: 60000 }); p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', done); });
    const L = out.split('\n'), pass = L.filter(l => l.startsWith('PASS')).length, bad = L.filter(l => l.startsWith('FAIL'));
    if (code !== 0 && (!bad.length || /^Error /m.test(out)) || !pass) bad.push(`stopped early (exit ${code}): ${L.filter(l => l && !l.startsWith('PASS')).join(' ').slice(0, 400)}`);
    return { pass, bad };
  } finally { srv.kill(); }
}

(async () => {
  const chrome = browser(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-test-')); let pass = 0, fail = 0;
  await seedFile(path.join(tmp, 'seed.json'));
  for (const [name, mode] of jobs) {
    const r = await run(name, mode, tmp, chrome); pass += r.pass; fail += r.bad.length;
    console.log(`${r.bad.length ? 'FAIL' : 'ok  '} ${name} (${mode}): ${r.pass} passed`); r.bad.forEach(b => console.log('       ' + b));
  }
  console.log(`\n${pass} checks passed, ${fail} failed.` + (fail || args.includes('--keep') ? ` Screenshots and logs: ${tmp}` : '')); if (!fail && !args.includes('--keep')) fs.rmSync(tmp, { recursive: true, force: true });
  process.exitCode = fail ? 1 : 0;
})();
