/* 01-core.js — app-wide helpers: i18n, icons, DOM, storage (IndexedDB + localStorage), toasts, menus, dialogs, busy. */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const ZH = () => !!window.__ZH;
// null / false children are skipped everywhere (conditional UI pieces), never rendered as the text "null"
for (const P of [Element.prototype, DocumentFragment.prototype]) for (const m of ['append', 'prepend']) { const f = P[m]; P[m] = function (...a) { return f.apply(this, a.filter(x => x != null && x !== false)); }; }
const T = (en, zh) => zh === undefined ? (ZH() && window.__tr ? window.__tr(en) : en) : (ZH() ? zh : en);
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => v && v[k] !== undefined ? v[k] : m);
const Tf = (s, v) => fill(s, v);
PE.T = T; PE.Tf = Tf;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k]; if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v; else if (k === 'text') e.textContent = v;
    else if (v === true) e.setAttribute(k, ''); else e.setAttribute(k, v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const IC = {
 select:'<path d="M5 3l14 8-6 2-3 6z"/>', edittext:'<path d="M4 7V5h10v2M9 5v12M6 17h6"/><path d="M15 13l4-4 2 2-4 4h-2z"/>',
 text:'<path d="M5 6V4h14v2M12 4v16M9 20h6"/>', pen:'<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>',
 highlighter:'<path d="M9 15l-3 3v2h4l2-2"/><path d="M9 15l8-11 4 3-8 11z"/>', eraser:'<path d="M7 20h12"/><path d="M5 15l9-10 6 6-8 9H8z"/>',
 highlight:'<rect x="3" y="8" width="18" height="8" rx="1" fill="currentColor" opacity=".25"/><path d="M6 12h12"/>',
 underline:'<path d="M7 4v7a5 5 0 0010 0V4M5 20h14"/>', strike:'<path d="M4 12h16M16 7c0-2-2-3-4-3s-4 1-4 3 2 3 4 4 4 2 4 4-2 3-4 3-4-1-4-3"/>',
 rect:'<rect x="4" y="5" width="16" height="14" rx="1"/>', ellipse:'<ellipse cx="12" cy="12" rx="8" ry="6"/>', line:'<path d="M5 19L19 5"/>',
 arrow:'<path d="M5 19L19 5M10 5h9v9"/>', comment:'<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
 link:'<path d="M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1"/><path d="M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1"/>',
 redact:'<rect x="3" y="8" width="18" height="8" fill="currentColor"/><path d="M3 4h7M14 20h7"/>', whiteout:'<rect x="4" y="6" width="16" height="12" rx="1"/><path d="M8 10l8 4M8 14l3-1"/>',
 stamp:'<path d="M9 12V8a3 3 0 016 0v4"/><path d="M5 12h14v4H5zM4 20h16"/>', image:'<rect x="3" y="5" width="18" height="14" rx="1"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
 sign:'<path d="M3 17c3-6 5-9 7-9s-1 9 1 9 3-5 5-5 1 4 3 4"/><path d="M3 21h18"/>', signup:'<path d="M12 15V4M8 8l4-4 4 4"/><path d="M4 20c2-3 3-4 5-4s1 3 3 3 2-2 4-2 2 1 4 1"/>',
 undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-4"/>', redo:'<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h4"/>',
 zoomin:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8 11h6M11 8v6"/>', zoomout:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8 11h6"/>',
 fitw:'<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>', fitp:'<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>', rotl:'<path d="M4 4v5h5"/><path d="M5 9a8 8 0 112 8"/>', rotr:'<path d="M20 4v5h-5"/><path d="M19 9a8 8 0 10-2 8"/>',
 trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', copy:'<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>', plus:'<path d="M12 5v14M5 12h14"/>',
 file:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>', fileplus:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M12 11v6M9 14h6"/>',
 export:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', claude:'<path fill-rule="evenodd" clip-rule="evenodd" d="M5 4.5h14a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6.2L8 21.2V17.5H5a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zM6.5 11a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0zM10.5 11a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0zM14.5 11a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0z" fill="currentColor" stroke="none"/>',
 tools:'<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><path d="M16.5 13v7M13 16.5h7"/>',
 bulb:'<path d="M9 18h6M10 21h4M12 3a6 6 0 00-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 00-4-10z"/>', x:'<path d="M6 6l12 12M18 6L6 18"/>',
 up:'<path d="M6 15l6-6 6 6"/>', down:'<path d="M6 9l6 6 6-6"/>', right:'<path d="M9 6l6 6-6 6"/>', left:'<path d="M15 6l-6 6 6 6"/>',
 grid:'<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
 sidebar:'<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M9 4v16"/>', panel:'<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M15 4v16"/>',
 more:'<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>', lock:'<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V8a4 4 0 018 0v3"/>',
 check:'<path d="M5 12l5 5 9-10"/>', layers:'<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>', send:'<path d="M4 12l16-8-6 16-3-7z"/>', stop:'<rect x="6" y="6" width="12" height="12" rx="1"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>', warn:'<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>', upload:'<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
 blank:'<path d="M6 3h8l4 4v14H6z" stroke-dasharray="3 2"/>', top:'<path d="M5 4h14M12 20V8M7 13l5-5 5 5"/>', bottom:'<path d="M5 20h14M12 4v12M7 11l5 5 5-5"/>',
 reverse:'<path d="M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3"/>', scissors:'<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5L20 19M8.5 15.5L20 5"/>',
 pencil:'<path d="M4 20l1-5L16 4l4 4L9 19z"/>', front:'<path d="M12 4v12M7 9l5-5 5 5M5 20h14"/>', back:'<path d="M12 20V8M7 15l5 5 5-5M5 4h14"/>',
 droplet:'<path d="M12 3c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11z"/>', form:'<rect x="3" y="5" width="18" height="5" rx="1"/><rect x="3" y="14" width="5" height="5" rx="1"/><path d="M11 16.5h9"/>',
 compress:'<path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5"/>', convert:'<path d="M4 7h13l-3-3M20 17H7l3 3"/>', gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
 eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', present:'<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M12 16v4M8 20h8M10 8l4 2-4 2z"/>',
 ocr:'<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M8 10h8M8 14h5"/>', book:'<path d="M5 4h10a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h10"/>'
};
const ic = (n, cls) => `<svg class="i${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ''}</svg>`;
const icEl = (n) => { const s = document.createElement('span'); s.style.display = 'contents'; s.innerHTML = ic(n); return s.firstChild; };
// ---- storage ------------------------------------------------------------------------------------------
const LS = {
  get(k, d) { try { const v = localStorage.getItem('pdfed.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pdfed.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    let req; try { req = indexedDB.open('pdf-editor', 1); } catch (e) { return res(null); }
    req.onupgradeneeded = () => { const d = req.result; for (const s of ['sessions', 'blobs', 'recent']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
    req.onsuccess = () => res(req.result); req.onerror = () => res(null); req.onblocked = () => res(null);
    setTimeout(() => res(null), 4000);
  });
  return dbp;
}
async function idb(store, mode, fn) {
  const d = await db(); if (!d) throw new Error('storage unavailable');
  return new Promise((res, rej) => {
    let t; try { t = d.transaction(store, mode); } catch (e) { return rej(e); }
    const s = t.objectStore(store); let out; const r = fn(s);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('aborted'));
  });
}
const IDB = {
  get: (st, k) => idb(st, 'readonly', s => s.get(k)).catch(() => undefined),
  put: (st, k, v) => idb(st, 'readwrite', s => s.put(v, k)),
  del: (st, k) => idb(st, 'readwrite', s => s.delete(k)).catch(() => {}),
  all: (st) => idb(st, 'readonly', s => s.getAll()).catch(() => []),
  keys: (st) => idb(st, 'readonly', s => s.getAllKeys()).catch(() => [])
};
// ---- toasts --------------------------------------------------------------------------------------------
function toast(msg, opts = {}) {
  const box = $('#toasts'); if (!box) return;
  const t = h('div', {class: 'toast' + (opts.err ? ' err' : ''), role: opts.err ? 'alert' : 'status'}, h('span', null, msg));
  if (opts.action) t.append(h('button', {onclick: () => { t.remove(); opts.action.run(); }}, opts.action.label));
  t.append(h('button', {'aria-label': T('Dismiss', '关闭'), onclick: () => t.remove()}, '×'));
  box.append(t); while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => t.remove(), opts.ms || (opts.err ? 9000 : 4500));
}
// ---- menus ---------------------------------------------------------------------------------------------
let openMenu = null;
function closeMenu() { if (openMenu) { const m = openMenu; openMenu = null; m.el.remove(); m.onClose && m.onClose(); } }
/* items: [{label, sc, check, disabled, run, sub:[...]} | '-' | {head}] */
function menu(items, x, y, opts = {}) {
  closeMenu();
  const el = h('div', {class: 'menu', role: 'menu'});
  const build = (list, box) => {
    for (const it of list) {
      if (!it) continue;
      if (it === '-') { box.append(h('div', {class: 'msep', role: 'separator'})); continue; }
      if (it.head) { box.append(h('div', {class: 'mhead'}, it.head)); continue; }
      const b = h('button', {class: 'mi', role: it.check !== undefined ? 'menuitemcheckbox' : 'menuitem', disabled: !!it.disabled, 'aria-checked': it.check !== undefined ? String(!!it.check) : null},
        h('span', {class: 'ck'}, it.check ? '✓' : ''), h('span', {class: 'lb'}, it.label), it.sc ? h('span', {class: 'sc'}, it.sc) : null, it.sub ? h('span', {class: 'ar', html: ic('right')}) : null);
      if (it.title) b.title = it.title;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (it.disabled) return;
        if (it.sub) { const r = b.getBoundingClientRect(); const parentMenu = openMenu; openMenu = null; menu(it.sub, r.right - 4, r.top - 4, {parent: parentMenu}); return; }
        closeMenu(); setTimeout(() => { try { it.run && it.run(); } catch (err) { PE.reportError(err); } }, 0);
      });
      box.append(b);
    }
  };
  build(items, el);
  document.body.append(el);
  const r = el.getBoundingClientRect();
  let L = Math.min(x, innerWidth - r.width - 8), Tp = Math.min(y, innerHeight - r.height - 8);
  el.style.left = Math.max(8, L) + 'px'; el.style.top = Math.max(8, Tp) + 'px';
  if (opts.parent) opts.parent.el.remove();
  openMenu = {el, onClose: opts.onClose};
  const first = el.querySelector('.mi:not([disabled])'); if (first && opts.focus !== false) first.focus({preventScroll: true});
  el.addEventListener('keydown', (e) => {
    const items = [...el.querySelectorAll('.mi:not([disabled])')]; const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (items[i - 1] || items[items.length - 1]).focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === 'ArrowLeft' && opts.onLeft) { e.preventDefault(); opts.onLeft(); }
    else if (e.key === 'ArrowRight' && opts.onRight) { e.preventDefault(); opts.onRight(); }
  });
  return el;
}
document.addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.el.contains(e.target)) closeMenu(); }, true);
// ---- dialogs -------------------------------------------------------------------------------------------
const dstack = [];
/* dialog({title, body: Node|fn(api)->Node, buttons:[{label, primary, danger, run(api)->false keeps open, id}], wide, onClose}) */
function dialog(o) {
  closeMenu();
  const scrim = h('div', {id: dstack.length ? null : 'scrim', class: 'scrimx', style: {position: 'fixed', inset: 0, zIndex: 900 + dstack.length * 10, background: 'rgba(20,18,15,.38)', display: 'grid', placeItems: 'center', padding: '16px'}});
  const dlg = h('div', {class: 'dlg' + (o.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title});
  const close = (val) => { const i = dstack.indexOf(api); if (i >= 0) dstack.splice(i, 1); scrim.remove(); o.onClose && o.onClose(val); if (api.prevFocus && api.prevFocus.focus) try { api.prevFocus.focus({preventScroll: true}); } catch (e) {} };
  const api = {close, el: dlg, prevFocus: document.activeElement, buttons: {}};
  const head = h('header', null, h('h3', null, o.title), h('button', {class: 'ib', 'aria-label': T('Close', '关闭'), title: T('Close', '关闭'), html: ic('x'), onclick: () => close(null)}));
  const bd = h('div', {class: 'bd'});
  const body = typeof o.body === 'function' ? o.body(api) : o.body; if (body) bd.append(body);
  dlg.append(head, bd);
  if (o.buttons && o.buttons.length) {
    const ft = h('footer');
    if (o.footLeft) ft.append(o.footLeft, h('span', {class: 'sp'}));
    for (const b of o.buttons) {
      const btn = h('button', {class: 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), id: b.id || null}, b.label);
      btn.addEventListener('click', async () => {
        if (btn.disabled) return; btn.disabled = true;
        try { const r = b.run ? await b.run(api) : undefined; if (r !== false) close(r); } catch (err) { PE.reportError(err); }
        finally { btn.disabled = false; api.refresh && api.refresh(); }
      });
      api.buttons[b.key || b.label] = btn; ft.append(btn);
    }
    dlg.append(ft);
  }
  scrim.append(dlg); document.body.append(scrim); dstack.push(api);
  scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim && !o.modal) api._down = true; });
  scrim.addEventListener('click', (e) => { if (e.target === scrim && api._down && !o.modal) close(null); api._down = false; });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); close(null); } }, true);
  // QA r2: aria-modal dialogs keep keyboard focus inside (Tab / Shift+Tab wrap); before, Tab walked into the page behind.
  dlg.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.isComposing || topDialog() !== api) return;
    const f = [...dlg.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"]),[contenteditable="true"]')].filter(x => !x.disabled && !x.hidden && x.offsetParent !== null && x.tabIndex !== -1);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !dlg.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !dlg.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && o.enterKey) { e.preventDefault(); const b = api.buttons[o.enterKey]; b && b.click(); }
  });
  setTimeout(() => { const f = (o.focusPrimary && dlg.querySelector('footer .btn.primary')) || dlg.querySelector('[autofocus]') || dlg.querySelector('.bd input:not([type=hidden]):not([type=checkbox]):not([type=radio]),.bd textarea,.bd select') || dlg.querySelector('footer .btn.primary') || dlg.querySelector('button'); f && f.focus({preventScroll: true}); }, 0);
  return api;
}
const topDialog = () => dstack[dstack.length - 1] || null;
// Esc closes the top dialog even when focus has left it (e.g. after clicking its background content)
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.isComposing) return; const d = topDialog(); if (d && !d.el.contains(document.activeElement)) { e.preventDefault(); d.close(null); } });
function confirmDlg(title, msg, okLabel, opts = {}) {
  return new Promise((res) => {
    dialog({title, body: h('p', {style: {margin: 0, whiteSpace: 'pre-wrap'}}, msg), onClose: (v) => res(v === true),
      buttons: [{label: T('Cancel', '取消'), run: () => null}, {label: okLabel || T('OK', '确定'), primary: !opts.danger, danger: !!opts.danger, run: () => true}]});
  });
}
// ---- busy overlay with progress ------------------------------------------------------------------------
let busyEl = null, busyCtl = null;
function busy(label, cancellable) {
  endBusy();
  busyCtl = new AbortController();
  const bar = h('i'); const lb = h('div', {style: {fontWeight: 600}}, label); const sub = h('div', {class: 'note'}, '');
  busyEl = h('div', {id: 'busy', role: 'alertdialog', 'aria-label': label}, h('div', {class: 'card'}, lb, h('div', {class: 'prog'}, bar), sub,
    cancellable ? h('button', {class: 'btn', onclick: () => busyCtl.abort()}, T('Cancel', '取消')) : null));
  document.body.append(busyEl);
  const ctl = busyCtl;
  return {signal: ctl.signal, progress: (f, l) => { bar.style.width = Math.round(Math.max(0, Math.min(1, f || 0)) * 100) + '%'; if (l != null) sub.textContent = l; }, label: (s) => { lb.textContent = s; }};
}
function endBusy() { if (busyEl) { busyEl.remove(); busyEl = null; } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const yieldUI = () => new Promise(r => setTimeout(r, 0));
function fmtBytes(n) { if (!(n >= 0)) return '—'; if (n < 1024) return n + ' B'; if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB'; if (n < 1073741824) return (n / 1048576).toFixed(n < 10485760 ? 2 : 1) + ' MB'; return (n / 1073741824).toFixed(2) + ' GB'; }
function fmtDate(t) { try { return new Date(t).toLocaleString(ZH() ? 'zh-CN' : 'en-US', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'}); } catch (e) { return ''; } }
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mod = isMac ? '⌘' : 'Ctrl+';
const sc = (s) => isMac ? s : s.replace(/⌘/g, 'Ctrl+').replace(/⇧/g, 'Shift+').replace(/⌥/g, 'Alt+');
function hexToRgb(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return [0, 0, 0]; const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
function rgbToHex(c) { if (!Array.isArray(c)) return '#000000'; return '#' + c.map(v => clamp(Math.round(v * 255), 0, 255).toString(16).padStart(2, '0')).join(''); }
function errMsg(e) {
  if (!e) return T('Something went wrong.', '出了点问题。');
  const m = e.message || String(e);
  if (/Cancel/i.test(m)) return T('Cancelled.', '已取消。');
  const t = window.__tr ? window.__tr(m) : m; return t.length > 400 ? t.slice(0, 400) + '…' : t;
}
PE.reportError = (e) => { if (e && /^(Cancelled\.?|Compression was cancelled\.)$/.test(e.message || '')) { toast(T('Cancelled.', '已取消。')); return; } console.warn(e); toast(errMsg(e), {err: true}); };
async function saveFile(name, data, mime) {
  const dl = window.claude && window.claude.use ? await window.claude.use('downloads').catch(() => null) : null;
  if (dl) {
    try { await dl.save({filename: name, data: data instanceof Blob ? data : new Blob([data], {type: mime || 'application/octet-stream'})}); return true; }
    catch (e) { if (e && (e.code === 'declined' || /declin/i.test(e.message || ''))) { toast(T('Save was declined.', '已取消保存。')); return false; } throw new Error(T('Could not save the file: ', '无法保存文件：') + (e.message || e.code || e)); }
  }
  throw new Error(T('Saving files is not available here. Open this app in Claude to save files.', '这里无法保存文件。请在 Claude 中打开本应用以保存文件。'));
}
function safeName(s, ext) { s = String(s || 'document').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 120) || 'document'; return ext ? s + ext : s; }
const LIBS = {mammoth: 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js', XLSX: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', marked: 'https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js'};
const libP = {};
/* load a converter library on first use (keeps start-up light); resolves when the global exists */
function needLib(g) {
  if (window[g]) return Promise.resolve();
  if (!libP[g]) libP[g] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = LIBS[g]; s.async = true; s.onload = () => window[g] ? res() : rej(new Error('missing ' + g)); s.onerror = () => { delete libP[g]; rej(new Error(T('A converter library could not be loaded. Check the connection and try again.', '无法加载转换组件。请检查网络后重试。'))); }; document.head.append(s); });
  return libP[g];
}
/* the three core libraries are loaded by <script> tags; if one did not arrive (flaky network), try a second CDN once */
const CORE = [['pdfjsLib', 'https://unpkg.com/pdfjs-dist@3.11.174/legacy/build/pdf.min.js'], ['PDFLib', 'https://unpkg.com/@cantoo/pdf-lib@2.6.5/dist/pdf-lib.min.js'], ['JSZip', 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js']];
let coreP = null;
function ensureCore() {
  if (coreP) return coreP;
  coreP = Promise.all(CORE.map(([g, url]) => window[g] ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement('script'); s.src = url; s.onload = () => window[g] ? res() : rej(); s.onerror = () => rej(); document.head.append(s); })))
    .then(() => { try { pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/legacy/build/pdf.worker.min.js'; } catch (e) {} })
    .catch(() => { coreP = null; throw new Error(T('The PDF engine could not be loaded. Check the internet connection, then reload the app.', '无法加载 PDF 引擎。请检查网络连接，然后重新打开应用。')); });
  return coreP;
}
Object.assign(PE, {needLib, ensureCore, ZH, $, $$, h, esc, ic, icEl, IC, LS, IDB, toast, menu, closeMenu, dialog, topDialog, confirmDlg, busy, endBusy, sleep, yieldUI, fmtBytes, fmtDate, uid, clamp, isMac, mod, sc, hexToRgb, rgbToHex, errMsg, saveFile, safeName, fill});
})();
