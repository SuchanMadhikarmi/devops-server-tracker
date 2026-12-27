// SQL Server storage: reads (and, if allowed, updates) existing tables laid out like the Excel sheets.
// It never creates, alters, empties or drops tables. A save only touches the rows of the server being saved.
const fs = require('fs'), path = require('path');
const { SHEETS, NUM, assemble, flatten } = require('./schema');

class StoreError extends Error { constructor(message, status = 400) { super(message); this.status = status; } } // message is safe to show to users

const norm = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); // "Client Apps", "client_apps", "ClientApps$" all match
const q = n => '[' + String(n).replace(/]/g, ']]') + ']';
const ALSO = { id: ['Server ID'], name: ['Server Name'] };                // other headings accepted in the Servers table
const NUMERIC = ['tinyint', 'smallint', 'int', 'bigint', 'decimal', 'numeric', 'float', 'real', 'money', 'smallmoney'], WHOLE = NUMERIC.slice(0, 4);
const DATES = ['date', 'datetime', 'datetime2', 'smalldatetime', 'datetimeoffset'], TEXT = ['char', 'nchar', 'varchar', 'nvarchar', 'text', 'ntext'];
const auto = c => c.identity || c.computed || c.type === 'timestamp';     // filled in by SQL Server itself

// ---------- settings: DATA_DIR/mssql.json ----------
function loadConfig(dir, { force = false } = {}) {
  const file = path.join(dir, 'mssql.json');
  if (!fs.existsSync(file)) return null;
  let c; try { c = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw new StoreError(`${file} is not valid JSON: ${e.message}`); }
  if (c.enabled !== true && !force) return null;
  const password = process.env.MSSQL_PASSWORD || c.password;
  for (const [k, v] of Object.entries({ server: c.server, database: c.database, user: c.user, password })) if (!v) throw new StoreError(`${file}: "${k}" is missing.`);
  const labels = Object.values(SHEETS).map(([label]) => label);
  for (const k of [...Object.keys(c.tables || {}), ...Object.keys(c.columns || {})]) if (!labels.includes(k)) throw new StoreError(`${file}: "${k}" is not one of ${labels.join(', ')}.`);
  for (const [t, cols] of Object.entries(c.columns || {})) {
    const known = Object.values(SHEETS).find(([l]) => l === t)[1].map(x => x[1]);
    for (const k of Object.keys(cols)) if (!known.includes(k)) throw new StoreError(`${file}: ${t} has no "${k}" heading. Use one of: ${known.join(', ')}.`);
  }
  return { ...c, password, schema: c.schema || 'dbo', readOnly: c.readOnly !== false }; // read-only unless switched off on purpose
}

function driverConfig(c) {
  const [host, inst] = String(c.server).split('\\');
  return {
    server: host, database: c.database, user: c.user, password: c.password, ...(c.domain ? { domain: c.domain } : {}),
    ...(inst ? {} : { port: Number(c.port) || 1433 }),
    connectionTimeout: 10000, requestTimeout: 30000, pool: { max: 4 },
    options: { encrypt: c.encrypt !== false, trustServerCertificate: c.trustServerCertificate === true, abortTransactionOnError: true, ...(inst ? { instanceName: inst } : {}) },
  };
}

// ---------- find the tables and match their columns ----------
const CATALOG = `SELECT t.name AS tbl, c.name AS col, ty.name AS type, c.max_length AS size, c.is_nullable AS nullable, c.is_identity AS ident, c.is_computed AS computed, c.default_object_id AS def
FROM sys.objects AS t
JOIN sys.schemas AS s ON s.schema_id = t.schema_id
JOIN sys.columns AS c ON c.object_id = t.object_id
JOIN sys.types AS ty ON ty.user_type_id = c.system_type_id
WHERE t.type IN ('U', 'V') AND s.name = @schema
ORDER BY t.name, c.column_id`;

