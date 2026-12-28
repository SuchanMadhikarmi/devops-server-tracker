// DevOps Server Tracker: server inventory (stored in Excel or SQL Server) with user login, roles and an activity log
const express = require('express'), ExcelJS = require('exceljs'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { SHEETS, assemble, flatten, StoreError, merge, financeEdit } = require('./schema'), mssql = require('./mssql-store');
let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')); } catch {}
const rawPort = String(process.env.PORT || cfg.port || 3000).trim().toLowerCase(); // PORT setting beats config.json
const PORT = rawPort === 'auto' ? 0 : Number(rawPort);                              // 0 = let the system pick any free port
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) { console.error(`Invalid port "${rawPort}". Use a number from 1 to 65535, or "auto".`); process.exit(1); }
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DIR, 'servers.xlsx'), USERS = path.join(DIR, 'users.json'), AUDIT = path.join(DIR, 'audit.log');
const SECURE = process.env.COOKIE_SECURE === '1', TTL = (+process.env.SESSION_HOURS || 8) * 3600e3;

const val = v => v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10)
  : typeof v === 'object' ? (v.result ?? v.text ?? (v.richText ? v.richText.map(t => t.text).join('') : '')) : v;

// With DATA_DIR/mssql.json switched on, servers live in SQL Server; otherwise in the Excel file. A mistake in that file stops the app instead of quietly using Excel.
let SQL = null; try { const c = mssql.loadConfig(DIR); if (c) SQL = mssql.createStore(c); } catch (e) { console.error(e.message); process.exit(1); }

async function readExcel() {
  if (!fs.existsSync(FILE)) return [];
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(FILE);
  const rows = (ws, cols) => {
    const out = []; if (!ws) return out;
    const pos = {}; ws.getRow(1).eachCell((c, n) => { pos[String(val(c.value)).trim().toLowerCase()] = n; });
    ws.eachRow((r, i) => {
      if (i === 1) return;
      const o = {}; cols.forEach(([k, h], c) => o[k] = val(r.getCell(pos[h.toLowerCase()] || c + 1).value));
      if (Object.values(o).some(x => x !== '')) out.push(o);
    });
    return out;
  };
  return assemble(Object.fromEntries(Object.entries(SHEETS).map(([key, [name, cols]]) => [key, rows(wb.getWorksheet(name), cols)])));
}
const read = () => SQL ? SQL.read() : readExcel();

