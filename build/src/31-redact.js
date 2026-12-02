/* 31-redact.js — true redaction (content removal, not just covering) + metadata scrub. Needs 30-cs.js.
 *
 * PE.redact.apply(pdfDoc, pageIndex, rects, opts) -> Promise<report>
 *   rects: [[x0,y0,x1,y1], ...] in the page's PDF user space (same space as PE.cs.glyphs bboxes: raw content-stream
 *          coordinates, MediaBox origin NOT subtracted, /Rotate NOT applied).
 *   opts: {fill:[r,g,b] (0..1, default black) | null (no box drawn; erased image pixels become white),
 *          overlapThreshold:0.5, removeImages:'pixels'|'whole'|'none' (none: images untouched), removeVectors:'inside'|'none', annotations:true, onProgress}
 *   What is removed (page content and every Form XObject drawn by it, recursively):
 *    - text: each glyph whose box overlaps the rects by >= overlapThreshold of its own area is deleted from the
 *      content stream; Tj/'/" become TJ with numeric adjustments so every other glyph keeps its exact position.
 *      Forms that change are cloned (copy-on-write) and registered in this page's own copy of /Resources under a new
 *      name, so other pages sharing the form are untouched.
 *    - marked content: /ActualText /Alt /E of every BDC that encloses a removed glyph / edited image / removed path
 *      (inline property lists and named /Properties, the latter cloned); the structure element reached through
 *      /StructParents + ParentTree + MCID (page content only) also loses /ActualText /Alt /E. Other structure-tree
 *      text is left alone (use scrubDocument({structAlt:true}) to clear all of it).
 *    - images (XObject and inline) overlapping the rects: 'pixels' = covered pixels painted with the fill colour
 *      (white when fill is null) and the SMask made opaque there; result stored as a NEW image used only by the
 *      overlapping draws on this page (JPEG for DCT sources, Flate otherwise). Not decodable (CMYK, Indexed,
 *      Separation/DeviceN, JPX, JBIG2, CCITT, 1/2/4/16-bit, image masks, non-default /Decode, /Mask colour key):
 *      the overlapping draws are removed and reported. 'whole' = overlapping draws removed.
 *    - vectors ('inside'): painted paths whose bbox (incl. stroke width) lies entirely inside a rect; clipping paths kept.
 *    - annotations whose /Rect overlaps a rect (links included, plus their popups); widgets also drop their field
 *      from AcroForm /Fields (or the parent's /Kids) when it has no other widget; OBJR entries in the structure tree.
 *    - the page's /Thumb and /PieceInfo. Old content streams, images, forms, property lists, annotations that are no
 *      longer referenced anywhere in the document are deleted from pdfDoc.context (and stale object/xref streams).
 *   Fill rectangles are drawn on top in the default user space.
 *   report: {glyphsRemoved, removedText:[strings], imagesEdited, imagesRemoved, vectorsRemoved, annotsRemoved,
 *            fieldsRemoved:[names], markedContentCleaned, structElemsCleaned, objectsDeleted, warnings:[]}
 *   Not removed: text drawn as vector outlines that is only partly inside (paths must be fully inside), glyph shapes
 *   inside Type3 CharProcs (the glyph draw is removed, the shared CharProc stays), text inside tiling patterns,
 *   annotation appearance streams of annotations that are kept, text in non-overlapping annotations/bookmarks.
 *
 * PE.redact.scrubDocument(pdfDoc, {info:true, xmp:true, attachments:true, javascript:true, thumbnails:true,
 *   pieceInfo:true, structAlt:false}) -> report {infoKeysRemoved, xmpStreamsRemoved, attachmentsRemoved,
 *   javascriptRemoved, thumbnailsRemoved, pieceInfoRemoved, structAltRemoved, objectsDeleted}
 *   Save afterwards with pdfDoc.save({updateMetadata:false}) or pdf-lib writes Producer/ModDate again.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const P = () => window.PDFLib;
const X = () => PE.cs._;
const {Name, Str, Dict} = PE.cs;
const N = (k) => P().PDFName.of(k);

function normRects(rects) {
  if (!Array.isArray(rects)) throw new Error('Redaction areas must be a list of rectangles.');
  const out = [];
  for (const r of rects.slice(0, 10000)) {
    if (!Array.isArray(r) || r.length < 4 || !r.slice(0, 4).every(v => typeof v === 'number' && isFinite(v))) throw new Error('Each redaction area must be [x0, y0, x1, y1] with numbers.');
    out.push([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]);
  }
  return out;
}
const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const touches = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const inside = (a, r) => a[0] >= r[0] - 0.01 && a[1] >= r[1] - 0.01 && a[2] <= r[2] + 0.01 && a[3] <= r[3] + 0.01;

/* ---------------------------------------------------------------- images */
function csInfo(doc, cs, resources, depth) {
  const L = P(), x = X(); cs = x.lk(doc, cs); depth = depth || 0;
  if (depth > 4 || !cs) return {n: 0, why: 'missing colour space'};
  if (cs instanceof L.PDFName || cs instanceof Name) {
    const n = cs instanceof Name ? cs.v : cs.decodeText();
    if (n === 'DeviceGray' || n === 'G' || n === 'CalGray') return {n: 1};
    if (n === 'DeviceRGB' || n === 'RGB' || n === 'CalRGB') return {n: 3};
    if (n === 'DeviceCMYK' || n === 'CMYK') return {n: 0, why: 'CMYK'};
    if (n === 'Indexed' || n === 'I') return {n: 0, why: 'Indexed'};
    const sub = resources && x.dget(doc, resources, 'ColorSpace');
    if (sub instanceof L.PDFDict) return csInfo(doc, sub.get(N(n)), resources, depth + 1);
    return {n: 0, why: 'colour space ' + n};
  }
  if (cs instanceof L.PDFArray && cs.size()) {
    const k = x.nm(x.lk(doc, cs.get(0)));
    if (k === 'ICCBased') { const s = x.lk(doc, cs.get(1)); const n = s instanceof L.PDFStream ? x.num(x.dget(doc, s.dict, 'N')) : 0; if (n === 1 || n === 3) return {n}; return {n: 0, why: 'ICC N=' + n}; }
    if (k === 'CalGray') return {n: 1}; if (k === 'CalRGB') return {n: 3};
    return {n: 0, why: k || 'colour space'};
  }
  return {n: 0, why: 'colour space'};
}
function unpredict(data, w, nc, bpc, pred) {
  if (!pred || pred < 2) return data;
  const bpp = Math.max(1, Math.ceil(nc * bpc / 8)), row = Math.ceil(w * nc * bpc / 8);
  if (pred === 2) { if (bpc !== 8) return null; const out = data.slice(); for (let r = 0; r * row < out.length; r++) for (let i = r * row + bpp; i < Math.min((r + 1) * row, out.length); i++) out[i] = (out[i] + out[i - bpp]) & 255; return out; }
  const rows = Math.floor(data.length / (row + 1)); const out = new Uint8Array(rows * row); const prev = new Uint8Array(row);
  for (let r = 0; r < rows; r++) {
    const t = data[r * (row + 1)], src = r * (row + 1) + 1, dst = r * row;
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? out[dst + i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0; let v = data[src + i];
      if (t === 1) v += a; else if (t === 2) v += b; else if (t === 3) v += (a + b) >> 1;
      else if (t === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      out[dst + i] = v & 255;
    }
    prev.set(out.subarray(dst, dst + row));
  }
  return out;
}
async function decodeJpeg(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes], {type: 'image/jpeg'}), {colorSpaceConversion: 'none', premultiplyAlpha: 'none'});
  const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  const id = g.getImageData(0, 0, bmp.width, bmp.height); bmp.close && bmp.close();
  return {w: id.width, h: id.height, rgba: id.data};
}
async function encodeJpeg(rgba, w, h, q) {
  const c = new OffscreenCanvas(w, h); const g = c.getContext('2d');
  g.putImageData(new ImageData(rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length), w, h), 0, 0);
  const b = await c.convertToBlob({type: 'image/jpeg', quality: q}); return new Uint8Array(await b.arrayBuffer());
}
// decode filters of a stream-like {dict(PDFDict), contents}; returns {bytes, last:'DCTDecode'|null} or {why}
async function decodeFilters(doc, dict, contents, transform, filters, parms, cap) {
  const L = P(), x = X();
  const imgIdx = filters.findIndex(f => x.IMG_FILTERS.test(f));
  if (imgIdx >= 0 && imgIdx !== filters.length - 1) return {why: 'filter chain'};
  const last = imgIdx >= 0 ? filters[imgIdx] : null;
  if (last && !/^(DCTDecode|DCT)$/.test(last)) return {why: last};
  const pre = last ? filters.slice(0, -1) : filters;
  let bytes;
  if (pre.length === 1 && /^(FlateDecode|Fl)$/.test(pre[0]) && !transform) { try { bytes = await x.inflate(contents, cap); } catch (e) { bytes = null; } }
  if (!bytes) {
    if (!pre.length) bytes = contents;
    else {
      const full = {AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', Fl: 'FlateDecode', RL: 'RunLengthDecode'};
      const d = doc.context.obj({Filter: pre.map(f => full[f] || f)});
      try { bytes = x.decodeStream(L.PDFRawStream.of(d, contents, transform), cap); } catch (e) { return {why: 'undecodable data'}; }
    }
  }
  const pp = parms instanceof L.PDFDict ? parms : (parms instanceof L.PDFArray ? x.lk(doc, parms.get(pre.length - 1)) : null);
  return {bytes, last, predictor: pp instanceof L.PDFDict ? {p: x.num(x.dget(doc, pp, 'Predictor'), 1), colors: x.num(x.dget(doc, pp, 'Colors'), 1), bpc: x.num(x.dget(doc, pp, 'BitsPerComponent'), 8), cols: x.num(x.dget(doc, pp, 'Columns'), 1)} : null};
}
// -> {w,h,nc,kind:'dct'|'raw', px (nc channels) | rgba (dct)} or {why}
async function decodeImageXObject(doc, xo, resources) {
  const L = P(), x = X(); const d = xo.dict;
  const w = x.num(x.dget(doc, d, 'Width')), h = x.num(x.dget(doc, d, 'Height'));
  if (!(w > 0 && h > 0 && w * h <= 64e6)) return {why: 'image size'};
  if (x.dget(doc, d, 'ImageMask') instanceof L.PDFBool && x.dget(doc, d, 'ImageMask').asBoolean()) return {why: 'image mask'};
  const bpc = x.num(x.dget(doc, d, 'BitsPerComponent'), 8);
  const filters = x.filtersOf(doc, d);
  const ci = csInfo(doc, d.get(N('ColorSpace')), resources);
  if (!ci.n) return {why: ci.why};
  const dec = x.arrNums(doc, d.get(N('Decode')));
  if (dec && dec.some((v, i) => v !== (i % 2))) return {why: 'Decode array'};
  if (x.lk(doc, d.get(N('Mask'))) instanceof L.PDFArray) return {why: 'colour-key mask'};
  if (!(xo instanceof L.PDFRawStream)) return {why: 'stream type'};
  const r = await decodeFilters(doc, d, xo.contents, xo.transform, filters, x.lk(doc, d.get(N('DecodeParms'))), w * h * 4 + 1e6);
  if (r.why) return r;
  if (r.last) { const j = await decodeJpeg(r.bytes).catch(() => null); if (!j) return {why: 'JPEG decode'}; if (j.w !== w || j.h !== h) return {why: 'JPEG size mismatch'}; return {w: j.w, h: j.h, nc: ci.n, kind: 'dct', rgba: j.rgba}; }
  if (bpc !== 8) return {why: bpc + '-bit samples'};
  let px = r.bytes;
  if (r.predictor && r.predictor.p >= 2) { px = unpredict(px, r.predictor.cols, r.predictor.colors, r.predictor.bpc, r.predictor.p); if (!px) return {why: 'predictor'}; }
  if (px.length < w * h * ci.n) return {why: 'truncated data'};
  return {w, h, nc: ci.n, kind: 'raw', px: px.subarray(0, w * h * ci.n)};
}
function coverMask(ctm, w, h, rects) {
  const x = X(); const iv = x.inv(ctm); if (!iv) return null;
  const mask = new Uint8Array(w * h); let any = 0;
  const ex = (Math.abs(ctm[0]) / w + Math.abs(ctm[2]) / h) / 2, ey = (Math.abs(ctm[1]) / w + Math.abs(ctm[3]) / h) / 2;
  for (const r of rects) {
    const R = [r[0] - ex, r[1] - ey, r[2] + ex, r[3] + ey];
    const pts = [[R[0], R[1]], [R[2], R[1]], [R[2], R[3]], [R[0], R[3]]].map(p => x.ap(iv, p[0], p[1]));
    const u0 = Math.min(...pts.map(p => p[0])), u1 = Math.max(...pts.map(p => p[0])), v0 = Math.min(...pts.map(p => p[1])), v1 = Math.max(...pts.map(p => p[1]));
    const i0 = Math.max(0, Math.floor(u0 * w) - 1), i1 = Math.min(w - 1, Math.ceil(u1 * w) + 1);
    const j0 = Math.max(0, Math.floor((1 - v1) * h) - 1), j1 = Math.min(h - 1, Math.ceil((1 - v0) * h) + 1);
    for (let j = j0; j <= j1; j++) { const v = 1 - (j + 0.5) / h; for (let i = i0; i <= i1; i++) { const u = (i + 0.5) / w; const X0 = ctm[0] * u + ctm[2] * v + ctm[4], Y0 = ctm[1] * u + ctm[3] * v + ctm[5]; if (X0 >= R[0] && X0 <= R[2] && Y0 >= R[1] && Y0 <= R[3]) { mask[j * w + i] = 1; any = 1; } } }
  }
  return any ? mask : null;
}
const orMask = (a, b) => { if (!a) return b; if (!b) return a; for (let i = 0; i < a.length; i++) a[i] |= b[i]; return a; };

/* ---------------------------------------------------------------- resources copy-on-write */
function ensureRes(doc, sc) {
  if (sc.newRes) return sc.newRes;
  const L = P(); const d = L.PDFDict.withContext(doc.context);
  if (sc.resources) for (const [k, v] of sc.resources.entries()) d.set(k, v);
  sc.newRes = d; sc._sub = {}; return d;
}
function subRes(doc, sc, cat) {
  const res = ensureRes(doc, sc); if (sc._sub[cat]) return sc._sub[cat];
  const L = P(); const old = X().lk(doc, res.get(N(cat))); const d = L.PDFDict.withContext(doc.context);
  if (old instanceof L.PDFDict) for (const [k, v] of old.entries()) d.set(k, v);
  res.set(N(cat), d); sc._sub[cat] = d; return d;
}
function uniq(dict, prefix) { for (let i = 0; i < 100000; i++) if (!dict.has(N(prefix + i))) return prefix + i; return prefix + Date.now(); }
const edit = (sc) => sc.edit || (sc.edit = {repl: new Map(), dirty: false});
const markReplaced = (sc, cat, name) => { if (!name) return; sc._replaced = sc._replaced || {}; (sc._replaced[cat] = sc._replaced[cat] || new Set()).add(name); };
// drop resource entries we replaced and that the final ops no longer use (so the old objects become unreferenced)
function prune(doc, sc, out) {
  if (!sc._replaced) return;
  for (const cat of ['XObject', 'Properties']) {
    const set = sc._replaced[cat]; if (!set || !set.size) continue;
    const used = new Set();
    for (const o of out) { if (cat === 'XObject' && o.op === 'Do' && o.args[0] instanceof Name) used.add(o.args[0].v); if (cat === 'Properties' && (o.op === 'BDC' || o.op === 'DP') && o.args[1] instanceof Name) used.add(o.args[1].v); }
    const sub = subRes(doc, sc, cat); for (const n of set) if (!used.has(n)) sub.delete(N(n));
  }
}

/* ---------------------------------------------------------------- number tree / struct */
function ntGet(doc, node, key, depth) {
  const L = P(), x = X(); node = x.lk(doc, node); if (!(node instanceof L.PDFDict) || (depth || 0) > 32) return undefined;
  const nums = x.lk(doc, node.get(N('Nums')));
  if (nums instanceof L.PDFArray) for (let i = 0; i + 1 < nums.size() && i < 2e5; i += 2) if (x.num(x.lk(doc, nums.get(i))) === key) return nums.get(i + 1);
  const kids = x.lk(doc, node.get(N('Kids')));
  if (kids instanceof L.PDFArray) for (let i = 0; i < kids.size() && i < 1e4; i++) {
    const k = x.lk(doc, kids.get(i)); if (!(k instanceof L.PDFDict)) continue;
    const lim = x.arrNums(doc, k.get(N('Limits'))); if (lim && (key < lim[0] || key > lim[1])) continue;
    const r = ntGet(doc, k, key, (depth || 0) + 1); if (r !== undefined) return r;
  }
  return undefined;
}
function stripAlt(dict) { let n = 0; for (const k of ['ActualText', 'Alt', 'E']) if (dict.has(N(k))) { dict.delete(N(k)); n++; } return n; }

/* ---------------------------------------------------------------- inline images */
function iiInfo(doc, op, resources) {
  const x = X(); const d = op.args[0]; const g = (k) => x.iiGet(d, k);
  const w = g('Width'), h = g('Height'), bpc = g('BitsPerComponent');
  let F = g('Filter'); F = F instanceof Name ? [F.v] : (Array.isArray(F) ? F.filter(f => f instanceof Name).map(f => f.v) : []);
  if (g('ImageMask') === true) return {why: 'image mask'};
  const ci = csInfo(doc, g('ColorSpace'), resources);
  if (!ci.n) return {why: ci.why};
  if (!(w > 0 && h > 0 && w * h < 16e6)) return {why: 'image size'};
  const dec = g('Decode'); if (Array.isArray(dec) && dec.some((v, i) => v !== (i % 2))) return {why: 'Decode array'};
  return {w, h, bpc, F, n: ci.n, dp: g('DecodeParms')};
}
async function editInline(doc, sc, ev, rects, fillB, report) {
  const x = X(); const info = iiInfo(doc, ev.op, sc.resources);
  const mask0 = info.w ? coverMask(ev.ctm, info.w, info.h, rects) : null;
  if (info.why) return {remove: true, why: info.why};
  if (!mask0) return null;
  const r = await decodeFilters(doc, null, ev.op.data, null, info.F, null, info.w * info.h * 4 + 1e6);
  if (r.why) return {remove: true, why: r.why};
  let w = info.w, h = info.h, rgba = null, px = null, nc = info.n;
  if (r.last) { const j = await decodeJpeg(r.bytes).catch(() => null); if (!j) return {remove: true, why: 'JPEG decode'}; w = j.w; h = j.h; rgba = j.rgba; }
  else {
    if (info.bpc !== 8) return {remove: true, why: info.bpc + '-bit samples'};
    px = r.bytes;
    const dp = info.dp instanceof Dict ? info.dp : null;
    if (dp && typeof dp.get('Predictor') === 'number' && dp.get('Predictor') >= 2) { px = unpredict(px, dp.get('Columns') || w, dp.get('Colors') || 1, dp.get('BitsPerComponent') || 8, dp.get('Predictor')); if (!px) return {remove: true, why: 'predictor'}; }
    if (px.length < w * h * nc) return {remove: true, why: 'truncated data'};
    px = px.slice(0, w * h * nc);
  }
  const mask = (w === info.w && h === info.h) ? mask0 : coverMask(ev.ctm, w, h, rects);
  if (!mask) return null;
  let data, dict;
  const hex = (b) => { const s = new Uint8Array(b.length * 2 + 1); const H = '0123456789abcdef'; for (let i = 0; i < b.length; i++) { s[2 * i] = H.charCodeAt(b[i] >> 4); s[2 * i + 1] = H.charCodeAt(b[i] & 15); } s[s.length - 1] = 62; return s; };
  if (rgba) {
    for (let i = 0; i < w * h; i++) if (mask[i]) { rgba[4 * i] = fillB[0]; rgba[4 * i + 1] = fillB[1]; rgba[4 * i + 2] = fillB[2]; rgba[4 * i + 3] = 255; }
    data = hex(await encodeJpeg(rgba, w, h, 0.92));
    dict = new Dict([['W', w], ['H', h], ['BPC', 8], ['CS', new Name('RGB')], ['F', [new Name('AHx'), new Name('DCT')]]]);
  } else {
    const gray = Math.round(0.299 * fillB[0] + 0.587 * fillB[1] + 0.114 * fillB[2]);
    for (let i = 0; i < w * h; i++) if (mask[i]) { if (nc === 1) px[i] = gray; else { px[3 * i] = fillB[0]; px[3 * i + 1] = fillB[1]; px[3 * i + 2] = fillB[2]; } }
    data = hex(px);
    const csv = x.iiGet(ev.op.args[0], 'ColorSpace');
    dict = new Dict([['W', w], ['H', h], ['BPC', 8], ['CS', csv], ['F', new Name('AHx')]]);
  }
  report.imagesEdited++;
  return {op: {op: 'BI', args: [dict], data}};
}

/* ---------------------------------------------------------------- main */
async function apply(doc, pageIndex, rects, opts) {
  const L = P(), x = X(), ctx = doc.context;
  opts = Object.assign({fill: [0, 0, 0], overlapThreshold: 0.5, removeImages: 'pixels', removeVectors: 'inside', annotations: true}, opts || {});
  rects = normRects(rects);
  const prog = (f, l) => { try { opts.onProgress && opts.onProgress(f, l); } catch (e) { /* ignore */ } };
  const thr = Math.min(1, Math.max(0.01, +opts.overlapThreshold || 0.5));
  let fill = opts.fill === null ? null : (Array.isArray(opts.fill) && opts.fill.length >= 3 ? opts.fill.slice(0, 3).map(Number) : [0, 0, 0]);
  if (fill && fill.some(v => v > 1)) fill = fill.map(v => v / 255);
  if (fill) fill = fill.map(v => Math.min(1, Math.max(0, isFinite(v) ? v : 0)));
  const fillB = (fill || [1, 1, 1]).map(v => Math.round(v * 255));
  const report = {glyphsRemoved: 0, removedText: [], imagesEdited: 0, imagesRemoved: 0, vectorsRemoved: 0, annotsRemoved: 0, fieldsRemoved: [], markedContentCleaned: 0, structElemsCleaned: 0, objectsDeleted: 0, warnings: []};
  const warn = (m) => { if (!report.warnings.includes(m) && report.warnings.length < 50) report.warnings.push(m); };
  const page = x.getPage(doc, pageIndex);
  const candidates = [];
  prog(0.05, 'Reading page');

  // 1. interpret
  const textOps = new Map(); // sc -> Map(opIndex -> {glyphs: Map(gi -> rec)})
  const images = [], inlines = [], paths = []; const touchedMC = new Set();
  const it = new x.Interp(doc, {
    glyph: (g) => {
      let m = textOps.get(g.sc); if (!m) { m = new Map(); textOps.set(g.sc, m); }
      let o = m.get(g.opIndex); if (!o) { o = new Map(); m.set(g.opIndex, o); }
      let rec = o.get(g.glyphIndex);
      if (!rec) { rec = {gi: g.glyphIndex, elem: g.elem, b0: g.b0, b1: g.b1, adv: g.adv, tfs: g.tfs, u: g.u, remove: false}; o.set(g.glyphIndex, rec); }
      if (rec.remove || !rects.length) return;
      const b = g.box; const A = (b[2] - b[0]) * (b[3] - b[1]);
      let hit = false;
      if (!(A > 1e-9)) { const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; hit = rects.some(r => cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3]); }
      else { let ov = 0; for (const r of rects) ov += inter(b, r); hit = Math.min(ov, A) >= thr * A - 1e-9; }
      if (hit) { rec.remove = true; if (g.mcs) g.mcs.forEach(mc => touchedMC.add(mc)); }
    },
    image: (e) => images.push(e),
    inlineImage: (e) => inlines.push(e),
    path: (e) => paths.push(e),
  }, {forms: true});
  const root = await it.page(pageIndex);
  it.warnings.forEach(warn);
  try { for (const sc of it.streams.values()) { const pd = sc.resources && x.dget(doc, sc.resources, 'Pattern'); if (pd instanceof L.PDFDict && pd.values().some(v => { const o = x.lk(doc, v); return o instanceof L.PDFStream && x.num(x.dget(doc, o.dict, 'PatternType')) === 1; })) warn('This page uses tiling patterns; content inside pattern cells was not inspected or redacted.'); } } catch (e) { /* ignore */ }
  prog(0.3, 'Removing text');

  // 2. text rewrite
  for (const [sc, m] of textOps) {
    for (const [opIndex, glyphs] of m) {
      const recs = Array.from(glyphs.values()); if (!recs.some(r => r.remove)) continue;
      const o = sc.ops[opIndex]; const a = o.args;
      const elems = o.op === 'TJ' ? a[a.length - 1] : [o.op === '"' ? a[2] : a[a.length - 1]];
      const byElem = new Map(); for (const r of recs) { let l = byElem.get(r.elem); if (!l) byElem.set(r.elem, l = []); l.push(r); }
      const arr = []; let pend = 0, run = '';
      const flushRun = () => { if (run) { report.removedText.push(run); run = ''; } };
      const pushNum = () => { if (Math.abs(pend) > 1e-6) arr.push(Math.round(pend * 1000) / 1000); pend = 0; };
      for (let ei = 0; ei < elems.length; ei++) {
        const e = elems[ei];
        if (typeof e === 'number') { pend += e; continue; }
        if (!(e instanceof Str)) continue;
        const rs = (byElem.get(ei) || []).sort((p, q) => p.gi - q.gi);
        let chunk = [];
        const flushChunk = () => { if (chunk.length) { pushNum(); let len = 0; for (const c of chunk) len += c.length; const b = new Uint8Array(len); let k = 0; for (const c of chunk) { b.set(c, k); k += c.length; } arr.push(new Str(b, e.hex)); chunk = []; } };
        if (!rs.length) { pushNum(); arr.push(e); continue; }
        for (const r of rs) {
          if (r.remove) {
            flushChunk(); report.glyphsRemoved++; run += r.u;
            if (r.tfs) pend += -r.adv * 1000 / r.tfs; else warn('A removed glyph had font size 0; following text on that line may shift.');
          } else { flushRun(); chunk.push(e.bytes.subarray(r.b0, r.b1)); }
        }
        flushChunk();
      }
      flushRun(); pushNum();
      const newOps = [];
      if (o.op === "'") newOps.push({op: 'T*', args: []});
      if (o.op === '"') { newOps.push({op: 'Tw', args: [a[0]]}, {op: 'Tc', args: [a[1]]}, {op: 'T*', args: []}); }
      newOps.push({op: 'TJ', args: [arr]});
      const ed = edit(sc); ed.repl.set(opIndex, newOps); ed.dirty = true;
    }
  }
  prog(0.45, 'Images');

  // 3. images (XObjects)
  const byScImg = new Map();
  for (const e of (opts.removeImages === 'none' ? [] : images)) {
    const ub = x.boxOf(e.ctm, 0, 0, 1, 1);
    if (!rects.some(r => inter(ub, r) > 0)) continue;
    const k = e.sc.key + '|' + (e.ref instanceof L.PDFRef ? e.ref.toString() : e.name);
    let g = byScImg.get(k); if (!g) byScImg.set(k, g = {sc: e.sc, name: e.name, ref: e.ref, xobj: e.xobj, uses: []});
    g.uses.push(e);
  }
  for (const g of byScImg.values()) {
    const ed = edit(g.sc);
    const removeUses = (uses, why) => { markReplaced(g.sc, 'XObject', g.name); if (g.ref instanceof L.PDFRef) candidates.push(g.ref); for (const u of uses) { ed.repl.set(u.opIndex, []); if (u.mcs) u.mcs.forEach(mc => touchedMC.add(mc)); } ed.dirty = true; report.imagesRemoved++; if (why) warn('An image (' + why + ') could not be edited, so it was removed from this page where it overlapped the redaction.'); };
    if (opts.removeImages === 'whole') { removeUses(g.uses); continue; }
    const dimg = await decodeImageXObject(doc, g.xobj, g.sc.resources).catch(e => ({why: 'decode error'}));
    if (dimg.why) { removeUses(g.uses, dimg.why); continue; }
    let mask = null; const hits = [];
    for (const u of g.uses) { const m = coverMask(u.ctm, dimg.w, dimg.h, rects); if (m) { mask = orMask(mask, m); hits.push(u); } }
    if (!mask) continue;
    // smask
    const L2 = L; const smRef = g.xobj.dict.get(N('SMask')); const sm = x.lk(doc, smRef);
    let newSm = null;
    if (sm instanceof L2.PDFStream) {
      const ds = await decodeImageXObject(doc, sm, g.sc.resources).catch(() => ({why: 'decode error'}));
      if (ds.why || ds.nc !== 1) { removeUses(hits, 'soft mask ' + (ds.why || '')); continue; }
      let smask = null; for (const u of hits) smask = orMask(smask, coverMask(u.ctm, ds.w, ds.h, rects));
      let a = ds.kind === 'dct' ? (() => { const o = new Uint8Array(ds.w * ds.h); for (let i = 0; i < o.length; i++) o[i] = ds.rgba[4 * i]; return o; })() : ds.px.slice();
      if (smask) for (let i = 0; i < a.length; i++) if (smask[i]) a[i] = 255;
      const sd = sm.dict.clone(ctx); for (const k of ['Filter', 'DecodeParms', 'Length', 'Decode']) sd.delete(N(k));
      sd.set(N('Filter'), N('FlateDecode')); sd.set(N('Width'), L.PDFNumber.of(ds.w)); sd.set(N('Height'), L.PDFNumber.of(ds.h)); sd.set(N('BitsPerComponent'), L.PDFNumber.of(8)); sd.set(N('ColorSpace'), N('DeviceGray'));
      newSm = ctx.register(L.PDFRawStream.of(sd, await x.deflate(a)));
    }
    const nd = g.xobj.dict.clone(ctx); for (const k of ['Filter', 'DecodeParms', 'Length', 'Decode']) nd.delete(N(k));
    let bytes;
    if (dimg.kind === 'dct') {
      for (let i = 0; i < dimg.w * dimg.h; i++) if (mask[i]) { dimg.rgba[4 * i] = fillB[0]; dimg.rgba[4 * i + 1] = fillB[1]; dimg.rgba[4 * i + 2] = fillB[2]; }
      bytes = await encodeJpeg(dimg.rgba, dimg.w, dimg.h, 0.92); nd.set(N('Filter'), N('DCTDecode'));
      if (dimg.nc !== 3) nd.set(N('ColorSpace'), N('DeviceRGB'));
    } else {
      const px = dimg.px.slice(); const gray = Math.round(0.299 * fillB[0] + 0.587 * fillB[1] + 0.114 * fillB[2]);
      for (let i = 0; i < dimg.w * dimg.h; i++) if (mask[i]) { if (dimg.nc === 1) px[i] = gray; else { px[3 * i] = fillB[0]; px[3 * i + 1] = fillB[1]; px[3 * i + 2] = fillB[2]; } }
      bytes = await x.deflate(px); nd.set(N('Filter'), N('FlateDecode'));
    }
    nd.set(N('Width'), L.PDFNumber.of(dimg.w)); nd.set(N('Height'), L.PDFNumber.of(dimg.h)); nd.set(N('BitsPerComponent'), L.PDFNumber.of(8));
    if (newSm) nd.set(N('SMask'), newSm);
    const newRef = ctx.register(L.PDFRawStream.of(nd, bytes));
    const xo = subRes(doc, g.sc, 'XObject'); const nn = uniq(xo, 'RdIm'); xo.set(N(nn), newRef);
    markReplaced(g.sc, 'XObject', g.name);
    for (const u of hits) { ed.repl.set(u.opIndex, [{op: 'Do', args: [new Name(nn)]}]); if (u.mcs) u.mcs.forEach(mc => touchedMC.add(mc)); }
    ed.dirty = true; report.imagesEdited++;
    if (g.ref instanceof L.PDFRef) candidates.push(g.ref); if (smRef instanceof L.PDFRef) candidates.push(smRef);
  }
  // inline images
  for (const e of (opts.removeImages === 'none' ? [] : inlines)) {
    const info = iiInfo(doc, e.op, e.sc.resources);
    const ub = x.boxOf(e.ctm, 0, 0, 1, 1);
    if (!rects.some(r => inter(ub, r) > 0)) continue;
    const ed = edit(e.sc);
    if (opts.removeImages === 'whole') { ed.repl.set(e.opIndex, []); ed.dirty = true; report.imagesRemoved++; continue; }
    const r = await editInline(doc, e.sc, e, rects, fillB, report).catch(() => ({remove: true, why: 'decode error'}));
    if (!r) continue;
    if (r.remove) { ed.repl.set(e.opIndex, []); ed.dirty = true; report.imagesRemoved++; warn('An inline image (' + (r.why || info.why) + ') could not be edited, so it was removed.'); }
    else { ed.repl.set(e.opIndex, [r.op]); ed.dirty = true; }
    if (e.mcs) e.mcs.forEach(mc => touchedMC.add(mc));
  }
  // 4. vectors
  if (opts.removeVectors === 'inside') {
    for (const p of paths) {
      if (p.clip || p.op === 'n') continue;
      if (!rects.some(r => inside(p.bbox, r))) continue;
      const ed = edit(p.sc); for (const i of p.ops) ed.repl.set(i, []); ed.repl.set(p.paint, []); ed.dirty = true; report.vectorsRemoved++;
      if (p.mcs) p.mcs.forEach(mc => touchedMC.add(mc));
    }
  }
  prog(0.6, 'Marked content');

  // 5. marked content
  const mcids = [];
  for (const mc of touchedMC) {
    if (!mc.props) continue;
    const ed = edit(mc.sc); const op = mc.sc.ops[mc.opIndex];
    let mcid;
    if (mc.props instanceof Dict) {
      mcid = mc.props.get('MCID');
      const keep = mc.props.e.filter(([k]) => !/^(ActualText|Alt|E)$/.test(k));
      if (keep.length !== mc.props.e.length) { ed.repl.set(mc.opIndex, [{op: 'BDC', args: [op.args[0], new Dict(keep)]}]); ed.dirty = true; report.markedContentCleaned++; }
    } else if (mc.props instanceof L.PDFDict) {
      mcid = x.num(x.lk(doc, mc.props.get(N('MCID'))));
      if (['ActualText', 'Alt', 'E'].some(k => mc.props.has(N(k)))) {
        const c = mc.props.clone(ctx); stripAlt(c); const ref = ctx.register(c);
        const pr = subRes(doc, mc.sc, 'Properties'); const nn = uniq(pr, 'RdMC'); pr.set(N(nn), ref);
        ed.repl.set(mc.opIndex, [{op: 'BDC', args: [op.args[0], new Name(nn)]}]); ed.dirty = true; report.markedContentCleaned++; markReplaced(mc.sc, 'Properties', mc.named);
        const old = x.lk(doc, mc.sc.resources && x.dget(doc, mc.sc.resources, 'Properties')); const oldRef = old instanceof L.PDFDict ? old.get(N(mc.named)) : null; if (oldRef instanceof L.PDFRef) candidates.push(oldRef);
      }
    }
    if (typeof mcid === 'number' && mc.sc === root) mcids.push(mcid);
  }
  // structure elements for those MCIDs
  try {
    const sp = x.num(x.lk(doc, page.node.get(N('StructParents'))));
    const str = x.dget(doc, doc.catalog, 'StructTreeRoot');
    if (mcids.length && sp !== undefined && str instanceof L.PDFDict) {
      const arr = x.lk(doc, ntGet(doc, str.get(N('ParentTree')), sp));
      if (arr instanceof L.PDFArray) for (const id of mcids) { const el = x.lk(doc, arr.get(id)); if (el instanceof L.PDFDict) report.structElemsCleaned += stripAlt(el) ? 1 : 0; }
    }
  } catch (e) { warn('The structure tree could not be updated.'); }
  prog(0.7, 'Writing content');

  // 6. write streams bottom-up
  const writeOps = (sc) => { const ed = sc.edit; const out = []; for (let i = 0; i < sc.ops.length; i++) { if (ed && ed.repl.has(i)) { for (const o of ed.repl.get(i)) out.push(o); } else out.push(sc.ops[i]); } prune(doc, sc, out); return out; };
  const post = async (sc) => {
    for (const ch of sc.children.values()) await post(ch);
    for (const ch of sc.children.values()) {
      if (!ch.edit || !ch.edit.dirty) continue;
      const bytes = await x.deflate(PE.cs.serialize(writeOps(ch)));
      const d = ch.xobj.dict.clone(ctx); for (const k of ['Filter', 'DecodeParms', 'Length']) d.delete(N(k)); d.set(N('Filter'), N('FlateDecode'));
      if (ch.newRes) d.set(N('Resources'), ch.newRes);
      const ref = ctx.register(L.PDFRawStream.of(d, bytes));
      const xo = subRes(doc, sc, 'XObject'); const nn = uniq(xo, 'RdFm'); xo.set(N(nn), ref);
      const ed = edit(sc); markReplaced(sc, 'XObject', ch.name);
      for (let i = 0; i < sc.ops.length; i++) { const o = sc.ops[i]; if (o.op === 'Do' && o.args[0] instanceof Name && o.args[0].v === ch.name && !ed.repl.has(i)) ed.repl.set(i, [{op: 'Do', args: [new Name(nn)]}]); }
      ed.dirty = true;
      if (ch.ref) candidates.push(ch.ref);
      if (ch.uses > 1) warn('A form XObject drawn several times on this page was redacted in all of its uses.');
    }
  };
  await post(root);

  let annRemovedAny = false;
  // 7. annotations
  if (opts.annotations !== false && rects.length) {
    const annots = x.lk(doc, page.node.get(N('Annots')));
    if (annots instanceof L.PDFArray) {
      const keep = [], removed = []; const removedSet = new Set();
      const entries = annots.asArray().slice(0, 100000);
      for (const ent of entries) {
        const a = x.lk(doc, ent); if (!(a instanceof L.PDFDict)) { keep.push(ent); continue; }
        const r = x.arrNums(doc, a.get(N('Rect')));
        const st = x.nm(x.dget(doc, a, 'Subtype'));
        let hit = false;
        if (r && st !== 'Popup') { const b = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]; hit = rects.some(R => (b[2] - b[0]) * (b[3] - b[1]) > 0 ? inter(b, R) > 0 : touches(b, R)); }
        if (hit) { removed.push([ent, a]); removedSet.add(a); } else keep.push(ent);
      }
      // popups of removed annotations
      const keep2 = [];
      for (const ent of keep) { const a = x.lk(doc, ent); const par = a instanceof L.PDFDict ? x.lk(doc, a.get(N('Parent'))) : null; if (a instanceof L.PDFDict && x.nm(x.dget(doc, a, 'Subtype')) === 'Popup' && removedSet.has(par)) removed.push([ent, a]); else keep2.push(ent); }
      if (removed.length) {
        annRemovedAny = true;
        const oldA = page.node.get(N('Annots')); if (oldA instanceof L.PDFRef) candidates.push(oldA);
        if (keep2.length) page.node.set(N('Annots'), ctx.obj(keep2)); else page.node.delete(N('Annots'));
        for (const [ent, a] of removed) {
          if (x.nm(x.dget(doc, a, 'Subtype')) !== 'Popup') report.annotsRemoved++;
          if (ent instanceof L.PDFRef) candidates.push(ent);
          if (x.nm(x.dget(doc, a, 'Subtype')) === 'Widget') removeWidgetField(doc, ent, a, report, candidates);
          // OBJR in the structure tree
          try {
            const spk = x.num(x.lk(doc, a.get(N('StructParent')))); const str = x.dget(doc, doc.catalog, 'StructTreeRoot');
            if (spk !== undefined && str instanceof L.PDFDict) { const el = x.lk(doc, ntGet(doc, str.get(N('ParentTree')), spk)); if (el instanceof L.PDFDict) dropObjr(doc, el, ent); }
          } catch (e) { /* ignore */ }
        }
      }
    }
  }
  prog(0.85, 'Saving page');

  // 8. page content
  const pageDirty = root.edit && root.edit.dirty;
  if (pageDirty || (fill && rects.length) || root.newRes) {
    const ops = writeOps(root); const out = [{op: 'q', args: []}]; let depth = 0, bt = 0;
    for (const o of ops) {
      if (o.op === 'q') depth++;
      else if (o.op === 'Q') { if (depth === 0) continue; depth--; }
      else if (o.op === 'BT') bt++; else if (o.op === 'ET') bt = Math.max(0, bt - 1);
      out.push(o);
    }
    if (bt) out.push({op: 'ET', args: []});
    for (; depth > 0; depth--) out.push({op: 'Q', args: []});
    out.push({op: 'Q', args: []});
    if (fill) for (const r of rects) out.push({op: 'q', args: []}, {op: 'rg', args: fill.slice()}, {op: 're', args: [r[0], r[1], r[2] - r[0], r[3] - r[1]]}, {op: 'f', args: []}, {op: 'Q', args: []});
    const bytes = await x.deflate(PE.cs.serialize(out));
    const old = page.node.get(N('Contents'));
    if (old instanceof L.PDFRef) candidates.push(old);
    const oldO = x.lk(doc, old); if (oldO instanceof L.PDFArray) for (const r of oldO.asArray()) if (r instanceof L.PDFRef) candidates.push(r);
    const ref = ctx.register(L.PDFRawStream.of(ctx.obj({Filter: 'FlateDecode'}), bytes));
    page.node.set(N('Contents'), ref);
    if (root.newRes) { const oldR = page.node.get(N('Resources')); if (oldR instanceof L.PDFRef) candidates.push(oldR); page.node.set(N('Resources'), root.newRes); }
  }
  for (const k of ['Thumb', 'PieceInfo']) { const v = page.node.get(N(k)); if (v) { if (v instanceof L.PDFRef) candidates.push(v); page.node.delete(N(k)); } }

  // 9. delete objects nobody references any more
  try { report.objectsDeleted = x.gc(doc, candidates); } catch (e) { warn('Old objects could not be cleaned up: ' + e.message); }
  prog(1, 'Done');
  return report;
}

