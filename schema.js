// The shape of the data, shared by both storage types: which sheet or table holds what, and how rows become servers.
// Each column is [key used in the app, heading in Excel and SQL Server, Excel column width].
const F = [['id','ID',10],['name','Name',20],['host','Hostname',24],['ip','IP Address',15],['provider','Provider',14],['location','Location',16],['env','Environment',13],['status','Status',13],['type','Server Type',12],['clients','Clients',28],['apps','Applications',30],['os','OS',14],['osv','OS Version',12],['osEol','OS End of Life',14],['cpu','CPU Cores',10],['ram','RAM GB',9],['disk','Storage GB',11],['diskType','Storage Type',12],['created','Created',12],['owner','Owner',16],['removal','Removal Date',13],['backup','Backup',14],['capCpu','Actual CPU Cores',12],['capRam','Actual RAM GB',12],['capDisk','Actual Storage GB',14],['clientCount','Number of Clients',12],['hostModel','Hosting Model',24],['notes','Notes',34],['costType','Cost Type',13],['cost','Price',12],['currency','Currency',10],['costCycle','Billing Cycle',13]];
const U = [['sid','Server ID',10],['sname','Server Name',20],['date','Date',12],['what','Component',12],['from','From',16],['to','To',16],['note','Reason',34],['kind','Change',11]];
const CA = [['sid','Server ID',10],['sname','Server Name',20],['client','Client',22],['name','Application',24],['url','URL',44],['atype','App Type',18]];
const HS = [['sid','Server ID',10],['sname','Server Name',20],['date','Date',12],['clients','Clients',10],['cpu','Added CPU Cores',14],['ram','Added RAM GB',14],['disk','Added Storage GB',16],['capCpu','Actual CPU Cores',14],['capRam','Actual RAM GB',14],['capDisk','Actual Storage GB',16],['note','Note',30]];
const BP = [['sid','Server ID',10],['sname','Server Name',20],['client','Client',22],['path','Backup Path',50],['type','Storage Type',24],['freq','Frequency',12]];
const CT = [['sid','Server ID',10],['sname','Server Name',20],['name','Container',24],['image','Image / Service',30],['ports','Ports',26],['clients','Clients',70]];
const CB = [['sid','Server ID',10],['sname','Server Name',20],['client','Client',22],['added','Added On',12],['removed','Removed On',12],['billing','Billing',10],['billedFrom','Billed From',12],['billedTo','Billed To',12],['vat','VAT/PAN Number',16],['price','Price',12],['currency','Currency',10],['cycle','Billing Cycle',13],['cid','Client ID',14],['ctype','Client Type',16],['company','Client Company Name',26]];
const NUM = ['cpu','ram','disk','capCpu','capRam','capDisk','clientCount','cost'], LST = ['clients'];
const SHEETS = { // key: [sheet or table name, columns]
  servers: ['Servers', F], upgrades: ['Upgrades', U], clientApps: ['Client Apps', CA], history: ['Capacity History', HS],
  backupPaths: ['Backup Paths', BP], clientLog: ['Client Billing', CB], containers: ['Containers', CT],
};
const HNUM = ['clients', 'cpu', 'ram', 'disk', 'capCpu', 'capRam', 'capDisk'];
const split = v => String(v).split(/[;,]/).map(x => x.trim()).filter(Boolean);

// Client billing is Yes, No, "Free of cost" or the user's own wording. The page has the same rule (bNorm).
const billing = v => { const s = String(v ?? '').trim(), k = s.toLowerCase(); return ['yes', 'billed', 'enabled', 'true'].includes(k) ? 'Yes' : !k || ['no', 'not billed', 'disabled', 'false'].includes(k) ? 'No' : ['free', 'free of cost'].includes(k) ? 'Free of cost' : s; };
// Server cost is blank, "Free of cost", Billed or the user's own wording. The page has the same rule (cNorm).
const costType = (v, price) => { const s = String(v ?? '').trim(); return /^free( of cost)?$/i.test(s) ? 'Free of cost' : /^(billed|paid|yes)$/i.test(s) || (!s && price > 0) ? 'Billed' : /^not set$/i.test(s) ? '' : s; };

const amount = v => Math.max(0, Number(typeof v === 'string' ? v.replace(/[^\d.-]/g, '') : v) || 0); // "NPR 12,000" typed in Excel

