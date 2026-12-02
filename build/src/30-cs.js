/* 30-cs.js — PDF content-stream tokenizer, serializer and text/graphics interpreter.
 *
 * Coordinates: PDF user space of the page exactly as the content stream sees it before any of our own
 * transforms (points; the default CTM is the identity, so a page whose MediaBox is [100 100 712 892] has
 * coordinates 100..712 / 100..892 — NOT shifted to 0,0; /Rotate is NOT applied). Rects are [x0,y0,x1,y1].
 *
 * PE.cs.tokenize(bytes) -> ops [{op, args, start, end}]  (BI ops also carry .data = raw image bytes; args[0] = dict)
 *    Operand values: number | boolean | null | PE.cs.Name {v} | PE.cs.Str {bytes:Uint8Array, hex:boolean}
 *                    | Array | PE.cs.Dict {e:[[key,value],...]}.  Comments are dropped. Never hangs: linear scan,
 *    nesting depth <= 64, operand stack <= 65536, <= 20M operators (then throws Error).
 * PE.cs.serialize(ops) -> Uint8Array   (regenerates every op from its args; numbers round-trip exactly)
 * PE.cs.decodeStream(pdfStream, capBytes?) -> Uint8Array   (all non-image filters; Error when over cap, default 64 MB)
 * PE.cs.pageContentBytes(pdfDoc, pageIndex) -> Uint8Array (all /Contents streams joined with "\n")
 * PE.cs.glyphs(pdfDoc, pageIndex, {forms:true, onProgress, signal}) -> Promise<{chars, lines, spans, warnings}>
 *    chars[i] = {u, x0,y0,x1,y1, fontSize, opIndex, glyphIndex, formPath, ox,oy (origin), dx,dy (writing direction)}
 *      opIndex indexes the tokenized ops of the page content (all /Contents joined) or of the form at formPath
 *      (array of XObject resource names from the page down; [] = page content). glyphIndex counts glyphs inside
 *      that op (across all strings of a TJ array).
 *    lines[k] = {text, chars:[char indexes], map:[for each UTF-16 unit of text: char index or -1 (synthetic space)], bbox}
 *    spans[k] = {actualText, chars:[char indexes]}  (marked content with /ActualText)
 * PE.cs.findText(pdfDoc, pageIndex, query, {caseSensitive:false, wholeWord:false, regex:false, glyphs})
 *    -> Promise<[{text, rects:[[x0,y0,x1,y1]] (one per line touched), charIdx:[...], source:'text'|'actualText'}]>
 *    Whitespace in a plain query matches any whitespace run, including line breaks (lines are joined by "\n").
 *    Pass {glyphs: <result of PE.cs.glyphs>} to reuse a previous extraction.
 * PE.cs.Name / Str / Dict, PE.cs.mul(m1,m2), PE.cs.apply(m,x,y): small helpers.
 * PE.cs._ : internals shared with 31-redact.js / 32-compress.js (Interp, fonts, gc, deflate...). Not a public API.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const P = () => window.PDFLib;
const MAX_DEPTH = 64, MAX_STACK = 65536, MAX_OPS = 20e6, CONTENT_CAP = 64 * 1024 * 1024;
const tick = () => new Promise(r => setTimeout(r, 0));

class Name { constructor(v) { this.v = v; } }
class Str { constructor(bytes, hex) { this.bytes = bytes; this.hex = !!hex; } }
class Dict { constructor(e) { this.e = e || []; }
  get(k) { for (let i = 0; i < this.e.length; i++) if (this.e[i][0] === k) return this.e[i][1]; return undefined; } }

const WS = new Uint8Array(256); [0, 9, 10, 12, 13, 32].forEach(c => WS[c] = 1);
const DL = new Uint8Array(256); [40, 41, 60, 62, 91, 93, 123, 125, 47, 37].forEach(c => DL[c] = 1);
const HEX = new Int8Array(256).fill(-1); for (let i = 0; i < 10; i++) HEX[48 + i] = i; for (let i = 0; i < 6; i++) { HEX[65 + i] = 10 + i; HEX[97 + i] = 10 + i; }
const latin1 = (b, s, e) => { let r = ''; for (let i = s; i < e; i += 8192) r += String.fromCharCode.apply(null, b.subarray(i, Math.min(e, i + 8192))); return r; };

/* ------------------------------------------------------------------ tokenizer */
// lexer: one recursive function, depth-bounded; ctx.kind: 0 value (ctx.val, ctx.at), 1 op (ctx.op, ctx.at), 2 end, 3 ']', 4 '>>'
function lex(c, depth) {
  const b = c.b, n = c.n;
  for (;;) {
    let i = c.i;
    while (i < n && WS[b[i]]) i++;
    if (i >= n) { c.i = n; c.kind = 2; return; }
    const ch = b[i];
    if (ch === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; c.i = i; continue; }
    const at = i;
    if (ch === 40) { // literal string: pass 1 find end, pass 2 decode
      let d = 1, j = i + 1;
      while (j < n) { const x = b[j]; if (x === 92) j += 2; else { if (x === 40) d++; else if (x === 41 && --d === 0) break; j++; } }
      const end = Math.min(j, n), out = new Uint8Array(end - i); let o = 0, k = i + 1; d = 1;
      while (k < end) {
        let x = b[k++];
        if (x === 92) {
          if (k >= end) break; x = b[k++];
          if (x === 110) out[o++] = 10; else if (x === 114) out[o++] = 13; else if (x === 116) out[o++] = 9;
          else if (x === 98) out[o++] = 8; else if (x === 102) out[o++] = 12;
          else if (x >= 48 && x <= 55) { let v = x - 48; for (let q = 0; q < 2 && k < end && b[k] >= 48 && b[k] <= 55; q++) v = v * 8 + b[k++] - 48; out[o++] = v & 255; }
          else if (x === 13) { if (b[k] === 10) k++; }
          else if (x === 10) { /* line continuation */ }
          else out[o++] = x;
        } else if (x === 13) { out[o++] = 10; if (b[k] === 10) k++; }
        else out[o++] = x;
      }
      c.i = Math.min(end + 1, n); c.kind = 0; c.val = new Str(out.slice(0, o), false); c.at = at; return;
    }
    if (ch === 60) {
      if (b[i + 1] === 60) { // dict
        c.i = i + 2;
        if (depth >= MAX_DEPTH) continue;
        const e = []; let key = null;
        for (let guard = 0; guard < 1e6; guard++) {
          lex(c, depth + 1);
          if (c.kind === 2 || c.kind === 4) break;
          if (c.kind === 3) continue;
          if (c.kind === 1) { c.i = c.at; break; }
          if (key === null) { if (c.val instanceof Name) key = c.val.v; }
          else { e.push([key, c.val]); key = null; }
        }
        c.kind = 0; c.val = new Dict(e); c.at = at; return;
      }
      let j = i + 1; while (j < n && b[j] !== 62) j++;
      const out = new Uint8Array(((j - i) >> 1) + 1); let o = 0, hi = -1;
      for (let k = i + 1; k < j; k++) { const h = HEX[b[k]]; if (h >= 0) { if (hi < 0) hi = h; else { out[o++] = hi * 16 + h; hi = -1; } } }
      if (hi >= 0) out[o++] = hi * 16;
      c.i = Math.min(j + 1, n); c.kind = 0; c.val = new Str(out.slice(0, o), true); c.at = at; return;
    }
    if (ch === 62) { if (b[i + 1] === 62) { c.i = i + 2; c.kind = 4; return; } c.i = i + 1; continue; }
    if (ch === 91) {
      c.i = i + 1;
      if (depth >= MAX_DEPTH) continue;
      const arr = [];
      for (let guard = 0; guard < 1e7; guard++) {
        lex(c, depth + 1);
        if (c.kind === 2 || c.kind === 3) break;
        if (c.kind === 4) continue;
        if (c.kind === 1) { c.i = c.at; break; }
        arr.push(c.val);
      }
      c.kind = 0; c.val = arr; c.at = at; return;
    }
    if (ch === 93) { c.i = i + 1; c.kind = 3; return; }
    if (ch === 123 || ch === 125 || ch === 41) { c.i = i + 1; continue; }
    if (ch === 47) {
      let j = i + 1; while (j < n && !WS[b[j]] && !DL[b[j]]) j++;
      let s = '';
      for (let k = i + 1; k < j && k < i + 1 + 4096; k++) {
        const x = b[k];
        if (x === 35 && k + 2 < j && HEX[b[k + 1]] >= 0 && HEX[b[k + 2]] >= 0) { s += String.fromCharCode(HEX[b[k + 1]] * 16 + HEX[b[k + 2]]); k += 2; }
        else s += String.fromCharCode(x);
      }
      c.i = j; c.kind = 0; c.val = new Name(s); c.at = at; return;
    }
    let j = i; while (j < n && !WS[b[j]] && !DL[b[j]]) j++;
    c.i = j; c.at = at;
    if ((ch >= 48 && ch <= 57) || ch === 43 || ch === 45 || ch === 46) {
      let s = latin1(b, i, Math.min(j, i + 64)); s = s.replace(/^[+-]+(?=[+-])/, '').replace(/^([+-]?[0-9]*\.?[0-9]*).*$/, '$1');
      let v = parseFloat(s); if (!isFinite(v)) v = 0;
      c.kind = 0; c.val = v; return;
    }
    const tok = latin1(b, i, Math.min(j, i + 40));
    if (tok === 'true') { c.kind = 0; c.val = true; return; }
    if (tok === 'false') { c.kind = 0; c.val = false; return; }
    if (tok === 'null') { c.kind = 0; c.val = null; return; }
    c.kind = 1; c.op = tok; return;
  }
}