function matchTables(rows, c) {
  const all = {};
  for (const r of rows) (all[r.tbl] ||= []).push({ name: r.col, type: r.type, chars: r.size < 0 ? Infinity : /^n/.test(r.type) ? r.size / 2 : r.size, nullable: !!r.nullable, identity: !!r.ident, computed: !!r.computed, hasDefault: !!r.def });
  const map = {};
  for (const [key, [label, cols]] of Object.entries(SHEETS)) {
    const want = c.tables?.[label], found = Object.keys(all).filter(t => want ? t.toLowerCase() === want.toLowerCase() : norm(t) === norm(label));
    if (found.length > 1) throw new StoreError(`More than one table could be "${label}": ${found.join(', ')}. Choose one under "tables" in mssql.json.`);
    if (!found.length) { if (want) throw new StoreError(`Table "${c.schema}.${want}" (for "${label}") was not found, or this login cannot see it.`); continue; }
    const have = all[found[0]], used = new Set(), use = {}, take = (k, test) => { const m = have.find(x => !used.has(x) && test(x)); if (m) { used.add(m); use[k] = m; } };
    for (const [k, h] of cols) { const o = c.columns?.[label]?.[h]; if (o) { take(k, x => x.name.toLowerCase() === o.toLowerCase()); if (!use[k]) throw new StoreError(`Column "${o}" (for "${h}") was not found in table ${found[0]}.`); } }
    for (const [k, h] of cols) if (!use[k]) take(k, x => norm(x.name) === norm(h));
    for (const [k] of cols) if (!use[k]) take(k, x => norm(x.name) === norm(k) || (key === 'servers' && (ALSO[k] || []).some(a => norm(a) === norm(x.name))));
    for (const k of key === 'servers' ? ['id', 'name'] : ['sid']) if (!use[k]) throw new StoreError(`Table ${found[0]} has no "${cols.find(x => x[0] === k)[1]}" column. Name it under "columns" in mssql.json.`);
    map[key] = { label, table: found[0], sql: `${q(c.schema)}.${q(found[0])}`, use, missing: cols.filter(([k]) => !use[k]).map(x => x[1]), extra: have.filter(x => !used.has(x)), order: have.find(x => x.identity) };
  }
  if (!map.servers) throw new StoreError(`No "Servers" table found in schema "${c.schema}" of database "${c.database}". Tables this login can see: ${Object.keys(all).slice(0, 30).join(', ') || 'none'}.`);
  return map;
}

// ---------- values ----------
const fromSql = v => v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : typeof v === 'string' ? v.trim() : v;

function toSql(sql, col, v, where) { // -> [driver type, value]
  const s = String(v ?? '').trim();
  if (NUMERIC.includes(col.type)) {
    if (s === '') return [sql.Float, col.nullable ? null : 0];
    const n = Number(s); if (!Number.isFinite(n)) throw new StoreError(`${where}: "${s}" is not a number.`);
    if (WHOLE.includes(col.type) && !Number.isInteger(n)) throw new StoreError(`${where}: this column only takes whole numbers, not ${s}.`);
    return [sql.Float, n];
  }
  if (DATES.includes(col.type)) {
    if (s === '' && col.nullable) return [sql.VarChar(8), null];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new StoreError(`${where}: ${s ? `"${s}" is not a date` : 'a date is required'}.`);
    return [sql.VarChar(8), s.replace(/-/g, '')]; // yyyymmdd is read the same way whatever the server's language
  }
  if (col.type === 'bit' && !/^(yes|no|true|false|1|0|)$/i.test(s)) throw new StoreError(`${where}: this column only holds yes or no, so "${s}" cannot be saved.`);
  if (col.type === 'bit') return [sql.Bit, s === '' && col.nullable ? null : /^(yes|true|1)$/i.test(s)];
  if (!TEXT.includes(col.type)) throw new StoreError(`${where}: the app cannot write to a ${col.type} column.`);
  if (s.length > col.chars) throw new StoreError(`${where}: too long, the column holds ${col.chars} characters.`);
  return [sql.NVarChar(sql.MAX), s === '' && col.nullable ? null : s];
}

