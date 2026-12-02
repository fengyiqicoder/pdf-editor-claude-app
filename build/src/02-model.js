/* 02-model.js — document model, sources (pdf.js), undo/redo, recovery copy, recent files. */
(()=>{"use strict"; const PE = window.PE; const {T, Tf, h, toast, IDB, LS, uid, sleep} = PE;
const PDFJS_VER = '3.11.174', CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@' + PDFJS_VER;
try { pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + '/legacy/build/pdf.worker.min.js'; } catch (e) {}
// CMaps: the Chinese and Japanese ones most often used by non-embedded fonts ship inside the app (PE.CMAPS, base64);
// others are not loaded (the app makes no network requests); text in such a font may not show, and a note says so.
class CMapFactory {
  constructor() {}
  async fetch({name}) {
    const b = PE.CMAPS && PE.CMAPS[name];
    if (b) { const bin = atob(b); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return {cMapData: u, compressionType: 1}; }
    PE.missingCMaps = (PE.missingCMaps || new Set()); PE.missingCMaps.add(name);
    throw new Error('CMap ' + name + ' is not available offline');
  }
}
const S = PE.S = {doc: null, sources: [], pages: [], fields: {}, newFields: [], meta: null, outline: null, decor: null, protect: null,
  assets: {}, cur: 0, sel: new Set(), pageSel: new Set(), dirty: false, savedAt: 0, recovery: LS.get('recovery', true), lastExport: null, exportCount: 0};
PE.histo = {stack: [], i: -1};
function snapshot() {
  return JSON.stringify({pages: S.pages, fields: S.fields, newFields: S.newFields, meta: S.meta, outline: S.outline, decor: S.decor, protect: S.protect, sourceNames: S.sources.map(s => s.name)});
}
function restore(js) {
  const o = JSON.parse(js);
  S.pages = o.pages; S.fields = o.fields || {}; S.newFields = o.newFields || []; S.meta = o.meta; S.outline = o.outline; S.decor = o.decor; S.protect = o.protect;
}
function resetHistory() { PE.histo = {stack: [{label: 'open', js: snapshot()}], i: 0}; }
/* commit(label): call after every user-level change. One call = one undo step. */
function commit(label, opts = {}) {
  const H = PE.histo; H.stack.length = H.i + 1;
  H.stack.push({label, js: snapshot()}); if (H.stack.length > 300) H.stack.shift(); H.i = H.stack.length - 1;
  S.dirty = true; PE.onChange && PE.onChange(opts); redactionNotice(); scheduleSave();
}
function undo() { const H = PE.histo; if (H.i <= 0) return false; const lab = H.stack[H.i].label; H.i--; restore(H.stack[H.i].js); S.sel.clear(); S.dirty = true; PE.onChange && PE.onChange({undo: true}); scheduleSave(); return lab; }
function redo() { const H = PE.histo; if (H.i >= H.stack.length - 1) return false; H.i++; restore(H.stack[H.i].js); S.sel.clear(); S.dirty = true; PE.onChange && PE.onChange({undo: true}); scheduleSave(); return H.stack[H.i].label; }
const canUndo = () => PE.histo.i > 0, canRedo = () => PE.histo.i < PE.histo.stack.length - 1;
// ---- pdf.js ------------------------------------------------------------------------------------------------
function sniff(bytes) {
  const n = Math.min(bytes.length, 1024); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(bytes[i]);
  if (s.indexOf('%PDF-') >= 0) return 'pdf';
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'png'; if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (s.startsWith('GIF8')) return 'gif'; if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp'; if (s.startsWith('BM')) return 'bmp';
  if (s.startsWith('PK')) return 'zip';
  return '';
}
function askPassword(name, wrong) {
  return new Promise((res) => {
    const inp = h('input', {class: 'f', type: 'password', autocomplete: 'off', 'aria-label': T('Password', '密码')});
    const showB = h('label', {class: 'chk'}, h('input', {type: 'checkbox', onchange: (e) => { inp.type = e.target.checked ? 'text' : 'password'; }}), T('Show password', '显示密码'));
    PE.dialog({title: T('Password required', '需要密码'), enterKey: 'open',
      body: h('div', null, h('p', {style: {marginTop: 0}}, Tf(T('"{name}" is protected. Enter its password to open it.', '"{name}" 受密码保护。请输入密码以打开。'), {name})),
        wrong ? h('div', {class: 'warnbox', role: 'alert'}, T('That password is not correct. Try again.', '密码不正确，请重试。')) : null, inp, showB),
      onClose: (v) => res(v),
      buttons: [{label: T('Cancel', '取消'), run: () => null}, {label: T('Open', '打开'), key: 'open', primary: true, run: () => inp.value}]});
  });
}
async function loadPdfjs(bytes, name, password) {
  await PE.ensureCore();
  let pw = password;
  for (let attempt = 0; attempt < 6; attempt++) {
    const task = pdfjsLib.getDocument({data: bytes.slice(), password: pw, isEvalSupported: false, useWorkerFetch: false, CMapReaderFactory: CMapFactory,
      cMapPacked: true, enableXfa: false, disableAutoFetch: true, disableStream: true, stopAtErrors: false, fontExtraProperties: true,
      standardFontDataUrl: CDN + '/standard_fonts/', maxImageSize: 80000000});
    try { const pdf = await task.promise; return {pdf, password: pw || ''}; }
    catch (e) {
      try { task.destroy(); } catch (x) {}
      if (e && e.name === 'PasswordException') {
        const wrong = e.code === 2;
        const p = await askPassword(name, wrong);
        if (p == null) throw new Error(T('The file was not opened: it needs a password.', '未打开文件：需要密码。'));
        pw = p; continue;
      }
      const m = (e && e.message) || '';
      if (e && e.name === 'InvalidPDFException') throw new Error(Tf(T('"{name}" is not a valid PDF or is damaged beyond repair.', '"{name}" 不是有效的 PDF，或已损坏到无法修复。'), {name}));
      if (/call stack|recursion/i.test(m)) throw new Error(Tf(T('"{name}" is damaged: its objects are nested too deeply to read safely.', '"{name}" 已损坏：对象嵌套太深，无法安全读取。'), {name}));
      throw new Error(Tf(T('"{name}" could not be opened: {m}', '无法打开"{name}"：{m}'), {name, m: m.slice(0, 200)}));
    }
  }
  throw new Error(T('Too many wrong passwords.', '密码错误次数过多。'));
}
/* add a PDF as a source; returns the source object. Does not touch pages. */
async function addSource(bytes, name, opts = {}) {
  const {pdf, password} = await loadPdfjs(bytes, name, opts.password);
  if (!pdf.numPages) { try { pdf.destroy(); } catch (e) {} throw new Error(Tf(T('"{name}" has no pages.', '"{name}" 没有任何页面。'), {name})); }
  const src = {id: opts.id || uid(), name, bytes, size: bytes.length, password, pdf, n: pdf.numPages, info: new Array(pdf.numPages), pageCache: new Map(), textCache: new Map(), annCache: new Map()};
  let p1; try { p1 = await pdf.getPage(1); } catch (e) { throw new Error(Tf(T('"{name}" could not be read: {m}', '无法读取"{name}"：{m}'), {name, m: (e.message || '').slice(0, 160)})); }
  const inf = pageInfo(p1); for (let i = 0; i < src.n; i++) src.info[i] = Object.assign({guess: i > 0}, inf);
  src.pageCache.set(0, p1); if (!PE.PageViewport) PE.PageViewport = p1.getViewport({scale: 1}).constructor;
  try { const enc = PE.crypto && PE.crypto.inspect(bytes); src.enc = enc && enc.encrypted ? enc : null; } catch (e) { src.enc = null; }
  // QA r2: a file that opens without a password but carries an owner password with restrictions used to open silently;
  // say what it restricts and that the edited copy is saved without these limits unless Protect is set.
  if (src.enc && !password && src.enc.permissions) {
    const P = src.enc.permissions; const lim = [];
    if (P.printing !== 'highResolution') lim.push(P.printing ? T('high-quality printing', '高质量打印') : T('printing', '打印'));
    if (!P.copying) lim.push(T('copying text', '复制文字')); if (!P.modifying) lim.push(T('editing', '编辑')); if (!P.annotating) lim.push(T('comments', '批注'));
    if (!P.fillingForms) lim.push(T('form filling', '填写表单')); if (!P.documentAssembly) lim.push(T('page changes', '页面调整'));
    if (lim.length) toast(Tf(T('"{name}" has an owner password that restricts {list}. Edited copies are saved without these restrictions unless you set them again in File > Protect.', '"{name}" 设有所有者密码，限制了{list}。除非在"文件 > 保护"中重新设置，编辑后保存的副本不带这些限制。'), {name, list: lim.join(T(', ', '、'))}),
      {ms: 15000, action: {label: T('Protect…', '保护…'), run: () => PE.protectDialog('restrict')}});
  }
  S.sources.push(src);
  fillInfo(src);
  detectSigned(src);
  detectXfa(src);
  return src;
}
/* Real-file test 2026-12-02: a dynamic XFA form (e.g. the Canadian IMM 1344 from the pdf.js corpus) opened silently and
   showed only the file's "Please wait..." placeholder page. pdf.js reports XFA without AcroForm fields in getMetadata. */
async function detectXfa(src) {
  try {
    const md = await src.pdf.getMetadata(); const inf = md && md.info; if (!inf || !inf.IsXFAPresent || inf.IsAcroFormPresent || src.dead) return;
    src.xfa = true;
    toast(Tf(T('"{name}" is an XFA form made for Adobe Acrobat or Reader. Its form pages cannot be shown or filled here; what you see is the placeholder page stored in the file.', '"{name}" 是为 Adobe Acrobat 或 Reader 制作的 XFA 表单，这里无法显示或填写它的表单页面；您看到的是文件中保存的占位页面。'), {name: src.name}), {ms: 15000});
  } catch (e) {}
}
/* QA r1: a digitally signed file must say that an edited export no longer carries a valid signature. pdf.js lists
   signature fields cheaply; only then pdf-lib checks whether one of them holds a signature value (/V). */
async function detectSigned(src) {
  try {
    const fo = await src.pdf.getFieldObjects(); if (!fo) return;
    const hasSigField = Object.values(fo).some(arr => Array.isArray(arr) && arr.some(f => f && f.type === 'signature'));
    if (!hasSigField || src.dead) return;
    const P = window.PDFLib; const d = await P.PDFDocument.load(src.bytes, {updateMetadata: false, throwOnInvalidObject: false, password: src.password || undefined});
    const ctx = d.context; const af = ctx.lookup(d.catalog.get(P.PDFName.of('AcroForm')));
    const fields = af instanceof P.PDFDict ? ctx.lookup(af.get(P.PDFName.of('Fields'))) : null; let n = 0;
    const st = fields instanceof P.PDFArray ? fields.asArray().slice(0, 5000) : []; let guard = 0;
    while (st.length && guard++ < 20000) { const f = ctx.lookup(st.pop()); if (!(f instanceof P.PDFDict)) continue;
      const ft = f.get(P.PDFName.of('FT')); const v = ctx.lookup(f.get(P.PDFName.of('V')));
      if (ft === P.PDFName.of('Sig') && v instanceof P.PDFDict && v.get(P.PDFName.of('ByteRange'))) n++;
      const kids = ctx.lookup(f.get(P.PDFName.of('Kids'))); if (kids instanceof P.PDFArray) st.push(...kids.asArray().slice(0, 5000)); }
    if (!n || src.dead) return;
    src.signed = n;
    PE.dialog({title: T('This PDF is digitally signed', '此 PDF 带有数字签名'), body: h('p', {style: {margin: 0}}, Tf(T('"{name}" has {n} digital signature(s). You can view it and export an edited copy, but the copy is a new file: its signature will no longer be valid. The original file stays signed and unchanged.', '"{name}" 带有 {n} 个数字签名。您可以查看它并导出编辑后的副本，但副本是一个新文件，其中的签名将不再有效。原文件保持签名且不会改变。'), {name: src.name, n})),
      buttons: [{label: T('OK', '确定'), primary: true}]});
  } catch (e) {}
}
function pageInfo(p) { const v = p.view; return {w: v[2] - v[0], h: v[3] - v[1], rot: ((p.rotate % 360) + 360) % 360, view: v.slice()}; }
async function fillInfo(src) {
  // page sizes in the background, a few at a time, so 500-page files open immediately
  for (let i = 1; i < src.n; i++) {
    if (src.dead) return;
    try { const p = await getPage(src, i); const ni = pageInfo(p); const o = src.info[i]; if (!o || o.w !== ni.w || o.h !== ni.h || o.rot !== ni.rot || o.view.join() !== ni.view.join()) src.geomChanged = true; src.info[i] = ni; } catch (e) { src.info[i] = Object.assign({}, src.info[0], {bad: true}); }
    if (i % 25 === 0) { PE.onInfo && PE.onInfo(src); await sleep(0); }
  }
  PE.onInfo && PE.onInfo(src);
}
async function getPage(src, i) {
  let p = src.pageCache.get(i); if (p) return p;
  p = await src.pdf.getPage(i + 1); src.pageCache.set(i, p);
  if (src.pageCache.size > 60) { const k = src.pageCache.keys().next().value; if (k !== 0) { const old = src.pageCache.get(k); src.pageCache.delete(k); try { old.cleanup(); } catch (e) {} } }
  return p;
}
const srcById = (id) => S.sources.find(s => s.id === id);
/* page record helpers */
function newPageRec(srcId, i, rot) { return {u: uid(), s: srcId, i, rot, crop: null, objs: [], red: [], delAnn: [], ocr: null}; }
function pageGeom(p) {
  // visual geometry of a page record: base w/h (unrotated view box), view box, absolute rotation
  if (p.blank) return {w: p.blank[0], h: p.blank[1], view: [0, 0, p.blank[0], p.blank[1]], rot: p.rot || 0, baseRot: 0};
  const src = srcById(p.s); const inf = src && src.info[p.i] || {w: 595, h: 842, view: [0, 0, 595, 842], rot: 0};
  return {w: inf.w, h: inf.h, view: inf.view, rot: p.rot == null ? inf.rot : p.rot, baseRot: inf.rot};
}
// ---- recovery copy ---------------------------------------------------------------------------------------
let saveTimer = 0, saving = false;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveSession, 1200); }
async function saveSession(force) {
  if (!S.doc || ((!S.recovery || S.doc.noRecovery) && !force)) return;
  if (saving) { scheduleSave(); return; }
  saving = true;
  try {
    for (const src of S.sources) if (!src.stored) { await IDB.put('blobs', 'src:' + src.id, src.bytes); src.stored = true; }
    for (const k in S.assets) if (!S.assets[k].stored) { await IDB.put('blobs', 'asset:' + k, {mime: S.assets[k].mime, bytes: S.assets[k].bytes, w: S.assets[k].w, h: S.assets[k].h}); S.assets[k].stored = true; }
    await IDB.put('sessions', S.doc.id, {id: S.doc.id, name: S.doc.name, updated: Date.now(), dirty: S.dirty, pages: S.pages.length,
      sources: S.sources.map(s => ({id: s.id, name: s.name, size: s.size, locked: !!s.password})), assets: Object.keys(S.assets), state: PE.histo.stack[PE.histo.i].js, edits: PE.histo.i});
    S.savedAt = Date.now(); S.storageOk = true;
  } catch (e) { S.storageOk = false; }
  finally { saving = false; PE.onSaved && PE.onSaved(); }
}
async function listSessions() { const all = await IDB.all('sessions'); return (all || []).filter(x => x && x.id).sort((a, b) => b.updated - a.updated); }
async function deleteSession(id) {
  const s = await IDB.get('sessions', id); if (!s) return;
  const others = (await listSessions()).filter(x => x.id !== id);
  const used = new Set(); for (const o of others) { (o.sources || []).forEach(x => used.add('src:' + x.id)); (o.assets || []).forEach(a => used.add('asset:' + a)); }
  for (const x of s.sources || []) if (!used.has('src:' + x.id)) await IDB.del('blobs', 'src:' + x.id);
  for (const a of s.assets || []) if (!used.has('asset:' + a)) await IDB.del('blobs', 'asset:' + a);
  await IDB.del('sessions', id);
  const rec = LS.get('recent', []).map(r => r.sid === id ? Object.assign({}, r, {sid: null}) : r); LS.set('recent', rec);
}
/* QA r2: redaction and the browser's recovery copy. The recovery copy keeps the ORIGINAL file (it is the restore
   point), so the text under redaction boxes stays in this browser until the copy is deleted. dropRecovery deletes this
   document's copy and stops saving one for it; keepRecovery turns it back on. */