const IIABBR = {BPC: 'BitsPerComponent', CS: 'ColorSpace', D: 'Decode', DP: 'DecodeParms', F: 'Filter', H: 'Height', IM: 'ImageMask', I: 'Interpolate', W: 'Width', L: 'Length'};
function iiGet(d, k) { let v = d.get(k); if (v === undefined) for (const a in IIABBR) if (IIABBR[a] === k) { v = d.get(a); if (v !== undefined) break; } return v; }

function readInlineImage(c, dict) {
  const b = c.b, n = c.n;
  let i = c.i; if (i < n && WS[b[i]]) i++;
  const ds = i;
  const isEI = (k) => b[k] === 69 && b[k + 1] === 73 && (k + 2 >= n || WS[b[k + 2]] || DL[b[k + 2]]);
  // known length?
  let len = -1;
  const F = iiGet(dict, 'Filter'), Lk = iiGet(dict, 'Length');
  if (typeof Lk === 'number' && Lk > 0) len = Lk;
  else if (F === undefined || (Array.isArray(F) && !F.length)) {
    const w = iiGet(dict, 'Width'), h = iiGet(dict, 'Height'); let bpc = iiGet(dict, 'BitsPerComponent');
    const im = iiGet(dict, 'ImageMask') === true; let cs = iiGet(dict, 'ColorSpace'); let nc = 0;
    if (im) { nc = 1; bpc = 1; }
    else if (cs instanceof Name) nc = {G: 1, DeviceGray: 1, RGB: 3, DeviceRGB: 3, CMYK: 4, DeviceCMYK: 4, I: 1, Indexed: 1}[cs.v] || 0;
    else if (Array.isArray(cs) && cs[0] instanceof Name && /^(I|Indexed)$/.test(cs[0].v)) nc = 1;
    if (typeof w === 'number' && typeof h === 'number' && typeof bpc === 'number' && nc) len = h * Math.ceil(w * nc * bpc / 8);
  }
  if (len >= 0 && ds + len <= n) {
    let k = ds + len; while (k < n && WS[b[k]]) k++;
    if (isEI(k)) { c.i = Math.min(k + 2, n); return b.slice(ds, ds + len); }
  }
  for (let k = ds; k < n - 1; k++) {
    if (b[k] !== 69 || b[k + 1] !== 73 || !(k === ds || WS[b[k - 1]]) || !isEI(k)) continue;
    let ok = true; // following bytes must look like content-stream text
    for (let q = k + 2; q < Math.min(n, k + 20); q++) { const x = b[q]; if (x > 0x7e || (x < 0x20 && !WS[x])) { ok = false; break; } }
    if (!ok) continue;
    const de = (k > ds && WS[b[k - 1]]) ? k - 1 : k;
    c.i = k + 2; return b.slice(ds, de);
  }
  c.i = n; return b.slice(ds, n);
}

function tokenize(bytes, opts) {
  if (!(bytes instanceof Uint8Array)) bytes = bytes ? new Uint8Array(bytes) : new Uint8Array(0);
  const maxOps = (opts && opts.maxOps) || MAX_OPS;
  const c = {b: bytes, n: bytes.length, i: 0, kind: 0, val: null, op: '', at: 0};
  const ops = []; let stack = [], opStart = -1;
  for (;;) {
    lex(c, 0);
    if (c.kind === 2) break;
    if (c.kind === 3 || c.kind === 4) continue;
    if (c.kind === 0) { if (opStart < 0) opStart = c.at; if (stack.length >= MAX_STACK) stack = []; stack.push(c.val); continue; }
    const start = opStart < 0 ? c.at : opStart;
    if (c.op === 'BI') {
      const e = []; let key = null, sawID = false;
      for (let g = 0; g < 10000; g++) {
        lex(c, 1);
        if (c.kind === 2) break;
        if (c.kind === 1) { if (c.op === 'ID') { sawID = true; break; } continue; }
        if (c.kind !== 0) continue;
        if (key === null) { if (c.val instanceof Name) key = c.val.v; } else { e.push([key, c.val]); key = null; }
      }
      const d = new Dict(e);
      const data = sawID ? readInlineImage(c, d) : new Uint8Array(0);
      ops.push({op: 'BI', args: [d], data, start, end: c.i});
    } else ops.push({op: c.op, args: stack, start, end: c.i});
    stack = []; opStart = -1;
    if (ops.length > maxOps) throw new Error('This content stream has too many operators to process.');
  }
  return ops;
}

/* ------------------------------------------------------------------ serializer */
function fmtNum(v) {
  if (!isFinite(v)) return '0';
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
  let s = String(v);
  if (/e/i.test(s)) { if (Math.abs(v) < 1e-10) return '0'; s = v.toFixed(10).replace(/\.?0+$/, ''); if (/e/i.test(s)) s = v > 0 ? '1e15'.replace('1e15', '999999999999999') : '-999999999999999'; }
  return s;
}
const NAME_OK = new Uint8Array(256); for (let x = 0x21; x <= 0x7e; x++) NAME_OK[x] = 1; [35, 40, 41, 60, 62, 91, 93, 123, 125, 47, 37].forEach(x => NAME_OK[x] = 0);
function encName(s) { let r = '/'; for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i) & 255; r += NAME_OK[x] ? String.fromCharCode(x) : '#' + (x < 16 ? '0' : '') + x.toString(16); } return r; }
function encStr(s) {
  const b = s.bytes;
  if (s.hex) { let r = '<'; for (let i = 0; i < b.length; i++) r += (b[i] < 16 ? '0' : '') + b[i].toString(16); return r + '>'; }
  let r = '(';
  for (let i = 0; i < b.length; i++) { const x = b[i]; if (x === 40 || x === 41 || x === 92) r += '\\' + String.fromCharCode(x); else if (x === 13) r += '\\r'; else if (x === 10) r += '\\n'; else r += String.fromCharCode(x); }
  return r + ')';
}
function encVal(v, depth) {
  if (depth > MAX_DEPTH + 2) return 'null';
  if (typeof v === 'number') return fmtNum(v);
  if (v === true) return 'true'; if (v === false) return 'false'; if (v === null || v === undefined) return 'null';
  if (v instanceof Name) return encName(v.v);
  if (v instanceof Str) return encStr(v);
  if (Array.isArray(v)) return '[' + v.map(x => encVal(x, depth + 1)).join(' ') + ']';
  if (v instanceof Dict) return '<<' + v.e.map(([k, x]) => encName(k) + ' ' + encVal(x, depth + 1)).join(' ') + '>>';
  return 'null';
}
function toBytes(str) { const u = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 255; return u; }
function serialize(ops) {
  const parts = []; let cur = '';
  for (const o of ops) {
    if (!o) continue;
    if (o.op === 'BI') {
      const d = o.args[0] instanceof Dict ? o.args[0] : new Dict();
      cur += 'BI ' + d.e.map(([k, x]) => encName(k) + ' ' + encVal(x, 1)).join(' ') + ' ID ';
      parts.push(cur); cur = '';
      parts.push(latin1(o.data || new Uint8Array(0), 0, (o.data || []).length));
      cur = '\nEI\n';
    } else {
      cur += (o.args && o.args.length ? o.args.map(x => encVal(x, 0)).join(' ') + ' ' : '') + o.op + '\n';
    }
    if (cur.length > 65536) { parts.push(cur); cur = ''; }
  }
  parts.push(cur);
  let total = 0; for (const p of parts) total += p.length;
  const out = new Uint8Array(total); let o = 0;
  for (const p of parts) { for (let i = 0; i < p.length; i++) out[o++] = p.charCodeAt(i) & 255; }
  return out;
}