// rows of every sheet or table -> list of servers with their related rows nested inside
function assemble(t) {
  const of = (key, id) => (t[key] || []).filter(r => String(r.sid) === id).map(({ sid, sname, ...r }) => r);
  return t.servers.map(row => {
    const o = { ...row };
    if (!o.id) o.id = 'n_' + String(o.name).toLowerCase().replace(/[^a-z0-9]/g, '');
    o.id = String(o.id);
    if (typeof o.cost === 'string') o.cost = o.cost.replace(/[^\d.-]/g, ''); // "NPR 12,000" typed in Excel
    NUM.forEach(k => o[k] = Number(o[k]) || 0);
    o.costType = costType(o.costType, o.cost);
    LST.forEach(k => o[k] = split(o[k]));
    ['created', 'osEol', 'removal'].forEach(k => o[k] = String(o[k]));
    o.upgrades = of('upgrades', o.id);
    o.clientApps = of('clientApps', o.id);
    o.history = of('history', o.id).map(h => ({ ...h, date: String(h.date), ...Object.fromEntries(HNUM.map(k => [k, +h[k] || 0])) }));
    o.backupPaths = of('backupPaths', o.id);
    o.clientLog = of('clientLog', o.id).map(c => ({ client: String(c.client), added: String(c.added), removed: String(c.removed), billing: billing(c.billing), billedFrom: String(c.billedFrom), billedTo: String(c.billedTo), vat: String(c.vat ?? '').trim(), price: amount(c.price), currency: String(c.currency ?? '').trim(), cycle: String(c.cycle ?? '').trim(), cid: String(c.cid ?? '').trim(), ctype: String(c.ctype ?? '').trim(), company: String(c.company ?? '').trim() }));
    o.containers = of('containers', o.id).map(c => ({ name: String(c.name), image: String(c.image), ports: String(c.ports), clients: split(c.clients) }));
    return o;
  });
}

// one server -> its rows for every sheet or table
function flatten(s) {
  const at = { sid: s.id, sname: s.name }, kids = (k, f = x => x) => (s[k] || []).map(x => ({ ...at, ...f(x) }));
  return {
    servers: [{ ...s, ...Object.fromEntries(LST.map(k => [k, (s[k] || []).join('; ')])) }],
    upgrades: kids('upgrades'), clientApps: kids('clientApps'), history: kids('history'), backupPaths: kids('backupPaths'), clientLog: kids('clientLog', c => ({ ...c, price: +c.price || '' })), // no price stays an empty cell
    containers: kids('containers', c => ({ ...c, clients: (c.clients || []).join('; ') })),
  };
}

class StoreError extends Error { constructor(message, status = 400) { super(message); this.status = status; } } // message is safe to show to users

// ---------- merging edits, the same for Excel and SQL Server ----------
// canon: a server exactly as it would be read back, so records from the page and from storage can be compared
const canon = s => { const t = flatten(s); return assemble(Object.fromEntries(Object.entries(SHEETS).map(([key, [, cols]]) => [key, t[key].map(r => Object.fromEntries(cols.map(([k]) => [k, r[k] ?? ''])))])))[0]; };
const same = (a, b) => { const j = x => JSON.stringify(x ?? '', (k, v) => typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : v); return j(a) === j(b); };
const CONFLICT = 'Someone else changed this server at the same time. The latest version has been loaded, so please make your change again.';

// now: what is stored. next: the server as edited. was: the server as that person last loaded it. Only real edits are applied.
function merge(now, next, was) {
  const n = canon({ ...next, id: now.id }), w = canon({ ...was, id: now.id }), out = { ...next, id: now.id };
  for (const k of Object.keys({ ...now, ...n })) {
    if (k === 'id' || same(n[k], w[k])) { out[k] = now[k]; continue; }
    if (!same(now[k], w[k]) && !same(now[k], n[k])) {
      if (k === 'clientLog' && same(fullLog(n), fullLog(w))) { out[k] = now[k]; continue; } // the page only filled in blank records: not an edit
      throw new StoreError(CONFLICT, 409);
    }
  }
  return out;
}

