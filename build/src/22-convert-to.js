/* 22-convert-to.js — build finished PDFs from text / Markdown / HTML / DOCX / XLSX / PPTX / images.
 * Every function returns Promise<Uint8Array> (a saved PDF with real, extractable text in any script via PE.fonts,
 * an outline built from headings, Info Title, /Link annotations for http/https/mailto links).
 * Common opts: everything PE.layout.render accepts (pageSize, orientation, margins, baseSize, family, lineHeight,
 *   pageNumbers) plus {title, onProgress(fraction,label), signal}.
 *
 * PE.convertTo.fromText(text|Uint8Array|ArrayBuffer, opts)   UTF-8 / UTF-16 (BOM) decoded; line breaks and blank lines
 *     kept; tabs = 4 spaces. opts.family defaults to 'sans' ('mono' gives a code-listing look).
 * PE.convertTo.fromMarkdown(md, opts)     marked.lexer (GFM): headings, paragraphs, bold/italic/strike/code, links,
 *     lists (nested, ordered with start, task boxes), code blocks, blockquotes, tables (with alignment), hr, data: images,
 *     inline HTML through the same sanitiser as fromHTML.
 * PE.convertTo.fromHTML(html, opts)       DOMParser (inert document: no scripts, no handlers, no loads). Only data:
 *     images are used; links only http/https/mailto (javascript: etc. dropped). Keeps headings, paragraphs, alignment,
 *     b/i/u/s/code, colours (inline style / <font color>), lists, pre, blockquote, tables (colspan), hr, br,
 *     page-break-before/after. CSS stylesheets, floats, positioning, fonts and backgrounds are ignored.
 * PE.convertTo.fromDocx(arrayBuffer, opts) mammoth -> HTML -> fromHTML (headings, bold/italic/underline/strike,
 *     lists, tables, images, hyperlinks). Title from docProps/core.xml. Lost: fonts, sizes, colours, alignment,
 *     headers/footers, footnote placement, text boxes, columns, page setup.
 * PE.convertTo.fromXlsx(arrayBuffer, opts) one section per sheet (sheet name as H1), cell display text (cached formula
 *     values, number/date formats as Excel shows them), merged cells as colspan, numbers right-aligned. Wide sheets:
 *     landscape, then font scaled down (to 60%), then columns split into chunks "Sheet (columns A–H)".
 *     opts.maxRows (default 20000 per sheet), opts.maxCols (default 200).
 * PE.convertTo.fromPptx(arrayBuffer, opts) one page per slide at the slide size; master/layout decoration, backgrounds,
 *     solid-filled rect/roundRect/ellipse shapes, text boxes and placeholders at their positions with inherited sizes,
 *     bold/italic/underline/colours, alignment, anchoring, autofit scale, bullets/numbering, pictures (with crop), tables
 *     (grid + text), hyperlinks. Lost: gradients/patterns, custom geometry, rotation, charts, SmartArt, EMF/WMF images,
 *     animations, notes.
 * PE.convertTo.fromImages([{bytes,mime,name}], {pageSize:'A4'|'Letter'|'Legal'|'A5'|'fit'|[w,h], orientation:'auto'|
 *     'portrait'|'landscape', fit:'inside'|'fill', margin:24, quality:0.85, title, onProgress, signal})
 *     JPEG embedded as is (EXIF orientation honoured), PNG lossless, GIF (first frame)/BMP -> PNG, WebP -> JPEG at
 *     `quality` (PNG if it has transparency). 'fit' makes each page exactly the image size (1 px = 0.75 pt).
 * Errors are plain-English Error messages (e.g. 'This file is not a valid Word document (.docx).').
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};

const yieldNow = () => new Promise(r => setTimeout(r, 0));
const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
const L = () => window.PDFLib;
const prog = (opts, lo, hi) => (f, label) => { if (opts && typeof opts.onProgress === 'function') try { opts.onProgress(lo + (hi - lo) * Math.max(0, Math.min(1, f || 0)), label); } catch (e) {} };
const checkAbort = (opts) => { if (opts && opts.signal && opts.signal.aborted) throw new Error('Cancelled'); };

function toBytes(x) {
  if (x instanceof Uint8Array) return x;
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (x && x.buffer instanceof ArrayBuffer) return new Uint8Array(x.buffer, x.byteOffset || 0, x.byteLength);
  return null;
}
function decodeText(x) {
  if (typeof x === 'string') return x;
  const b = toBytes(x);
  if (!b) return x == null ? '' : String(x);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  let s = new TextDecoder('utf-8').decode(b);
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  if ((s.match(/\uFFFD/g) || []).length > Math.max(8, s.length / 50)) { try { s = new TextDecoder('gb18030').decode(b); } catch (e) {} }
  return s;
}

// ---- finishing: outline, metadata, fonts, save ------------------------------------------------------------------
function addOutline(pdfDoc, headings) {
  const {PDFName, PDFHexString, PDFNull} = L();
  const ctx = pdfDoc.context;
  const hs = (headings || []).filter(h => h && h.text && h.pageIndex >= 0 && h.pageIndex < pdfDoc.getPageCount()).slice(0, 20000);
  if (!hs.length) return;
  const root = {children: [], level: 0};
  const stack = [root];
  for (const h of hs) {
    const node = {h, children: [], level: Math.max(1, Math.min(6, h.level | 0 || 1))};
    while (stack.length > 1 && stack[stack.length - 1].level >= node.level) stack.pop();
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  const outlinesRef = ctx.nextRef();
  const count = (n) => n.children.reduce((a, c) => a + 1 + count(c), 0);
  const build = (node, parentRef, depth) => {
    const refs = node.children.map(() => ctx.nextRef());
    node.children.forEach((c, i) => {
      const page = pdfDoc.getPage(c.h.pageIndex);
      const d = ctx.obj({Title: PDFHexString.fromText(String(c.h.text).slice(0, 500)), Parent: parentRef,
        Dest: ctx.obj([page.ref, PDFName.of('XYZ'), 0, num(c.h.y, page.getHeight()), PDFNull])});
      if (i > 0) d.set(PDFName.of('Prev'), refs[i - 1]);
      if (i < refs.length - 1) d.set(PDFName.of('Next'), refs[i + 1]);
      if (c.children.length && depth < 60) {
        const kids = build(c, refs[i], depth + 1);
        d.set(PDFName.of('First'), kids[0]); d.set(PDFName.of('Last'), kids[kids.length - 1]);
        d.set(PDFName.of('Count'), ctx.obj(count(c)));
      }
      ctx.assign(refs[i], d);
    });
    return refs;
  };
  const top = build(root, outlinesRef, 0);
  ctx.assign(outlinesRef, ctx.obj({Type: 'Outlines', First: top[0], Last: top[top.length - 1], Count: count(root)}));
  pdfDoc.catalog.set(PDFName.of('Outlines'), outlinesRef);
  pdfDoc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}
async function finish(pdfDoc, info, opts) {
  info = info || {};
  if (!pdfDoc.getPageCount()) pdfDoc.addPage(PE.layout.pageSize(opts));
  if (info.headings && info.headings.length && opts.outline !== false) addOutline(pdfDoc, info.headings);
  const title = String(opts.title || info.title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (title) pdfDoc.setTitle(title, {showInWindowTitleBar: true});
  pdfDoc.setProducer('PDF Editor'); pdfDoc.setCreator('PDF Editor');
  const now = new Date(); pdfDoc.setCreationDate(now); pdfDoc.setModificationDate(now);
  checkAbort(opts);
  await PE.fonts.attach(pdfDoc).finalize();
  checkAbort(opts);
  return await pdfDoc.save();
}
async function renderDoc(blocks, opts, title) {
  const doc = await L().PDFDocument.create();
  const res = await PE.layout.render(doc, blocks, Object.assign({}, opts, {onProgress: prog(opts, 0, 0.9)}));
  const t = title || (res.headings[0] && res.headings[0].text) || '';
  const out = await finish(doc, {headings: res.headings, title: t}, opts);
  prog(opts, 0, 1)(1, 'done');
  return out;
}

// ---- text -------------------------------------------------------------------------------------------------------
async function fromText(text, opts) {
  opts = Object.assign({}, opts);
  const s = decodeText(text).replace(/\r\n?/g, '\n');
  const lines = s.split('\n');
  const base = num(opts.baseSize, 11), lh = num(opts.lineHeight, 1.35);
  const blocks = [];
  let para = [];
  const flush = () => { if (para.length) { blocks.push({t: 'p', runs: [{text: para.join('\n')}], spaceAfter: 0}); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.trim() === '') { flush(); blocks.push({t: 'space', h: base * lh}); }
    else if (ln.includes('\f')) { for (const [k, part] of ln.split('\f').entries()) { if (k) { flush(); blocks.push({t: 'pb'}); } if (part.trim()) para.push(part); } }
    else { para.push(ln); if (para.length >= 200) flush(); }
  }
  flush();
  while (blocks.length && blocks[blocks.length - 1].t === 'space') blocks.pop();
  const first = (lines.find(l => l.trim()) || '').trim().slice(0, 120);
  return renderDoc(blocks, opts, opts.title || first);
}

// ---- HTML -------------------------------------------------------------------------------------------------------
const NAMED_COLORS = {black: [0, 0, 0], white: [1, 1, 1], red: [1, 0, 0], green: [0, 0.5, 0], blue: [0, 0, 1], gray: [0.5, 0.5, 0.5], grey: [0.5, 0.5, 0.5],
  navy: [0, 0, 0.5], maroon: [0.5, 0, 0], purple: [0.5, 0, 0.5], teal: [0, 0.5, 0.5], olive: [0.5, 0.5, 0], orange: [1, 0.65, 0], darkred: [0.55, 0, 0],
  darkblue: [0, 0, 0.55], darkgreen: [0, 0.39, 0], brown: [0.65, 0.16, 0.16], silver: [0.75, 0.75, 0.75], fuchsia: [1, 0, 1], magenta: [1, 0, 1], aqua: [0, 1, 1], lime: [0, 1, 0]};
function parseColor(c) {
  if (!c) return null;
  c = String(c).trim().toLowerCase();
  let m;
  if ((m = /^#([0-9a-f]{3})$/.exec(c))) return [...m[1]].map(h => parseInt(h + h, 16) / 255);
  if ((m = /^#([0-9a-f]{6})/.exec(c))) return [0, 2, 4].map(i => parseInt(m[1].substr(i, 2), 16) / 255);
  if ((m = /^rgba?\(\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?/.exec(c))) return [m[1], m[2], m[3]].map(v => Math.max(0, Math.min(1, +v / 255)));
  return NAMED_COLORS[c] || null;
}
const tooLight = (c) => c && (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 0.9;
function parseStyle(s) {
  const o = {};
  if (!s) return o;
  for (const part of String(s).slice(0, 4000).split(';')) {
    const i = part.indexOf(':'); if (i < 0) continue;
    o[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim().toLowerCase();
  }
  return o;
}
function dataUriBytes(src) {
  const m = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,(.*)$/is.exec(String(src || '').trim());
  if (!m) return null;
  const mime = (m[1] || '').toLowerCase();
  if (!/^image\//.test(mime)) return null;
  try {
    let bytes;
    if (m[3]) { const bin = atob(m[4].replace(/\s+/g, '')); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); }
    else bytes = new TextEncoder().encode(decodeURIComponent(m[4]));
    return {bytes, mime};
  } catch (e) { return null; }
}

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'head', 'svg', 'math', 'canvas', 'video', 'audio', 'select', 'option', 'textarea', 'input', 'button', 'map', 'area', 'link', 'meta', 'base', 'title', 'frameset', 'frame', 'applet', 'param', 'source', 'track', 'dialog']);
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption', 'address', 'center', 'dd', 'dt', 'dl', 'details', 'summary', 'form', 'fieldset', 'legend', 'body', 'html', 'caption', 'hgroup', 'search']);

function htmlToBlocks(root, baseOpts) {
  const blocks = [];
  let nodes = 0;
  const MAXN = 400000;
  // ---- inline collection
  function inlineRuns(el, st, runs, depth, ctx) {
    if (depth > 64 || ++nodes > MAXN) return;
    for (const n of el.childNodes) {
      if (n.nodeType === 3) {
        let t = n.data;
        if (!st.pre) t = t.replace(/[ \t\n\r\f]+/g, ' ');
        if (!t) continue;
        if (!st.pre && t.startsWith(' ') && ctx.lastSpace) t = t.slice(1);
        if (!t) continue;
        runs.push(Object.assign({text: t}, runStyle(st)));
        ctx.lastSpace = /\s$/.test(t);
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (SKIP.has(tag)) continue;
      if (tag === 'br') { runs.push({text: '\n'}); ctx.lastSpace = true; continue; }
      if (tag === 'img') { const alt = n.getAttribute('alt'); if (alt && ctx.imgAlt !== false) { runs.push(Object.assign({text: '[' + alt + ']'}, runStyle(st))); ctx.lastSpace = false; } continue; }
      const s2 = elemStyle(n, st);
      const isBlock = BLOCKS.has(tag) || /^h[1-6]$/.test(tag) || tag === 'li' || tag === 'p' || tag === 'tr' || tag === 'ul' || tag === 'ol' || tag === 'pre' || tag === 'blockquote' || tag === 'table';
      if (isBlock && runs.length && !/\n$/.test(runs[runs.length - 1].text)) { runs.push({text: '\n'}); ctx.lastSpace = true; }
      if (tag === 'td' || tag === 'th') { if (runs.length) runs.push({text: ' '}); }
      inlineRuns(n, s2, runs, depth + 1, ctx);
      if (isBlock && runs.length && !/\n$/.test(runs[runs.length - 1].text)) { runs.push({text: '\n'}); ctx.lastSpace = true; }
    }
  }
  function runStyle(st) {
    const r = {};
    if (st.b) r.b = true; if (st.i) r.i = true; if (st.u) r.u = true; if (st.s) r.s = true; if (st.code) r.code = true;
    if (st.link) r.link = st.link; if (st.color) r.color = st.color;
    return r;
  }
  function elemStyle(n, st) {
    const tag = n.localName;
    const s = Object.assign({}, st);
    if (tag === 'b' || tag === 'strong' || tag === 'th') s.b = true;
    if (tag === 'i' || tag === 'em' || tag === 'cite' || tag === 'var' || tag === 'dfn' || tag === 'address') s.i = true;
    if (tag === 'u' || tag === 'ins') s.u = true;
    if (tag === 's' || tag === 'del' || tag === 'strike') s.s = true;
    if (tag === 'code' || tag === 'kbd' || tag === 'samp' || tag === 'tt') s.code = true;
    if (tag === 'a') { const href = n.getAttribute('href'); const u = PE.layout.safeUri(href); s.link = u || null; }
    if (tag === 'font') { const c = parseColor(n.getAttribute('color')); if (c && !tooLight(c)) s.color = c; }
    const css = parseStyle(n.getAttribute('style'));
    if (css['font-weight'] && (/bold/.test(css['font-weight']) || +css['font-weight'] >= 600)) s.b = true;
    if (css['font-weight'] && (css['font-weight'] === 'normal' || (+css['font-weight'] && +css['font-weight'] < 600))) s.b = false;
    if (css['font-style'] && /italic|oblique/.test(css['font-style'])) s.i = true;
    const td = css['text-decoration'] || css['text-decoration-line'];
    if (td) { if (/underline/.test(td)) s.u = true; if (/line-through/.test(td)) s.s = true; }
    if (css.color) { const c = parseColor(css.color); if (c && !tooLight(c)) s.color = c; }
    if (/^(monospace|courier|consolas|menlo)/.test(css['font-family'] || '')) s.code = true;
    return s;
  }
  const trimRuns = (runs) => {
    while (runs.length && !String(runs[0].text).replace(/^[ \n]+/, '')) runs.shift();
    if (runs.length) runs[0] = Object.assign({}, runs[0], {text: String(runs[0].text).replace(/^[ \n]+/, '')});
    while (runs.length && !String(runs[runs.length - 1].text).replace(/[ \n]+$/, '')) runs.pop();
    if (runs.length) runs[runs.length - 1] = Object.assign({}, runs[runs.length - 1], {text: String(runs[runs.length - 1].text).replace(/[ \n]+$/, '')});
    return runs;
  };
  const alignOf = (n) => {
    const a = (parseStyle(n.getAttribute && n.getAttribute('style'))['text-align'] || (n.getAttribute && n.getAttribute('align')) || '').toLowerCase();
    return a === 'center' || a === 'right' || a === 'justify' ? a : (n.localName === 'center' ? 'center' : undefined);
  };
  const pageBreakBefore = (n) => { const c = parseStyle(n.getAttribute && n.getAttribute('style')); return /always|page/.test(c['page-break-before'] || c['break-before'] || ''); };
  const pageBreakAfter = (n) => { const c = parseStyle(n.getAttribute && n.getAttribute('style')); return /always|page/.test(c['page-break-after'] || c['break-after'] || ''); };

  // ---- block walk
  function walk(el, st, out, depth, listDepth, align) {
    if (depth > 64) return;
    let runs = [];
    const ctx = {lastSpace: true};
    const flush = () => { trimRuns(runs); if (runs.length) out.push({t: 'p', runs, align}); runs = []; ctx.lastSpace = true; };
    for (const n of el.childNodes) {
      if (++nodes > MAXN) break;
      if (n.nodeType === 3) {
        let t = st.pre ? n.data : n.data.replace(/[ \t\n\r\f]+/g, ' ');
        if (!t || (t === ' ' && ctx.lastSpace)) continue;
        if (t.startsWith(' ') && ctx.lastSpace) t = t.slice(1);
        runs.push(Object.assign({text: t}, runStyle(st))); ctx.lastSpace = /\s$/.test(t);
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (SKIP.has(tag)) continue;
      if (pageBreakBefore(n)) { flush(); out.push({t: 'pb'}); }
      if (/^h[1-6]$/.test(tag)) {
        flush();
        const r = []; inlineRuns(n, elemStyle(n, st), r, depth + 1, {lastSpace: true, imgAlt: false}); trimRuns(r);
        if (r.length) out.push({t: 'h', level: +tag[1], runs: r.map(x => x.text === '\n' ? Object.assign({}, x, {text: ' '}) : x), align: alignOf(n)});
        collectImages(n, out);
      } else if (tag === 'br') { runs.push({text: '\n'}); ctx.lastSpace = true; }
      else if (tag === 'img') {
        flush();
        const d = dataUriBytes(n.getAttribute('src'));
        if (d) {
          const w = parseFloat(n.getAttribute('width')), h = parseFloat(n.getAttribute('height'));
          out.push({t: 'img', bytes: d.bytes, mime: d.mime, alt: n.getAttribute('alt') || '', w: w > 0 ? w * 0.75 : undefined, h: h > 0 ? h * 0.75 : undefined});
        } else if (n.getAttribute('alt')) out.push({t: 'p', runs: [{text: '[' + n.getAttribute('alt') + ']', i: true, color: [0.4, 0.4, 0.4]}]});
      } else if (tag === 'hr') { flush(); out.push({t: 'hr'}); }
      else if (tag === 'ul' || tag === 'ol' || tag === 'menu') { flush(); walkList(n, st, out, depth + 1, listDepth); }
      else if (tag === 'pre') {
        flush();
        out.push({t: 'code', text: (n.textContent || '').replace(/^\n/, '')});
      } else if (tag === 'blockquote') {
        flush();
        const inner = []; walk(n, elemStyle(n, st), inner, depth + 1, listDepth, undefined);
        if (inner.length) out.push({t: 'quote', blocks: inner});
      } else if (tag === 'table') { flush(); const tb = tableBlock(n, st, depth + 1); if (tb) out.push(tb); }
      else if (tag === 'li') { flush(); walkLi(n, st, out, depth + 1, listDepth, false, 1); }
      else if (BLOCKS.has(tag) || tag === 'p') {
        flush();
        walk(n, elemStyle(n, st), out, depth + 1, listDepth, alignOf(n) || align);
      } else {
        // inline element: may contain block children (e.g. <a><div>..</div></a>); treat as inline
        const hasBlock = n.querySelector && n.querySelector('p,div,table,ul,ol,h1,h2,h3,h4,h5,h6,pre,blockquote,img[src^="data:"]');
        if (hasBlock) { flush(); walk(n, elemStyle(n, st), out, depth + 1, listDepth, align); }
        else { inlineRuns({childNodes: [n]}, st, runs, depth + 1, ctx); }
      }
      if (pageBreakAfter(n)) { flush(); out.push({t: 'pb'}); }
    }
    flush();
  }
  function collectImages(n, out) {
    for (const im of n.querySelectorAll ? n.querySelectorAll('img') : []) {
      const d = dataUriBytes(im.getAttribute('src'));
      if (d) out.push({t: 'img', bytes: d.bytes, mime: d.mime, alt: im.getAttribute('alt') || ''});
    }
  }
  function walkList(list, st, out, depth, listDepth) {
    if (depth > 64) return;
    const ordered = list.localName === 'ol';
    let n = parseInt(list.getAttribute('start'), 10); if (!isFinite(n)) n = 1;
    for (const li of list.children) {
      if (++nodes > MAXN) break;
      if (li.localName === 'li') { const v = parseInt(li.getAttribute('value'), 10); if (isFinite(v)) n = v; walkLi(li, st, out, depth + 1, listDepth, ordered, n++); }
      else if (li.localName === 'ul' || li.localName === 'ol') walkList(li, st, out, depth + 1, listDepth + 1);
    }
  }
  function walkLi(li, st, out, depth, listDepth, ordered, n) {
    const runs = [], nested = [], imgs = [];
    const ctx = {lastSpace: true};
    const s2 = elemStyle(li, st);
    for (const c of li.childNodes) {
      if (c.nodeType === 1 && (c.localName === 'ul' || c.localName === 'ol')) nested.push(c);
      else if (c.nodeType === 1 && c.localName === 'img') { const d = dataUriBytes(c.getAttribute('src')); if (d) imgs.push({t: 'img', bytes: d.bytes, mime: d.mime, alt: c.getAttribute('alt') || ''}); }
      else if (c.nodeType === 1 && (c.localName === 'table' || c.localName === 'pre')) nested.push(c);
      else inlineRuns({childNodes: [c]}, s2, runs, depth + 1, ctx);
    }
    trimRuns(runs);
    // GFM task list checkbox
    const cb = li.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]');
    if (cb) runs.unshift({text: (cb.hasAttribute('checked') ? '☑' : '☐') + ' '});
    out.push({t: 'li', ordered, n, depth: listDepth, runs: runs.length ? runs : [{text: ''}]});
    for (const im of imgs) out.push(im);
    for (const c of nested) {
      if (c.localName === 'ul' || c.localName === 'ol') walkList(c, st, out, depth + 1, listDepth + 1);
      else if (c.localName === 'table') { const tb = tableBlock(c, st, depth + 1); if (tb) out.push(tb); }
      else out.push({t: 'code', text: c.textContent || ''});
    }
  }
  function tableBlock(table, st, depth) {
    if (depth > 64) return null;
    const rows = [];
    const trs = [];
    const visit = (el, d) => { if (d > 8) return; for (const c of el.children) { if (c.localName === 'tr') trs.push(c); else if (/^(thead|tbody|tfoot)$/.test(c.localName)) visit(c, d + 1); } };
    visit(table, 0);
    for (const tr of trs.slice(0, 50000)) {
      const row = [];
      for (const td of tr.children) {
        if (td.localName !== 'td' && td.localName !== 'th') continue;
        const runs = [];
        const header = td.localName === 'th' || (tr.parentElement && tr.parentElement.localName === 'thead');
        inlineRuns(td, elemStyle(td, Object.assign({}, st, header ? {b: true} : {})), runs, depth + 1, {lastSpace: true});
        trimRuns(runs);
        const cs = Math.max(1, Math.min(500, parseInt(td.getAttribute('colspan'), 10) || 1));
        row.push({runs, header, colspan: cs, align: alignOf(td)});
      }
      if (row.length) rows.push(row);
    }
    return rows.length ? {t: 'table', rows} : null;
  }
  walk(root, {}, blocks, 0, 0, undefined);
  return blocks;
}
function parseHTML(html) {
  if (typeof DOMParser === 'undefined') throw new Error('HTML conversion needs a browser');
  return new DOMParser().parseFromString(String(html == null ? '' : html), 'text/html');
}
async function fromHTML(html, opts) {
  opts = Object.assign({}, opts);
  const doc = parseHTML(decodeText(html));
  const blocks = htmlToBlocks(doc.body || doc.documentElement);
  const t = doc.querySelector('title');
  return renderDoc(blocks, opts, opts.title || (t && t.textContent.trim()));
}

// ---- Markdown ---------------------------------------------------------------------------------------------------
const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', middot: '·', deg: '°', euro: '€', times: '×'};
function unescapeHtml(s) {
  return String(s == null ? '' : s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m; } catch (x) { return m; } }
    const v = ENT[e.toLowerCase()]; return v !== undefined ? v : m;
  });
}
function mdInline(tokens, st, out, depth) {
  out = out || [];
  if (!Array.isArray(tokens) || depth > 64) return out;
  for (const t of tokens) {
    if (!t) continue;
    switch (t.type) {
      case 'strong': mdInline(t.tokens, Object.assign({}, st, {b: true}), out, depth + 1); break;
      case 'em': mdInline(t.tokens, Object.assign({}, st, {i: true}), out, depth + 1); break;
      case 'del': mdInline(t.tokens, Object.assign({}, st, {s: true}), out, depth + 1); break;
      case 'codespan': out.push(Object.assign({}, st, {text: unescapeHtml(t.text), code: true})); break;
      case 'br': out.push({text: '\n'}); break;
      case 'link': { const u = PE.layout.safeUri(t.href); mdInline(t.tokens, Object.assign({}, st, u ? {link: u} : {}), out, depth + 1); break; }
      case 'image': out.push(Object.assign({}, st, {text: t.text ? '[' + unescapeHtml(t.text) + ']' : ''})); break;
      case 'html': {
        if (/^<br\s*\/?>$/i.test(t.text.trim())) out.push({text: '\n'});
        else { const d = parseHTML('<body>' + t.text); const s = d.body ? d.body.textContent : ''; if (s) out.push(Object.assign({}, st, {text: s})); }
        break;
      }
      case 'text': case 'escape':
        if (t.tokens && t.tokens.length) mdInline(t.tokens, st, out, depth + 1);
        else out.push(Object.assign({}, st, {text: unescapeHtml(t.text)}));
        break;
      default: if (t.text) out.push(Object.assign({}, st, {text: unescapeHtml(t.text)}));
    }
  }
  return out;
}
function mdImages(tokens, acc, depth) {
  if (!Array.isArray(tokens) || depth > 64) return acc;
  for (const t of tokens) {
    if (!t) continue;
    if (t.type === 'image') { const d = dataUriBytes(t.href); if (d) acc.push({t: 'img', bytes: d.bytes, mime: d.mime, alt: t.text || ''}); }
    if (t.tokens) mdImages(t.tokens, acc, depth + 1);
  }
  return acc;
}
function mdBlocks(tokens, out, depth, listDepth) {
  if (!Array.isArray(tokens) || depth > 64) return out;
  for (const t of tokens) {
    if (!t) continue;
    switch (t.type) {
      case 'heading': out.push({t: 'h', level: t.depth, runs: mdInline(t.tokens, {}, [], depth)}); break;
      case 'paragraph': {
        const imgs = mdImages(t.tokens, [], depth);
        const runs = mdInline(t.tokens.filter(x => !(x.type === 'image' && dataUriBytes(x.href))), {}, [], depth);
        if (runs.some(r => String(r.text).trim())) out.push({t: 'p', runs});
        for (const im of imgs) out.push(im);
        break;
      }
      case 'text': out.push({t: 'p', runs: mdInline(t.tokens || [{type: 'text', text: t.text}], {}, [], depth)}); break;
      case 'code': out.push({t: 'code', text: t.text}); break;
      case 'blockquote': out.push({t: 'quote', blocks: mdBlocks(t.tokens, [], depth + 1, 0)}); break;
      case 'hr': out.push({t: 'hr'}); break;
      case 'list': {
        let n = isFinite(+t.start) && t.start !== '' ? +t.start : 1;
        for (const item of t.items || []) {
          const runs = [];
          const rest = [];
          for (const c of item.tokens || []) {
            if ((c.type === 'text' || c.type === 'paragraph') && !rest.length) { if (runs.length) runs.push({text: '\n'}); mdInline(c.tokens || [{type: 'text', text: c.text}], {}, runs, depth + 1); }
            else if (c.type === 'checkbox') {}
            else rest.push(c);
          }
          if (item.task) runs.unshift({text: (item.checked ? '☑' : '☐') + ' '});
          out.push({t: 'li', ordered: !!t.ordered, n: n++, depth: listDepth, runs});
          for (const c of rest) {
            if (c.type === 'list') mdBlocks([c], out, depth + 1, listDepth + 1);
            else mdBlocks([c], out, depth + 1, listDepth);
          }
        }
        break;
      }
      case 'table': {
        const al = (i) => { const a = t.align && t.align[i]; return a === 'center' || a === 'right' ? a : undefined; };
        const rows = [t.header.map((c, i) => ({runs: mdInline(c.tokens, {b: true}, [], depth), header: true, align: al(i)}))];
        for (const r of t.rows || []) rows.push(r.map((c, i) => ({runs: mdInline(c.tokens, {}, [], depth), align: al(i)})));
        out.push({t: 'table', rows});
        break;
      }
      case 'html': { const d = parseHTML(t.text); for (const b of htmlToBlocks(d.body || d.documentElement)) out.push(b); break; }
      case 'space': case 'def': break;
      default: if (t.text) out.push({t: 'p', runs: [{text: unescapeHtml(t.text)}]});
    }
  }
  return out;
}
async function fromMarkdown(md, opts) {
  opts = Object.assign({}, opts);
  if (!window.marked || typeof marked.lexer !== 'function') throw new Error('Markdown support is not available');
  let tokens;
  try { tokens = marked.lexer(decodeText(md), {gfm: true}); } catch (e) { throw new Error('This Markdown file could not be read.'); }
  const blocks = mdBlocks(tokens, [], 0, 0);
  return renderDoc(blocks, opts, opts.title);
}

// ---- DOCX -------------------------------------------------------------------------------------------------------
const isZip = (b) => b && b.length > 4 && b[0] === 0x50 && b[1] === 0x4B && (b[2] === 3 || b[2] === 5 || b[2] === 7);
async function zipTitle(bytes) {
  try {
    const z = await JSZip.loadAsync(bytes);
    const f = z.file('docProps/core.xml'); if (!f) return '';
    const x = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
    const t = x.getElementsByTagNameNS('*', 'title')[0];
    return t ? t.textContent.trim() : '';
  } catch (e) { return ''; }
}
async function fromDocx(ab, opts) {
  opts = Object.assign({}, opts);
  const bytes = toBytes(ab);
  const bad = 'This file is not a valid Word document (.docx).';
  if (!bytes || !isZip(bytes)) throw new Error(bad);
  if (!window.mammoth) throw new Error('Word support is not available');
  prog(opts, 0, 1)(0.02, 'reading');
  let html;
  try {
    const res = await mammoth.convertToHtml({arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)},
      {styleMap: ['u => u', 'strike => s', "p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"], includeDefaultStyleMap: true, ignoreEmptyParagraphs: false});
    html = res.value;
  } catch (e) { throw new Error(bad); }
  checkAbort(opts);
  const title = opts.title || await zipTitle(bytes);
  const doc = parseHTML('<!doctype html><body>' + html);
  const blocks = htmlToBlocks(doc.body);
  // mammoth marks empty paragraphs as <p></p>: drop leading/trailing empties, keep the rest as spacing
  return renderDoc(blocks, opts, title);
}

// ---- XLSX -------------------------------------------------------------------------------------------------------
async function fromXlsx(ab, opts) {
  opts = Object.assign({}, opts);
  const bytes = toBytes(ab);
  const bad = 'This file is not a valid Excel workbook (.xlsx).';
  if (!bytes || bytes.length < 8) throw new Error(bad);
  const ole = bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0;
  if (!isZip(bytes) && !ole) throw new Error(bad);
  if (!window.XLSX) throw new Error('Excel support is not available');
  let wb;
  try { wb = XLSX.read(bytes, {type: 'array', cellDates: false, cellNF: true, cellText: true, cellStyles: false}); }
  catch (e) { throw new Error(bad); }
  if (!wb || !wb.SheetNames || !wb.SheetNames.length) throw new Error(bad);
  checkAbort(opts);
  const maxRows = num(opts.maxRows, 20000), maxCols = num(opts.maxCols, 200);
  const pdf = await L().PDFDocument.create();
  const fk = PE.fonts.attach(pdf);
  const headings = [];
  const base = num(opts.baseSize, 10);
  const names = wb.SheetNames.slice(0, 500);
  for (let si = 0; si < names.length; si++) {
    checkAbort(opts);
    const name = names[si];
    const ws = wb.Sheets[name];
    const report = prog(opts, si / names.length * 0.9, (si + 1) / names.length * 0.9);
    let rows = [], colsUsed = 0, truncated = false;
    if (ws && ws['!ref']) {
      const rg = XLSX.utils.decode_range(ws['!ref']);
      const r1 = Math.min(rg.e.r, rg.s.r + maxRows - 1), c1 = Math.min(rg.e.c, rg.s.c + maxCols - 1);
      truncated = r1 < rg.e.r || c1 < rg.e.c;
      // used area
      let lastR = -1, lastC = -1, firstR = Infinity, firstC = Infinity;
      for (let r = rg.s.r; r <= r1; r++) for (let c = rg.s.c; c <= c1; c++) {
        const cell = ws[XLSX.utils.encode_cell({r, c})];
        if (cell && cellText(cell) !== '') { lastR = Math.max(lastR, r); lastC = Math.max(lastC, c); firstR = Math.min(firstR, r); firstC = Math.min(firstC, c); }
      }
      if (lastR >= 0) {
        const merges = (ws['!merges'] || []).slice(0, 20000);
        const covered = new Map();   // "r,c" -> 'skip' | span
        for (const m of merges) {
          for (let r = m.s.r; r <= Math.min(m.e.r, lastR); r++) for (let c = m.s.c; c <= Math.min(m.e.c, lastC); c++) covered.set(r + ',' + c, (c === m.s.c) ? (m.e.c - m.s.c + 1) : 'skip');
        }
        const startC = Math.min(firstC, rg.s.c >= 0 ? firstC : 0);
        colsUsed = lastC - startC + 1;
        for (let r = firstR; r <= lastR; r++) {
          const row = [];
          for (let c = startC; c <= lastC; c++) {
            const cv = covered.get(r + ',' + c);
            if (cv === 'skip') continue;
            const cell = ws[XLSX.utils.encode_cell({r, c})];
            const span = typeof cv === 'number' ? Math.min(cv, lastC - c + 1) : 1;
            const text = cell ? cellText(cell) : '';
            const isNum = cell && (cell.t === 'n' || cell.t === 'd');
            row.push({runs: [{text}], colspan: span, align: isNum ? 'right' : undefined, _num: isNum});
          }
          rows.push(row);
          if ((r & 1023) === 1023) { report((r - firstR) / Math.max(1, lastR - firstR) * 0.3, 'reading'); await yieldNow(); }
        }
        // header row: first row all text, more than one row
        if (rows.length > 1 && rows[0].every(c => !c._num) && rows[0].some(c => c.runs[0].text)) for (const c of rows[0]) c.header = true;
      }
    }
    // measure natural widths
    const natural = new Array(colsUsed).fill(0);
    for (const row of rows.slice(0, 3000)) { let ci = 0; for (const c of row) { if (c.colspan === 1 && ci < colsUsed) natural[ci] = Math.max(natural[ci], Math.min(220, fk.width(c.runs[0].text, base, {bold: c.header}) + 8)); ci += c.colspan; } }
    for (let i = 0; i < colsUsed; i++) natural[i] = Math.max(natural[i], 18);
    const total = natural.reduce((a, v) => a + v, 0);
    const margins = opts.margins || 36;
    const sizeP = PE.layout.pageSize(Object.assign({}, opts, {orientation: 'portrait'}));
    const mg = typeof margins === 'number' ? {l: margins, r: margins} : {l: num(margins.l, 36), r: num(margins.r, 36)};
    let orientation = opts.orientation || 'portrait', scale = 1;
    const widthFor = (o) => (o === 'landscape' ? Math.max(sizeP[0], sizeP[1]) : Math.min(sizeP[0], sizeP[1])) - mg.l - mg.r;
    if (!opts.orientation && total > widthFor('portrait')) orientation = 'landscape';
    const avail = widthFor(orientation);
    if (total > avail) scale = Math.max(0.6, avail / total);
    // split columns into chunks that fit at the chosen scale
    const chunks = [];
    if (colsUsed && total * scale > avail + 1) {
      let s = 0, w = 0;
      for (let i = 0; i < colsUsed; i++) { if (w + natural[i] * scale > avail && i > s) { chunks.push([s, i - 1]); s = i; w = 0; } w += natural[i] * scale; }
      chunks.push([s, colsUsed - 1]);
    } else chunks.push([0, Math.max(0, colsUsed - 1)]);
    const blocks = [];
    const cols = ws && ws['!cols'];
    for (let k = 0; k < chunks.length; k++) {
      const [a, b] = chunks[k];
      const label = chunks.length > 1 ? `${name} (columns ${colName(a)}–${colName(b)})` : name;
      if (k > 0) blocks.push({t: 'pb'});
      blocks.push({t: 'h', level: 1, runs: [{text: label}]});
      if (!rows.length) { blocks.push({t: 'p', runs: [{text: '(empty sheet)', i: true, color: [0.4, 0.4, 0.4]}]}); continue; }
      const sub = rows.map(row => sliceRow(row, a, b)).filter(r => r.length);
      const weights = [];
      for (let i = a; i <= b; i++) { const cw = cols && cols[i] && (cols[i].wch || cols[i].width); weights.push(Math.max(natural[i], cw ? Math.min(220, cw * base * 0.55) : 0)); }
      blocks.push({t: 'table', rows: sub, colWidths: weights.reduce((x, v) => x + v, 0) * scale <= avail ? null : weights, fontScale: 0.9});
      if (truncated) blocks.push({t: 'p', runs: [{text: `(Only the first ${maxRows} rows and ${maxCols} columns are shown.)`, i: true, color: [0.4, 0.4, 0.4]}]});
    }
    const res = await PE.layout.render(pdf, blocks, Object.assign({}, opts, {orientation, margins, baseSize: base * scale, onProgress: (f) => report(0.3 + f * 0.7, 'layout')}));
    for (const h of res.headings) headings.push(h);
  }
  void fk;
  const out = await finish(pdf, {headings, title: opts.title || (wb.Props && wb.Props.Title) || names[0]}, opts);
  prog(opts, 0, 1)(1, 'done');
  return out;
}
function cellText(cell) {
  if (!cell) return '';
  if (cell.t === 'e') return cell.w || '#ERROR';
  if (cell.w != null) return String(cell.w);
  if (cell.t === 'b') return cell.v ? 'TRUE' : 'FALSE';
  try { const s = XLSX.utils.format_cell(cell); if (s != null) return String(s); } catch (e) {}
  return cell.v == null ? '' : String(cell.v);
}
function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function sliceRow(row, a, b) {
  const out = []; let ci = 0;
  for (const c of row) {
    const s = ci, e = ci + c.colspan - 1; ci += c.colspan;
    if (e < a || s > b) continue;
    out.push(Object.assign({}, c, {colspan: Math.min(e, b) - Math.max(s, a) + 1}));
  }
  return out;
}

// ---- PPTX -------------------------------------------------------------------------------------------------------
const EMU = 12700;
const kids = (el, name) => el ? Array.from(el.children).filter(c => c.localName === name) : [];
const kid = (el, name) => { if (!el) return null; for (const c of el.children) if (c.localName === name) return c; return null; };
const path = (el, ...names) => { for (const n of names) { el = kid(el, n); if (!el) return null; } return el; };
const attr = (el, n) => el ? el.getAttribute(n) : null;
const rid = (el, n) => el ? (el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', n) || el.getAttribute('r:' + n)) : null;

async function fromPptx(ab, opts) {
  opts = Object.assign({}, opts);
  const bytes = toBytes(ab);
  const bad = 'This file is not a valid PowerPoint presentation (.pptx).';
  if (!bytes || !isZip(bytes)) throw new Error(bad);
  let zip;
  try { zip = await JSZip.loadAsync(bytes); } catch (e) { throw new Error(bad); }
  const xmlCache = new Map();
  const readXml = async (p) => {
    if (xmlCache.has(p)) return xmlCache.get(p);
    const f = zip.file(p); let x = null;
    if (f) { try { const s = await f.async('string'); x = new DOMParser().parseFromString(s, 'application/xml'); if (x.getElementsByTagName('parsererror').length) x = null; } catch (e) { x = null; } }
    xmlCache.set(p, x); return x;
  };
  const dirOf = (p) => p.slice(0, p.lastIndexOf('/') + 1);
  const resolve = (base, target) => {
    if (!target) return null;
    if (/^[a-z]+:/i.test(target)) return target;
    const parts = (target.startsWith('/') ? target.slice(1) : dirOf(base) + target).split('/');
    const out = []; for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
    return out.join('/');
  };
  const relsCache = new Map();
  const rels = async (p) => {
    if (relsCache.has(p)) return relsCache.get(p);
    const x = await readXml(dirOf(p) + '_rels/' + p.slice(p.lastIndexOf('/') + 1) + '.rels');
    const m = new Map();
    if (x) for (const r of x.getElementsByTagNameNS('*', 'Relationship')) m.set(r.getAttribute('Id'), {target: r.getAttribute('TargetMode') === 'External' ? r.getAttribute('Target') : resolve(p, r.getAttribute('Target')), type: r.getAttribute('Type') || '', external: r.getAttribute('TargetMode') === 'External'});
    relsCache.set(p, m); return m;
  };
  const pres = await readXml('ppt/presentation.xml');
  if (!pres) throw new Error(bad);
  const sz = pres.getElementsByTagNameNS('*', 'sldSz')[0];
  const SW = Math.max(72, Math.min(14400, (+attr(sz, 'cx') || 9144000) / EMU)), SH = Math.max(72, Math.min(14400, (+attr(sz, 'cy') || 6858000) / EMU));
  const presRels = await rels('ppt/presentation.xml');
  const slidePaths = [];
  for (const s of pres.getElementsByTagNameNS('*', 'sldId')) { const r = presRels.get(rid(s, 'id')); if (r && r.target) slidePaths.push(r.target); }
  const defaultTextStyle = pres.getElementsByTagNameNS('*', 'defaultTextStyle')[0] || null;
  const pdf = await L().PDFDocument.create();
  const fk = PE.fonts.attach(pdf);
  const links = [];
  let skipped = 0;
  const imgCache = new Map();
  const title0 = opts.title || await zipTitle(bytes);
  const headings = [];

  for (let si = 0; si < Math.min(slidePaths.length, 5000); si++) {
    checkAbort(opts);
    prog(opts, 0, 0.9)(si / slidePaths.length, 'slides');
    await yieldNow();
    const sp = slidePaths[si];
    const slide = await readXml(sp);
    const page = pdf.addPage([SW, SH]);
    const pageIndex = pdf.getPageCount() - 1;
    if (!slide) continue;
    const sRels = await rels(sp);
    let layoutPath = null, masterPath = null;
    for (const r of sRels.values()) if (/slideLayout$/.test(r.type)) layoutPath = r.target;
    const layout = layoutPath ? await readXml(layoutPath) : null;
    const lRels = layoutPath ? await rels(layoutPath) : new Map();
    for (const r of lRels.values()) if (/slideMaster$/.test(r.type)) masterPath = r.target;
    const master = masterPath ? await readXml(masterPath) : null;
    const mRels = masterPath ? await rels(masterPath) : new Map();
    // theme colours + colour map
    let theme = null;
    for (const r of mRels.values()) if (/theme$/.test(r.type)) theme = await readXml(r.target);
    const scheme = {};
    const cs = theme && theme.getElementsByTagNameNS('*', 'clrScheme')[0];
    if (cs) for (const c of cs.children) { const v = c.firstElementChild; if (v) scheme[c.localName] = v.localName === 'srgbClr' ? attr(v, 'val') : (attr(v, 'lastClr') || null); }
    const clrMapEl = master && master.getElementsByTagNameNS('*', 'clrMap')[0];
    const clrMap = {bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2'};
    if (clrMapEl) for (const a of clrMapEl.attributes) clrMap[a.name] = a.value;
    const hexRgb = (h) => /^[0-9a-f]{6}$/i.test(h || '') ? [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) / 255) : null;
    const colorOf = (fillEl) => {      // a solidFill-like element -> [r,g,b] | null
      if (!fillEl) return null;
      const c = fillEl.firstElementChild; if (!c) return null;
      let rgb = null;
      if (c.localName === 'srgbClr') rgb = hexRgb(attr(c, 'val'));
      else if (c.localName === 'schemeClr') { let k = attr(c, 'val'); k = clrMap[k] || k; rgb = hexRgb(scheme[k]); }
      else if (c.localName === 'sysClr') rgb = hexRgb(attr(c, 'lastClr'));
      else if (c.localName === 'prstClr') rgb = NAMED_COLORS[(attr(c, 'val') || '').toLowerCase()] || null;
      if (!rgb) return null;
      for (const m of c.children) {
        const v = (+attr(m, 'val') || 0) / 100000;
        if (m.localName === 'lumMod') rgb = rgb.map(x => x * v);
        else if (m.localName === 'lumOff') rgb = rgb.map(x => Math.min(1, x + v));
        else if (m.localName === 'tint') rgb = rgb.map(x => x + (1 - x) * (1 - v));
        else if (m.localName === 'shade') rgb = rgb.map(x => x * v);
      }
      return rgb.map(x => Math.max(0, Math.min(1, x)));
    };
    // background
    const bgOf = (x) => { const bg = x && x.getElementsByTagNameNS('*', 'bg')[0]; if (!bg) return undefined; const pr = kid(bg, 'bgPr'); const sf = pr && kid(pr, 'solidFill'); return sf ? colorOf(sf) : null; };
    let bg = bgOf(slide); if (bg === undefined) bg = bgOf(layout); if (bg === undefined) bg = bgOf(master);
    if (bg) page.drawRectangle({x: 0, y: 0, width: SW, height: SH, color: L().rgb(bg[0], bg[1], bg[2])});

    const phOf = (spEl) => { const nv = kid(spEl, 'nvSpPr') || kid(spEl, 'nvPicPr') || kid(spEl, 'nvGraphicFramePr'); const ph = nv && path(nv, 'nvPr', 'ph'); return ph ? {type: attr(ph, 'type') || 'obj', idx: attr(ph, 'idx')} : null; };
    const findPh = (doc, ph) => {
      if (!doc || !ph) return null;
      const all = Array.from(doc.getElementsByTagNameNS('*', 'sp'));
      let hit = null;
      if (ph.idx != null) hit = all.find(s => { const p = phOf(s); return p && p.idx === ph.idx; });
      if (!hit) hit = all.find(s => { const p = phOf(s); return p && (p.type === ph.type || (ph.type === 'ctrTitle' && p.type === 'title') || (ph.type === 'subTitle' && p.type === 'body') || (ph.type === 'obj' && p.type === 'body')); });
      return hit;
    };
    const xfrmOf = (spEl) => { const pr = kid(spEl, 'spPr') || kid(spEl, 'grpSpPr'); const x = pr && kid(pr, 'xfrm') || kid(spEl, 'xfrm'); if (!x) return null; const off = kid(x, 'off'), ext = kid(x, 'ext'); if (!off || !ext) return null; return {x: +attr(off, 'x') || 0, y: +attr(off, 'y') || 0, cx: +attr(ext, 'cx') || 0, cy: +attr(ext, 'cy') || 0, chOff: kid(x, 'chOff'), chExt: kid(x, 'chExt')}; };
    const txStyleFor = (phType) => {
      const tx = master && master.getElementsByTagNameNS('*', 'txStyles')[0];
      if (!tx) return defaultTextStyle;
      if (phType === 'title' || phType === 'ctrTitle') return kid(tx, 'titleStyle');
      if (phType && phType !== 'other' && phType !== 'sldNum' && phType !== 'dt' && phType !== 'ftr') return kid(tx, 'bodyStyle');
      return phType ? kid(tx, 'otherStyle') : defaultTextStyle;
    };

    const drawShapes = async (container, docRels, docPath, tf, isMasterLayer, depth) => {
      if (!container || depth > 32) return;
      for (const el of container.children) {
        const tag = el.localName;
        if (tag === 'grpSp') {
          const x = xfrmOf(el);
          let t2 = tf;
          if (x && x.chOff && x.chExt) {
            const cox = +attr(x.chOff, 'x') || 0, coy = +attr(x.chOff, 'y') || 0, cex = +attr(x.chExt, 'cx') || 1, cey = +attr(x.chExt, 'cy') || 1;
            const sx = x.cx / cex, sy = x.cy / cey;
            t2 = {ox: tf.ox + (x.x - cox * sx) * tf.sx, oy: tf.oy + (x.y - coy * sy) * tf.sy, sx: tf.sx * sx, sy: tf.sy * sy};
          }
          await drawShapes(el, docRels, docPath, t2, isMasterLayer, depth + 1);
          continue;
        }
        if (tag === 'AlternateContent') { const fb = kid(el, 'Fallback') || kid(el, 'Choice'); if (fb) await drawShapes(fb, docRels, docPath, tf, isMasterLayer, depth + 1); continue; }
        if (tag !== 'sp' && tag !== 'pic' && tag !== 'graphicFrame' && tag !== 'cxnSp') continue;
        const ph = phOf(el);
        if (isMasterLayer && ph) continue;          // placeholders on masters/layouts are prompts, not content
        let xf = xfrmOf(el);
        const lph = ph ? findPh(layout, ph) : null, mph = ph ? findPh(master, ph) : null;
        if (!xf && ph) xf = (lph && xfrmOf(lph)) || (mph && xfrmOf(mph));
        if (!xf) continue;
        const bx = (tf.ox + xf.x * tf.sx) / EMU, byTop = (tf.oy + xf.y * tf.sy) / EMU, bw = xf.cx * tf.sx / EMU, bh = xf.cy * tf.sy / EMU;
        if (!(bw >= 0 && bh >= 0 && isFinite(bx) && isFinite(byTop))) continue;
        const pdfY = SH - byTop - bh;
        if (tag === 'pic') { await drawPic(el, docRels, bx, pdfY, bw, bh); continue; }
        if (tag === 'graphicFrame') { await drawTable(el, bx, byTop, bw, bh, docRels); continue; }
        // shape fill / line
        const spPr = kid(el, 'spPr');
        const geom = spPr && kid(spPr, 'prstGeom');
        const gname = geom ? attr(geom, 'prst') : (spPr && kid(spPr, 'custGeom') ? 'cust' : 'rect');
        let fill = spPr && kid(spPr, 'solidFill') ? colorOf(kid(spPr, 'solidFill')) : null;
        if (!fill && spPr && !kid(spPr, 'noFill') && !kid(spPr, 'solidFill') && !kid(spPr, 'gradFill')) {
          const sty = kid(el, 'style'); const fr = sty && kid(sty, 'fillRef');
          if (fr && +attr(fr, 'idx') > 0 && tag === 'sp' && !ph && !kid(el, 'txBody')) fill = colorOf(fr);
        }
        if (!fill && spPr && kid(spPr, 'gradFill')) { const gs = spPr.getElementsByTagNameNS('*', 'gs')[0]; if (gs) fill = colorOf(gs); }
        const ln = spPr && kid(spPr, 'ln');
        const lnFill = ln && kid(ln, 'solidFill') ? colorOf(kid(ln, 'solidFill')) : null;
        const lw = ln && attr(ln, 'w') ? Math.max(0.25, +attr(ln, 'w') / EMU) : 0.75;
        if (tag === 'cxnSp' || gname === 'line' || gname === 'straightConnector1') {
          if (lnFill || tag === 'cxnSp') { const c = lnFill || [0.3, 0.3, 0.3]; page.drawLine({start: {x: bx, y: pdfY + bh}, end: {x: bx + bw, y: pdfY}, thickness: lw, color: L().rgb(c[0], c[1], c[2])}); }
          continue;
        }
        if ((fill || lnFill) && (gname === 'rect' || gname === 'roundRect' || gname === 'snip1Rect' || gname === 'round2SameRect' || gname === 'flowChartProcess' || gname === 'ellipse' || gname === 'flowChartConnector')) {
          const o = {color: fill ? L().rgb(fill[0], fill[1], fill[2]) : undefined, borderColor: lnFill ? L().rgb(lnFill[0], lnFill[1], lnFill[2]) : undefined, borderWidth: lnFill ? lw : 0};
          if (gname === 'ellipse' || gname === 'flowChartConnector') page.drawEllipse(Object.assign({x: bx + bw / 2, y: pdfY + bh / 2, xScale: bw / 2, yScale: bh / 2}, o));
          else page.drawRectangle(Object.assign({x: bx, y: pdfY, width: bw, height: bh}, o));
        }
        const txBody = kid(el, 'txBody');
        if (txBody) {
          const isTitle = ph && (ph.type === 'title' || ph.type === 'ctrTitle');
          const hs = await drawText(txBody, {lph, mph, ph, docRels}, bx, byTop, bw, bh);
          if (isTitle && hs && !isMasterLayer) headings.push({level: 1, text: hs, pageIndex, y: SH - byTop});
        }
      }
    };

    // text inheritance: list of lvlNpPr sources for a paragraph level
    const lvlSources = (txBody, info, lvl) => {
      const n = 'lvl' + (lvl + 1) + 'pPr';
      const src = [];
      const add = (lst) => { if (lst) { const e = kid(lst, n); if (e) src.push(e); } };
      add(kid(txBody, 'lstStyle'));
      if (info.lph) add(path(info.lph, 'txBody', 'lstStyle'));
      if (info.mph) add(path(info.mph, 'txBody', 'lstStyle'));
      add(txStyleFor(info.ph ? info.ph.type : null));
      if (!info.ph) add(defaultTextStyle);
      return src;
    };
    const bodyPrOf = (txBody, info) => {
      const list = [kid(txBody, 'bodyPr'), info.lph && path(info.lph, 'txBody', 'bodyPr'), info.mph && path(info.mph, 'txBody', 'bodyPr')].filter(Boolean);
      const get = (a) => { for (const b of list) { const v = attr(b, a); if (v != null) return v; } return null; };
      const autofit = list.map(b => kid(b, 'normAutofit')).find(Boolean);
      return {lIns: get('lIns'), rIns: get('rIns'), tIns: get('tIns'), bIns: get('bIns'), anchor: get('anchor'), wrap: get('wrap'), fontScale: autofit ? (+attr(autofit, 'fontScale') || 100000) / 100000 : 1, lnRed: autofit ? (+attr(autofit, 'lnSpcReduction') || 0) / 100000 : 0};
    };
    const drawText = async (txBody, info, bx, byTop, bw, bh) => {
      const bp = bodyPrOf(txBody, info);
      const li = bp.lIns != null ? +bp.lIns / EMU : 7.2, ri = bp.rIns != null ? +bp.rIns / EMU : 7.2, ti = bp.tIns != null ? +bp.tIns / EMU : 3.6, bi = bp.bIns != null ? +bp.bIns / EMU : 3.6;
      const innerW = Math.max(4, bp.wrap === 'none' ? 10000 : bw - li - ri);
      const paras = [];
      let plain = '';
      const autoNum = {};
      for (const p of kids(txBody, 'p')) {
        const pPr = kid(p, 'pPr');
        const lvl = Math.max(0, Math.min(8, +attr(pPr, 'lvl') || 0));
        const srcs = [pPr, ...lvlSources(txBody, info, lvl)].filter(Boolean);
        const pget = (a) => { for (const s of srcs) { const v = attr(s, a); if (v != null) return v; } return null; };
        const pkid = (n) => { for (const s of srcs) { const v = kid(s, n); if (v) return v; } return null; };
        const defR = srcs.map(s => kid(s, 'defRPr')).filter(Boolean);
        const rget = (rPr, a) => { if (rPr && attr(rPr, a) != null) return attr(rPr, a); for (const d of defR) if (attr(d, a) != null) return attr(d, a); return null; };
        const rfill = (rPr) => { if (rPr && kid(rPr, 'solidFill')) return colorOf(kid(rPr, 'solidFill')); for (const d of defR) if (kid(d, 'solidFill')) return colorOf(kid(d, 'solidFill')); return null; };
        const runs = [];
        let maxSz = 0;
        const endSz = +attr(kid(p, 'endParaRPr'), 'sz') || +rget(null, 'sz') || 1800;
        for (const r of p.children) {
          if (r.localName === 'br') { runs.push({text: '\n'}); continue; }
          if (r.localName !== 'r' && r.localName !== 'fld') continue;
          const t = kid(r, 't'); if (!t) continue;
          const rPr = kid(r, 'rPr');
          const szv = (+rget(rPr, 'sz') || 1800) / 100 * bp.fontScale;
          maxSz = Math.max(maxSz, szv);
          const u = rget(rPr, 'u');
          let link = null;
          const hl = rPr && kid(rPr, 'hlinkClick');
          if (hl) { const rr = info.docRels.get(rid(hl, 'id')); if (rr && rr.external) link = PE.layout.safeUri(rr.target); }
          const run = {text: t.textContent, size: szv, b: rget(rPr, 'b') === '1' || rget(rPr, 'b') === 'true', i: rget(rPr, 'i') === '1' || rget(rPr, 'i') === 'true', u: !!u && u !== 'none', s: (rget(rPr, 'strike') || 'noStrike') !== 'noStrike'};
          const col = rfill(rPr); if (col) run.color = col;
          if (link) run.link = link;
          runs.push(run);
          plain += t.textContent;
        }
        plain += ' ';
        const size = maxSz || endSz / 100 * bp.fontScale;
        // bullet
        let bullet = null;
        if (runs.some(r => r.text.trim()) && !pkid('buNone')) {
          const bc = pkid('buChar'), ban = pkid('buAutoNum');
          const pick = srcs.find(s => kid(s, 'buNone') || kid(s, 'buChar') || kid(s, 'buAutoNum'));
          if (pick && kid(pick, 'buChar')) bullet = attr(kid(pick, 'buChar'), 'char') || '•';
          else if (pick && kid(pick, 'buAutoNum')) { autoNum[lvl] = (autoNum[lvl] || +attr(kid(pick, 'buAutoNum'), 'startAt') || 1) ; bullet = autoNum[lvl]++ + '.'; }
          void bc; void ban;
        }
        if (bullet === '' || bullet === '' || bullet === '' || bullet === '') bullet = '•';   // Symbol/Wingdings private-use bullets
        const algn = pget('algn');
        const marL = (+pget('marL') || 0) / EMU, indent = (+pget('indent') || 0) / EMU;
        const ln = pkid('lnSpc'); const lnPct = ln && kid(ln, 'spcPct') ? (+attr(kid(ln, 'spcPct'), 'val') || 100000) / 100000 : 1;
        const sb = pkid('spcBef'), sbPts = sb && kid(sb, 'spcPts') ? +attr(kid(sb, 'spcPts'), 'val') / 100 : (sb && kid(sb, 'spcPct') ? +attr(kid(sb, 'spcPct'), 'val') / 100000 * size : 0);
        paras.push({runs: runs.length ? runs : [{text: '', size}], size, bullet, align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left', marL, indent, lh: 1.2 * Math.max(0.5, lnPct - bp.lnRed), sb: sbPts * (1 - bp.lnRed)});
      }
      // layout
      const laid = paras.map((p, k) => {
        const lines = PE.layout.wrap(fk, p.runs, Math.max(4, innerW - p.marL), {size: p.size, family: 'sans'});
        return {p, lines, h: PE.layout.linesHeight(lines, p.lh) + (k ? p.sb : 0)};
      });
      const total = laid.reduce((a, x) => a + x.h, 0);
      let yTop = SH - byTop - ti;
      const room = bh - ti - bi;
      if (bp.anchor === 'ctr') yTop -= (room - total) / 2;
      else if (bp.anchor === 'b') yTop -= room - total;
      for (let k = 0; k < laid.length; k++) {
        const {p, lines} = laid[k];
        if (k) yTop -= p.sb;
        const x = bx + li + p.marL;
        if (p.bullet && lines.length) {
          const l0 = lines[0], h0 = l0.maxSize * p.lh;
          const bxx = bx + li + p.marL + p.indent;
          const by = yTop - (h0 - l0.maxSize) / 2 - l0.maxSize * 0.8;
          const c = (p.runs.find(r => r.color) || {}).color || [0, 0, 0];
          fk.draw(page, p.bullet, {x: Math.min(bxx, x - fk.width(p.bullet, p.size) - 2), y: by, size: p.size, color: c});
        }
        const h = PE.layout.drawLines(fk, page, lines, {x, yTop, width: Math.max(4, innerW - p.marL), align: p.align, lineHeight: p.lh, links, pageIndex});
        yTop -= h;
      }
      return plain.replace(/\s+/g, ' ').trim();
    };
    const drawPic = async (el, docRels, x, y, w, h) => {
      const blip = el.getElementsByTagNameNS('*', 'blip')[0];
      const r = blip && docRels.get(rid(blip, 'embed'));
      if (!r || r.external || !r.target) { skipped++; return; }
      let emb = imgCache.get(r.target);
      if (emb === undefined) {
        emb = null;
        const f = zip.file(r.target);
        if (f && !/\.(emf|wmf|tif|tiff|wdp)$/i.test(r.target)) {
          try { const b = await f.async('uint8array'); emb = await PE.layout.embedImage(pdf, b, PE.layout.sniffMime(b), {}); } catch (e) { emb = null; }
        }
        imgCache.set(r.target, emb);
      }
      if (!emb) { skipped++; return; }
      const src = el.getElementsByTagNameNS('*', 'srcRect')[0];
      const P = L();
      if (src) {
        const l = (+attr(src, 'l') || 0) / 100000, t = (+attr(src, 't') || 0) / 100000, rr = (+attr(src, 'r') || 0) / 100000, b = (+attr(src, 'b') || 0) / 100000;
        const fw = w / Math.max(0.01, 1 - l - rr), fh = h / Math.max(0.01, 1 - t - b);
        page.pushOperators(P.pushGraphicsState(), P.rectangle(x, y, w, h), P.clip(), P.endPath());
        page.drawImage(emb.image, {x: x - l * fw, y: y - b * fh, width: fw, height: fh});
        page.pushOperators(P.popGraphicsState());
      } else page.drawImage(emb.image, {x, y, width: w, height: h});
    };
    const drawTable = async (el, bx, byTop, bw, bh, docRels) => {
      const tbl = el.getElementsByTagNameNS('*', 'tbl')[0];
      if (!tbl) { skipped++; return; }
      const grid = Array.from(tbl.getElementsByTagNameNS('*', 'gridCol')).map(g => (+attr(g, 'w') || 0) / EMU);
      const cx = [bx]; for (const g of grid) cx.push(cx[cx.length - 1] + g);
      let yTop = SH - byTop;
      const grey = L().rgb(0.55, 0.57, 0.6);
      for (const tr of kids(tbl, 'tr')) {
        const cells = kids(tr, 'tc');
        const laid = [];
        let ci = 0, rowH = (+attr(tr, 'h') || 0) / EMU;
        for (const tc of cells) {
          const span = Math.max(1, +attr(tc, 'gridSpan') || 1);
          if (attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1') { ci++; continue; }
          const x0 = cx[Math.min(ci, cx.length - 1)], x1 = cx[Math.min(ci + span, cx.length - 1)];
          const runs = [];
          const tb = kid(tc, 'txBody');
          if (tb) kids(tb, 'p').forEach((p, k) => { if (k) runs.push({text: '\n'}); for (const r of p.getElementsByTagNameNS('*', 'r')) { const t = kid(r, 't'); const rPr = kid(r, 'rPr'); if (t) runs.push({text: t.textContent, size: (+attr(rPr, 'sz') || 1400) / 100, b: attr(rPr, 'b') === '1'}); } });
          const lines = PE.layout.wrap(fk, runs, Math.max(4, x1 - x0 - 10), {size: 14});
          const fillEl = path(tc, 'tcPr', 'solidFill');
          laid.push({x0, x1, lines, fill: fillEl ? colorOf(fillEl) : null});
          rowH = Math.max(rowH, PE.layout.linesHeight(laid[laid.length - 1].lines, 1.2) + 8);
          ci += span;
        }
        for (const c of laid) {
          page.drawRectangle({x: c.x0, y: yTop - rowH, width: c.x1 - c.x0, height: rowH, color: c.fill ? L().rgb(c.fill[0], c.fill[1], c.fill[2]) : undefined, borderColor: grey, borderWidth: 0.5});
          PE.layout.drawLines(fk, page, c.lines, {x: c.x0 + 5, yTop: yTop - 4, width: c.x1 - c.x0 - 10, align: 'left', lineHeight: 1.2, links, pageIndex});
        }
        yTop -= rowH;
      }
      void bw; void bh; void docRels;
    };

    const unit = {ox: 0, oy: 0, sx: 1, sy: 1};
    const showMaster = attr(slide.documentElement, 'showMasterSp') !== '0' && attr(layout && layout.documentElement, 'showMasterSp') !== '0';
    if (master && showMaster) await drawShapes(path(master.documentElement, 'cSld', 'spTree'), mRels, masterPath, unit, true, 0);
    if (layout && attr(slide.documentElement, 'showMasterSp') !== '0') await drawShapes(path(layout.documentElement, 'cSld', 'spTree'), lRels, layoutPath, unit, true, 0);
    await drawShapes(path(slide.documentElement, 'cSld', 'spTree'), sRels, sp, unit, false, 0);
    if (!headings.some(h => h.pageIndex === pageIndex)) headings.push({level: 1, text: 'Slide ' + (si + 1), pageIndex, y: SH});
  }
  if (!slidePaths.length) throw new Error('This presentation has no slides.');
  // link annotations
  const {PDFString} = L();
  for (const l of links) {
    const ref = pdf.context.register(pdf.context.obj({Type: 'Annot', Subtype: 'Link', Rect: [l.x0, l.y0, l.x1, l.y1].map(v => Math.round(v * 100) / 100), Border: [0, 0, 0], F: 4, A: pdf.context.obj({Type: 'Action', S: 'URI', URI: PDFString.of(l.uri)})}));
    l.page.node.addAnnot(ref);
  }
  const out = await finish(pdf, {headings, title: title0 || (headings[0] && !/^Slide \d+$/.test(headings[0].text) ? headings[0].text : '')}, opts);
  prog(opts, 0, 1)(1, 'done');
  void skipped;
  return out;
}

// ---- images -----------------------------------------------------------------------------------------------------
function jpegInfo(b) {
  // returns {orientation} from EXIF APP1, bounded scan
  let i = 2, orientation = 1;
  for (let guard = 0; guard < 200 && i + 4 < b.length; guard++) {
    if (b[i] !== 0xFF) break;
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (m === 0xDA || m === 0xD9) break;
    if (m === 0xE1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10;
      const le = b[t] === 0x49;
      const r16 = (o) => le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
      const r32 = (o) => le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
      const ifd = t + r32(t + 4);
      if (ifd + 2 < b.length) {
        const n = Math.min(r16(ifd), 500);
        for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (e + 12 > b.length) break; if (r16(e) === 0x0112) { const v = r16(e + 8); if (v >= 1 && v <= 8) orientation = v; } }
      }
    }
    i += 2 + len;
  }
  return {orientation};
}
// maps image unit square (u right, v up) to the display box for an EXIF orientation
function orientMatrix(o, x0, y0, W, H) {
  const disp = (u, v) => {
    const t = 1 - v; let X, Yt;
    switch (o) { case 2: X = 1 - u; Yt = t; break; case 3: X = 1 - u; Yt = 1 - t; break; case 4: X = u; Yt = 1 - t; break;
      case 5: X = t; Yt = u; break; case 6: X = 1 - t; Yt = u; break; case 7: X = 1 - t; Yt = 1 - u; break; case 8: X = t; Yt = 1 - u; break; default: X = u; Yt = t; }
    return [x0 + W * X, y0 + H * (1 - Yt)];
  };
  const [e, f] = disp(0, 0), [ax, ay] = disp(1, 0), [cx, cy] = disp(0, 1);
  return [ax - e, ay - f, cx - e, cy - f, e, f];
}
async function fromImages(list, opts) {
  opts = Object.assign({margin: 24, quality: 0.85, fit: 'inside', orientation: 'auto'}, opts);
  const items = Array.isArray(list) ? list.slice(0, 5000) : [];
  if (!items.length) throw new Error('No images to convert.');
  const P = L();
  const pdf = await P.PDFDocument.create();
  let failed = 0;
  for (let k = 0; k < items.length; k++) {
    checkAbort(opts);
    prog(opts, 0, 0.9)(k / items.length, 'images');
    await yieldNow();
    const it = items[k] || {};
    const bytes = toBytes(it.bytes);
    if (!bytes || !bytes.length) { failed++; continue; }
    const mime = PE.layout.sniffMime(bytes) || it.mime || '';
    let emb, orientation = 1;
    try {
      if (mime === 'image/jpeg') { orientation = jpegInfo(bytes).orientation; }
      emb = await PE.layout.embedImage(pdf, bytes, mime, {preferJpeg: mime === 'image/webp', quality: num(opts.quality, 0.85)});
    } catch (e) { failed++; continue; }
    // if the JPEG went through canvas (pdf-lib could not parse it), the browser already applied the orientation
    let iw = emb.image.width, ih = emb.image.height;
    if (!emb.native) orientation = 1;
    const rotated = orientation >= 5;
    let dw = (rotated ? ih : iw) * 0.75, dh = (rotated ? iw : ih) * 0.75;
    let PW, PH, margin = Math.max(0, num(opts.margin, 24));
    if (opts.pageSize === 'fit') {
      const s = Math.min(1, 14400 / Math.max(dw, dh));
      dw *= s; dh *= s; PW = Math.max(3, dw); PH = Math.max(3, dh); margin = 0;
    } else {
      let o = opts.orientation === 'landscape' || opts.orientation === 'portrait' ? opts.orientation : (dw > dh ? 'landscape' : 'portrait');
      [PW, PH] = PE.layout.pageSize({pageSize: opts.pageSize || 'A4', orientation: o});
    }
    const page = pdf.addPage([PW, PH]);
    const aw = Math.max(1, PW - 2 * margin), ah = Math.max(1, PH - 2 * margin);
    let w = dw, h = dh;
    if (opts.pageSize !== 'fit') {
      const s = opts.fit === 'fill' ? Math.max(aw / dw, ah / dh) : Math.min(aw / dw, ah / dh);
      w = dw * s; h = dh * s;
    }
    const x = (PW - w) / 2, y = (PH - h) / 2;
    const name = page.node.newXObject('Im', emb.image.ref);
    const m = orientMatrix(orientation, x, y, w, h);
    const ops = [P.pushGraphicsState()];
    if (opts.fit === 'fill' && opts.pageSize !== 'fit') ops.push(P.rectangle(margin, margin, aw, ah), P.clip(), P.endPath());
    ops.push(P.concatTransformationMatrix(...m.map(v => Math.round(v * 1e4) / 1e4)), P.drawObject(name), P.popGraphicsState());
    page.pushOperators(...ops);
  }
  if (!pdf.getPageCount()) throw new Error('None of the images could be read.');
  const first = items.find(i => i && i.name);
  const out = await finish(pdf, {title: opts.title || (first ? String(first.name).replace(/\.[^.]+$/, '') : '')}, opts);
  prog(opts, 0, 1)(1, 'done');
  if (failed && opts.onSkipped) try { opts.onSkipped(failed); } catch (e) {}
  return out;
}

PE.convertTo = {fromText, fromMarkdown, fromHTML, fromDocx, fromXlsx, fromPptx, fromImages,
  _htmlToBlocks: (html) => { const d = parseHTML(html); return htmlToBlocks(d.body || d.documentElement); }, _mdToBlocks: (md) => mdBlocks(marked.lexer(md, {gfm: true}), [], 0, 0), _addOutline: addOutline};
})();