function dropObjr(doc, el, annRef) {
  const L = P(), x = X(); const K = el.get(N('K')); const k = x.lk(doc, K);
  const isIt = (o) => { const d = x.lk(doc, o); return d instanceof L.PDFDict && x.nm(x.dget(doc, d, 'Type')) === 'OBJR' && (d.get(N('Obj')) === annRef || x.lk(doc, d.get(N('Obj'))) === x.lk(doc, annRef)); };
  if (k instanceof L.PDFArray) { const keep = k.asArray().filter(o => !isIt(o)); if (keep.length !== k.size()) el.set(N('K'), doc.context.obj(keep)); }
  else if (isIt(K)) el.delete(N('K'));
}
function fieldName(doc, f) { const x = X(); const parts = []; let g = 0; while (f && g++ < 32) { const t = x.pdfText(x.lk(doc, f.get(N('T')))); if (t) parts.unshift(t); f = x.lk(doc, f.get(N('Parent'))); if (!(f instanceof P().PDFDict)) break; } return parts.join('.'); }
function removeWidgetField(doc, ref, w, report, candidates) {
  const L = P(), x = X(); const af = x.dget(doc, doc.catalog, 'AcroForm');
  const removeFrom = (arrOwner, key, target) => { const a = x.lk(doc, arrOwner.get(N(key))); if (!(a instanceof L.PDFArray)) return 0; const keep = a.asArray().filter(o => !(o === target || x.lk(doc, o) === x.lk(doc, target))); if (keep.length !== a.size()) { arrOwner.set(N(key), doc.context.obj(keep)); return a.size() - keep.length; } return 0; };
  const removeField = (fref, f, depth) => {
    if (depth > 32) return;
    const parentRef = f.get(N('Parent')); const parent = x.lk(doc, parentRef);
    if (f.has(N('T'))) report.fieldsRemoved.push(fieldName(doc, f));
    if (fref instanceof L.PDFRef) candidates.push(fref);
    if (af instanceof L.PDFDict) removeFrom(af, 'CO', fref);
    if (parent instanceof L.PDFDict) {
      removeFrom(parent, 'Kids', fref);
      const kids = x.lk(doc, parent.get(N('Kids')));
      if (!(kids instanceof L.PDFArray) || kids.size() === 0) removeField(parentRef, parent, depth + 1);
    } else if (af instanceof L.PDFDict) removeFrom(af, 'Fields', fref);
  };
  if (w.has(N('T')) || !(x.lk(doc, w.get(N('Parent'))) instanceof L.PDFDict)) removeField(ref, w, 0);
  else {
    const parentRef = w.get(N('Parent')); const parent = x.lk(doc, parentRef);
    removeFrom(parent, 'Kids', ref);
    const kids = x.lk(doc, parent.get(N('Kids')));
    if (!(kids instanceof L.PDFArray) || kids.size() === 0) removeField(parentRef, parent, 0);
  }
}

