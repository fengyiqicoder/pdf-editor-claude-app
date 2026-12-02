/* 23-convert-from.js — PDF -> images / text / Markdown / HTML / DOCX, and image extraction.
 * Inputs are a pdf.js PDFDocumentProxy unless stated. Long work yields to the event loop and honours
 * {onProgress(fraction,label), signal} (an aborted signal rejects with Error('Cancelled')).
 *
 * PE.convertFrom.toImages(pdfjsDoc, pageNumbers1Based?, {format:'png'|'jpeg'|'webp', dpi:150, quality:0.9,
 *        background:'#ffffff', onProgress, signal}) -> Promise<[{name:'page-1.png', blob, width, height, dpi}]>
 *     PNG carries a pHYs chunk with the DPI, JPEG a JFIF APP0 density in dots per inch. Pages whose bitmap would exceed
 *     ~100 M pixels (or 16384 px a side) are rendered at a lower DPI (reported in .dpi). Default: all pages.
 * PE.convertFrom.toText(pdfjsDoc, {pageBreaks:true, onProgress, signal}) -> Promise<string>
 *     Reading-order lines (top-to-bottom, left-to-right, with simple two-column detection); a blank line between
 *     paragraphs; "--- Page N ---" before each page when pageBreaks.
 * PE.convertFrom.toMarkdown(pdfjsDoc, opts) -> Promise<string>   headings from font size (up to 3 levels above the body
 *     size), bullet/numbered lists, paragraphs joined (de-hyphenated), bold and italic (from font names).
 * PE.convertFrom.toHTML(pdfjsDoc, opts) -> Promise<string>   full escaped HTML document, one <section id="page-N"> per
 *     page, <h1>-<h3>, <p>, <ul>/<ol>, <strong>/<em>.
 * PE.convertFrom.toDocx(pdfjsDoc, opts) -> Promise<Uint8Array>  minimal valid .docx (JSZip): styles Normal,
 *     Heading1-3, ListParagraph, real bullet numbering, bold/italic runs, page breaks between PDF pages, page size
 *     from page 1.
 * PE.convertFrom.extractImages(pdfLibDoc, {onProgress, signal}) -> Promise<Array<{name, bytes, mime, page, width, height}>>
 *     The returned array also has .images (itself) and .skipped (count), so `const {images, skipped} = await ...` works.
 *     DCT -> .jpg as stored; JPX -> .jp2 as stored; Flate/LZW/RunLength/ASCII (with PNG/TIFF predictors) Gray / RGB /
 *     CMYK (converted) / ICCBased / Indexed, 1/2/4/8/16-bit, and 1-bit image masks -> .png (soft mask applied as alpha
 *     when it matches). JBIG2, CCITT, Separation/DeviceN/Lab, inline images are skipped and counted.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};

const yieldNow = () => new Promise(r => setTimeout(r, 0));
const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
const abortCheck = (o) => { if (o && o.signal && o.signal.aborted) throw new Error('Cancelled'); };
const report = (o, f, label) => { if (o && typeof o.onProgress === 'function') try { o.onProgress(Math.max(0, Math.min(1, f)), label); } catch (e) {} };
function needDoc(d) { if (!d || typeof d.getPage !== 'function' || !d.numPages) throw new Error('No PDF document is open.'); }

// ---- PNG / JPEG helpers -----------------------------------------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes, start, end) { let c = 0xFFFFFFFF; for (let i = start; i < end; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}
const concat = (parts) => { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };
function physChunk(dpi) { const ppm = Math.round(dpi / 0.0254); const d = new Uint8Array(9); const dv = new DataView(d.buffer); dv.setUint32(0, ppm); dv.setUint32(4, ppm); d[8] = 1; return chunk('pHYs', d); }
function pngWithDpi(png, dpi) {
  if (!(png[0] === 0x89 && png[1] === 0x50)) return png;
  // drop existing pHYs, insert ours right after IHDR
  const parts = [png.subarray(0, 8)];
  let i = 8, inserted = false;
  for (let guard = 0; guard < 100000 && i + 8 <= png.length; guard++) {
    const len = new DataView(png.buffer, png.byteOffset + i, 4).getUint32(0);
    const type = String.fromCharCode(png[i + 4], png[i + 5], png[i + 6], png[i + 7]);
    const end = i + 12 + len;
    if (end > png.length) break;
    if (type !== 'pHYs') parts.push(png.subarray(i, end));
    if (type === 'IHDR' && !inserted) { parts.push(physChunk(dpi)); inserted = true; }
    i = end;
    if (type === 'IEND') break;
  }
  return concat(parts);
}
function jpegWithDpi(jpg, dpi) {
  if (!(jpg[0] === 0xFF && jpg[1] === 0xD8)) return jpg;
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  if (jpg[2] === 0xFF && jpg[3] === 0xE0 && jpg[6] === 0x4A && jpg[7] === 0x46 && jpg[8] === 0x49 && jpg[9] === 0x46 && jpg[10] === 0) {
    const o = jpg.slice();
    o[13] = 1; o[14] = d >> 8; o[15] = d & 255; o[16] = d >> 8; o[17] = d & 255;
    return o;
  }
  const app0 = new Uint8Array([0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 255, d >> 8, d & 255, 0, 0]);
  return concat([jpg.subarray(0, 2), app0, jpg.subarray(2)]);
}
async function zlib(bytes) {
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate');
    const res = new Response(new Blob([bytes]).stream().pipeThrough(cs));
    return new Uint8Array(await res.arrayBuffer());
  }
  throw new Error('Compression is not available in this browser');
}
// raw samples (rows packed, no filter bytes) -> PNG
async function encodePng(w, h, colorType, bitDepth, data, palette, trns) {
  const channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[colorType];
  const rowBytes = Math.ceil(w * channels * bitDepth / 8);
  const raw = new Uint8Array((rowBytes + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (rowBytes + 1)] = 0; raw.set(data.subarray(y * rowBytes, y * rowBytes + rowBytes), y * (rowBytes + 1) + 1); }
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = bitDepth; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr)];
  if (palette) parts.push(chunk('PLTE', palette));
  if (trns) parts.push(chunk('tRNS', trns));
  parts.push(chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0)));
  return concat(parts);
}

// ---- rendering to images ----------------------------------------------------------------------------------------
async function toImages(doc, pageNumbers, opts) {
  needDoc(doc);
  if (pageNumbers && !Array.isArray(pageNumbers) && typeof pageNumbers === 'object' && !opts) { opts = pageNumbers; pageNumbers = null; }
  opts = Object.assign({format: 'png', dpi: 150, quality: 0.9}, opts);
  const fmt = opts.format === 'jpeg' || opts.format === 'jpg' ? 'jpeg' : opts.format === 'webp' ? 'webp' : 'png';
  const mime = 'image/' + fmt, ext = fmt === 'jpeg' ? 'jpg' : fmt;
  const pages = (Array.isArray(pageNumbers) && pageNumbers.length ? pageNumbers : Array.from({length: doc.numPages}, (_, i) => i + 1))
    .map(n => n | 0).filter(n => n >= 1 && n <= doc.numPages).slice(0, 10000);
  const dpiReq = Math.max(18, Math.min(1200, num(opts.dpi, 150)));
  const out = [];
  for (let k = 0; k < pages.length; k++) {
    abortCheck(opts);
    report(opts, k / pages.length, 'render');
    const page = await doc.getPage(pages[k]);
    const v1 = page.getViewport({scale: 1});
    let dpi = dpiReq;
    const MAXSIDE = 16384, MAXAREA = 100e6;
    let sc = dpi / 72;
    if (v1.width * sc > MAXSIDE || v1.height * sc > MAXSIDE) sc = Math.min(MAXSIDE / v1.width, MAXSIDE / v1.height);
    if (v1.width * sc * v1.height * sc > MAXAREA) sc = Math.sqrt(MAXAREA / (v1.width * v1.height));
    dpi = Math.round(sc * 72 * 100) / 100;
    const vp = page.getViewport({scale: sc});
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width)); canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d', {alpha: fmt !== 'jpeg'});
    ctx.fillStyle = opts.background || '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const task = page.render({canvasContext: ctx, viewport: vp, background: opts.background || 'rgb(255,255,255)'});
    const onAbort = () => { try { task.cancel(); } catch (e) {} };
    if (opts.signal) opts.signal.addEventListener('abort', onAbort, {once: true});
    try { await task.promise; } catch (e) { abortCheck(opts); throw new Error('Page ' + pages[k] + ' could not be rendered.'); }
    finally { if (opts.signal) opts.signal.removeEventListener('abort', onAbort); }
    const blob0 = await new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('The image could not be encoded (page too large?).')), mime, num(opts.quality, 0.9)));
    let bytes = new Uint8Array(await blob0.arrayBuffer());
    if (fmt === 'png') bytes = pngWithDpi(bytes, dpi);
    else if (fmt === 'jpeg') bytes = jpegWithDpi(bytes, dpi);
    out.push({name: `page-${pages[k]}.${ext}`, blob: new Blob([bytes], {type: blob0.type || mime}), width: canvas.width, height: canvas.height, dpi});
    canvas.width = canvas.height = 0;
    try { page.cleanup(); } catch (e) {}
    await yieldNow();
  }
  report(opts, 1, 'render');
  return out;
}

// ---- text extraction --------------------------------------------------------------------------------------------
const CJK = /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/;
async function pageItems(page, withFonts) {
  const tc = await page.getTextContent();
  for (const it of tc.items) if (it.str && /[\u0000-\u001f\u007f]/.test(it.str)) it.str = it.str.replace(/[\u0000-\u001f\u007f]/g, ' '); // see 03-view.js getText
  const vp = page.getViewport({scale: 1});
  const fonts = {};
  if (withFonts) {
    try { await page.getOperatorList(); } catch (e) {}
    for (const it of tc.items) {
      if (!it.fontName || fonts[it.fontName]) continue;
      let f = null;
      try { if (page.commonObjs.has(it.fontName)) f = page.commonObjs.get(it.fontName); } catch (e) { f = null; }
      const nm = String((f && f.name) || '').replace(/^[A-Z]{6}\+/, '');
      fonts[it.fontName] = {bold: !!(f && (f.bold || f.black)) || /bold|black|heavy|semibold|demi/i.test(nm), italic: !!(f && f.italic) || /italic|oblique/i.test(nm), name: nm};
    }
  }
  const items = [];
  for (const it of tc.items) {
    if (typeof it.str !== 'string') continue;
    const s = it.str;
    if (!s) continue;
    const t = it.transform;
    const [x, y] = vp.convertToViewportPoint(t[4], t[5]);
    const size = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]) || 10;
    // width in viewport units: transform the advance vector
    const a = vp.convertToViewportPoint(t[4] + (it.width || 0) * t[0] / (Math.hypot(t[0], t[1]) || 1), t[5] + (it.width || 0) * t[1] / (Math.hypot(t[0], t[1]) || 1));
    const w = Math.hypot(a[0] - x, a[1] - y);
    const f = fonts[it.fontName] || {};
    items.push({s, x, y, w, size, bold: !!f.bold, italic: !!f.italic});
    if (items.length > 200000) break;
  }
  return {items, width: vp.width, height: vp.height};
}
function buildLines(items) {
  items.sort((p, q) => p.y - q.y || p.x - q.x);
  const lines = [];
  for (const it of items) {
    let L = null;
    for (let k = lines.length - 1; k >= 0 && k >= lines.length - 4; k--) { const l = lines[k]; if (Math.abs(l.y - it.y) <= Math.min(l.size, it.size) * 0.5) { L = l; break; } }
    if (!L) { L = {y: it.y, size: it.size, items: []}; lines.push(L); }
    L.items.push(it); L.size = Math.max(L.size, it.size);
  }
  for (const l of lines) l.items.sort((p, q) => p.x - q.x);
  return lines;
}
// split each line into segments at large gaps; detect a two-column layout
function segmentLines(lines, pageW) {
  const segs = [];
  for (const l of lines) {
    let cur = null;
    for (const it of l.items) {
      if (cur && it.x - cur.x1 > Math.max(2.2 * l.size, 18)) { segs.push(cur); cur = null; }
      if (!cur) cur = {y: l.y, size: l.size, x0: it.x, x1: it.x + it.w, items: []};
      cur.items.push(it); cur.x1 = Math.max(cur.x1, it.x + it.w); cur.size = Math.max(cur.size, it.size);
    }
    if (cur) segs.push(cur);
  }
  // gutter search
  let gutter = null;
  if (segs.length > 8) {
    const lo = pageW * 0.3, hi = pageW * 0.7;
    let best = null;
    for (let gx = lo; gx <= hi; gx += 4) {
      const crossing = segs.filter(s => s.x0 < gx - 3 && s.x1 > gx + 3).length;
      const left = segs.filter(s => s.x1 <= gx).length, right = segs.filter(s => s.x0 >= gx).length;
      if (crossing <= segs.length * 0.03 && left >= segs.length * 0.25 && right >= segs.length * 0.25) { if (!best || crossing < best.c) best = {gx, c: crossing}; }
    }
    if (best) gutter = best.gx;
  }
  const mk = (arr) => arr.sort((p, q) => p.y - q.y || p.x0 - q.x0);
  if (gutter == null) {
    // re-merge segments of the same line in order (columns of a table stay on one line)
    const out = []; let prev = null;
    for (const s of mk(segs)) { if (prev && Math.abs(prev.y - s.y) <= Math.min(prev.size, s.size) * 0.5) { prev.items.push({gap: true}, ...s.items); prev.x1 = s.x1; } else { prev = s; out.push(s); } }
    return out;
  }
  const full = segs.filter(s => s.x0 < gutter && s.x1 > gutter);
  const left = segs.filter(s => s.x1 <= gutter), right = segs.filter(s => s.x0 >= gutter);
  // full-width lines (titles) above the columns come first
  const top = Math.min(...left.map(s => s.y), ...right.map(s => s.y));
  return [...mk(full.filter(s => s.y < top)), ...mk(left), ...mk(right), ...mk(full.filter(s => s.y >= top))];
}
function segText(seg, withStyle) {
  let out = '', prev = null;
  const parts = [];
  for (const it of seg.items) {
    if (it.gap) { out += '    '; parts.push({s: '    '}); prev = null; continue; }
    if (prev) {
      const gap = it.x - (prev.x + prev.w);
      const a = prev.s[prev.s.length - 1], b = it.s[0];
      const need = gap > Math.min(prev.size, it.size) * (CJK.test(a) && CJK.test(b) ? 0.6 : 0.18);
      if (need && !/\s$/.test(out) && !/^\s/.test(it.s)) { out += ' '; parts.push({s: ' '}); }
    }
    out += it.s; parts.push({s: it.s, b: it.bold, i: it.italic});
    prev = it;
  }
  return withStyle ? {text: out.replace(/\s+$/, ''), parts} : out.replace(/\s+$/, '');
}
async function extractPages(doc, opts, withFonts) {
  needDoc(doc);
  const pages = [];
  let t0 = performance.now();
  for (let n = 1; n <= doc.numPages; n++) {
    abortCheck(opts);
    const page = await doc.getPage(n);
    const pi = await pageItems(page, withFonts);
    const lines = segmentLines(buildLines(pi.items), pi.width);
    pages.push({n, lines, width: pi.width, height: pi.height});
    try { page.cleanup(); } catch (e) {}
    if (performance.now() - t0 > 40) { report(opts, n / doc.numPages * 0.9, 'reading'); await yieldNow(); t0 = performance.now(); }
  }
  return pages;
}
async function toText(doc, opts) {
  opts = Object.assign({pageBreaks: true}, opts);
  const pages = await extractPages(doc, opts, false);
  const out = [];
  for (const p of pages) {
    if (opts.pageBreaks) out.push(`--- Page ${p.n} ---`);
    let prev = null;
    for (const l of p.lines) {
      if (prev && l.y - prev.y > Math.max(prev.size, l.size) * 1.9) out.push('');
      out.push(segText(l));
      prev = l;
    }
    if (opts.pageBreaks) out.push('');
  }
  report(opts, 1, 'done');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
}

// ---- structure (shared by Markdown / HTML / DOCX) ---------------------------------------------------------------
const BULLET_RE = /^\s*([•◦▪●○■‣⁃∙·–—*\-‐►➢])\s+/;
const ORDER_RE = /^\s*(\(?\d{1,3}[.)]|\(?[a-zA-Z][.)])\s+/;
async function structure(doc, opts) {
  const pages = await extractPages(doc, opts, true);
  // body size = most common size by characters
  const hist = new Map();
  for (const p of pages) for (const l of p.lines) for (const it of l.items) if (it.s) { const k = Math.round(it.size * 2) / 2; hist.set(k, (hist.get(k) || 0) + it.s.length); }
  let body = 11, bc = -1;
  for (const [k, c] of hist) if (c > bc) { bc = c; body = k; }
  const larger = [...hist.keys()].filter(k => k >= body * 1.15).sort((a, b) => b - a).slice(0, 3);
  const levelOf = (size) => { const k = Math.round(size * 2) / 2; const i = larger.indexOf(k); if (i >= 0) return i + 1; for (let j = 0; j < larger.length; j++) if (k >= larger[j]) return j + 1; return 0; };
  const out = [];
  for (const p of pages) {
    const blocks = [];
    let para = null;
    let prevLine = null;
    for (const l of p.lines) {
      const st = segText(l, true);
      const text = st.text.trim();
      if (!text) continue;
      const lvl = text.length <= 200 ? levelOf(l.size) : 0;
      const gap = prevLine ? l.y - prevLine.y : 0;
      if (lvl) {
        const last = blocks[blocks.length - 1];
        if (last && last.t === 'h' && last.level === lvl && prevLine && gap < l.size * 1.6) { last.parts.push({s: ' '}, ...st.parts); last.text += ' ' + text; }
        else blocks.push({t: 'h', level: lvl, text, parts: st.parts});
        para = null; prevLine = l; continue;
      }
      let m;
      if ((m = BULLET_RE.exec(st.text))) { para = {t: 'li', ordered: false, parts: stripPrefix(st.parts, m[0].length), size: l.size}; blocks.push(para); prevLine = l; continue; }
      if ((m = ORDER_RE.exec(st.text)) && st.text.length > m[0].length) { para = {t: 'li', ordered: true, num: m[1], parts: stripPrefix(st.parts, m[0].length), size: l.size}; blocks.push(para); prevLine = l; continue; }
      const cont = para && prevLine && gap <= Math.max(l.size, prevLine.size) * 1.65 && Math.abs(l.size - para.size) < 1.2 && gap > 0;
      if (cont) appendParts(para.parts, st.parts);
      else { para = {t: 'p', parts: st.parts.slice(), size: l.size}; blocks.push(para); }
      prevLine = l;
    }
    out.push({n: p.n, blocks, width: p.width, height: p.height});
  }
  return out;
}
function stripPrefix(parts, n) {
  const out = []; let left = n;
  for (const p of parts) { if (left <= 0) { out.push(p); continue; } if (p.s.length <= left) { left -= p.s.length; continue; } out.push(Object.assign({}, p, {s: p.s.slice(left)})); left = 0; }
  return out;
}
function appendParts(dst, src) {
  const lastP = dst[dst.length - 1];
  const a = lastP ? lastP.s : '', b = src.length ? src[0].s : '';
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) { lastP.s = a.slice(0, -1); }
  else if (!(CJK.test(a.slice(-1)) && CJK.test(b[0] || '')) && !/\s$/.test(a)) dst.push({s: ' '});
  for (const p of src) dst.push(p);
}
// merge consecutive parts with the same style
function runsOf(parts) {
  const out = [];
  for (const p of parts) {
    const b = !!p.b, i = !!p.i;
    const last = out[out.length - 1];
    if (last && (last.b === b && last.i === i || !p.s.trim())) last.s += p.s;
    else out.push({s: p.s, b, i});
  }
  return out;
}

// ---- Markdown ---------------------------------------------------------------------------------------------------
const mdEsc = (s) => s.replace(/([\\`*_\[\]<>|])/g, '\\$1');
function mdRuns(parts) {
  return runsOf(parts).map(r => {
    const t = mdEsc(r.s); const m = /^(\s*)(.*?)(\s*)$/s.exec(t);
    if (!m[2]) return t;
    const w = r.b && r.i ? '***' : r.b ? '**' : r.i ? '*' : '';
    return m[1] + w + m[2] + w + m[3];
  }).join('').replace(/\s+/g, ' ').trim();
}
async function toMarkdown(doc, opts) {
  opts = Object.assign({}, opts);
  const pages = await structure(doc, opts);
  const out = [];
  for (const p of pages) {
    if (p.n > 1) out.push('', '---', '');
    for (const b of p.blocks) {
      if (b.t === 'h') out.push('', '#'.repeat(b.level) + ' ' + mdEsc(b.text.replace(/\s+/g, ' ')), '');
      else if (b.t === 'li') out.push((b.ordered ? (parseInt(b.num.replace(/\D/g, ''), 10) || 1) + '. ' : '- ') + mdRuns(b.parts));
      else { let t = mdRuns(b.parts); t = t.replace(/^(#{1,6}\s|>|[-+]\s|\d+[.)]\s)/, '\\$1'); out.push('', t, ''); }
    }
  }
  report(opts, 1, 'done');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

// ---- HTML -------------------------------------------------------------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const htmlRuns = (parts) => runsOf(parts).map(r => { let t = esc(r.s); if (r.i && r.s.trim()) t = '<em>' + t + '</em>'; if (r.b && r.s.trim()) t = '<strong>' + t + '</strong>'; return t; }).join('').replace(/\s+/g, ' ').trim();
async function toHTML(doc, opts) {
  opts = Object.assign({}, opts);
  const pages = await structure(doc, opts);
  let title = opts.title || '';
  if (!title) { try { const md = await doc.getMetadata(); title = (md && md.info && md.info.Title) || ''; } catch (e) {} }
  if (!title) { const h = pages.flatMap(p => p.blocks).find(b => b.t === 'h'); title = h ? h.text : 'Document'; }
  const o = ['<!DOCTYPE html>', '<html><head><meta charset="utf-8">', `<title>${esc(title)}</title>`,
    '<style>body{font-family:system-ui,sans-serif;max-width:46em;margin:2em auto;padding:0 1em;line-height:1.5}section{border-bottom:1px solid #ddd;padding-bottom:1em}</style>', '</head><body>'];
  for (const p of pages) {
    o.push(`<section id="page-${p.n}">`);
    let list = null;
    for (const b of p.blocks) {
      if (b.t === 'li') {
        const tag = b.ordered ? 'ol' : 'ul';
        if (list !== tag) { if (list) o.push(`</${list}>`); o.push(`<${tag}>`); list = tag; }
        o.push(`<li>${htmlRuns(b.parts)}</li>`); continue;
      }
      if (list) { o.push(`</${list}>`); list = null; }
      if (b.t === 'h') o.push(`<h${b.level}>${esc(b.text.replace(/\s+/g, ' '))}</h${b.level}>`);
      else o.push(`<p>${htmlRuns(b.parts)}</p>`);
    }
    if (list) o.push(`</${list}>`);
    o.push('</section>');
  }
  o.push('</body></html>');
  report(opts, 1, 'done');
  return o.join('\n');
}

// ---- DOCX -------------------------------------------------------------------------------------------------------
const xmlSafe = (s) => String(s).replace(/[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
const xesc = (s) => xmlSafe(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
function wRuns(parts) {
  return runsOf(parts).map(r => {
    const t = r.s.replace(/\s+/g, ' ');
    if (!t) return '';
    const rp = (r.b ? '<w:b/><w:bCs/>' : '') + (r.i ? '<w:i/><w:iCs/>' : '');
    return `<w:r>${rp ? '<w:rPr>' + rp + '</w:rPr>' : ''}<w:t xml:space="preserve">${xesc(t)}</w:t></w:r>`;
  }).join('');
}
async function toDocx(doc, opts) {
  opts = Object.assign({}, opts);
  if (!window.JSZip) throw new Error('Word export is not available');
  const pages = await structure(doc, opts);
  let title = opts.title || '';
  try { const md = await doc.getMetadata(); title = title || (md && md.info && md.info.Title) || ''; } catch (e) {}
  const body = [];
  pages.forEach((p, k) => {
    let first = true;
    const pb = () => { if (k > 0 && first) { first = false; return '<w:r><w:br w:type="page"/></w:r>'; } first = false; return ''; };
    for (const b of p.blocks) {
      const runs = wRuns(b.parts);
      if (b.t === 'h') body.push(`<w:p><w:pPr><w:pStyle w:val="Heading${b.level}"/></w:pPr>${pb()}${runs}</w:p>`);
      else if (b.t === 'li' && !b.ordered) body.push(`<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${pb()}${runs}</w:p>`);
      else if (b.t === 'li') body.push(`<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:ind w:left="720" w:hanging="360"/></w:pPr>${pb()}<w:r><w:t xml:space="preserve">${xesc(b.num + ' ')}</w:t></w:r>${runs}</w:p>`);
      else body.push(`<w:p>${pb()}${runs}</w:p>`);
    }
    if (first && k > 0) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  });
  if (!body.length) body.push('<w:p/>');
  const p0 = pages[0] || {width: 595.28, height: 841.89};
  const tw = (pt) => Math.max(1440, Math.min(31680, Math.round(pt * 20)));
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="${tw(p0.width)}" w:h="${tw(p0.height)}"${p0.width > p0.height ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const hStyle = (n, sz) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 360 : 240}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    hStyle(1, 36) + hStyle(2, 30) + hStyle(3, 26) +
    `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style>` +
    `<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style></w:styles>`;
  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xesc(title)}</dc:title><dc:creator>PDF Editor</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>PDF Editor</Application></Properties>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', ct);
  zip.file('_rels/.rels', rels);
  zip.file('docProps/core.xml', coreXml);
  zip.file('docProps/app.xml', appXml);
  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', stylesXml);
  zip.file('word/numbering.xml', numberingXml);
  zip.file('word/_rels/document.xml.rels', docRels);
  const bytes = await zip.generateAsync({type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  report(opts, 1, 'done');
  return bytes;
}

// ---- image extraction (pdf-lib document) ------------------------------------------------------------------------
async function extractImages(pdfDoc, opts) {
  opts = Object.assign({}, opts);
  if (!pdfDoc || !pdfDoc.context) throw new Error('No PDF document is open.');
  const P = window.PDFLib;
  const {PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFNumber, PDFString, PDFHexString} = P;
  const ctx = pdfDoc.context;
  const N = (n) => PDFName.of(n);
  const look = (o) => { let g = 0; while (o instanceof PDFRef && g++ < 32) o = ctx.lookup(o); return o; };
  const images = []; let skipped = 0;
  // collect image refs page by page (incl. nested form XObjects), excluding soft masks / masks
  const found = new Map();   // ref string -> {ref, page}
  const maskRefs = new Set();
  const visited = new Set();
  const visitRes = (res, pageNo, depth) => {
    res = look(res);
    if (!(res instanceof PDFDict) || depth > 16) return;
    const xo = look(res.get(N('XObject')));
    if (!(xo instanceof PDFDict)) return;
    for (const [, v] of xo.entries()) {
      if (!(v instanceof PDFRef)) continue;
      const key = v.toString();
      const obj = ctx.lookup(v);
      if (!(obj instanceof PDFRawStream) && !(obj && obj.dict)) continue;
      const st = look(obj.dict.get(N('Subtype')));
      if (st === N('Image')) {
        if (!found.has(key)) found.set(key, {ref: v, page: pageNo});
        const sm = obj.dict.get(N('SMask')); if (sm instanceof PDFRef) maskRefs.add(sm.toString());
        const mk = obj.dict.get(N('Mask')); if (mk instanceof PDFRef) maskRefs.add(mk.toString());
      } else if (st === N('Form') && !visited.has(key)) {
        visited.add(key);
        visitRes(obj.dict.get(N('Resources')), pageNo, depth + 1);
      }
      if (found.size > 20000) return;
    }
  };
  const pages = pdfDoc.getPages();
  pages.forEach((pg, i) => { try { visitRes(pg.node.Resources(), i + 1, 0); } catch (e) {} });
  let t0 = performance.now(), k = 0;
  const perPage = new Map();
  for (const [key, {ref, page}] of found) {
    k++;
    abortCheck(opts);
    if (performance.now() - t0 > 40) { report(opts, k / found.size, 'images'); await yieldNow(); t0 = performance.now(); }
    if (maskRefs.has(key)) continue;
    const idx = (perPage.get(page) || 0) + 1; perPage.set(page, idx);
    const base = `page${page}-img${idx}`;
    try {
      const r = await decodeImage(ctx.lookup(ref), base);
      if (r) images.push(Object.assign(r, {page})); else skipped++;
    } catch (e) { skipped++; }
  }

  async function decodeImage(stream, base) {
    if (!(stream instanceof PDFRawStream)) return null;
    const d = stream.dict;
    const W = numOf(d.get(N('Width'))), H = numOf(d.get(N('Height')));
    if (!(W > 0 && H > 0) || W * H > 100e6) return null;
    let filters = look(d.get(N('Filter')));
    filters = filters instanceof PDFArray ? filters.asArray().map(look) : filters ? [filters] : [];
    const names = filters.map(f => f instanceof PDFName ? f.asString().slice(1) : '');
    let parms = look(d.get(N('DecodeParms')));
    const parmsArr = parms instanceof PDFArray ? parms.asArray().map(look) : names.map((_, i) => i === names.length - 1 ? parms : null);
    const last = names[names.length - 1];
    const prefix = names.slice(0, -1);
    const simple = new Set(['FlateDecode', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode', 'Fl', 'LZW', 'A85', 'AHx', 'RL']);
    const decodeWith = (fl) => {
      if (!fl.length) return stream.contents;
      const fake = ctx.obj({Filter: fl.map(n => ({Fl: 'FlateDecode', LZW: 'LZWDecode', A85: 'ASCII85Decode', AHx: 'ASCIIHexDecode', RL: 'RunLengthDecode'}[n] || n))});
      return P.decodePDFRawStream({dict: fake, contents: stream.contents}).decode();
    };
    if (last === 'DCTDecode' || last === 'DCT' || last === 'JPXDecode') {
      if (!prefix.every(n => simple.has(n))) return null;
      const bytes = decodeWith(prefix);
      if (last === 'JPXDecode') return {name: base + '.jp2', bytes: new Uint8Array(bytes), mime: 'image/jp2', width: W, height: H};
      return {name: base + '.jpg', bytes: new Uint8Array(bytes), mime: 'image/jpeg', width: W, height: H};
    }
    if (!names.every(n => simple.has(n))) return null;
    let data = decodeWith(names);
    const isMask = look(d.get(N('ImageMask'))) === P.PDFBool.True || String(look(d.get(N('ImageMask')))) === 'true';
    let bpc = isMask ? 1 : numOf(d.get(N('BitsPerComponent')), 8);
    let cs = isMask ? {kind: 'gray', n: 1} : colorSpace(look(d.get(N('ColorSpace'))), 0);
    if (!cs) return null;
    const ncomp = cs.kind === 'indexed' ? 1 : cs.n;
    // predictor
    const pr = parmsArr[parmsArr.length - 1];
    if (pr instanceof PDFDict) {
      const pred = numOf(pr.get(N('Predictor')), 1);
      if (pred >= 2) data = unpredict(data, pred, numOf(pr.get(N('Colors')), 1), numOf(pr.get(N('BitsPerComponent')), 8), numOf(pr.get(N('Columns')), 1));
      if (!data) return null;
    }
    const rowBytes = Math.ceil(W * ncomp * bpc / 8);
    if (data.length < rowBytes * H) return null;
    data = data.subarray(0, rowBytes * H);
    if (![1, 2, 4, 8, 16].includes(bpc)) return null;
    // Decode array inversion (gray / mask)
    const dec = look(d.get(N('Decode')));
    let invert = false;
    if (dec instanceof PDFArray && dec.size() >= 2 && numOf(dec.get(0)) === 1 && numOf(dec.get(1)) === 0 && (cs.kind === 'gray' || isMask)) invert = true;
    if (invert) { data = data.slice(); for (let i = 0; i < data.length; i++) data[i] = ~data[i] & 255; }
    let colorType, depth = bpc, palette = null;
    if (cs.kind === 'gray') colorType = 0;
    else if (cs.kind === 'rgb') { if (bpc !== 8 && bpc !== 16) return null; colorType = 2; }
    else if (cs.kind === 'cmyk') {
      if (bpc !== 8) return null;
      const rgb = new Uint8Array(W * H * 3);
      for (let i = 0, j = 0; i < W * H; i++, j += 4) { const kk = 255 - data[j + 3]; rgb[i * 3] = (255 - data[j]) * kk / 255; rgb[i * 3 + 1] = (255 - data[j + 1]) * kk / 255; rgb[i * 3 + 2] = (255 - data[j + 2]) * kk / 255; }
      data = rgb; colorType = 2; depth = 8;
    } else if (cs.kind === 'indexed') {
      if (bpc > 8) return null;
      colorType = 3; palette = cs.palette;
    } else return null;
    // soft mask as alpha (8-bit gray, same size)
    const smRef = d.get(N('SMask'));
    if (smRef instanceof PDFRef && depth === 8 && (colorType === 0 || colorType === 2)) {
      try {
        const sm = ctx.lookup(smRef);
        const sd = sm.dict;
        if (numOf(sd.get(N('Width'))) === W && numOf(sd.get(N('Height'))) === H && numOf(sd.get(N('BitsPerComponent')), 8) === 8) {
          let sf = look(sd.get(N('Filter'))); sf = sf instanceof PDFArray ? sf.asArray().map(look) : sf ? [sf] : [];
          const sn = sf.map(f => f.asString().slice(1));
          if (sn.every(n => simple.has(n))) {
            let a = sn.length ? P.decodePDFRawStream({dict: ctx.obj({Filter: sn}), contents: sm.contents}).decode() : sm.contents;
            const sp = look(sd.get(N('DecodeParms')));
            if (sp instanceof PDFDict && numOf(sp.get(N('Predictor')), 1) >= 2) a = unpredict(a, numOf(sp.get(N('Predictor'))), numOf(sp.get(N('Colors')), 1), 8, numOf(sp.get(N('Columns')), 1));
            if (a && a.length >= W * H) {
              const c = colorType === 0 ? 1 : 3, out = new Uint8Array(W * H * (c + 1));
              for (let i = 0; i < W * H; i++) { for (let q = 0; q < c; q++) out[i * (c + 1) + q] = data[i * c + q]; out[i * (c + 1) + c] = a[i]; }
              data = out; colorType = colorType === 0 ? 4 : 6;
            }
          }
        }
      } catch (e) {}
    }
    const png = await encodePng(W, H, colorType, depth, data, palette);
    return {name: base + '.png', bytes: png, mime: 'image/png', width: W, height: H};
  }
  function numOf(o, dflt) { o = look(o); return o instanceof PDFNumber ? o.asNumber() : dflt; }
  function colorSpace(c, depth) {
    if (depth > 8 || !c) return c ? null : {kind: 'gray', n: 1};
    if (c instanceof PDFName) {
      const s = c.asString().slice(1);
      if (s === 'DeviceGray' || s === 'CalGray' || s === 'G') return {kind: 'gray', n: 1};
      if (s === 'DeviceRGB' || s === 'CalRGB' || s === 'RGB') return {kind: 'rgb', n: 3};
      if (s === 'DeviceCMYK' || s === 'CMYK') return {kind: 'cmyk', n: 4};
      return null;
    }
    if (c instanceof PDFArray && c.size()) {
      const k = look(c.get(0)); const s = k instanceof PDFName ? k.asString().slice(1) : '';
      if (s === 'CalGray') return {kind: 'gray', n: 1};
      if (s === 'CalRGB') return {kind: 'rgb', n: 3};
      if (s === 'ICCBased') { const st = look(c.get(1)); const n = st && st.dict ? numOf(st.dict.get(N('N')), 3) : 3; return n === 1 ? {kind: 'gray', n: 1} : n === 3 ? {kind: 'rgb', n: 3} : n === 4 ? {kind: 'cmyk', n: 4} : null; }
      if (s === 'Indexed' || s === 'I') {
        const baseCs = colorSpace(look(c.get(1)), depth + 1);
        const hival = Math.min(255, numOf(c.get(2), 255));
        let lut = look(c.get(3));
        let bytes = null;
        if (lut instanceof PDFString || lut instanceof PDFHexString) bytes = lut.asBytes();
        else if (lut instanceof PDFRawStream) { let f = look(lut.dict.get(N('Filter'))); bytes = f ? P.decodePDFRawStream(lut).decode() : lut.contents; }
        if (!baseCs || !bytes || baseCs.kind === 'indexed') return null;
        const pal = new Uint8Array((hival + 1) * 3);
        for (let i = 0; i <= hival; i++) {
          if (baseCs.kind === 'rgb') { pal[i * 3] = bytes[i * 3] || 0; pal[i * 3 + 1] = bytes[i * 3 + 1] || 0; pal[i * 3 + 2] = bytes[i * 3 + 2] || 0; }
          else if (baseCs.kind === 'gray') { pal[i * 3] = pal[i * 3 + 1] = pal[i * 3 + 2] = bytes[i] || 0; }
          else { const C = bytes[i * 4] || 0, M = bytes[i * 4 + 1] || 0, Y = bytes[i * 4 + 2] || 0, K = 255 - (bytes[i * 4 + 3] || 0); pal[i * 3] = (255 - C) * K / 255; pal[i * 3 + 1] = (255 - M) * K / 255; pal[i * 3 + 2] = (255 - Y) * K / 255; }
        }
        return {kind: 'indexed', n: 1, palette: pal};
      }
      if (s === 'DeviceGray' || s === 'DeviceRGB' || s === 'DeviceCMYK') return colorSpace(k, depth + 1);
    }
    return null;
  }
  function unpredict(data, pred, colors, bpc, cols) {
    const bpp = Math.max(1, Math.ceil(colors * bpc / 8)), rowBytes = Math.ceil(cols * colors * bpc / 8);
    if (pred === 2) {
      if (bpc !== 8) return null;
      const out = data.slice();
      for (let r = 0; r * rowBytes < out.length; r++) for (let i = r * rowBytes + colors; i < Math.min(out.length, (r + 1) * rowBytes); i++) out[i] = (out[i] + out[i - colors]) & 255;
      return out;
    }
    const rows = Math.floor(data.length / (rowBytes + 1));
    const out = new Uint8Array(rows * rowBytes);
    const prev = new Uint8Array(rowBytes);
    for (let r = 0; r < rows; r++) {
      const ft = data[r * (rowBytes + 1)], src = r * (rowBytes + 1) + 1, dst = r * rowBytes;
      for (let i = 0; i < rowBytes; i++) {
        const x = data[src + i], a = i >= bpp ? out[dst + i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        let v;
        switch (ft) {
          case 1: v = x + a; break; case 2: v = x + b; break; case 3: v = x + ((a + b) >> 1); break;
          case 4: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
          default: v = x;
        }
        out[dst + i] = v & 255;
      }
      prev.set(out.subarray(dst, dst + rowBytes));
    }
    return out;
  }
  report(opts, 1, 'images');
  const res = images;
  res.images = images; res.skipped = skipped;
  return res;
}

PE.convertFrom = {toImages, toText, toMarkdown, toHTML, toDocx, extractImages, _pngWithDpi: pngWithDpi, _jpegWithDpi: jpegWithDpi, _encodePng: encodePng};
})();
