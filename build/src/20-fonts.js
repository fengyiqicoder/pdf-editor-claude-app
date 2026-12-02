/* 20-fonts.js — text drawing with real (extractable) text for any Unicode string, no network.
 *
 * Design: every string is split into grapheme clusters. Clusters whose code points are all in WinAnsi go to one of
 * the PDF standard 14 fonts (Helvetica / Times / Courier + bold/italic). Every other cluster (CJK, Cyrillic, emoji,
 * combining sequences, symbols...) goes to a per-document "Unicode fallback" Type 3 font: one glyph per used cluster,
 * drawn by rasterising the cluster with canvas from the system font stack into a 1-bit /ImageMask (d1 glyph, so the
 * fill colour comes from the text colour), Flate compressed, cropped to the ink box, with measured advance widths and a
 * ToUnicode CMap, so the text stays selectable / searchable / extractable. Type 3 codes are single bytes, so a style
 * uses as many Type 3 font objects as needed (<= 254 glyphs each; code 32 is never used so Tw cannot touch them).
 * Codes, widths and font refs are assigned at draw time (sync); glyph rasterisation + font objects are written in
 * the async finalize(). pdfDoc.save()/saveAsBase64() are wrapped so they await finalize() automatically.
 *
 * API
 *  PE.fonts.attach(pdfDoc, {glyphPx=128}) -> fk          one per PDFDocument (WeakMap cache; options only on first call)
 *   fk.font(family='sans'|'serif'|'mono', bold=false, italic=false) -> PDFFont (standard, embedStandardFont)
 *   fk.width(text, size, style={family,bold,italic,charSpacing,wordSpacing}) -> pt, identical to what draw() advances
 *   fk.draw(page, text, {x, y, size=12, family, bold, italic, color:[r,g,b] 0..1, opacity, renderMode:0|3,
 *                        rotate (deg, about x,y), charSpacing, wordSpacing})   one line, baseline at y
 *   fk.ops(text, opts) -> {operators:[PDFOperator], resources:{fonts:{name:ref}, extGStates:{name:ref}}}
 *        (same as draw; the operators are wrapped in q..Q. Resource names are stable per document: /PEs<obj> for
 *         standard fonts, /PEt<obj> for Type 3 fonts, /PEa<alpha> for opacity states)
 *   fk.addResources(pageOrNode, resources)  registers a resources object on a PDFPage / PDFPageLeaf
 *   fk.ascent(size) = 0.9*size, fk.descent(size) = -0.25*size (negative, pdf-lib convention), fk.lineHeight(size) = 1.2*size
 *   fk.split(text, style) -> [{std:true,text} | {std:false,clusters:[...]}]  (exposed for layout / debugging)
 *   await fk.finalize()   idempotent; may be called again after more draw() calls (re-writes the Type 3 fonts)
 *   fk.stats() -> {glyphs, type3Fonts, rasterMs}
 *  PE.fonts.canEncodeStandard(text) -> bool  (every char is WinAnsi-encodable)
 *  PE.fonts.cssStack(family, forCanvas) -> CSS font-family list used for the fallback glyphs
 * Tabs are drawn as 4 spaces; other C0/C1 control characters are dropped.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const L = () => window.PDFLib;

// ---- WinAnsi ---------------------------------------------------------------------------------------------------
const WIN_EXTRA = [0x20AC,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,0x02C6,0x2030,0x0160,0x2039,0x0152,0x017D,
  0x2018,0x2019,0x201C,0x201D,0x2022,0x2013,0x2014,0x02DC,0x2122,0x0161,0x203A,0x0153,0x017E,0x0178];
const WIN = new Set(WIN_EXTRA);
for (let c = 0x20; c <= 0x7E; c++) WIN.add(c);
for (let c = 0xA0; c <= 0xFF; c++) WIN.add(c);
const winOK = (cp) => WIN.has(cp);
const ASCII_RE = /^[\x20-\x7e]*$/;
const RTL_RE = /^[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const CTRL_RE = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f​﻿]/g;  // drop controls, ZWSP, BOM (tab handled)
function clean(text) {
  text = String(text == null ? '' : text);
  if (ASCII_RE.test(text)) return text;
  return text.replace(/\t/g, '    ').replace(CTRL_RE, '');
}
function canEncodeStandard(text) {
  text = String(text == null ? '' : text);
  if (ASCII_RE.test(text)) return true;
  for (const ch of text) if (!winOK(ch.codePointAt(0))) return false;
  return true;
}

let segmenter = null;
try { segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'}); } catch (e) { segmenter = null; }
function clusters(text) {
  if (segmenter) { const out = []; for (const s of segmenter.segment(text)) out.push(s.segment); return out; }
  // fallback: code points, attaching combining marks / ZWJ / variation selectors to the previous cluster
  const out = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const join = (cp >= 0x300 && cp <= 0x36F) || cp === 0x200D || (cp >= 0xFE00 && cp <= 0xFE0F) || (cp >= 0x1F3FB && cp <= 0x1F3FF);
    if (join && out.length) out[out.length - 1] += ch; else if (out.length && out[out.length - 1].endsWith('‍')) out[out.length - 1] += ch; else out.push(ch);
  }
  return out;
}
// split text into standard / fallback segments
function split(text) {
  text = clean(text);
  if (!text) return [];
  if (ASCII_RE.test(text)) return [{std: true, text}];
  const segs = []; let cur = null;
  for (const cl of clusters(text)) {
    let std = true;
    for (const ch of cl) if (!winOK(ch.codePointAt(0))) { std = false; break; }
    if (std) { if (cur && cur.std) cur.text += cl; else { cur = {std: true, text: cl}; segs.push(cur); } }
    else if (cur && !cur.std) {
      // right-to-left scripts (Arabic, Hebrew, Syriac...) are kept as whole words so canvas shapes and orders them
      const lastCl = cur.clusters[cur.clusters.length - 1];
      if (RTL_RE.test(cl) && RTL_RE.test(lastCl) && lastCl.length < 64) cur.clusters[cur.clusters.length - 1] = lastCl + cl;
      else cur.clusters.push(cl);
    } else { cur = {std: false, clusters: [cl]}; segs.push(cur); }
  }
  return segs;
}

// ---- system font stacks for fallback glyphs -----------------------------------------------------------------
const STACK = {
  sans: '"PingFang SC","Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK SC","Source Han Sans SC","Microsoft YaHei","Malgun Gothic","Apple SD Gothic Neo","Noto Sans","Segoe UI","Helvetica Neue",Arial,"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Segoe UI Symbol","Apple Symbols",sans-serif',
  serif: '"Songti SC","STSong","Hiragino Mincho ProN","Noto Serif CJK SC","Source Han Serif SC","SimSun","Batang","Noto Serif","Times New Roman",Times,"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Segoe UI Symbol",serif',
  mono: 'Menlo,Consolas,"DejaVu Sans Mono","PingFang SC","Hiragino Sans","Noto Sans CJK SC","Microsoft YaHei","Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",monospace',
};
const fam = (f) => (f === 'serif' || f === 'mono') ? f : 'sans';
const cssStack = (family) => STACK[fam(family)];
const styleKey = (s) => fam(s && s.family) + (s && s.bold ? 'B' : '') + (s && s.italic ? 'I' : '');
const cssFont = (key, px) => (key.includes('I') ? 'italic ' : '') + (key.includes('B') ? 'bold ' : '') + px + 'px ' + STACK[key.replace(/[BI]/g, '')];

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') { try { return new OffscreenCanvas(w, h); } catch (e) {} }
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
let measureCtx = null;
const MEASURE_PX = 200;
function measureUnits(key, cl) {     // advance width in 1/1000 em
  if (!measureCtx) measureCtx = makeCanvas(8, 8).getContext('2d');
  measureCtx.font = cssFont(key, MEASURE_PX);
  const w = measureCtx.measureText(cl).width;
  return Math.max(0, Math.round(w / MEASURE_PX * 1000));
}

// ---- standard fonts ---------------------------------------------------------------------------------------------
const STD_NAMES = {
  sans: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'],
  serif: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'],
  mono: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'],
};

const cache = new WeakMap();

function hex2(n) { return (n < 16 ? '0' : '') + n.toString(16).toUpperCase(); }
function utf16hex(s) { let h = ''; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h += c.toString(16).toUpperCase().padStart(4, '0'); } return h; }
const yieldNow = () => new Promise(r => setTimeout(r, 0));
const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
const r4 = (v) => Math.round(v * 10000) / 10000;

function attach(pdfDoc, options) {
  if (!pdfDoc || !pdfDoc.context) throw new Error('PE.fonts.attach needs a pdf-lib PDFDocument');
  let fk = cache.get(pdfDoc);
  if (fk) return fk;
  const PDFLib = L();
  const {PDFName, PDFHexString, PDFOperator, PDFOperatorNames: Ops} = PDFLib;
  const ctx = pdfDoc.context;
  const glyphPx = Math.max(32, Math.min(512, (options && options.glyphPx) | 0 || 128));
  const stdFonts = new Map();       // name -> PDFFont
  const widthCache = new Map();     // key + '\u0000' + cluster -> units
  const families = new Map();       // styleKey -> {key, slots:[slot], map: Map(cluster -> {slot, code})}
  const alphaStates = new Map();    // alpha -> {name, ref}
  const rasterCache = new Map();    // styleKey \0 cluster -> {w,h,llx,lly,bytes(Uint8Array flate)} | null(empty)
  let rasterMs = 0, finalizing = null, dirty = false;

  function font(family, bold, italic) {
    const n = STD_NAMES[fam(family)][(bold ? 1 : 0) + (italic ? 2 : 0)];
    let f = stdFonts.get(n);
    if (!f) { f = pdfDoc.embedStandardFont(n); stdFonts.set(n, f); }
    return f;
  }
  const stdName = (f) => 'PEs' + f.ref.objectNumber;

  function fallbackUnits(key, cl) {
    const k = key + '\u0000' + cl;
    let u = widthCache.get(k);
    if (u === undefined) { u = measureUnits(key, cl); if (widthCache.size > 200000) widthCache.clear(); widthCache.set(k, u); }
    return u;
  }
  function family(key) {
    let f = families.get(key);
    if (!f) { f = {key, slots: [], map: new Map()}; families.set(key, f); }
    return f;
  }
  function codeFor(key, cl) {
    const f = family(key);
    let e = f.map.get(cl);
    if (e) return e;
    let slot = f.slots[f.slots.length - 1];
    if (!slot || slot.next > 255) {
      slot = {ref: ctx.nextRef(), codes: [], next: 1, written: -1};
      slot.name = 'PEt' + slot.ref.objectNumber;
      f.slots.push(slot);
    }
    const code = slot.next++;
    if (slot.next === 32) slot.next = 33;
    slot.codes[code] = cl;
    e = {slot, code, units: fallbackUnits(key, cl)};
    f.map.set(cl, e);
    dirty = true;
    return e;
  }

  function width(text, size, style) {
    style = style || {};
    size = num(size, 12);
    const segs = split(text);
    if (!segs.length) return 0;
    const key = styleKey(style);
    const cs = num(style.charSpacing, 0), ws = num(style.wordSpacing, 0);
    let w = 0, n = 0, spaces = 0;
    const f = font(style.family, style.bold, style.italic);
    for (const s of segs) {
      if (s.std) {
        w += f.widthOfTextAtSize(s.text, size); n += s.text.length;
        if (ws) for (let i = 0; i < s.text.length; i++) if (s.text.charCodeAt(i) === 32) spaces++;
      } else {
        for (const cl of s.clusters) { w += fallbackUnits(key, cl) / 1000 * size; n++; }
      }
    }
    return w + cs * n + ws * spaces;
  }

  function alphaState(a) {
    a = Math.round(Math.max(0, Math.min(1, a)) * 1000) / 1000;
    let s = alphaStates.get(a);
    if (!s) {
      const ref = ctx.register(ctx.obj({Type: 'ExtGState', ca: a, CA: a}));
      s = {name: 'PEa' + Math.round(a * 1000), ref};
      alphaStates.set(a, s);
    }
    return s;
  }
  const op = (o, args) => PDFOperator.of(o, args || []);
  const N = (v) => PDFLib.asPDFNumber(r4(v));

  function ops(text, o) {
    o = o || {};
    const size = num(o.size, 12);
    const x = num(o.x, 0), y = num(o.y, 0);
    const segs = split(text);
    const res = {fonts: {}, extGStates: {}};
    const operators = [];
    if (!segs.length) return {operators, resources: res};
    const key = styleKey(o);
    const f = font(o.family, o.bold, o.italic);
    const col = Array.isArray(o.color) ? o.color : [0, 0, 0];
    operators.push(op(Ops.PushGraphicsState));
    const opac = num(o.opacity, 1);
    const mode = o.renderMode === 3 ? 3 : 0;
    if (opac < 1 || mode === 3) {
      const st = alphaState(mode === 3 ? 0 : opac);   // invisible text also gets alpha 0 (belt and braces for Type 3)
      res.extGStates[st.name] = st.ref;
      operators.push(op(Ops.SetGraphicsStateParams, [PDFName.of(st.name)]));
    }
    operators.push(op(Ops.NonStrokingColorRgb, [N(clamp01(col[0])), N(clamp01(col[1])), N(clamp01(col[2]))]));
    operators.push(op(Ops.BeginText));
    if (mode === 3) operators.push(op(Ops.SetTextRenderingMode, [N(3)]));
    if (num(o.charSpacing, 0)) operators.push(op(Ops.SetCharacterSpacing, [N(o.charSpacing)]));
    if (num(o.wordSpacing, 0)) operators.push(op(Ops.SetWordSpacing, [N(o.wordSpacing)]));
    const rad = num(o.rotate, 0) * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    operators.push(op(Ops.SetTextMatrix, [N(c), N(s), N(-s), N(c), N(x), N(y)]));
    let curFont = null;
    for (const sg of segs) {
      if (sg.std) {
        const nm = stdName(f); res.fonts[nm] = f.ref;
        if (curFont !== nm) { operators.push(op(Ops.SetFontAndSize, [PDFName.of(nm), N(size)])); curFont = nm; }
        operators.push(op(Ops.ShowText, [f.encodeText(sg.text)]));
      } else {
        let hex = '', slot = null;
        const flush = () => {
          if (!hex) return;
          res.fonts[slot.name] = slot.ref;
          if (curFont !== slot.name) { operators.push(op(Ops.SetFontAndSize, [PDFName.of(slot.name), N(size)])); curFont = slot.name; }
          operators.push(op(Ops.ShowText, [PDFHexString.of(hex)]));
          hex = '';
        };
        for (const cl of sg.clusters) {
          const e = codeFor(key, cl);
          if (slot && e.slot !== slot) flush();
          slot = e.slot; hex += hex2(e.code);
        }
        flush();
      }
    }
    operators.push(op(Ops.EndText));
    operators.push(op(Ops.PopGraphicsState));
    return {operators, resources: res};
  }
  function clamp01(v) { v = +v; return isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; }

  function addResources(target, resources) {
    const node = target && target.node ? target.node : target;
    if (!node || !resources) return;
    for (const [n, ref] of Object.entries(resources.fonts || {})) node.setFontDictionary(PDFName.of(n), ref);
    for (const [n, ref] of Object.entries(resources.extGStates || {})) node.setExtGState(PDFName.of(n), ref);
  }
  function draw(page, text, o) {
    const r = ops(text, o);
    if (!r.operators.length) return;
    addResources(page, r.resources);
    page.pushOperators(...r.operators);
  }

  // ---- rasterisation + Type 3 objects ---------------------------------------------------------------------------
  let rc = null, rctx = null, rW = 0, rH = 0;
  function raster(key, cl, units) {
    const em = glyphPx;
    const padX = Math.ceil(em * 0.5);
    const W = Math.min(4096, Math.ceil(Math.max(units, 1000) / 1000 * em * 1.6) + 2 * padX);
    const H = Math.ceil(em * 2);
    if (!rc || W > rW || H > rH) { rW = Math.max(W, rW); rH = Math.max(H, rH); rc = makeCanvas(rW, rH); rctx = rc.getContext('2d', {willReadFrequently: true}); }
    const g = rctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, rW, rH);
    g.font = cssFont(key, em);
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#000';
    const base = Math.round(em * 1.35);         // baseline row from the top
    g.fillText(cl, padX, base);
    const img = g.getImageData(0, 0, W, H).data;
    // ink box; use luminance*alpha so colour emoji become solid silhouettes
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    const ink = new Uint8Array(W * H);
    for (let yy = 0; yy < H; yy++) {
      for (let xx = 0; xx < W; xx++) {
        const i = (yy * W + xx) * 4, a = img[i + 3];
        if (a >= 100) {
          // dark or saturated pixels count as ink; very light pixels inside colour emoji also count (alpha based)
          ink[yy * W + xx] = 1;
          if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
        }
      }
    }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, rowBytes = (w + 7) >> 3;
    const scale = 1000 / em;
    const box = {w, h, llx: (x0 - padX) * scale, lly: (base - (y1 + 1)) * scale, urx: (x1 + 1 - padX) * scale, ury: (base - y0) * scale};
    // colour glyph (emoji)? -> keep it in colour as a d0 glyph with an RGB image + soft mask
    let colourful = 0;
    for (let i = 0; i < img.length && colourful < 8; i += 4) {
      if (img[i + 3] < 128) continue;
      const mx = Math.max(img[i], img[i + 1], img[i + 2]), mn = Math.min(img[i], img[i + 1], img[i + 2]);
      if (mx - mn > 48 || mn > 96) colourful++;
    }
    if (colourful >= 8) {
      const rgb = new Uint8Array(w * h * 3), alpha = new Uint8Array(w * h);
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        const si = ((y0 + yy) * W + x0 + xx) * 4, di = yy * w + xx, a = img[si + 3];
        alpha[di] = a;
        if (a) { rgb[di * 3] = Math.min(255, Math.round(img[si] * 255 / a)); rgb[di * 3 + 1] = Math.min(255, Math.round(img[si + 1] * 255 / a)); rgb[di * 3 + 2] = Math.min(255, Math.round(img[si + 2] * 255 / a)); }
      }
      return Object.assign(box, {rgb, alpha});
    }
    const bits = new Uint8Array(rowBytes * h).fill(0xFF);      // 1 = no paint, 0 = paint (ImageMask, Decode [0 1])
    for (let yy = 0; yy < h; yy++) {
      const src = (y0 + yy) * W + x0, dst = yy * rowBytes;
      for (let xx = 0; xx < w; xx++) if (ink[src + xx]) bits[dst + (xx >> 3)] &= ~(0x80 >> (xx & 7));
    }
    return Object.assign(box, {bits});
  }

  async function writeSlot(f, slot) {
    const charProcs = {}, diffs = [], widths = [], xobj = {};
    let first = 255, last = 0;
    let bx0 = 0, by0 = -250, bx1 = 1000, by1 = 900;
    let tick = performance.now();
    for (let code = 1; code < slot.next; code++) {
      const cl = slot.codes[code]; if (cl === undefined) continue;
      first = Math.min(first, code); last = Math.max(last, code);
    }
    // poppler (pdftotext) guesses a Type 3 font's scale from the width of a glyph named 'm' (expected 0.6 em), else
    // from any glyph (expected 0.5 em) - which would double the apparent size of CJK text and break line grouping.
    // Code 32 is never used for text, so it carries an empty /m glyph of width 600 to keep that heuristic at 1.0.
    first = Math.min(first, 32); last = Math.max(last, 32);
    for (let code = first; code <= last; code++) {
      if (code === 32) {
        widths.push(600); diffs.push(32, PDFName.of('m'));
        charProcs.m = slot.mProc || (slot.mProc = ctx.register(ctx.stream(new TextEncoder().encode('600 0 0 0 0 0 d1'))));
        continue;
      }
      const cl = slot.codes[code];
      if (cl === undefined) { widths.push(0); continue; }
      const e = f.map.get(cl);
      widths.push(e.units);
      const gname = 'g' + hex2(code);
      diffs.push(code, PDFName.of(gname));
      const rk = f.key + '\u0000' + cl;
      let gr = rasterCache.get(rk);
      if (gr === undefined) {
        const t0 = performance.now();
        const r = raster(f.key, cl, e.units);
        if (!r) gr = null;
        else {
          let imgRef;
          if (r.rgb) {
            const sm = ctx.register(ctx.flateStream(r.alpha, {Type: 'XObject', Subtype: 'Image', Width: r.w, Height: r.h, ColorSpace: 'DeviceGray', BitsPerComponent: 8}));
            imgRef = ctx.register(ctx.flateStream(r.rgb, {Type: 'XObject', Subtype: 'Image', Width: r.w, Height: r.h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: sm}));
          } else imgRef = ctx.register(ctx.flateStream(r.bits, {Type: 'XObject', Subtype: 'Image', Width: r.w, Height: r.h, ImageMask: true, BitsPerComponent: 1}));
          gr = {imgRef, colour: !!r.rgb, llx: Math.floor(r.llx), lly: Math.floor(r.lly), urx: Math.ceil(r.urx), ury: Math.ceil(r.ury), sx: r4(r.urx - r.llx), sy: r4(r.ury - r.lly), ox: r4(r.llx), oy: r4(r.lly)};
        }
        rasterCache.set(rk, gr);
        rasterMs += performance.now() - t0;
      }
      let proc;
      if (!gr) proc = `${e.units} 0 0 0 0 0 d1`;
      else {
        const iname = 'I' + hex2(code);
        xobj[iname] = gr.imgRef;
        proc = (gr.colour ? `${e.units} 0 d0\nq` : `${e.units} 0 ${gr.llx} ${gr.lly} ${gr.urx} ${gr.ury} d1\nq`) + ` ${gr.sx} 0 0 ${gr.sy} ${gr.ox} ${gr.oy} cm /${iname} Do Q`;
        bx0 = Math.min(bx0, gr.llx); by0 = Math.min(by0, gr.lly); bx1 = Math.max(bx1, gr.urx); by1 = Math.max(by1, gr.ury);
      }
      charProcs[gname] = ctx.register(ctx.stream(new TextEncoder().encode(proc)));
      if (performance.now() - tick > 40) { await yieldNow(); tick = performance.now(); }
    }
    // ToUnicode
    const entries = [];
    // RTL words are one glyph drawn in visual order, so (like any visual-order PDF) their Unicode is stored reversed;
    // bidi-aware extractors (pdftotext, mupdf, pdf.js) then return logical order.
    for (let code = first; code <= last; code++) { const cl = slot.codes[code]; if (cl !== undefined) entries.push(`<${hex2(code)}> <${utf16hex(RTL_RE.test(cl) && cl.length > 1 ? clusters(cl).reverse().join('') : cl)}>`); }
    let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /PE-Fallback-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n';
    for (let i = 0; i < entries.length; i += 100) {
      const chunk = entries.slice(i, i + 100);
      cmap += `${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar\n`;
    }
    cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
    const toUni = ctx.register(ctx.flateStream(new TextEncoder().encode(cmap)));
    const cp = ctx.obj({});
    for (const [k, v] of Object.entries(charProcs)) cp.set(PDFName.of(k), v);
    const xo = ctx.obj({});
    for (const [k, v] of Object.entries(xobj)) xo.set(PDFName.of(k), v);
    const dict = ctx.obj({
      Type: 'Font', Subtype: 'Type3', Name: slot.name,
      FontBBox: [bx0, by0, bx1, by1], FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: cp, Encoding: ctx.obj({Type: 'Encoding', Differences: ctx.obj(diffs)}),
      FirstChar: first, LastChar: last, Widths: ctx.obj(widths),
      Resources: ctx.obj({XObject: xo}), ToUnicode: toUni,
    });
    // remove the previous version's char procs / cmap if re-writing (keeps the file small after repeated finalize)
    if (slot.oldRefs) for (const r of slot.oldRefs) ctx.delete(r);
    slot.oldRefs = [toUni, ...Object.entries(charProcs).filter(([k]) => k !== 'm').map(([, v]) => v)];
    ctx.assign(slot.ref, dict);
    slot.written = slot.next;
  }

  async function doFinalize() {
    try { if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 500))]); } catch (e) {}
    for (const f of families.values())
      for (const slot of f.slots) if (slot.written !== slot.next) await writeSlot(f, slot);
  }
  async function finalize() {
    while (finalizing) await finalizing;
    let pending = false;
    for (const f of families.values()) for (const s of f.slots) if (s.written !== s.next) pending = true;
    if (!pending) return;
    finalizing = doFinalize().finally(() => { finalizing = null; });
    await finalizing;
  }

  function stats() {
    let glyphs = 0, t3 = 0;
    for (const f of families.values()) { glyphs += f.map.size; t3 += f.slots.length; }
    return {glyphs, type3Fonts: t3, rasterMs: Math.round(rasterMs)};
  }

  fk = {
    font, width, draw, ops, addResources, finalize, stats,
    split: (t) => split(t),
    ascent: (s) => num(s, 12) * 0.9, descent: (s) => -num(s, 12) * 0.25, lineHeight: (s) => num(s, 12) * 1.2,
    glyphPx,
  };
  // make save() safe even if the caller forgets finalize()
  for (const m of ['save', 'saveAsBase64']) {
    const orig = pdfDoc[m];
    if (typeof orig === 'function') pdfDoc[m] = async function (...a) { await finalize(); return orig.apply(pdfDoc, a); };
  }
  cache.set(pdfDoc, fk);
  return fk;
}

PE.fonts = {attach, canEncodeStandard, cssStack, split: (t) => split(t)};
})();
