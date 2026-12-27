// Usage: npm run check-mssql
// Connects with the settings in DATA_DIR/mssql.json (even while "enabled" is false) and shows what the app would read. It only reads; nothing is changed.
const path = require('path'), fs = require('fs');
const { SHEETS, assemble } = require('../schema'), { loadConfig, createStore } = require('../mssql-store');
const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data'), file = path.join(dir, 'mssql.json');
const KNOWN = { type: ['Shared', 'Dedicated'], status: ['Active', 'Maintenance', 'Not working', 'Decommissioned'], env: ['Production', 'Staging', 'Development', 'Backup/DR'] };
const list = L => L.slice(0, 8).map(x => `"${x}"`).join(', ') + (L.length > 8 ? ` and ${L.length - 8} more` : '');

(async () => {
  if (!fs.existsSync(file)) throw new Error(`${file} does not exist yet.\nCopy templates/mssql.example.json to that place, fill in your details, then run this again.`);
  const cfg = loadConfig(dir, { force: true }), store = createStore(cfg);
  console.log(`Connecting to ${store.where} as ${cfg.user} ...`);
  try {
    const { map, rows } = await store.inspect(), warn = [];
    console.log('Connected.\n');
    for (const [key, [label, cols]] of Object.entries(SHEETS)) {
      const t = map[key]; if (!t) { console.log(`${label}: no matching table`); warn.push(`No table for "${label}", so that part of the app stays empty. If it has another name, add it under "tables".`); continue; }
      console.log(`${label}: ${cfg.schema}.${t.table}, ${rows[key].length} rows, ${cols.length - t.missing.length} of ${cols.length} columns matched`);
      if (t.missing.length) console.log(`   not found: ${t.missing.join(', ')}`);
      if (t.extra.length) console.log(`   not used by the app: ${t.extra.map(x => x.name).join(', ')}`);
    }
    const ids = rows.servers.map(r => String(r.id)), dup = [...new Set(ids.filter((x, i) => x && ids.indexOf(x) !== i))], noId = rows.servers.filter(r => r.id === '').map(r => r.name);
    if (dup.length) warn.push(`Servers sharing an ID: ${list(dup)}.`);
    if (noId.length) warn.push(`Servers without an ID (they show, but cannot be edited): ${list(noId)}.`);
    const real = new Set(assemble(rows).map(s => s.id));
    for (const [key, [label, cols]] of Object.entries(SHEETS)) {
      if (key !== 'servers') { const lost = [...new Set(rows[key].map(r => String(r.sid)).filter(x => !real.has(x)))]; if (lost.length) warn.push(`${label}: Server IDs that match no server, so these rows are not shown: ${list(lost)}.`); }
      for (const [k, h] of cols) if (['created', 'osEol', 'removal', 'date', 'added', 'removed', 'billedFrom', 'billedTo'].includes(k)) { const bad = [...new Set(rows[key].map(r => String(r[k])).filter(v => v && !/^\d{4}-\d{2}-\d{2}$/.test(v)))]; if (bad.length) warn.push(`${label}, ${h}: dates should look like 2026-12-31. Found ${list(bad)}.`); }
    }
    for (const [k, ok] of Object.entries(KNOWN)) if (map.servers.use[k]) { const bad = [...new Set(rows.servers.map(r => String(r[k])).filter(v => v && !ok.includes(v)))]; if (bad.length) warn.push(`Servers, ${SHEETS.servers[1].find(c => c[0] === k)[1]}: the app expects ${ok.join(', ')}. Found ${list(bad)}.`); }
    if (map.clientLog?.use.billing) { const bad = [...new Set(rows.clientLog.map(r => String(r.billing)).filter(v => v && !/^(yes|no|billed|not billed|enabled|disabled|true|false|free|free of cost)$/i.test(v)))]; if (bad.length) warn.push(`Client Billing, Billing: shown as your own billing statuses, not as billed: ${list(bad)}.`); }
    console.log(warn.length ? `\nWorth a look:\n${warn.map(w => ' - ' + w).join('\n')}` : '\nEverything matched.');
    console.log(`\nNothing was changed. ${cfg.enabled === true ? 'SQL Server is switched on for the app' : 'To use it in the app, set "enabled": true and restart'}${cfg.readOnly ? '; editing is off ("readOnly": true).' : '; editing is on ("readOnly": false).'}`);
  } finally { await store.close(); }
})().catch(e => {
  console.error(e.message);
  if (/self.signed|certificate/i.test(e.message)) console.error('If this is your own internal server, set "trustServerCertificate": true in mssql.json.');
  else if (/^Failed to connect|Could not connect|ETIMEDOUT|ENOTFOUND/.test(e.message)) console.error('Check the server address and port, that SQL Server allows TCP connections, and the firewall.');
  process.exitCode = 1;
});