/* ------------------------------------------------------------------ pdf-lib helpers */
const N = (k) => P().PDFName.of(k);
function lk(doc, o) { const L = P(); let g = 0; while (o instanceof L.PDFRef && g++ < 32) o = doc.context.lookup(o); return o; }
function dget(doc, dict, k) { if (!dict || !(dict instanceof P().PDFDict)) return undefined; return lk(doc, dict.get(N(k))); }
function num(o, d) { return o instanceof P().PDFNumber ? o.asNumber() : d; }
function nm(o) { return o instanceof P().PDFName ? o.decodeText() : undefined; }
function arrNums(doc, a) { a = lk(doc, a); if (!(a instanceof P().PDFArray)) return null; const r = []; for (let i = 0; i < a.size() && i < 64; i++) { const v = num(lk(doc, a.get(i))); if (v === undefined) return null; r.push(v); } return r; }
function pdfText(o) { const L = P(); if (o instanceof L.PDFString || o instanceof L.PDFHexString) { try { return o.decodeText(); } catch (e) { return ''; } } return undefined; }
function strText(s) { // our Str -> PDF text string
  const b = s.bytes;
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) { let r = ''; for (let i = 2; i + 1 < b.length; i += 2) r += String.fromCharCode(b[i] << 8 | b[i + 1]); return r; }
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) { try { return new TextDecoder('utf-8').decode(b.subarray(3)); } catch (e) { /* fallthrough */ } }
  return latin1(b, 0, b.length);
}

function readCapped(stream, cap) {
  if (typeof stream.readBlock === 'function' && 'bufferLength' in stream) {
    let guard = 0;
    while (!stream.eof && stream.bufferLength <= cap) { stream.readBlock(); if (++guard > 1e8) break; }
    if (stream.bufferLength > cap) throw new Error('A stream in this PDF expands to more than ' + Math.round(cap / 1048576) + ' MB; refusing to process it.');
    return stream.buffer.slice(0, stream.bufferLength);
  }
  const all = stream.getBytes(); if (all.length > cap) throw new Error('A stream in this PDF is too large to process.');
  return all instanceof Uint8Array ? all.slice() : new Uint8Array(all);
}
const IMG_FILTERS = /^(DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode|DCT|CCF)$/;
function filtersOf(doc, dict) {
  const f = dget(doc, dict, 'Filter'); const L = P();
  if (f instanceof L.PDFName) return [f.decodeText()];
  if (f instanceof L.PDFArray) { const r = []; for (let i = 0; i < f.size() && i < 16; i++) { const x = nm(lk(doc, f.get(i))); if (x) r.push(x); } return r; }
  return [];
}
// decode a PDF stream (all filters except image codecs); cap in bytes
function decodeStream(s, cap) {
  cap = cap || CONTENT_CAP; const L = P();
  if (!(s instanceof L.PDFStream)) throw new Error('Not a stream.');
  if (!(s instanceof L.PDFRawStream)) { // pdf-lib generated stream (PDFContentStream / PDFFlateStream)
    const contents = s.getContents();
    const f = s.dict.get(N('Filter'));
    if (!f) return contents.slice ? contents.slice() : new Uint8Array(contents);
    return readCapped(L.decodePDFRawStream({dict: s.dict, contents, transform: undefined}), cap);
  }
  try { return readCapped(L.decodePDFRawStream({dict: s.dict, contents: s.contents, transform: s.transform}), cap); }
  catch (e) { if (/expands to more than|too large/.test(e.message)) throw e; throw new Error('Could not decode a stream in this PDF (' + (e && e.message ? e.message.slice(0, 80) : 'unknown filter') + ').'); }
}
async function deflate(u8) {
  const cs = new CompressionStream('deflate'); const w = cs.writable.getWriter(); w.write(u8); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
async function inflate(u8, cap) {
  const ds = new DecompressionStream('deflate'); const w = ds.writable.getWriter();
  w.write(u8).catch(() => {}); w.close().catch(() => {});
  const rd = ds.readable.getReader(); const chunks = []; let tot = 0;
  for (;;) { const {done, value} = await rd.read(); if (done) break; chunks.push(value); tot += value.length; if (tot > cap) { try { rd.cancel(); } catch (e) {} throw new Error('A stream in this PDF expands beyond the size limit.'); } }
  const out = new Uint8Array(tot); let o = 0; for (const ch of chunks) { out.set(ch, o); o += ch.length; } return out;
}

function pageContentBytes(doc, pageIndex) {
  const page = getPage(doc, pageIndex); const L = P();
  const c = lk(doc, page.node.get(N('Contents')));
  const list = [];
  if (c instanceof L.PDFStream) list.push(c);
  else if (c instanceof L.PDFArray) for (let i = 0; i < c.size() && i < 10000; i++) { const s = lk(doc, c.get(i)); if (s instanceof L.PDFStream) list.push(s); }
  const parts = []; let tot = 0;
  for (const s of list) { const b = decodeStream(s, CONTENT_CAP - tot); parts.push(b); tot += b.length + 1; }
  const out = new Uint8Array(Math.max(0, tot)); let o = 0;
  for (const b of parts) { out.set(b, o); o += b.length; out[o++] = 10; }
  return out.subarray(0, Math.max(0, o));
}
function getPage(doc, i) {
  if (!doc || typeof doc.getPageCount !== 'function') throw new Error('No PDF document given.');
  const n = pageCount(doc);
  if (!(i >= 0 && i < n) || Math.floor(i) !== i) throw new Error('Page ' + (i + 1) + ' does not exist (the document has ' + n + ' pages).');
  try { return doc.getPage(i); } catch (e) { throw new Error('The page tree of this PDF is damaged; page ' + (i + 1) + ' cannot be read.'); }
}
function pageCount(doc) {
  try { return doc.getPageCount(); } catch (e) { throw new Error('The page tree of this PDF is damaged (' + (e instanceof RangeError ? 'it refers to itself' : 'unreadable') + ').'); }
}

/* ------------------------------------------------------------------ matrices */
const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2]; if (!d || !isFinite(d)) return null; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const ID = [1, 0, 0, 1, 0, 0];
function boxOf(m, x0, y0, x1, y1) {
  const a = ap(m, x0, y0), b = ap(m, x1, y0), c = ap(m, x1, y1), d = ap(m, x0, y1);
  return [Math.min(a[0], b[0], c[0], d[0]), Math.min(a[1], b[1], c[1], d[1]), Math.max(a[0], b[0], c[0], d[0]), Math.max(a[1], b[1], c[1], d[1])];
}
const fin = (v) => isFinite(v) ? v : 0;

