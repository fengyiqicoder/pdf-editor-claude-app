/* 43-decor.js — page decoration (header/footer/page numbers/Bates/watermark/border/background) and page setup
 * (resize, margins, N-up, booklet, duplex interleave). All text is real, extractable text drawn with PE.fonts.
 *
 * Geometry: every decoration is placed in the page's *visual frame*: the effective CropBox (intersected with the
 * MediaBox; MediaBox when there is no CropBox; non-zero origins handled) as the reader sees it after /Rotate. A
 * `cm` maps that frame to user space, so headers read upright at the expected visual corner on 0/90/180/270 pages.
 * Existing page content is wrapped in q..Q (with extra q/Q added when the existing content is unbalanced), so a
 * dangling CTM or colour in the original cannot move or tint our drawing.
 *
 * API
 *  await PE.decor.apply(doc, opts) -> {report:{warnings:[]}}            (async: may embed images; yields while working)
 *    opts: {pages:'all'|[0-based], fileName, now:Date, onProgress(f,label), signal,
 *      pageNumbers:{text:'{n} / {total}', pos:'tl'|'tc'|'tr'|'bl'|'bc'|'br', size:10, color, startAt:1, margin:28, family, bold},
 *      header:{left,center,right,size:10,color,family,bold,margin:28}, footer:{...same},
 *      bates:{prefix:'', suffix:'', digits:6, start:1, pos:'br', size, color, margin, family},
 *      watermark:{text, size:64, angle:45, opacity:0.15, color, family, bold} | {imageBytes, mime, scale:0.5, angle:0, opacity:0.15},
 *      border:{width:2, inset:18, color}, background:{color}, extraMargin: pt}
 *    Tokens in every text: {n} {page} = current number (startAt + position within the selected pages),
 *      {total} {pages} = startAt - 1 + number of selected pages, {file} = fileName, {date} = YYYY-MM-DD, {time} = HH:MM
 *      (local time of `now`), {bates} = prefix + zero padded (start + position) + suffix. If `bates` is given and no
 *      text uses {bates}, the Bates number is drawn at bates.pos (default bottom-right).
 *    Colors: [r,g,b] in 0..1 (or 0..255), '#rgb', '#rrggbb'. Margins are measured from the visual page edge to the
 *    text's outer side. extraMargin grows Media/Crop/Trim/Bleed/ArtBox by pt on every side first (content and
 *    annotations keep their coordinates), then the decorations are placed on the enlarged page.
 *    background is drawn UNDER the existing content (prepended content stream); everything else on top.
 *  await PE.decor.resize(doc, indices|'all', {size:[w,h], fit:'contain'|'cover'|'stretch'}) -> {report}
 *    New page size as seen by the reader (swapped internally on /Rotate 90/270). The old visible area is scaled and
 *    centered (contain: whole page visible; cover: fills, overflow cut; stretch: non-uniform), clipped to the old
 *    CropBox. Annotation /Rect /QuadPoints /InkList /L /Vertices /CL are transformed, and every destination pointing at
 *    the page (links, outline, named dests) is moved with the content. MediaBox = CropBox = [0 0 w h].
 *  await PE.decor.margins(doc, indices|'all', {t,r,b,l, mode:'enlarge'|'shrink'}) -> {report}
 *    t/r/b/l are relative to the reader's view. enlarge: grow the boxes (content untouched). shrink: keep the page
 *    size and scale the content uniformly into the inset area (annotations and destinations transformed as in resize).
 *  await PE.decor.nup(doc, {perSheet:2|4|6|8|9|16, paper:[w,h]|null, orientation:'auto'|'portrait'|'landscape',
 *       margin:18, gap:8, order:'across'|'down', border:false, onProgress, signal}) -> Uint8Array (new PDF)
 *    paper null = the first page's visual size. Pages become form XObjects (CropBox + /Rotate respected); annotations
 *    and links are dropped (warning in PE.decor.lastReport).
 *  await PE.decor.booklet(doc, {paper, margin:18, gutter:18, onProgress, signal}) -> Uint8Array
 *    Saddle stitch: pads to a multiple of 4 with blank slots; sheet sides (N,1),(2,N-1),(N-2,3),(4,N-3)...;
 *    paper default = two first pages side by side (landscape).
 *  await PE.decor.interleave(frontsDoc, backsDoc, {reverseBacks:true, onProgress, signal}) -> Uint8Array
 *    f1,bN,f2,bN-1... (or f1,b1,f2,b2 when reverseBacks is false); leftovers appended. Pages (with annotations and
 *    links between pages of the same source) are copied; outline/AcroForm/metadata are not.
 *  PE.decor.lastReport  {warnings:[]} of the last call.
 * Errors are plain-English Error messages; a cancelled `signal` throws Error('Cancelled.').
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const L = () => window.PDFLib;
const MAX_PAGES = 100000, MAX_ANNOTS = 20000, MAX_SCAN = 32 * 1024 * 1024;

// ---- small helpers -------------------------------------------------------------------------------------------------
const isNum = (v) => typeof v === 'number' && isFinite(v);
const num = (v, d) => isNum(v) ? v : d;
const clampN = (v, lo, hi, d) => isNum(v) ? Math.max(lo, Math.min(hi, v)) : d;
const fmt = (v) => { if (!isFinite(v)) v = 0; v = Math.max(-1e9, Math.min(1e9, v)); const r = Math.round(v * 10000) / 10000; return (Object.is(r, -0) ? 0 : r).toString(); };
const mfmt = (m) => m.map(fmt).join(' ');
function lk(ctx, v, T) {   // safe lookup: undefined when missing or of another type
  if (v === undefined || v === null) return undefined;
  let o; try { o = ctx.lookup(v); } catch (e) { return undefined; }
  return T && !(o instanceof T) ? undefined : o;
}
const latin1 = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xff; return u; };

function ticker(o) {
  const signal = o && o.signal, onProgress = o && typeof o.onProgress === 'function' ? o.onProgress : null;
  let t = performance.now();
  return {
    async step(frac, label) {
      if (signal && signal.aborted) throw new Error('Cancelled.');
      if (performance.now() - t > 50) {
        if (onProgress) { try { onProgress(Math.max(0, Math.min(1, frac)), label || ''); } catch (e) {} }
        await new Promise(r => setTimeout(r, 0)); t = performance.now();
        if (signal && signal.aborted) throw new Error('Cancelled.');
      }
    },
    done(label) { if (onProgress) { try { onProgress(1, label || 'Done'); } catch (e) {} } },
  };
}

function parseColor(c, d) {
  if (Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every(isNum)) {
    const big = c.slice(0, 3).some(v => v > 1);
    return c.slice(0, 3).map(v => Math.max(0, Math.min(1, big ? v / 255 : v)));
  }
  if (typeof c === 'string') {
    let h = c.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map(x => x + x).join('');
    if (/^[0-9a-f]{6}$/i.test(h)) return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  }
  return d;
}

function assertDoc(doc, what) {
  const P = L();
  if (!P || !doc || !(doc instanceof P.PDFDocument) || !doc.context) throw new Error((what || 'This function') + ' needs an open PDF document.');
}
function pageList(doc, pages) {
  const n = doc.getPageCount();
  if (n > MAX_PAGES) throw new Error('The document has too many pages.');
  if (pages == null || pages === 'all') return Array.from({length: n}, (_, i) => i);
  if (typeof pages === 'number') pages = [pages];
  if (!Array.isArray(pages)) throw new Error('Pages must be "all" or a list of page numbers.');
  const seen = new Set(), out = [];
  for (const p of pages.slice(0, MAX_PAGES)) {
    if (!Number.isInteger(p) || p < 0 || p >= n) throw new Error('Page ' + (Number.isInteger(p) ? p + 1 : String(p)) + ' does not exist (the document has ' + n + ' pages).');
    if (!seen.has(p)) { seen.add(p); out.push(p); }
  }
  out.sort((a, b) => a - b);
  return out;
}

// matrices [a b c d e f]; apply(M,x,y) = (a x + c y + e, b x + d y + f); then(M1,M2) = M1 first, then M2
const apply = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const then = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3],
  A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];
function inv(M) {
  const [a, b, c, d, e, f] = M, det = a * d - b * c;
  if (!det) return [1, 0, 0, 1, 0, 0];
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

// ---- page geometry -------------------------------------------------------------------------------------------------
function readBox(ctx, v) {
  const P = L();
  const arr = lk(ctx, v, P.PDFArray);
  if (!arr || arr.size() < 4) return null;
  const n = [];
  for (let i = 0; i < 4; i++) { const x = lk(ctx, arr.get(i), P.PDFNumber); if (!x || !isNum(x.asNumber())) return null; n.push(x.asNumber()); }
  const b = [Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.max(n[0], n[2]), Math.max(n[1], n[3])];
  return b[2] - b[0] > 0 && b[3] - b[1] > 0 ? b : null;
}
function inherited(node, key) {
  const P = L(); const name = P.PDFName.of(key); let cur = node;
  for (let depth = 0; cur && depth < 64; depth++) {
    const v = cur.get(name); if (v !== undefined) return v;
    cur = lk(cur.context, cur.get(P.PDFName.of('Parent')), P.PDFDict);
  }
  return undefined;
}
function geometry(node, warn) {
  const ctx = node.context, P = L();
  let media = readBox(ctx, inherited(node, 'MediaBox'));
  if (!media) { media = [0, 0, 612, 792]; if (warn) warn('missing or invalid MediaBox, assumed US Letter'); }
  let crop = readBox(ctx, inherited(node, 'CropBox')) || media.slice();
  crop = [Math.max(crop[0], media[0]), Math.max(crop[1], media[1]), Math.min(crop[2], media[2]), Math.min(crop[3], media[3])];
  if (!(crop[2] - crop[0] > 0 && crop[3] - crop[1] > 0)) crop = media.slice();
  const rv = lk(ctx, inherited(node, 'Rotate'), P.PDFNumber);
  let rot = rv && isNum(rv.asNumber()) ? rv.asNumber() : 0;
  rot = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
  const [x0, y0, x1, y1] = crop, w = x1 - x0, h = y1 - y0;
  const M = rot === 0 ? [1, 0, 0, 1, x0, y0] : rot === 90 ? [0, 1, -1, 0, x1, y0] : rot === 180 ? [-1, 0, 0, -1, x1, y1] : [0, -1, 1, 0, x0, y1];
  return {media, crop, rot, w, h, W: rot % 180 ? h : w, H: rot % 180 ? w : h, M};
}
// visual margins (t,r,b,l) -> user-space sides {l,b,r,t}
function userSides(rot, m) {
  if (rot === 90) return {l: m.t, t: m.r, r: m.b, b: m.l};
  if (rot === 180) return {t: m.b, b: m.t, l: m.r, r: m.l};
  if (rot === 270) return {r: m.t, b: m.r, l: m.b, t: m.l};
  return {t: m.t, r: m.r, b: m.b, l: m.l};
}
function setBox(node, key, b) { node.set(L().PDFName.of(key), node.context.obj(b.map(v => Math.round(v * 10000) / 10000))); }
function growBoxes(node, s) {
  const ctx = node.context;
  for (const key of ['MediaBox', 'CropBox', 'TrimBox', 'BleedBox', 'ArtBox']) {
    const raw = key === 'MediaBox' || key === 'CropBox' ? inherited(node, key) : node.get(L().PDFName.of(key));
    const b = readBox(ctx, raw);
    if (!b) continue;
    setBox(node, key, [b[0] - s.l, b[1] - s.b, b[2] + s.r, b[3] + s.t]);
  }
}

// ---- content streams -----------------------------------------------------------------------------------------------
function streamBytes(s) {
  const P = L();
  try {
    if (s instanceof P.PDFRawStream) return P.decodePDFRawStream(s).decode();
    if (s && typeof s.getUnencodedContents === 'function') return s.getUnencodedContents();
  } catch (e) {}
  return null;
}
// q/Q balance of a content stream: under = pops below the start level, open = levels left open
function balance(bytes, st) {
  const n = bytes.length; let i = 0;
  const ws = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const delim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  while (i < n) {
    const c = bytes[i];
    if (ws(c)) { i++; continue; }
    if (c === 37) { while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++; continue; }
    if (c === 40) { let depth = 1; i++; while (i < n && depth) { const d = bytes[i]; if (d === 92) i += 2; else { if (d === 40) depth++; else if (d === 41) depth--; i++; } } continue; }
    if (c === 60) { if (bytes[i + 1] === 60) { i += 2; continue; } while (i < n && bytes[i] !== 62) i++; i++; continue; }
    if (delim(c)) { i++; continue; }
    const s = i; while (i < n && !ws(bytes[i]) && !delim(bytes[i])) i++;
    const len = i - s;
    if (len === 1 && bytes[s] === 113) st.depth++;
    else if (len === 1 && bytes[s] === 81) { if (st.depth > 0) st.depth--; else st.under++; }
    else if (len === 2 && bytes[s] === 73 && bytes[s + 1] === 68) {  // inline image data: skip to whitespace EI whitespace
      i++;
      while (i < n - 2 && !(ws(bytes[i]) && bytes[i + 1] === 69 && bytes[i + 2] === 73 && (i + 3 >= n || ws(bytes[i + 3]) || delim(bytes[i + 3])))) i++;
      i += 3;
    }
  }
}
// returns {refs:[content refs], under, open} ; registers direct streams
function contentsOf(node) {
  const P = L(), ctx = node.context, KEY = P.PDFName.of('Contents');
  let v = node.get(KEY);
  const refs = [];
  const one = (x) => {
    if (x instanceof P.PDFRef) { if (ctx.lookup(x) instanceof P.PDFStream) refs.push(x); }
    else if (x instanceof P.PDFStream) refs.push(ctx.register(x));
  };
  const arr = lk(ctx, v, P.PDFArray);
  if (arr) { for (let i = 0; i < Math.min(arr.size(), 10000); i++) one(arr.get(i)); }
  else if (v !== undefined) one(v);
  const st = {depth: 0, under: 0}; let total = 0, ok = true;
  for (const r of refs) {
    const b = streamBytes(ctx.lookup(r));
    if (!b) { ok = false; continue; }
    total += b.length; if (total > MAX_SCAN) { ok = false; break; }
    balance(b, st);
  }
  return {refs, under: ok ? Math.min(st.under, 64) : 0, open: ok ? Math.min(st.depth, 64) : 0};
}
function addStream(ctx, text) { return ctx.register(ctx.flateStream(latin1(text))); }
// wrap existing content: [pre..., q*, old..., Q*, post...]
function wrapContents(node, preText, postText, insideText) {
  const P = L(), ctx = node.context;
  const c = contentsOf(node);
  const list = [];
  const pre = (preText || '') + 'q\n'.repeat(1 + c.under) + (insideText || '');
  list.push(addStream(ctx, pre));
  list.push(...c.refs);
  list.push(addStream(ctx, '\n' + 'Q\n'.repeat(1 + c.open) + (postText || '')));
  node.set(P.PDFName.of('Contents'), ctx.obj(list));
}

// own resource dictionaries on the page leaf (clone inherited / shared-with-parent Resources)
function pageResources(node) {
  const P = L(), ctx = node.context, KEY = P.PDFName.of('Resources');
  let res = lk(ctx, node.get(KEY), P.PDFDict);
  if (!res) {
    const inh = lk(ctx, inherited(node, 'Resources'), P.PDFDict);
    res = inh ? inh.clone(ctx) : ctx.obj({});
    node.set(KEY, res);
  }
  return res;
}
function addRes(node, kind, name, ref) {
  const P = L(), ctx = node.context, res = pageResources(node), K = P.PDFName.of(kind);
  let sub = lk(ctx, res.get(K), P.PDFDict);
  if (!sub) { sub = ctx.obj({}); res.set(K, sub); }
  sub.set(P.PDFName.of(name), ref);
}
function addFontRes(node, r) {
  for (const [n, ref] of Object.entries(r.fonts || {})) addRes(node, 'Font', n, ref);
  for (const [n, ref] of Object.entries(r.extGStates || {})) addRes(node, 'ExtGState', n, ref);
}

// ---- tokens ------------------------------------------------------------------------------------------------------
const pad2 = (v) => String(v).padStart(2, '0');
function expand(text, t) {
  return String(text == null ? '' : text).slice(0, 2000).replace(/\{(n|page|total|pages|file|date|time|bates)\}/g, (m, k) =>
    k === 'n' || k === 'page' ? String(t.n) : k === 'total' || k === 'pages' ? String(t.total) : k === 'file' ? t.file :
      k === 'date' ? t.date : k === 'time' ? t.time : t.bates);
}
const usesBates = (s) => typeof s === 'string' && s.includes('{bates}');

// ---- apply -------------------------------------------------------------------------------------------------------
async function applyDecor(doc, opts) {
  assertDoc(doc, 'Adding headers and footers');
  opts = opts || {};
  const P = L(), ctx = doc.context;
  if (!PE.fonts || typeof PE.fonts.attach !== 'function') throw new Error('The text engine is not loaded.');
  const warnings = [];
  const idx = pageList(doc, opts.pages);
  const pages = doc.getPages();
  const tk = ticker(opts);
  const fk = PE.fonts.attach(doc);
  const now = opts.now instanceof Date && isFinite(opts.now.getTime()) ? opts.now : new Date();
  const file = String(opts.fileName == null ? '' : opts.fileName).slice(0, 500);
  const date = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  const time = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
  const pn = opts.pageNumbers && typeof opts.pageNumbers === 'object' ? opts.pageNumbers : null;
  const hd = opts.header && typeof opts.header === 'object' ? opts.header : null;
  const ft = opts.footer && typeof opts.footer === 'object' ? opts.footer : null;
  const bt = opts.bates && typeof opts.bates === 'object' ? opts.bates : null;
  const wm = opts.watermark && typeof opts.watermark === 'object' ? opts.watermark : null;
  const bd = opts.border && typeof opts.border === 'object' ? opts.border : null;
  const bg = opts.background && typeof opts.background === 'object' ? opts.background : null;
  const extra = clampN(opts.extraMargin, 0, 2000, 0);
  const startAt = Math.trunc(clampN(pn && pn.startAt, -1e9, 1e9, 1));
  const batesDigits = Math.trunc(clampN(bt && bt.digits, 1, 20, 6));
  const batesStart = Math.trunc(clampN(bt && bt.start, 0, 1e15, 1));
  const anyBatesToken = [pn && pn.text, hd && hd.left, hd && hd.center, hd && hd.right, ft && ft.left, ft && ft.center, ft && ft.right, wm && wm.text].some(usesBates);

  // image watermark (embedded once)
  let wmImage = null, wmGs = null;
  if (wm && wm.imageBytes) {
    let bytes = wm.imageBytes;
    if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
    if (!(bytes instanceof Uint8Array) || bytes.length < 8) throw new Error('The watermark image is empty or not a file.');
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50, isJpg = bytes[0] === 0xFF && bytes[1] === 0xD8;
    const mime = String(wm.mime || '').toLowerCase();
    try {
      if (isPng || (!isJpg && mime.includes('png'))) wmImage = await doc.embedPng(bytes);
      else if (isJpg || mime.includes('jp')) wmImage = await doc.embedJpg(bytes);
      else throw new Error('type');
    } catch (e) { throw new Error('The watermark image could not be read (use a PNG or JPEG file).'); }
    const a = Math.round(clampN(wm.opacity, 0, 1, 0.15) * 1000) / 1000;
    wmGs = {name: 'PEdA' + Math.round(a * 1000), ref: ctx.register(ctx.obj({Type: 'ExtGState', ca: a, CA: a}))};
  }

  const total = startAt - 1 + idx.length;
  const textOps = (node, text, o) => {
    const r = fk.ops(text, o);
    addFontRes(node, r.resources);
    return r.operators.map(op => op.toString()).join('\n') + '\n';
  };

  for (let k = 0; k < idx.length; k++) {
    await tk.step(k / idx.length, 'Decorating pages');
    const pi = idx[k], page = pages[pi], node = page.node;
    const pw = (m) => warnings.push('Page ' + (pi + 1) + ': ' + m);
    if (extra > 0) growBoxes(node, {l: extra, b: extra, r: extra, t: extra});
    const g = geometry(node, pw);
    const W = g.W, H = g.H;
    const tok = {n: startAt + k, total, file, date, time,
      bates: bt ? String(bt.prefix == null ? '' : bt.prefix).slice(0, 200) + String(batesStart + k).padStart(batesDigits, '0') + String(bt.suffix == null ? '' : bt.suffix).slice(0, 200) : ''};
    let post = 'q ' + mfmt(g.M) + ' cm\n';
    let pre = '';
    if (bg) {
      const c = parseColor(bg.color, [1, 1, 0.85]);
      pre = 'q ' + mfmt(g.M) + ' cm ' + c.map(fmt).join(' ') + ' rg 0 0 ' + fmt(W) + ' ' + fmt(H) + ' re f Q\n';
    }
    // watermark (on top, translucent)
    if (wm && wm.text != null && !wmImage) {
      const text = expand(wm.text, tok);
      if (text.trim()) {
        const st = {family: wm.family, bold: wm.bold !== false};
        let size = clampN(wm.size, 1, 1000, 64);
        const ang = num(wm.angle, 45) * Math.PI / 180, ca = Math.abs(Math.cos(ang)), sa = Math.abs(Math.sin(ang));
        let w = fk.width(text, size, st), h = size;
        const fit = Math.min(0.9 * W / (w * ca + h * sa || 1), 0.9 * H / (w * sa + h * ca || 1));
        if (fit < 1) { size *= fit; w = fk.width(text, size, st); h = size; }
        const cx = W / 2, cy = H / 2, ox = w / 2, oy = 0.35 * size, co = Math.cos(ang), si = Math.sin(ang);
        post += textOps(node, text, Object.assign({x: cx - (ox * co - oy * si), y: cy - (ox * si + oy * co), size, rotate: wm.angle == null ? 45 : num(wm.angle, 45),
          color: parseColor(wm.color, [0.5, 0.5, 0.5]), opacity: clampN(wm.opacity, 0, 1, 0.15)}, st));
      }
    }
    if (wmImage) {
      const sc = clampN(wm.scale, 0.01, 1, 0.5);
      const iw = wmImage.width || 1, ih = wmImage.height || 1;
      const s = Math.min(W * sc / iw, H * sc / ih), dw = iw * s, dh = ih * s;
      const ang = num(wm.angle, 0) * Math.PI / 180, co = Math.cos(ang), si = Math.sin(ang);
      const name = 'PEdI' + wmImage.ref.objectNumber;
      addRes(node, 'XObject', name, wmImage.ref);
      addRes(node, 'ExtGState', wmGs.name, wmGs.ref);
      // image unit square -> centered, rotated about the page center
      const Mimg = then(then([dw, 0, 0, dh, -dw / 2, -dh / 2], [co, si, -si, co, 0, 0]), [1, 0, 0, 1, W / 2, H / 2]);
      post += 'q /' + wmGs.name + ' gs ' + mfmt(Mimg) + ' cm /' + name + ' Do Q\n';
    }
    if (bd) {
      const c = parseColor(bd.color, [0, 0, 0]);
      const lw = clampN(bd.width, 0.1, 200, 2), ins = clampN(bd.inset, 0, Math.min(W, H) / 2 - 1, 18);
      if (W - 2 * ins > 0 && H - 2 * ins > 0)
        post += 'q ' + c.map(fmt).join(' ') + ' RG ' + fmt(lw) + ' w [] 0 d 0 j ' + fmt(ins) + ' ' + fmt(ins) + ' ' + fmt(W - 2 * ins) + ' ' + fmt(H - 2 * ins) + ' re S Q\n';
    }
    const place = (text, posKey, o) => {
      text = expand(text, tok);
      if (!text.trim()) return;
      const size = clampN(o.size, 1, 500, 10), margin = clampN(o.margin, 0, Math.min(W, H) / 2, 28);
      const st = {family: o.family, bold: !!o.bold, italic: !!o.italic};
      const w = fk.width(text, size, st);
      const vert = posKey[0], hor = posKey[1];
      const x = hor === 'l' ? margin : hor === 'r' ? W - margin - w : (W - w) / 2;
      const y = vert === 't' ? H - margin - 0.8 * size : margin + 0.25 * size;
      if (w > W - 2 * margin) pw('the text "' + text.slice(0, 40) + '" is wider than the page');
      post += textOps(node, text, Object.assign({x, y, size, color: parseColor(o.color, [0, 0, 0])}, st));
    };
    for (const [blk, v] of [[hd, 't'], [ft, 'b']]) {
      if (!blk) continue;
      if (blk.left != null) place(blk.left, v + 'l', blk);
      if (blk.center != null) place(blk.center, v + 'c', blk);
      if (blk.right != null) place(blk.right, v + 'r', blk);
    }
    if (pn) {
      const pos = /^[tb][lcr]$/.test(pn.pos) ? pn.pos : 'bc';
      place(pn.text == null ? '{n} / {total}' : pn.text, pos, pn);
    }
    if (bt && !anyBatesToken) place('{bates}', /^[tb][lcr]$/.test(bt.pos) ? bt.pos : 'br', bt);
    post += 'Q\n';
    wrapContents(node, pre, post);
  }
  tk.done();
  const report = {warnings};
  PE.decor.lastReport = report;
  return {report};
}

// ---- transforms for resize / margins shrink ----------------------------------------------------------------------
function transformAnnots(node, T, warnings, pi) {
  const P = L(), ctx = node.context;
  const annots = lk(ctx, node.get(P.PDFName.of('Annots')), P.PDFArray);
  if (!annots) return;
  const nums = (arr) => { const out = []; for (let i = 0; i < Math.min(arr.size(), 100000); i++) { const v = lk(ctx, arr.get(i), P.PDFNumber); out.push(v ? v.asNumber() : 0); } return out; };
  const pts = (key, d) => {
    const arr = lk(ctx, d.get(P.PDFName.of(key)), P.PDFArray); if (!arr) return;
    const v = nums(arr), out = [];
    for (let i = 0; i + 1 < v.length; i += 2) { const [x, y] = apply(T, v[i], v[i + 1]); out.push(x, y); }
    d.set(P.PDFName.of(key), ctx.obj(out.map(x => Math.round(x * 1000) / 1000)));
  };
  const seen = new Set();
  for (let i = 0; i < Math.min(annots.size(), MAX_ANNOTS); i++) {
    const d = lk(ctx, annots.get(i), P.PDFDict);
    if (!d || seen.has(d)) continue; seen.add(d);
    const r = readBox(ctx, d.get(P.PDFName.of('Rect')));
    if (r) {
      const a = apply(T, r[0], r[1]), b = apply(T, r[2], r[3]);
      setBox(d, 'Rect', [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
    }
    pts('QuadPoints', d); pts('L', d); pts('Vertices', d); pts('CL', d);
    const ink = lk(ctx, d.get(P.PDFName.of('InkList')), P.PDFArray);
    if (ink) {
      const strokes = [];
      for (let s = 0; s < Math.min(ink.size(), 10000); s++) {
        const arr = lk(ctx, ink.get(s), P.PDFArray); if (!arr) continue;
        const v = nums(arr), out = [];
        for (let j = 0; j + 1 < v.length; j += 2) { const [x, y] = apply(T, v[j], v[j + 1]); out.push(Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000); }
        strokes.push(ctx.obj(out));
      }
      d.set(P.PDFName.of('InkList'), ctx.obj(strokes));
    }
  }
  if (annots.size() > MAX_ANNOTS) warnings.push('Page ' + (pi + 1) + ': only the first ' + MAX_ANNOTS + ' annotations were moved');
}

// move destinations ([page /XYZ l t z], /FitH t, /FitV l, /FitR l b r t, /FitBH, /FitBV) that point at moved pages
function transformDests(doc, map) {
  if (!map.size) return;
  const P = L(), ctx = doc.context, N = (k) => P.PDFName.of(k);
  const done = new Set();
  let budget = 200000;
  const fixDest = (v) => {
    const arr = lk(ctx, v, P.PDFArray);
    if (!arr || done.has(arr) || arr.size() < 2) return;
    done.add(arr);
    const pg = arr.get(0);
    if (!(pg instanceof P.PDFRef)) return;
    const T = map.get(pg.toString()); if (!T) return;
    const kind = lk(ctx, arr.get(1), P.PDFName);
    const k = kind ? kind.decodeText ? kind.decodeText() : kind.asString().replace(/^\//, '') : '';
    const getN = (i) => { const x = lk(ctx, arr.get(i), P.PDFNumber); return x ? x.asNumber() : null; };
    const setN = (i, v) => arr.set(i, ctx.obj(Math.round(v * 1000) / 1000));
    if (k === 'XYZ') {
      const l = getN(2), t = getN(3);
      const [x, y] = apply(T, l == null ? 0 : l, t == null ? 0 : t);
      if (l != null && arr.size() > 2) setN(2, x);
      if (t != null && arr.size() > 3) setN(3, y);
    } else if (k === 'FitH' || k === 'FitBH') { const t = getN(2); if (t != null) setN(2, apply(T, 0, t)[1]); }
    else if (k === 'FitV' || k === 'FitBV') { const l = getN(2); if (l != null) setN(2, apply(T, l, 0)[0]); }
    else if (k === 'FitR' && arr.size() >= 6) {
      const v = [2, 3, 4, 5].map(getN);
      if (v.every(x => x != null)) {
        const a = apply(T, v[0], v[1]), b = apply(T, v[2], v[3]);
        setN(2, Math.min(a[0], b[0])); setN(3, Math.min(a[1], b[1])); setN(4, Math.max(a[0], b[0])); setN(5, Math.max(a[1], b[1]));
      }
    }
  };
  const fixHolder = (d) => {   // dict with /Dest or /A << /S /GoTo /D >> or a named-dest value << /D [...] >>
    if (!(d instanceof P.PDFDict)) { fixDest(d); return; }
    fixDest(d.get(N('Dest'))); fixDest(d.get(N('D')));
    const a = lk(ctx, d.get(N('A')), P.PDFDict);
    if (a) fixDest(a.get(N('D')));
  };
  // link annotations on every page
  for (const page of doc.getPages()) {
    const annots = lk(ctx, page.node.get(N('Annots')), P.PDFArray); if (!annots) continue;
    for (let i = 0; i < Math.min(annots.size(), MAX_ANNOTS) && budget-- > 0; i++) { const d = lk(ctx, annots.get(i), P.PDFDict); if (d) fixHolder(d); }
  }
  const cat = doc.catalog;
  // outline
  const outl = lk(ctx, cat.get(N('Outlines')), P.PDFDict);
  if (outl) {
    const stack = [outl.get(N('First'))], seen = new Set();
    while (stack.length && budget-- > 0) {
      const ref = stack.pop(); const it = lk(ctx, ref, P.PDFDict);
      if (!it || seen.has(it)) continue; seen.add(it);
      fixHolder(it);
      stack.push(it.get(N('Next')), it.get(N('First')));
    }
  }
  // named dests: /Dests dict and /Names /Dests tree
  const old = lk(ctx, cat.get(N('Dests')), P.PDFDict);
  if (old) for (const [, v] of old.entries().slice(0, 100000)) fixHolder(ctx.lookup(v));
  const names = lk(ctx, cat.get(N('Names')), P.PDFDict);
  const tree = names && lk(ctx, names.get(N('Dests')), P.PDFDict);
  if (tree) {
    const stack = [{n: tree, d: 0}], seen = new Set();
    while (stack.length && budget-- > 0) {
      const {n, d} = stack.pop(); if (seen.has(n) || d > 64) continue; seen.add(n);
      const kids = lk(ctx, n.get(N('Kids')), P.PDFArray);
      if (kids) for (let i = 0; i < Math.min(kids.size(), 10000); i++) { const k = lk(ctx, kids.get(i), P.PDFDict); if (k) stack.push({n: k, d: d + 1}); }
      const nm = lk(ctx, n.get(N('Names')), P.PDFArray);
      if (nm) for (let i = 1; i < Math.min(nm.size(), 200000); i += 2) fixHolder(ctx.lookup(nm.get(i)));
    }
  }
}

// replace a page's content by T(content) clipped to the old crop box; boxes set by caller
function transformPageContent(node, g, T) {
  const [x0, y0] = g.crop;
  wrapContents(node, '', '', mfmt(T) + ' cm ' + fmt(x0) + ' ' + fmt(y0) + ' ' + fmt(g.w) + ' ' + fmt(g.h) + ' re W n\n');
}

async function resize(doc, indices, opts) {
  assertDoc(doc, 'Resizing pages');
  opts = opts || {};
  const size = opts.size;
  if (!Array.isArray(size) || size.length < 2 || !isNum(size[0]) || !isNum(size[1]) || size[0] < 3 || size[1] < 3 || size[0] > 14400 || size[1] > 14400)
    throw new Error('The page size must be two numbers between 3 and 14400 points.');
  const fit = opts.fit === 'cover' || opts.fit === 'stretch' ? opts.fit : 'contain';
  const idx = pageList(doc, indices), pages = doc.getPages(), warnings = [], map = new Map(), tk = ticker(opts);
  for (let k = 0; k < idx.length; k++) {
    await tk.step(k / idx.length, 'Resizing pages');
    const pi = idx[k], page = pages[pi], node = page.node;
    const g = geometry(node, (m) => warnings.push('Page ' + (pi + 1) + ': ' + m));
    const Wu = g.rot % 180 ? size[1] : size[0], Hu = g.rot % 180 ? size[0] : size[1];
    let sx = Wu / g.w, sy = Hu / g.h;
    if (fit === 'contain') sx = sy = Math.min(sx, sy); else if (fit === 'cover') sx = sy = Math.max(sx, sy);
    const T = [sx, 0, 0, sy, (Wu - sx * g.w) / 2 - sx * g.crop[0], (Hu - sy * g.h) / 2 - sy * g.crop[1]];
    transformPageContent(node, g, T);
    const P = L();
    for (const key of ['TrimBox', 'BleedBox', 'ArtBox']) {
      const b = readBox(node.context, node.get(P.PDFName.of(key)));
      if (!b) continue;
      const a = apply(T, b[0], b[1]), c = apply(T, b[2], b[3]);
      setBox(node, key, [Math.max(0, a[0]), Math.max(0, a[1]), Math.min(Wu, c[0]), Math.min(Hu, c[1])]);
    }
    setBox(node, 'MediaBox', [0, 0, Wu, Hu]); setBox(node, 'CropBox', [0, 0, Wu, Hu]);
    transformAnnots(node, T, warnings, pi);
    map.set(page.ref.toString(), T);
  }
  transformDests(doc, map);
  tk.done();
  const report = {warnings}; PE.decor.lastReport = report; return {report};
}

async function margins(doc, indices, opts) {
  assertDoc(doc, 'Changing margins');
  opts = opts || {};
  const m = {t: clampN(opts.t, 0, 5000, 0), r: clampN(opts.r, 0, 5000, 0), b: clampN(opts.b, 0, 5000, 0), l: clampN(opts.l, 0, 5000, 0)};
  const mode = opts.mode === 'shrink' ? 'shrink' : 'enlarge';
  const idx = pageList(doc, indices), pages = doc.getPages(), warnings = [], map = new Map(), tk = ticker(opts);
  if (!(m.t || m.r || m.b || m.l)) return {report: (PE.decor.lastReport = {warnings: ['No margin was given; nothing changed.']})};
  for (let k = 0; k < idx.length; k++) {
    await tk.step(k / idx.length, 'Changing margins');
    const pi = idx[k], page = pages[pi], node = page.node;
    const g = geometry(node, (x) => warnings.push('Page ' + (pi + 1) + ': ' + x));
    const s = userSides(g.rot, m);
    if (mode === 'enlarge') { growBoxes(node, s); continue; }
    const aw = g.w - s.l - s.r, ah = g.h - s.b - s.t;
    if (aw < 1 || ah < 1) throw new Error('The margins are larger than page ' + (pi + 1) + '.');
    const sc = Math.min(aw / g.w, ah / g.h);
    const T = [sc, 0, 0, sc, g.crop[0] + s.l + (aw - sc * g.w) / 2 - sc * g.crop[0], g.crop[1] + s.b + (ah - sc * g.h) / 2 - sc * g.crop[1]];
    transformPageContent(node, g, T);
    transformAnnots(node, T, warnings, pi);
    map.set(page.ref.toString(), T);
  }
  transformDests(doc, map);
  tk.done();
  const report = {warnings}; PE.decor.lastReport = report; return {report};
}

// ---- imposition (nup, booklet) -----------------------------------------------------------------------------------
// form XObject of a source page in the destination document; null when the page has no usable content
function pageXObject(src, dst, copier, page, warnings, pi) {
  const P = L(), sctx = src.context, dctx = dst.context, node = page.node, N = (k) => P.PDFName.of(k);
  const g = geometry(node, (m) => warnings.push('Page ' + (pi + 1) + ': ' + m));
  const c = contentsOf(node);
  const resRaw = inherited(node, 'Resources');
  const res = resRaw !== undefined && lk(sctx, resRaw, P.PDFDict) ? copier.copy(resRaw) : dctx.obj({});
  const parts = [];
  for (const r of c.refs) {
    const b = streamBytes(sctx.lookup(r));
    if (!b) { warnings.push('Page ' + (pi + 1) + ': part of the page uses an unsupported compression and was left out'); continue; }
    parts.push(b, latin1('\n'));
  }
  let len = 0; for (const p of parts) len += p.length;
  const data = new Uint8Array(len); let o = 0; for (const p of parts) { data.set(p, o); o += p.length; }
  const xo = dctx.flateStream(data, {Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: g.crop, Resources: res});
  if (lk(sctx, node.get(N('Annots')), P.PDFArray)) warnings.push('links and annotations were dropped');
  return {ref: dctx.register(xo), g};
}
// placement matrix: page user space -> visual frame -> scaled + centered in cell (x,y,w,h)
function placeIn(g, cell) {
  const s = Math.min(cell.w / g.W, cell.h / g.H);
  return then(then(inv(g.M), [s, 0, 0, s, 0, 0]), [1, 0, 0, 1, cell.x + (cell.w - s * g.W) / 2, cell.y + (cell.h - s * g.H) / 2]);
}
function finishReport(warnings) {
  const uniq = Array.from(new Set(warnings));
  PE.decor.lastReport = {warnings: uniq};
}

async function nup(doc, opts) {
  assertDoc(doc, 'N-up');
  opts = opts || {};
  const P = L(), tk = ticker(opts), warnings = [];
  const per = [2, 4, 6, 8, 9, 16].includes(opts.perSheet) ? opts.perSheet : null;
  if (!per) throw new Error('Pages per sheet must be 2, 4, 6, 8, 9 or 16.');
  const pages = doc.getPages();
  if (!pages.length) throw new Error('The document has no pages.');
  if (pages.length > MAX_PAGES) throw new Error('The document has too many pages.');
  const g0 = geometry(pages[0].node);
  let paper = Array.isArray(opts.paper) && isNum(opts.paper[0]) && isNum(opts.paper[1]) && opts.paper[0] >= 36 && opts.paper[1] >= 36 && opts.paper[0] <= 14400 && opts.paper[1] <= 14400 ? [opts.paper[0], opts.paper[1]] : [g0.W, g0.H];
  if (paper[0] > 14400 || paper[1] > 14400) paper = [Math.min(paper[0], 14400), Math.min(paper[1], 14400)];
  const margin = clampN(opts.margin, 0, Math.min(paper[0], paper[1]) / 4, 18), gap = clampN(opts.gap, 0, Math.min(paper[0], paper[1]) / 4, 8);
  const grids = {2: [[1, 2], [2, 1]], 4: [[2, 2]], 6: [[2, 3], [3, 2]], 8: [[2, 4], [4, 2]], 9: [[3, 3]], 16: [[4, 4]]}[per];
  const short = Math.min(...paper), long = Math.max(...paper);
  const orients = opts.orientation === 'portrait' ? [[short, long]] : opts.orientation === 'landscape' ? [[long, short]] : [[short, long], [long, short]];
  let best = null;
  for (const [pw, ph] of orients) for (const [cols, rows] of grids) {
    const cw = (pw - 2 * margin - gap * (cols - 1)) / cols, ch = (ph - 2 * margin - gap * (rows - 1)) / rows;
    if (cw <= 0 || ch <= 0) continue;
    const s = Math.min(cw / g0.W, ch / g0.H);
    if (!best || s > best.s + 1e-9) best = {pw, ph, cols, rows, cw, ch, s};
  }
  if (!best) throw new Error('The margin and gap leave no room for the pages.');
  const out = await P.PDFDocument.create();
  const copier = P.PDFObjectCopier.for(doc.context, out.context);
  const order = opts.order === 'down' ? 'down' : 'across';
  for (let i = 0; i < pages.length; i += per) {
    const sheet = out.addPage([best.pw, best.ph]);
    let content = '';
    const xobjs = out.context.obj({});
    for (let j = 0; j < per && i + j < pages.length; j++) {
      await tk.step((i + j) / pages.length, 'Arranging pages');
      const col = order === 'across' ? j % best.cols : Math.floor(j / best.rows);
      const row = order === 'across' ? Math.floor(j / best.cols) : j % best.rows;
      const cell = {x: margin + col * (best.cw + gap), y: best.ph - margin - (row + 1) * best.ch - row * gap, w: best.cw, h: best.ch};
      const {ref, g} = pageXObject(doc, out, copier, pages[i + j], warnings, i + j);
      const name = 'P' + (i + j + 1);
      xobjs.set(P.PDFName.of(name), ref);
      content += 'q ' + mfmt(placeIn(g, cell)) + ' cm /' + name + ' Do Q\n';
      if (opts.border) content += 'q 0.6 G 0.5 w ' + [cell.x, cell.y, cell.w, cell.h].map(fmt).join(' ') + ' re S Q\n';
    }
    sheet.node.set(P.PDFName.of('Resources'), out.context.obj({XObject: xobjs}));
    sheet.node.set(P.PDFName.of('Contents'), out.context.register(out.context.flateStream(latin1(content))));
  }
  const bytes = await out.save();
  finishReport(warnings);
  tk.done();
  return bytes;
}

async function booklet(doc, opts) {
  assertDoc(doc, 'Booklet');
  opts = opts || {};
  const P = L(), tk = ticker(opts), warnings = [];
  const pages = doc.getPages();
  if (!pages.length) throw new Error('The document has no pages.');
  if (pages.length > MAX_PAGES) throw new Error('The document has too many pages.');
  const g0 = geometry(pages[0].node);
  let paper = Array.isArray(opts.paper) && isNum(opts.paper[0]) && isNum(opts.paper[1]) && opts.paper[0] >= 36 && opts.paper[1] >= 36 && opts.paper[0] <= 14400 && opts.paper[1] <= 14400 ? [opts.paper[0], opts.paper[1]] : [Math.min(2 * g0.W, 14400), g0.H];
  if (paper[0] < paper[1]) paper = [paper[1], paper[0]];   // two pages side by side: landscape sheet
  const margin = clampN(opts.margin, 0, paper[1] / 4, 18), gutter = clampN(opts.gutter, 0, paper[0] / 4, 18);
  const cw = (paper[0] - 2 * margin - gutter) / 2, ch = paper[1] - 2 * margin;
  if (cw <= 0 || ch <= 0) throw new Error('The margin and gutter leave no room for the pages.');
  const n = pages.length, N4 = Math.ceil(n / 4) * 4;
  if (N4 > n) warnings.push((N4 - n) + ' blank page' + (N4 - n > 1 ? 's were' : ' was') + ' added to fill the booklet');
  const out = await P.PDFDocument.create();
  const copier = P.PDFObjectCopier.for(doc.context, out.context);
  const cache = new Map();
  const sides = [];
  for (let s = 0; s < N4 / 4; s++) { sides.push([N4 - 1 - 2 * s, 2 * s]); sides.push([2 * s + 1, N4 - 2 - 2 * s]); }
  for (let k = 0; k < sides.length; k++) {
    await tk.step(k / sides.length, 'Arranging booklet');
    const sheet = out.addPage(paper.slice());
    const xobjs = out.context.obj({}); let content = '';
    sides[k].forEach((pi, j) => {
      if (pi >= n) return;
      let e = cache.get(pi);
      if (!e) { e = pageXObject(doc, out, copier, pages[pi], warnings, pi); cache.set(pi, e); }
      const cell = {x: margin + j * (cw + gutter), y: margin, w: cw, h: ch};
      const name = 'P' + (pi + 1);
      xobjs.set(P.PDFName.of(name), e.ref);
      content += 'q ' + mfmt(placeIn(e.g, cell)) + ' cm /' + name + ' Do Q\n';
    });
    sheet.node.set(P.PDFName.of('Resources'), out.context.obj({XObject: xobjs}));
    sheet.node.set(P.PDFName.of('Contents'), out.context.register(out.context.flateStream(latin1(content))));
  }
  const bytes = await out.save();
  finishReport(warnings);
  tk.done();
  return bytes;
}

async function interleave(fronts, backs, opts) {
  assertDoc(fronts, 'Interleaving (fronts)'); assertDoc(backs, 'Interleaving (backs)');
  opts = opts || {};
  const P = L(), tk = ticker(opts), warnings = [];
  const rev = opts.reverseBacks !== false;
  const nf = fronts.getPageCount(), nb = backs.getPageCount();
  if (nf + nb > MAX_PAGES) throw new Error('Too many pages.');
  if (!nf && !nb) throw new Error('Both documents are empty.');
  if (nf !== nb) warnings.push('The documents have different page counts (' + nf + ' and ' + nb + '); the extra pages were added at the end');
  const out = await P.PDFDocument.create();
  const fp = fronts.getPages(), bp = backs.getPages();
  const cf = P.PDFObjectCopier.for(fronts.context, out.context), cb = P.PDFObjectCopier.for(backs.context, out.context);
  // copy page refs through one copier per source, so links between pages of a source land on the copied pages
  const copyPage = (copier, page) => {
    const ref = copier.copy(page.ref);
    const node = out.context.lookup(ref);
    if (!(node instanceof P.PDFPageLeaf)) throw new Error('A page could not be copied.');
    return P.PDFPage.of(node, ref, out);
  };
  const seq = [];
  const backAt = (i) => bp[rev ? nb - 1 - i : i];
  for (let i = 0; i < Math.max(nf, nb); i++) {
    if (i < nf) seq.push([cf, fp[i]]);
    if (i < nb) seq.push([cb, backAt(i)]);
  }
  for (let k = 0; k < seq.length; k++) {
    await tk.step(k / seq.length, 'Interleaving pages');
    out.addPage(copyPage(seq[k][0], seq[k][1]));
  }
  // links to pages that were not copied (should not happen) or form widgets without a form: report only
  const bytes = await out.save();
  finishReport(warnings);
  tk.done();
  return bytes;
}

PE.decor = {apply: applyDecor, resize, margins, nup, booklet, interleave, lastReport: {warnings: []},
  _geometry: (page) => { const g = geometry(page.node || page); return {crop: g.crop, rotate: g.rot, width: g.W, height: g.H}; }};
})();
