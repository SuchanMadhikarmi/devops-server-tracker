/* Interface behaviour on top of the app: jump menu, toasts, drawer sections, menus and shortcuts. */
(() => {
  const q = s => document.querySelector(s), dlg = q('#dlg');
  const go = tab => q(`.tabs [data-tab=${tab}]`).click();
  const closeNav = () => { q('.side').classList.remove('open'); q('#menuBtn').setAttribute('aria-expanded', 'false'); };

  // ---- jump menu (Ctrl K): pages, actions, servers and clients
  const cmd = document.createElement('dialog'); cmd.id = 'cmd'; cmd.setAttribute('aria-label', 'Go to');
  cmd.innerHTML = '<input type="text" placeholder="Go to a server, client or page" aria-label="Go to a server, client or page" autocomplete="off" spellcheck="false"><div id="cmdList"></div>';
  document.body.append(cmd);
  const box = cmd.querySelector('input'), list = cmd.querySelector('#cmdList'); let hits = [], at = 0;
  function find() {
    const t = box.value.trim().toLowerCase(), has = (...v) => v.some(x => String(x || '').toLowerCase().includes(t)), see = can('see');
    const pages = [['Inventory', 'inv'], ['Inactive servers', 'off'], ...(see ? [['Billing', 'bill'], ['Server costs', 'cost'], ['Profit and loss', 'pl']] : []), ['Apps and backups', 'apps'], ['Analytics', 'ana']].filter(([n]) => has(n)).map(([n, k]) => ({ n, d: 'Page', f: () => go(k) }));
    if ((can('edit') || can('money')) && has('Providers and other lists')) pages.push({ n: 'Providers and other lists', d: 'Rename or remove', f: () => optDlg() });
    if (can('add') && has('Add server')) pages.push({ n: 'Add server', d: 'Action', f: () => form() });
    const servers = S.filter(s => has(s.name, s.ip, s.host)).map(s => ({ n: s.name, d: [s.ip, isOff(s) ? s.status : ''].filter(Boolean).join(', '), f: () => detail(s.id) }));
    const clients = !t ? [] : S.flatMap(s => [...logOf(s).filter(e => !e.removed).map(e => e.client), ...otherNames(s)].filter(c => has(c)).map(c => ({ n: c, d: 'Client on ' + s.name, f: () => detail(s.id) })));
    const apps = !t ? [] : S.flatMap(s => (s.clientApps || []).filter(a => has(a.name, a.url)).map(a => ({ n: a.name || a.url, d: `Application, ${[a.client, s.name].filter(Boolean).join(', ')}`, f: () => detail(s.id) })));
    hits = (t ? [...servers, ...clients, ...apps, ...pages] : [...pages, ...servers]).slice(0, 40); at = 0; draw();
  }
  function draw() {
    list.innerHTML = hits.map((h, i) => `<button type="button" tabindex="-1" class="${i === at ? 'on' : ''}" data-i="${i}">${esc(h.n)}<small>${esc(h.d)}</small></button>`).join('') || '<p>Nothing matches. Try part of a name or IP address.</p>';
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  const run = i => { const h = hits[i]; if (!h) return; cmd.close(); closeNav(); h.f(); };
  const openCmd = () => { if (dlg.open || cmd.open) return; box.value = ''; find(); cmd.showModal(); box.focus(); };
  box.addEventListener('input', find);
  box.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; draw(); } }
    else if (e.key === 'Enter') { e.preventDefault(); run(at); }
  });
  list.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) run(+b.dataset.i); });
  cmd.addEventListener('click', e => { if (e.target === cmd) cmd.close(); });
  q('#cmdBtn').addEventListener('click', openCmd);
  if (/Mac/.test(navigator.platform)) q('#cmdBtn kbd').textContent = '\u2318 K';

  // ---- save and error messages appear as a short toast
  const mode = q('#mode'); let timer; mode.setAttribute('role', 'status');
  new MutationObserver(() => {
    const t = mode.textContent; if (!t || /^Connected/.test(t)) return;
    mode.classList.add('show'); clearTimeout(timer); if (mode.dataset.hold) return; timer = setTimeout(() => mode.classList.remove('show'), t.startsWith('\u26a0') ? 8000 : 2600);
  }).observe(mode, { childList: true, characterData: true, subtree: true });

  // ---- section tabs at the top of the drawer, following the scroll position
  const SHORT = { 'Docker containers': 'Containers', 'Backup paths per client': 'Backups', 'Backup paths': 'Backups', 'Actual capacity vs specs added': 'Capacity', 'Removal and notes': 'Removal', 'Clients and billing': 'Clients', 'Client applications': 'Apps', 'Profit and loss': 'Profit', 'Cost and profit': 'Cost', 'Upgrade history': 'Upgrades', 'Specs added as clients grew': 'Growth', 'Specs added over time': 'Growth' };
  let spy = null;
  new MutationObserver(() => {
    const head = dlg.querySelector('.dh'), body = dlg.querySelector('.db'); if (head?.querySelector('.secnav')) return; spy = null; dlg.scrollTop = 0;
    if (!head || !body) return;
    const marks = [...body.querySelectorAll('fieldset>legend, details.fsd>summary, :scope>h3')]; if (marks.length < 2) return;
    const nav = document.createElement('nav'); nav.className = 'secnav'; nav.setAttribute('aria-label', 'Sections');
    const items = [{ label: 'Overview', el: null }, ...marks.map(m => { const n = m.textContent.replace(/\s*\(.*$/, '').trim(); return { label: SHORT[n] || n, el: m.tagName === 'H3' ? m : m.parentElement }; })];
    const top = el => el ? el.getBoundingClientRect().top - dlg.getBoundingClientRect().top - head.offsetHeight : 0;
    items.forEach(i => {
      const b = i.btn = document.createElement('button'); b.type = 'button'; b.textContent = i.label; nav.append(b);
      b.onclick = () => { if (i.el?.tagName === 'DETAILS') i.el.open = true; dlg.scrollTo({ top: i.el ? dlg.scrollTop + top(i.el) - 8 : 0, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
    });
    head.append(nav);
    spy = () => { const end = dlg.scrollTop > 0 && dlg.scrollTop + dlg.clientHeight >= dlg.scrollHeight - 2; let cur = items[0]; items.forEach(i => { if (i.el && top(i.el) <= 40) cur = i; }); if (end) cur = items.at(-1); items.forEach(i => i.btn.classList.toggle('on', i === cur)); };
    spy();
  }).observe(dlg, { childList: true });
  dlg.addEventListener('scroll', () => spy && spy(), { passive: true });

  // ---- menus, mobile navigation, shortcuts
  document.addEventListener('click', e => {
    document.querySelectorAll('.colmenu[open], .fdd[open], .acct[open]').forEach(d => { if (!d.contains(e.target) || (e.target.closest('.menu-list button') && e.target.closest('details') === d)) d.open = false; });
    if (e.target.closest('#menuBtn')) q('#menuBtn').setAttribute('aria-expanded', q('.side').classList.toggle('open'));
    else if (e.target.closest('.tabs button, .side .menu-list button')) closeNav();
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); cmd.open ? cmd.close() : openCmd(); return; }
    if (e.key === 'Escape') document.querySelectorAll('.colmenu[open], .fdd[open], .acct[open]').forEach(d => { d.open = false; });
    if (e.key !== '/' || dlg.open || cmd.open || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    const f = [q('#q'), q('#bq'), q('#ucQ'), q('#plQ'), q('#apQ')].find(i => i.offsetParent); if (f) { e.preventDefault(); f.focus(); }
  });
  q('#theme').addEventListener('click', () => { try { localStorage.setItem('trk-theme', document.documentElement.dataset.theme); } catch {} });
})();
