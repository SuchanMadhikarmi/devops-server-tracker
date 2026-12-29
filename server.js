// DevOps Server Tracker: server inventory (stored in Excel or SQL Server) with user login, roles and an activity log
const express = require('express'), ExcelJS = require('exceljs'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { SHEETS, assemble, flatten, StoreError, merge, financeEdit, detailEdit, hideMoney } = require('./schema'), mssql = require('./mssql-store'), mailer = require('./mail');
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
// What a role may do. The admin role can always do everything, and only it manages users, roles and the logo.
// see: costs, billing and profit | export: download data | add, edit, delete: servers | money: change costs and billing | rates: price list and exchange rates | audit: activity log
const PERMS = ['see', 'export', 'add', 'edit', 'delete', 'money', 'rates', 'audit'];
const ROLES0 = {
  editor: { label: 'Editor', can: ['see', 'export', 'add', 'edit', 'delete', 'money'] },
  finance: { label: 'Finance', can: ['see', 'export', 'money', 'rates'] },
  viewer: { label: 'Viewer', can: ['see', 'export'] },
};
const ROLEF = path.join(DIR, 'roles.json');
let roles = { ...ROLES0 }; if (fs.existsSync(ROLEF)) try { roles = { ...ROLES0, ...JSON.parse(fs.readFileSync(ROLEF, 'utf8')) }; } catch (e) { console.error(`${ROLEF} cannot be read: ${e.message}. Correct or delete it.`); process.exit(1); }
const isRole = r => r === 'admin' || Object.hasOwn(roles, r);
const canOf = r => r === 'admin' ? PERMS : Object.hasOwn(roles, r) ? PERMS.filter(p => (roles[r].can || []).includes(p)) : [];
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
  return { username: u.username, name: u.name, role: u.role, can: canOf(u.role), mustChange: !!u.mustChange, token: t };
}
const need = (...roles) => (req, res, next) => {
  const s = sess(req);
  if (!s) return res.status(401).json({ error: 'Please sign in.' });
  if (roles.length && !roles.includes(s.role)) return res.status(403).json({ error: 'Your role does not allow this.' });
  req.user = s; next();
};
const allow = (...any) => [need(), (req, res, next) => any.some(p => req.user.can.includes(p)) ? next() : res.status(403).json({ error: 'Your role does not allow this.' })];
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
app.get('/api/me', need(), (req, res) => { const { username, name, role, mustChange } = req.user, can = req.user.can.filter(p => !SQL?.readOnly || ['see', 'export', 'rates', 'audit'].includes(p)); res.json({ username, name, role, label: role === 'admin' ? 'Admin' : roles[role]?.label || role, can, mustChange, storage: SQL ? 'mssql' : 'excel', readOnly: !!SQL?.readOnly }); });
app.post('/api/password', need(), (req, res) => {
  const { oldPassword = '', newPassword = '' } = req.body || {}, u = users.find(x => x.username === req.user.username);
  if (!checkPw(String(oldPassword), u)) return res.status(400).json({ error: 'Current password is wrong.' });
  if (String(newPassword).length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters.' });
  setPw(u, String(newPassword), req.user.token);
  audit(u.username, 'password-changed'); notice(u); res.json({ ok: 1 });
});

// ---------- email: invitations, forgotten passwords, notices ----------
// A link holds a random code; users.json keeps only its hash (link: { hash, exp }). One link per user, used once.
const mail = mailer(DIR), sha = t => crypto.createHash('sha256').update(t).digest('hex'), LINKS = { reset: [30 * 60e3, '30 minutes'], invite: [72 * 3600e3, '3 days'] };
function setPw(u, pw, keep) { // a new password ends every session of that user, except the one it was changed in
  Object.assign(u, hashPw(pw), { mustChange: false }); delete u.link; delete u.invited; saveUsers();
  for (const [t, s] of sessions) if (s.username === u.username && t !== keep) sessions.delete(t);
}
async function sendLink(u, by) {
  const kind = u.invited ? 'invite' : 'reset', [ms, text] = LINKS[kind], code = crypto.randomBytes(32).toString('base64url'), hash = sha(code), url = `${mail.url()}/login.html#set=${code}`; // after the #, so it is not sent to any server or kept in its logs
  u.link = { hash, exp: Date.now() + ms }; saveUsers();
  try {
    if (kind === 'invite') await mail.send(u.email, 'Your account for the DevOps Server Tracker', [`Hello ${u.name || u.username},`, `An account was made for you. Your username is ${u.username}. Choose your password within ${text}.`], { label: 'Choose a password', url });
    else await mail.send(u.email, 'Reset your password', [`Hello ${u.name || u.username},`, `Use this link within ${text} to choose a new password for the DevOps Server Tracker. Your username is ${u.username}.`, 'Did you not ask for this? Then ignore this email; your password stays the same.'], { label: 'Choose a new password', url });
    audit(by, kind === 'invite' ? 'invitation-sent' : 'reset-link-sent', { target: u.username });
  } catch (e) { if (u.link?.hash === hash) { delete u.link; saveUsers(); } audit(by, 'email-failed', { target: `${u.username}: ${e.message}` }); throw e; }
}
const notice = u => { if (u.email && !u.disabled && mail.ready()) mail.send(u.email, 'Your password was changed', [`Hello ${u.name || u.username},`, `The password of your account ${u.username} for the DevOps Server Tracker was changed on ${new Date().toUTCString()}.`, 'Was this not you? Then tell an administrator right away.']).catch(e => audit('system', 'email-failed', { target: `${u.username}: ${e.message}` })); };
const times = new Map(), many = (key, max, ms) => { // more than max times within ms?
  const now = Date.now(); if (times.size > 5000) for (const [k, t] of times) if (t.at(-1) < now - 3600e3) times.delete(k);
  const t = (times.get(key) || []).filter(x => x > now - ms); if (t.length >= max) return true; times.set(key, [...t, now]); return false;
};
const mailErr = (res, e) => { if (!(e instanceof mailer.MailError)) console.error(e); res.status(400).json({ error: e instanceof mailer.MailError ? e.message : fileProblem(e) || 'The email could not be sent.' }); };
app.get('/api/forgot', (req, res) => res.json({ on: mail.ready() }));
app.post('/api/forgot', (req, res) => { // the answer is the same whether the account exists or not
  const q = String(req.body?.login ?? '').trim().toLowerCase(); if (!q || q.length > 200) return res.status(400).json({ error: 'Type your username or email address.' });
  if (!mail.ready()) return res.status(400).json({ error: 'Email is not set up. Ask an administrator for a new password.' });
  if (many('ip|' + req.ip, 20, 15 * 60e3)) return res.status(429).json({ error: 'Too many requests. Try again in 15 minutes.' });
  res.json({ ok: 1 });
  const u = users.find(x => x.username.toLowerCase() === q || x.email?.toLowerCase() === q);
  if (u?.email && !u.disabled && !many('user|' + u.username, 3, 3600e3)) setImmediate(() => sendLink(u, u.username).catch(() => {}));
});
app.post('/api/reset', (req, res) => { // { token } tells whose link it is, { token, password } sets the password
  const { token, password } = req.body || {}, hash = sha(String(token ?? '')), u = users.find(x => x.link?.hash === hash && x.link.exp > Date.now() && !x.disabled);
  if (!u) return res.status(400).json({ error: 'This link has expired or was already used. Ask for a new one.' });
  if (password === undefined) return res.json({ username: u.username, invite: !!u.invited });
  if (String(password).length < 10) return res.status(400).json({ error: 'The password must be at least 10 characters.' });
  const invited = !!u.invited; setPw(u, String(password)); for (const k of fails.keys()) if (k.endsWith('|' + u.username.toLowerCase())) fails.delete(k);
  audit(u.username, invited ? 'invitation-accepted' : 'password-reset', { ip: req.ip }); if (!invited) notice(u); res.json({ ok: 1, username: u.username });
});
app.get('/api/mail', need('admin'), (req, res) => res.json(mail.shown()));
app.put('/api/mail', need('admin'), (req, res) => { try { mail.save(req.body); const c = mail.shown(); audit(req.user.username, 'email-settings-changed', { target: `${c.via === 'api' ? `API key, ${c.from}, ${c.host}` : `${c.user}, ${c.host}:${c.port}`}, ${c.url}` }); res.json({ ok: 1 }); } catch (e) { mailErr(res, e); } });
app.delete('/api/mail', need('admin'), (req, res) => { mail.forget(); audit(req.user.username, 'email-turned-off'); res.json({ ok: 1 }); });
app.post('/api/mail/test', need('admin'), async (req, res) => {
  const to = String(req.body?.to ?? '').trim(); if (!mailer.isAddr(to)) return res.status(400).json({ error: 'Type the email address to send the test to.' });
  try { await mail.send(to, 'Test email', ['This is a test from the DevOps Server Tracker. Email works.'], { label: 'Open the app', url: mail.url() }); audit(req.user.username, 'test-email-sent'); res.json({ ok: 1 }); } catch (e) { mailErr(res, e); }
});
const badEmail = (v, self) => !v ? '' : !mailer.isAddr(v) ? 'That is not a valid email address.' : users.some(x => x !== self && x.email?.toLowerCase() === v.toLowerCase()) ? 'Another user already has that email address.' : '';

const pub = u => ({ username: u.username, name: u.name, role: u.role, disabled: !!u.disabled, email: u.email || '', invited: !!u.invited });
const admins = () => users.filter(u => u.role === 'admin' && !u.disabled).length;
app.get('/api/users', need('admin'), (req, res) => res.json(users.map(pub)));
app.post('/api/users', need('admin'), async (req, res) => { // invite: the user chooses the password through an emailed link
  const { username = '', name = '', role = 'viewer', invite } = req.body || {}, email = String(req.body?.email ?? '').trim(), password = invite ? crypto.randomBytes(32).toString('hex') : req.body?.password ?? '';
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) return res.status(400).json({ error: 'Username: 3 to 32 letters, numbers, dot, dash or underscore.' });
  if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) return res.status(400).json({ error: 'That username already exists.' });
  if (!isRole(role) || String(password).length < 10) return res.status(400).json({ error: 'Choose a role and a password of at least 10 characters.' });
  const wrong = badEmail(email); if (wrong) return res.status(400).json({ error: wrong });
  if (invite && (!email || !mail.ready())) return res.status(400).json({ error: email ? 'Email is not set up yet, so no invitation can be sent.' : 'An invitation needs an email address.' });
  const u = { username, name: String(name).slice(0, 60), role, ...(email ? { email } : {}), ...hashPw(String(password)), mustChange: !invite, ...(invite ? { invited: true } : {}) }; users.push(u); saveUsers();
  audit(req.user.username, 'user-created', { target: username, role });
  if (invite) try { await sendLink(u, req.user.username); } catch (e) { return res.json({ ok: 1, warn: `${username} was added, but the invitation was not sent. ${e.message}` }); }
  res.json({ ok: 1 });
});
app.post('/api/users/:u/link', need('admin'), async (req, res) => { // a new invitation or reset link
  const u = users.find(x => x.username === req.params.u); if (!u) return res.sendStatus(404);
  if (!u.email || u.disabled) return res.status(400).json({ error: u.disabled ? 'This user is disabled.' : 'This user has no email address yet.' });
  try { await sendLink(u, req.user.username); res.json({ ok: 1 }); } catch (e) { mailErr(res, e); }
});
app.put('/api/users/:u', need('admin'), (req, res) => {
  const u = users.find(x => x.username === req.params.u); if (!u) return res.sendStatus(404);
  const { name, role, disabled, password } = req.body || {}, was = { ...u }, email = req.body?.email === undefined ? undefined : String(req.body.email).trim(), wrong = email === undefined ? '' : badEmail(email, u);
  if (wrong) return res.status(400).json({ error: wrong });
  if (role !== undefined) { if (!isRole(role)) return res.status(400).json({ error: 'That role does not exist.' }); u.role = role; }
  if (disabled !== undefined) { u.disabled = !!disabled; delete u.link; }
  if (name !== undefined) u.name = String(name).slice(0, 60);
  if (password) { if (String(password).length < 10) return res.status(400).json({ error: 'Password must be at least 10 characters.' }); Object.assign(u, hashPw(String(password)), { mustChange: true }); delete u.link; delete u.invited; }
  if (email !== undefined && email !== (u.email || '')) { if (email) u.email = email; else delete u.email; delete u.link; } // a link sent to the old address stops working
  if (!admins()) { Object.assign(u, was); return res.status(400).json({ error: 'There must be at least one active admin.' }); }
  saveUsers(); audit(req.user.username, 'user-updated', { target: u.username, role: u.role, disabled: !!u.disabled, passwordReset: !!password, ...(u.email !== was.email ? { email: u.email || 'removed' } : {}) }); if (password) notice(u); res.json({ ok: 1 });
});
app.delete('/api/users/:u', need('admin'), (req, res) => {
  const i = users.findIndex(x => x.username === req.params.u); if (i < 0) return res.sendStatus(404);
  if (req.params.u === req.user.username) return res.status(400).json({ error: 'You cannot delete your own account.' });
  const [u] = users.splice(i, 1);
  if (!admins()) { users.splice(i, 0, u); return res.status(400).json({ error: 'There must be at least one active admin.' }); }
  saveUsers(); audit(req.user.username, 'user-deleted', { target: u.username }); res.json({ ok: 1 });
});
app.get('/api/roles', need('admin'), (req, res) => res.json(Object.entries(roles).map(([id, r]) => ({ id, label: r.label, can: canOf(id), builtin: Object.hasOwn(ROLES0, id), users: users.filter(u => u.role === id).length }))));
app.put('/api/roles', need('admin'), (req, res) => { // the whole list: [{ id (empty for a new role), label, can }]
  const bad = error => res.status(400).json({ error }), L = req.body?.roles, next = {}, names = new Set(['admin', 'administrator']);
  if (!Array.isArray(L) || L.length > 30) return bad('Send the list of roles.');
  for (const x of L) {
    const label = String(x?.label ?? '').trim(), low = label.toLowerCase();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,29}$/u.test(label)) return bad('A role name needs 2 to 30 letters or numbers.');
    if (names.has(low)) return bad(`There is already a role called ${label}.`); names.add(low);
    if (!Array.isArray(x.can) || x.can.some(p => !PERMS.includes(p))) return bad(`${label}: unknown permission.`);
    let id = x.id; if (id) { if (!Object.hasOwn(roles, id)) return bad(`${label}: this role no longer exists.`); }
    else do id = 'r' + crypto.randomBytes(4).toString('hex'); while (isRole(id));
    if (Object.hasOwn(next, id)) return bad('Each role can only be listed once.');
    const can = new Set(x.can); if (can.has('money') || can.has('rates')) can.add('see'); // nobody can change what they cannot see
    next[id] = { label, can: PERMS.filter(p => can.has(p)) };
  }
  for (const [id, r] of Object.entries(roles)) if (!Object.hasOwn(next, id)) {
    if (Object.hasOwn(ROLES0, id)) return bad(`The role ${r.label} cannot be deleted.`);
    const n = users.filter(u => u.role === id).length; if (n) return bad(`${n} ${n === 1 ? 'user has' : 'users have'} the role ${r.label}. Give them another role first.`);
  }
  const was = roles; fs.writeFileSync(ROLEF + '.tmp', JSON.stringify(next, null, 2)); fs.renameSync(ROLEF + '.tmp', ROLEF); roles = next;
  const list = r => r ? `${r.label}: ${r.can.join(', ') || 'nothing'}` : 'none';
  const ch = [...new Set([...Object.keys(was), ...Object.keys(next)])].filter(id => list(was[id]) !== list(next[id])).map(id => ({ field: 'role', from: list(was[id]), to: list(next[id]) }));
  if (ch.length) audit(req.user.username, 'roles-changed', { changes: ch }); res.json({ ok: 1 });
});
app.get('/api/audit', allow('audit'), (req, res) => {
  let t = ''; try { t = fs.readFileSync(AUDIT, 'utf8'); } catch {}
  res.json(t.trim().split('\n').filter(Boolean).slice(-300).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).map(a => { if (!req.user.can.includes('see')) { delete a.changes; if (/price|rates/.test(a.action)) delete a.target; } return a; })); // these name amounts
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
const shown = (req, l) => req.user.can.includes('see') ? l : l.map(hideMoney);
app.get('/api/servers', need(), h(async (req, res) => res.json(shown(req, await read()))));
const diff = (a, b) => Object.keys({ ...a, ...b }).filter(k => k !== 'id' && JSON.stringify(a[k] || '') !== JSON.stringify(b[k] || ''));
const changes = (o, s) => diff(o, s).flatMap(k => {
  const a = o[k] || [], b = s[k] || [];
  if (k === 'clientLog' && a.length === b.length && a.every((e, i) => e.client === b[i].client)) return a.flatMap((e, i) => diff(e, b[i]).map(f => ({ field: `${e.client}, ${f}`, from: short(e[f]), to: short(b[i][f]) }))); // name the client and the amount
  return [{ field: k, from: short(o[k]), to: short(s[k]) }];
}).slice(0, 12);
app.put('/api/servers/:id', allow('add', 'edit', 'money'), h(async (req, res) => {
  const { _was, ...body } = req.body || {}, id = req.params.id, may = p => req.user.can.includes(p); let s = { ...body, id }; // _was: the server as the browser last loaded it
  const log = (o, n) => { if (!o) return audit(req.user.username, 'server-added', { server: n.name }); const ch = changes(o, n); if (ch.length) audit(req.user.username, 'server-updated', { server: n.name, changes: ch }); };
  const full = may('add') && may('edit') && may('money'), deny = t => new StoreError(t, 403);
  let l = null, i = -1, was = _was;
  if (!SQL || !full) { l = await read(); i = l.findIndex(x => x.id === id); }
  if (l && i < 0) {
    if (_was) throw new StoreError('This server was deleted meanwhile. Your change was not saved.', 409);
    if (!may('add')) throw deny('Your role cannot add servers.');
    if (!may('money')) s = hideMoney(s);
  } else if (l && !full) {
    if (!may('edit') && !may('money')) throw deny('Your role cannot change servers.');
    if (!may('edit')) s = financeEdit(l[i], s, _was);
    else if (!may('money')) s = detailEdit(l[i], s, _was || (may('see') ? l[i] : hideMoney(l[i])));
    else if (_was) s = merge(l[i], s, _was);
    was = l[i];
  } else if (l && _was) s = merge(l[i], s, _was);
  if (SQL) { const { before, after } = await SQL.save(id, s, was); log(before, after); return res.json({ ok: 1 }); }
  const before = l[i]; if (i < 0) l.push(s); else l[i] = s;
  await write(l); log(before, s); res.json({ ok: 1 });
}));
app.delete('/api/servers/:id', allow('delete'), h(async (req, res) => {
  let g; if (SQL) g = await SQL.remove(req.params.id);
  else { const l = await read(); g = l.find(x => x.id === req.params.id); await write(l.filter(x => x.id !== req.params.id)); }
  const f = readFx(); if (g && f.unit.srv?.some(x => x.id === req.params.id)) saveFx({ ...f, unit: { ...f.unit, srv: f.unit.srv.filter(x => x.id !== req.params.id) } });
  if (g) audit(req.user.username, 'server-deleted', { server: g.name }); res.json({ ok: 1 });
}));
app.get('/api/export.xlsx', allow('export'), h(async (req, res) => { audit(req.user.username, 'excel-downloaded');
  if (SQL || !req.user.can.includes('see')) { const wb = workbook(shown(req, await read())); res.attachment('servers.xlsx'); return res.send(Buffer.from(await wb.xlsx.writeBuffer())); }
  if (!fs.existsSync(FILE)) await write([]); res.download(FILE, 'servers.xlsx');
}));

// ---------- exchange rates (to compare currencies) and the price list (cost per core, GB of RAM and GB of storage) ----------
const PRICES = ['core', 'ram', 'disk'], pricesOf = x => Object.fromEntries(PRICES.map(k => [k, x[k] ?? null])), priceText = x => `core ${x.core ?? '-'}, RAM ${x.ram ?? '-'}, storage ${x.disk ?? '-'}`;
const FXF = path.join(DIR, 'finance.json'), FX0 = { base: 'NPR', rates: {}, unit: { currency: 'NPR', per: [] } }, CUR = /^[A-Z]{3}$/;
const priced = L => L.map(({ spec, ...x }) => x).filter(x => PRICES.some(k => (x[k] ?? null) !== null)); // spec: a price that only version 15 had
const readFx = () => { try { const f = { ...FX0, ...JSON.parse(fs.readFileSync(FXF, 'utf8')) }, u = f.unit; return { ...f, unit: { ...u, per: priced(u.per), ...(u.srv ? { srv: priced(u.srv) } : {}) } }; } catch { return FX0; } };
const saveFx = f => { fs.writeFileSync(FXF + '.tmp', JSON.stringify(f, null, 2)); fs.renameSync(FXF + '.tmp', FXF); };
app.get('/api/finance', need(), (req, res) => { const f = readFx(); res.json(req.user.can.includes('see') ? f : { ...FX0, hidden: f.hidden }); });
// A provider was renamed (to: the new name) or removed (to: ''): its prices follow, and the old name is no longer offered
app.put('/api/provider', allow('edit'), h(async (req, res) => {
  const { from, to } = req.body || {}, name = v => typeof v === 'string' && v.length <= 80; if (!name(from) || !from || !name(to) || from === to) return res.status(400).json({ error: 'Send the provider and its new name.' });
  const f = readFx(), per = f.unit.per.filter(x => x.provider !== from), row = f.unit.per.find(x => x.provider === from);
  if (row && to && !per.some(x => x.provider === to)) per.push({ ...row, provider: to });
  saveFx({ ...f, unit: { ...f.unit, per }, hidden: [...new Set([...(f.hidden || []), from])].filter(x => x !== to).slice(-200) });
  audit(req.user.username, to ? 'provider-renamed' : 'provider-removed', { target: to ? `${from} to ${to}` : from }); res.json({ ok: 1 });
}));
app.put('/api/finance', allow('rates'), h(async (req, res) => { // { base, rates }, { unit } or { server }
  const { base, rates, unit, server } = req.body || {}, f = { ...readFx() }, bad = error => res.status(400).json({ error });
  const price = v => v === null || (typeof v === 'number' && v >= 0 && v < 1e9), badPrice = 'Each price must be a number, 0 or more.';
  if (base !== undefined || rates !== undefined || !(unit || server)) {
    const R = Object.entries(rates && typeof rates === 'object' ? rates : {});
    if (!CUR.test(base) || R.length > 40 || R.some(([k, v]) => !CUR.test(k) || k === base || typeof v !== 'number' || !(v > 0 && v < 1e9))) return bad('Each exchange rate must be a number above 0.');
    Object.assign(f, { base, rates: Object.fromEntries(R) });
  }
  if (unit) { // per: [{ provider ('' = every other provider), core, ram, disk }], a price or null, all per month
    const P = unit.per;
    if (!CUR.test(unit.currency) || !Array.isArray(P) || P.length > 100 || P.some(x => !x || typeof x.provider !== 'string' || x.provider.length > 80 || !Object.values(pricesOf(x)).every(price)) || new Set(P.map(x => x.provider)).size !== P.length) return bad(badPrice);
    f.unit = { ...f.unit, currency: unit.currency, per: P.map(x => ({ provider: x.provider, ...pricesOf(x) })) };
  }
  if (server) { // one server's own prices: { id, core, ram, disk }; all null = back to the prices of its provider
    const { id } = server, own = pricesOf(server), p = Object.values(own); if (typeof id !== 'string' || !id || id.length > 200 || !p.every(price)) return bad(badPrice);
    const s = (await read()).find(x => x.id === id); if (!s) return res.status(404).json({ error: 'This server no longer exists.' }); server.name = s.name;
    f.unit = { ...f.unit, srv: [...(f.unit.srv || []).filter(x => x.id !== id), ...(p.some(v => v !== null) ? [{ id, ...own }] : [])] };
  }
  saveFx(f);
  if (server) audit(req.user.username, 'server-prices-changed', { server: server.name, target: `${priceText(server)} ${f.unit.currency}` });
  if (base) audit(req.user.username, 'exchange-rates-changed', { target: [f.base, ...Object.entries(f.rates).map(([k, v]) => `1 ${k} = ${v}`)].join(', ') });
  if (unit) audit(req.user.username, 'price-list-changed', { target: f.unit.per.map(x => `${x.provider || 'All'}: ${priceText(x)} ${f.unit.currency}`).join('; ') });
  res.json({ ok: 1 });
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
