/* 21-layout.js — flow layout of rich blocks onto PDF pages (uses PE.fonts for real text in any script).
 *
 * PE.layout.render(pdfDoc, blocks, opts) -> Promise<{pageIndices, headings:[{level,text,pageIndex,y}], links:[{pageIndex,rect,uri}]}>
 *   Appends pages to pdfDoc. Does NOT finalize fonts: call `await PE.fonts.attach(pdfDoc).finalize()` (or just
 *   pdfDoc.save(), which is wrapped to finalize first).
 *   blocks: {t:'h',level:1-6,runs} {t:'p',runs,align:'left'|'center'|'right'|'justify',indent?,spaceAfter?}
 *           {t:'li',ordered,depth,n,runs,marker?} {t:'code',text} {t:'quote',blocks}
 *           {t:'table',rows:[[{runs,header,colspan,align}]],colWidths?(relative weights),fontScale?}
 *           {t:'img',bytes:Uint8Array,mime,w,h,alt,maxWidth?} {t:'hr'} {t:'pb'} {t:'space',h}
 *   runs: [{text,b,i,u,s,code,link,color:[r,g,b],size}]   ('\n' inside text = hard line break)
 *   opts: {pageSize:[w,h]|'A4'|'Letter'|'Legal'|'A5' (default A4), orientation:'portrait'|'landscape',
 *          margins:{t,r,b,l} (default 54), baseSize 11, family 'sans'|'serif'|'mono', lineHeight 1.35, title,
 *          pageNumbers:bool, onProgress(fraction,label), signal, startNewPage (default true)}
 *   Wrapping uses real widths: CJK breaks between any two characters (simple kinsoku: no closing punctuation at a
 *   line start, no opening punctuation at a line end), Latin at spaces and after hyphens/slashes, over-long tokens are
 *   broken by grapheme. Headings are kept with the next block; table rows split across pages with header rows repeated;
 *   images scaled to fit; links become /Link annotations (http/https/mailto only).
 * Helpers (also used by 22-convert-to.js):
 *   PE.layout.pageSize(opts) -> [w,h]
 *   PE.layout.wrap(fk, runs, maxWidth, base={size,family,bold,italic,color}) -> lines
 *   PE.layout.drawLines(fk, page, lines, {x, yTop, width, align, lineHeight, links, pageIndex, justifyLast}) -> height
 *   PE.layout.linesHeight(lines, lineHeight) -> pt
 *   PE.layout.embedImage(pdfDoc, bytes, mime, {quality}) -> Promise<{image, width, height}>  (px; jpeg/png native,
 *        gif/webp/bmp/svg/other through canvas; throws Error on undecodable data)
 *   PE.layout.sniffMime(bytes) -> 'image/jpeg'|'image/png'|'image/gif'|'image/webp'|'image/bmp'|'image/svg+xml'|''
 *   PE.layout.safeUri(href) -> normalised http(s)/mailto URI or null
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};

const SIZES = {A4: [595.28, 841.89], LETTER: [612, 792], LEGAL: [612, 1008], A5: [419.53, 595.28], A3: [841.89, 1190.55]};
function pageSize(opts) {
  opts = opts || {};
  let s = opts.pageSize;
  let wh = Array.isArray(s) && s.length === 2 && s.every(v => isFinite(v) && v > 10) ? [Math.min(14400, +s[0]), Math.min(14400, +s[1])] : (SIZES[String(s || 'A4').toUpperCase()] || SIZES.A4).slice();
  if (opts.orientation === 'landscape' && wh[0] < wh[1]) wh = [wh[1], wh[0]];
  if (opts.orientation === 'portrait' && wh[0] > wh[1]) wh = [wh[1], wh[0]];
  return wh;
}
const yieldNow = () => new Promise(r => setTimeout(r, 0));
const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
const LINK_COLOR = [0.02, 0.33, 0.73];

function safeUri(href) {
  if (typeof href !== 'string') return null;
  href = href.trim();
  if (!href || href.length > 4000) return null;
  let u;
  try { u = new URL(href); } catch (e) { return null; }
  if (!/^(https?|mailto):$/.test(u.protocol)) return null;
  const s = u.href;
  // PDF URIs are 7-bit ASCII
  return /^[\x21-\x7e]*$/.test(s) ? s : encodeURI(decodeURI(s)).replace(/[^\x21-\x7e]/g, c => encodeURIComponent(c));
}

// ---- tokenizer ---------------------------------------------------------------------------------------------------
const CJK_RE = /[ᄀ-ᇿ⺀-⿟⿰-〿぀-ㇿ㈀-䶿一-鿿ꥠ-꥿가-퟿豈-﫿︰-﹏＀-￯]|[\uD840-\uD8BF][\uDC00-\uDFFF]/;
const CLOSE = new Set([...'，。、；：！？）】》」』〉〕］｝’”…‥—～·%‰,.;:!?)]}>、。ー・々ぁぃぅぇぉっゃゅょァィゥェォッャュョ゛゜ー']);
const OPEN = new Set([...'（【《「『〈〔［｛‘“([{<']);
const JOIN_RE = /^[̀-ͯ҃-҉֑-ׇؐ-ًؚ-ٟัิ-ฺ็-๎᪰-᫿᷀-᷿‌‍⃐-⃿︀-️︠-︯]|^\uDB40[\uDD00-\uDDEF]|^\uD83C[\uDFFB-\uDFFF]/;
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;
const HYPH = new Set([...'-‐‒–—/']);
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​﻿\r]/g;

function styleOf(run, base) {
  const code = !!run.code;
  const st = {
    family: code ? 'mono' : (base.family || 'sans'),
    bold: !!(run.b || base.bold), italic: !!(run.i || base.italic),
    size: num(run.size, base.size || 11) * (code ? 0.92 : 1),
    color: Array.isArray(run.color) ? run.color : (run.link ? LINK_COLOR : (base.color || [0, 0, 0])),
    u: !!(run.u || (run.link && !run.color)), s: !!run.s, code, link: run.link ? safeUri(run.link) : null,
  };
  st.key = st.family + (st.bold ? 'B' : '') + (st.italic ? 'I' : '') + '|' + st.size + '|' + st.color.join(',') + '|' + (st.u ? 'u' : '') + (st.s ? 's' : '') + (code ? 'c' : '') + '|' + (st.link || '');
  st.fkey = st.family + (st.bold ? 'B' : '') + (st.italic ? 'I' : '');
  return st;
}

// tokens: {k:'w'|'s'|'c'|'n', text, st, nbB, nbA, hy}
function tokenize(runs, base) {
  const toks = [];
  let guard = 0;
  for (const run of (Array.isArray(runs) ? runs : [])) {
    if (!run || run.text == null) continue;
    if (++guard > 1e6) break;
    const st = styleOf(run, base);
    let text = String(run.text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(CTRL, '');
    let word = null;
    const endWord = () => { if (word) { toks.push(word); word = null; } };
    for (const ch of text) {
      if (ch === '\n') { endWord(); toks.push({k: 'n', text: '', st}); continue; }
      if (ch === ' ') {
        endWord();
        const last = toks[toks.length - 1];
        if (last && last.k === 's' && last.st === st) last.text += ' '; else toks.push({k: 's', text: ' ', st});
        continue;
      }
      if (JOIN_RE.test(ch)) {          // combining marks, ZWJ, variation selectors, skin tones: glue to previous
        if (word) word.text += ch;
        else { const last = toks[toks.length - 1]; if (last && last.k !== 'n' && last.k !== 's' && last.st === st) last.text += ch; else word = {k: 'w', text: ch, st}; }
        continue;
      }
      if (word && word.text.endsWith('‍')) { word.text += ch; continue; }
      if (CJK_RE.test(ch)) {
        endWord();
        const last = toks[toks.length - 1];
        if (last && last.k === 'c' && last.text.endsWith('‍')) { last.text += ch; continue; }
        toks.push({k: 'c', text: ch, st, nbB: CLOSE.has(ch), nbA: OPEN.has(ch)});
        continue;
      }
      if (!word) word = {k: 'w', text: '', st, nbB: CLOSE.has(ch), nbA: false};
      word.text += ch;
      if (HYPH.has(ch) && word.text.length > 1) { word.hy = true; endWord(); }
    }
    endWord();
  }
  for (const t of toks) if (t.k === 'w') { const lc = t.text[t.text.length - 1]; if (OPEN.has(lc)) t.nbA = true; }
  return toks;
}
function canBreak(a, b) {
  if (!a || !b) return true;
  if (a.k === 's' || b.k === 's' || a.k === 'n' || b.k === 'n') return true;
  if (b.nbB || a.nbA) return false;
  if (a.hy) return true;
  if (a.k === 'c' || b.k === 'c') return true;
  return false;
}

// ---- wrap -------------------------------------------------------------------------------------------------------
function makeMeasure(fk) {
  if (fk._peMeasure) return fk._peMeasure;
  const cache = new Map();
  const m = (text, st) => {
    const k = st.fkey + '\u0000' + text;
    let u = cache.get(k);
    if (u === undefined) {
      u = fk.width(text, 1000, {family: st.family, bold: st.bold, italic: st.italic});
      if (cache.size > 300000) cache.clear();
      cache.set(k, u);
    }
    return u / 1000 * st.size;
  };
  fk._peMeasure = m;
  return m;
}
let segmenter = null;
try { segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'}); } catch (e) {}
const graphemes = (s) => segmenter ? Array.from(segmenter.segment(s), x => x.segment) : Array.from(s);

function wrap(fk, runs, maxWidth, base) {
  base = Object.assign({size: 11, family: 'sans'}, base || {});
  maxWidth = Math.max(1, num(maxWidth, 400));
  const measure = makeMeasure(fk);
  const toks = tokenize(runs, base);
  const lines = [];
  let cur = [], curW = 0, wrapped = false;
  const baseSize = base.size;
  const finish = (hard) => {
    while (cur.length && cur[cur.length - 1].k === 's') { curW -= cur[cur.length - 1].w; cur.pop(); }
    let maxSize = 0; for (const it of cur) maxSize = Math.max(maxSize, it.st.size);
    lines.push({items: cur, w: Math.max(0, curW), maxSize: maxSize || baseSize, hard});
    cur = []; curW = 0; wrapped = !hard;
  };
  // group tokens into unbreakable units
  let i = 0;
  const n = toks.length;
  while (i < n) {
    const t = toks[i];
    if (t.k === 'n') { finish(true); i++; continue; }
    if (t.k === 's') {
      const w = measure(t.text, t.st);
      if (!(cur.length === 0 && wrapped)) { cur.push({k: 's', text: t.text, st: t.st, w}); curW += w; }
      i++; continue;
    }
    let j = i + 1;
    while (j < n && !canBreak(toks[j - 1], toks[j])) j++;
    const group = [];
    let gw = 0;
    for (let q = i; q < j; q++) { const w = measure(toks[q].text, toks[q].st); group.push({k: toks[q].k, text: toks[q].text, st: toks[q].st, w}); gw += w; }
    i = j;
    if (curW + gw <= maxWidth + 0.01) { for (const g of group) cur.push(g); curW += gw; continue; }
    const hasContent = cur.some(x => x.k !== 's');
    if (hasContent) finish(false);
    else if (cur.length && wrapped) { cur = []; curW = 0; }
    if (curW + gw <= maxWidth + 0.01) { for (const g of group) cur.push(g); curW += gw; continue; }
    // over-long unit: break by grapheme
    for (const g of group) {
      let piece = '', pw = 0;
      for (const gr of graphemes(g.text)) {
        const w = measure(gr, g.st);
        if (curW + pw + w > maxWidth + 0.01 && (curW + pw) > 0) {
          if (piece) { cur.push({k: g.k, text: piece, st: g.st, w: pw}); curW += pw; }
          finish(false); piece = ''; pw = 0;
        }
        piece += gr; pw += w;
      }
      if (piece) { cur.push({k: g.k, text: piece, st: g.st, w: pw}); curW += pw; }
    }
  }
  if (cur.length || !lines.length || (toks.length && toks[toks.length - 1].k === 'n' && false)) finish(true);
  else if (lines.length) lines[lines.length - 1].hard = true;
  return lines;
}
function lineBox(line, lh) { return line.maxSize * lh; }
function linesHeight(lines, lh) { let h = 0; for (const l of lines) h += lineBox(l, lh || 1.35); return h; }

// draw one line; baseline y. returns nothing; pushes link rects
function drawLine(fk, page, line, x, yBase, o) {
  const measure = makeMeasure(fk);
  const free = Math.max(0, o.width - line.w);
  let dx = 0, ws = 0, cs = 0;
  const align = o.align || 'left';
  if (align === 'center') dx = free / 2;
  else if (align === 'right') dx = free;
  else if (align === 'justify' && !line.hard && free > 0.5) {
    let spaces = 0, chars = 0;
    for (const it of line.items) { if (it.k === 's') spaces += it.text.length; chars += graphemes(it.text).length; }
    if (spaces > 0 && free / spaces < line.maxSize * 1.5) ws = free / spaces;
    else if (spaces === 0 && chars > 1 && free / (chars - 1) < line.maxSize * 0.6) cs = free / (chars - 1);
  }
  // minimal bidi: runs of right-to-left words (and the spaces between them) are drawn in reverse order
  let items = line.items;
  if (items.some(it => RTL_RE.test(it.text))) {
    items = items.slice();
    const isR = (it) => RTL_RE.test(it.text) && !LTR_RE.test(it.text);
    for (let a = 0; a < items.length; a++) {
      if (!isR(items[a])) continue;
      let b = a;
      while (b + 2 < items.length + 1) {
        let c = b + 1; while (c < items.length && items[c].k === 's') c++;
        if (c < items.length && c > b + 1 && isR(items[c])) b = c; else if (c < items.length && c === b + 1 && isR(items[c])) b = c; else break;
      }
      if (b > a) { const rev = items.slice(a, b + 1).reverse(); items.splice(a, b - a + 1, ...rev); }
      a = b;
    }
  }
  // merge consecutive items with the same style
  const segs = [];
  for (const it of items) {
    const last = segs[segs.length - 1];
    if (last && last.st === it.st) { last.text += it.text; last.w += it.w; last.sp += it.k === 's' ? it.text.length : 0; last.n += graphemes(it.text).length; }
    else segs.push({text: it.text, st: it.st, w: it.w, sp: it.k === 's' ? it.text.length : 0, n: graphemes(it.text).length});
  }
  let cx = x + dx;
  const placed = [];
  for (const s of segs) {
    let w = s.w + ws * countSpaces(s.text) + cs * s.n;
    placed.push({s, x: cx, w});
    cx += w;
  }
  // backgrounds for inline code
  for (const p of placed) if (p.s.st.code && p.s.text.trim()) {
    const sz = p.s.st.size;
    page.drawRectangle({x: p.x - 1, y: yBase - sz * 0.28, width: p.w + 2, height: sz * 1.18, color: PDFLib.rgb(0.94, 0.94, 0.95)});
  }
  for (const p of placed) {
    const st = p.s.st;
    fk.draw(page, p.s.text, {x: p.x, y: yBase, size: st.size, family: st.family, bold: st.bold, italic: st.italic, color: st.color, wordSpacing: ws || undefined, charSpacing: cs || undefined});
    const tw = p.w - (cs ? cs : 0);
    if (st.u && p.s.text.trim()) page.drawRectangle({x: p.x, y: yBase - st.size * 0.13, width: tw, height: Math.max(0.4, st.size * 0.055), color: PDFLib.rgb(st.color[0], st.color[1], st.color[2])});
    if (st.s && p.s.text.trim()) page.drawRectangle({x: p.x, y: yBase + st.size * 0.28, width: tw, height: Math.max(0.4, st.size * 0.055), color: PDFLib.rgb(st.color[0], st.color[1], st.color[2])});
  }
  if (o.links) {
    let cur = null;
    for (const p of placed) {
      const u = p.s.st.link;
      if (u && cur && cur.uri === u) cur.x1 = p.x + p.w;
      else { if (cur) o.links.push(cur); cur = u ? {uri: u, x0: p.x, x1: p.x + p.w, y0: yBase - line.maxSize * 0.25, y1: yBase + line.maxSize * 0.9, page, pageIndex: o.pageIndex} : null; }
    }
    if (cur) o.links.push(cur);
  }
}
function countSpaces(t) { let c = 0; for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 32) c++; return c; }

function drawLines(fk, page, lines, o) {
  const lh = num(o.lineHeight, 1.35);
  let y = o.yTop;
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k];
    const h = lineBox(l, lh);
    const base = y - (h - l.maxSize) / 2 - l.maxSize * 0.8;
    const ln = (o.justifyLast === false || o.justifyLast == null) && k === lines.length - 1 ? Object.assign({}, l, {hard: true}) : l;
    drawLine(fk, page, ln, o.x, base, o);
    y -= h;
  }
  return o.yTop - y;
}

// ---- images -------------------------------------------------------------------------------------------------------
function sniffMime(b) {
  if (!b || b.length < 4) return '';
  if (b[0] === 0xFF && b[1] === 0xD8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b[0] === 0x42 && b[1] === 0x4D) return 'image/bmp';
  const head = new TextDecoder().decode(b.subarray(0, Math.min(512, b.length)));
  if (/<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return '';
}
async function decodeToCanvas(bytes, mime) {
  const blob = new Blob([bytes], {type: mime || 'application/octet-stream'});
  let src = null, w = 0, h = 0;
  if (mime !== 'image/svg+xml' && typeof createImageBitmap === 'function') {
    try { src = await createImageBitmap(blob); w = src.width; h = src.height; } catch (e) { src = null; }
  }
  if (!src) {
    const url = URL.createObjectURL(blob);
    try {
      src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Image could not be decoded')); im.src = url; });
      w = src.naturalWidth || 300; h = src.naturalHeight || 150;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  if (!w || !h) throw new Error('Image could not be decoded');
  const MAX = 6000;
  const sc = Math.min(1, MAX / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0, cw, ch);
  if (src.close) try { src.close(); } catch (e) {}
  return {canvas: c, ctx: g, width: cw, height: ch, origW: w, origH: h};
}
const canvasBytes = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? b.arrayBuffer().then(a => res(new Uint8Array(a)), rej) : rej(new Error('Image could not be encoded')), type, q));
function hasAlpha(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}
async function embedImage(pdfDoc, bytes, mime, o) {
  o = o || {};
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || []);
  const real = sniffMime(bytes) || mime || '';
  if (real === 'image/jpeg') {
    try { const im = await pdfDoc.embedJpg(bytes); return {image: im, width: im.width, height: im.height, mime: real, native: true}; } catch (e) {}
  }
  if (real === 'image/png') {
    try { const im = await pdfDoc.embedPng(bytes); return {image: im, width: im.width, height: im.height, mime: real, native: true}; } catch (e) {}
  }
  let dc;
  try { dc = await decodeToCanvas(bytes, real); } catch (e) { throw new Error('Image could not be decoded'); }
  const alpha = hasAlpha(dc.ctx, dc.width, dc.height);
  let im;
  if (!alpha && o.preferJpeg) im = await pdfDoc.embedJpg(await canvasBytes(dc.canvas, 'image/jpeg', num(o.quality, 0.85)));
  else im = await pdfDoc.embedPng(await canvasBytes(dc.canvas, 'image/png'));
  return {image: im, width: dc.origW, height: dc.origH, mime: real};
}

// ---- links / annotations --------------------------------------------------------------------------------------------
function addLinkAnnots(pdfDoc, links) {
  const {PDFName, PDFString} = PDFLib;
  const ctx = pdfDoc.context;
  for (const l of links) {
    const rect = [l.x0, l.y0, l.x1, l.y1].map(v => Math.round(v * 100) / 100);
    const ref = ctx.register(ctx.obj({Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], F: 4,
      A: ctx.obj({Type: 'Action', S: 'URI', URI: PDFString.of(l.uri)})}));
    l.page.node.addAnnot(ref);
  }
}

// ---- renderer -----------------------------------------------------------------------------------------------------
const H_SCALE = [2.0, 1.6, 1.3, 1.15, 1.0, 0.92];
const BULLETS = ['•', '–', '·'];

async function render(pdfDoc, blocks, opts) {
  opts = opts || {};
  if (!pdfDoc || !pdfDoc.context) throw new Error('PE.layout.render needs a pdf-lib PDFDocument');
  const fk = PE.fonts.attach(pdfDoc);
  const [PW, PH] = pageSize(opts);
  const mg = Object.assign({t: 54, r: 54, b: 54, l: 54}, typeof opts.margins === 'number' ? {t: opts.margins, r: opts.margins, b: opts.margins, l: opts.margins} : (opts.margins || {}));
  for (const k of ['t', 'r', 'b', 'l']) mg[k] = Math.max(0, Math.min(num(mg[k], 54), (k === 't' || k === 'b' ? PH : PW) / 3));
  if (opts.pageNumbers) mg.b = Math.max(mg.b, 36);
  const base = Math.max(4, Math.min(72, num(opts.baseSize, 11)));
  const family = ['sans', 'serif', 'mono'].includes(opts.family) ? opts.family : 'sans';
  const LH = Math.max(1, Math.min(3, num(opts.lineHeight, 1.35)));
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const signal = opts.signal;
  const out = {pageIndices: [], headings: [], links: []};
  const bottom = mg.b, top = PH - mg.t, left = mg.l, contentW = PW - mg.l - mg.r;
  let page = null, pageIndex = -1, y = top, pageHasContent = false;
  const newPage = () => {
    page = pdfDoc.addPage([PW, PH]);
    pageIndex = pdfDoc.getPageCount() - 1;
    out.pageIndices.push(pageIndex);
    y = top; pageHasContent = false;
  };
  newPage();
  const atTop = () => !pageHasContent;
  const need = (h) => { if (y - h < bottom - 0.01 && !atTop()) newPage(); };
  let lastYield = performance.now();
  const tick = async (frac, label) => {
    if (performance.now() - lastYield > 40) {
      if (signal && signal.aborted) throw new Error('Cancelled');
      if (onProgress) try { onProgress(frac, label); } catch (e) {}
      await yieldNow(); lastYield = performance.now();
    }
  };
  const runsText = (runs) => (Array.isArray(runs) ? runs : []).map(r => r && r.text != null ? String(r.text) : '').join('').replace(/\s+/g, ' ').trim();

  // flow lines of a paragraph-like block
  async function flowLines(lines, x, width, align, lh) {
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      const h = lineBox(l, lh);
      need(h);
      drawLines(fk, page, [l], {x, yTop: y, width, align, lineHeight: lh, links: out.links, pageIndex, justifyLast: true});
      y -= h; pageHasContent = true;
      if ((k & 63) === 63) await tick();
    }
  }

  function estimateFirst(b) {
    if (!b) return 0;
    if (b.t === 'img') return Math.min(120, num(b.h, 100));
    if (b.t === 'table') return base * LH * 3;
    if (b.t === 'h' || b.t === 'pb' || b.t === 'hr' || b.t === 'space') return 0;
    return base * LH * 2;
  }

  async function renderBlocks(list, indent, depthGuard, total, offset) {
    if (depthGuard > 64) return;
    const width = contentW - indent;
    const x = left + indent;
    for (let bi = 0; bi < list.length; bi++) {
      const b = list[bi];
      if (!b || typeof b !== 'object') continue;
      if (depthGuard === 0) await tick(bi / Math.max(1, list.length), 'layout');
      else await tick();
      switch (b.t) {
        case 'h': {
          const lvl = Math.max(1, Math.min(6, b.level | 0 || 1));
          const size = base * H_SCALE[lvl - 1];
          const lines = wrap(fk, b.runs, width, {size, family, bold: true});
          const hgt = linesHeight(lines, 1.25);
          const before = atTop() ? 0 : size * 0.8;
          const nextEst = estimateFirst(list[bi + 1]);
          if (y - before - hgt - size * 0.35 - nextEst < bottom && !atTop()) newPage();
          else y -= before;
          const text = runsText(b.runs);
          if (text) out.headings.push({level: lvl, text, pageIndex, y: Math.round(y * 100) / 100});
          await flowLines(lines, x, width, b.align || 'left', 1.25);
          y -= size * 0.35;
          break;
        }
        case 'p': {
          const ind = Math.max(0, num(b.indent, 0));
          const lines = wrap(fk, b.runs, width - ind, {size: base, family});
          await flowLines(lines, x + ind, width - ind, b.align || 'left', LH);
          y -= num(b.spaceAfter, base * 0.6);
          break;
        }
        case 'li': {
          const depth = Math.max(0, Math.min(8, b.depth | 0));
          const ind = 16 + depth * 18;
          let marker = b.marker != null ? String(b.marker) : (b.ordered ? (num(b.n, 1) + '.') : BULLETS[depth % 3]);
          const lines = wrap(fk, b.runs, width - ind, {size: base, family});
          if (!lines.length) break;
          const h0 = lineBox(lines[0], LH);
          need(h0);
          const mw = fk.width(marker, base, {family});
          const base0 = y - (h0 - lines[0].maxSize) / 2 - lines[0].maxSize * 0.8;
          fk.draw(page, marker, {x: x + ind - mw - 5, y: base0, size: base, family});
          await flowLines(lines, x + ind, width - ind, 'left', LH);
          y -= num(b.spaceAfter, base * 0.25);
          break;
        }
        case 'code': {
          const size = base * 0.88, pad = 6;
          const raw = String(b.text == null ? '' : b.text).replace(/\s+$/, '');
          const lines = wrap(fk, [{text: raw}], width - 2 * pad, {size, family: 'mono'});
          const lh = 1.3;
          let k = 0;
          if (!atTop()) y -= 2;
          while (k < lines.length) {
            let avail = y - bottom - 2 * pad;
            let h = 0, j = k;
            while (j < lines.length && h + lineBox(lines[j], lh) <= avail) { h += lineBox(lines[j], lh); j++; }
            if (j === k) { if (!atTop()) { newPage(); continue; } h = lineBox(lines[k], lh); j = k + 1; }
            page.drawRectangle({x, y: y - h - 2 * pad, width, height: h + 2 * pad, color: PDFLib.rgb(0.96, 0.965, 0.97), borderColor: PDFLib.rgb(0.86, 0.87, 0.89), borderWidth: 0.5});
            drawLines(fk, page, lines.slice(k, j), {x: x + pad, yTop: y - pad, width: width - 2 * pad, align: 'left', lineHeight: lh, links: out.links, pageIndex});
            y -= h + 2 * pad; pageHasContent = true;
            k = j;
            if (k < lines.length) newPage();
            await tick();
          }
          y -= base * 0.7;
          break;
        }
        case 'quote': {
          const startPage = pageIndex, startY = y;
          const startPageObj = page;
          await renderBlocks(Array.isArray(b.blocks) ? b.blocks : [], indent + 16, depthGuard + 1, total, offset);
          // left bars on every page the quote spans
          const bar = (pg, yTop, yBot) => { if (yTop - yBot > 1) pg.drawRectangle({x: x + 3, y: yBot, width: 3, height: yTop - yBot, color: PDFLib.rgb(0.8, 0.82, 0.86)}); };
          if (pageIndex === startPage) bar(page, startY, y + base * 0.4);
          else {
            bar(startPageObj, startY, bottom);
            for (let pi = startPage + 1; pi < pageIndex; pi++) bar(pdfDoc.getPage(pi), top, bottom);
            bar(page, top, y + base * 0.4);
          }
          y -= base * 0.3;
          break;
        }
        case 'table': await renderTable(b, x, width); break;
        case 'img': {
          let emb;
          try { emb = await embedImage(pdfDoc, b.bytes, b.mime, {}); } catch (e) {
            const alt = '[' + (b.alt ? 'Image: ' + b.alt : 'Image') + ']';
            await flowLines(wrap(fk, [{text: alt, i: true, color: [0.4, 0.4, 0.4]}], width, {size: base, family}), x, width, 'left', LH);
            break;
          }
          let w = num(b.w, emb.width * 0.75), h = num(b.h, emb.height * 0.75);
          if (!(w > 0 && h > 0)) { w = emb.width * 0.75; h = emb.height * 0.75; }
          const maxW = Math.min(width, num(b.maxWidth, width));
          const maxH = (top - bottom) * 0.95;
          const sc = Math.min(1, maxW / w, maxH / h);
          w *= sc; h *= sc;
          need(h + 4);
          const ix = b.align === 'center' ? x + (width - w) / 2 : x;
          page.drawImage(emb.image, {x: ix, y: y - h - 2, width: w, height: h});
          y -= h + 4 + base * 0.5; pageHasContent = true;
          break;
        }
        case 'hr': {
          need(14);
          page.drawRectangle({x, y: y - 7, width, height: 0.75, color: PDFLib.rgb(0.75, 0.76, 0.78)});
          y -= 14; pageHasContent = true;
          break;
        }
        case 'pb': if (!atTop()) newPage(); break;
        case 'space': {
          const h = Math.max(0, Math.min(PH, num(b.h, base)));
          if (y - h < bottom) { if (!atTop()) newPage(); } else if (!atTop()) y -= h;
          break;
        }
        default: break;
      }
    }
  }

  async function renderTable(b, x, width) {
    const rowsIn = Array.isArray(b.rows) ? b.rows.slice(0, 100000) : [];
    if (!rowsIn.length) return;
    const fs = base * num(b.fontScale, 0.9), pad = Math.max(2, fs * 0.35), lh = 1.25;
    let ncol = 0;
    const rows = rowsIn.map(r => (Array.isArray(r) ? r.slice(0, 500) : []).map(c => Object.assign({}, c || {}, {colspan: Math.max(1, Math.min(500, (c && c.colspan) | 0 || 1))})));
    for (const r of rows) ncol = Math.max(ncol, r.reduce((a, c) => a + c.colspan, 0));
    if (!ncol) return;
    const measure = makeMeasure(fk);
    const cstyle = (c) => ({size: fs, family, bold: !!c.header});
    // min / max widths
    const minW = new Array(ncol).fill(14), maxW = new Array(ncol).fill(14);
    let cnt = 0;
    for (const r of rows) {
      let ci = 0;
      for (const c of r) {
        if (c.colspan === 1 && ci < ncol) {
          const toks = tokenize(c.runs, cstyle(c));
          let lineW = 0, grp = 0, best = 0, prev = null;
          for (const t of toks) {
            if (t.k === 'n') { best = Math.max(best, lineW); lineW = 0; grp = 0; prev = t; continue; }
            const w = measure(t.text, t.st);
            lineW += w;
            if (canBreak(prev, t)) grp = 0;
            grp += t.k === 's' ? 0 : w;
            minW[ci] = Math.max(minW[ci], Math.min(grp, width * 0.5) + 2 * pad + 0.5);
            prev = t;
          }
          best = Math.max(best, lineW);
          maxW[ci] = Math.max(maxW[ci], best + 2 * pad + 1);
        }
        ci += c.colspan;
        if (++cnt % 2000 === 0) await tick();
      }
    }
    let widths;
    if (Array.isArray(b.colWidths) && b.colWidths.length) {
      const ws = []; for (let i = 0; i < ncol; i++) ws.push(Math.max(0.01, num(b.colWidths[i], 1)));
      const s = ws.reduce((a, v) => a + v, 0);
      widths = ws.map(v => v / s * width);
    } else {
      const smax = maxW.reduce((a, v) => a + v, 0), smin = minW.reduce((a, v) => a + v, 0);
      if (smax <= width) widths = maxW.slice();
      else if (smin <= width) {
        // narrow columns get their natural width first, the rest share what is left in proportion to their content
        widths = new Array(ncol).fill(0);
        let left = width, open = [...Array(ncol).keys()];
        for (let pass = 0; pass < ncol && open.length; pass++) {
          const share = left / open.length;
          const fit = open.filter(i => maxW[i] <= share);
          if (!fit.length) break;
          for (const i of fit) { widths[i] = maxW[i]; left -= maxW[i]; }
          open = open.filter(i => maxW[i] > share);
        }
        if (open.length) {
          const omin = open.reduce((a, i) => a + minW[i], 0), omax = open.reduce((a, i) => a + maxW[i], 0);
          if (omin >= left) for (const i of open) widths[i] = minW[i] / omin * left;
          else for (const i of open) widths[i] = minW[i] + (maxW[i] - minW[i]) * (left - omin) / Math.max(1e-6, omax - omin);
        }
      }
      else widths = minW.map(v => v / smin * width);
    }
    const colX = [0]; for (let i = 0; i < ncol; i++) colX.push(colX[i] + widths[i]);
    const tableW = colX[ncol];
    // header rows = leading rows whose cells are all headers
    let nHead = 0;
    while (nHead < rows.length && rows[nHead].length && rows[nHead].every(c => c.header) && nHead < 3) nHead++;
    if (nHead === rows.length) nHead = 0;
    const layoutRow = (r) => {
      let ci = 0;
      const cells = [];
      for (const c of r) {
        if (ci >= ncol) break;
        const span = Math.min(c.colspan, ncol - ci);
        const cw = colX[ci + span] - colX[ci];
        const lines = wrap(fk, c.runs, Math.max(4, cw - 2 * pad), cstyle(c));
        cells.push({c, x0: colX[ci], w: cw, lines, header: !!c.header});
        ci += span;
      }
      if (ci < ncol) cells.push({c: {}, x0: colX[ci], w: colX[ncol] - colX[ci], lines: [], empty: true});
      return cells;
    };
    const grey = PDFLib.rgb(0.72, 0.74, 0.77), headBg = PDFLib.rgb(0.93, 0.94, 0.96);
    const drawRowPart = (cells, parts, h) => {
      for (let k = 0; k < cells.length; k++) {
        const cl = cells[k];
        page.drawRectangle({x: x + cl.x0, y: y - h, width: cl.w, height: h, color: cl.header ? headBg : undefined, borderColor: grey, borderWidth: 0.5});
        if (parts[k].length) drawLines(fk, page, parts[k], {x: x + cl.x0 + pad, yTop: y - pad, width: cl.w - 2 * pad, align: cl.c.align || 'left', lineHeight: lh, links: out.links, pageIndex});
      }
      y -= h; pageHasContent = true;
    };
    const headCells = [];
    for (let i = 0; i < nHead; i++) headCells.push(layoutRow(rows[i]));
    const rowH = (cells) => Math.max(fs * lh, ...cells.map(cl => linesHeight(cl.lines, lh))) + 2 * pad;
    const headH = headCells.reduce((a, c) => a + rowH(c), 0);
    const drawHeads = () => { for (const hc of headCells) drawRowPart(hc, hc.map(cl => cl.lines), rowH(hc)); };
    const pageBreak = () => { newPage(); if (nHead) drawHeads(); };
    if (!atTop()) y -= 2;
    need(Math.min(headH + fs * lh * 2 + 4 * pad, top - bottom));
    if (nHead) drawHeads();
    for (let ri = nHead; ri < rows.length; ri++) {
      const cells = layoutRow(rows[ri]);
      let h = rowH(cells);
      if (y - h < bottom) {
        const freshAvail = top - bottom - headH;
        if (h <= freshAvail || y - bottom < fs * lh * 3 + 2 * pad) { if (!(atTop())) pageBreak(); }
      }
      // split the row while it does not fit
      let rem = cells.map(cl => cl.lines);
      for (let guard = 0; guard < 100000; guard++) {
        const need2 = Math.max(fs * lh, ...rem.map(ls => linesHeight(ls, lh))) + 2 * pad;
        if (y - need2 >= bottom - 0.01) { drawRowPart(cells, rem, need2); break; }
        const avail = y - bottom - 2 * pad;
        const take = rem.map(ls => { let hh = 0, j = 0; while (j < ls.length && hh + lineBox(ls[j], lh) <= avail) { hh += lineBox(ls[j], lh); j++; } return j; });
        const fresh = y >= top - headH - 0.01;
        if (take.every(t => t === 0)) {
          if (!fresh) { pageBreak(); continue; }
          const forced = rem.map(ls => ls.slice(0, 1));   // a single line taller than the page: place it anyway
          drawRowPart(cells, forced, Math.max(fs * lh, ...forced.map(ls => linesHeight(ls, lh))) + 2 * pad);
          rem = rem.map(ls => ls.slice(1));
        } else {
          drawRowPart(cells, rem.map((ls, k) => ls.slice(0, take[k])), Math.max(y - bottom, 0));
          rem = rem.map((ls, k) => ls.slice(take[k]));
        }
        if (rem.every(ls => !ls.length)) break;
        pageBreak();
      }
      if ((ri & 31) === 31) await tick();
    }
    y -= base * 0.8;
    void tableW;
  }

  await renderBlocks(Array.isArray(blocks) ? blocks : [], 0, 0);
  addLinkAnnots(pdfDoc, out.links);
  out.links = out.links.map(l => ({pageIndex: l.pageIndex, rect: [l.x0, l.y0, l.x1, l.y1], uri: l.uri}));
  if (opts.pageNumbers) {
    const n = out.pageIndices.length;
    out.pageIndices.forEach((pi, k) => {
      const pg = pdfDoc.getPage(pi);
      const t = (k + 1) + ' / ' + n;
      const w = fk.width(t, 9, {family});
      fk.draw(pg, t, {x: (PW - w) / 2, y: Math.max(12, mg.b / 2 - 3), size: 9, family, color: [0.45, 0.45, 0.45]});
    });
  }
  if (onProgress) try { onProgress(1, 'layout'); } catch (e) {}
  return out;
}

PE.layout = {render, wrap, drawLines, linesHeight, pageSize, embedImage, sniffMime, safeUri, _tokenize: tokenize};
})();
