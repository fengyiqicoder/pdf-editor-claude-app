/* 03-view.js — the viewer: page views (lazy canvas + text layer + links + forms + objects), zoom/fit/modes, thumbnails,
   outline, search with highlights. Coordinates of objects are PDF user space; pv.u2v / pv.v2u convert to page-div px. */
(()=>{"use strict"; const PE = window.PE; const {S, T, Tf, h, $, ic, clamp, toast} = PE;
const V = PE.V = {zoom: 1, fit: 'width', mode: 'continuous', viewRot: 0, views: [], io: null, tio: null, search: null, rendered: new Set()};
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
function dispRot(rec) { const g = PE.pageGeom(rec); return ((g.rot + V.viewRot) % 360 + 360) % 360; }
/* crop trims (reader frame of the page's own rotation) -> trims in display frame */
function cropInDisplay(rec) {
  const c = rec.crop; if (!c) return {t: 0, r: 0, b: 0, l: 0};
  let t = +c.t || 0, r = +c.r || 0, b = +c.b || 0, l = +c.l || 0;
  for (let k = 0; k < (V.viewRot / 90); k++) { const nt = l, nr = t, nb = r, nl = b; t = nt; r = nr; b = nb; l = nl; }
  return {t, r, b, l};
}
function makeViewport(rec, scale) {
  const g = PE.pageGeom(rec);
  const PV = pdfjsLib.PageViewport || PE.PageViewport; return new PV({viewBox: g.view, scale, rotation: dispRot(rec), offsetX: 0, offsetY: 0});
}
/* geometry of a page at the current zoom */
function geomFor(rec, z) {
  const vp = makeViewport(rec, z); const c = cropInDisplay(rec);
  const ox = c.l * z, oy = c.t * z;
  const w = Math.max(8, vp.width - (c.l + c.r) * z), hh = Math.max(8, vp.height - (c.t + c.b) * z);
  return {vp, ox, oy, w, h: hh, z,
    u2v: (x, y) => { const p = vp.convertToViewportPoint(x, y); return [p[0] - ox, p[1] - oy]; },
    v2u: (px, py) => vp.convertToPdfPoint(px + ox, py + oy)};
}
/* rect in user space [x0,y0,x1,y1] -> {left,top,width,height} in page px */
function rectToView(pv, r) {
  const a = pv.u2v(r[0], r[1]), b = pv.u2v(r[2], r[3]);
  return {left: Math.min(a[0], b[0]), top: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1])};
}
function viewToRect(pv, left, top, w, hh) {
  const a = pv.v2u(left, top), b = pv.v2u(left + w, top + hh);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}