/* ------------------------------------------------------------------ glyph names / encodings */
let ENC = null;
function encTables() {
  if (ENC) return ENC;
  const L = P(); const g2u = new Map(), u2g = new Map();
  const win = new Array(256).fill(null), std = new Array(256).fill(null), sym = new Array(256).fill(null), zapf = new Array(256).fill(null);
  const take = (font, arr) => { try { const e = L.StandardFontEmbedder.for(font).encoding; for (const cp in e.unicodeMappings) { const [code, name] = e.unicodeMappings[cp]; if (code >= 0 && code < 256 && arr && !arr[code]) arr[code] = name; if (!g2u.has(name)) g2u.set(name, String.fromCodePoint(+cp)); if (!u2g.has(+cp)) u2g.set(+cp, name); } } catch (e) { /* ignore */ } };
  take('Helvetica', win); take('Symbol', sym); take('ZapfDingbats', zapf);
  for (let c = 32; c < 127; c++) std[c] = win[c];
  std[39] = 'quoteright'; std[96] = 'quoteleft';
  const hi = '161 exclamdown 162 cent 163 sterling 164 fraction 165 yen 166 florin 167 section 168 currency 169 quotesingle 170 quotedblleft 171 guillemotleft 172 guilsinglleft 173 guilsinglright 174 fi 175 fl 177 endash 178 dagger 179 daggerdbl 180 periodcentered 182 paragraph 183 bullet 184 quotesinglbase 185 quotedblbase 186 quotedblright 187 guillemotright 188 ellipsis 189 perthousand 191 questiondown 193 grave 194 acute 195 circumflex 196 tilde 197 macron 198 breve 199 dotaccent 200 dieresis 202 ring 203 cedilla 205 hungarumlaut 206 ogonek 207 caron 208 emdash 225 AE 227 ordfeminine 232 Lslash 233 Oslash 234 OE 235 ordmasculine 241 ae 245 dotlessi 248 lslash 249 oslash 250 oe 251 germandbls'.split(' ');
  for (let i = 0; i + 1 < hi.length; i += 2) std[+hi[i]] = hi[i + 1];
  const extra = {fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', dotlessi: 'ı', Lslash: 'Ł', lslash: 'ł', fraction: '⁄', hungarumlaut: '˝', ogonek: '˛', caron: 'ˇ', dotaccent: '˙', ring: '˚', breve: '˘', minus: '−', quotesingle: "'", grave: '`', nbspace: ' ', sfthyphen: '­', Euro: '€', apple: '', dotlessj: 'ȷ', Delta: '∆', Omega: 'Ω', mu: 'µ', lozenge: '◊', notequal: '≠', infinity: '∞', lessequal: '≤', greaterequal: '≥', partialdiff: '∂', summation: '∑', product: '∏', pi: 'π', integral: '∫', radical: '√', approxequal: '≈', space: ' ', nonbreakingspace: ' '};
  for (const k in extra) if (!g2u.has(k)) g2u.set(k, extra[k]);
  const macU = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄¤‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
  const mac = new Array(256).fill(null);
  for (let c = 32; c < 127; c++) mac[c] = std[c] === 'quoteright' ? 'quotesingle' : (std[c] === 'quoteleft' ? 'grave' : std[c]);
  for (let c = 128; c < 256; c++) { const cp = macU.charCodeAt(c - 128); mac[c] = u2g.get(cp) || ('uni' + cp.toString(16).toUpperCase().padStart(4, '0')); }
  ENC = {g2u, u2g, WinAnsiEncoding: win, StandardEncoding: std, MacRomanEncoding: mac, MacExpertEncoding: std, Symbol: sym, ZapfDingbats: zapf};
  return ENC;
}
function glyphUni(name, depth) {
  if (!name || (depth || 0) > 4) return null;
  const T = encTables(); let u = T.g2u.get(name); if (u) return u;
  const base = name.split('.')[0];
  if (base !== name && base) { u = T.g2u.get(base); if (u) return u; }
  if (base.indexOf('_') > 0) { const parts = base.split('_').map(p => glyphUni(p, (depth || 0) + 1)); return parts.every(Boolean) ? parts.join('') : null; }
  let m = /^uni((?:[0-9A-Fa-f]{4})+)$/.exec(base);
  if (m) { let r = ''; for (let i = 0; i < m[1].length; i += 4) r += String.fromCharCode(parseInt(m[1].substr(i, 4), 16)); return r; }
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(base);
  if (m) { const cp = parseInt(m[1], 16); if (cp <= 0x10ffff) return String.fromCodePoint(cp); }
  return null;
}
const afmCache = new Map();
function afm(name) {
  if (afmCache.has(name)) return afmCache.get(name);
  let f = null; try { f = P().StandardFontEmbedder.for(name).font; } catch (e) { f = null; }
  afmCache.set(name, f); return f;
}
function stdName(base) {
  if (!base) return null;
  let s = base.replace(/^[A-Z]{6}\+/, ''); const l = s.toLowerCase().replace(/[\s,_-]/g, '');
  const bold = /bold|black|heavy|semibold|demi/.test(l), it = /italic|oblique/.test(l);
  if (/^symbol/.test(l)) return 'Symbol';
  if (/zapfdingbats|dingbats/.test(l)) return 'ZapfDingbats';
  if (/^(helvetica|arial|liberationsans|nimbussans)/.test(l)) return 'Helvetica' + (bold && it ? '-BoldOblique' : bold ? '-Bold' : it ? '-Oblique' : '');
  if (/^(times|liberationserif|nimbusrom)/.test(l)) return bold && it ? 'Times-BoldItalic' : bold ? 'Times-Bold' : it ? 'Times-Italic' : 'Times-Roman';
  if (/^(courier|liberationmono|nimbusmon)/.test(l)) return 'Courier' + (bold && it ? '-BoldOblique' : bold ? '-Bold' : it ? '-Oblique' : '');
  return null;
}

/* ------------------------------------------------------------------ CMaps */
function parseCMap(bytes) {
  const r = {cs: [], uni: new Map(), uniRanges: [], cid: new Map(), cidRanges: [], usecmap: null, wmode: 0};
  let ops; try { ops = tokenize(bytes, {maxOps: 2e6}); } catch (e) { return r; }
  const hexNum = (s) => { let v = 0; for (let i = 0; i < s.bytes.length && i < 4; i++) v = v * 256 + s.bytes[i]; return v; };
  const u16 = (b) => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] << 8 | b[i + 1]); if (b.length & 1) s += String.fromCharCode(b[b.length - 1]); return s; };
  let cnt = 0;
  for (const o of ops) {
    const a = o.args;
    if (o.op === 'endcodespacerange') { for (let i = 0; i + 1 < a.length; i += 2) if (a[i] instanceof Str && a[i + 1] instanceof Str && a[i].bytes.length >= 1 && a[i].bytes.length <= 4) r.cs.push({len: a[i].bytes.length, lo: Array.from(a[i].bytes), hi: Array.from(a[i + 1].bytes)}); }
    else if (o.op === 'endbfchar') { for (let i = 0; i + 1 < a.length && cnt < 200000; i += 2, cnt++) { if (a[i] instanceof Str) { const d = a[i + 1]; r.uni.set(hexNum(a[i]), d instanceof Str ? u16(d.bytes) : (d instanceof Name ? (glyphUni(d.v) || '') : '')); } } }
    else if (o.op === 'endbfrange') {
      for (let i = 0; i + 2 < a.length && cnt < 200000; i += 3) {
        if (!(a[i] instanceof Str) || !(a[i + 1] instanceof Str)) continue;
        const lo = hexNum(a[i]), hi = hexNum(a[i + 1]), d = a[i + 2];
        if (hi < lo) continue;
        if (Array.isArray(d)) { for (let k = 0; k <= hi - lo && k < d.length && cnt < 200000; k++, cnt++) if (d[k] instanceof Str) r.uni.set(lo + k, u16(d[k].bytes)); }
        else if (d instanceof Str) {
          const base = u16(d.bytes);
          if (hi - lo < 512) { for (let k = 0; k <= hi - lo; k++, cnt++) r.uni.set(lo + k, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + k)); }
          else if (r.uniRanges.length < 10000) r.uniRanges.push([lo, hi, base]);
        }
      }
    }
    else if (o.op === 'endcidchar') { for (let i = 0; i + 1 < a.length && cnt < 200000; i += 2, cnt++) if (a[i] instanceof Str && typeof a[i + 1] === 'number') r.cid.set(hexNum(a[i]), a[i + 1]); }
    else if (o.op === 'endcidrange') { for (let i = 0; i + 2 < a.length; i += 3) if (a[i] instanceof Str && a[i + 1] instanceof Str && typeof a[i + 2] === 'number' && r.cidRanges.length < 100000) r.cidRanges.push([hexNum(a[i]), hexNum(a[i + 1]), a[i + 2]]); }
    else if (o.op === 'usecmap' && a[0] instanceof Name) r.usecmap = a[0].v;
    else if (o.op === 'def' && a[0] instanceof Name && a[0].v === 'WMode' && a[1] === 1) r.wmode = 1;
  }
  return r;
}
const cs = (len, lo, hi) => ({len, lo, hi});
const PREDEF = [
  [/^Identity-([HV])$/, 'identity', () => [cs(2, [0, 0], [255, 255])]],
  [/^Uni(GB|CNS|JIS|KS|Japan1)-UCS2(-HW)?-([HV])$/, 'ucs2', () => [cs(2, [0, 0], [255, 255])]],
  [/^Uni(GB|CNS|JIS|KS|Japan1)-UTF16-([HV])$/, 'utf16', () => [cs(2, [0, 0], [0xd7, 0xff]), cs(2, [0xe0, 0], [0xff, 0xff]), cs(4, [0xd8, 0, 0xdc, 0], [0xdb, 0xff, 0xdf, 0xff])]],
  [/^(GBK|GBK2K|GBpc|GB|GBT|GBKp|GBTpc)-EUC-([HV])$|^GBK2K-([HV])$/, 'gbk', () => [cs(1, [0], [0x80]), cs(2, [0x81, 0x40], [0xfe, 0xfe])]],
  [/RKSJ/, 'shift_jis', () => [cs(1, [0], [0x80]), cs(1, [0xa0], [0xdf]), cs(2, [0x81, 0x40], [0x9f, 0xfc]), cs(2, [0xe0, 0x40], [0xfc, 0xfc])]],
  [/^(EUC|EUC-H|EUC-V)$/, 'euc-jp', () => [cs(1, [0], [0x80]), cs(2, [0x8e, 0xa0], [0x8e, 0xdf]), cs(2, [0xa1, 0xa1], [0xfe, 0xfe])]],
  [/^(H|V)$/, 'jis', () => [cs(2, [0x21, 0x21], [0x7e, 0x7e])]],
  [/^KSC/, 'euc-kr', () => [cs(1, [0], [0x80]), cs(2, [0x81, 0x41], [0xfe, 0xfe])]],
  [/B5|CNS-EUC/, 'big5', () => [cs(1, [0], [0x80]), cs(2, [0x81, 0x40], [0xfe, 0xfe])]],
];
function predefCMap(name) {
  for (const [re, kind, ranges] of PREDEF) if (re.test(name)) return {kind, cs: ranges(), vertical: /-V$|^V$/.test(name)};
  return null;
}