function workbook(list) {
  const wb = new ExcelJS.Workbook(), all = list.map(flatten);
  for (const [key, [name, cols]] of Object.entries(SHEETS)) {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map(([key, header, width]) => ({ header, key, width }));
    ws.addRows(all.flatMap(t => t[key]));
    const h = ws.getRow(1);
    h.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14233A' } };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  }
  return wb;
}

async function write(list) {
  fs.mkdirSync(path.join(DIR, 'backups'), { recursive: true });
  if (fs.existsSync(FILE)) { // one automatic backup per day
    const b = path.join(DIR, 'backups', 'servers-' + new Date().toISOString().slice(0, 10) + '.xlsx');
    if (!fs.existsSync(b)) fs.copyFileSync(FILE, b);
  }
  const tmp = FILE + '.tmp';
  await workbook(list).xlsx.writeFile(tmp); fs.renameSync(tmp, FILE); // atomic replace
}

let queue = Promise.resolve(); // serialise all file access
const lock = fn => { const r = queue.then(fn); queue = r.catch(() => {}); return r; };

// ---------- users, sessions, roles ----------
const ROLES = ['admin', 'editor', 'finance', 'viewer']; // admin: everything | editor: change servers | finance: see everything, change only money and billing (financeEdit in schema.js) | viewer: read only
const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) => ({ salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') });
const checkPw = (pw, u) => { const a = crypto.scryptSync(pw, u.salt, 64), b = Buffer.from(u.hash, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };
fs.mkdirSync(DIR, { recursive: true });
let users; try { users = JSON.parse(fs.readFileSync(USERS, 'utf8')); } catch { users = null; }
const saveUsers = () => { fs.writeFileSync(USERS + '.tmp', JSON.stringify(users, null, 2)); fs.renameSync(USERS + '.tmp', USERS); };
if (!users) {
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  users = [{ username: 'admin', name: 'Administrator', role: 'admin', ...hashPw(pw), mustChange: !process.env.ADMIN_PASSWORD }];
  saveUsers();
  console.log(`\nFIRST RUN: sign in as  admin  with password  ${pw}\nYou will be asked to change it.\n`);
}
const sessions = new Map(), fails = new Map();
const cookie = (req, n) => (req.headers.cookie || '').split(';').map(c => c.trim().split('=')).find(([k]) => k === n)?.[1];
function sess(req) {
  const t = cookie(req, 'sid'), s = t && sessions.get(t);
  if (!s) return null;
  if (s.exp < Date.now()) { sessions.delete(t); return null; }
  const u = users.find(x => x.username === s.username);
  if (!u || u.disabled) { sessions.delete(t); return null; }
  return { username: u.username, name: u.name, role: u.role, mustChange: !!u.mustChange, token: t };
}
const need = (...roles) => (req, res, next) => {
  const s = sess(req);
  if (!s) return res.status(401).json({ error: 'Please sign in.' });
  if (roles.length && !roles.includes(s.role)) return res.status(403).json({ error: 'Your role does not allow this.' });
  req.user = s; next();
};
const audit = (user, action, extra = {}) => fs.appendFile(AUDIT, JSON.stringify({ t: new Date().toISOString(), user, action, ...extra }) + '\n', () => {});

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  if (req.method !== 'GET' && req.headers.origin) { // block requests coming from other websites (the port number is ignored)
    try {
      const hn = h => String(h || '').trim().toLowerCase().replace(/:\d+$/, '');
      const o = hn(new URL(req.headers.origin).host), xf = process.env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-host'] || '').split(',')[0] : '';
      const ok = [req.headers.host, xf, ...(process.env.ALLOWED_HOSTS || '').split(',')].filter(x => x && x.trim()).map(hn);
      if (!ok.includes(o)) return res.status(403).json({ error: `Blocked: this page's address (${o}) does not match the server's address (${hn(req.headers.host)}). Set ALLOWED_HOSTS=${o} in the service settings.` });
    } catch { return res.sendStatus(403); }
  }
  next();
});

app.post('/api/login', (req, res) => {
  const { username = '', password = '' } = req.body || {}, key = req.ip + '|' + String(username).toLowerCase(), f = fails.get(key);
  if (f && f.until > Date.now()) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const u = users.find(x => x.username.toLowerCase() === String(username).toLowerCase());
  const ok = u ? checkPw(String(password), u) && !u.disabled : (hashPw('x'), false);
  if (!ok) { const n = (f?.n || 0) + 1; fails.set(key, { n, until: n >= 5 ? Date.now() + 15 * 60e3 : 0 }); audit(String(username).slice(0, 40), 'login-failed', { ip: req.ip }); return res.status(401).json({ error: 'Wrong username or password.' }); }
  fails.delete(key);
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { username: u.username, exp: Date.now() + TTL });
  res.set('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL / 1000}${SECURE ? '; Secure' : ''}`);
  audit(u.username, 'login', { ip: req.ip }); res.json({ ok: 1 });
});
app.post('/api/logout', (req, res) => { const t = cookie(req, 'sid'); if (t) sessions.delete(t); res.set('Set-Cookie', 'sid=; Max-Age=0; Path=/'); res.json({ ok: 1 }); });
app.get('/api/me', need(), (req, res) => { const { username, name, role, mustChange } = req.user; res.json({ username, name, role, mustChange, storage: SQL ? 'mssql' : 'excel', readOnly: !!SQL?.readOnly }); });
app.post('/api/password', need(), (req, res) => {
  const { oldPassword = '', newPassword = '' } = req.body || {}, u = users.find(x => x.username === req.user.username);
  if (!checkPw(String(oldPassword), u)) return res.status(400).json({ error: 'Current password is wrong.' });
  if (String(newPassword).length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters.' });
  Object.assign(u, hashPw(String(newPassword)), { mustChange: false }); saveUsers();
  for (const [t, s] of sessions) if (s.username === u.username && t !== req.user.token) sessions.delete(t);
  audit(u.username, 'password-changed'); res.json({ ok: 1 });
});

const pub = u => ({ username: u.username, name: u.name, role: u.role, disabled: !!u.disabled });
const admins = () => users.filter(u => u.role === 'admin' && !u.disabled).length;
app.get('/api/users', need('admin'), (req, res) => res.json(users.map(pub)));
app.post('/api/users', need('admin'), (req, res) => {
  const { username = '', name = '', role = 'viewer', password = '' } = req.body || {};
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) return res.status(400).json({ error: 'Username: 3 to 32 letters, numbers, dot, dash or underscore.' });
  if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) return res.status(400).json({ error: 'That username already exists.' });
  if (!ROLES.includes(role) || String(password).length < 10) return res.status(400).json({ error: 'Choose a role and a password of at least 10 characters.' });
  users.push({ username, name: String(name).slice(0, 60), role, ...hashPw(String(password)), mustChange: true }); saveUsers();
  audit(req.user.username, 'user-created', { target: username, role }); res.json({ ok: 1 });
});
app.put('/api/users/:u', need('admin'), (req, res) => {
  const u = users.find(x => x.username === req.params.u); if (!u) return res.sendStatus(404);
  const { name, role, disabled, password } = req.body || {}, was = { ...u };
  if (role !== undefined) { if (!ROLES.includes(role)) return res.sendStatus(400); u.role = role; }
  if (disabled !== undefined) u.disabled = !!disabled;
  if (name !== undefined) u.name = String(name).slice(0, 60);
  if (password) { if (String(password).length < 10) return res.status(400).json({ error: 'Password must be at least 10 characters.' }); Object.assign(u, hashPw(String(password)), { mustChange: true }); }
  if (!admins()) { Object.assign(u, was); return res.status(400).json({ error: 'There must be at least one active admin.' }); }
  saveUsers(); audit(req.user.username, 'user-updated', { target: u.username, role: u.role, disabled: !!u.disabled, passwordReset: !!password }); res.json({ ok: 1 });
});
app.delete('/api/users/:u', need('admin'), (req, res) => {
  const i = users.findIndex(x => x.username === req.params.u); if (i < 0) return res.sendStatus(404);
  if (req.params.u === req.user.username) return res.status(400).json({ error: 'You cannot delete your own account.' });
  const [u] = users.splice(i, 1);
  if (!admins()) { users.splice(i, 0, u); return res.status(400).json({ error: 'There must be at least one active admin.' }); }
  saveUsers(); audit(req.user.username, 'user-deleted', { target: u.username }); res.json({ ok: 1 });
});
app.get('/api/audit', need('admin'), (req, res) => {
  let t = ''; try { t = fs.readFileSync(AUDIT, 'utf8'); } catch {}
  res.json(t.trim().split('\n').filter(Boolean).slice(-300).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean));
});