// ---------- the finance role: may change costs, client amounts, billing, VAT/PAN numbers and company names, and nothing else ----------
const FIN = ['costType', 'cost', 'currency', 'costCycle'], FINLOG = ['billing', 'billedFrom', 'billedTo', 'vat', 'price', 'currency', 'cycle'], FIXED = ['client', 'added', 'removed'], FINSET = [...FINLOG, 'company']; // the company name is no secret: finance and editors may both change it
// every client has a record, also where older data has none (the page has the same rule: logOf)
const fullLog = s => { const have = new Set(s.clientLog.map(e => e.client)); return [...s.clientLog.map(e => ({ ...e })), ...s.clients.filter(c => !have.has(c)).map(client => ({ client, added: '', removed: '', billing: 'No', billedFrom: '', billedTo: '', vat: '', price: 0, currency: '', cycle: '', cid: '', ctype: '', company: '' }))]; };
function financeEdit(now, next, was) {
  const deny = () => { throw new StoreError('The finance role can only change costs, client amounts, billing, VAT/PAN numbers and company names.', 403); };
  for (const [what, v] of [['Server cost', next.cost], ...(next.clientLog || []).map(e => [e.client, e.price])]) if (!(Number(v || 0) >= 0 && Number(v || 0) < 1e12)) throw new StoreError(`${what}: the price must be a number, 0 or more.`);
  for (const e of next.clientLog || []) {
    if ([e.billedFrom, e.billedTo].some(d => d && !/^\d{4}-\d{2}-\d{2}$/.test(d))) throw new StoreError(`${e.client}: the billing dates are not valid.`);
    if (e.billedFrom && e.billedTo && e.billedTo < e.billedFrom) throw new StoreError(`${e.client}: Billing end cannot be before Billing start.`);
  }
  const at = x => canon({ ...x, id: now.id }), c = at(now), n = at(next), w = at(was || now), out = { ...now };
  for (const k of Object.keys({ ...c, ...n })) if (!['id', 'clientLog', ...FIN].includes(k) && !same(n[k], w[k])) deny();
  const set = (to, from, old, k) => { if (same(from[k], old[k])) return; if (!same(to[k], old[k]) && !same(to[k], from[k])) throw new StoreError(CONFLICT, 409); to[k] = from[k]; };
  for (const k of FIN) { out[k] = c[k]; set(out, n, w, k); }
  const a = fullLog(w), b = fullLog(n), log = fullLog(c), key = e => JSON.stringify(FIXED.map(k => e[k])), nth = (L, i) => L.slice(0, i).filter(e => key(e) === key(L[i])).length;
  if (a.length !== b.length || a.some((e, i) => key(e) !== key(b[i]) || !same(e.cid, b[i].cid) || !same(e.ctype, b[i].ctype))) deny();
  let edited = false;
  b.forEach((e, i) => {
    if (FINSET.every(k => same(e[k], a[i][k]))) return;
    const r = log.filter(x => key(x) === key(e))[nth(a, i)]; if (!r) throw new StoreError(CONFLICT, 409);
    FINSET.forEach(k => set(r, e, a[i], k)); edited = true;
  });
  if (edited) out.clientLog = log;
  return out;
}

// ---------- roles that may change server details but not money, or may not even see it ----------
const NOMONEY = { billing: 'No', billedFrom: '', billedTo: '', vat: '', price: 0, currency: '', cycle: '' };
const hideMoney = s => ({ ...s, costType: '', cost: 0, currency: '', costCycle: '', clientLog: (s.clientLog || []).map(e => ({ ...e, ...NOMONEY })) });
// was may be a version without the amounts (hideMoney): what counts is that the money in next is the same as in was. The stored amounts stay.
function detailEdit(now, next, was) {
  const deny = () => { throw new StoreError('Your role cannot change costs, client amounts or billing.', 403); };
  const at = x => canon({ ...x, id: now.id }), c = at(now), n = at(next), w = at(was || now);
  if (FIN.some(k => !same(n[k], w[k]))) deny();
  const a = fullLog(w), b = fullLog(n), stored = fullLog(c), key = e => JSON.stringify([...FIXED, 'cid', 'ctype', 'company'].map(k => e[k])), pair = new Map(), free = new Set(a.keys());
  // find each record's earlier version: unchanged first, then the same client and start date, then the same client
  for (const eq of [(x, y) => key(x) === key(y), (x, y) => x.client === y.client && x.added === y.added, (x, y) => x.client === y.client])
    b.forEach((e, i) => { if (pair.has(i)) return; const j = [...free].find(j => eq(a[j], e)); if (j !== undefined) { pair.set(i, j); free.delete(j); } });
  b.forEach((e, i) => { const old = pair.has(i) ? a[pair.get(i)] : { ...NOMONEY, vat: e.vat }; if (FINLOG.some(k => !same(e[k], old[k]))) deny(); });
  let log = now.clientLog;
  if (a.length !== b.length || b.some((e, i) => key(e) !== key(a[i]))) {
    if (a.length !== stored.length || a.some((e, i) => key(e) !== key(stored[i]))) throw new StoreError(CONFLICT, 409);
    log = b.map((e, i) => ({ ...(pair.has(i) ? stored[pair.get(i)] : NOMONEY), client: e.client, added: e.added, removed: e.removed, cid: e.cid, ctype: e.ctype, company: e.company }));
  }
  const money = Object.fromEntries(FIN.map(k => [k, now[k]]));
  return merge(now, { ...next, ...money, clientLog: log }, { ...(was || now), ...money, clientLog: now.clientLog });
}

module.exports = { SHEETS, NUM, assemble, flatten, StoreError, CONFLICT, merge, financeEdit, detailEdit, hideMoney };
