/* 06-pages.js — page commands, the Pages / Outline panel (thumbnails, drag to reorder), and the Organize page grid. */
(()=>{"use strict"; const PE = window.PE; const {S, V, T, Tf, h, $, $$, ic, clamp, toast, uid} = PE;
// ---- thumbnails -----------------------------------------------------------------------------------------
const tcache = new Map(); let tq = [], tbusy = false;
const tkey = (rec, px) => `${rec.s}:${rec.i}:${rec.blank ? rec.blank.join('x') : ''}:${PE.pageGeom(rec).rot}:${JSON.stringify(rec.crop || 0)}:${px}`;
function thumbInto(box, rec, px) {
  if (!rec || !box || !box.isConnected) return; // QA r2: a stale observer entry after pages were removed
  const k = tkey(rec, px); const c = tcache.get(k);
  const g = PE.geomFor(rec, 1); const ar = g.w / g.h; box.style.aspectRatio = String(ar);
  if (c) { const cv = document.createElement('canvas'); cv.width = c.width; cv.height = c.height; cv.getContext('2d').drawImage(c, 0, 0); box.textContent = ''; box.append(cv); return; }
  box.textContent = ''; tq.push({box, rec, px, k}); pump();
}
async function pump() {
  if (tbusy) return; tbusy = true;
  try {
    while (tq.length) {
      const j = tq.shift(); if (!j.box.isConnected) continue;
      if (tcache.has(j.k)) { thumbInto(j.box, j.rec, j.px); continue; }
      try {
        const g = PE.geomFor(j.rec, 1); const sc = j.px / Math.max(g.w, g.h);
        const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(g.w * sc)); cv.height = Math.max(1, Math.round(g.h * sc));
        const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        if (!j.rec.blank) {
          const src = PE.srcById(j.rec.s); const page = await PE.getPage(src, j.rec.i);
          const vpt = PE.makeViewport(j.rec, sc); const gs = PE.geomFor(j.rec, sc);
          await page.render({canvasContext: ctx, viewport: vpt, transform: [1, 0, 0, 1, -gs.ox, -gs.oy], annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS, intent: 'display'}).promise;
        }
        tcache.set(j.k, cv); if (tcache.size > 600) tcache.delete(tcache.keys().next().value);
        if (j.box.isConnected) { j.box.textContent = ''; const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; c2.getContext('2d').drawImage(cv, 0, 0); j.box.append(c2); }
      } catch (e) { if (j.box.isConnected) j.box.textContent = '!'; }
      await PE.yieldUI();
    }
  } finally { tbusy = false; }
}
PE.thumbInto = thumbInto;
PE.thumbDataUrl = async (rec, px) => { const box = h('div'); document.body.append(box); box.style.cssText = 'position:fixed;left:-9999px;width:60px'; thumbInto(box, rec, px); for (let k = 0; k < 100 && !box.querySelector('canvas'); k++) await PE.sleep(30); const c = box.querySelector('canvas'); const u = c ? c.toDataURL('image/jpeg', 0.6) : null; box.remove(); return u; };
// ---- page commands -----------------------------------------------------------------------------------------
function refreshPages(opts = {}) {
  S.cur = clamp(S.cur, 0, Math.max(0, S.pages.length - 1));
  for (const id of [...S.pageSel]) if (!S.pages.find(p => p.u === id)) S.pageSel.delete(id);
  if (opts.keepScroll !== false) PE.V.pinUntil = Date.now() + 500;
  PE.buildPages(opts.keepScroll !== false); renderLeft(); PE.renderInspector(); PE.refreshChrome ? PE.refreshChrome() : PE.updateStatus(); if (PE.orgOpen) renderOrg();
}
PE.refreshPages = refreshPages;
const selIdx = () => { const out = S.pages.map((p, i) => S.pageSel.has(p.u) ? i : -1).filter(i => i >= 0); return out.length ? out : [S.cur]; };
PE.selIdx = selIdx;
const pageCmd = PE.pageCmd = {
  rotate(idxs, d) { for (const i of idxs) { const p = S.pages[i]; if (!p) continue; const g = PE.pageGeom(p); p.rot = ((g.rot + d) % 360 + 360) % 360; } PE.commit(d > 0 ? T('Rotate right', '向右旋转') : T('Rotate left', '向左旋转')); refreshPages(); },
  remove(idxs) {
    idxs = [...new Set(idxs)].sort((a, b) => a - b); if (!idxs.length) return;
    if (idxs.length >= S.pages.length) { toast(T('A PDF needs at least one page. Keep one page or close the document.', 'PDF 至少需要一页。请保留一页或关闭文档。'), {err: true}); return; }
    const set = new Set(idxs.map(i => S.pages[i].u)); S.pages = S.pages.filter(p => !set.has(p.u)); S.pageSel.clear();
    S.cur = Math.min(idxs[0], S.pages.length - 1);
    PE.commit(idxs.length > 1 ? Tf(T('Delete {n} pages', '删除 {n} 页'), {n: idxs.length}) : T('Delete page', '删除页面')); refreshPages();
  },
  duplicate(idxs) { idxs = [...idxs].sort((a, b) => b - a); for (const i of idxs) { const c = JSON.parse(JSON.stringify(S.pages[i])); c.u = uid(); c.objs.forEach(o => o.id = uid()); c.dup = true; S.pages.splice(i + 1, 0, c); } PE.commit(T('Duplicate page', '复制页面')); refreshPages(); },
  insertBlank(after) { after = after == null ? S.cur : after; const ref = S.pages[after] || S.pages[0]; const g = ref ? PE.geomFor(ref, 1) : {w: 595.28, h: 841.89}; const rec = {u: uid(), s: null, i: 0, blank: [Math.round(g.w * 100) / 100, Math.round(g.h * 100) / 100], rot: 0, crop: null, objs: [], red: [], delAnn: []};
    S.pages.splice(after + 1, 0, rec); S.cur = after + 1; PE.commit(T('Insert blank page', '插入空白页')); refreshPages(); PE.scrollToPage(S.cur); },
  move(idxs, to) { // move pages (indices) so the first lands before index `to` (in the original numbering)
    const set = new Set(idxs.map(i => S.pages[i].u)); const moving = S.pages.filter(p => set.has(p.u)); const before = S.pages.slice(0, to).filter(p => !set.has(p.u)).length;
    const rest = S.pages.filter(p => !set.has(p.u)); rest.splice(before, 0, ...moving); const changed = rest.some((p, i) => p !== S.pages[i]); if (!changed) return;
    S.pages = rest; S.cur = before; PE.commit(T('Reorder pages', '调整页面顺序')); refreshPages(); },
  toStart(idxs) { pageCmd.move(idxs, 0); }, toEnd(idxs) { pageCmd.move(idxs, S.pages.length); },
  reverse(idxs) { if (idxs.length < 2) idxs = S.pages.map((_, i) => i); const sorted = [...idxs].sort((a, b) => a - b); const recs = sorted.map(i => S.pages[i]).reverse(); sorted.forEach((i, k) => { S.pages[i] = recs[k]; }); PE.commit(T('Reverse pages', '倒序页面')); refreshPages(); },
  async insertFromFiles(files, after) {
    after = after == null ? S.pages.length - 1 : after; let added = 0;
    for (const f of files) {
      try { const recs = await PE.recordsFromFile(f); S.pages.splice(after + 1 + added, 0, ...recs); added += recs.length; }
      catch (e) { PE.reportError(e); }
    }
    if (added) { PE.commit(Tf(T('Add {n} pages', '添加 {n} 页'), {n: added})); refreshPages(); toast(Tf(T('Added {n} pages.', '已添加 {n} 页。'), {n: added})); }
  }
};
// ---- left panel: pages / outline ------------------------------------------------------------------------
PE.leftTab = 'pages';
function renderLeft() {
  const L = $('#left'); if (!L) return; L.textContent = '';
  const n = S.pages.length;
  const head = h('div', {class: 'lhead'}, h('span', {class: 'cap'}, PE.leftTab === 'pages' ? Tf(T('Pages · {n}', '页面 · {n}'), {n}) : T('Outline', '书签')));
  if (PE.leftTab === 'pages') head.append(
    h('button', {class: 'ib', title: T('Rotate selected pages left', '所选页面向左旋转'), 'aria-label': T('Rotate selected pages left', '所选页面向左旋转'), html: ic('rotl'), onclick: () => pageCmd.rotate(selIdx(), -90)}),
    h('button', {class: 'ib', title: T('Rotate selected pages right', '所选页面向右旋转'), 'aria-label': T('Rotate selected pages right', '所选页面向右旋转'), html: ic('rotr'), onclick: () => pageCmd.rotate(selIdx(), 90)}),
    h('button', {class: 'ib', title: T('Delete selected pages', '删除所选页面'), 'aria-label': T('Delete selected pages', '删除所选页面'), html: ic('trash'), onclick: () => pageCmd.remove(selIdx())}));
  L.append(head);
  const tabs = h('div', {class: 'ltabs'}, h('button', {class: 'ltab' + (PE.leftTab === 'pages' ? ' on' : ''), onclick: () => { PE.leftTab = 'pages'; renderLeft(); }}, T('Pages', '页面')),
    h('button', {class: 'ltab' + (PE.leftTab === 'outline' ? ' on' : ''), onclick: () => { PE.leftTab = 'outline'; renderLeft(); }}, T('Outline', '书签')),
    h('button', {class: 'ltab', title: T('Organize pages (grid)', '整理页面（网格）'), onclick: () => openOrg()}, T('Grid', '网格')));
  L.append(tabs);
  if (PE.leftTab === 'pages') {
    const list = h('div', {id: 'thumbs', role: 'listbox', 'aria-label': T('Pages', '页面'), 'aria-multiselectable': 'true'});
    L.append(list);
    const io = new IntersectionObserver((ents) => { for (const e of ents) if (e.isIntersecting) { const el = e.target; io.unobserve(el); thumbInto(el.querySelector('.pv'), S.pages[+el.dataset.pi], 160); } }, {root: list, rootMargin: '300px 0px'});
    S.pages.forEach((rec, pi) => {
      const edits = rec.objs.length; const red = rec.objs.some(o => o.t === 'redact');
      const th = h('div', {class: 'th' + (pi === S.cur ? ' cur' : '') + (S.pageSel.has(rec.u) ? ' sel' : ''), 'data-pi': pi, role: 'option', tabindex: '0', 'aria-selected': String(S.pageSel.has(rec.u)), draggable: 'true', 'aria-label': Tf(T('Page {n}', '第 {n} 页'), {n: pi + 1})},
        h('div', {class: 'pv'}), h('div', {class: 'num'}, String(pi + 1), edits ? h('span', {class: 'badge'}, Tf(T('{n} edits', '{n} 处编辑'), {n: edits})) : null, red ? h('span', {class: 'badge red', title: T('Has redactions', '有密文'), html: ic('redact')}) : null),
        h('div', {class: 'hov'}, h('button', {title: Tf(T('Duplicate page {n}', '复制第 {n} 页'), {n: pi + 1}), 'aria-label': Tf(T('Duplicate page {n}', '复制第 {n} 页'), {n: pi + 1}), html: ic('copy'), onclick: (e) => { e.stopPropagation(); pageCmd.duplicate([pi]); }}),
          h('button', {title: Tf(T('Delete page {n}', '删除第 {n} 页'), {n: pi + 1}), 'aria-label': Tf(T('Delete page {n}', '删除第 {n} 页'), {n: pi + 1}), html: ic('trash'), onclick: (e) => { e.stopPropagation(); pageCmd.remove([pi]); }})));
      const g = PE.geomFor(rec, 1); th.querySelector('.pv').style.aspectRatio = String(g.w / g.h);
      th.addEventListener('click', (e) => pageClick(pi, e));
      th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pageClick(pi, e); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const nx = clamp(pi + (e.key === 'ArrowDown' ? 1 : -1), 0, S.pages.length - 1); pageClick(nx, {}); setTimeout(() => $(`#thumbs .th[data-pi="${nx}"]`)?.focus(), 0); } else if ((e.key === 'Delete' || e.key === 'Backspace') && !e.repeat) { e.preventDefault(); e.stopPropagation(); pageCmd.remove(selIdx()); } });
      th.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!S.pageSel.has(rec.u)) { S.pageSel.clear(); S.pageSel.add(rec.u); markThumb(); } pageMenu(e.clientX, e.clientY); });
      dnd(th, pi, 'th');
      list.append(th); io.observe(th);
    });
    L.append(h('div', {class: 'lfoot'}, h('button', {class: 'btn', onclick: () => pageCmd.insertBlank()}, h('span', {html: ic('blank')}), T('Insert blank page', '插入空白页')),
      h('button', {class: 'btn', onclick: () => PE.addPagesDialog()}, h('span', {html: ic('fileplus')}), T('Add pages from PDF…', '从 PDF 插入页面…'))));
    setTimeout(markThumb, 0);
  } else renderOutline(L);
}
PE.renderLeft = renderLeft;
function pageClick(pi, e) {
  const rec = S.pages[pi];
  if (e.shiftKey) { const a = Math.min(S.cur, pi), b = Math.max(S.cur, pi); for (let k = a; k <= b; k++) S.pageSel.add(S.pages[k].u); }
  else if (e.metaKey || e.ctrlKey) { if (S.pageSel.has(rec.u)) S.pageSel.delete(rec.u); else S.pageSel.add(rec.u); }
  else { S.pageSel.clear(); S.pageSel.add(rec.u); PE.scrollToPage(pi); }
  if (!e.shiftKey) S.cur = pi;
  markThumb(); PE.renderInspector(); PE.updateStatus();
}
function markThumb() {
  for (const th of $$('#thumbs .th')) { const pi = +th.dataset.pi; const rec = S.pages[pi]; if (!rec) continue; th.classList.toggle('cur', pi === S.cur); th.classList.toggle('sel', S.pageSel.has(rec.u)); th.setAttribute('aria-selected', String(S.pageSel.has(rec.u))); }
  const cur = $(`#thumbs .th[data-pi="${S.cur}"]`); const list = $('#thumbs');
  if (cur && list) { const r = cur.getBoundingClientRect(), lr = list.getBoundingClientRect(); if (r.top < lr.top || r.bottom > lr.bottom) list.scrollTop += r.top - lr.top - 40; }
}
PE.markThumb = markThumb;
function pageMenu(x, y) {
  const idx = selIdx();
  PE.menu([{label: T('Insert blank page after', '在后面插入空白页'), run: () => pageCmd.insertBlank(Math.max(...idx))}, {label: T('Duplicate page', '复制页面'), run: () => pageCmd.duplicate(idx)},
    {label: T('Delete page', '删除页面'), sc: 'Del', run: () => pageCmd.remove(idx)}, {label: T('Rotate right', '向右旋转'), run: () => pageCmd.rotate(idx, 90)}, {label: T('Rotate left', '向左旋转'), run: () => pageCmd.rotate(idx, -90)}, '-',
    {label: T('Move to start', '移到开头'), run: () => pageCmd.toStart(idx)}, {label: T('Move to end', '移到末尾'), run: () => pageCmd.toEnd(idx)}, {label: T('Extract selected pages', '提取所选页面'), run: () => PE.exportPages(idx)}], x, y);
}
PE.pageMenu = pageMenu;
// drag to reorder (thumbnails and grid cards)
let dragFrom = null;
function dnd(el, pi, kind) {
  el.addEventListener('dragstart', (e) => { const rec = S.pages[pi]; if (!S.pageSel.has(rec.u)) { S.pageSel.clear(); S.pageSel.add(rec.u); } dragFrom = selIdx(); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', 'pages'); } catch (x) {} el.classList.add('dragging'); });
  el.addEventListener('dragend', () => { el.classList.remove('dragging'); $$('.drop-before,.drop-after').forEach(n => n.classList.remove('drop-before', 'drop-after')); dragFrom = null; });
  el.addEventListener('dragover', (e) => { if (!dragFrom) return; e.preventDefault(); const r = el.getBoundingClientRect(); const after = kind === 'th' ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
    $$('.drop-before,.drop-after').forEach(n => n !== el && n.classList.remove('drop-before', 'drop-after')); el.classList.toggle('drop-after', after); el.classList.toggle('drop-before', !after); });
  el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
  el.addEventListener('drop', (e) => { if (!dragFrom) return; e.preventDefault(); e.stopPropagation(); const after = el.classList.contains('drop-after'); el.classList.remove('drop-before', 'drop-after'); const from = dragFrom; dragFrom = null; pageCmd.move(from, pi + (after ? 1 : 0)); });
}
// ---- outline ----------------------------------------------------------------------------------------------
async function resolveDest(src, dest) {
  try { if (typeof dest === 'string') dest = await src.pdf.getDestination(dest); if (!Array.isArray(dest)) return -1; const i = typeof dest[0] === 'object' && dest[0] ? await src.pdf.getPageIndex(dest[0]) : (Number.isInteger(dest[0]) ? dest[0] : -1); return S.pages.findIndex(p => p.s === src.id && p.i === i); } catch (e) { return -1; }
}
async function renderOutline(L) {
  const box = h('div', {id: 'outline', role: 'tree'}); L.append(box);
  const addItems = async (items, parent, src, depth) => {
    for (const it of (items || []).slice(0, 2000)) {
      const b = h('button', {class: 'ol', role: 'treeitem', title: it.title, 'data-no-i18n': '', style: {paddingLeft: 6 + depth * 12 + 'px'}}, it.title || '—');
      b.addEventListener('click', async () => { const pi = it.pageIndex != null ? (it.pageIndex) : await resolveDest(src, it.dest); if (pi >= 0) PE.scrollToPage(pi); else toast(T('This bookmark points to a page that is not in the document.', '此书签指向的页面不在文档中。')); });
      parent.append(b); if (it.items && it.items.length && depth < 12) await addItems(it.items, parent, src, depth + 1);
      if (it.children && it.children.length && depth < 12) await addItems(it.children, parent, src, depth + 1);
    }
  };
  if (S.outline) { await addItems(S.outline, box, null, 0); }
  else {
    let any = false;
    for (const src of S.sources) {
      if (!S.pages.some(p => p.s === src.id)) continue;
      let ol = null; try { ol = await src.pdf.getOutline(); } catch (e) {}
      if (ol && ol.length) { any = true; if (S.sources.length > 1) box.append(h('div', {class: 'mhead', 'data-no-i18n': ''}, src.name)); await addItems(ol, box, src, 0); }
    }
    if (!any) box.append(h('div', {class: 'empty-note'}, T('This document has no bookmarks. Ask Claude to make them from the headings (Tools > Bookmarks from headings).', '本文档没有书签。可以让 Claude 根据标题生成（工具 > 根据标题生成书签）。')));
  }
}
// ---- organize grid (separate view) --------------------------------------------------------------------
PE.orgOpen = false; let cw = 160;
function openOrg() { PE.orgOpen = true; $('#main').hidden = true; $('#bar2').hidden = true; $('#org').hidden = false; renderOrg(); PE.refreshChrome(); setTimeout(() => $('#orggrid')?.focus(), 0); }
function closeOrg() { PE.orgOpen = false; $('#org').hidden = true; $('#main').hidden = false; $('#bar2').hidden = false; refreshPages(); PE.refreshChrome(); }
PE.openOrg = openOrg; PE.closeOrg = closeOrg;
function renderOrg() {
  // QA r1: re-rendering replaced the focused grid, so after R / Delete / Alt+Arrow the keyboard went dead and the grid
  // jumped back to the top. Keep focus and scroll position across re-renders.
  const og = $('#orggrid'); const hadFocus = !!(og && document.activeElement && (og === document.activeElement || og.contains(document.activeElement))); const oldTop = og ? og.scrollTop : 0;
  const O = $('#org'); O.textContent = ''; O.style.cssText = 'flex:1;display:flex;min-height:0;position:relative';
  const grid = h('div', {id: 'orggrid', tabindex: '0', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': T('Pages', '页面'), style: {'--cw': cw + 'px'}});
  const io = new IntersectionObserver((ents) => { for (const e of ents) if (e.isIntersecting) { io.unobserve(e.target); thumbInto(e.target.querySelector('.pv'), S.pages[+e.target.dataset.pi], Math.max(160, cw * 1.4)); } }, {root: grid, rootMargin: '400px'});
  S.pages.forEach((rec, pi) => {
    const g = PE.geomFor(rec, 1);
    const c = h('div', {class: 'oc' + (S.pageSel.has(rec.u) ? ' sel' : ''), 'data-pi': pi, role: 'option', 'aria-selected': String(S.pageSel.has(rec.u)), draggable: 'true', 'aria-label': Tf(T('Page {n}', '第 {n} 页'), {n: pi + 1})},
      h('div', {class: 'pv', style: {aspectRatio: String(g.w / g.h)}}), h('div', {class: 'num'}, String(pi + 1)),
      h('button', {class: 'ib ann', title: Tf(T('Annotate page {n}', '批注第 {n} 页'), {n: pi + 1}), 'aria-label': Tf(T('Annotate page {n}', '批注第 {n} 页'), {n: pi + 1}), html: ic('pencil'), style: {background: 'var(--paper)', border: '2px solid var(--line)'}, onclick: (e) => { e.stopPropagation(); S.cur = pi; closeOrg(); PE.scrollToPage(pi); }}));
    c.addEventListener('click', (e) => { if (e.shiftKey && S.pageSel.size) { const last = S.pages.findIndex(p => S.pageSel.has(p.u)); const a = Math.min(last, pi), b = Math.max(last, pi); for (let k = a; k <= b; k++) S.pageSel.add(S.pages[k].u); } else if (e.metaKey || e.ctrlKey) { if (S.pageSel.has(rec.u)) S.pageSel.delete(rec.u); else S.pageSel.add(rec.u); } else { S.pageSel.clear(); S.pageSel.add(rec.u); } S.cur = pi; markOrg(); });
    c.addEventListener('dblclick', () => { S.cur = pi; closeOrg(); PE.scrollToPage(pi); });
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!S.pageSel.has(rec.u)) { S.pageSel.clear(); S.pageSel.add(rec.u); markOrg(); } pageMenu(e.clientX, e.clientY); });
    dnd(c, pi, 'oc'); grid.append(c); io.observe(c);
  });
  // QA r1: a key handled by the grid must not also reach the document shortcuts (Cmd+D duplicated twice, Cmd+A selected page text)
  grid.addEventListener('keydown', (e) => { orgKeys(e); if (e.defaultPrevented) e.stopPropagation(); });
  const right = h('aside', {id: 'orgright'});
  O.append(grid, right); renderOrgRight();
  if (oldTop) grid.scrollTop = oldTop; if (hadFocus) grid.focus({preventScroll: true});
}
function markOrg() { for (const c of $$('#orggrid .oc')) { const rec = S.pages[+c.dataset.pi]; const on = rec && S.pageSel.has(rec.u); c.classList.toggle('sel', !!on); c.setAttribute('aria-selected', String(!!on)); } renderOrgRight(); }
function orgKeys(e) {
  if (e.isComposing) return; const idx = selIdx(); const m = e.metaKey || e.ctrlKey;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); pageCmd.remove(idx); }
  else if (m && e.key.toLowerCase() === 'a') { e.preventDefault(); S.pages.forEach(p => S.pageSel.add(p.u)); markOrg(); }
  else if (m && e.key.toLowerCase() === 'd') { e.preventDefault(); pageCmd.duplicate(idx); }
  else if (e.key.toLowerCase() === 'r' && !m) { e.preventDefault(); pageCmd.rotate(idx, e.shiftKey ? -90 : 90); }
  else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); const lo = Math.min(...idx), hi = Math.max(...idx); pageCmd.move(idx, e.key === 'ArrowLeft' ? Math.max(0, lo - 1) : Math.min(S.pages.length, hi + 2)); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const nx = clamp(S.cur + (e.key === 'ArrowRight' ? 1 : -1), 0, S.pages.length - 1); S.cur = nx; if (!e.shiftKey) S.pageSel.clear(); S.pageSel.add(S.pages[nx].u); markOrg(); $(`#orggrid .oc[data-pi="${nx}"]`)?.scrollIntoView({block: 'nearest'}); }
  else if (e.key === 'Escape') { e.preventDefault(); if (S.pageSel.size) { S.pageSel.clear(); markOrg(); } else closeOrg(); }
}
function renderOrgRight() {
  const R = $('#orgright'); if (!R) return; R.textContent = '';
  const n = S.pageSel.size; const idx = selIdx(); const dis = !n;
  const b = (icn, lab, fn, d) => h('button', {class: 'btn', disabled: d ? true : null, onclick: fn}, h('span', {html: ic(icn)}), lab);
  R.append(h('div', {class: 'sec'}, h('h4', null, h('span', {class: 'cap'}, n ? Tf(T('{n} pages selected', '已选 {n} 页'), {n}) : T('Pages', '页面'))),
    h('div', {class: 'grid2'}, b('rotl', T('Rotate left', '向左旋转'), () => pageCmd.rotate(idx, -90), dis), b('rotr', T('Rotate right', '向右旋转'), () => pageCmd.rotate(idx, 90), dis),
      b('copy', T('Duplicate', '复制'), () => pageCmd.duplicate(idx), dis), b('trash', T('Delete', '删除'), () => pageCmd.remove(idx), dis),
      b('top', T('Move to start', '移到开头'), () => pageCmd.toStart(idx), dis), b('bottom', T('Move to end', '移到末尾'), () => pageCmd.toEnd(idx), dis),
      b('reverse', T('Reverse', '倒序'), () => pageCmd.reverse(n > 1 ? idx : [])), b('blank', T('Blank page', '空白页'), () => pageCmd.insertBlank(n ? Math.max(...idx) : S.pages.length - 1))),
    h('div', {style: {marginTop: '6px'}}, b('scissors', T('Extract selected to new PDF', '将所选页面提取为新 PDF'), () => PE.exportPages(idx), dis)),
    h('div', {class: 'row', style: {marginTop: '8px'}}, h('button', {class: 'link', onclick: () => { S.pages.forEach(p => S.pageSel.add(p.u)); markOrg(); }}, T('Select all', '全选')), h('span', null, '·'), h('button', {class: 'link', onclick: () => { S.pageSel.clear(); markOrg(); }}, T('Select none', '全不选'))),
    h('p', {class: 'note'}, T('Drag to change the order; double-click a page to open it for annotating or signing. R / Shift+R rotate, Alt+← / Alt+→ move, Delete removes.', '拖动可调整顺序；双击页面即可打开进行批注或签名。R / Shift+R 旋转，Alt+← / Alt+→ 移动，Delete 删除。'))));
  const wm = h('details', {class: 'sec'}, h('summary', {class: 'cap', style: {cursor: 'pointer'}}, T('Watermark', '水印')),
    h('p', {class: 'note'}, T('Add a text watermark to every page (opens the page decorations dialog).', '给每一页添加文字水印（打开页面装饰对话框）。')), h('button', {class: 'btn', onclick: () => PE.decorDialog('watermark')}, T('Add text watermark', '添加文字水印')));
  R.append(wm);
  const docs = h('div', {class: 'list'});
  for (const src of S.sources) { const cnt = S.pages.filter(p => p.s === src.id).length; if (!cnt) continue; docs.append(h('div', {class: 'li'}, h('span', {class: 'nm', 'data-no-i18n': ''}, src.name), h('span', {class: 'meta'}, Tf(T('{n} p · {size}', '{n} 页 · {size}'), {n: cnt, size: PE.fmtBytes(src.size)})))); }
  R.append(h('div', {class: 'sec'}, h('h4', null, h('span', {class: 'cap'}, T('Documents', '文档'))), docs, h('button', {class: 'btn', style: {width: '100%', marginTop: '8px'}, onclick: () => PE.addPagesDialog()}, h('span', {html: ic('fileplus')}), T('Add PDFs or images', '添加 PDF 或图片'))));
}
PE.renderOrg = renderOrg;
PE.orgZoom = (d) => { cw = clamp(cw + d, 90, 360); if (PE.orgOpen) { $('#orggrid').style.setProperty('--cw', cw + 'px'); } };
})();