/* ------------------------------------------------------------------ fonts */
function readWArray(doc, w) {
  const map = new Map(), ranges = []; w = lk(doc, w); const L = P();
  if (!(w instanceof L.PDFArray)) return {map, ranges};
  const n = Math.min(w.size(), 200000);
  for (let i = 0; i < n;) {
    const a = num(lk(doc, w.get(i))); const b = lk(doc, w.get(i + 1));
    if (a === undefined) { i++; continue; }
    if (b instanceof L.PDFArray) { for (let k = 0; k < b.size() && k < 65536; k++) { const v = num(lk(doc, b.get(k))); if (v !== undefined) map.set(a + k, v); } i += 2; }
    else { const last = num(b), v = num(lk(doc, w.get(i + 2))); if (last !== undefined && v !== undefined) { if (last - a < 4096) for (let k = a; k <= last; k++) map.set(k, v); else ranges.push([a, last, v]); } i += 3; }
  }
  return {map, ranges};
}
function fontDescMetrics(doc, fd, fallback) {
  let asc = num(dget(doc, fd, 'Ascent')), desc = num(dget(doc, fd, 'Descent'));
  if (!(asc > 0 && asc < 3000)) asc = fallback ? fallback[0] : 800;
  if (!(desc <= 0 && desc > -3000)) desc = fallback ? fallback[1] : -200;
  if (asc - desc < 300) { asc = 800; desc = -200; }
  return [asc / 1000, desc / 1000];
}

function loadFont(doc, fontObj, cache) {
  const L = P(); const dict = lk(doc, fontObj);
  if (!(dict instanceof L.PDFDict)) return null;
  if (cache.has(dict)) return cache.get(dict);
  let f = null;
  try { f = buildFont(doc, dict); } catch (e) { f = null; }
  if (!f) f = fallbackFont();
  cache.set(dict, f); return f;
}
let FALLBACK = null;
function fallbackFont() {
  if (FALLBACK) return FALLBACK;
  const T = encTables(), a = afm('Helvetica');
  FALLBACK = {kind: 'simple', name: 'Helvetica', vertical: false, ascent: 0.718, descent: -0.207, fallback: true,
    codes: simpleCodes, uni: (c) => String.fromCharCode(c), width: (c) => { const n = T.WinAnsiEncoding[c]; return ((a && n && a.CharWidths[n]) || 500) / 1000; }};
  return FALLBACK;
}
function simpleCodes(bytes) { const r = new Array(bytes.length); for (let i = 0; i < bytes.length; i++) r[i] = [bytes[i], 1, i]; return r; }

function buildFont(doc, dict) {
  const L = P(); const sub = nm(dget(doc, dict, 'Subtype'));
  const tuS = dget(doc, dict, 'ToUnicode');
  let tu = null; if (tuS instanceof L.PDFStream) { try { tu = parseCMap(decodeStream(tuS, 8 << 20)); } catch (e) { tu = null; } }
  const tuGet = (c) => { if (!tu) return undefined; const v = tu.uni.get(c); if (v !== undefined) return v; for (const [lo, hi, base] of tu.uniRanges) if (c >= lo && c <= hi) return base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - lo)); return undefined; };
  const base = nm(dget(doc, dict, 'BaseFont')) || '';
  if (sub === 'Type0') {
    const encO = dget(doc, dict, 'Encoding'); let kind = 'identity', ranges = null, vertical = false, emb = null;
    if (encO instanceof L.PDFName) { const p = predefCMap(encO.decodeText()); if (p) { kind = p.kind; ranges = p.cs; vertical = p.vertical; } }
    else if (encO instanceof L.PDFStream) {
      try { emb = parseCMap(decodeStream(encO, 8 << 20)); } catch (e) { emb = null; }
      if (emb) { kind = 'embedded'; ranges = emb.cs.length ? emb.cs : null; vertical = emb.wmode === 1 || num(dget(doc, encO, 'WMode')) === 1;
        if (emb.usecmap) { const p = predefCMap(emb.usecmap); if (p) { if (!ranges) ranges = p.cs; emb.parentKind = p.kind; } } }
    }
    if (!ranges) ranges = [cs(2, [0, 0], [255, 255])];
    const byLen = [[], [], [], [], []]; let minLen = 4; for (const r of ranges) { byLen[r.len].push(r); if (r.len < minLen) minLen = r.len; }
    const descs = dget(doc, dict, 'DescendantFonts'); const cid = descs instanceof L.PDFArray ? lk(doc, descs.get(0)) : null;
    const W = readWArray(doc, cid instanceof L.PDFDict ? cid.get(N('W')) : null);
    const DW = num(dget(doc, cid, 'DW'), 1000);
    const dw2 = arrNums(doc, cid instanceof L.PDFDict ? cid.get(N('DW2')) : null) || [880, -1000];
    const fd = dget(doc, cid, 'FontDescriptor');
    const [asc, desc] = fontDescMetrics(doc, fd);
    const decName = {gbk: 'gbk', shift_jis: 'shift_jis', 'euc-jp': 'euc-jp', jis: 'euc-jp', 'euc-kr': 'euc-kr', big5: 'big5'}[kind === 'embedded' ? emb.parentKind : kind];
    let dec = null; if (decName) { try { dec = new TextDecoder(decName); } catch (e) { dec = null; } }
    const uniKind = kind === 'embedded' ? emb.parentKind : kind;
    const uniCache = new Map();
    const codes = (b) => {
      const out = []; const n = b.length;
      for (let i = 0; i < n;) {
        let len = 0, code = 0, acc = 0;
        for (let l = 1; l <= 4 && i + l <= n; l++) {
          acc = acc * 256 + b[i + l - 1];
          const rs = byLen[l];
          for (let q = 0; q < rs.length; q++) { const r = rs[q]; let ok = true; for (let k = 0; k < l; k++) { const x = b[i + k]; if (x < r.lo[k] || x > r.hi[k]) { ok = false; break; } } if (ok) { len = l; break; } }
          if (len) { code = acc; break; }
        }
        if (!len) { len = Math.min(minLen, n - i); code = 0; for (let k = 0; k < len; k++) code = code * 256 + b[i + k]; }
        out.push([code, len, i]); i += len;
      }
      return out;
    };
    const cidOf = (code, len) => {
      if (kind === 'identity') return code;
      if (kind === 'embedded') {
        const v = emb.cid.get(code); if (v !== undefined) return v;
        for (const [lo, hi, c0] of emb.cidRanges) if (code >= lo && code <= hi) return c0 + code - lo;
        if (emb.parentKind === 'identity') return code;
      }
      if (code >= 0x20 && code <= 0x7e && (len === 1 || uniKind === 'ucs2' || uniKind === 'utf16')) return code - 31;
      return -1;
    };
    const width = (code, len) => {
      if (vertical) return -dw2[1] / 1000;
      const c = cidOf(code, len); if (c >= 0) { const v = W.map.get(c); if (v !== undefined) return v / 1000; for (const [lo, hi, w] of W.ranges) if (c >= lo && c <= hi) return w / 1000; }
      return DW / 1000;
    };
    const hwidth = (code, len) => { const c = cidOf(code, len); if (c >= 0) { const v = W.map.get(c); if (v !== undefined) return v / 1000; } return DW / 1000; };
    const uni = (code, len) => {
      const t = tuGet(code); if (t !== undefined && t !== '') return t;
      const key = code * 8 + len; if (uniCache.has(key)) return uniCache.get(key);
      let r = '\uFFFD';
      if (uniKind === 'ucs2') r = String.fromCharCode(code);
      else if (uniKind === 'utf16') r = len === 4 ? String.fromCharCode(code >>> 16, code & 0xffff) : String.fromCharCode(code);
      else if (dec) { const bb = new Uint8Array(len); for (let k = len - 1, v = code; k >= 0; k--, v = Math.floor(v / 256)) bb[k] = (v & 255) | (uniKind === 'jis' ? 0x80 : 0); try { r = dec.decode(bb); } catch (e) { r = '\uFFFD'; } }
      if (uniCache.size < 100000) uniCache.set(key, r);
      return r;
    };
    return {kind: 'type0', name: base, vertical, ascent: asc, descent: desc, codes, width, hwidth, uni, dw2: [dw2[0] / 1000, dw2[1] / 1000]};
  }
  // simple / Type3
  const type3 = sub === 'Type3';
  const fm = type3 ? (arrNums(doc, dict.get(N('FontMatrix'))) || [0.001, 0, 0, 0.001, 0, 0]) : null;
  const fd = dget(doc, dict, 'FontDescriptor');
  const embedded = !!(fd instanceof L.PDFDict && (fd.get(N('FontFile')) || fd.get(N('FontFile2')) || fd.get(N('FontFile3'))));
  const std = stdName(base); const A = std ? afm(std) : null;
  const flags = num(dget(doc, fd, 'Flags'), 0); const symbolic = !!(flags & 4) && !(flags & 32);
  const T = encTables();
  let names = null;
  const encO = dget(doc, dict, 'Encoding');
  const baseEnc = (n) => T[n] ? T[n].slice() : null;
  if (std === 'Symbol' || std === 'ZapfDingbats') names = T[std].slice();
  if (encO instanceof L.PDFName) names = baseEnc(encO.decodeText()) || names;
  else if (encO instanceof L.PDFDict) {
    const be = nm(dget(doc, encO, 'BaseEncoding'));
    names = (be && baseEnc(be)) || names || (type3 ? new Array(256).fill(null) : (symbolic && embedded ? new Array(256).fill(null) : T.StandardEncoding.slice()));
    const d = dget(doc, encO, 'Differences');
    if (d instanceof L.PDFArray) { let code = 0; for (let i = 0; i < d.size() && i < 4096; i++) { const v = lk(doc, d.get(i)); if (v instanceof L.PDFNumber) code = v.asNumber() | 0; else if (v instanceof L.PDFName) { if (code >= 0 && code < 256) names[code] = v.decodeText(); code++; } } }
  }
  if (!names) names = type3 ? new Array(256).fill(null) : (symbolic ? new Array(256).fill(null) : (sub === 'TrueType' ? T.WinAnsiEncoding.slice() : T.StandardEncoding.slice()));
  const widthsA = lk(doc, dict.get(N('Widths'))); const fc = num(dget(doc, dict, 'FirstChar'), 0);
  let widths = null;
  if (widthsA instanceof L.PDFArray) { widths = new Float64Array(Math.min(widthsA.size(), 65536)); for (let i = 0; i < widths.length; i++) widths[i] = num(lk(doc, widthsA.get(i)), 0); }
  const mw = num(dget(doc, fd, 'MissingWidth'), 0);
  const scale = type3 ? fm[0] : 0.001;
  let asc, desc;
  if (type3) {
    const bb = arrNums(doc, dict.get(N('FontBBox')));
    asc = bb ? bb[3] * fm[3] : 0.8; desc = bb ? bb[1] * fm[3] : -0.2;
    if (!(asc > desc) || asc - desc < 0.3 || asc - desc > 3) { asc = 0.8; desc = -0.2; }
  } else if (fd instanceof L.PDFDict) [asc, desc] = fontDescMetrics(doc, fd, A ? [A.Ascender || 800, A.Descender || -200] : null);
  else if (A) { asc = (A.Ascender || 800) / 1000; desc = (A.Descender || -200) / 1000; }
  else { asc = 0.8; desc = -0.2; }
  const AF = A || (!widths ? afm('Helvetica') : null);
  const width = (code) => {
    if (widths) { const k = code - fc; if (k >= 0 && k < widths.length) return widths[k] * scale; if (!A) return mw * scale; }
    if (AF) { const n = names[code] || T.StandardEncoding[code]; const w = n && AF.CharWidths[n]; if (w !== undefined && w !== null) return w / 1000; return (mw || (A ? 0 : 500)) / 1000; }
    return mw * scale;
  };
  const uni = (code) => {
    const t = tuGet(code); if (t !== undefined && t !== '') return t;
    const n = names[code]; if (n) { const u = glyphUni(n); if (u) return u; }
    if (symbolic || type3) return String.fromCharCode(code);
    const w = T.WinAnsiEncoding[code]; const u = w && glyphUni(w); return u || String.fromCharCode(code);
  };
  return {kind: type3 ? 'type3' : 'simple', name: base, vertical: false, ascent: asc, descent: desc, codes: simpleCodes, width, uni, type3};
}

