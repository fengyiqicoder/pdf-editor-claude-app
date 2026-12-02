/* 07-export.js — build the output PDF from the model (structure kept), Export dialog, extract, split, export as. */
(()=>{"use strict"; const PE = window.PE; const {S, V, T, Tf, h, $, ic, clamp, toast, hexToRgb} = PE;
const L = () => window.PDFLib;
const rgb = (c) => Array.isArray(c) ? c : hexToRgb(c || '#000000');
/* reading frame of an axis-aligned user rect for a reading rotation r (0/90/180/270): origin = visual top-left,
   U = reading direction, D = down; W along U, H along D */
function frame(rect, r) {
  const [x0, y0, x1, y1] = rect; r = ((r || 0) % 360 + 360) % 360;
  if (r === 90) return {O: [x0, y0], U: [0, 1], D: [1, 0], W: y1 - y0, H: x1 - x0, ang: 90};
  if (r === 180) return {O: [x1, y0], U: [-1, 0], D: [0, 1], W: x1 - x0, H: y1 - y0, ang: 180};
  if (r === 270) return {O: [x1, y1], U: [0, -1], D: [-1, 0], W: y1 - y0, H: x1 - x0, ang: 270};
  return {O: [x0, y1], U: [1, 0], D: [0, -1], W: x1 - x0, H: y1 - y0, ang: 0};
}
const at = (f, u, v) => [f.O[0] + u * f.U[0] + v * f.D[0], f.O[1] + u * f.U[1] + v * f.D[1]];
async function loadLib(src, opts = {}) {
  const P = L();
  try {
    const o = {updateMetadata: false, parseSpeed: P.ParseSpeeds ? P.ParseSpeeds.Medium : undefined, throwOnInvalidObject: false};
    if (src.enc || src.password) o.password = src.password || '';
    const d = await P.PDFDocument.load(src.bytes, o);
    // Real-file test 2026-12-02: an encrypted file (qpdf corpus enc-XI-R6, UN SDG report: owner password, AES-256) loads
    // without its trailer /Info, so every export dropped Title/Author/CreationDate. Rebuild /Info from what pdf.js read.
    if ((src.enc || src.password) && !d.context.trailerInfo.Info && src.pdf) {
      try {
        const md = await src.pdf.getMetadata(); const inf = (md && md.info) || {}; const info = d.context.obj({}); let n = 0;
        for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']) {
          const v = inf[k]; if (v == null || v === '') continue;
          if (k === 'Trapped') { const t = typeof v === 'object' ? v.name : String(v); if (t) { info.set(P.PDFName.of('Trapped'), P.PDFName.of(t)); n++; } continue; }
          info.set(P.PDFName.of(k), /Date$/.test(k) ? P.PDFString.of(String(v)) : P.PDFHexString.fromText(String(v))); n++;
        }
        if (inf.Custom && typeof inf.Custom === 'object') for (const [k, v] of Object.entries(inf.Custom).slice(0, 100)) { if (typeof v === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(k)) { info.set(P.PDFName.of(k), P.PDFHexString.fromText(v)); n++; } }
        if (n) d.context.trailerInfo.Info = d.context.register(info);
      } catch (e) {}
    }
    return d;
  } catch (e) {
    const m = (e && e.message) || '';
    if (/password/i.test(m)) throw new Error(Tf(T('"{name}" could not be decrypted with the password you entered.', '无法用输入的密码解密"{name}"。'), {name: src.name}));
    if (/refers to itself|damaged|cycle/i.test(m)) throw new Error(Tf(T('"{name}" has a damaged page tree, so it cannot be rewritten. You can still view it and export pages as images or text.', '"{name}" 的页面树已损坏，无法重写。仍可查看，或把页面导出为图片或文字。'), {name: src.name}));
    throw new Error(Tf(T('"{name}" could not be read for export: {m}', '导出时无法读取"{name}"：{m}'), {name: src.name, m: m.slice(0, 200)}));
  }
}
PE.loadLib = loadLib;
const libCache = new Map();
PE.libDocFor = async (src) => { let d = libCache.get(src.id); if (!d) { d = await loadLib(src); libCache.set(src.id, d); } return d; };
const refId = (ref) => ref ? ref.objectNumber + 'R' + (ref.generationNumber ? ref.generationNumber : '') : '';
async function drawContent(doc, page, rec, fk, report) {
  const P = L();
  for (const o of rec.objs) {
    const op = (o.opacity == null ? 100 : o.opacity) / 100;
    if (o.t === 'whiteout') { const [x0, y0, x1, y1] = o.rect; page.drawRectangle({x: x0, y: y0, width: x1 - x0, height: y1 - y0, color: P.rgb(...rgb(o.color || '#ffffff')), borderWidth: 0}); }
    else if (o.t === 'edit' || o.t === 'text') {
      if (o.t === 'edit' && o.cover) { const [x0, y0, x1, y1] = o.cover; page.drawRectangle({x: x0, y: y0, width: x1 - x0, height: y1 - y0, color: P.rgb(...rgb(o.bg || '#ffffff')), borderWidth: 0}); }
      if (o.t === 'text' && o.bg) { const [x0, y0, x1, y1] = o.rect; page.drawRectangle({x: x0, y: y0, width: x1 - x0, height: y1 - y0, color: P.rgb(...rgb(o.bg)), borderWidth: 0, opacity: op}); }
      drawTextBox(page, fk, o, op);
    } else if (o.t === 'image' || o.t === 'sig') {
      const a = S.assets[o.asset]; if (!a) { report.warnings.push(T('An image was missing and was skipped.', '缺少一张图片，已跳过。')); continue; }
      const img = a.mime === 'image/png' ? await doc.embedPng(a.bytes) : await doc.embedJpg(a.bytes);
      const f = frame(o.rect, o.r); const p = at(f, 0, f.H);
      page.drawImage(img, {x: p[0], y: p[1], width: f.W, height: f.H, rotate: P.degrees(f.ang), opacity: op});
    }
  }
}
function drawTextBox(page, fk, o, op) {
  const s = +o.size || 12, lh = (+o.lh || 1.3) * s; const f = frame(o.rect, o.r);
  const style = {family: o.font || 'sans', bold: !!o.b, italic: !!o.i, charSpacing: +o.ls || 0};
  const lines = String(o.text || '').split('\n'); const color = rgb(o.color || '#000000');
  lines.forEach((ln, j) => {
    const base = j * lh + (lh - 1.117 * s) / 2 + 0.905 * s;
    const w = fk.width(ln, s, style);
    let u = 0; if (o.align === 'center') u = (f.W - w) / 2; else if (o.align === 'right') u = f.W - w;
    const p = at(f, u, base);
    if (ln) fk.draw(page, ln, Object.assign({x: p[0], y: p[1], size: s, color, opacity: op, rotate: f.ang}, style));
    const deco = (dy) => { const a = at(f, u, base + dy), b = at(f, u + w, base + dy); page.drawLine({start: {x: a[0], y: a[1]}, end: {x: b[0], y: b[1]}, thickness: Math.max(0.5, s / 16), color: L().rgb(...color), opacity: op}); };
    if (o.u && ln) deco(s * 0.12); if (o.s && ln) deco(-s * 0.3);
  });
}
function annotItems(rec, mapPage) {
  const out = [];
  for (const o of rec.objs) {
    const color = rgb(o.color); const opacity = (o.opacity == null ? 100 : o.opacity) / 100;
    if (o.t === 'hl' || o.t === 'ul' || o.t === 'st') out.push({type: {hl: 'highlight', ul: 'underline', st: 'strikeout'}[o.t], quads: o.quads, color, opacity: o.t === 'hl' ? Math.min(1, opacity) : opacity});
    else if (o.t === 'pen') out.push({type: 'ink', paths: o.paths.filter(p => p.length >= 2), color, width: +o.width || 2, opacity});
    else if (o.t === 'hlpen') out.push({type: 'ink', highlighter: true, paths: o.paths.filter(p => p.length >= 2), color, width: +o.width || 12, opacity});
    else if (o.t === 'rect' || o.t === 'ellipse') out.push({type: o.t === 'rect' ? 'square' : 'circle', rect: o.rect, color, fill: o.fill ? rgb(o.fillColor) : null, width: +o.width || 0, opacity});
    else if (o.t === 'line' || o.t === 'arrow') out.push({type: 'line', p1: o.p1, p2: o.p2, arrowEnd: o.t === 'arrow', color, width: +o.width || 2, opacity});
    else if (o.t === 'note') out.push({type: 'note', at: o.at, contents: o.text || '', color: rgb(o.color || '#ffd84d')});
    else if (o.t === 'stamp') out.push({type: 'stamp', rect: o.rect, label: o.label || 'APPROVED', color, opacity});
    else if (o.t === 'freetext') out.push({type: 'freetext', rect: o.rect, text: o.text || '', size: +o.size || 12, color, family: o.font || 'sans'});
    else if (o.t === 'link') { if (o.page) { const k = mapPage(o.page - 1); if (k >= 0) out.push({type: 'link', rect: o.rect, pageIndex: k}); } else if (o.uri && PE.safeUrl(o.uri)) out.push({type: 'link', rect: o.rect, uri: PE.safeUrl(o.uri)}); }
  }
  return out.filter(it => !(it.type === 'ink' && !it.paths.length));
}
/* build the output. opts: {pages:[model indices] (default all), flattenForms, flattenAnnots, scrub, compress:'none'|preset, protect:bool (default true), onProgress, signal}
   returns {bytes, report} */
async function buildPdf(opts = {}) {
  const P = L(); const report = {warnings: []}; const prog = opts.onProgress || (() => {}); const sig = opts.signal;
  const chk = () => { if (sig && sig.aborted) throw new Error('Cancelled.'); };
  const idxs = opts.pages || S.pages.map((_, i) => i); const recs = idxs.map(i => S.pages[i]).filter(Boolean);
  if (!recs.length) throw new Error(T('There are no pages to export.', '没有可导出的页面。'));
  prog(0.02, T('Reading the document…', '正在读取文档…'));
  // documents
  const used = []; for (const r of recs) if (!r.blank && !used.includes(r.s)) used.push(r.s);
  const docs = []; const fileNames = [];
  for (const sid of used) { chk(); const src = PE.srcById(sid); docs.push(await loadLib(src)); fileNames.push(src.name); }
  let doc = docs[0];
  if (!doc) { doc = await P.PDFDocument.create({updateMetadata: false}); docs.push(doc); fileNames.push(S.doc ? S.doc.name : 'document.pdf'); }
  const dIdx = (sid) => Math.max(0, used.indexOf(sid));
  prog(0.15, T('Arranging pages…', '正在排列页面…'));
  const recipe = {pages: recs.map(r => r.blank ? {blank: r.blank, rotate: r.rot || 0, crop: r.crop || null} : {src: {doc: dIdx(r.s), index: r.i}, rotate: r.rot == null ? undefined : r.rot, crop: r.crop || null})};
  const br = await PE.struct.build(doc, recipe, {docs, fileNames, importOutlines: true, outlineMode: opts.pages ? 'drop' : 'retarget', signal: sig, onProgress: (f) => prog(0.15 + f * 0.2)});
  report.warnings.push(...((br && br.report && br.report.warnings) || []));
  const fk = PE.fonts.attach(doc);
  const mapPage = (modelIdx) => idxs.indexOf(modelIdx);
  const pages = doc.getPages();
  for (let k = 0; k < recs.length; k++) {
    chk(); const rec = recs[k]; const page = pages[k]; if (!page) continue;
    if (k % 5 === 0) { prog(0.35 + 0.35 * k / recs.length, Tf(T('Page {n} of {total}…', '第 {n} 页，共 {total} 页…'), {n: k + 1, total: recs.length})); await PE.yieldUI(); }
    // existing annotations the user deleted
    if (rec.delAnn && rec.delAnn.length) { const ids = new Set(rec.delAnn); const n = PE.annots.remove(doc, k, (a) => ids.has(refId(a.ref))); if (n < ids.size) report.warnings.push(Tf(T('Page {n}: {m} deleted annotations could not be matched in the copied page.', '第 {n} 页：{m} 个已删除的注释在复制的页面中无法匹配。'), {n: k + 1, m: ids.size - n})); }
    // erase original text of edited lines (text only)
    const erase = rec.objs.filter(o => o.t === 'edit' && o.erase && o.cover).map(o => o.cover);
    if (erase.length) { const r = await PE.redact.apply(doc, k, erase, {fill: null, removeImages: 'none', removeVectors: 'none', annotations: false, overlapThreshold: 0.5}); report.erased = (report.erased || 0) + r.glyphsRemoved; }
    // true redaction
    const red = rec.objs.filter(o => o.t === 'redact').map(o => o.rect);
    if (red.length) { const r = await PE.redact.apply(doc, k, red, {fill: rgb((PE.toolCfg.redact || {}).fill || '#000000'), removeImages: 'pixels', removeVectors: 'inside', annotations: true});
      report.redacted = (report.redacted || 0) + r.glyphsRemoved; report.redactedImages = (report.redactedImages || 0) + r.imagesEdited + r.imagesRemoved; report.warnings.push(...r.warnings.map(w => Tf(T('Page {n}: ', '第 {n} 页：'), {n: k + 1}) + (window.__tr ? window.__tr(w) : w))); }
    await drawContent(doc, page, rec, fk, report);
    const items = annotItems(rec, mapPage); if (items.length) PE.annots.add(doc, k, items);
    // OCR text layer: invisible real text under the scan
    if (rec.ocr && rec.ocr.lines && rec.ocr.lines.length) {
      for (const ln of rec.ocr.lines) {
        // QA r2: lay the line out in its reading frame. On a /Rotate 90/270 page the recognised line is tall and thin in
        // user space; drawing it unrotated made the font huge and pushed the text off the page (nothing extractable).
        const f = frame(ln.rect, ln.r != null ? ln.r : PE.pageGeom(rec).rot); const hgt = Math.max(2, f.H); const base = hgt * 0.85; const w = fk.width(ln.text, base, {family: 'sans'});
        // invisible text sized so the line spans the recognised box (no extra character spacing: extraction tools keep words intact)
        const size = clamp(w > 0 ? base * f.W / w : base, base * 0.3, base * 1.6); const p = at(f, 0, hgt * 0.8);
        fk.draw(page, ln.text, {x: p[0], y: p[1], size, family: 'sans', renderMode: 3, rotate: f.ang}); }
    }
  }
  chk();
  prog(0.72, T('Forms…', '表单…'));
  // forms: values and new fields
  const vals = {}; for (const k in S.fields) vals[k] = S.fields[k];
  if (Object.keys(vals).length) { try { const r = PE.forms.fill(doc, vals); report.warnings.push(...(r.report.warnings || [])); } catch (e) { report.warnings.push(T('Form values: ', '表单值：') + e.message); } }
  recs.forEach((rec, k) => { for (const o of rec.objs) if (o.t === 'field') { try { PE.forms.create(doc, k, {type: o.ftype, name: o.name, rect: o.rect, options: o.ftype === 'dropdown' ? o.options : o.ftype === 'radio' ? [o.options[0] || 'A'] : undefined, group: o.ftype === 'radio' ? o.name : undefined}); } catch (e) { report.warnings.push(e.message); } } });
  if (opts.flattenForms) { try { PE.forms.flatten(doc); } catch (e) { report.warnings.push(e.message); } }
  if (opts.flattenAnnots) { try { PE.annots.flatten(doc); } catch (e) { report.warnings.push(e.message); } }
  // Real-file test 2026-12-02: hybrid AcroForm + XFA forms (every IRS form) kept their /XFA packet, which holds the whole
  // form text and data a second time: a redacted word stayed readable in it, and Acrobat shows the XFA data instead of
  // the values filled here. Drop the packet when the AcroForm has its own fields (pages and fields stay as they are),
  // and on a pure XFA form when it has redactions (the packet would carry the removed content).
  try {
    const af = doc.context.lookup(doc.catalog.get(P.PDFName.of('AcroForm')));
    if (af instanceof P.PDFDict && af.has(P.PDFName.of('XFA'))) {
      const fl = doc.context.lookup(af.get(P.PDFName.of('Fields'))); const hasFields = fl instanceof P.PDFArray && fl.size() > 0;
      const redacts = recs.some(r => r.objs.some(o => o.t === 'redact'));
      if (hasFields || redacts) { af.delete(P.PDFName.of('XFA')); report.xfaRemoved = true;
        if (!hasFields) report.warnings.push(T('This XFA form\'s data packet was removed because the document has redactions; the file keeps only its placeholder pages.', '由于文档有密文处理，已删除此 XFA 表单的数据包；文件只保留占位页面。')); }
    }
  } catch (e) {}
  // decorations
  if (S.decor) { prog(0.76, T('Header, footer, watermark…', '页眉页脚、水印…')); const d = JSON.parse(JSON.stringify(S.decor)); delete d.pages;
    for (const k of ['pageNumbers', 'header', 'footer', 'bates', 'watermark', 'border', 'background']) if (d[k] && d[k].color) d[k].color = rgb(d[k].color);
    if (d.watermark) d.watermark.opacity = (d.watermark.opacity == null ? 15 : d.watermark.opacity) / 100;
    const pagesSel = S.decor.pages && S.decor.pages !== 'all' ? S.decor.pages.map(mapPage).filter(i => i >= 0) : 'all';
    await PE.decor.apply(doc, Object.assign(d, {pages: pagesSel, fileName: S.doc ? S.doc.name : '', now: new Date(), signal: sig})); }
  // outline written by the user / Claude
  if (S.outline) { const conv = (items) => items.map(it => ({title: String(it.title || '').slice(0, 300), pageIndex: mapPage(it.pageIndex), open: true, children: conv(it.children || [])})).filter(it => it.pageIndex >= 0 || it.children.length); PE.struct.outline.write(doc, conv(S.outline)); }
  // metadata
  if (S.meta) { const m = Object.assign({}, S.meta); PE.meta.write(doc, m); }
  try { PE.meta.write(doc, {modDate: new Date()}); } catch (e) {}
  try { if (PE.meta.dropPdfA(doc)) report.warnings.push(T('The original file was marked as PDF/A (archival). The edited copy is no longer marked as PDF/A, because the changes are not checked against that standard.', '原文件标记为 PDF/A（归档格式）。编辑后的副本不再标记为 PDF/A，因为修改内容未按该标准校验。')); } catch (e) {}
  if (opts.scrub) { prog(0.8, T('Removing metadata…', '正在删除元数据…')); const r = PE.redact.scrubDocument(doc, {info: true, xmp: true, attachments: true, javascript: true, thumbnails: true, pieceInfo: true}); report.scrub = r; }
  if (opts.compress && opts.compress !== 'none') { prog(0.82, T('Compressing images…', '正在压缩图片…')); const r = await PE.compress.run(doc, {preset: opts.compress, inputBytes: opts.inputBytes, signal: sig, onProgress: (f, l) => prog(0.82 + f * 0.1, l)}); report.compress = r; }
  chk();
  // QA r1: drop every object the new file no longer reaches (objects freed by an incremental update of the source, old
  // revisions, stale object streams). pdf-lib parses them all and would write them back, carrying deleted content along.
  try { report.orphansDeleted = PE.cs._.gc(doc, 'all'); } catch (e) { report.warnings.push(T('Unused objects could not be removed: ', '无法删除未使用的对象：') + e.message); }
  const protect = opts.protect !== false && S.protect;
  if (protect) { const r = PE.crypto.protect(doc, S.protect); report.protect = r; } else { try { PE.crypto.unprotect(doc); } catch (e) {} }
  prog(0.93, T('Writing the file…', '正在写入文件…'));
  const bytes = await doc.save({useObjectStreams: true, objectsPerTick: 300, updateFieldAppearances: false});
  prog(1, '');
  return {bytes, report};
}
PE.buildPdf = buildPdf;
const baseName = () => PE.safeName(S.doc ? S.doc.name : 'document');
function parseRanges(s, n) {
  const out = []; const parts = String(s || '').split(/[,，;\s]+/).filter(Boolean);
  for (const p of parts) {
    if (/^(odd|奇数|奇数页)$/i.test(p)) { for (let k = 0; k < n; k += 2) out.push(k); continue; }
    if (/^(even|偶数|偶数页)$/i.test(p)) { for (let k = 1; k < n; k += 2) out.push(k); continue; }
    const m = /^(\d+)?\s*[-–~]\s*(\d+)?$/.exec(p);
    if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; if (a < 1 || b > n || a > b) throw new Error(Tf(T('"{p}" is not a valid page range (1–{n}).', '"{p}" 不是有效的页码范围（1–{n}）。'), {p, n})); for (let k = a; k <= b; k++) out.push(k - 1); }
    else if (/^\d+$/.test(p)) { const a = +p; if (a < 1 || a > n) throw new Error(Tf(T('Page {p} does not exist (1–{n}).', '第 {p} 页不存在（1–{n}）。'), {p, n})); out.push(a - 1); }
    else throw new Error(Tf(T('"{p}" is not a page number or range.', '"{p}" 不是页码或页码范围。'), {p}));
  }
  if (!out.length) throw new Error(T('Enter pages, for example 1-3, 5', '请输入页码，例如 1-3, 5'));
  return out;
}
PE.parseRanges = parseRanges;
function parseRangeGroups(s, n) { return String(s || '').split(/[,，;]+/).map(x => x.trim()).filter(Boolean).map(g => parseRanges(g, n)); }
async function withBusy(label, fn) {
  const b = PE.busy(label, true);
  try { return await fn(b); } finally { PE.endBusy(); }
}
PE.withBusy = withBusy;
async function finishExport(bytes, name, report) {
  const ok = await PE.saveFile(name, bytes, 'application/pdf');
  if (ok) {
    S.lastExport = {bytes, name}; S.dirty = false; S.exportCount++; PE.saveSession(); PE.updateStatus();
    let msg = Tf(T('Saved {name} ({size}).', '已保存 {name}（{size}）。'), {name, size: PE.fmtBytes(bytes.length)});
    if (report && report.redacted) msg += ' ' + Tf(T('{n} characters removed by redaction.', '密文删除了 {n} 个字符。'), {n: report.redacted});
    toast(msg);
    if (report && report.warnings && report.warnings.length) showWarnings(report.warnings);
    // QA r2: the export holds the applied redactions; the browser's recovery copy still holds the original. Delete it
    // now (and keep none for this document) unless the user asks to keep one.
    if (PE.hasRedaction() && !S.doc.noRecovery) { await PE.dropRecovery();
      toast(T('The recovery copy with the unredacted original was deleted from this browser.', '已从本浏览器删除包含未密文原文的恢复副本。'), {ms: 12000, action: {label: T('Keep a recovery copy', '保留恢复副本'), run: () => PE.keepRecovery()}}); }
  }
  return ok;
}
function showWarnings(ws) {
  const uniq = [...new Set(ws)].slice(0, 30).map(w => window.__tr ? window.__tr(String(w)) : String(w));
  PE.dialog({title: T('Exported with notes', '已导出（附说明）'), body: h('div', null, h('p', {style: {marginTop: 0}}, T('The file was saved. Please check these points:', '文件已保存。请留意以下几点：')), h('ul', null, uniq.map(w => h('li', null, w)))), buttons: [{label: T('OK', '确定'), primary: true}]});
}
// ---- export dialog ---------------------------------------------------------------------------------------
function exportDialog(preset = {}) {
  if (!S.pages.length) return;
  const n = S.pages.length; const st = {mode: preset.mode || 'whole', pages: preset.pages || '', per: 2, scrubDefault: 0, splitBy: preset.splitBy || 'count', ranges: preset.ranges || '1-' + Math.max(1, Math.ceil(n / 2)) + ', ' + Math.min(n, Math.ceil(n / 2) + 1) + '-', sizeMB: 10, flattenForms: false, flattenAnnots: false, scrub: !!S.scrubOnExport, compress: 'none'};
  const hasForm = S.pages.some(p => p.objs.some(o => o.t === 'field')) || V.views.some(pv => pv && pv.anns && pv.anns.some(a => a.subtype === 'Widget')) || Object.keys(S.fields).length;
  const nred = S.pages.filter(p => p.objs.some(o => o.t === 'redact')).length;
  const body = h('div');
  const render = () => {
    body.textContent = '';
    const seg = h('div', {class: 'seg', style: {marginBottom: '12px'}});
    for (const [v, l] of [['whole', T('Whole document', '整个文档')], ['some', T('Some pages', '部分页面')], ['split', T('Split', '拆分')]]) seg.append(h('button', {class: st.mode === v ? 'on' : '', 'aria-pressed': String(st.mode === v), onclick: () => { st.mode = v; render(); }}, l));
    body.append(seg);
    if (st.mode === 'some') { const inp = h('input', {class: 'f', value: st.pages, placeholder: '1-3, 5', 'aria-label': T('Pages', '页面'), autofocus: true}); inp.oninput = () => { st.pages = inp.value; }; body.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '10px'}}, Tf(T('Pages (1–{n})', '页面（1–{n}）'), {n}), inp)); }
    if (st.mode === 'split') {
      const s2 = h('div', {class: 'seg', style: {marginBottom: '10px'}});
      for (const [v, l] of [['count', T('Every N pages', '每 N 页')], ['ranges', T('By ranges', '按范围')], ['bookmarks', T('By bookmarks', '按书签')], ['size', T('By file size', '按文件大小')]]) s2.append(h('button', {class: st.splitBy === v ? 'on' : '', onclick: () => { st.splitBy = v; render(); }}, l));
      body.append(s2);
      if (st.splitBy === 'count') { const inp = h('input', {class: 'f', type: 'number', min: 1, max: n, value: st.per, 'aria-label': T('Pages per file', '每个文件的页数')}); inp.oninput = () => { st.per = Math.max(1, parseInt(inp.value) || 1); }; body.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px'}}, T('Pages per file', '每个文件的页数'), inp)); }
      if (st.splitBy === 'ranges') { const inp = h('input', {class: 'f', value: st.ranges, 'aria-label': T('Ranges (one file each)', '范围（每个范围一个文件）')}); inp.oninput = () => { st.ranges = inp.value; }; body.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px'}}, T('Ranges (one file each), e.g. 1-2, 3-', '范围（每个范围一个文件），例如 1-2, 3-'), inp)); }
      if (st.splitBy === 'bookmarks') body.append(h('p', {class: 'note'}, T('One file per top-level bookmark. Each file keeps the bookmarks inside it.', '每个顶级书签一个文件，每个文件保留其中的书签。')));
      if (st.splitBy === 'size') { const inp = h('input', {class: 'f', type: 'number', min: 0.1, step: 0.1, value: st.sizeMB, 'aria-label': T('Largest file size (MB)', '单个文件最大（MB）')}); inp.oninput = () => { st.sizeMB = Math.max(0.05, parseFloat(inp.value) || 1); }; body.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px'}}, T('Largest file size (MB)', '单个文件最大（MB）'), inp), h('p', {class: 'note'}, T('A part can only be larger when a single page is bigger than the limit.', '只有单页本身超过上限时，某个部分才会超过它。'))); }
      body.append(h('p', {class: 'note'}, T('Several files are saved together in a ZIP.', '多个文件会一起保存为 ZIP。')));
    }
    const opt = (k, label) => { const c = h('input', {type: 'checkbox', checked: st[k] ? true : null}); c.onchange = () => { st[k] = c.checked; }; return h('label', {class: 'chk'}, c, label); };
    if (hasForm) body.append(opt('flattenForms', T('Flatten form fields (the values become part of the page)', '拼合表单域（填写值成为页面的一部分）')));
    body.append(opt('flattenAnnots', T('Flatten annotations (comments and drawings become page content)', '拼合注释（批注和绘图变成页面内容）')));
    body.append(opt('scrub', T('Remove metadata, attachments and scripts', '删除元数据、附件和脚本')));
    const cs = h('select', {class: 'f', 'aria-label': T('Reduce file size', '减小文件大小')});
    for (const [v, l] of [['none', T('Do not compress', '不压缩')], ['lossless', T('Lossless (structure only)', '无损（仅结构）')], ['high', T('High quality (200 dpi)', '高质量（200 dpi）')], ['balanced', T('Balanced (144 dpi)', '平衡（144 dpi）')], ['small', T('Smallest (96 dpi)', '最小（96 dpi）')]]) cs.append(h('option', {value: v, selected: st.compress === v ? true : null}, l));
    cs.onchange = () => { st.compress = cs.value; };
    body.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', margin: '8px 0'}}, T('Reduce file size', '减小文件大小'), cs));
    if (S.protect) body.append(h('div', {class: 'warnbox'}, h('span', {html: ic('lock')}), h('span', null, Tf(T('The file will be protected with {alg}{pw}.', '文件将使用 {alg}{pw} 保护。'), {alg: S.protect.algorithm || 'AES-256', pw: S.protect.userPassword ? T(' and an open password', '并设置打开密码') : ''}), ' ', h('button', {class: 'link', onclick: () => PE.protectDialog()}, T('Change…', '更改…')))));
    else if (S.sources.some(s => s.password || s.enc)) body.append(h('div', {class: 'warnbox'}, h('span', {html: ic('info')}), h('span', null, T('The original file was password-protected. The export is not protected unless you set a password (File > Protect).', '原文件有密码保护。除非设置密码（文件 > 保护），导出的文件不受保护。'), ' ', h('button', {class: 'link', onclick: () => PE.protectDialog()}, T('Protect…', '保护…')))));
    if (S.sources.some(s => s.signed)) body.append(h('div', {class: 'warnbox'}, h('span', {html: ic('warn')}), h('span', null, T('This document is digitally signed. The exported copy is a new file and its signature will show as invalid.', '本文档带有数字签名。导出的副本是新文件，其中的签名将显示为无效。'))));
    if (nred) body.append(h('div', {class: 'warnbox'}, h('span', {html: ic('warn')}), h('span', null, Tf(T('{n} pages have redactions. The text, image pixels and links under the boxes are removed for good; the rest of those pages stays real text.', '{n} 页有密文。框下的文字、图片像素和链接会被彻底删除；页面其余部分仍是真实文字。'), {n: nred}))));
    body.append(h('p', {class: 'note'}, T('Built on this computer; nothing is uploaded.', '在本机生成，不上传任何内容。')));
  };
  render();
  PE.dialog({title: T('Export PDF', '导出 PDF'), body, enterKey: 'go', focusPrimary: !preset.mode, buttons: [{label: T('Cancel', '取消')}, {label: T('Download PDF', '下载 PDF'), key: 'go', primary: true, run: async () => {
    const o = {flattenForms: st.flattenForms, flattenAnnots: st.flattenAnnots, scrub: st.scrub, compress: st.compress, inputBytes: S.sources.reduce((a, s) => a + s.size, 0)};
    if (st.mode === 'whole') { await withBusy(T('Building the PDF…', '正在生成 PDF…'), async (b) => { const r = await buildPdf(Object.assign(o, {onProgress: b.progress, signal: b.signal})); await finishExport(r.bytes, baseName() + '-edited.pdf', r.report); }); }
    else if (st.mode === 'some') { const pages = parseRanges(st.pages, n); await withBusy(T('Building the PDF…', '正在生成 PDF…'), async (b) => { const r = await buildPdf(Object.assign(o, {pages, onProgress: b.progress, signal: b.signal})); await finishExport(r.bytes, baseName() + '-pages-' + rangeLabel(pages) + '.pdf', r.report); }); }
    else await splitExport(st, o);
  }}]});
}
PE.exportDialog = exportDialog; PE.exportDialogSplit = (r) => exportDialog({mode: 'split', splitBy: 'ranges', ranges: r});
function rangeLabel(pages) { const s = [...new Set(pages)].sort((a, b) => a - b).map(x => x + 1); const out = []; for (let i = 0; i < s.length; i++) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(j > i ? s[i] + '-' + s[j] : String(s[i])); i = j; } return out.join('_').slice(0, 60); }
async function splitExport(st, o) {
  const n = S.pages.length;
  await withBusy(T('Splitting…', '正在拆分…'), async (b) => {
    const full = await buildPdf(Object.assign({}, o, {protect: false, onProgress: (f, l) => b.progress(f * 0.5, l), signal: b.signal}));
    let groups;
    if (st.splitBy === 'count') { groups = []; for (let i = 0; i < n; i += st.per) groups.push([...Array(Math.min(st.per, n - i)).keys()].map(k => k + i)); }
    else if (st.splitBy === 'ranges') groups = parseRangeGroups(st.ranges, n);
    else if (st.splitBy === 'bookmarks') {
      const d = await L().PDFDocument.load(full.bytes, {updateMetadata: false}); const ol = PE.struct.outline.read(d).filter(x => x.pageIndex >= 0);
      if (!ol.length) throw new Error(T('This document has no bookmarks to split by.', '本文档没有可用于拆分的书签。'));
      const starts = [...new Set(ol.map(x => x.pageIndex))].sort((a, b) => a - b); if (starts[0] !== 0) starts.unshift(0);
      groups = starts.map((s, k) => { const e = k + 1 < starts.length ? starts[k + 1] : n; return [...Array(e - s).keys()].map(x => x + s); });
      var names = starts.map(s => { const it = ol.find(x => x.pageIndex === s); return it ? PE.safeName(it.title).slice(0, 40) : 'part'; });
    } else if (st.splitBy === 'size') {
      const lim = st.sizeMB * 1048576; let k = Math.max(1, Math.ceil(full.bytes.length / lim)); groups = [];
      const per = Math.ceil(n / k); for (let i = 0; i < n; i += per) groups.push([...Array(Math.min(per, n - i)).keys()].map(x => x + i));
      for (let round = 0; round < 8; round++) {
        const parts = await PE.struct.split(full.bytes, groups, {}); let changed = false; const ng = [];
        parts.forEach((p, i) => { if (p.length > lim && groups[i].length > 1) { const m = Math.ceil(groups[i].length / 2); ng.push(groups[i].slice(0, m), groups[i].slice(m)); changed = true; } else ng.push(groups[i]); });
        groups = ng; if (!changed) break; b.progress(0.5 + round * 0.04, T('Fitting parts under the size limit…', '正在让各部分符合大小限制…'));
      }
    }
    b.progress(0.8, T('Writing parts…', '正在写入各部分…'));
    let parts = await PE.struct.split(full.bytes, groups, {});
    if (S.protect) { const out = []; for (const p of parts) { const d = await L().PDFDocument.load(p, {updateMetadata: false}); PE.crypto.protect(d, S.protect); out.push(await d.save({useObjectStreams: true})); } parts = out; }
    if (parts.length === 1) { await finishExport(parts[0], baseName() + '-part-1.pdf', full.report); return; }
    const zip = new JSZip(); parts.forEach((p, i) => zip.file(`${baseName()}-${i + 1}${names ? '-' + names[i] : '-p' + rangeLabel(groups[i])}.pdf`, p));
    const z = await zip.generateAsync({type: 'uint8array', compression: 'STORE'});
    const ok = await PE.saveFile(baseName() + '-split.zip', z, 'application/zip');
    if (ok) { toast(Tf(T('Saved {n} PDFs in a ZIP.', '已将 {n} 个 PDF 保存为 ZIP。'), {n: parts.length})); S.dirty = false; PE.updateStatus(); }
  });
}
PE.exportPages = async (idx) => {
  if (!idx || !idx.length) return;
  await withBusy(T('Extracting pages…', '正在提取页面…'), async (b) => { const r = await buildPdf({pages: [...idx].sort((a, c) => a - c), onProgress: b.progress, signal: b.signal}); await finishExport(r.bytes, baseName() + '-pages-' + rangeLabel(idx) + '.pdf', r.report); });
};
PE.quickExport = async () => { await withBusy(T('Building the PDF…', '正在生成 PDF…'), async (b) => { const r = await buildPdf({onProgress: b.progress, signal: b.signal}); await finishExport(r.bytes, baseName() + '-edited.pdf', r.report); }); };
/* pdf.js document of the CURRENT edited state (used by Export as … and Claude) */
PE.currentPdfjs = async (b) => {
  const r = await buildPdf({protect: false, onProgress: b ? (f, l) => b.progress(f * 0.6, l) : null, signal: b && b.signal});
  const {pdf} = await PE.loadPdfjs(r.bytes, 'export.pdf'); return {pdf, bytes: r.bytes};
};
// ---- export as -----------------------------------------------------------------------------------------
PE.exportAs = (kind) => {
  if (!S.pages.length) return;
  const n = S.pages.length; const st = {format: kind === 'images' ? 'png' : kind, dpi: 150, quality: 90, pages: '', breaks: true};
  const body = h('div');
  const render = () => {
    body.textContent = '';
    if (kind === 'images') {
      const seg = h('div', {class: 'seg', style: {marginBottom: '10px'}}); for (const [v, l] of [['png', T('PNG (lossless)', 'PNG（无损）')], ['jpeg', T('JPEG (smaller)', 'JPEG（更小）')], ['webp', 'WebP']]) seg.append(h('button', {class: st.format === v ? 'on' : '', onclick: () => { st.format = v; render(); }}, l));
      const dpi = h('select', {class: 'f', 'aria-label': T('Resolution', '分辨率')}); for (const d of [72, 96, 150, 200, 300]) dpi.append(h('option', {value: d, selected: d === st.dpi ? true : null}, d + ' DPI')); dpi.onchange = () => { st.dpi = +dpi.value; };
      body.append(seg, h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}}, T('Resolution', '分辨率'), dpi));
      if (st.format !== 'png') { const q = h('input', {type: 'range', min: 30, max: 100, value: st.quality}); const out = h('span', {class: 'mono'}, st.quality); q.oninput = () => { st.quality = +q.value; out.textContent = q.value; }; body.append(h('div', {class: 'range', style: {marginBottom: '8px'}}, T('Quality', '质量'), q, out)); }
    }
    if (kind === 'text') { const c = h('input', {type: 'checkbox', checked: st.breaks ? true : null}); c.onchange = () => { st.breaks = c.checked; }; body.append(h('label', {class: 'chk'}, c, T('Mark page breaks', '标出分页'))); }
    if (kind === 'images' || kind === 'text') { const inp = h('input', {class: 'f', placeholder: Tf(T('All (1-{n})', '全部（1-{n}）'), {n}), value: st.pages, 'aria-label': T('Pages', '页面')}); inp.oninput = () => { st.pages = inp.value; }; body.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginTop: '8px'}}, T('Pages', '页面'), inp)); }
    const notes = {images: T('Each page becomes one image. Several pages download as a ZIP.', '每页一张图片。多页会打包成 ZIP 下载。'), text: T('Plain text in reading order. Scanned pages need OCR first (Tools > Recognize text).', '按阅读顺序的纯文本。扫描页需要先识别文字（工具 > 识别文字）。'),
      markdown: T('Headings, lists and paragraphs are detected from font sizes and layout.', '根据字号和版式识别标题、列表和段落。'), html: T('One section per page with headings and paragraphs.', '每页一个章节，包含标题和段落。'),
      docx: T('A basic Word document: headings, paragraphs, lists, bold and italic, a page break per PDF page. Layout, tables and images are not rebuilt.', '基础 Word 文档：标题、段落、列表、粗体和斜体，每个 PDF 页面一个分页。不重建版式、表格和图片。'), extract: T('Every image stored in the PDF, at its original resolution, in a ZIP.', 'PDF 中保存的所有图片，原始分辨率，打包成 ZIP。')};
    body.append(h('p', {class: 'note'}, notes[kind] || ''));
  };
  render();
  const titles = {images: T('Export as images', '导出为图片'), text: T('Export as text', '导出为文本'), markdown: T('Export as Markdown', '导出为 Markdown'), html: T('Export as HTML', '导出为 HTML'), docx: T('Export as Word (.docx)', '导出为 Word（.docx）'), extract: T('Extract embedded images', '提取内嵌图片')};
  const copyBtn = (kind === 'text' || kind === 'html') ? [{label: kind === 'html' ? T('Copy HTML', '复制 HTML') : T('Copy', '复制'), run: async () => {
    let txt = ''; await withBusy(T('Preparing…', '正在准备…'), async (b) => { const {pdf} = await PE.currentPdfjs(b); try { txt = kind === 'html' ? await PE.convertFrom.toHTML(pdf, {signal: b.signal}) : await PE.convertFrom.toText(pdf, {pageBreaks: st.breaks, signal: b.signal}); } finally { try { pdf.destroy(); } catch (e) {} } });
    try { await navigator.clipboard.writeText(txt); toast(T('Copied to the clipboard.', '已复制到剪贴板。')); } catch (e) { toast(T('Copying is not allowed here. Use Export instead.', '这里不允许复制，请改用导出。'), {err: true}); }
    return false; }}] : [];
  PE.dialog({title: titles[kind], body, buttons: [{label: T('Cancel', '取消')}, ...copyBtn, {label: T('Export', '导出'), primary: true, run: async () => {
    const pages = (kind === 'images' || kind === 'text') && st.pages.trim() ? parseRanges(st.pages, n) : null;
    await withBusy(titles[kind] + '…', async (b) => {
      const {pdf, bytes} = await PE.currentPdfjs(b); const sig = b.signal; const prog = (f, l) => b.progress(0.6 + f * 0.4, l);
      try {
        const name = baseName();
        if (kind === 'images') {
          const list = await PE.convertFrom.toImages(pdf, pages ? pages.map(x => x + 1) : null, {format: st.format, dpi: st.dpi, quality: st.quality / 100, onProgress: prog, signal: sig});
          const ext = st.format === 'jpeg' ? '.jpg' : '.' + st.format;
          if (list.length === 1) await PE.saveFile(name + '-page-1' + ext, list[0].blob, list[0].blob.type);
          else { const zip = new JSZip(); for (const it of list) zip.file(name + '-' + it.name.replace(/\.jpeg$/, '.jpg'), await it.blob.arrayBuffer()); await PE.saveFile(name + '-images.zip', await zip.generateAsync({type: 'uint8array', compression: 'STORE'}), 'application/zip'); }
        } else if (kind === 'text') { let txt = await PE.convertFrom.toText(pdf, {pageBreaks: st.breaks, onProgress: prog, signal: sig}); if (pages) { const parts = txt.split(/(?=--- Page \d+ ---)/); if (st.breaks) txt = parts.filter(p => { const m = /--- Page (\d+) ---/.exec(p); return m && pages.includes(+m[1] - 1); }).join(''); } await PE.saveFile(name + '.txt', txt, 'text/plain;charset=utf-8'); }
        else if (kind === 'markdown') await PE.saveFile(name + '.md', await PE.convertFrom.toMarkdown(pdf, {onProgress: prog, signal: sig}), 'text/markdown;charset=utf-8');
        else if (kind === 'html') await PE.saveFile(name + '.html', await PE.convertFrom.toHTML(pdf, {onProgress: prog, signal: sig}), 'text/html;charset=utf-8');
        else if (kind === 'docx') await PE.saveFile(name + '.docx', await PE.convertFrom.toDocx(pdf, {onProgress: prog, signal: sig}), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        else if (kind === 'extract') { const d = await L().PDFDocument.load(bytes, {updateMetadata: false}); const r = await PE.convertFrom.extractImages(d, {onProgress: prog, signal: sig}); if (!r.length) { toast(Tf(T('No images could be extracted ({n} skipped).', '没有可提取的图片（跳过 {n} 张）。'), {n: r.skipped || 0})); return; }
          const zip = new JSZip(); r.forEach(im => zip.file(im.name, im.bytes)); await PE.saveFile(name + '-images.zip', await zip.generateAsync({type: 'uint8array', compression: 'STORE'}), 'application/zip'); if (r.skipped) toast(Tf(T('{n} images use an encoding that could not be exported.', '{n} 张图片的编码无法导出。'), {n: r.skipped})); }
      } finally { try { pdf.destroy(); } catch (e) {} }
    });
  }}]});
};
PE.printInfo = () => PE.dialog({title: T('Print', '打印'), body: h('p', {style: {margin: 0}}, T('Printing is not available inside this app. Export the PDF, then open it in your PDF reader or browser and print from there.', '本应用内无法直接打印。请导出 PDF，然后在 PDF 阅读器或浏览器中打开并打印。')),
  buttons: [{label: T('Close', '关闭')}, {label: T('Export PDF', '导出 PDF'), primary: true, run: () => { setTimeout(() => exportDialog(), 0); }}]});
})();
