/* 42-annots.js — real PDF annotations (with appearance streams), list / remove / flatten.
 *
 * Every annotation written here is a standard PDF annotation that Acrobat, Preview, pdf.js and MuPDF show, select,
 * edit and delete: /Type /Annot, /Rect, /F 4 (Print), /M and /CreationDate, /NM unique id, /P page, /C colour,
 * /CA opacity, /T author, /Contents, and an /AP /N form XObject (/BBox, /Resources, /Matrix when rotated).
 * Coordinates are PDF user space of the page (unrotated, MediaBox origin may be non-zero). Colours are [r,g,b] 0..1.
 *
 * API
 *  PE.annots.add(doc, pageIndex, items) -> [PDFRef]   one ref per item, in order. All items are validated first, so a
 *    bad item throws (plain English) before anything is written. Item types:
 *   {type:'highlight'|'underline'|'strikeout'|'squiggly', quads:[[x1,y1,x2,y2,x3,y3,x4,y4],...], color, opacity,
 *        contents, author}       quad order = top-left, top-right, bottom-left, bottom-right (as /QuadPoints).
 *        /Rect = union of the quads. Highlight AP fills each quad with blend mode Multiply (text stays readable).
 *   {type:'ink', paths:[[x,y,x,y,...],...], color, width, opacity, highlighter}   /InkList + /BS /W. highlighter:
 *        default opacity 0.4, width 12, yellow, Multiply blend, round caps/joins.
 *   {type:'square'|'circle', rect:[x1,y1,x2,y2], color, fill:null|[r,g,b], width, opacity}   /IC = fill, /BS /W;
 *        the border is drawn inside rect.
 *   {type:'line', p1:[x,y], p2:[x,y], arrowEnd, color, width, opacity}   /L, /LE [/None /OpenArrow|/None].
 *   {type:'note', at:[x,y], contents, color, author}   /Text /Name /Comment, 24x24 icon, rect top-left corner = `at`,
 *        /F 28 (Print+NoZoom+NoRotate: Text annotations behave as NoRotate anyway, ISO 32000 12.5.6.4, so viewers
 *        keep the icon upright on rotated pages by pivoting on `at`; the AP itself is unrotated); plus a /Popup (not
 *        printed, /F 0) linked both ways (/Popup <-> /Parent), placed to the reader's right of the icon.
 *   {type:'freetext', rect, text, size=12, color, family='sans'|'serif'|'mono', bold, italic, align, opacity}
 *        /Contents = text, /DA, /Q alignment, /BS /W 0. AP drawn with PE.fonts (any Unicode, Chinese incl.), lines
 *        wrapped to the rect width (words; CJK per character), clipped to the rect.
 *   {type:'stamp', rect, label='APPROVED', color, opacity}  /Stamp /Name (standard name when the label is one, e.g.
 *        /Approved, else the label as a name), AP = rounded box + bold label scaled to fit.
 *   {type:'link', rect, uri | pageIndex}  /Link /Border [0 0 0]; uri must be http(s):// or mailto: (else throws) ->
 *        /A /URI; pageIndex -> /Dest [pageRef /XYZ null null null]. Links and popups get no /AP (as usual).
 *   Rotated pages (/Rotate 90/180/270): freetext and stamp appearances get /Matrix = the page rotation, so they
 *   read upright on screen; the given rect stays in user space (the AP /BBox is the rect in reader orientation).
 *   Limits: 500 items per call, 2000 quads, 500 ink paths / 100000 points per item, 20000 characters of text,
 *   coordinates clamped to +-1e6, width 0..200, font size 1..400.
 *
 *  PE.annots.list(doc, pageIndex) -> [{index, subtype, rect, contents, author, id, ref, flags}]   every entry of the
 *    page's /Annots that is a dictionary (Popup and Widget included); index = position in /Annots; ref null if direct.
 *
 *  PE.annots.remove(doc, pageIndex, predicate) -> count   predicate({index, subtype, rect, contents, author, id, ref,
 *    flags, dict}) -> bool. Removing a markup also removes its /Popup; removing a popup alone also drops the parent's
 *    /Popup key. Removed annotation dicts and their AP streams are deleted from doc.context unless something else
 *    still references them (e.g. AcroForm /Fields for a widget, /IRT replies, structure tree). Count = annotations
 *    the predicate selected (popups removed along with their parent are not counted).
 *
 *  PE.annots.flatten(doc, pageIndices?) -> count   draws each annotation's normal appearance (/AP /N; for a state
 *    dictionary the /AS entry) into the page content, placed per ISO 32000 12.5.5 (BBox transformed by Matrix, mapped
 *    onto Rect), after wrapping the existing content in q..Q; then removes those annotations (and their popups).
 *    Choices: Link (no visual, still clickable), Widget (forms module), Popup (goes with its parent), hidden (/F 2) and
 *    NoView (/F 32) annotations and annotations without a usable appearance are KEPT as annotations, untouched.
 *    Annotations with NoRotate (and all Text notes) are burnt in turned upright about their rect's top-left corner,
 *    the way viewers show them. Count = annotations flattened.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const L = () => window.PDFLib;

const MAX_ITEMS = 500, MAX_QUADS = 2000, MAX_PATHS = 500, MAX_POINTS = 100000, MAX_TEXT = 20000, MAX_LINES = 2000;
const MAX_ANNOTS = 20000, COORD = 1e6, MAX_SCAN_DEPTH = 64, MAX_SCAN_NODES = 5e6;
const ICON = 24;

// ---- small helpers -------------------------------------------------------------------------------------------
const r3 = (v) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? 0 : r; };
const f = (v) => String(r3(v));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function num(v, what) {
  if (typeof v !== 'number' || !isFinite(v)) throw new Error(`${what} must be a finite number.`);
  return clamp(v, -COORD, COORD);
}
function optNum(v, def, lo, hi, what) {
  if (v === undefined || v === null) return def;
  if (typeof v !== 'number' || !isFinite(v)) throw new Error(`${what} must be a finite number.`);
  return clamp(v, lo, hi);
}
function color(v, def, what) {
  if (v === undefined) return def;
  if (v === null) return null;
  if (!Array.isArray(v) || v.length !== 3) throw new Error(`${what} must be [r, g, b] with values from 0 to 1.`);
  return v.map((c) => { if (typeof c !== 'number' || !isFinite(c)) throw new Error(`${what} must be [r, g, b] with values from 0 to 1.`); return r3(clamp(c, 0, 1)); });
}
function str(v, what, max) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new Error(`${what} must be text.`);
  return v.length > (max || MAX_TEXT) ? v.slice(0, max || MAX_TEXT) : v;
}
function rectOf(v, what) {
  if (!Array.isArray(v) || v.length !== 4) throw new Error(`${what} must be [x1, y1, x2, y2].`);
  const a = v.map((x, i) => num(x, `${what}[${i}]`));
  const r = [Math.min(a[0], a[2]), Math.min(a[1], a[3]), Math.max(a[0], a[2]), Math.max(a[1], a[3])];
  if (r[2] - r[0] < 0.5 || r[3] - r[1] < 0.5) throw new Error(`${what} is too small (it needs some width and height).`);
  return r;
}
function point(v, what) {
  if (!Array.isArray(v) || v.length !== 2) throw new Error(`${what} must be [x, y].`);
  return [num(v[0], what + '[0]'), num(v[1], what + '[1]')];
}
const rgb = (c) => `${f(c[0])} ${f(c[1])} ${f(c[2])}`;
function uid() {
  let h = '';
  try { const b = new Uint8Array(8); crypto.getRandomValues(b); for (const x of b) h += x.toString(16).padStart(2, '0'); }
  catch (e) { h = Math.random().toString(16).slice(2, 18); }
  return 'pe-' + Date.now().toString(36) + '-' + h;
}
function pdfDate(d) {
  const p = (n, w) => String(n).padStart(w || 2, '0');
  return `D:${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
function pdfText(s) {
  const {PDFString, PDFHexString} = L();
  s = String(s);
  if (/^[\x20-\x7e]*$/.test(s)) return PDFString.of(s.replace(/[\\()]/g, (c) => '\\' + c));
  return PDFHexString.fromText(s);
}
function decode(o) {
  const {PDFString, PDFHexString, PDFName} = L();
  try {
    if (o instanceof PDFString || o instanceof PDFHexString) return o.decodeText();
    if (o instanceof PDFName) return o.decodeText();
  } catch (e) {}
  return '';
}
const rotMatrix = (R) => R === 90 ? [0, 1, -1, 0, 0, 0] : R === 180 ? [-1, 0, 0, -1, 0, 0] : R === 270 ? [0, -1, 1, 0, 0, 0] : null;
const rightVec = (R) => R === 90 ? [0, 1] : R === 180 ? [-1, 0] : R === 270 ? [0, -1] : [1, 0];
const upVec = (R) => R === 90 ? [-1, 0] : R === 180 ? [0, -1] : R === 270 ? [1, 0] : [0, 1];

function checkDoc(doc) {
  if (!doc || !doc.context || typeof doc.getPageCount !== 'function') throw new Error('Annotations need an open PDF document.');
}
function getPage(doc, i) {
  checkDoc(doc);
  const n = doc.getPageCount();
  if (!Number.isInteger(i) || i < 0 || i >= n) throw new Error(`Page number ${Number.isInteger(i) ? i + 1 : String(i)} does not exist (the document has ${n} pages).`);
  return doc.getPage(i);
}
function rotationOf(page) {
  let a = 0;
  try { a = page.getRotation().angle; } catch (e) { a = 0; }
  if (typeof a !== 'number' || !isFinite(a)) return 0;
  return (Math.round((((a % 360) + 360) % 360) / 90) * 90) % 360;
}
function boxOf(page) {
  try { const b = page.getMediaBox(); if ([b.x, b.y, b.width, b.height].every(isFinite) && b.width > 0 && b.height > 0) return [b.x, b.y, b.x + b.width, b.y + b.height]; } catch (e) {}
  return [0, 0, 612, 792];
}

// resources collected while building one appearance stream
function newRes() { return {gs: new Map(), fonts: {}, ext: {}}; }
function gsName(res, ca, blend) {
  const k = (blend ? 'M' : 'N') + r3(ca);
  let e = res.gs.get(k);
  if (!e) { e = {name: 'PEg' + res.gs.size, ca: r3(ca), blend}; res.gs.set(k, e); }
  return e.name;
}
function resDict(ctx, res) {
  const {PDFName} = L();
  const d = ctx.obj({});
  if (res.gs.size || Object.keys(res.ext).length) {
    const eg = ctx.obj({});
    for (const e of res.gs.values()) {
      const lit = {Type: 'ExtGState', CA: e.ca, ca: e.ca};
      if (e.blend) lit.BM = 'Multiply';
      eg.set(PDFName.of(e.name), ctx.obj(lit));       // direct: disappears with the stream when it is deleted
    }
    for (const [n, ref] of Object.entries(res.ext)) eg.set(PDFName.of(n), ref);
    d.set(PDFName.of('ExtGState'), eg);
  }
  const fn = Object.keys(res.fonts);
  if (fn.length) { const fd = ctx.obj({}); for (const n of fn) fd.set(PDFName.of(n), res.fonts[n]); d.set(PDFName.of('Font'), fd); }
  return d;
}
function makeForm(ctx, bbox, content, res, matrix) {
  const dict = {Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: bbox.map(r3), Resources: resDict(ctx, res)};
  if (matrix) dict.Matrix = matrix;
  return ctx.register(ctx.flateStream(content, dict));
}
function textOps(fk, res, text, o) {
  const r = fk.ops(text, o);
  Object.assign(res.fonts, r.resources.fonts || {});
  Object.assign(res.ext, r.resources.extGStates || {});
  return r.operators.map((op) => op.toString()).join('\n') + '\n';
}
function fontKit(doc) {
  if (!PE.fonts || typeof PE.fonts.attach !== 'function') throw new Error('The text engine (fonts) is not loaded, so text annotations cannot be drawn.');
  return PE.fonts.attach(doc);
}
// upright appearance box: local size as the reader sees it, Matrix = page rotation
function uprightBox(rect, R) {
  const w = rect[2] - rect[0], h = rect[3] - rect[1];
  return (R === 90 || R === 270) ? {W: h, H: w} : {W: w, H: h};
}

// ---- validation (pure: nothing is written) ---------------------------------------------------------------------
const MARKUP_TEXT = ['highlight', 'underline', 'strikeout', 'squiggly'];
const STAMP_NAMES = ['Approved', 'Experimental', 'NotApproved', 'AsIs', 'Expired', 'NotForPublicRelease', 'Confidential',
  'Final', 'Sold', 'Departmental', 'ForComment', 'TopSecret', 'Draft', 'ForPublicRelease'];
const CJK_CLASS = '\\u2E80-\\u9FFF\\uAC00-\\uD7AF\\u3000-\\u303F\\uFF00-\\uFFEF\\uF900-\\uFAFF';
const TOK_RE = new RegExp(`\\s+|[${CJK_CLASS}]|[^\\s${CJK_CLASS}]+`, 'gu');

function normalize(doc, it, k) {
  const where = `Annotation ${k + 1}`;
  if (!it || typeof it !== 'object') throw new Error(`${where} is not an object.`);
  const type = typeof it.type === 'string' ? it.type.toLowerCase() : '';
  const n = {type};
  n.author = str(it.author, `${where}: author`, 500);
  n.contents = str(it.contents, `${where}: contents`);
  n.opacity = optNum(it.opacity, 1, 0, 1, `${where}: opacity`);
  if (MARKUP_TEXT.includes(type)) {
    if (!Array.isArray(it.quads) || !it.quads.length) throw new Error(`${where}: quads must be a non-empty list.`);
    if (it.quads.length > MAX_QUADS) throw new Error(`${where}: too many quads (at most ${MAX_QUADS}).`);
    n.quads = it.quads.map((q, i) => {
      if (!Array.isArray(q) || q.length !== 8) throw new Error(`${where}: quad ${i + 1} must have 8 numbers.`);
      return q.map((v, j) => num(v, `${where}: quad ${i + 1} value ${j + 1}`));
    });
    n.color = color(it.color, type === 'highlight' ? [1, 0.9, 0] : type === 'strikeout' ? [0.85, 0.1, 0.1] : type === 'squiggly' ? [0.1, 0.6, 0.1] : [0.1, 0.3, 0.9], `${where}: color`) || [1, 0.9, 0];
  } else if (type === 'ink') {
    if (!Array.isArray(it.paths) || !it.paths.length) throw new Error(`${where}: paths must be a non-empty list.`);
    if (it.paths.length > MAX_PATHS) throw new Error(`${where}: too many strokes (at most ${MAX_PATHS}).`);
    let total = 0;
    n.paths = it.paths.map((p, i) => {
      if (!Array.isArray(p) || p.length < 2 || p.length % 2) throw new Error(`${where}: stroke ${i + 1} must be a flat list of x, y pairs.`);
      total += p.length / 2;
      if (total > MAX_POINTS) throw new Error(`${where}: too many points (at most ${MAX_POINTS}).`);
      return p.map((v, j) => num(v, `${where}: stroke ${i + 1} value ${j + 1}`));
    });
    n.highlighter = !!it.highlighter;
    n.width = optNum(it.width, n.highlighter ? 12 : 2, 0.1, 200, `${where}: width`);
    if (it.opacity === undefined || it.opacity === null) n.opacity = n.highlighter ? 0.4 : 1;
    n.color = color(it.color, n.highlighter ? [1, 0.9, 0] : [0, 0, 0], `${where}: color`) || [0, 0, 0];
  } else if (type === 'square' || type === 'circle') {
    n.rect = rectOf(it.rect, `${where}: rect`);
    n.width = optNum(it.width, 1, 0, 200, `${where}: width`);
    n.color = color(it.color, [0.85, 0.1, 0.1], `${where}: color`);
    n.fill = color(it.fill === undefined ? null : it.fill, null, `${where}: fill`);
    if (!n.color) n.width = 0;
  } else if (type === 'line') {
    n.p1 = point(it.p1, `${where}: p1`); n.p2 = point(it.p2, `${where}: p2`);
    n.arrowEnd = !!it.arrowEnd;
    n.width = optNum(it.width, 1.5, 0.1, 200, `${where}: width`);
    n.color = color(it.color, [0.85, 0.1, 0.1], `${where}: color`) || [0, 0, 0];
  } else if (type === 'note') {
    n.at = point(it.at, `${where}: at`);
    n.color = color(it.color, [1, 0.82, 0.2], `${where}: color`) || [1, 0.82, 0.2];
  } else if (type === 'freetext') {
    n.rect = rectOf(it.rect, `${where}: rect`);
    n.text = str(it.text, `${where}: text`);
    if (!n.contents) n.contents = n.text;
    n.size = optNum(it.size, 12, 1, 400, `${where}: size`);
    n.color = color(it.color, [0, 0, 0], `${where}: color`) || [0, 0, 0];
    n.family = it.family === 'serif' || it.family === 'mono' ? it.family : 'sans';
    n.bold = !!it.bold; n.italic = !!it.italic;
    n.align = it.align === 'center' || it.align === 'right' ? it.align : 'left';
  } else if (type === 'stamp') {
    n.rect = rectOf(it.rect, `${where}: rect`);
    n.label = str(it.label === undefined ? 'APPROVED' : it.label, `${where}: label`, 200).replace(/[\r\n\t]+/g, ' ').trim() || 'APPROVED';
    if (!n.contents) n.contents = n.label;
    n.color = color(it.color, [0.8, 0.1, 0.1], `${where}: color`) || [0.8, 0.1, 0.1];
  } else if (type === 'link') {
    n.rect = rectOf(it.rect, `${where}: rect`);
    if (it.uri !== undefined && it.uri !== null) {
      if (typeof it.uri !== 'string') throw new Error(`${where}: uri must be text.`);
      let u = it.uri.trim();
      if (u.length > 4096) throw new Error(`${where}: the link address is too long.`);
      if (!/^(https?:\/\/[^\s/?#]+|mailto:\S)/i.test(u)) throw new Error(`${where}: only http, https and mailto links are allowed.`);
      u = u.replace(/[^\x21-\x7e]/gu, (c) => { try { return encodeURIComponent(c); } catch (e) { return ''; } });
      n.uri = u;
    } else if (it.pageIndex !== undefined && it.pageIndex !== null) {
      const pc = doc.getPageCount();
      if (!Number.isInteger(it.pageIndex) || it.pageIndex < 0 || it.pageIndex >= pc) throw new Error(`${where}: link target page does not exist.`);
      n.pageIndex = it.pageIndex;
    } else throw new Error(`${where}: a link needs a uri or a pageIndex.`);
  } else {
    throw new Error(`${where}: type '${String(it.type).slice(0, 40)}' is not supported.`);
  }
  return n;
}

// ---- builders ---------------------------------------------------------------------------------------------------
function baseDict(page, subtype, rect, n, now, markup) {
  const d = {Type: 'Annot', Subtype: subtype, Rect: rect.map(r3), F: 4, M: pdfText(now), NM: pdfText(uid()), P: page.ref};
  if (markup) {
    d.CreationDate = pdfText(now);
    if (n.author) d.T = pdfText(n.author);
    if (n.opacity < 1) d.CA = r3(n.opacity);
  }
  if (n.contents) d.Contents = pdfText(n.contents);
  return d;
}
function unionRect(pts, pad) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

function buildTextMarkup(ctx, page, n, now) {
  const res = newRes();
  const flat = [].concat(...n.quads);
  let maxH = 0;
  for (const q of n.quads) maxH = Math.max(maxH, Math.hypot(q[0] - q[4], q[1] - q[5]));
  const pad = n.type === 'squiggly' ? Math.max(1, maxH * 0.08) + 1 : 1;
  const rect = unionRect(flat, pad);
  let c = '';
  const highlight = n.type === 'highlight';
  if (highlight || n.opacity < 1) c += `/${gsName(res, n.opacity, highlight)} gs\n`;
  if (highlight) {
    c += `${rgb(n.color)} rg\n`;
    for (const q of n.quads) c += `${f(q[0])} ${f(q[1])} m ${f(q[2])} ${f(q[3])} l ${f(q[6])} ${f(q[7])} l ${f(q[4])} ${f(q[5])} l h f\n`;
  } else {
    c += `${rgb(n.color)} RG 1 J 1 j\n`;
    for (const q of n.quads) {
      const bl = [q[4], q[5]], br = [q[6], q[7]], tl = [q[0], q[1]], tr = [q[2], q[3]];
      const h = Math.max(0.5, Math.hypot(tl[0] - bl[0], tl[1] - bl[1]));
      const at = (t) => [[bl[0] + (tl[0] - bl[0]) * t, bl[1] + (tl[1] - bl[1]) * t], [br[0] + (tr[0] - br[0]) * t, br[1] + (tr[1] - br[1]) * t]];
      const lw = Math.max(0.5, h / 14);
      if (n.type === 'underline' || n.type === 'strikeout') {
        const [s, e] = at(n.type === 'underline' ? 0.08 : 0.45);
        c += `${f(lw)} w ${f(s[0])} ${f(s[1])} m ${f(e[0])} ${f(e[1])} l S\n`;
      } else {
        const [s, e] = at(0.08);
        const len = Math.hypot(e[0] - s[0], e[1] - s[1]);
        const ux = len ? (e[0] - s[0]) / len : 1, uy = len ? (e[1] - s[1]) / len : 0;
        const vx = (tl[0] - bl[0]) / h, vy = (tl[1] - bl[1]) / h;
        const amp = h * 0.06, step = Math.max(0.5, h / 8);
        const cnt = Math.min(4000, Math.max(1, Math.ceil(len / step)));
        c += `${f(Math.max(0.5, h / 18))} w `;
        for (let i = 0; i <= cnt; i++) {
          const d = Math.min(len, i * step), o = (i % 2 ? amp : -amp);
          c += `${f(s[0] + ux * d + vx * o)} ${f(s[1] + uy * d + vy * o)} ${i ? 'l' : 'm'} `;
        }
        c += 'S\n';
      }
    }
  }
  const sub = {highlight: 'Highlight', underline: 'Underline', strikeout: 'StrikeOut', squiggly: 'Squiggly'}[n.type];
  const ap = makeForm(ctx, rect, c, res, null);
  const d = baseDict(page, sub, rect, n, now, true);
  d.C = n.color; d.QuadPoints = flat.map(r3); d.AP = {N: ap};
  return ctx.register(ctx.obj(d));
}

function buildInk(ctx, page, n, now) {
  const res = newRes();
  const rect = unionRect([].concat(...n.paths), Math.max(n.width / 2 + 1, n.width));   // pdf.js ignores /BS /W > half the rect size
  let c = '';
  if (n.highlighter || n.opacity < 1) c += `/${gsName(res, n.opacity, n.highlighter)} gs\n`;
  c += `${rgb(n.color)} RG ${f(n.width)} w 1 J 1 j\n`;
  for (const p of n.paths) {
    c += `${f(p[0])} ${f(p[1])} m `;
    if (p.length === 2) c += `${f(p[0])} ${f(p[1])} l `;
    for (let i = 2; i < p.length; i += 2) c += `${f(p[i])} ${f(p[i + 1])} l `;
    c += 'S\n';
  }
  const ap = makeForm(ctx, rect, c, res, null);
  const d = baseDict(page, 'Ink', rect, n, now, true);
  d.C = n.color; d.InkList = n.paths.map((p) => p.map(r3)); d.BS = {Type: 'Border', W: r3(n.width), S: 'S'}; d.AP = {N: ap};
  if (n.highlighter && !n.contents) d.Subj = pdfText('Highlighter');
  return ctx.register(ctx.obj(d));
}

function buildShape(ctx, page, n, now) {
  const res = newRes();
  const rect = n.rect;
  const w = rect[2] - rect[0], h = rect[3] - rect[1];
  const lw = Math.min(n.width, w / 2, h / 2);
  const x0 = rect[0] + lw / 2, y0 = rect[1] + lw / 2, x1 = rect[2] - lw / 2, y1 = rect[3] - lw / 2;
  let c = '';
  if (n.opacity < 1) c += `/${gsName(res, n.opacity, false)} gs\n`;
  if (n.fill) c += `${rgb(n.fill)} rg\n`;
  if (lw > 0) c += `${rgb(n.color)} RG ${f(lw)} w\n`;
  if (n.type === 'square') c += `${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)} re\n`;
  else {
    const k = 0.5523, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
    c += `${f(cx + rx)} ${f(cy)} m ${f(cx + rx)} ${f(cy + ry * k)} ${f(cx + rx * k)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} c ` +
      `${f(cx - rx * k)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + ry * k)} ${f(cx - rx)} ${f(cy)} c ` +
      `${f(cx - rx)} ${f(cy - ry * k)} ${f(cx - rx * k)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} c ` +
      `${f(cx + rx * k)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - ry * k)} ${f(cx + rx)} ${f(cy)} c h\n`;
  }
  c += (n.fill && lw > 0) ? 'B\n' : n.fill ? 'f\n' : lw > 0 ? 'S\n' : 'n\n';
  const ap = makeForm(ctx, rect, c, res, null);
  const d = baseDict(page, n.type === 'square' ? 'Square' : 'Circle', rect, n, now, true);
  if (n.color) d.C = n.color; else d.C = [];
  if (n.fill) d.IC = n.fill;
  d.BS = {Type: 'Border', W: r3(lw), S: 'S'}; d.AP = {N: ap};
  return ctx.register(ctx.obj(d));
}

function buildLine(ctx, page, n, now) {
  const res = newRes();
  const [x1, y1] = n.p1, [x2, y2] = n.p2;
  const pts = [x1, y1, x2, y2];
  const len = Math.hypot(x2 - x1, y2 - y1);
  let arrow = null;
  if (n.arrowEnd && len > 0) {
    const al = Math.max(8, n.width * 4), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const ca = Math.cos(Math.PI / 6), sa = Math.sin(Math.PI / 6);
    const a1 = [x2 - al * (ux * ca - uy * sa), y2 - al * (uy * ca + ux * sa)];
    const a2 = [x2 - al * (ux * ca + uy * sa), y2 - al * (uy * ca - ux * sa)];
    arrow = [a1, a2]; pts.push(a1[0], a1[1], a2[0], a2[1]);
  }
  const rect = unionRect(pts, n.width + 2);
  let c = '';
  if (n.opacity < 1) c += `/${gsName(res, n.opacity, false)} gs\n`;
  c += `${rgb(n.color)} RG ${f(n.width)} w 1 J 1 j\n${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S\n`;
  if (arrow) c += `${f(arrow[0][0])} ${f(arrow[0][1])} m ${f(x2)} ${f(y2)} l ${f(arrow[1][0])} ${f(arrow[1][1])} l S\n`;
  const ap = makeForm(ctx, rect, c, res, null);
  const d = baseDict(page, 'Line', rect, n, now, true);
  d.C = n.color; d.L = [x1, y1, x2, y2].map(r3); d.LE = ['None', arrow ? 'OpenArrow' : 'None'];
  d.BS = {Type: 'Border', W: r3(n.width), S: 'S'}; d.AP = {N: ap};
  return ctx.register(ctx.obj(d));
}

function displayRect(at, R, w, h) {     // rect whose top-left (as displayed) is `at`, w x h display units
  const r = rightVec(R), u = upVec(R);
  const pts = [];
  for (const [a, b] of [[0, 0], [w, 0], [0, h], [w, h]]) pts.push(at[0] + a * r[0] - b * u[0], at[1] + a * r[1] - b * u[1]);
  return unionRect(pts, 0);
}
function buildNote(ctx, page, n, now) {
  const {PDFName} = L();
  const R = rotationOf(page);
  // Text annotations behave as if NoRotate were set (ISO 32000 12.5.6.4): viewers keep the icon upright themselves,
  // pivoting on the rect's top-left corner. So the AP is drawn unrotated and the rect's top-left corner is `at`.
  const rect = [n.at[0], n.at[1] - ICON, n.at[0] + ICON, n.at[1]];
  const res = newRes();
  const S = ICON;
  // speech bubble, drawn upright in a 24 x 24 box
  let c = `${rgb(n.color)} rg 0.25 0.25 0.25 RG 1 w 1 j\n` +
    `3.5 7 m 3.5 20.5 l 3.5 21.6 4.4 22.5 5.5 22.5 c 18.5 22.5 l 19.6 22.5 20.5 21.6 20.5 20.5 c 20.5 9 l ` +
    `20.5 7.9 19.6 7 18.5 7 c 10 7 l 5.5 1.5 l 6.5 7 l h B\n` +
    `0.25 0.25 0.25 RG 1 w 7 18.5 m 17 18.5 l S 7 15 m 17 15 l S 7 11.5 m 14 11.5 l S\n`;
  const ap = makeForm(ctx, [0, 0, S, S], c, res, null);
  const d = baseDict(page, 'Text', rect, n, now, true);
  d.F = 4 | 8 | 16;                     // Print + NoZoom + NoRotate (what Acrobat writes for notes)
  d.C = n.color; d.Name = 'Comment'; d.Open = false; d.AP = {N: ap};
  const noteDict = ctx.obj(d);
  const noteRef = ctx.register(noteDict);
  // popup to the right of the icon (as displayed), kept inside the MediaBox when it fits
  const box = boxOf(page);
  const ru = rightVec(R);
  const pAt = [n.at[0] + (S + 4) * ru[0], n.at[1] + (S + 4) * ru[1]];
  let pr = displayRect(pAt, R, 220, 140);
  const shift = (lo, hi, a, b) => (hi - lo) < (b - a) ? 0 : (a < lo ? lo - a : b > hi ? hi - b : 0);
  const dx = shift(box[0], box[2], pr[0], pr[2]), dy = shift(box[1], box[3], pr[1], pr[3]);
  pr = [pr[0] + dx, pr[1] + dy, pr[2] + dx, pr[3] + dy];
  const popRef = ctx.register(ctx.obj({Type: 'Annot', Subtype: 'Popup', Rect: pr.map(r3), F: 0, Open: false, Parent: noteRef, P: page.ref, NM: pdfText(uid()), M: pdfText(now)}));
  noteDict.set(PDFName.of('Popup'), popRef);
  return [noteRef, popRef];
}

function wrapLines(fk, text, size, style, maxW) {
  const out = [];
  const paras = text.replace(/\r\n?/g, '\n').split('\n');
  for (const p of paras) {
    if (out.length >= MAX_LINES) break;
    const toks = p.match(TOK_RE) || [];
    let line = '', wrapped = false;
    for (const t of toks) {
      if (out.length >= MAX_LINES) break;
      const space = /^\s+$/.test(t);
      if (!line && space && wrapped) continue;
      if (fk.width(line + t, size, style) <= maxW) { line += t; continue; }
      if (line.trim()) { out.push(line.replace(/\s+$/, '')); line = ''; wrapped = true; if (space) continue; }
      if (fk.width(t, size, style) <= maxW) { line = t; continue; }
      for (const ch of Array.from(t)) {
        if (line && fk.width(line + ch, size, style) > maxW) { out.push(line); line = ''; wrapped = true; if (out.length >= MAX_LINES) break; }
        line += ch;
      }
    }
    if (out.length < MAX_LINES) out.push(line.replace(/\s+$/, ''));
  }
  return out;
}
function buildFreeText(ctx, doc, page, n, now) {
  const fk = fontKit(doc);
  const R = rotationOf(page);
  const {W, H} = uprightBox(n.rect, R);
  const res = newRes();
  const pad = 2, style = {family: n.family, bold: n.bold, italic: n.italic};
  const lines = wrapLines(fk, n.text, n.size, style, Math.max(1, W - 2 * pad));
  let c = '';
  if (n.opacity < 1) c += `/${gsName(res, n.opacity, false)} gs\n`;
  const lh = fk.lineHeight(n.size);
  for (let i = 0; i < lines.length; i++) {
    const y = H - pad - fk.ascent(n.size) - i * lh;
    if (y + fk.ascent(n.size) < 0) break;               // fully below the box (clipped anyway)
    if (!lines[i]) continue;
    const w = fk.width(lines[i], n.size, style);
    const x = n.align === 'center' ? (W - w) / 2 : n.align === 'right' ? W - pad - w : pad;
    c += textOps(fk, res, lines[i], {x, y, size: n.size, family: n.family, bold: n.bold, italic: n.italic, color: n.color});
  }
  const ap = makeForm(ctx, [0, 0, W, H], c, res, rotMatrix(R));
  const d = baseDict(page, 'FreeText', n.rect, n, now, true);
  const fname = n.family === 'serif' ? 'TiRo' : n.family === 'mono' ? 'Cour' : 'Helv';
  d.DA = pdfText(`/${fname} ${f(n.size)} Tf ${rgb(n.color)} rg`);
  d.Q = n.align === 'center' ? 1 : n.align === 'right' ? 2 : 0;
  d.BS = {Type: 'Border', W: 0}; d.AP = {N: ap};
  return ctx.register(ctx.obj(d));
}

function buildStamp(ctx, doc, page, n, now) {
  const fk = fontKit(doc);
  const R = rotationOf(page);
  const {W, H} = uprightBox(n.rect, R);
  const res = newRes();
  const m = Math.min(W, H);
  const lw = Math.max(1, m * 0.06), rad = Math.min(m * 0.18, 12), k = 0.5523;
  const x0 = lw / 2, y0 = lw / 2, x1 = W - lw / 2, y1 = H - lw / 2;
  const r = Math.max(0, Math.min(rad, (x1 - x0) / 2, (y1 - y0) / 2));
  let c = '';
  if (n.opacity < 1) c += `/${gsName(res, n.opacity, false)} gs\n`;
  c += `${rgb(n.color)} RG ${f(lw)} w\n` +
    `${f(x0 + r)} ${f(y0)} m ${f(x1 - r)} ${f(y0)} l ${f(x1 - r + r * k)} ${f(y0)} ${f(x1)} ${f(y0 + r - r * k)} ${f(x1)} ${f(y0 + r)} c ` +
    `${f(x1)} ${f(y1 - r)} l ${f(x1)} ${f(y1 - r + r * k)} ${f(x1 - r + r * k)} ${f(y1)} ${f(x1 - r)} ${f(y1)} c ` +
    `${f(x0 + r)} ${f(y1)} l ${f(x0 + r - r * k)} ${f(y1)} ${f(x0)} ${f(y1 - r + r * k)} ${f(x0)} ${f(y1 - r)} c ` +
    `${f(x0)} ${f(y0 + r)} l ${f(x0)} ${f(y0 + r - r * k)} ${f(x0 + r - r * k)} ${f(y0)} ${f(x0 + r)} ${f(y0)} c h S\n`;
  const style = {family: 'sans', bold: true};
  const unit = fk.width(n.label, 1, style) || 1;
  const size = Math.max(1, Math.min(H * 0.55, (W - 2 * lw - Math.max(4, m * 0.2)) / unit));
  const tw = unit * size;
  c += textOps(fk, res, n.label, {x: (W - tw) / 2, y: (H - 0.72 * size) / 2, size, family: 'sans', bold: true, color: n.color});
  const ap = makeForm(ctx, [0, 0, W, H], c, res, rotMatrix(R));
  const d = baseDict(page, 'Stamp', n.rect, n, now, true);
  const key = n.label.replace(/[^A-Za-z]/g, '').toLowerCase();
  const std = STAMP_NAMES.find((s) => s.toLowerCase() === key);
  d.Name = std || (n.label.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 60) || 'Draft');
  d.C = n.color; d.AP = {N: ap};
  return ctx.register(ctx.obj(d));
}

function buildLink(ctx, doc, page, n, now) {
  const {PDFString, PDFName, PDFNull, PDFArray} = L();
  const d = {Type: 'Annot', Subtype: 'Link', Rect: n.rect.map(r3), F: 4, Border: [0, 0, 0], NM: pdfText(uid()), M: pdfText(now), P: page.ref};
  if (n.uri) d.A = {Type: 'Action', S: 'URI', URI: PDFString.of(n.uri.replace(/[\\()]/g, (c) => '\\' + c))};
  else {
    const dest = PDFArray.withContext(ctx);
    dest.push(doc.getPage(n.pageIndex).ref); dest.push(PDFName.of('XYZ')); dest.push(PDFNull); dest.push(PDFNull); dest.push(PDFNull);
    d.Dest = dest;
  }
  return ctx.register(ctx.obj(d));
}

function add(doc, pageIndex, items) {
  const page = getPage(doc, pageIndex);
  if (!Array.isArray(items)) items = [items];
  if (items.length > MAX_ITEMS) throw new Error(`Too many annotations at once (at most ${MAX_ITEMS}).`);
  const norm = items.map((it, k) => normalize(doc, it, k));
  const ctx = doc.context;
  const now = pdfDate(new Date());
  const out = [];
  for (const n of norm) {
    let refs;
    try {
      if (MARKUP_TEXT.includes(n.type)) refs = buildTextMarkup(ctx, page, n, now);
      else if (n.type === 'ink') refs = buildInk(ctx, page, n, now);
      else if (n.type === 'square' || n.type === 'circle') refs = buildShape(ctx, page, n, now);
      else if (n.type === 'line') refs = buildLine(ctx, page, n, now);
      else if (n.type === 'note') refs = buildNote(ctx, page, n, now);
      else if (n.type === 'freetext') refs = buildFreeText(ctx, doc, page, n, now);
      else if (n.type === 'stamp') refs = buildStamp(ctx, doc, page, n, now);
      else refs = buildLink(ctx, doc, page, n, now);
    } catch (e) {
      throw new Error(`Could not create the ${n.type} annotation: ${e && e.message ? e.message : e}`);
    }
    const arr = Array.isArray(refs) ? refs : [refs];
    for (const r of arr) page.node.addAnnot(r);
    out.push(arr[0]);
  }
  return out;
}

// ---- reading / removing -----------------------------------------------------------------------------------------
const key = (ref) => ref.objectNumber + ' ' + ref.generationNumber;
function annotsArray(page) {
  const {PDFName, PDFArray} = L();
  let a;
  try { a = page.node.lookup(PDFName.of('Annots')); } catch (e) { return null; }
  return a instanceof PDFArray ? a : null;
}
function numArr(o, n) {
  const {PDFArray, PDFNumber} = L();
  if (!(o instanceof PDFArray) || o.size() < n) return null;
  const v = [];
  for (let i = 0; i < n; i++) { const x = o.get(i); const y = x instanceof PDFNumber ? x.asNumber() : NaN; if (!isFinite(y)) return null; v.push(y); }
  return v;
}
function entries(doc, page) {
  const {PDFName, PDFRef, PDFDict, PDFNumber} = L();
  const ctx = doc.context, arr = annotsArray(page), out = [];
  if (!arr) return out;
  const n = Math.min(arr.size(), MAX_ANNOTS);
  for (let i = 0; i < n; i++) {
    const raw = arr.get(i);
    const ref = raw instanceof PDFRef ? raw : null;
    let dict = raw;
    try { if (ref) dict = ctx.lookup(ref); } catch (e) { dict = null; }
    if (!(dict instanceof PDFDict)) continue;
    let r = numArr(dict.lookup(PDFName.of('Rect')), 4);
    if (r) r = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
    const fl = dict.lookup(PDFName.of('F'));
    out.push({
      index: i, subtype: decode(dict.lookup(PDFName.of('Subtype'))), rect: r,
      contents: decode(dict.lookup(PDFName.of('Contents'))), author: decode(dict.lookup(PDFName.of('T'))),
      id: decode(dict.lookup(PDFName.of('NM'))), ref, flags: fl instanceof PDFNumber ? (fl.asNumber() | 0) : 0, dict,
    });
  }
  return out;
}
function list(doc, pageIndex) {
  const page = getPage(doc, pageIndex);
  return entries(doc, page).map(({dict, ...e}) => e);
}

function apRefs(ctx, dict, into) {
  const {PDFName, PDFDict, PDFRef} = L();
  let ap = dict.get(PDFName.of('AP'));
  if (ap instanceof PDFRef) { into.push(ap); ap = ctx.lookup(ap); }
  if (!(ap instanceof PDFDict)) return;
  for (const k of ['N', 'R', 'D']) {
    let v = ap.get(PDFName.of(k));
    if (v instanceof PDFRef) { into.push(v); v = ctx.lookup(v); }
    if (v instanceof PDFDict) {
      const ks = v.keys();
      for (let i = 0; i < ks.length && i < 64; i++) { const s = v.get(ks[i]); if (s instanceof PDFRef) into.push(s); }
    }
  }
}
// delete candidate objects that nothing outside the candidate set references
function collect(ctx, candidates) {
  const {PDFRef, PDFDict, PDFArray} = L();
  const cand = new Map();
  for (const r of candidates) if (r instanceof PDFRef) cand.set(key(r), r);
  if (!cand.size) return;
  const keep = new Set();
  let budget = MAX_SCAN_NODES;
  const walk = (o, depth, mark) => {
    if (--budget < 0 || depth > MAX_SCAN_DEPTH || !o) return;
    if (o instanceof PDFRef) { const k = key(o); if (cand.has(k)) mark(k); return; }
    if (o.dict instanceof PDFDict) o = o.dict;
    if (o instanceof PDFDict) { for (const [, v] of o.entries()) walk(v, depth + 1, mark); }
    else if (o instanceof PDFArray) { const n = o.size(); for (let i = 0; i < n; i++) walk(o.get(i), depth + 1, mark); }
  };
  const t = ctx.trailerInfo || {};
  const markOutside = (k) => keep.add(k);
  for (const v of [t.Root, t.Info, t.Encrypt, t.ID]) if (v) walk(v, 0, markOutside);
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (budget < 0) return;              // too big to be sure: delete nothing
    if (cand.has(key(ref))) continue;
    walk(obj, 0, markOutside);
  }
  if (budget < 0) return;
  // anything referenced by a kept candidate is kept too
  let queue = [...keep];
  while (queue.length) {
    const next = [];
    for (const k of queue) {
      let o; try { o = ctx.lookup(cand.get(k)); } catch (e) { o = null; }
      walk(o, 0, (kk) => { if (!keep.has(kk)) { keep.add(kk); next.push(kk); } });
    }
    queue = next;
  }
  for (const [k, r] of cand) if (!keep.has(k)) { try { ctx.delete(r); } catch (e) {} }
}
// remove the given entries (and their popups) from the page; returns list of removed annotation refs
function dropEntries(doc, page, all, killSet, withAP) {
  const {PDFName, PDFRef, PDFDict} = L();
  const ctx = doc.context, arr = annotsArray(page);
  const kill = new Set(killSet);
  const byKey = new Map();
  for (const e of all) if (e.ref) byKey.set(key(e.ref), e);
  for (const e of all) {
    if (!kill.has(e.index)) continue;
    const pop = e.dict.get(PDFName.of('Popup'));
    if (pop instanceof PDFRef && byKey.has(key(pop))) kill.add(byKey.get(key(pop)).index);
  }
  for (const e of all) {        // popups whose parent goes, and parents of popups removed alone
    const par = e.dict.get(PDFName.of('Parent'));
    if (e.subtype === 'Popup' && par instanceof PDFRef && byKey.has(key(par))) {
      const pe = byKey.get(key(par));
      if (kill.has(pe.index)) kill.add(e.index);
      else if (kill.has(e.index)) { const pp = pe.dict.get(PDFName.of('Popup')); if (pp instanceof PDFRef && e.ref && key(pp) === key(e.ref)) pe.dict.delete(PDFName.of('Popup')); }
    }
  }
  const cands = [];
  const idx = [...kill].sort((a, b) => b - a);
  for (const i of idx) {
    const e = all.find((x) => x.index === i);
    if (!e) continue;
    if (e.ref) cands.push(e.ref);
    if (withAP) apRefs(ctx, e.dict, cands);
    const pop = e.dict.get(PDFName.of('Popup'));
    if (pop instanceof PDFRef) cands.push(pop);
    if (arr && i < arr.size()) arr.remove(i);
  }
  collect(ctx, cands);
  return kill.size;
}

function remove(doc, pageIndex, predicate) {
  const page = getPage(doc, pageIndex);
  if (typeof predicate !== 'function') throw new Error('remove needs a function that picks the annotations to delete.');
  const all = entries(doc, page);
  const chosen = [];
  for (const e of all) {
    let ok;
    try { ok = predicate({index: e.index, subtype: e.subtype, rect: e.rect, contents: e.contents, author: e.author, id: e.id, ref: e.ref, flags: e.flags, dict: e.dict}); }
    catch (err) { throw new Error('The annotation filter failed: ' + (err && err.message ? err.message : err)); }
    if (ok) chosen.push(e.index);
  }
  if (!chosen.length) return 0;
  dropEntries(doc, page, all, chosen, true);
  return chosen.length;
}

// ---- flatten ------------------------------------------------------------------------------------------------------
function normalAppearance(ctx, dict) {
  const {PDFName, PDFDict, PDFRef} = L();
  const Stream = L().PDFStream;
  let ap = dict.lookup(PDFName.of('AP'));
  if (!(ap instanceof PDFDict)) return null;
  let nRaw = ap.get(PDFName.of('N'));
  let nv = nRaw instanceof PDFRef ? ctx.lookup(nRaw) : nRaw;
  if (nv instanceof Stream) return nRaw instanceof PDFRef ? {ref: nRaw, stream: nv} : {ref: ctx.register(nv), stream: nv};
  if (nv instanceof PDFDict) {
    const as = dict.lookup(PDFName.of('AS'));
    if (!(as instanceof PDFName)) return null;
    const sRaw = nv.get(as);
    const s = sRaw instanceof PDFRef ? ctx.lookup(sRaw) : sRaw;
    if (s instanceof Stream) return sRaw instanceof PDFRef ? {ref: sRaw, stream: s} : {ref: ctx.register(s), stream: s};
  }
  return null;
}
function placement(bbox, m, rect) {
  const pts = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
  const sx = maxx - minx > 1e-9 ? (rect[2] - rect[0]) / (maxx - minx) : 1;
  const sy = maxy - miny > 1e-9 ? (rect[3] - rect[1]) / (maxy - miny) : 1;
  return [sx, 0, 0, sy, rect[0] - minx * sx, rect[1] - miny * sy];
}
// a then b (row-vector convention: p * a * b)
function mul(a, b) {
  return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
}
function flattenPage(doc, page) {
  const {PDFName, PDFRef, PDFArray} = L();
  const ctx = doc.context;
  const R = rotationOf(page);
  const all = entries(doc, page);
  const kill = [];
  let ops = '';
  for (const e of all) {
    if (e.subtype === 'Popup' || e.subtype === 'Link' || e.subtype === 'Widget') continue;
    if (e.flags & (2 | 32)) continue;
    if (!e.rect || !e.rect.every((v) => Math.abs(v) < 1e7)) continue;
    const ap = normalAppearance(ctx, e.dict);
    if (!ap) continue;
    const sd = ap.stream.dict;
    const st = sd.lookup(PDFName.of('Subtype'));
    if (st instanceof PDFName && st.decodeText() !== 'Form') continue;
    if (!st) { sd.set(PDFName.of('Type'), PDFName.of('XObject')); sd.set(PDFName.of('Subtype'), PDFName.of('Form')); }
    let bbox = numArr(sd.lookup(PDFName.of('BBox')), 4);
    if (!bbox) continue;
    bbox = [Math.min(bbox[0], bbox[2]), Math.min(bbox[1], bbox[3]), Math.max(bbox[0], bbox[2]), Math.max(bbox[1], bbox[3])];
    const m = numArr(sd.lookup(PDFName.of('Matrix')), 6) || [1, 0, 0, 1, 0, 0];
    let A = placement(bbox, m, e.rect);
    // NoRotate (and Text, which implies it): viewers turn the appearance against the page rotation about the rect's
    // top-left corner so it stays upright; do the same when burning it in.
    if (R && (e.subtype === 'Text' || (e.flags & 16))) {
      const t = rotMatrix(R), px = e.rect[0], py = e.rect[3];
      A = mul(mul(A, [1, 0, 0, 1, -px, -py]), [t[0], t[1], t[2], t[3], px, py]);
    }
    if (!A.every(isFinite)) continue;
    const name = page.node.newXObject('PEFlat', ap.ref);
    ops += `q ${A.map((v) => String(Math.round(v * 1e5) / 1e5)).join(' ')} cm ${name.toString()} Do Q\n`;
    kill.push(e.index);
  }
  if (!kill.length) return 0;
  // wrap the existing content in q..Q and append the appearances
  const node = page.node, C = PDFName.of('Contents');
  const cur = node.get(C);
  let parts = [];
  if (cur instanceof PDFRef) { const v = ctx.lookup(cur); parts = v instanceof PDFArray ? v.asArray() : [cur]; }
  else if (cur instanceof PDFArray) parts = cur.asArray();
  const pre = ctx.register(ctx.stream('q\n'));
  const post = ctx.register(ctx.flateStream('Q\n' + ops));
  node.set(C, ctx.obj([pre, ...parts, post]));
  dropEntries(doc, page, all, kill, false);
  return kill.length;
}
function flatten(doc, pageIndices) {
  checkDoc(doc);
  const n = doc.getPageCount();
  let pages;
  if (pageIndices === undefined || pageIndices === null) pages = [...Array(n).keys()];
  else {
    if (!Array.isArray(pageIndices)) pageIndices = [pageIndices];
    pages = [...new Set(pageIndices)].slice(0, 100000);
    for (const p of pages) if (!Number.isInteger(p) || p < 0 || p >= n) throw new Error(`Page number ${Number.isInteger(p) ? p + 1 : String(p)} does not exist (the document has ${n} pages).`);
  }
  let count = 0;
  for (const p of pages) count += flattenPage(doc, doc.getPage(p));
  return count;
}

PE.annots = {add, list, remove, flatten};
})();
