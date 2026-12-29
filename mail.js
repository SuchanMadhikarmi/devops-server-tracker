// Email through Zoho: with an API key (Zoho CPaaS, formerly ZeptoMail; via: 'api') or from a mailbox over SMTP. An admin enters the settings in the app; they are kept in DATA_DIR/mail.json. No file = no email.
const fs = require('fs'), path = require('path');
const HOST = /^[a-z0-9]([a-z0-9.-]{0,250}[a-z0-9])?$/i, PORTS = [465, 587], API = ['com', 'in', 'eu', 'com.au', 'jp', 'sa'].map(r => 'cpaas.zoho.' + r).concat('cpaas.zohocloud.ca'); // the key is only ever sent to these
const isAddr = v => typeof v === 'string' && v.length <= 200 && /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/.test(v);
class MailError extends Error {}
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), oneLine = (v, n) => String(v ?? '').replace(/[\r\n\t"<>]+/g, ' ').trim().slice(0, n);

module.exports = DIR => {
  const FILE = path.join(DIR, 'mail.json');
  const load = () => { try { const c = JSON.parse(fs.readFileSync(FILE, 'utf8')); return (c.via === 'api' ? API.includes(c.host) && c.key && c.from : c.host && c.user && c.pass) && c.url ? c : null; } catch (e) { if (e.code !== 'ENOENT') console.error(`${FILE} cannot be read, so no email is sent: ${e.message}`); return null; } };
  const shown = () => { const c = load(); return c ? { ready: true, via: c.via || 'smtp', host: c.host, port: c.port, user: c.user, from: c.from, name: c.name, url: c.url } : { ready: false }; }; // never the password or the key

  function save(b) {
    const old = load(), t = k => String(b?.[k] ?? '').trim(), api = b?.via === 'api', c = { via: api ? 'api' : 'smtp', host: t('host').toLowerCase(), from: t('from'), name: oneLine(b?.name, 60) || 'DevOps Server Tracker' };
    if (api) {
      if (!API.includes(c.host)) throw new MailError('Choose the region of your Zoho account.');
      c.key = String(b?.key ?? '').replace(/^\s*Zoho-enczapikey\s+/i, '').replace(/\s+/g, '') || (old?.via === 'api' ? old.key : '');
      if (!c.key) throw new MailError('Enter the API key (Send Mail Token) from Zoho.'); if (!/^[\w+/=.-]{20,1000}$/.test(c.key)) throw new MailError('That is not a complete API key. Copy it again from Zoho.');
      if (!isAddr(c.from)) throw new MailError('Enter the sender address, on the domain you verified in Zoho.');
    } else {
      Object.assign(c, { port: Number(b?.port), user: t('user'), pass: String(b?.pass ?? '') });
      if (!HOST.test(c.host)) throw new MailError('Enter the mail server, for example smtppro.zoho.com.');
      if (!PORTS.includes(c.port)) throw new MailError('The port must be 465 or 587.');
      if (!c.user || c.user.length > 200 || /\s/.test(c.user)) throw new MailError('Enter the mailbox, for example noreply@yourcompany.com.');
      if (!c.from) c.from = c.user; if (!isAddr(c.from)) throw new MailError('The sender must be a full email address.');
      // a saved password is only ever used for the server and mailbox it was entered for
      if (!c.pass) { if (!old?.pass) throw new MailError('Enter the password of the mailbox.'); if (old.host !== c.host || old.user !== c.user) throw new MailError('Enter the password again, because the mail server or mailbox changed.'); c.pass = old.pass; }
      if (c.pass.length > 500) throw new MailError('That password is too long.');
    }
    let u; try { u = new URL(t('url')); } catch {} if (!u || !['http:', 'https:'].includes(u.protocol)) throw new MailError('Enter the address people use to open this app, starting with https://');
    c.url = u.origin;
    const tmp = FILE + '.tmp'; fs.rmSync(tmp, { force: true }); fs.writeFileSync(tmp, JSON.stringify(c, null, 2), { mode: 0o600 }); fs.renameSync(tmp, FILE);
  }

  const reason = (e, c) => {
    if (e.code === 'EAUTH') return `${c.host} did not accept the mailbox or its password. With two-step sign-in, Zoho needs an app-specific password. Also check that the mail server matches the region of your account.`;
    if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ENOTFOUND', 'ETLS'].includes(e.code)) return `No secure connection to ${c.host} on port ${c.port} (${oneLine(e.message, 120)}). Check that this server may connect out on that port.`;
    return `${c.host} refused the email: ${oneLine(e.response || e.message, 200)}`;
  };
  // what Zoho's error codes mean for the admin
  const apiReason = (status, j, c) => {
    const e = j?.error || {}, codes = [e.code, ...(Array.isArray(e.details) ? e.details : []).map(d => d?.code)], is = (...x) => x.some(k => codes.includes(k));
    if (is('SERR_157') || (status === 401 && !is('SERR_156'))) return `${c.host} did not accept the API key. Check that the key is complete and still active, and that the region matches your Zoho account.`;
    if (is('SM_111')) return `The domain of ${c.from} is not verified for this key. In Zoho, verify the domain and link it to the Agent the key belongs to.`;
    if (is('SERR_156')) return 'Zoho only accepts this key from certain IP addresses. Add the address of this server to the allowed IPs in Zoho.';
    if (is('TM_3501', 'TM_5001')) return 'The email credits in Zoho have run out or expired. Buy new ones in Zoho.';
    return `${c.host} refused the email (${status}): ${oneLine([e.message, ...(Array.isArray(e.details) ? e.details : []).map(d => d?.message)].filter(Boolean).join(', ') || 'no reason given', 200)}`;
  };
  async function sendApi(c, to, subject, text, html) {
    let r; try {
      r = await fetch(`https://${c.host}/v1.1/email`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Zoho-enczapikey ${c.key}` },
        body: JSON.stringify({ from: { address: c.from, name: c.name }, to: [{ email_address: { address: to } }], subject, textbody: text, htmlbody: html, track_clicks: false, track_opens: false }) }); // no tracking: it would send the password links through another site
    } catch (e) { throw new MailError(`No connection to ${c.host} (${oneLine(e.cause?.code || e.cause?.message || e.message, 120)}). Check that this server may open https addresses.`); }
    const j = await r.json().catch(() => null); if (!r.ok || j?.error) throw new MailError(apiReason(r.status, j, c));
  }
  async function sendSmtp(c, to, subject, text, html) {
    let nm; try { nm = require('nodemailer'); } catch (e) { console.error('Email:', e.message); throw new MailError(Number(process.versions.node.split('.')[0]) < 20 ? 'Sending from a mailbox needs Node.js 20 or newer on the server. An API key works without it.' : 'The mail program is missing. Run npm install in the app folder and restart the app.'); }
    const T = nm.createTransport({ host: c.host, port: c.port, secure: c.port === 465, requireTLS: true, auth: { user: c.user, pass: c.pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000, disableFileAccess: true, disableUrlAccess: true });
    try { await T.sendMail({ from: { name: c.name, address: c.from }, to: { name: '', address: to }, subject, text, html }); } catch (e) { throw new MailError(reason(e, c)); } finally { T.close?.(); }
  }
  // lines: plain text paragraphs; link: { label, url }
  async function send(to, subject, lines, link) {
    const c = load(); if (!c) throw new MailError('Email is not set up yet. An admin can do that under Email settings.');
    const p = 'margin:0 0 14px;font:15px/1.5 Arial,sans-serif;color:#15181c', text = [...lines, ...(link ? [`${link.label}: ${link.url}`] : [])].join('\n\n') + '\n';
    const html = `<div style="max-width:520px;padding:8px">${lines.map(l => `<p style="${p}">${esc(l)}</p>`).join('')}${link ? `<p style="${p}"><a href="${esc(link.url)}" style="display:inline-block;padding:10px 18px;border-radius:6px;background:#15181c;color:#ffffff;text-decoration:none">${esc(link.label)}</a></p><p style="${p};font-size:13px;color:#5b6470">If the button does not work, copy this address into your browser:<br>${esc(link.url)}</p>` : ''}</div>`;
    await (c.via === 'api' ? sendApi : sendSmtp)(c, to, oneLine(subject, 150), text, html);
  }
  return { shown, save, send, ready: () => !!load(), url: () => load()?.url, forget: () => fs.rmSync(FILE, { force: true }) };
};
Object.assign(module.exports, { MailError, isAddr });