function createStore(c, sql = require('mssql')) {
  let ready = null;
  const open = () => {
    if (!ready) {
      ready = (async () => {
        const pool = new sql.ConnectionPool(driverConfig(c));
        pool.on('error', e => console.error('SQL Server:', e.message));
        try {
          await pool.connect();
          const r = await pool.request().input('schema', sql.NVarChar(128), c.schema).query(CATALOG);
          return { pool, map: matchTables(r.recordset, c) };
        } catch (e) { pool.close().catch(() => {}); throw e; }
      })();
      ready.catch(() => { ready = null; }); // try again on the next request
    }
    return ready;
  };
  const friendly = e => {
    if (e instanceof StoreError) return e;
    console.error('SQL Server:', e.message);
    if (e.name === 'RequestError' && e.code === 'EREQUEST') return new StoreError(`SQL Server did not accept this: ${e.message}`);
    return new StoreError('Cannot reach SQL Server. Ask an administrator to check the app log.', 503);
  };
  const idType = sql.NVarChar(400);

  async function rows(from, map, id) {
    const out = {};
    for (const [key, [, cols]] of Object.entries(SHEETS)) {
      const t = map[key]; out[key] = []; if (!t) continue;
      const idCol = key === 'servers' ? t.use.id : t.use.sid, r = from.request(); if (id !== undefined) r.input('id', idType, id);
      const res = await r.query(`SELECT ${Object.entries(t.use).map(([k, x]) => `${q(x.name)} AS ${q(k)}`).join(', ')} FROM ${t.sql}${id !== undefined ? ` WHERE ${q(idCol.name)} = @id` : ''}${t.order ? ` ORDER BY ${q(t.order.name)}` : ''}`);
      out[key] = res.recordset.map(x => Object.fromEntries(cols.map(([k]) => [k, fromSql(x[k])]))).filter(o => Object.values(o).some(v => v !== ''));
    }
    return out;
  }

  const read = async () => { try { const { pool, map } = await open(); return assemble(await rows(pool, map)); } catch (e) { throw friendly(e); } };

  async function change(fn) {
    if (c.readOnly) throw new StoreError('The SQL Server connection is read-only.', 403);
    try {
      const { pool, map } = await open(), tx = new sql.Transaction(pool);
      await tx.begin();
      try { const out = await fn(tx, map); await tx.commit(); return out; } catch (e) { try { await tx.rollback(); } catch {} throw e; }
    } catch (e) { throw friendly(e); }
  }

  // Locks the server's row until the transaction ends, and makes sure the ID belongs to exactly one row
  async function lockRow(tx, t, id) {
    const n = (await tx.request().input('id', idType, id).query(`SELECT COUNT(*) AS n FROM ${t.sql} WITH (UPDLOCK, HOLDLOCK) WHERE ${q(t.use.id.name)} = @id`)).recordset[0].n;
    if (n > 1) throw new StoreError(`${n} rows in ${t.table} have the ID "${id}". Give each server its own ID first.`);
    return n === 1;
  }

  async function insert(tx, t, cols, row) {
    const r = tx.request(), names = [];
    for (const [k, h] of cols) {
      const col = t.use[k], v = row[k] ?? '', blank = v === '' || (t.label === 'Servers' && NUM.includes(k) && !Number(v)), where = `${t.label}, ${h}`;
      if (!col) { if (!blank && k !== 'sname') throw new StoreError(`${t.table} has no "${h}" column, so "${v}" cannot be saved.`); continue; }
      if (auto(col)) { if (k === 'id' || k === 'sid') throw new StoreError(`${where}: SQL Server numbers this column itself, so the app cannot add rows here.`); continue; }
      if (blank && (col.nullable || col.hasDefault)) continue;
      const [type, value] = toSql(sql, col, v, where);
      r.input('p' + names.length, type, value); names.push(col.name);
    }
    await r.query(`INSERT INTO ${t.sql} (${names.map(q).join(', ')}) VALUES (${names.map((_, i) => '@p' + i).join(', ')})`);
  }

  // next: the server as edited. was: the server as the browser last loaded it, so only real edits are applied.
  const save = (id, next, was) => change(async (tx, map) => {
    const T = map.servers, exists = await lockRow(tx, T, id);
    next = { ...next, id };
    if (!exists) {
      if (was) throw new StoreError('This server was deleted, renumbered or has no ID in SQL Server. Your change was not saved.', 409);
      if (!TEXT.includes(T.use.id.type)) throw new StoreError(`New servers cannot be added from the app, because the ID column in ${T.table} is ${T.use.id.type}, not text.`);
    }
    const before = exists ? assemble(await rows(tx, map, id))[0] : null, same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
    if (before && !was) throw new StoreError('A server with this ID is already in SQL Server, so nothing was saved.', 409);
    if (before) for (const k of Object.keys({ ...before, ...next })) {
      if (k === 'id' || same(next[k], was[k])) { next[k] = before[k]; continue; }                             // not edited here
      if (!same(before[k], was[k]) && !same(before[k], next[k])) throw new StoreError('Someone else changed this server at the same time. The latest version has been loaded, so please make your change again.', 409);
    }
    const a = before && flatten(before), b = flatten(next), [, F] = SHEETS.servers, row = b.servers[0];
    if (!before) await insert(tx, T, F, row);
    else {
      const r = tx.request().input('id', idType, id), set = [], cell = (o, k) => NUM.includes(k) ? Number(o[k]) || 0 : String(o[k] ?? '');
      for (const [k, h] of F) {
        if (k === 'id' || cell(row, k) === cell(a.servers[0], k)) continue;
        const col = T.use[k]; if (!col || auto(col)) throw new StoreError(`${T.table} has no "${h}" column the app can write to, so this change cannot be saved.`);
        const [type, value] = toSql(sql, col, row[k], h); r.input('p' + set.length, type, value); set.push(`${q(col.name)} = @p${set.length}`);
      }
      if (set.length) await r.query(`UPDATE ${T.sql} SET ${set.join(', ')} WHERE ${q(T.use.id.name)} = @id`);
    }
    for (const [key, [label, cols]] of Object.entries(SHEETS)) {
      if (key === 'servers') continue;
      const t = map[key], own = cols.filter(([k]) => k !== 'sid' && k !== 'sname'), sig = L => JSON.stringify(L.map(r => JSON.stringify(own.map(([k]) => String(r[k] ?? '')))).sort());
      if (sig(b[key]) === sig(a ? a[key] : [])) { // nothing changed here except perhaps the server's name
        if (t?.use.sname && !auto(t.use.sname) && before && before.name !== next.name && b[key].length) { const [type, value] = toSql(sql, t.use.sname, next.name, label); await tx.request().input('id', idType, id).input('n', type, value).query(`UPDATE ${t.sql} SET ${q(t.use.sname.name)} = @n WHERE ${q(t.use.sid.name)} = @id`); }
        continue;
      }
      if (!t) throw new StoreError(`There is no "${label}" table in SQL Server, so this change cannot be saved.`);
      const lost = t.extra.filter(x => !auto(x)).map(x => x.name); // rows are replaced, which would blank columns the app does not know
      if (a?.[key].length && lost.length) throw new StoreError(`${t.table} has columns the app does not use (${lost.join(', ')}). Saving would clear them, so this change was not saved.`);
      if (a?.[key].length) await tx.request().input('id', idType, id).query(`DELETE FROM ${t.sql} WHERE ${q(t.use.sid.name)} = @id`);
      for (const x of b[key]) await insert(tx, t, cols, x);
    }
    return { before, after: next };
  });

  const remove = id => change(async (tx, map) => {
    if (!await lockRow(tx, map.servers, id)) return null;
    const before = assemble(await rows(tx, map, id))[0];
    for (const key of [...Object.keys(SHEETS)].reverse()) { const t = map[key]; if (t) await tx.request().input('id', idType, id).query(`DELETE FROM ${t.sql} WHERE ${q((key === 'servers' ? t.use.id : t.use.sid).name)} = @id`); }
    return before;
  });

  return { read, save, remove, readOnly: c.readOnly, where: `${c.server}, database ${c.database}`, inspect: async () => { const { pool, map } = await open(); return { map, rows: await rows(pool, map) }; }, close: async () => { try { (await ready).pool.close(); } catch {} } };
}

module.exports = { loadConfig, createStore, StoreError };
