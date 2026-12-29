// Stands in for the mail program and for Zoho's API during the tests: writes each email to FAKE_MAIL instead of sending it. FAKE_MAIL + '.fail' holds an error code to answer with, or for the API { status, body }.
const M = require('module'), fs = require('fs'), load = M._load, F = process.env.FAKE_MAIL;
M._load = function (r, ...a) {
  if (r !== 'nodemailer') return load.call(this, r, ...a);
  return { createTransport: o => ({ close() {}, async sendMail(m) {
    if (fs.existsSync(F + '.fail')) throw Object.assign(new Error('stand-in failure'), { code: fs.readFileSync(F + '.fail', 'utf8') });
    fs.appendFileSync(F, JSON.stringify({ host: o.host, port: o.port, secure: o.secure, requireTLS: o.requireTLS, user: o.auth.user, pass: o.auth.pass, ...m }) + '\n');
  } }) };
};
const web = global.fetch, answer = (status, body) => new Response(JSON.stringify(body), { status });
global.fetch = async (u, o) => {
  const h = new URL(u); if (!/zoho|zepto/.test(h.host)) return web(u, o);
  if (fs.existsSync(F + '.fail')) { const f = JSON.parse(fs.readFileSync(F + '.fail', 'utf8')); return answer(f.status, f.body); }
  const b = JSON.parse(o.body); fs.appendFileSync(F, JSON.stringify({ api: h.href, auth: o.headers.Authorization, ...b, to: b.to[0].email_address, text: b.textbody, html: b.htmlbody }) + '\n'); return answer(201, { data: [{ code: 'EM_104' }], message: 'OK' });
};