// ---- building the page column --------------------------------------------------------------------------
function visiblePageIdx() {
  if (V.mode === 'single') return [S.cur];
  return S.pages.map((_, i) => i);
}
function buildPages(keepScroll) {
  const box = $('#pages'), sc = $('#scroller');
  const prevCur = S.cur, prevTopFrac = keepScroll ? currentScrollAnchor() : null;
  if (V.io) V.io.disconnect();
  for (const pv of V.views) destroyView(pv);
  V.views = []; box.textContent = ''; V.rendered.clear();
  box.className = V.mode === 'two' ? 'two' : '';
  if (!S.pages.length) return;
  if (V.fit) computeFit();
  V.io = new IntersectionObserver(onIntersect, {root: sc, rootMargin: '700px 0px'});
  const idxs = visiblePageIdx();
  let spread = null;
  idxs.forEach((pi, k) => {
    const rec = S.pages[pi]; if (!rec) return;
    const g = geomFor(rec, V.zoom);
    const el = h('div', {class: 'pg', 'data-pi': pi, style: {width: g.w + 'px', height: g.h + 'px'}, role: 'region', 'aria-label': Tf(T('Page {n}', '第 {n} 页'), {n: pi + 1})});
    el.append(h('div', {class: 'ld'}, String(pi + 1)));
    const pv = Object.assign({rec, pi, el, rendered: false}, g);
    el._pv = pv; V.views[pi] = pv;
    if (V.mode === 'two') { if (k % 2 === 0) { spread = h('div', {class: 'spread'}); box.append(spread); } spread.append(el); }
    else box.append(el);
    V.io.observe(el);
    PE.drawOverlay && PE.drawOverlay(pv);
  });
  if (keepScroll && prevTopFrac) restoreScrollAnchor(prevTopFrac);
  else if (V.mode !== 'single') scrollToPage(prevCur, true);
  PE.updateStatus && PE.updateStatus();
}
function destroyView(pv) {
  if (!pv) return;
  try { pv.renderTask && pv.renderTask.cancel(); } catch (e) {}
  try { pv.textTask && pv.textTask.cancel && pv.textTask.cancel(); } catch (e) {}
  const cv = pv.el && pv.el.querySelector('canvas.base'); if (cv) { cv.width = cv.height = 0; }
}
function currentScrollAnchor() {
  const sc = $('#scroller'); const pv = V.views[S.cur]; if (!pv || !pv.el) return null;
  return {pi: S.cur, frac: (sc.scrollTop - pv.el.offsetTop) / Math.max(1, pv.el.offsetHeight), x: sc.scrollLeft / Math.max(1, sc.scrollWidth)};
}
function restoreScrollAnchor(a) {
  const sc = $('#scroller'); const pv = V.views[a.pi]; if (!pv) return;
  sc.scrollTop = pv.el.offsetTop + a.frac * pv.el.offsetHeight; sc.scrollLeft = a.x * sc.scrollWidth;
}
function onIntersect(entries) {
  for (const e of entries) {
    const pv = e.target._pv; if (!pv) continue;
    if (e.isIntersecting) { pv.visible = true; renderPage(pv); }
    else { pv.visible = false; }
  }
  // free canvases far away
  if (V.rendered.size > 14) {
    for (const pi of [...V.rendered]) { const pv = V.views[pi]; if (pv && !pv.visible && Math.abs(pi - S.cur) > 6) unrender(pv); if (V.rendered.size <= 10) break; }
  }
}
function unrender(pv) {
  destroyView(pv); pv.rendered = false; V.rendered.delete(pv.pi);
  for (const n of [...pv.el.querySelectorAll('canvas.base,.tl,.lk,.fld')]) n.remove();
  if (!pv.el.querySelector('.ld')) pv.el.prepend(h('div', {class: 'ld'}, String(pv.pi + 1)));
}
async function renderPage(pv) {
  if (pv.rendered || pv.rendering) return;
  pv.rendering = true;
  const rec = pv.rec; const token = pv.token = Math.random();
  try {
    if (rec.blank) { pv.el.querySelector('.ld')?.remove(); pv.rendered = true; V.rendered.add(pv.pi); return; }
    const src = PE.srcById(rec.s); if (!src) throw new Error(T('The source file of this page is missing.', '此页的源文件丢失。'));
    const page = await PE.getPage(src, rec.i);
    if (token !== pv.token || !pv.el.isConnected) return;
    const r = dpr(); let scale = r;
    const maxPx = 16e6; if (pv.w * pv.h * r * r > maxPx) scale = Math.sqrt(maxPx / (pv.w * pv.h));
    const cv = h('canvas', {class: 'base'}); cv.width = Math.ceil(pv.w * scale); cv.height = Math.ceil(pv.h * scale);
    cv.style.width = pv.w + 'px'; cv.style.height = pv.h + 'px';
    const ctx = cv.getContext('2d', {alpha: false}); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    const vp = makeViewport(rec, pv.z);
    pv.renderTask = page.render({canvasContext: ctx, viewport: vp, transform: [scale, 0, 0, scale, -pv.ox * scale, -pv.oy * scale],
      annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS, intent: 'display'});
    await pv.renderTask.promise;
    if (token !== pv.token || !pv.el.isConnected) return;
    pv.el.querySelector('.ld')?.remove(); pv.el.querySelector('.err')?.remove();
    pv.el.prepend(cv);
    pv.rendered = true; V.rendered.add(pv.pi);
    await textLayer(pv, page, src);
    await linkAndFormLayer(pv, page, src);
  } catch (e) {
    if (e && e.name === 'RenderingCancelledException') return;
    pv.el.querySelector('.ld')?.remove();
    if (!pv.el.querySelector('.err')) pv.el.append(h('div', {class: 'err', role: 'alert'}, T('This page could not be drawn: ', '此页无法显示：') + PE.errMsg(e)));
    pv.rendered = true; V.rendered.add(pv.pi);
  } finally { pv.rendering = false; }
}
async function getText(src, i) {
  let t = src.textCache.get(i); if (t) return t;
  const page = await PE.getPage(src, i);
  t = await page.getTextContent({disableNormalization: false});
  // Real-file test 2026-12-02: some fonts map the space glyph to a control character (TAMReview.pdf from the pdf.js corpus
  // gives U+0002 between words): phrase search found nothing and copied text carried the control codes. Same length, so
  // the search / highlight offsets stay valid.
  for (const it of t.items) if (it.str && /[\u0000-\u001f\u007f]/.test(it.str)) it.str = it.str.replace(/[\u0000-\u001f\u007f]/g, ' ');
  src.textCache.set(i, t); if (src.textCache.size > 400) src.textCache.delete(src.textCache.keys().next().value);
  return t;
}
async function textLayer(pv, page, src) {
  const tc = await getText(src, pv.rec.i);
  if (!pv.el.isConnected) return;
  const vp = makeViewport(pv.rec, pv.z);
  const wrap = h('div', {class: 'tl'});
  wrap.style.setProperty('--scale-factor', vp.scale);
  wrap.style.left = -pv.ox + 'px'; wrap.style.top = -pv.oy + 'px'; wrap.style.right = 'auto'; wrap.style.bottom = 'auto';
  const divs = [], strs = [];
  pv.el.querySelector('.tl')?.remove();
  pv.el.append(wrap);
  try {
    pv.textTask = pdfjsLib.renderTextLayer({textContentSource: tc, container: wrap, viewport: vp, textDivs: divs, textContentItemsStr: strs});
    await pv.textTask.promise;
  } catch (e) { return; }
  pv.textDivs = divs; pv.textItems = tc.items; pv.textStrs = strs;
  wrap.append(h('div', {class: 'endOfContent'}));
  if (V.search && V.search.q) highlightPage(pv);
  PE.drawOCR && PE.drawOCR(pv);
}
function safeUrl(u) { try { const x = new URL(String(u)); return /^(https?|mailto):$/.test(x.protocol) ? x.href : null; } catch (e) { return null; } }
async function linkAndFormLayer(pv, page, src) {
  let anns = src.annCache.get(pv.rec.i);
  if (!anns) { try { anns = await page.getAnnotations({intent: 'display'}); } catch (e) { anns = []; } src.annCache.set(pv.rec.i, anns); }
  if (!pv.el.isConnected) return;
  pv.anns = anns;
  // QA r1: the inspector lists the page's existing annotations; refresh it once they are known (it rendered before)
  if (pv.pi === S.cur && !S.sel.size && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#right')) && anns.some(a => a && a.subtype && !['Link', 'Widget', 'Popup'].includes(a.subtype)) && PE.renderInspector) { try { PE.renderInspector(); } catch (e) {} }
  for (const n of [...pv.el.querySelectorAll('.lk,.fld')]) n.remove();
  for (const a of anns) {
    if (!a || !a.rect) continue;
    const r = rectToView(pv, a.rect);
    if (a.subtype === 'Link') {
      const url = a.url ? safeUrl(a.url) : null;
      if (!url && !a.dest && a.action == null) continue;
      const el = h('a', {class: 'lk', href: '#', style: {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px'},
        title: url ? url : T('Go to page', '跳转到页面'), 'aria-label': url ? url : T('Link inside the document', '文档内链接')});
      el.addEventListener('click', (e) => { e.preventDefault(); if (PE.tool && PE.tool !== 'select') return; followLink(src, a, url); });
      pv.el.append(el);
    } else if (a.subtype === 'Widget' && a.fieldName) {
      PE.formWidget && PE.formWidget(pv, a, r);
    }
  }
}
async function followLink(src, a, url) {
  if (url) {
    PE.confirmDlg(T('Open link', '打开链接'), Tf(T('Open this address in your browser?\n{url}', '在浏览器中打开这个地址？\n{url}'), {url}), T('Open', '打开')).then(ok => { if (ok) { try { window.open(url, '_blank', 'noopener,noreferrer'); } catch (e) {} } });
    return;
  }
  if (a.url && !url) { toast(T('This link uses an address type that is blocked for safety.', '出于安全考虑，此类链接已被阻止。'), {err: true}); return; }
  try {
    let dest = a.dest;
    if (typeof dest === 'string') dest = await src.pdf.getDestination(dest);
    if (!Array.isArray(dest)) return;
    const idx = typeof dest[0] === 'object' ? await src.pdf.getPageIndex(dest[0]) : (Number.isInteger(dest[0]) ? dest[0] : -1);
    const pi = S.pages.findIndex(p => p.s === src.id && p.i === idx);
    if (pi < 0) { toast(T('The link points to a page that is no longer in this document.', '链接指向的页面已不在本文档中。')); return; }
    goPage(pi);
  } catch (e) { toast(T('This link could not be followed.', '无法跳转此链接。'), {err: true}); }
}
// ---- zoom / fit / modes -------------------------------------------------------------------------------
function maxPageSize() {
  let w = 0, hh = 0; const sample = S.pages.length > 200 ? S.pages.slice(0, 200) : S.pages;
  for (const rec of (V.mode === 'single' ? [S.pages[S.cur]] : sample)) { if (!rec) continue; const g = geomFor(rec, 1); w = Math.max(w, g.w); hh = Math.max(hh, g.h); }
  return {w: w || 595, h: hh || 842};
}
function computeFit() {
  const sc = $('#scroller'); if (!sc) return;
  const W = Math.max(200, sc.clientWidth - 56), H = Math.max(200, sc.clientHeight - 50);
  const m = maxPageSize(); const mw = V.mode === 'two' ? m.w * 2 + 12 : m.w;
  if (V.fit === 'width') V.zoom = clamp(W / mw, 0.1, 8);
  else if (V.fit === 'page') V.zoom = clamp(Math.min(W / mw, H / m.h), 0.1, 8);
}
function setZoom(z, fit) {
  V.fit = fit || null; if (!fit) V.zoom = clamp(z, 0.1, 8);
  buildPages(true); PE.updateZoom && PE.updateZoom();
}
const ZSTEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8];
function zoomIn() { if (PE.orgOpen) { PE.orgZoom(30); return; } const z = V.zoom; setZoom(ZSTEPS.find(s => s > z + 0.001) || 8); }
function zoomOut() { if (PE.orgOpen) { PE.orgZoom(-30); return; } const z = V.zoom; setZoom([...ZSTEPS].reverse().find(s => s < z - 0.001) || 0.1); }
function setMode(m) { V.mode = m; if (V.fit) computeFit(); buildPages(false); PE.refreshChrome && PE.refreshChrome(); }
function rotateView(d) { V.viewRot = ((V.viewRot + d) % 360 + 360) % 360; buildPages(false); }
function scrollToPage(pi, instant) {
  pi = clamp(pi | 0, 0, Math.max(0, S.pages.length - 1));
  if (V.mode === 'single') { if (S.cur !== pi) { S.cur = pi; buildPages(false); } PE.updateStatus && PE.updateStatus(); return; }
  const pv = V.views[pi]; const sc = $('#scroller'); if (!pv || !sc) return;
  sc.scrollTo({top: Math.max(0, pv.el.offsetTop - 16), behavior: instant ? 'instant' : 'auto'});
  S.cur = pi; PE.updateStatus && PE.updateStatus(); PE.markThumb && PE.markThumb();
}
function goPage(pi) { scrollToPage(pi); }
function onScroll() {
  if (V.mode === 'single' || !V.views.length) return;
  if (V.pinUntil && Date.now() < V.pinUntil) return; // QA r2: a rebuild (crop, rotate from the panel) must not move the current page under the user
  const sc = $('#scroller'); const mid = sc.scrollTop + sc.clientHeight * 0.35;
  let best = S.cur, bd = 1e18;
  // binary-ish scan near current
  const n = V.views.length;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; const pv = V.views[m]; if (!pv) break; if (pv.el.offsetTop + pv.el.offsetHeight < mid) lo = m + 1; else hi = m; }
  for (let k = Math.max(0, lo - 2); k < Math.min(n, lo + 3); k++) { const pv = V.views[k]; if (!pv) continue; const d = Math.abs(pv.el.offsetTop + pv.el.offsetHeight / 2 - mid); if (d < bd) { bd = d; best = k; } }
  if (best !== S.cur) { S.cur = best; PE.updateStatus && PE.updateStatus(); PE.markThumb && PE.markThumb(); PE.onCurPage && PE.onCurPage(); }
}
// ---- search ------------------------------------------------------------------------------------------
const norm = (s) => s.normalize('NFKC').toLowerCase();
async function runSearch(q, opts = {}) {
  q = String(q || '').trim(); V.search = {q, hits: [], idx: -1, done: false};
  clearHighlights();
  if (!q) { PE.onSearch && PE.onSearch(); return; }
  const my = V.search; const nq = norm(q);
  for (let pi = 0; pi < S.pages.length; pi++) {
    if (V.search !== my) return;
    const rec = S.pages[pi]; if (rec.blank) continue;
    const src = PE.srcById(rec.s); if (!src) continue;
    let tc; try { tc = await getText(src, rec.i); } catch (e) { continue; }
    const strs = tc.items.map(it => it.str || ''); const joined = norm(strs.join('\u0000'));
    // also allow matches across items joined without separator
    const flat = []; let full = '';
    strs.forEach((s, k) => { const ns = norm(s); for (let j = 0; j < ns.length; j++) flat.push([k, j]); full += ns; });
    let from = 0; let guard = 0;
    while (guard++ < 5000) {
      const at = full.indexOf(nq, from); if (at < 0) break;
      my.hits.push({pi, a: flat[at], b: flat[at + nq.length - 1], text: q});
      from = at + Math.max(1, nq.length);
    }
    // OCR layer text
    if (rec.ocr && rec.ocr.lines) rec.ocr.lines.forEach((ln, k) => { const t = norm(ln.text || ''); let f = 0; let g2 = 0; while (g2++ < 200) { const at = t.indexOf(nq, f); if (at < 0) break; my.hits.push({pi, ocr: k}); f = at + nq.length; } });
    if (pi % 10 === 9) { PE.onSearch && PE.onSearch(); await PE.yieldUI(); }
    void joined;
  }
  my.done = true;
  if (my.hits.length) { my.idx = -1; nextHit(1); }
  PE.onSearch && PE.onSearch();
  for (const pv of V.views) if (pv && pv.textDivs) highlightPage(pv);
}
function clearHighlights() {
  for (const pv of V.views) if (pv && pv.textDivs) restoreSpans(pv);
}
function restoreSpans(pv) {
  if (!pv.textDivs || !pv.textStrs) return;
  pv.textDivs.forEach((d, k) => { if (d._hl) { d.textContent = pv.textStrs[k]; d._hl = false; } });
}
function highlightPage(pv) {
  restoreSpans(pv);
  const sr = V.search; if (!sr || !sr.q || !pv.textDivs) return;
  const mine = sr.hits.map((hh, k) => [hh, k]).filter(([hh]) => hh.pi === pv.pi && hh.a);
  const per = new Map();
  for (const [hh, k] of mine) {
    for (let it = hh.a[0]; it <= hh.b[0]; it++) {
      const s = it === hh.a[0] ? hh.a[1] : 0, e = it === hh.b[0] ? hh.b[1] + 1 : (pv.textStrs[it] || '').length;
      if (!per.has(it)) per.set(it, []); per.get(it).push([s, e, k === sr.idx]);
    }
  }
  for (const [it, ranges] of per) {
    const d = pv.textDivs[it]; const str = pv.textStrs[it]; if (!d || str == null) continue;
    ranges.sort((a, b) => a[0] - b[0]); d.textContent = ''; let pos = 0;
    for (const [s, e, cur] of ranges) { if (s > pos) d.append(str.slice(pos, s)); d.append(h('span', {class: 'hl' + (cur ? ' cur' : '')}, str.slice(Math.max(s, pos), e))); pos = Math.max(pos, e); }
    if (pos < str.length) d.append(str.slice(pos)); d._hl = true;
  }
}
function nextHit(dir) {
  const sr = V.search; if (!sr || !sr.hits.length) return;
  sr.idx = ((sr.idx + dir) % sr.hits.length + sr.hits.length) % sr.hits.length;
  const hit = sr.hits[sr.idx];
  if (hit.pi !== S.cur || V.mode === 'single') scrollToPage(hit.pi, true);
  for (const pv of V.views) if (pv && pv.textDivs) highlightPage(pv);
  setTimeout(() => { const el = document.querySelector('.pg .hl.cur'); if (el) el.scrollIntoView({block: 'center', inline: 'nearest'}); }, 60);
  PE.onSearch && PE.onSearch();
}
// ---- page text helpers for AI / export ----------------------------------------------------------------
async function pageText(pi) {
  const rec = S.pages[pi]; if (!rec) return '';
  let txt = '';
  if (!rec.blank) {
    const src = PE.srcById(rec.s);
    if (src) { try { const tc = await getText(src, rec.i); let lastY = null; for (const it of tc.items) { if (it.str === undefined) continue; const y = it.transform ? Math.round(it.transform[5]) : null; if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) txt += '\n'; else if (txt && !txt.endsWith(' ') && !txt.endsWith('\n')) txt += ' '; txt += it.str; if (it.hasEOL) txt += '\n'; lastY = y; } } catch (e) {} }
  }
  if (rec.ocr && rec.ocr.lines) txt += (txt ? '\n' : '') + rec.ocr.lines.map(l => l.text).join('\n');
  for (const o of rec.objs) if ((o.t === 'text' || o.t === 'edit' || o.t === 'freetext') && o.text) txt += '\n' + o.text;
  return txt.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
Object.assign(PE, {buildPages, renderPage, makeViewport, geomFor, rectToView, viewToRect, setZoom, zoomIn, zoomOut, computeFit, setMode, rotateView, scrollToPage, goPage,
  onScroll, runSearch, nextHit, clearHighlights, highlightPage, getText, pageText, dispRot, safeUrl, followLink, unrender});
})();