// ---------- server data ----------
const fileProblem = e => ['EACCES', 'EPERM', 'EROFS'].includes(e.code) ? `The app is not allowed to use ${e.dest || e.path || DIR}. ${process.platform === 'win32' ? 'Close it if it is open in Excel, and check' : 'Check'} that the account running the app can write to the folder ${DIR}.`
  : e.code === 'EBUSY' ? 'The Excel file is in use. Close it if it is open in Excel.' : e.code === 'ENOSPC' ? 'The disk is full.' : '';
const h = fn => (req, res) => lock(() => fn(req, res)).catch(e => { if (e instanceof StoreError) return res.status(e.status).json({ error: e.message }); console.error(e); res.status(500).json({ error: fileProblem(e) || 'Server error' }); });
app.use('/api/servers', (req, res, next) => { // so a refused or failed save can be traced in the app log
  if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode >= 400) console.error(new Date().toISOString(), 'save not accepted:', req.method, req.originalUrl, res.statusCode); });
  next();
});
const short = v => { const s = typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''); return s.length > 80 ? s.slice(0, 77) + '...' : s; };
app.get('/api/servers', need(), h(async (req, res) => res.json(await read())));
const diff = (a, b) => Object.keys({ ...a, ...b }).filter(k => k !== 'id' && JSON.stringify(a[k] || '') !== JSON.stringify(b[k] || ''));
const changes = (o, s) => diff(o, s).flatMap(k => {
  const a = o[k] || [], b = s[k] || [];
  if (k === 'clientLog' && a.length === b.length && a.every((e, i) => e.client === b[i].client)) return a.flatMap((e, i) => diff(e, b[i]).map(f => ({ field: `${e.client}, ${f}`, from: short(e[f]), to: short(b[i][f]) }))); // name the client and the amount
  return [{ field: k, from: short(o[k]), to: short(s[k]) }];
}).slice(0, 12);
app.put('/api/servers/:id', need('admin', 'editor', 'finance'), h(async (req, res) => {
  const { _was, ...body } = req.body || {}, id = req.params.id; let s = { ...body, id }; // _was: the server as the browser last loaded it
  const log = (o, n) => { if (!o) return audit(req.user.username, 'server-added', { server: n.name }); const ch = changes(o, n); if (ch.length) audit(req.user.username, 'server-updated', { server: n.name, changes: ch }); };
  const gone = () => new StoreError('This server was deleted meanwhile. Your change was not saved.', 409);
  let l = null, i = -1, was = _was;
  if (!SQL || req.user.role === 'finance') { l = await read(); i = l.findIndex(x => x.id === id); }
  if (req.user.role === 'finance') {
    if (i < 0) throw _was ? gone() : new StoreError('The finance role cannot add servers.', 403);
    s = financeEdit(l[i], s, _was); was = l[i];
  }
  if (SQL) { const { before, after } = await SQL.save(id, s, was); log(before, after); return res.json({ ok: 1 }); }
  if (i < 0 && _was) throw gone();
  if (i >= 0 && _was && req.user.role !== 'finance') s = merge(l[i], s, _was);
  const before = l[i]; if (i < 0) l.push(s); else l[i] = s;
  await write(l); log(before, s); res.json({ ok: 1 });
}));
app.delete('/api/servers/:id', need('admin', 'editor'), h(async (req, res) => {
  let g; if (SQL) g = await SQL.remove(req.params.id);
  else { const l = await read(); g = l.find(x => x.id === req.params.id); await write(l.filter(x => x.id !== req.params.id)); }
  if (g) audit(req.user.username, 'server-deleted', { server: g.name }); res.json({ ok: 1 });
}));
app.get('/api/export.xlsx', need(), h(async (req, res) => { audit(req.user.username, 'excel-downloaded');
  if (SQL) { const wb = workbook(await read()); res.attachment('servers.xlsx'); return res.send(Buffer.from(await wb.xlsx.writeBuffer())); }
  if (!fs.existsSync(FILE)) await write([]); res.download(FILE, 'servers.xlsx');
}));