/* ------------------------------------------------------------------ interpreter */
// Walks a page's content (and Form XObjects). Handlers (all optional):
//  glyph(g)  g = {u, box, fs, sc, opIndex, glyphIndex, elem, b0, b1, adv, tfs, isSpace, origin, dir, mcs, vertical}
//  image({sc, opIndex, name, ref, xobj, ctm})      inlineImage({sc, opIndex, op, ctm})
//  path({sc, ops:[opIndexes], paint: opIndex, bbox, clip})     form({sc (child), parent, name, ref, xobj, ctm})
// sc (stream context) = {key, formPath:[names], ops, resources (PDFDict|undefined), ref, xobj, parent, children:Map}
class Interp {
  constructor(doc, h, o) {
    this.doc = doc; this.h = h || {}; this.o = o || {}; this.fonts = new Map(); this.formOps = new Map();
    this.count = 0; this.last = performance.now(); this.warnings = []; this.streams = new Map(); this.mcs = [];
    this.budget = this.o.maxOps || 30e6;
  }
  warn(m) { if (this.warnings.length < 50 && !this.warnings.includes(m)) this.warnings.push(m); }
  async page(pageIndex) {
    const page = getPage(this.doc, pageIndex);
    let bytes; try { bytes = pageContentBytes(this.doc, pageIndex); } catch (e) { throw new Error('Page ' + (pageIndex + 1) + ': ' + e.message); }
    const ops = tokenize(bytes);
    const res = lk(this.doc, page.node.Resources ? page.node.Resources() : page.node.get(N('Resources')));
    const sc = {key: '', formPath: [], ops, resources: res instanceof P().PDFDict ? res : undefined, ref: null, xobj: null, parent: null, children: new Map(), page};
    this.root = sc; this.streams.set('', sc);
    await this.run(sc, ID.slice(), 0, new Set());
    return sc;
  }
  async runForm(xobjRef, ctm, parentRes) { // e.g. annotation appearance streams
    const L = P(); const x = lk(this.doc, xobjRef); if (!(x instanceof L.PDFStream)) return null;
    const ops = this.getFormOps(x); if (!ops) return null;
    const r = dget(this.doc, x.dict, 'Resources');
    const sc = {key: 'ap', formPath: [], ops, resources: r instanceof L.PDFDict ? r : parentRes, ref: xobjRef instanceof L.PDFRef ? xobjRef : null, xobj: x, parent: null, children: new Map()};
    const m = arrNums(this.doc, x.dict.get(N('Matrix'))) || ID;
    await this.run(sc, mul(m.length === 6 ? m : ID, ctm), 1, new Set(sc.ref ? [sc.ref.toString()] : []));
    return sc;
  }
  getFormOps(x) {
    if (this.formOps.has(x)) return this.formOps.get(x);
    let ops = null;
    try { ops = tokenize(decodeStream(x, CONTENT_CAP)); } catch (e) { this.warn('A form XObject could not be read: ' + e.message); ops = null; }
    this.formOps.set(x, ops); return ops;
  }
  res(sc, cat, name) {
    const r = sc.resources; if (!r) return undefined;
    const d = dget(this.doc, r, cat); if (!(d instanceof P().PDFDict)) return undefined;
    return d.get(N(name));
  }
  async run(sc, ctm0, depth, onPath, gs0) {
    const L = P(), doc = this.doc, h = this.h, ops = sc.ops;
    const gsStack = [];
    let gs = Object.assign({font: null, fs: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, tr: 0, lw: 1}, gs0 || {}, {ctm: ctm0});
    let tm = ID.slice(), tlm = ID.slice();
    let path = null; // {ops:[], x0,y0,x1,y1, clip}
    const mcBase = this.mcs.length;
    const addPt = (x, y) => { const p = ap(gs.ctm, x, y); if (!path) path = {ops: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, clip: false}; if (p[0] < path.x0) path.x0 = p[0]; if (p[0] > path.x1) path.x1 = p[0]; if (p[1] < path.y0) path.y0 = p[1]; if (p[1] > path.y1) path.y1 = p[1]; };
    const show = (opIndex, elems) => {
      let f = gs.font;
      if (!f) { f = fallbackFont(); this.warn('Text drawn without a font selected.'); }
      const fs = gs.fs, th = gs.th, vert = f.vertical;
      let gi = 0;
      for (let ei = 0; ei < elems.length; ei++) {
        const e = elems[ei];
        if (typeof e === 'number') { if (vert) tm = mul([1, 0, 0, 1, 0, -e / 1000 * fs], tm); else tm = mul([1, 0, 0, 1, -e / 1000 * fs * th, 0], tm); continue; }
        if (!(e instanceof Str)) continue;
        const codes = f.codes(e.bytes);
        for (let q = 0; q < codes.length; q++) {
          const [code, len, b0] = codes[q];
          const isSpace = len === 1 && code === 32;
          const w0 = fin(f.width(code, len));
          const trm = mul(mul([fs * th, 0, 0, fs, 0, gs.rise], tm), gs.ctm);
          let box, adv, origin, dir;
          if (!vert) {
            box = boxOf(trm, 0, f.descent, w0, f.ascent);
            adv = w0 * fs + gs.tc + (isSpace ? gs.tw : 0);
            origin = ap(trm, 0, 0); const e1 = ap(trm, 1, 0); dir = [e1[0] - origin[0], e1[1] - origin[1]];
          } else {
            const hw = f.hwidth ? fin(f.hwidth(code, len)) : 1;
            box = boxOf(trm, -hw / 2, -1, hw / 2, 0);
            adv = (f.dw2 ? f.dw2[1] : -1) * fs + gs.tc + (isSpace ? gs.tw : 0); // signed y displacement (negative = down)
            origin = ap(trm, 0, 0); const e1 = ap(trm, 0, -1); dir = [e1[0] - origin[0], e1[1] - origin[1]];
          }
          const dl = Math.hypot(dir[0], dir[1]) || 1;
          if (h.glyph) h.glyph({u: f.uni(code, len), box, fs: Math.hypot(trm[2], trm[3]), advU: vert ? Math.hypot(trm[2], trm[3]) : w0 * Math.hypot(trm[0], trm[1]), sc, opIndex, glyphIndex: gi, elem: ei, b0, b1: b0 + len, adv, tfs: fs, isSpace, origin, dir: [dir[0] / dl, dir[1] / dl], mcs: this.mcs.length ? this.mcs.slice() : null, vertical: vert, tr: gs.tr, w0});
          if (!vert) tm = mul([1, 0, 0, 1, adv * th, 0], tm); else tm = mul([1, 0, 0, 1, 0, adv], tm);
          gi++;
        }
      }
    };
    for (let i = 0; i < ops.length; i++) {
      if ((++this.count & 2047) === 0) {
        if (this.count > this.budget) throw new Error('This page is too complex to process (over ' + Math.round(this.budget / 1e6) + ' million operations).');
        if (performance.now() - this.last > 40) { await tick(); this.last = performance.now(); if (this.o.signal && this.o.signal.aborted) throw new Error('Cancelled.'); }
      }
      const o = ops[i], a = o.args;
      switch (o.op) {
        case 'q': if (gsStack.length < 512) gsStack.push(Object.assign({}, gs)); break;
        case 'Q': if (gsStack.length) gs = gsStack.pop(); break;
        case 'cm': if (a.length >= 6 && a.slice(-6).every(x => typeof x === 'number')) gs.ctm = mul(a.slice(-6), gs.ctm); break;
        case 'w': if (typeof a[0] === 'number') gs.lw = a[0]; break;
        case 'BT': tm = ID.slice(); tlm = ID.slice(); break;
        case 'Tc': if (typeof a[0] === 'number') gs.tc = a[0]; break;
        case 'Tw': if (typeof a[0] === 'number') gs.tw = a[0]; break;
        case 'Tz': if (typeof a[0] === 'number') gs.th = a[0] / 100; break;
        case 'TL': if (typeof a[0] === 'number') gs.tl = a[0]; break;
        case 'Ts': if (typeof a[0] === 'number') gs.rise = a[0]; break;
        case 'Tr': if (typeof a[0] === 'number') gs.tr = a[0]; break;
        case 'Tf': {
          if (typeof a[1] === 'number') gs.fs = a[1];
          if (a[0] instanceof Name) { const fo = this.res(sc, 'Font', a[0].v); gs.font = fo ? loadFont(doc, fo, this.fonts) : null; if (!gs.font) this.warn('Font /' + a[0].v + ' is missing from the resources.'); }
          break;
        }
        case 'gs': {
          if (a[0] instanceof Name) { const g = lk(doc, this.res(sc, 'ExtGState', a[0].v)); if (g instanceof L.PDFDict) { const fa = lk(doc, g.get(N('Font'))); if (fa instanceof L.PDFArray && fa.size() >= 2) { gs.font = loadFont(doc, fa.get(0), this.fonts); gs.fs = num(lk(doc, fa.get(1)), gs.fs); } const lw = num(lk(doc, g.get(N('LW')))); if (lw !== undefined) gs.lw = lw; } }
          break;
        }
        case 'Td': if (typeof a[0] === 'number' && typeof a[1] === 'number') { tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); tm = tlm.slice(); } break;
        case 'TD': if (typeof a[0] === 'number' && typeof a[1] === 'number') { gs.tl = -a[1]; tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); tm = tlm.slice(); } break;
        case 'Tm': if (a.length >= 6 && a.slice(-6).every(x => typeof x === 'number')) { tlm = a.slice(-6); tm = tlm.slice(); } break;
        case 'T*': tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm.slice(); break;
        case 'Tj': if (a[a.length - 1] instanceof Str) show(i, [a[a.length - 1]]); break;
        case 'TJ': if (Array.isArray(a[a.length - 1])) show(i, a[a.length - 1]); break;
        case "'": tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm.slice(); if (a[a.length - 1] instanceof Str) show(i, [a[a.length - 1]]); break;
        case '"': if (typeof a[0] === 'number') gs.tw = a[0]; if (typeof a[1] === 'number') gs.tc = a[1]; tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm.slice(); if (a[2] instanceof Str) show(i, [a[2]]); break;
        case 'm': case 'l': if (a.length >= 2) { addPt(a[a.length - 2], a[a.length - 1]); path.ops.push(i); } break;
        case 'c': if (a.length >= 6) { for (let k = 0; k < 6; k += 2) addPt(a[k], a[k + 1]); path.ops.push(i); } break;
        case 'v': case 'y': if (a.length >= 4) { for (let k = 0; k < 4; k += 2) addPt(a[k], a[k + 1]); path.ops.push(i); } break;
        case 're': if (a.length >= 4 && a.every(x => typeof x === 'number')) { const [x, y, w, hh] = a; addPt(x, y); addPt(x + w, y); addPt(x + w, y + hh); addPt(x, y + hh); path.ops.push(i); } break;
        case 'h': if (path) path.ops.push(i); break;
        case 'W': case 'W*': if (path) { path.clip = true; path.ops.push(i); } break;
        case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n':
          if (path && h.path) {
            const stroke = /^[SsBb]/.test(o.op); let e = 0;
            if (stroke) { const sx = Math.hypot(gs.ctm[0], gs.ctm[1]), sy = Math.hypot(gs.ctm[2], gs.ctm[3]); e = Math.max(gs.lw, 1) * Math.max(sx, sy) / 2 + 0.5; }
            h.path({sc, ops: path.ops, paint: i, bbox: [path.x0 - e, path.y0 - e, path.x1 + e, path.y1 + e], clip: path.clip, op: o.op, mcs: this.mcs.length ? this.mcs.slice() : null});
          }
          path = null; break;
        case 'BMC': if (this.mcs.length < 256) this.mcs.push({sc, opIndex: i, tag: a[0] instanceof Name ? a[0].v : '', props: null}); break;
        case 'BDC': {
          if (this.mcs.length >= 256) break;
          const p = a[1]; let props = null, named = null;
          if (p instanceof Dict) props = p;
          else if (p instanceof Name) { named = p.v; const d = lk(doc, this.res(sc, 'Properties', p.v)); if (d instanceof L.PDFDict) props = d; }
          this.mcs.push({sc, opIndex: i, tag: a[0] instanceof Name ? a[0].v : '', props, named});
          break;
        }
        case 'EMC': if (this.mcs.length > mcBase) this.mcs.pop(); break;
        case 'BI': if (h.inlineImage) h.inlineImage({sc, opIndex: i, op: o, ctm: gs.ctm, mcs: this.mcs.length ? this.mcs.slice() : null}); break;
        case 'Do': {
          if (!(a[0] instanceof Name)) break;
          const ref = this.res(sc, 'XObject', a[0].v); const x = lk(doc, ref);
          if (!(x instanceof L.PDFStream)) break;
          const st = nm(dget(doc, x.dict, 'Subtype'));
          if (st === 'Image') { if (h.image) h.image({sc, opIndex: i, name: a[0].v, ref, xobj: x, ctm: gs.ctm, mcs: this.mcs.length ? this.mcs.slice() : null}); }
          else if (st === 'Form' && this.o.forms !== false) {
            const rk = ref instanceof L.PDFRef ? ref.toString() : null;
            if (depth >= 12 || (rk && onPath.has(rk))) { this.warn('Form XObjects nested too deeply or recursively; inner content skipped.'); break; }
            const fops = this.getFormOps(x); if (!fops) break;
            const key = sc.key + '/' + a[0].v;
            let child = sc.children.get(a[0].v);
            if (!child) {
              const r = dget(doc, x.dict, 'Resources');
              child = {key, formPath: sc.formPath.concat([a[0].v]), ops: fops, resources: r instanceof L.PDFDict ? r : sc.resources, ownRes: r instanceof L.PDFDict, ref: ref instanceof L.PDFRef ? ref : null, xobj: x, parent: sc, name: a[0].v, children: new Map(), uses: 0};
              sc.children.set(a[0].v, child); this.streams.set(key + '@' + this.streams.size, child);
            }
            child.uses++;
            const m = arrNums(doc, x.dict.get(N('Matrix')));
            const ctm = mul(m && m.length === 6 ? m : ID, gs.ctm);
            if (h.form) h.form({sc: child, parent: sc, name: a[0].v, ref, xobj: x, ctm, opIndex: i});
            if (rk) onPath.add(rk);
            await this.run(child, ctm, depth + 1, onPath, gs);
            if (rk) onPath.delete(rk);
          }
          break;
        }
        default: break;
      }
    }
    this.mcs.length = Math.min(this.mcs.length, mcBase);
  }
}

