/* 10-shell.js — header, menus, toolbar row, status bar, start screen, opening files (picker, drop, paste, recent,
   recovery), keyboard shortcuts, tools launcher (⌘K), redact panel, installed-app window, boot. */
(()=>{"use strict"; const PE = window.PE; const {S, V, T, Tf, h, $, $$, ic, clamp, toast, LS, uid} = PE;
const K = PE.sc;
// ---- opening documents --------------------------------------------------------------------------------------
async function openFiles(files, opts = {}) {
  if (!files) { const inp = $('#fileAny'); inp.accept = opts.accept || ('.pdf,application/pdf,' + PE.CONV_ACCEPT); inp.multiple = true; inp.value = ''; inp.onchange = () => { const f = [...inp.files]; inp.onchange = null; if (f.length) openFiles(f, opts); }; inp.click(); return; }
  files = [...files].filter(f => f && f.size !== undefined); if (!files.length) return;
  if (S.pages.length && !opts.replace) {
    const add = await new Promise(res => PE.dialog({title: T('Open files', '打开文件'), body: h('p', {style: {margin: 0}}, T('Add these pages to the current document, or open them as a new document?', '把这些页面添加到当前文档，还是作为新文档打开？')), onClose: v => res(v),
      buttons: [{label: T('Cancel', '取消'), run: () => null}, {label: T('Add to this document', '添加到此文档'), run: () => 'add'}, {label: T('Open as new', '作为新文档打开'), primary: true, run: () => 'new'}]}));
    if (!add) return; if (add === 'add') { await PE.pageCmd.insertFromFiles(files); return; }
    if (!(await closeDoc(true))) return;
  }
  const b = PE.busy(T('Opening…', '正在打开…'));
  try {
    const recs = []; let first = null; S.sources.length = 0;
    for (const f of files) { try { const r = await PE.recordsFromFile(f, opts); recs.push(...r); if (!first) first = f.name; } catch (e) { PE.endBusy(); PE.reportError(e); } }
    if (!recs.length) { if (!S.pages.length) showStart(); return; }
    startDoc(files.length > 1 ? (first.replace(/\.[^.]+$/, '') + (files.length > 1 ? Tf(T(' and {n} more', ' 等 {n} 个'), {n: files.length - 1}) : '') + '.pdf') : (/\.pdf$/i.test(first) ? first : first.replace(/\.[^.]+$/, '') + '.pdf'), recs);
  } finally { PE.endBusy(); }
}
PE.openFiles = openFiles;
async function openBytes(bytes, name) {
  if (S.pages.length && !(await closeDoc(true))) return;
  try { const src = await PE.addSource(bytes, name); const recs = []; for (let i = 0; i < src.n; i++) recs.push(PE.newPageRec(src.id, i, null)); startDoc(name, recs); } catch (e) { PE.reportError(e); }
}
PE.openBytes = openBytes;
function startDoc(name, recs, restore) {
  S.doc = restore ? restore.doc : {id: uid(), name, created: Date.now()};
  S.pages = recs; S.fields = {}; S.newFields = []; S.meta = null; S.outline = null; S.decor = null; S.protect = null; S.cur = 0; S.sel.clear(); S.pageSel.clear(); S.dirty = false; S.lastExport = null; S.scrubOnExport = false;
  if (restore && restore.state) { PE.restore(restore.state); }
  PE.resetHistory(); if (restore) { S.dirty = true; }
  V.fit = 'width'; V.mode = LS.get('viewMode', 'continuous'); V.viewRot = 0; V.search = null;
  $('#start').hidden = true; $('#work').hidden = false; $('#work').style.display = 'flex';
  buildChrome(); PE.setTool('select'); PE.refreshPages({keepScroll: false}); updateTitle();
  const src0 = S.sources[0];
  if (src0) { PE.thumbDataUrl(S.pages[0], 120).then(th => PE.addRecent({name: S.doc.name, size: src0.size, opened: Date.now(), thumb: th, sid: S.doc.id})).catch(() => {}); }
  PE.saveSession(true).then(() => PE.pruneSessions());
  if (PE.missingCMaps && PE.missingCMaps.size) setTimeout(() => toast(T('Some text uses a non-embedded Asian font whose character map is not built in; that text may not show. It is still in the file.', '部分文字使用了未嵌入的亚洲字体，其字符映射未内置，可能无法显示。这些文字仍保存在文件中。')), 1500);
}
async function closeDoc(silent) {
  if (S.dirty && S.pages.length) {
    const ok = await PE.confirmDlg(T('Close document', '关闭文档'), (S.recovery && !(S.doc && S.doc.noRecovery) ? T('You have changes that are not exported. A recovery copy stays on this computer, and you can restore it from the start screen. Close anyway?', '有尚未导出的修改。恢复副本会保留在本机，可在开始页恢复。仍要关闭吗？') : T('You have changes that are not exported, and no recovery copy is kept for this document. They will be lost. Close anyway?', '有尚未导出的修改，且本文档不保留恢复副本，关闭后修改将丢失。仍要关闭吗？')), T('Close', '关闭'));
    if (!ok) return false;
  }
  if (!S.dirty && S.doc) { try { const s = await PE.IDB.get('sessions', S.doc.id); if (s) { s.dirty = false; await PE.IDB.put('sessions', S.doc.id, s); } } catch (e) {} }
  for (const src of S.sources) { src.dead = true; try { src.pdf.destroy(); } catch (e) {} }
  S.sources.length = 0; S.pages = []; S.doc = null; S.assets = {}; PE.histo = {stack: [], i: -1}; if (PE.closeOrg && PE.orgOpen) { PE.orgOpen = false; $('#org').hidden = true; $('#main').hidden = false; $('#bar2').hidden = false; }
  $('#ai').hidden = true; $('#ai').textContent = '';
  if (!silent) showStart(); return true;
}
PE.closeDoc = closeDoc;
async function restoreSession(id) {
  const s = await PE.IDB.get('sessions', id); if (!s) { toast(T('This recovery copy is gone.', '此恢复副本已不存在。'), {err: true}); return; }
  if (S.pages.length && !(await closeDoc(true))) return;
  const b = PE.busy(T('Restoring…', '正在恢复…'));
  try {
    S.sources.length = 0; S.assets = {};
    for (const x of s.sources || []) { const bytes = await PE.IDB.get('blobs', 'src:' + x.id); if (!bytes) throw new Error(Tf(T('The saved copy of "{name}" is missing.', '"{name}" 的保存副本丢失。'), {name: x.name})); PE.endBusy(); const src = await PE.addSource(bytes, x.name, {id: x.id}); src.stored = true; }
    for (const a of s.assets || []) { const v = await PE.IDB.get('blobs', 'asset:' + a); if (v) S.assets[a] = Object.assign({}, v, {stored: true}); }
    startDoc(s.name, [], {doc: {id: s.id, name: s.name}, state: s.state});
    toast(Tf(T('Restored "{name}".', '已恢复"{name}"。'), {name: s.name}));
  } catch (e) { PE.reportError(e); showStart(); } finally { PE.endBusy(); }
}
// ---- start screen -----------------------------------------------------------------------------------------------
async function showStart() {
  $('#work').hidden = true; $('#work').style.display = ''; const st = $('#start'); st.hidden = false; st.textContent = ''; updateTitle();
  const drop = h('div', {class: 'drop', id: 'dropcard'}, h('div', {class: 'tile', html: ic('upload')}), h('h2', null, T('Drop a PDF to edit', '拖入 PDF 开始编辑')),
    h('p', null, T('Several PDFs are merged into one document. Images, Word, Excel, PowerPoint, Markdown, HTML and text become PDF pages. Files never leave this device.', '多个 PDF 会合并成一个文档。图片、Word、Excel、PowerPoint、Markdown、HTML 和文本会变成 PDF 页面。文件不会离开本机。')),
    h('div', {class: 'acts'}, h('button', {class: 'btn primary big', id: 'btnChoose', onclick: () => openFiles()}, T('Choose files', '选择文件')), h('span', {class: 'note'}, T('or paste', '或粘贴'), ' ', h('kbd', null, PE.isMac ? '⌘' : 'Ctrl'), ' ', h('kbd', null, 'V'))),
    h('div', {class: 'stay'}, h('i'), T('Files stay on this computer', '文件留在本机')));
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('over')));
  const row = h('div', {class: 'startrow'}, h('button', {class: 'btn', onclick: () => blankDoc()}, h('span', {html: ic('blank')}), T('Start with a blank page', '从空白页开始')),
    h('button', {class: 'btn', onclick: () => PE.createDialog('markdown')}, h('span', {html: ic('convert')}), T('Create PDF from text, Markdown or HTML…', '从文本、Markdown 或 HTML 创建 PDF…')),
    h('button', {class: 'btn', onclick: () => PE.createDialog('file')}, h('span', {html: ic('fileplus')}), T('Convert Word, Excel, PowerPoint or images…', '转换 Word、Excel、PowerPoint 或图片…')));
  const wrap = h('div', {class: 'startin'}, drop, row); st.append(wrap);
  const sessions = (await PE.listSessions()).filter(s => s.dirty);
  if (sessions.length) {
    const list = h('div', {class: 'list'});
    for (const s of sessions.slice(0, 8)) list.append(h('div', {class: 'li'}, h('span', {html: ic('file')}), h('span', {class: 'nm', 'data-no-i18n': ''}, s.name), h('span', {class: 'meta'}, Tf(T('{n} edits · {t}', '{n} 处编辑 · {t}'), {n: s.edits || 0, t: PE.fmtDate(s.updated)})),
      h('button', {class: 'btn primary', onclick: () => restoreSession(s.id)}, T('Restore', '恢复')),
      h('button', {class: 'ib', title: Tf(T('Delete recovery copy of {name}', '删除"{name}"的恢复副本'), {name: s.name}), 'aria-label': Tf(T('Delete recovery copy of {name}', '删除"{name}"的恢复副本'), {name: s.name}), html: ic('trash'), onclick: async () => { await PE.deleteSession(s.id); showStart(); }})));
    wrap.append(h('div', {class: 'card'}, h('div', {class: 'row', style: {justifyContent: 'space-between'}}, h('h3', {class: 'cap', style: {margin: 0}}, T('Unsaved sessions in this browser', '本浏览器中未保存的会话')),
      h('button', {class: 'link', onclick: async () => { if (!(await PE.confirmDlg(T('Delete all', '全部删除'), T('Delete every recovery copy? This cannot be undone.', '删除所有恢复副本？此操作无法撤销。'), T('Delete all', '全部删除'), {danger: true}))) return; for (const s of sessions) await PE.deleteSession(s.id); showStart(); }}, T('Delete all', '全部删除'))), list));
  }
  const rec = LS.get('recent', []).filter(r => r && r.name);
  if (rec.length) {
    const list = h('div', {class: 'list'}); const sess = new Set((await PE.listSessions()).map(s => s.id));
    for (const r of rec.slice(0, 10)) { const can = r.sid && sess.has(r.sid);
      list.append(h('div', {class: 'li'}, r.thumb && /^data:image\/(jpeg|png);base64,/.test(r.thumb) ? h('img', {src: r.thumb, alt: ''}) : h('span', {html: ic('file')}), h('span', {class: 'nm', 'data-no-i18n': ''}, r.name), h('span', {class: 'meta'}, PE.fmtBytes(r.size) + ' · ' + PE.fmtDate(r.opened)),
        h('button', {class: 'btn', onclick: () => can ? restoreSession(r.sid) : openFiles()}, can ? T('Open', '打开') : T('Choose again…', '重新选择…')))); }
    wrap.append(h('div', {class: 'card'}, h('div', {class: 'row', style: {justifyContent: 'space-between'}}, h('h3', {class: 'cap', style: {margin: 0}}, T('Recent files', '最近的文件')), h('button', {class: 'link', onclick: () => { LS.set('recent', []); showStart(); }}, T('Clear', '清除'))), list,
      h('p', {class: 'note'}, T('This browser keeps the names, sizes and small previews, and the recovery copy while there is one.', '本浏览器保存名称、大小和小预览图，以及仍存在的恢复副本。'))));
  }
  $('#footL').textContent = T('Ready', '就绪');
}
PE.showStart = showStart;
async function blankDoc() {
  try { await PE.ensureCore(); } catch (e) { PE.reportError(e); return; }
  const doc = await PDFLib.PDFDocument.create(); doc.addPage([595.28, 841.89]); const bytes = await doc.save();
  await openBytes(bytes, T('Untitled', '未命名') + '.pdf');
}
// ---- chrome (bars) ---------------------------------------------------------------------------------------------
function iconBtn(icn, label, fn, extra = {}) { const b = h('button', Object.assign({class: 'ib', title: label, 'aria-label': label, html: ic(icn)}, extra)); b.addEventListener('click', fn); return b; }
function buildChrome() {
  const b1 = $('#bar1'); b1.textContent = '';
  const menus = h('div', {class: 'menus', role: 'menubar'});
  for (const [k, l] of [['file', T('File', '文件')], ['edit', T('Edit', '编辑')], ['view', T('View', '视图')], ['page', T('Page', '页面')], ['tools', T('Tools', '工具')], ['help', T('Help', '帮助')]]) {
    const b = h('button', {class: 'mbtn', role: 'menuitem', 'aria-haspopup': 'true', 'data-menu': k}, l); b.addEventListener('click', () => openTopMenu(k, b)); menus.append(b);
    b.addEventListener('pointerenter', () => { if (PE.menuOpenKey && PE.menuOpenKey !== k) openTopMenu(k, b); });
  }
  b1.append(menus, h('span', {class: 'sep r1-more'}),
    iconBtn('undo', T('Undo', '撤销') + ' (' + K('⌘Z') + ')', () => doUndo(), {id: 'btnUndo'}), iconBtn('redo', T('Redo', '恢复') + ' (' + K('⌘⇧Z') + ')', () => doRedo(), {id: 'btnRedo'}), h('span', {class: 'sep r1-more'}),
    iconBtn('zoomout', T('Zoom out', '缩小'), () => PE.zoomOut(), {class: 'ib r1-more'}), h('button', {class: 'zoomv', id: 'zoomv', title: T('Zoom percentage (reset to 100%)', '缩放比例（重置为 100%）'), onclick: () => PE.setZoom(1)}, '100%'),
    iconBtn('zoomin', T('Zoom in', '放大'), () => PE.zoomIn(), {class: 'ib r1-more'}), iconBtn('fitw', T('Fit width', '适合宽度'), () => PE.setZoom(0, 'width'), {class: 'ib r1-more'}), iconBtn('fitp', T('Fit page', '适合页面'), () => PE.setZoom(0, 'page'), {class: 'ib r1-more'}),
    h('span', {class: 'sep r1-more'}), iconBtn('search', T('Search text', '查找文本') + ' (' + K('⌘F') + ')', () => toggleFind(), {id: 'btnFind', class: 'ib r1-more2'}), iconBtn('grid', T('Organize pages (grid)', '整理页面（网格）'), () => PE.orgOpen ? PE.closeOrg() : PE.openOrg(), {id: 'btnOrg', class: 'ib r1-more2'}),
    iconBtn('more', T('More', '更多'), (e) => { const r = e.currentTarget.getBoundingClientRect(); PE.menu([...(innerWidth <= 520 ? [{label: T('Search text', '查找文本'), sc: K('⌘F'), run: () => toggleFind(true)}, {label: T('Organize pages (grid)', '整理页面（网格）'), run: () => PE.orgOpen ? PE.closeOrg() : PE.openOrg()}, '-'] : []), {label: T('Zoom in', '放大'), run: PE.zoomIn}, {label: T('Zoom out', '缩小'), run: PE.zoomOut}, {label: T('Fit width', '适合宽度'), run: () => PE.setZoom(0, 'width')}, {label: T('Fit page', '适合页面'), run: () => PE.setZoom(0, 'page')}], r.left, r.bottom + 4); }, {class: 'ib more1'}));
  const b2 = $('#bar2'); b2.textContent = ''; b2.append(...PE.toolRow());
  refreshChrome();
}
function refreshChrome() {
  const u = $('#btnUndo'), r = $('#btnRedo'); if (u) u.disabled = !PE.canUndo(); if (r) r.disabled = !PE.canRedo();
  const z = $('#zoomv'); if (z) z.textContent = Math.round(V.zoom * 100) + '%';
  const o = $('#btnOrg'); if (o) o.classList.toggle('on', !!PE.orgOpen);
  updateStatus();
}
PE.refreshChrome = refreshChrome; PE.updateZoom = refreshChrome;
function updateTitle() { const n = $('#docName'); if (n) n.textContent = S.doc ? S.doc.name : ''; }
PE.updateTitle = updateTitle;
function updateStatus() {
  const st = $('#status'); if (!st || !S.pages.length) return;
  if (PE.onCurPage) PE.onCurPage(); // QA r2: keep the page panel on the current page (click, scroll, keyboard, thumbnails)
  const n = S.pages.length; const red = S.pages.filter(p => p.objs.some(o => o.t === 'redact')).length;
  const tool = PE.TOOLS.find(t => t.id === PE.tool);
  st.textContent = '';
  const inp = h('input', {value: S.cur + 1, 'aria-label': T('Page number', '页码'), inputmode: 'numeric'});
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) { const v = parseInt(inp.value); if (v >= 1 && v <= n) PE.scrollToPage(v - 1); inp.blur(); } });
  st.append(...[h('span', {class: 'pgnav'}, iconBtn('up', T('Previous page', '上一页'), () => PE.scrollToPage(S.cur - 1)), h('span', null, T('Page', '第')), inp, h('span', null, Tf(T('of {n}', '页，共 {n} 页'), {n})), iconBtn('down', T('Next page', '下一页'), () => PE.scrollToPage(S.cur + 1))),
    h('span', {class: 'zoomst'}, Tf(T('Zoom {z}%', '缩放 {z}%'), {z: Math.round(V.zoom * 100)})), h('span', {class: 'toolst'}, tool ? tool.label : ''),
    S.sel.size ? h('span', null, Tf(T('{n} selected', '已选 {n} 个'), {n: S.sel.size})) : null, red ? h('span', {class: 'red'}, Tf(T('{n} pages with redactions', '{n} 页有密文'), {n: red})) : null,
    h('span', {class: 'sp'}), h('span', {class: 'savest'}, S.dirty ? T('Unsaved changes', '有未导出的修改') : (S.exportCount ? T('Exported', '已导出') : T('No changes yet', '尚无修改')))].filter(Boolean));
  const swb = h('button', {class: 'sw', role: 'switch', 'aria-checked': String(!!S.recovery && !(S.doc && S.doc.noRecovery)), title: T('Keep a recovery copy in this browser', '在本浏览器保留恢复副本'), 'aria-label': T('Keep a recovery copy in this browser', '在本浏览器保留恢复副本')});
  swb.onclick = () => { if (S.recovery && S.doc && S.doc.noRecovery) { PE.keepRecovery(); return; } S.recovery = !S.recovery; LS.set('recovery', S.recovery); if (S.recovery) PE.saveSession(); updateStatus(); };
  st.append(h('span', {class: 'savest'}, S.recovery && S.doc && S.doc.noRecovery ? T('No recovery copy for this document', '本文档不保留恢复副本') : S.recovery ? (S.storageOk === false ? T('Recovery copy could not be saved', '无法保存恢复副本') : T('Recovery copy saved in this browser', '恢复副本已保存在本浏览器')) : T('No recovery copy', '不保留恢复副本')), swb);
  $('#footL').textContent = Tf(T('{n} pages', '{n} 页'), {n});
  const u = $('#btnUndo'), r = $('#btnRedo'); if (u) u.disabled = !PE.canUndo(); if (r) r.disabled = !PE.canRedo();
}
PE.updateStatus = updateStatus; PE.onSaved = () => { if (S.pages.length) updateStatus(); };
PE.onChange = (o) => { refreshChrome(); if (o && o.undo) PE.refreshPages(); else { PE.renderLeft && PE.renderLeft(); } };
let infoT = 0;
PE.onInfo = (src) => { if (!src.geomChanged || !S.pages.some(p => p.s === src.id)) return; clearTimeout(infoT); infoT = setTimeout(() => { if (!src.geomChanged) return; src.geomChanged = false; if (V.fit) PE.computeFit(); PE.buildPages(true); PE.renderLeft(); if (PE.orgOpen) PE.renderOrg(); }, 60); };
function selectAllCmd() { if (PE.objCmd.selectAll()) return; const sel = getSelection(); const pv = V.views[S.cur]; const tl = pv && pv.el.querySelector('.tl'); if (tl) { const r = document.createRange(); r.selectNodeContents(tl); sel.removeAllRanges(); sel.addRange(r); toast(Tf(T('All text on this page is selected. Press {k} to copy it.', '已选中本页全部文字，按 {k} 复制。'), {k: K('⌘C')})); } }
function doUndo() { const l = PE.undo(); if (l) toast(Tf(T('Undid: {l}', '已撤销：{l}'), {l})); }
function doRedo() { const l = PE.redo(); if (l) toast(Tf(T('Redid: {l}', '已恢复：{l}'), {l})); }
// ---- menus -----------------------------------------------------------------------------------------------------------
function menuItems(k) {
  const has = S.pages.length > 0; const selN = S.pageSel.size; const idx = PE.selIdx();
  const recent = LS.get('recent', []).slice(0, 8);
  if (k === 'file') return [
    {label: T('Open PDF…', '打开 PDF…'), sc: K('⌘O'), run: () => openFiles()},
    {label: T('Open recent', '打开最近的文件'), sub: recent.length ? recent.map(r => ({label: r.name, run: async () => { const s = r.sid && await PE.IDB.get('sessions', r.sid); if (s) restoreSession(r.sid); else openFiles(); }})) : [{label: T('No recent files', '没有最近的文件'), disabled: true}]},
    {label: T('Create PDF from', '创建 PDF'), sub: [{label: T('Images…', '图片…'), run: () => openFiles(null, {accept: 'image/*'})}, {label: T('Text, Markdown or HTML…', '文本、Markdown 或 HTML…'), run: () => PE.createDialog('markdown')}, {label: T('Word (.docx)…', 'Word（.docx）…'), run: () => openFiles(null, {accept: '.docx'})}, {label: T('Excel (.xlsx)…', 'Excel（.xlsx）…'), run: () => openFiles(null, {accept: '.xlsx'})}, {label: T('PowerPoint (.pptx)…', 'PowerPoint（.pptx）…'), run: () => openFiles(null, {accept: '.pptx'})}, {label: T('Blank page', '空白页'), run: blankDoc}]},
    {label: T('Add pages from PDF (merge)…', '从 PDF 插入页面（合并）…'), disabled: !has, run: () => PE.addPagesDialog()}, '-',
    {label: T('Export / download PDF…', '导出 / 下载 PDF…'), sc: K('⌘S'), disabled: !has, run: () => PE.exportDialog()},
    {label: T('Export as', '导出为'), disabled: !has, sub: [{label: T('Images (PNG, JPEG, WebP)…', '图片（PNG、JPEG、WebP）…'), run: () => PE.exportAs('images')}, {label: T('Text…', '文本…'), run: () => PE.exportAs('text')}, {label: T('Markdown…', 'Markdown…'), run: () => PE.exportAs('markdown')}, {label: T('HTML…', 'HTML…'), run: () => PE.exportAs('html')}, {label: T('Word (.docx)…', 'Word（.docx）…'), run: () => PE.exportAs('docx')}, {label: T('Embedded images…', '内嵌图片…'), run: () => PE.exportAs('extract')}, {label: T('Snapshot of an area…', '区域截图…'), run: () => startSnapshot()}]},
    {label: T('Extract selected pages', '提取所选页面'), disabled: !has || !selN, run: () => PE.exportPages(idx)},
    {label: T('Open the last exported PDF', '打开上次导出的 PDF'), disabled: !S.lastExport, run: () => openBytes(S.lastExport.bytes, S.lastExport.name)},
    {label: T('Reduce file size…', '减小文件大小…'), disabled: !has, run: () => PE.compressDialog()},
    {label: T('Protect', '保护'), disabled: !has, sub: [{label: T('Protect with a password…', '用密码保护…'), run: () => PE.protectDialog()}, {label: T('Restrict permissions…', '限制权限…'), run: () => PE.protectDialog('restrict')}, {label: T('Change password…', '更改密码…'), run: () => PE.protectDialog()}, {label: T('Remove protection', '取消保护'), disabled: !S.protect && !S.sources.some(s => s.enc), run: () => { if (S.protect) { S.protect = null; PE.commit(T('Remove protection', '取消保护')); } toast(T('The export will not be password-protected.', '导出的文件将不受密码保护。')); }}]},
    {label: T('Print…', '打印…'), sc: K('⌘P'), disabled: !has, run: () => PE.printInfo()}, '-',
    {label: T('Document properties…', '文档属性…'), disabled: !has, run: () => PE.propsDialog()},
    {label: T('Keep a recovery copy in this browser', '在本浏览器保留恢复副本'), check: !!S.recovery, run: () => { S.recovery = !S.recovery; LS.set('recovery', S.recovery); if (S.recovery) PE.saveSession(); updateStatus(); }},
    {label: T('Settings…', '设置…'), run: () => PE.settingsDialog()}, '-',
    {label: T('Close document', '关闭文档'), disabled: !has, run: () => closeDoc()}];
  if (k === 'edit') return [
    {label: T('Undo', '撤销'), sc: K('⌘Z'), disabled: !PE.canUndo(), run: doUndo}, {label: T('Redo', '恢复'), sc: K('⌘⇧Z'), disabled: !PE.canRedo(), run: doRedo}, '-',
    {label: T('Copy', '复制'), sc: K('⌘C'), disabled: !S.sel.size, run: () => PE.objCmd.copy()}, {label: T('Paste', '粘贴'), sc: K('⌘V'), disabled: !has, run: () => PE.objCmd.paste() || toast(T('Nothing to paste. Copy an object first, or paste an image or a PDF file.', '没有可粘贴的内容。请先复制对象，或粘贴图片或 PDF 文件。'))},
    {label: T('Duplicate', '创建副本'), sc: K('⌘D'), disabled: !S.sel.size, run: () => PE.objCmd.duplicate()}, {label: T('Delete', '删除'), sc: 'Del', disabled: !S.sel.size, run: () => PE.objCmd.delete()},
    {label: T('Select all on page', '全选本页'), sc: K('⌘A'), disabled: !has, run: () => selectAllCmd()}, '-',
    {label: T('Search…', '查找…'), sc: K('⌘F'), disabled: !has, run: () => toggleFind(true)}];
  if (k === 'view') return [
    {label: T('Zoom in', '放大'), sc: K('⌘+'), run: PE.zoomIn}, {label: T('Zoom out', '缩小'), sc: K('⌘−'), run: PE.zoomOut}, {label: T('Actual size', '实际大小'), sc: K('⌘0'), run: () => PE.setZoom(1)},
    {label: T('Fit width', '适合宽度'), check: V.fit === 'width', run: () => PE.setZoom(0, 'width')}, {label: T('Fit page', '适合页面'), check: V.fit === 'page', run: () => PE.setZoom(0, 'page')}, '-',
    {label: T('Continuous scrolling', '连续滚动'), check: V.mode === 'continuous', run: () => { LS.set('viewMode', 'continuous'); PE.setMode('continuous'); }}, {label: T('Single page', '单页'), check: V.mode === 'single', run: () => { LS.set('viewMode', 'single'); PE.setMode('single'); }}, {label: T('Two pages', '双页'), check: V.mode === 'two', run: () => { LS.set('viewMode', 'two'); PE.setMode('two'); }}, '-',
    {label: T('Rotate view clockwise', '顺时针旋转视图'), run: () => PE.rotateView(90)}, {label: T('Rotate view counterclockwise', '逆时针旋转视图'), run: () => PE.rotateView(-90)}, '-',
    {label: T('Organize pages (grid)', '整理页面（网格）'), sc: K('⌘⇧O'), check: !!PE.orgOpen, run: () => PE.orgOpen ? PE.closeOrg() : PE.openOrg()}, {label: T('Presentation mode', '演示模式'), sc: 'F5', run: () => PE.present()},
    {label: T('Show recognised text', '显示识别的文字'), check: !!PE.showOCR, run: () => { PE.showOCR = !PE.showOCR; for (const pv of V.views) if (pv && pv.el.isConnected) PE.drawOCR(pv); }},
    {label: T('Pages panel', '页面面板'), check: panelShown('left'), run: () => togglePanel('left')}, {label: T('Inspector', '检查器'), check: panelShown('right'), run: () => togglePanel('right')}];
  if (k === 'page') return [
    {label: T('Insert blank page after', '在后面插入空白页'), disabled: !has, run: () => PE.pageCmd.insertBlank()}, {label: T('Duplicate page', '复制页面'), disabled: !has, run: () => PE.pageCmd.duplicate(idx)},
    {label: T('Delete page', '删除页面'), disabled: !has, run: () => PE.pageCmd.remove(idx)}, {label: T('Rotate right', '向右旋转'), disabled: !has, run: () => PE.pageCmd.rotate(idx, 90)}, {label: T('Rotate left', '向左旋转'), disabled: !has, run: () => PE.pageCmd.rotate(idx, -90)},
    {label: T('Move to start', '移到开头'), disabled: !has, run: () => PE.pageCmd.toStart(idx)}, {label: T('Move to end', '移到末尾'), disabled: !has, run: () => PE.pageCmd.toEnd(idx)}, {label: T('Reverse page order', '倒序页面'), disabled: !has, run: () => PE.pageCmd.reverse(selN > 1 ? idx : [])}, '-',
    {label: T('Header, footer, page numbers, watermark…', '页眉页脚、页码、水印…'), disabled: !has, run: () => PE.decorDialog()},
    {label: T('Crop…', '裁剪…'), disabled: !has, run: () => { PE.setTool('select'); S.sel.clear(); PE.renderInspector(); $('#right').classList.add('open'); setTimeout(() => $('#right input[type=number]')?.focus(), 0); }},
    {label: T('Page setup', '页面设置'), disabled: !has, sub: [{label: T('Resize pages…', '调整页面尺寸…'), run: () => PE.pageSetupDialog('resize')}, {label: T('Add margins…', '添加边距…'), run: () => PE.pageSetupDialog('margins')}, {label: T('N-up (pages per sheet)…', '多页合一…'), run: () => PE.pageSetupDialog('nup')}, {label: T('Booklet…', '小册子…'), run: () => PE.pageSetupDialog('booklet')}, {label: T('Merge front & back scans…', '合并正反面扫描…'), run: () => PE.pageSetupDialog('interleave')}]}];
  if (k === 'tools') return [
    {label: T('Tools launcher…', '工具启动器…'), sc: K('⌘K'), run: () => launcher()}, '-',
    {label: T('Find & redact…', '查找并删除（密文）…'), disabled: !has, run: () => { PE.setTool('redact'); $('#right').classList.add('open'); setTimeout(() => $('#redq')?.focus(), 0); }},
    {label: T('Recognize text (OCR)…', '识别文字（OCR）…'), disabled: !has, run: () => PE.ocrDialog()},
    {label: T('Bookmarks from headings', '根据标题生成书签'), disabled: !has, run: () => { PE.toggleClaude(true); setTimeout(() => $$('.chip')[5]?.click(), 0); }},
    {label: T('Fill form from my details…', '用我的信息填写表单…'), disabled: !has, run: () => { PE.toggleClaude(true); setTimeout(() => $$('.chip')[3]?.click(), 0); }},
    {label: T('Extract tables to CSV', '提取表格为 CSV'), disabled: !has, run: () => { PE.toggleClaude(true); setTimeout(() => $$('.chip')[1]?.click(), 0); }},
    {label: T('Summarize', '总结'), disabled: !has, run: () => { PE.toggleClaude(true); setTimeout(() => $$('.chip')[0]?.click(), 0); }},
    {label: T('Translate this page', '翻译本页'), disabled: !has, run: () => { PE.toggleClaude(true); setTimeout(() => $$('.chip')[2]?.click(), 0); }},
    {label: T('Split by chapter (Claude)…', '按章节拆分（Claude）…'), disabled: !has, run: () => PE.aiSplitByChapter()}, '-',
    {label: T('Compare files…', '比较文件…'), disabled: !has, run: () => PE.compareDialog()},
    {label: T('Add form field', '添加表单域'), disabled: !has, sub: [['text', T('Text field', '文本域')], ['checkbox', T('Checkbox', '复选框')], ['radio', T('Radio button', '单选按钮')], ['dropdown', T('Dropdown', '下拉列表')]].map(([v, l]) => ({label: l, run: () => { PE.toolCfg.field.ftype = v; PE.saveToolCfg(); PE.setTool('field'); }}))},
    {label: T('Flatten form fields and export…', '拼合表单域并导出…'), disabled: !has, run: () => PE.exportDialog()}];
  if (k === 'help') return [{label: T('Shortcuts and limits', '快捷键与限制'), run: () => PE.helpDialog()}, {label: T('Ask Claude how to…', '问 Claude 怎么做…'), sc: K('⌘⇧Y'), run: () => { if (S.pages.length) PE.toggleClaude(true); else PE.helpDialog(); }}];
  return [];
}
const BP = {left: 920, right: 1180};
function panelShown(w) { const el = $('#' + w); return innerWidth <= BP[w] ? el.classList.contains('open') : !el.classList.contains('shut'); }
function togglePanel(w) { const el = $('#' + w); if (innerWidth <= BP[w]) el.classList.toggle('open'); else el.classList.toggle('shut'); }
function openTopMenu(k, btn) {
  for (const b of $$('.mbtn')) b.classList.toggle('open', b === btn);
  const r = btn.getBoundingClientRect(); PE.menuOpenKey = k;
  const order = ['file', 'edit', 'view', 'page', 'tools', 'help']; const step = (d) => { const i = (order.indexOf(k) + d + order.length) % order.length; const nb = $(`.mbtn[data-menu="${order[i]}"]`); if (nb) openTopMenu(order[i], nb); };
  PE.menu(menuItems(k), r.left, r.bottom + 2, {onClose: () => { btn.classList.remove('open'); if (PE.menuOpenKey === k) PE.menuOpenKey = null; }, onLeft: () => step(-1), onRight: () => step(1)});
}
// ---- find bar ------------------------------------------------------------------------------------------------------
function toggleFind(force) {
  if (!S.pages.length) return;
  let bar = $('#findbar');
  if (bar && force !== true) { bar.remove(); PE.clearHighlights(); V.search = null; return; }
  if (bar) { bar.querySelector('input').focus(); bar.querySelector('input').select(); return; }
  const inp = h('input', {placeholder: T('Find text in the document', '在文档中查找文字'), 'aria-label': T('Find text', '查找文字'), type: 'search'}); const cnt = h('span', {class: 'cnt', 'aria-live': 'polite'});
  bar = h('div', {id: 'findbar', role: 'search'}, inp, h('button', {class: 'btn', onclick: () => go()}, T('Find', '查找')), iconBtn('up', T('Previous match', '上一个'), () => PE.nextHit(-1)), iconBtn('down', T('Next match', '下一个'), () => PE.nextHit(1)), cnt, iconBtn('x', T('Close search', '关闭查找'), () => toggleFind()));
  $('#center').prepend(bar); $('#scroller').style.paddingTop = '46px';
  const go = () => PE.runSearch(inp.value);
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); if (V.search && V.search.q === inp.value.trim() && V.search.hits.length) PE.nextHit(e.shiftKey ? -1 : 1); else go(); } else if (e.key === 'Escape') { e.preventDefault(); toggleFind(); } });
  PE.onSearch = () => { const sr = V.search; cnt.textContent = !sr || !sr.q ? '' : sr.hits.length ? Tf(T('{i} of {n}', '第 {i} 个，共 {n} 个'), {i: sr.idx + 1, n: sr.hits.length}) + (sr.done ? '' : '…') : (sr.done ? T('No matches', '没有匹配') : '…'); };
  const obs = new MutationObserver(() => { if (!bar.isConnected) { $('#scroller').style.paddingTop = ''; obs.disconnect(); } }); obs.observe($('#center'), {childList: true});
  inp.focus(); setTimeout(() => inp.focus(), 0);
}
PE.toggleFind = toggleFind;
// ---- redact panel (inspector while the Redact tool is active) -------------------------------------------------------
PE.redactFind = {preview: null};
const PII = {email: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}', phone: '(?:\\+?\\d[\\d ()-]{7,}\\d)', card: '\\b(?:\\d[ -]?){13,19}\\b', iban: '\\b[A-Z]{2}\\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\\b', date: '\\b\\d{1,4}[./-]\\d{1,2}[./-]\\d{1,4}\\b'};
PE.redactPanel = () => {
  const q = h('input', {class: 'f', id: 'redq', placeholder: T('Name, email, account no.', '姓名、邮箱、账号'), 'aria-label': T('Text to redact', '要删除的文字'), 'data-no-i18n': ''});
  const o = {cs: false, ww: false, re: false}; const res = h('div');
  const opt = (k, l) => { const c = h('input', {type: 'checkbox'}); c.onchange = () => { o[k] = c.checked; }; return h('label', {class: 'chk', style: {margin: '2px 10px 2px 0'}}, c, l); };
  const find = async (pattern, isRe) => {
    res.textContent = T('Searching…', '正在查找…');
    try {
      const hits = await PE.findInDoc(pattern, {caseSensitive: o.cs, wholeWord: o.ww, regex: isRe || o.re});
      PE.redactFind.preview = hits; for (const pv of V.views) if (pv && pv.el.isConnected) PE.drawOverlay(pv);
      res.textContent = '';
      if (!hits.length) { res.append(h('p', {class: 'note'}, T('No matches in the page text. Scanned pages need text recognition first.', '页面文字中没有匹配。扫描页需要先识别文字。'))); return; }
      const pages = [...new Set(hits.map(x => x.pi))];
      res.append(h('p', {class: 'note'}, Tf(T('{n} matches on {p} pages. Only the matched words are boxed, not whole lines.', '{p} 页上有 {n} 处匹配。只框选匹配的文字，而不是整行。'), {n: hits.length, p: pages.length})),
        h('div', {class: 'list'}, hits.slice(0, 50).map(x => h('div', {class: 'li'}, h('span', {class: 'nm', 'data-no-i18n': ''}, x.text), h('button', {class: 'cite', onclick: () => PE.scrollToPage(x.pi)}, 'p.' + (x.pi + 1))))),
        h('button', {class: 'btn primary', style: {width: '100%', marginTop: '8px'}, onclick: () => { let n = 0; for (const x of hits) for (const r of x.rects) { S.pages[x.pi].objs.push({id: uid(), t: 'redact', rect: [r[0] - 0.5, r[1] - 0.5, r[2] + 0.5, r[3] + 0.5]}); n++; } PE.redactFind.preview = null; PE.commit(Tf(T('Mark {n} redactions', '标记 {n} 处密文'), {n})); PE.refreshPages(); toast(Tf(T('{n} areas marked. They are removed for good when you export.', '已标记 {n} 处。导出时将被彻底删除。'), {n})); }}, Tf(T('Mark all {n} for redaction', '把 {n} 处全部标记为密文'), {n: hits.length})));
    } catch (e) { res.textContent = ''; res.append(h('p', {class: 'note'}, PE.errMsg(e))); }
  };
  q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && q.value.trim()) find(q.value.trim()); });
  const chips = h('div', {class: 'row'}); for (const [k, l] of [['email', T('Emails', '邮箱')], ['phone', T('Phone numbers', '电话号码')], ['card', T('Card numbers', '卡号')], ['iban', 'IBAN'], ['date', T('Dates', '日期')]]) chips.append(h('button', {class: 'chip', onclick: () => find(PII[k], true)}, l));
  const nBoxes = S.pages.reduce((a, p) => a + p.objs.filter(x => x.t === 'redact').length, 0);
  return h('div', {class: 'sec'}, h('h4', null, h('span', {class: 'cap'}, T('Find & redact', '查找并删除'))), q, h('div', {class: 'row', style: {flexWrap: 'wrap', margin: '6px 0'}}, opt('cs', T('Match case', '区分大小写')), opt('ww', T('Whole words', '全字匹配')), opt('re', T('Pattern (regex)', '模式（正则）'))),
    h('button', {class: 'btn', style: {width: '100%'}, onclick: () => q.value.trim() && find(q.value.trim())}, T('Find', '查找')), h('div', {class: 'cap', style: {margin: '12px 0 6px'}}, T('Common patterns', '常用模式')), chips,
    h('button', {class: 'btn', style: {width: '100%', marginTop: '6px'}, onclick: () => { PE.toggleClaude(true); setTimeout(() => $$('.chip')[4]?.click(), 50); }}, h('span', {html: ic('claude')}), T('Find personal data with Claude', '用 Claude 查找个人信息')), res,
    nBoxes ? h('button', {class: 'link', style: {marginTop: '10px'}, onclick: () => { for (const p of S.pages) p.objs = p.objs.filter(x => x.t !== 'redact'); PE.commit(T('Clear all redactions', '清除所有密文')); PE.refreshPages(); }}, Tf(T('Clear all {n} redaction boxes', '清除全部 {n} 个密文框'), {n: nBoxes})) : null,
    h('p', {class: 'note'}, T('Drag on the page to box anything (text, images, drawings). On export the content under the boxes is removed from the file, not just covered.', '在页面上拖动可框选任何内容（文字、图片、图形）。导出时会从文件中删除框下的内容，而不只是遮盖。')));
};
// ---- snapshot of an area ------------------------------------------------------------------------------------------
function startSnapshot() {
  if (!S.pages.length) return; toast(T('Drag over the area to capture.', '拖动选择要截取的区域。'));
  const once = async (e) => {
    const pgEl = e.target.closest('.pg'); if (!pgEl) return; e.preventDefault(); e.stopPropagation(); document.removeEventListener('pointerdown', once, true);
    const pv = pgEl._pv; const r0 = pgEl.getBoundingClientRect(); const x0 = e.clientX - r0.left, y0 = e.clientY - r0.top; const rb = h('div', {class: 'rubber', style: {left: x0 + 'px', top: y0 + 'px'}}); pgEl.append(rb); let x1 = x0, y1 = y0;
    const mv = (ev) => { x1 = ev.clientX - r0.left; y1 = ev.clientY - r0.top; Object.assign(rb.style, {left: Math.min(x0, x1) + 'px', top: Math.min(y0, y1) + 'px', width: Math.abs(x1 - x0) + 'px', height: Math.abs(y1 - y0) + 'px'}); };
    const up = async () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); rb.remove(); if (Math.abs(x1 - x0) < 4 || Math.abs(y1 - y0) < 4) return;
      try { const sc = 3; const rec = pv.rec; const gg = PE.geomFor(rec, pv.z * sc); const c = document.createElement('canvas'); c.width = Math.ceil(Math.abs(x1 - x0) * sc); c.height = Math.ceil(Math.abs(y1 - y0) * sc); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        if (!rec.blank) { const page = await PE.getPage(PE.srcById(rec.s), rec.i); await page.render({canvasContext: x, viewport: PE.makeViewport(rec, pv.z * sc), transform: [1, 0, 0, 1, -gg.ox - Math.min(x0, x1) * sc, -gg.oy - Math.min(y0, y1) * sc]}).promise; }
        const blob = await new Promise(r => c.toBlob(r, 'image/png')); await PE.saveFile(PE.safeName(S.doc.name) + '-snapshot-p' + (pv.pi + 1) + '.png', blob, 'image/png'); } catch (err) { PE.reportError(err); } };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  document.addEventListener('pointerdown', once, true);
}
PE.startSnapshot = startSnapshot;
// ---- tools launcher (⌘K): every command, and the original tool page names as aliases ----------------------------------
function commands() {
  const has = S.pages.length > 0; const c = (name, desc, run, aliases) => ({name, desc, run, aliases: aliases || []});
  const list = [
    c(T('Open PDF…', '打开 PDF…'), T('Open one or more files', '打开一个或多个文件'), () => openFiles(), ['open', 'PDF Viewer', 'PDF Editor', 'PDF Studio']),
    c(T('Export PDF…', '导出 PDF…'), T('Whole document, some pages or split', '整个文档、部分页面或拆分'), () => PE.exportDialog(), ['save', 'download']),
    c(T('Split PDF…', '拆分 PDF…'), T('Every N pages, by ranges, by bookmarks or by size', '每 N 页、按范围、按书签或按大小'), () => PE.exportDialog({mode: 'split'}), ['Split PDF', 'split']),
    c(T('Extract pages…', '提取页面…'), T('Choose pages to save as a new PDF', '选择页面另存为新 PDF'), () => PE.exportDialog({mode: 'some'}), ['Extract Pages', 'Extract Odd Or Even Pages', 'odd', 'even']),
    c(T('Remove pages by range…', '按范围删除页面…'), T('Select pages in the grid and delete them', '在网格中选择页面并删除'), () => PE.openOrg(), ['Remove Pages By Range', 'Delete Pages', 'delete blank']),
    c(T('Merge PDFs (add pages)…', '合并 PDF（插入页面）…'), T('Add pages from other PDFs or images', '从其他 PDF 或图片添加页面'), () => has ? PE.addPagesDialog() : openFiles(), ['Merge PDF', 'combine']),
    c(T('Organize pages', '整理页面'), T('Page grid: reorder, rotate, duplicate, delete', '页面网格：排序、旋转、复制、删除'), () => PE.openOrg(), ['Page Organizer', 'Reorder Pages', 'Rotate Pages', 'Duplicate Pages', 'Reverse Pages', 'PDF Studio']),
    c(T('Reduce file size…', '减小文件大小…'), T('Downsample images, keep text', '降采样图片，保留文字'), () => PE.compressDialog(), ['Compress PDF', 'compress', 'PDF Size Analyzer']),
    c(T('Protect with a password…', '用密码保护…'), 'AES-256', () => PE.protectDialog(), ['Protect PDF', 'encrypt', 'Change PDF Password']),
    c(T('Restrict permissions…', '限制权限…'), T('Printing, copying, editing', '打印、复制、编辑'), () => PE.protectDialog('restrict'), ['Restrict PDF Permissions']),
    c(T('Remove protection', '取消保护'), T('Export without a password', '导出时不设密码'), () => { if (S.protect) { S.protect = null; PE.commit(T('Remove protection', '取消保护')); } toast(T('The export will not be password-protected.', '导出的文件将不受密码保护。')); }, ['Unlock PDF', 'decrypt']),
    c(T('Header, footer, page numbers, watermark…', '页眉页脚、页码、水印…'), T('Also Bates numbers and dates', '也可添加 Bates 编号和日期'), () => PE.decorDialog(), ['PDF Header & Footer', 'Add Page Numbers', 'Add Watermark', 'Add Date To PDF', 'Bates Numbering', 'page numbers', 'watermark']),
    c(T('Crop pages', '裁剪页面'), T('Set the visible area in the inspector', '在检查器中设置可见区域'), () => { menuItems('page').find(x => x.label === T('Crop…', '裁剪…')).run(); }, ['Crop PDF']),
    c(T('Resize pages…', '调整页面尺寸…'), 'A4, Letter…', () => PE.pageSetupDialog('resize'), ['Resize PDF Pages']), c(T('Add margins…', '添加边距…'), '', () => PE.pageSetupDialog('margins'), ['Add Margins To PDF']),
    c(T('N-up (pages per sheet)…', '多页合一…'), '', () => PE.pageSetupDialog('nup'), ['N-Up PDF', 'pages per sheet']), c(T('Booklet…', '小册子…'), '', () => PE.pageSetupDialog('booklet'), ['PDF Booklet Maker']),
    c(T('Merge front & back scans…', '合并正反面扫描…'), '', () => PE.pageSetupDialog('interleave'), ['Merge Front & Back Scans', 'interleave']),
    c(T('Find & redact…', '查找并删除（密文）…'), T('Words, patterns or areas; really removed', '文字、模式或区域；彻底删除'), () => { PE.setTool('redact'); $('#right').classList.add('open'); }, ['Redact PDF (Secure)', 'redact']),
    c(T('Sign…', '签名…'), T('Draw, type or upload a signature', '手写、输入或上传签名'), () => PE.signatureDialog(), ['Sign PDF', 'signature']),
    c(T('Annotate', '批注'), T('Highlight, comment, draw', '高亮、注释、绘图'), () => PE.setTool('highlight'), ['PDF Annotator']),
    c(T('Flatten form fields…', '拼合表单域…'), T('Export with values as page content', '导出时把填写值变成页面内容'), () => PE.exportDialog(), ['Flatten PDF Form']),
    c(T('Create PDF from text, Markdown or HTML…', '从文本、Markdown 或 HTML 创建 PDF…'), '', () => PE.createDialog('markdown'), ['Text To PDF', 'Markdown To PDF', 'HTML To PDF']),
    c(T('Convert Word, Excel, PowerPoint or images…', '转换 Word、Excel、PowerPoint 或图片…'), '', () => PE.createDialog('file'), ['Word To PDF', 'Powerpoint To PDF', 'Images To PDF', 'excel']),
    c(T('Export as images…', '导出为图片…'), 'PNG · JPEG · WebP', () => PE.exportAs('images'), ['PDF To Images', 'PDF To Jpg', 'PDF To Png', 'PDF To Webp']),
    c(T('Export as text…', '导出为文本…'), '', () => PE.exportAs('text'), ['PDF To Text']), c(T('Export as HTML…', '导出为 HTML…'), '', () => PE.exportAs('html'), ['PDF To HTML']),
    c(T('Export as Markdown…', '导出为 Markdown…'), '', () => PE.exportAs('markdown'), ['markdown']), c(T('Export as Word (.docx)…', '导出为 Word（.docx）…'), '', () => PE.exportAs('docx'), ['pdf to word']),
    c(T('Extract embedded images…', '提取内嵌图片…'), '', () => PE.exportAs('extract'), ['Extract PDF Images']), c(T('Snapshot of an area…', '区域截图…'), '', () => startSnapshot(), ['PDF Screenshot', 'capture']),
    c(T('Document properties…', '文档属性…'), T('Metadata, pages, fonts, attachments, images, size, words', '元数据、页面、字体、附件、图片、大小、字数'), () => PE.propsDialog(), ['PDF Metadata', 'Remove PDF Metadata', 'PDF Structure Inspector', 'PDF Version Checker']),
    c(T('Fonts in the document', '文档中的字体'), '', () => PE.propsDialog('fonts'), ['PDF Font Inspector']), c(T('Page sizes and orientation', '页面尺寸和方向'), '', () => PE.propsDialog('pages'), ['PDF Page Size & Orientation', 'PDF Page Counter']),
    c(T('Attachments', '附件'), '', () => PE.propsDialog('attach'), ['PDF Attachment Extractor']), c(T('Images, colour spaces and annotations', '图片、色彩空间和注释'), '', () => PE.propsDialog('images'), ['PDF Color Space Inspector']),
    c(T('Size analysis', '大小分析'), '', () => PE.propsDialog('size'), ['PDF Size Analyzer']), c(T('Word count', '字数统计'), '', () => PE.propsDialog('words'), ['PDF Word Counter']),
    c(T('Compare files…', '比较文件…'), T('Side by side, overlay, diff; Claude explains', '并排、叠加、差异；Claude 解释'), () => PE.compareDialog(), ['Compare PDFs']),
    c(T('Presentation mode', '演示模式'), 'F5', () => PE.present(), ['PDF Presentation Mode', 'slideshow']),
    c(T('Recognize text (OCR)…', '识别文字（OCR）…'), T('Claude reads scanned pages', 'Claude 读取扫描页'), () => PE.ocrDialog(), ['ocr', 'scan']),
    c(T('Bookmarks from headings', '根据标题生成书签'), 'Claude', () => menuItems('tools').find(x => x.label === T('Bookmarks from headings', '根据标题生成书签')).run(), ['outline', 'table of contents']),
    c(T('Split by chapter (Claude)…', '按章节拆分（Claude）…'), '', () => PE.aiSplitByChapter(), ['chapters']),
    c(T('Insert blank page', '插入空白页'), '', () => PE.pageCmd.insertBlank(), []), c(T('Settings…', '设置…'), T('Theme, language, local data', '主题、语言、本地数据'), () => PE.settingsDialog(), ['dark', 'theme']),
    c(T('Shortcuts and limits', '快捷键与限制'), '', () => PE.helpDialog(), ['help'])
  ];
  for (const t of PE.TOOLS) list.push(c(t.label, T('Tool', '工具') + (t.key ? ' · ' + t.key.toUpperCase() : ''), () => PE.setTool(t.id), []));
  return list;
}
function launcher() {
  if ($('.pal')) return;
  const scrim = h('div', {style: {position: 'fixed', inset: 0, zIndex: 950, background: 'rgba(20,18,15,.38)', display: 'flex', justifyContent: 'center', padding: '16px'}});
  const inp = h('input', {placeholder: T('Search tools and commands…', '搜索工具和命令…'), 'aria-label': T('Search tools and commands', '搜索工具和命令'), role: 'combobox', 'aria-expanded': 'true'});
  const res = h('div', {class: 'res', role: 'listbox'}); let act = 0, items = [];
  const close = () => scrim.remove();
  const draw = () => {
    const q = inp.value.trim().toLowerCase(); const all = commands();
    items = !q ? all.slice(0, 40) : all.map(c => { const hay = [c.name, ...c.aliases].map(x => String(x).toLowerCase()); let s = 0; for (const x of hay) { if (x.startsWith(q)) s = Math.max(s, 3); else if (x.includes(q)) s = Math.max(s, 2); else if (q.split(/\s+/).every(w => x.includes(w))) s = Math.max(s, 1); } return [c, s]; }).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 40);
    if (q && S.pages.length) items.push({name: Tf(T('Ask Claude to: {q}', '让 Claude：{q}'), {q: inp.value.trim()}), desc: T('Claude reads the document and does it (one undo step)', 'Claude 读取文档并执行（一个撤销步骤）'), run: () => PE.aiAsk(inp.value.trim()), claude: true});
    act = clamp(act, 0, Math.max(0, items.length - 1)); res.textContent = '';
    items.forEach((c, i) => { const r = h('button', {class: 'r' + (i === act ? ' act' : ''), role: 'option', 'aria-selected': String(i === act)}, h('span', {html: ic(c.claude ? 'claude' : 'right')}), h('b', {'data-no-i18n': c.claude ? '' : null}, c.name), h('span', {class: 'd'}, c.desc || ''), i === act ? h('span', null, '↵') : null); r.onclick = () => { close(); c.run(); }; r.onmouseenter = () => { act = i; for (const [k, el] of [...res.children].entries()) { el.classList.toggle('act', k === i); } }; res.append(r); });
    if (!items.length) res.append(h('div', {class: 'empty-note'}, T('No command found.', '没有找到命令。')));
  };
  inp.addEventListener('input', () => { act = 0; draw(); });
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === 'ArrowDown') { e.preventDefault(); act = Math.min(items.length - 1, act + 1); draw(); res.children[act]?.scrollIntoView({block: 'nearest'}); } else if (e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, act - 1); draw(); res.children[act]?.scrollIntoView({block: 'nearest'}); } else if (e.key === 'Enter') { e.preventDefault(); const c = items[act]; if (c) { close(); c.run(); } } else if (e.key === 'Escape') { e.preventDefault(); close(); } });
  scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) close(); });
  scrim.append(h('div', {class: 'pal', role: 'dialog', 'aria-label': T('Tools launcher', '工具启动器')}, inp, res, h('footer', null, h('span', null, T('↑ ↓ navigate · ↵ open · Esc close', '↑ ↓ 选择 · ↵ 打开 · Esc 关闭')), h('span', null, T('Runs on this computer', '在本机运行')))));
  document.body.append(scrim); draw(); inp.focus(); setTimeout(() => inp.focus(), 0);
}
PE.launcher = launcher;
// ---- keyboard ----------------------------------------------------------------------------------------------------------
function editable(t) { return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); }
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const m = e.metaKey || e.ctrlKey; const k = e.key.toLowerCase(); const t = e.target;
  if (PE.topDialog() || document.querySelector('.pal') || document.querySelector('#present')) { return; }
  if (document.querySelector('.menu') && ['ArrowDown', 'ArrowUp', 'Escape', 'Enter'].includes(e.key)) return;
  if (editable(t)) return;
  if (!S.pages.length) return;
  if (PE.orgOpen && !m && t.closest && t.closest('#orggrid')) return;
  if (PE.orgOpen && e.key === 'Escape') { e.preventDefault(); PE.closeOrg(); return; }
  if (PE.orgOpen && (e.key === 'Delete' || e.key === 'Backspace') && S.pageSel.size) { e.preventDefault(); PE.pageCmd.remove(PE.selIdx()); return; }
  if (m && e.shiftKey && k === 'o') { e.preventDefault(); PE.orgOpen ? PE.closeOrg() : PE.openOrg(); return; }
  if ((m && e.shiftKey && k === 'p') || e.key === 'F5') { e.preventDefault(); PE.present(); return; }
  if (m && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
  if (m && k === 'y' && !PE.isMac) { e.preventDefault(); doRedo(); return; }
  if (m && k === 'f') { e.preventDefault(); toggleFind(true); return; }
  if (m && (k === '=' || k === '+')) { e.preventDefault(); PE.zoomIn(); return; }
  if (m && (k === '-' || k === '_')) { e.preventDefault(); PE.zoomOut(); return; }
  if (m && k === '0') { e.preventDefault(); PE.setZoom(1); return; }
  if (m && k === 'c') { if (S.sel.size) { e.preventDefault(); PE.objCmd.copy(); } return; }
  if (m && k === 'd') { e.preventDefault(); if (!PE.objCmd.duplicate() && S.pageSel.size) PE.pageCmd.duplicate(PE.selIdx()); return; }
  if (m && k === 'a') { e.preventDefault(); selectAllCmd(); return; }
  if (m) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { if (S.sel.size) { e.preventDefault(); PE.objCmd.delete(); } else if (t.closest && t.closest('#thumbs')) { e.preventDefault(); PE.pageCmd.remove(PE.selIdx()); } return; }
  if (e.key === 'Escape') { if (S.sel.size || PE.tool !== 'select') { S.sel.clear(); PE.setTool('select'); PE.redrawSel(); } else if ($('#findbar')) toggleFind(); else if (!$('#ai').hidden) PE.toggleClaude(false); return; }
  if (e.key.startsWith('Arrow') && S.sel.size) { e.preventDefault(); const d = e.shiftKey ? 10 : 1; PE.objCmd.nudge(e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0); return; }
  if (e.key === 'PageDown' || (e.key === 'ArrowRight' && V.mode === 'single') || (e.key === 'ArrowDown' && V.mode === 'single')) { e.preventDefault(); PE.scrollToPage(S.cur + 1); return; }
  if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && V.mode === 'single') || (e.key === 'ArrowUp' && V.mode === 'single')) { e.preventDefault(); PE.scrollToPage(S.cur - 1); return; }
  if (e.key === 'Home' && !t.closest('#scroller')) { PE.scrollToPage(0); return; } if (e.key === 'End' && !t.closest('#scroller')) { PE.scrollToPage(S.pages.length - 1); return; }
  if (!e.altKey && !e.shiftKey && k.length === 1) { const tool = PE.TOOLS.find(x => x.key === k); if (tool) { e.preventDefault(); PE.setTool(tool.id); } }
});
// global shortcuts: capture phase, so they also work while typing in an input (Claude box, inspector fields)
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const m = e.metaKey || e.ctrlKey; if (!m || e.altKey) return; const k = e.key.toLowerCase();
  if (PE.topDialog() || document.querySelector('.pal') || document.querySelector('#present')) return;
  if (e.shiftKey && k === 'y') { e.preventDefault(); e.stopPropagation(); PE.toggleClaude(); return; }
  if (e.shiftKey) return;
  if (k === 'k') { e.preventDefault(); e.stopPropagation(); launcher(); }
  else if (k === 'o') { e.preventDefault(); e.stopPropagation(); openFiles(); }
  else if (k === 's') { e.preventDefault(); e.stopPropagation(); if (S.pages.length) { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); setTimeout(() => PE.exportDialog(), 0); } }
  else if (k === 'p') { e.preventDefault(); e.stopPropagation(); if (S.pages.length) PE.printInfo(); }
  else if (k === 'f' && S.pages.length && !(e.target && e.target.closest && e.target.closest('#findbar'))) { e.preventDefault(); e.stopPropagation(); toggleFind(true); }
}, true);
// paste: files (PDF/images) open or insert; images go on the page
document.addEventListener('paste', async (e) => {
  if (editable(e.target) || PE.topDialog()) return;
  const files = [...(e.clipboardData && e.clipboardData.files || [])]; if (!files.length) { if (S.pages.length && PE.objCmd.paste()) e.preventDefault(); return; }
  e.preventDefault();
  if (!S.pages.length) { openFiles(files); return; }
  const imgs = files.filter(f => /^image\//.test(f.type)); const others = files.filter(f => !/^image\//.test(f.type));
  for (const f of imgs) { try { const {bytes, mime} = await PE.normaliseImage(f); const id = await PE.addAsset(bytes, mime); PE.placeAsset(id, 'image'); } catch (x) { PE.reportError(x); } }
  if (others.length) openFiles(others);
});
// drag and drop anywhere
let dragDepth = 0;
PE.dropReset = () => { dragDepth = 0; $('#dropveil')?.remove(); }; // Ask Claude pane drops (11-ask-attach.js) never reach the open-file drop
window.addEventListener('dragenter', (e) => { if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return; dragDepth++; if (!$('#dropveil')) document.body.append(h('div', {id: 'dropveil'}, T('Drop to open', '松开即可打开'))); });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#dropveil')?.remove(); });
window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => { dragDepth = 0; $('#dropveil')?.remove(); if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); openFiles([...e.dataTransfer.files]); });
// ---- installed app / dock icon --------------------------------------------------------------------------------------------
function dockIcon() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  x.fillStyle = '#ef6a5a'; x.beginPath(); x.roundRect(40, 40, 432, 432, 96); x.fill(); x.lineWidth = 16; x.strokeStyle = '#151515'; x.stroke();
  x.fillStyle = '#fffdf8'; x.beginPath(); x.moveTo(150, 110); x.lineTo(310, 110); x.lineTo(370, 170); x.lineTo(370, 400); x.lineTo(150, 400); x.closePath(); x.fill(); x.stroke();
  x.beginPath(); x.moveTo(310, 110); x.lineTo(310, 170); x.lineTo(370, 170); x.stroke();
  x.lineWidth = 14; x.beginPath(); for (const y of [220, 265, 310]) { x.moveTo(190, y); x.lineTo(330, y); } x.stroke();
  x.fillStyle = '#151515'; x.beginPath(); x.moveTo(300, 380); x.lineTo(420, 260); x.lineTo(450, 290); x.lineTo(330, 410); x.lineTo(292, 418); x.closePath(); x.fill();
  return c.toDataURL('image/png');
}
async function desktopSetup() {
  const desktop = window.claude && window.claude.use ? await window.claude.use('desktop').catch(() => null) : null;
  if (desktop && desktop.tray) {
    document.body.classList.add('installed');
    try { desktop.window.setOptions({titleBarStyle: 'hiddenInset', dragHeight: 8, minWidth: 400, minHeight: 500}); } catch (e) {}
    try { desktop.app.dock.setIcon(dockIcon()); } catch (e) {}
  }
}
// ---- boot -----------------------------------------------------------------------------------------------------------------
function boot() {
  PE.applyTheme();
  $('#appTile').innerHTML = ic('pencil'); $('.ic-tools').outerHTML = ic('tools'); $('.ic-claude').outerHTML = ic('claude'); $('.ic-export').outerHTML = ic('export'); $('.ic-bulb').outerHTML = ic('bulb');
  $('#tipClose').innerHTML = ic('x'); $('#btnLeft').innerHTML = ic('sidebar'); $('#btnRight').innerHTML = ic('panel');
  $('#btnClaude').title = T('Ask Claude', '问 Claude') + ' (' + K('⌘⇧Y') + ')'; $('#btnExport').title = T('Export PDF', '导出 PDF') + ' (' + K('⌘S') + ')'; $('#btnTools').title = T('Tools', '工具') + ' (' + K('⌘K') + ')';
  $('#btnClaude').onclick = () => PE.toggleClaude(); $('#btnExport').onclick = () => S.pages.length ? PE.exportDialog() : openFiles(); $('#btnTools').onclick = () => launcher();
  $('#btnLeft').onclick = () => { if (PE.orgOpen) return; $('#left').classList.toggle('open'); }; $('#btnRight').onclick = () => { if (PE.orgOpen) { $('#orgright')?.classList.toggle('open'); return; } $('#right').classList.toggle('open'); };
  $('#tipText').textContent = T('Highlights, comments and drawings are saved as real PDF annotations. Redaction removes only what is under the boxes, and the rest of the page keeps its text. Page changes keep bookmarks and links.', '高亮、注释和绘图保存为真正的 PDF 注释。密文只删除框下的内容，页面其余部分保留文字。页面操作保留书签和链接。');
  if (LS.get('tipClosed', false)) $('#tip').hidden = true; $('#tipClose').onclick = () => { $('#tip').hidden = true; LS.set('tipClosed', true); };
  $('#scroller').addEventListener('scroll', () => { if (!PE._scrollRaf) PE._scrollRaf = requestAnimationFrame(() => { PE._scrollRaf = 0; PE.onScroll(); }); }, {passive: true});
  $('#scroller').addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); const f = Math.exp(-e.deltaY / 300); PE.setZoom(V.zoom * f); } }, {passive: false});
  // re-fit when the page area changes size (window resize, Claude panel, drawers)
  let rt = 0, lastW = 0; const refit = () => { clearTimeout(rt); rt = setTimeout(() => { const w = $('#scroller').clientWidth; if (!w || Math.abs(w - lastW) < 2) return; lastW = w; if (S.pages.length && V.fit && !$('#work').hidden) { const z0 = V.zoom; PE.computeFit(); if (Math.abs(V.zoom - z0) > 0.001) { PE.buildPages(true); refreshChrome(); } } }, 120); };
  try { new ResizeObserver(refit).observe($('#scroller')); } catch (e) { window.addEventListener('resize', refit); }
  document.addEventListener('pointerdown', (e) => { const l = $('#left'), r = $('#right'); if (innerWidth <= 920 && l.classList.contains('open') && !l.contains(e.target) && !e.target.closest('#btnLeft') && !e.target.closest('.menu')) l.classList.remove('open'); if (innerWidth <= 1180 && r.classList.contains('open') && !r.contains(e.target) && !e.target.closest('#btnRight') && !e.target.closest('.menu') && !e.target.closest('.scrimx')) r.classList.remove('open'); });
  window.addEventListener('beforeunload', () => { if (S.doc && S.recovery) PE.saveSession(); });
  showStart(); desktopSetup();
  PE.ensureCore().catch((e) => { toast(e.message, {err: true, ms: 30000}); const d = $('#dropcard p'); if (d) d.textContent = e.message; });
  window.addEventListener('error', (e) => { if (e && e.message && /ResizeObserver/.test(e.message)) return; });
}
PE.dockIcon = dockIcon;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