// ---------- exchange rates, so costs and income in different currencies can be compared ----------
const FXF = path.join(DIR, 'finance.json'), FX0 = { base: 'NPR', rates: {} }, CUR = /^[A-Z]{3}$/;
app.get('/api/finance', need(), (req, res) => { let f = FX0; try { f = { ...FX0, ...JSON.parse(fs.readFileSync(FXF, 'utf8')) }; } catch {} res.json(f); });
app.put('/api/finance', need('admin', 'editor', 'finance'), h(async (req, res) => {
  const { base, rates } = req.body || {}, R = Object.entries(rates && typeof rates === 'object' ? rates : {});
  if (!CUR.test(base) || R.length > 40 || R.some(([k, v]) => !CUR.test(k) || k === base || typeof v !== 'number' || !(v > 0 && v < 1e9))) return res.status(400).json({ error: 'Each exchange rate must be a number above 0.' });
  const f = { base, rates: Object.fromEntries(R) }; fs.writeFileSync(FXF + '.tmp', JSON.stringify(f, null, 2)); fs.renameSync(FXF + '.tmp', FXF);
  audit(req.user.username, 'exchange-rates-changed', { target: [base, ...R.map(([k, v]) => `1 ${k} = ${v}`)].join(', ') }); res.json({ ok: 1 });
}));