/* ------------------------------------------------------------------ glyphs / lines / findText */
function decodeActualText(doc, props) {
  const L = P(); const out = {};
  for (const k of ['ActualText', 'Alt', 'E']) {
    let v;
    if (props instanceof Dict) { const s = props.get(k); if (s instanceof Str) v = strText(s); }
    else if (props instanceof L.PDFDict) v = pdfText(lk(doc, props.get(N(k))));
    if (v !== undefined) out[k] = v;
  }
  return out;
}

async function glyphs(doc, pageIndex, opts) {
  opts = opts || {};
  const chars = []; const spanMap = new Map(); const spans = [];
  const it = new Interp(doc, {
    glyph: (g) => {
      if (chars.length >= 2e6) return;
      const idx = chars.length;
      chars.push({u: g.u, x0: g.box[0], y0: g.box[1], x1: g.box[2], y1: g.box[3], fontSize: g.fs, opIndex: g.opIndex, glyphIndex: g.glyphIndex, formPath: g.sc.formPath,
        ox: g.origin[0], oy: g.origin[1], dx: g.dir[0], dy: g.dir[1], adv: g.advU});
      if (g.mcs) for (const m of g.mcs) {
        if (!m.props) continue;
        let s = spanMap.get(m);
        if (s === undefined) { const at = decodeActualText(doc, m.props); s = at.ActualText !== undefined ? {actualText: at.ActualText, chars: []} : null; spanMap.set(m, s); if (s) spans.push(s); }
        if (s) s.chars.push(idx);
      }
    },
  }, {forms: opts.forms !== false, signal: opts.signal});
  await it.page(pageIndex);
  const lines = buildLines(chars);
  return {chars, lines, spans, warnings: it.warnings};
}