async function dropRecovery() {
  if (!S.doc) return; S.doc.noRecovery = true; clearTimeout(saveTimer);
  try { await deleteSession(S.doc.id); } catch (e) {}
  for (const src of S.sources) src.stored = false; for (const k in S.assets) S.assets[k].stored = false;
  PE.updateStatus && PE.updateStatus();
}
async function keepRecovery() { if (!S.doc) return; S.doc.noRecovery = false; await saveSession(true); PE.updateStatus && PE.updateStatus(); }
const hasRedaction = () => S.pages.some(p => p.objs.some(o => o.t === 'redact'));
function redactionNotice() {
  if (!S.doc || S.doc.redactNoticed || !hasRedaction()) return;
  S.doc.redactNoticed = true;
  if (S.doc.noRecovery || !S.recovery) return;
  toast(T('Redaction boxes are applied when you export. Until you delete it, the recovery copy in this browser still holds the original text under the boxes. It is deleted automatically after you export.', '密文框会在导出时生效。在删除之前，本浏览器中的恢复副本仍保存着框下的原文。导出后会自动删除。'),
    {ms: 15000, action: {label: T('Delete recovery copy now', '立即删除恢复副本'), run: async () => { await dropRecovery(); toast(T('Recovery copy deleted. No recovery copy is kept for this document; turn it back on in the status bar.', '已删除恢复副本。本文档不再保留恢复副本，可在状态栏重新打开。')); }}});
}
async function pruneSessions() {
  const all = await listSessions(); const keep = 12;
  for (const s of all.slice(keep)) await deleteSession(s.id);
}
// ---- recent files ----------------------------------------------------------------------------------------
function addRecent(entry) {
  if (LS.get('rememberRecent', true) === false) return;
  let rec = LS.get('recent', []).filter(r => r && r.sid !== entry.sid && !(r.name === entry.name && r.size === entry.size));
  rec.unshift(entry); rec = rec.slice(0, 15); if (!LS.set('recent', rec)) { rec.forEach(r => { r.thumb = null; }); LS.set('recent', rec); }
}
Object.assign(PE, {commit, undo, redo, canUndo, canRedo, resetHistory, snapshot, restore, sniff, loadPdfjs, addSource, getPage, srcById, newPageRec, pageGeom, pageInfo,
  saveSession, scheduleSave, listSessions, deleteSession, pruneSessions, dropRecovery, keepRecovery, hasRedaction, addRecent, askPassword});
})();