// ---------- logo (anyone can see it, only admins can change it) ----------
const LOGOF = path.join(DIR, 'logo.json');
const DEFAULT_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#15181c"/><g fill="#fff"><rect x="14" y="14" width="36" height="10" rx="3"/><rect x="14" y="27" width="36" height="10" rx="3"/><rect x="14" y="40" width="36" height="10" rx="3"/></g><g fill="#15181c"><circle cx="21" cy="19" r="2"/><circle cx="21" cy="32" r="2"/><circle cx="21" cy="45" r="2"/></g><g fill="#22c55e"><circle cx="44" cy="19" r="1.8"/><circle cx="44" cy="32" r="1.8"/><circle cx="44" cy="45" r="1.8"/></g></svg>`;
app.get('/logo', (req, res) => {
  let l; try { l = JSON.parse(fs.readFileSync(LOGOF, 'utf8')); } catch {}
  res.set({ 'Content-Type': l ? l.type : 'image/svg+xml', 'Cache-Control': 'no-cache', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
  res.send(l ? Buffer.from(l.b64, 'base64') : DEFAULT_LOGO);
});
app.post('/api/logo', need('admin'), (req, res) => {
  const d = String((req.body || {}).dataUrl || '');
  const m = d.length < 820000 && /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+\/=]+)$/.exec(d);
  if (!m) return res.status(400).json({ error: 'Use a PNG, JPG, WEBP or SVG image under 500 KB.' });
  fs.writeFileSync(LOGOF, JSON.stringify({ type: m[1], b64: m[2] })); audit(req.user.username, 'logo-changed'); res.json({ ok: 1 });
});
app.delete('/api/logo', need('admin'), (req, res) => { try { fs.unlinkSync(LOGOF); } catch {} audit(req.user.username, 'logo-reset'); res.json({ ok: 1 }); });

// ---------- pages ----------
const PUB = path.join(__dirname, 'public');
app.get(['/', '/index.html'], (req, res) => sess(req) ? res.sendFile(path.join(PUB, 'index.html')) : res.redirect('/login.html'));
app.use(express.static(PUB, { index: false }));
app.use('/fonts', express.static(path.join(__dirname, 'node_modules/@fontsource')));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules/chart.js/dist')));

const srv = app.listen(PORT, () => console.log(`DevOps Server Tracker running. Open: http://localhost:${srv.address().port}\n${SQL ? `SQL Server: ${SQL.where} (${SQL.readOnly ? 'read-only' : 'read and write'})` : `Excel file: ${FILE}`}\nUsers file: ${USERS}`));
for (const d of SQL ? [DIR] : [DIR, path.join(DIR, 'backups')]) if (fs.existsSync(d)) try { fs.accessSync(d, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK); } catch {
  const who = require('os').userInfo().username;
  console.error(`\nWARNING: changes cannot be saved. The account "${who}" is not allowed to write to ${d}.${process.platform === 'win32' ? '' : `\nFix it with: sudo chown -R ${who} "${DIR}"`}\n`); break;
}
if (SQL) SQL.read().then(l => console.log(`SQL Server connected: ${l.length} servers.`), e => console.error(`SQL Server problem: ${e.message}\nRun: npm run check-mssql`));
srv.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Choose another number in config.json (or set PORT), or use "auto" to pick any free port.` : e.message);
  process.exit(1);
});