function buildLines(chars) {
  const lines = []; let cur = null;
  const finish = () => { if (cur && cur.chars.length) lines.push(cur); cur = null; };
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]; const fs = c.fontSize || 1;
    if (cur) {
      const p = chars[cur.chars[cur.chars.length - 1]];
      const same = Math.abs(p.dx * c.dx + p.dy * c.dy) > 0.97 && (p.dx * c.dx + p.dy * c.dy) > 0;
      const vx = c.ox - cur.ox, vy = c.oy - cur.oy;
      const perp = Math.abs(-cur.dy * vx + cur.dx * vy);
      const pend = (p.ox - cur.ox) * cur.dx + (p.oy - cur.oy) * cur.dy + (p.adv || 0);
      const along = vx * cur.dx + vy * cur.dy;
      const gap = along - pend;
      if (!same || perp > 0.5 * Math.max(fs, cur.fs) || gap < -0.6 * fs || gap > 2.5 * Math.max(fs, cur.fs)) finish();
      else if (gap > 0.18 * fs && !/\s$/.test(p.u) && !/^\s/.test(c.u)) { cur.text += ' '; cur.map.push(-1); }
    }
    if (!cur) cur = {text: '', chars: [], map: [], bbox: [Infinity, Infinity, -Infinity, -Infinity], ox: c.ox, oy: c.oy, dx: c.dx, dy: c.dy, fs};
    const u = c.u.normalize ? c.u.normalize('NFKC') : c.u;
    cur.text += u; for (let k = 0; k < u.length; k++) cur.map.push(i);
    cur.chars.push(i);
    const b = cur.bbox; if (c.x0 < b[0]) b[0] = c.x0; if (c.y0 < b[1]) b[1] = c.y0; if (c.x1 > b[2]) b[2] = c.x1; if (c.y1 > b[3]) b[3] = c.y1;
  }
  finish();
  for (const l of lines) { delete l.ox; delete l.oy; delete l.dx; delete l.dy; delete l.fs; }
  return lines;
}

function makeRegex(query, o) {
  let src;
  if (o.regex) src = String(query);
  else src = String(query).trim().split(/\s+/).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  if (!src) throw new Error('Enter something to search for.');
  if (o.wholeWord) src = '(?<![\\p{L}\\p{N}_])(?:' + src + ')(?![\\p{L}\\p{N}_])';
  const fl = 'g' + (o.caseSensitive ? '' : 'i');
  try { return new RegExp(src, fl + 'u'); } catch (e) {
    try { return new RegExp(src.replace(/\\p\{L\}\\p\{N\}/g, '\\w'), fl); } catch (e2) { throw new Error('The search pattern is not valid: ' + e2.message); }
  }
}
async function findText(doc, pageIndex, query, opts) {
  opts = Object.assign({caseSensitive: false, wholeWord: false, regex: false}, opts || {});
  const g = opts.glyphs || await glyphs(doc, pageIndex, {signal: opts.signal});
  if (!opts.regex && typeof query === 'string' && query.normalize) query = query.normalize('NFKC');
  const re = makeRegex(query, opts);
  let text = ''; const map = [], lineOf = [];
  g.lines.forEach((l, li) => { if (li) { text += '\n'; map.push(-1); } text += l.text; for (const m of l.map) map.push(m); });
  const charLine = new Int32Array(g.chars.length).fill(-1);
  g.lines.forEach((l, li) => { for (const c of l.chars) charLine[c] = li; });
  const results = [];
  const rectsFor = (idx) => {
    const by = new Map();
    for (const c of idx) { const li = charLine[c]; const ch = g.chars[c]; let r = by.get(li); if (!r) { r = [Infinity, Infinity, -Infinity, -Infinity]; by.set(li, r); } if (ch.x0 < r[0]) r[0] = ch.x0; if (ch.y0 < r[1]) r[1] = ch.y0; if (ch.x1 > r[2]) r[2] = ch.x1; if (ch.y1 > r[3]) r[3] = ch.y1; }
    return Array.from(by.values());
  };
  let m, guard = 0; re.lastIndex = 0;
  while ((m = re.exec(text)) && guard++ < 10000) {
    if (!m[0].length) { re.lastIndex++; continue; }
    const set = new Set(); for (let k = m.index; k < m.index + m[0].length; k++) if (map[k] >= 0) set.add(map[k]);
    const idx = Array.from(set).sort((a, b) => a - b);
    if (idx.length) results.push({text: m[0], rects: rectsFor(idx), charIdx: idx, source: 'text'});
  }
  for (const s of g.spans) {
    if (!s.chars.length) continue;
    const r2 = makeRegex(query, opts); r2.lastIndex = 0; const mm = r2.exec(s.actualText);
    if (mm && mm[0].length) results.push({text: mm[0], rects: rectsFor(s.chars), charIdx: s.chars.slice(), source: 'actualText', actualText: s.actualText});
  }
  return results;
}

/* ------------------------------------------------------------------ object graph helpers (GC) */
function children(o, out) {
  const L = P();
  if (o instanceof L.PDFDict) { for (const v of o.values()) out.push(v); }
  else if (o instanceof L.PDFArray) { const a = o.asArray(); for (let i = 0; i < a.length; i++) out.push(a[i]); }
  else if (o instanceof L.PDFStream) out.push(o.dict);
}
function reachable(doc) {
  const L = P(); const ctx = doc.context; const seen = new Set(); const st = [];
  const ti = ctx.trailerInfo || {};
  for (const k of ['Root', 'Info', 'Encrypt']) if (ti[k]) st.push(ti[k]);
  const ID = new Set(); let guard = 0;
  while (st.length && guard++ < 5e7) {
    const o = st.pop();
    if (o instanceof L.PDFRef) { const k = o.tag || o.toString(); if (seen.has(k)) continue; seen.add(k); const t = ctx.lookup(o); if (t) st.push(t); continue; }
    if (ID.has(o)) continue; if (o instanceof L.PDFDict || o instanceof L.PDFArray || o instanceof L.PDFStream) { ID.add(o); children(o, st); }
  }
  return seen;
}
// delete unreachable objects. scope: 'all' or a list of candidate refs (their unreachable descendants go too)
function gc(doc, scope) {
  const L = P(); const ctx = doc.context; const live = reachable(doc); let removed = 0;
  const key = (r) => r.tag || r.toString();
  if (scope === 'all') {
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!live.has(key(ref))) { ctx.delete(ref); removed++; }
    return removed;
  }
  const st = (scope || []).slice(); const done = new Set(); let guard = 0;
  while (st.length && guard++ < 5e6) {
    const r = st.pop(); if (!(r instanceof L.PDFRef)) continue; const k = key(r);
    if (done.has(k) || live.has(k)) continue; done.add(k);
    const o = ctx.lookup(r); if (!o) continue;
    const kids = []; children(o, kids);
    const walk = kids.slice(); let g2 = 0;
    while (walk.length && g2++ < 1e5) { const x = walk.pop(); if (x instanceof L.PDFRef) st.push(x); else children(x, walk); }
    ctx.delete(r); removed++;
  }
  // stale object / xref streams kept by the parser hold copies of old objects
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (o instanceof L.PDFRawStream && !live.has(key(ref))) { const t = nm(o.dict.get(N('Type'))); if (t === 'ObjStm' || t === 'XRef') { ctx.delete(ref); removed++; } }
  }
  return removed;
}

PE.cs = {
  tokenize, serialize, glyphs, findText, decodeStream, pageContentBytes, Name, Str, Dict, mul, apply: ap,
  _: {Interp, pageCount, lk, dget, num, nm, arrNums, N, inv, boxOf, mul, ap, ID, gc, reachable, deflate, inflate, filtersOf, IMG_FILTERS, tick, getPage, loadFont, strText, pdfText, decodeActualText, encVal, latin1, toBytes, iiGet, CONTENT_CAP, buildLines, makeRegex},
};
})();