/* ---------------------------------------------------------------- scrub */
function scrubDocument(doc, opts) {
  const L = P(), x = X(), ctx = doc.context;
  opts = Object.assign({info: true, xmp: true, attachments: true, javascript: true, thumbnails: true, pieceInfo: true, structAlt: false}, opts || {});
  const rep = {infoKeysRemoved: 0, xmpStreamsRemoved: 0, attachmentsRemoved: 0, javascriptRemoved: 0, thumbnailsRemoved: 0, pieceInfoRemoved: 0, structAltRemoved: 0, objectsDeleted: 0};
  const cat = doc.catalog;
  if (opts.info) {
    const info = x.lk(doc, ctx.trailerInfo.Info);
    if (info instanceof L.PDFDict) { for (const k of info.keys()) { info.delete(k); rep.infoKeysRemoved++; } }
  }
  const all = ctx.enumerateIndirectObjects();
  const dicts = []; for (const [, o] of all) { if (o instanceof L.PDFDict) dicts.push(o); else if (o instanceof L.PDFStream) dicts.push(o.dict); }
  if (!dicts.includes(cat)) dicts.push(cat);
  const isJS = (a) => { a = x.lk(doc, a); if (!(a instanceof L.PDFDict)) return false; const s = x.nm(x.dget(doc, a, 'S')); if (s === 'JavaScript' || s === 'Launch' || s === 'ImportData' || s === 'SubmitForm' || s === 'ResetForm' || s === 'Rendition') return true; const u = x.pdfText(x.lk(doc, a.get(N('URI')))); return !!(u && /^\s*javascript:/i.test(u)); };
  for (const d of dicts) {
    const t = x.nm(x.dget(doc, d, 'Type'));
    if (opts.xmp && d.has(N('Metadata'))) { d.delete(N('Metadata')); rep.xmpStreamsRemoved++; }
    if (opts.thumbnails && d.has(N('Thumb'))) { d.delete(N('Thumb')); rep.thumbnailsRemoved++; }
    if (opts.pieceInfo && d.has(N('PieceInfo'))) { d.delete(N('PieceInfo')); rep.pieceInfoRemoved++; }
    if (opts.attachments) {
      if (d.has(N('AF'))) { d.delete(N('AF')); rep.attachmentsRemoved++; }
      const annots = x.lk(doc, d.get(N('Annots')));
      if (t === 'Page' && annots instanceof L.PDFArray) { const keep = annots.asArray().filter(a => x.nm(x.dget(doc, x.lk(doc, a), 'Subtype')) !== 'FileAttachment'); if (keep.length !== annots.size()) { rep.attachmentsRemoved += annots.size() - keep.length; d.set(N('Annots'), ctx.obj(keep)); } }
    }
    if (opts.javascript) {
      if (d.has(N('AA'))) { d.delete(N('AA')); rep.javascriptRemoved++; }
      if (d.has(N('A')) && isJS(d.get(N('A')))) { d.delete(N('A')); rep.javascriptRemoved++; }
      if (d.has(N('OpenAction')) && isJS(d.get(N('OpenAction')))) { d.delete(N('OpenAction')); rep.javascriptRemoved++; }
      if (d.has(N('Next')) && isJS(d.get(N('Next')))) { d.delete(N('Next')); rep.javascriptRemoved++; }
    }
    if (opts.structAlt && t === 'StructElem') rep.structAltRemoved += stripAlt(d);
  }
  const names = x.dget(doc, cat, 'Names');
  if (names instanceof L.PDFDict) {
    if (opts.attachments && names.has(N('EmbeddedFiles'))) { names.delete(N('EmbeddedFiles')); rep.attachmentsRemoved++; }
    if (opts.javascript && names.has(N('JavaScript'))) { names.delete(N('JavaScript')); rep.javascriptRemoved++; }
  }
  if (opts.javascript) { const af = x.dget(doc, cat, 'AcroForm'); if (af instanceof L.PDFDict && af.has(N('XFA'))) { af.delete(N('XFA')); rep.javascriptRemoved++; } }
  rep.objectsDeleted = x.gc(doc, 'all');
  return rep;
}

PE.redact = {apply, scrubDocument, _: {decodeImageXObject, decodeFilters, decodeJpeg, encodeJpeg, csInfo, unpredict}};
})();
