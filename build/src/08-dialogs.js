/* 08-dialogs.js — signature, header/footer/decorations, properties (inspectors), protect, reduce size, create PDF from,
   page setup (resize/margins/n-up/booklet/interleave), add pages, compare, presentation, help, settings. */
(()=>{"use strict"; const PE = window.PE; const {S, V, T, Tf, h, $, ic, clamp, toast, LS, uid} = PE;
const L = () => window.PDFLib;
const lab = (text, el, style) => h('label', {style: Object.assign({display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}, style || {})}, text, el);
const inputF = (val, attrs = {}) => { const i = h('input', Object.assign({class: 'f', value: val == null ? '' : val}, attrs)); i.addEventListener('keydown', e => e.stopPropagation()); return i; };
const colorIn = (val) => h('input', {type: 'color', value: val, style: {width: '44px', height: '34px', border: '2px solid var(--line)', borderRadius: '6px', padding: 0}});
function sw(on, label, onChange) { const b = h('button', {class: 'sw', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label}); b.onclick = () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); onChange(v); }; return b; }
// ---- signature ---------------------------------------------------------------------------------------------
PE.signatureDialog = () => {
  if (!S.pages.length) return;
  const st = {mode: 'draw', color: '#1a2b6d', name: '', drawn: false, font: 0};
  const FONTS = ['"Snell Roundhand","Segoe Script","Brush Script MT",cursive', '"Bradley Hand","Segoe Print","Comic Sans MS",cursive', 'Georgia,"Times New Roman",serif'];
  const saved = LS.get('savedSig', null);
  const body = h('div'); let pad, ctx, typed;
  const render = () => {
    body.textContent = '';
    const seg = h('div', {class: 'seg', style: {marginBottom: '10px'}}); for (const [v, l] of [['draw', T('Draw', '手写')], ['type', T('Type', '输入')], ['image', T('Image', '图片')]]) seg.append(h('button', {class: st.mode === v ? 'on' : '', onclick: () => { st.mode = v; st.drawn = false; render(); api.refresh(); }}, l));
    const col = colorIn(st.color); col.oninput = () => { st.color = col.value; if (typed) typed.style.color = st.color; };
    body.append(seg, h('div', {class: 'row'}, h('span', {style: {fontWeight: 600, fontSize: '12.5px'}}, T('Ink colour', '墨水颜色')), col));
    if (st.mode === 'draw') {
      pad = h('canvas', {class: 'sigpad', 'aria-label': T('Signature drawing area', '签名书写区')}); body.append(pad);
      setTimeout(() => { const r = pad.getBoundingClientRect(); pad.width = r.width * 2; pad.height = r.height * 2; ctx = pad.getContext('2d'); ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = 5; }, 0);
      let down = false, last = null;
      pad.addEventListener('pointerdown', (e) => { down = true; pad.setPointerCapture(e.pointerId); const r = pad.getBoundingClientRect(); last = [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2]; ctx.strokeStyle = st.color; ctx.beginPath(); ctx.arc(last[0], last[1], 2.5, 0, 7); ctx.fillStyle = st.color; ctx.fill(); });
      pad.addEventListener('pointermove', (e) => { if (!down) return; const r = pad.getBoundingClientRect(); const p = [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2]; ctx.strokeStyle = st.color; ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; if (!st.drawn) { st.drawn = true; api.refresh(); } });
      pad.addEventListener('pointerup', () => { down = false; });
      body.append(h('div', {class: 'row', style: {marginTop: '8px'}}, h('button', {class: 'btn', onclick: () => { ctx.clearRect(0, 0, pad.width, pad.height); st.drawn = false; api.refresh(); }}, T('Clear', '清除')),
        saved ? h('button', {class: 'btn', onclick: () => useSaved()}, T('Use saved signature', '使用已保存的签名')) : null));
    } else if (st.mode === 'type') {
      const inp = inputF(st.name, {placeholder: T('Type your name', '输入你的名字'), 'aria-label': T('Type your name', '输入你的名字'), autofocus: true});
      typed = h('div', {class: 'sigtype', 'data-no-i18n': '', style: {fontFamily: FONTS[st.font], color: st.color}}, st.name || ' ');
      inp.oninput = () => { st.name = inp.value; typed.textContent = inp.value || ' '; api.refresh(); };
      const fs = h('div', {class: 'seg', style: {margin: '8px 0'}}); FONTS.forEach((f, k) => fs.append(h('button', {class: st.font === k ? 'on' : '', style: {fontFamily: f}, onclick: () => { st.font = k; typed.style.fontFamily = f; for (const b of fs.children) b.classList.toggle('on', b === fs.children[k]); }}, 'Signature')));
      body.append(inp, fs, typed); setTimeout(() => inp.focus(), 0);
    } else {
      body.append(h('button', {class: 'btn', onclick: () => PE.pickFile('image/png,image/jpeg,image/webp', async (f) => { api.close(); const {bytes, mime} = await PE.normaliseImage(f); const id = await PE.addAsset(bytes, mime); PE.placeAsset(id, 'sig'); })}, h('span', {html: ic('upload')}), T('Choose an image of your signature…', '选择签名图片…')), h('p', {class: 'note'}, T('A PNG with a transparent background looks best.', '透明背景的 PNG 效果最好。')));
    }
    const keep = h('input', {type: 'checkbox', id: 'sigkeep'}); body.append(st.mode !== 'image' ? h('label', {class: 'chk'}, keep, T('Remember this signature on this computer', '在本机记住此签名')) : null);
    body.append(h('p', {class: 'note'}, T('Places a picture of your signature on the page; it is not a cryptographic (certificate) signature.', '在页面上放置签名图片；它不是加密（证书）签名。')));
  };
  async function finish() {
    let c;
    if (st.mode === 'draw') { if (!st.drawn) return false; c = trimCanvas(pad); }
    else if (st.mode === 'type') { if (!st.name.trim()) return false; c = document.createElement('canvas'); const fx = c.getContext('2d'); const font = `120px ${FONTS[st.font]}`; fx.font = font; const w = Math.ceil(fx.measureText(st.name).width + 40); c.width = Math.min(4000, w); c.height = 180; const g = c.getContext('2d'); g.font = font; g.fillStyle = st.color; g.textBaseline = 'middle'; g.fillText(st.name, 20, 95); c = trimCanvas(c); }
    else return false;
    const blob = await new Promise(r => c.toBlob(r, 'image/png')); const bytes = new Uint8Array(await blob.arrayBuffer());
    if ($('#sigkeep') && $('#sigkeep').checked) { try { LS.set('savedSig', c.toDataURL('image/png')); } catch (e) {} }
    const id = await PE.addAsset(bytes, 'image/png'); PE.placeAsset(id, 'sig');
  }
  async function useSaved() { try { const bin = atob(saved.split(',')[1]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); api.close(); const id = await PE.addAsset(u, 'image/png'); PE.placeAsset(id, 'sig'); } catch (e) { PE.reportError(e); } }
  const api = PE.dialog({title: T('Add signature', '添加签名'), body: () => { render(); return body; }, buttons: [{label: T('Cancel', '取消')}, {label: T('Place signature', '放置签名'), key: 'place', primary: true, run: finish}]});
  api.refresh = () => { const b = api.buttons.place; if (b) b.disabled = !(st.mode === 'draw' ? st.drawn : st.mode === 'type' ? !!st.name.trim() : false); };
  api.refresh();
};
function trimCanvas(c) {
  const ctx = c.getContext('2d'); const d = ctx.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0) return c; const p = 8; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(c.width, x1 + p); y1 = Math.min(c.height, y1 + p);
  const o = document.createElement('canvas'); o.width = x1 - x0; o.height = y1 - y0; o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height); return o;
}
// ---- header / footer / page numbers / watermark ---------------------------------------------------------
PE.decorDialog = (focus) => {
  if (!S.pages.length) return;
  const d = JSON.parse(JSON.stringify(S.decor || {}));
  const DEF = {pageNumbers: {text: '{n} / {total}', pos: 'bc', size: 10, color: '#111111', startAt: 1, margin: 28}, header: {left: '', center: '{file}', right: '{date}', size: 9, color: '#333333', margin: 28}, footer: {left: '', center: '', right: 'Page {page} of {pages}', size: 9, color: '#333333', margin: 28},
    bates: {prefix: 'DOC-', digits: 6, start: 1, pos: 'br', size: 9, color: '#333333', margin: 28}, watermark: {text: 'CONFIDENTIAL', size: 64, angle: 45, opacity: 15, color: '#ff2d2d'}, border: {width: 2, inset: 18, color: '#111111'}, background: {color: '#fff8e0'}};
  if (focus === 'watermark' && !d.watermark) d.watermark = Object.assign({}, DEF.watermark);
  const body = h('div', null, h('p', {class: 'note', style: {marginTop: 0}}, T('Added to the pages on export; the page view shows a preview. Tokens: {n} {total} {file} {date} {time} {bates}', '导出时加到页面上；页面视图会显示预览。可用标记：{n} {total} {file} {date} {time} {bates}')));
  const secs = [['pageNumbers', T('Page numbers', '页码'), T('Add page numbers', '添加页码')], ['header', T('Header', '页眉'), T('Add header', '添加页眉')], ['footer', T('Footer', '页脚'), T('Add footer', '添加页脚')], ['bates', T('Bates numbering', 'Bates 编号'), T('Add Bates numbers', '添加 Bates 编号')],
    ['watermark', T('Watermark', '水印'), T('Add a watermark', '添加水印')], ['border', T('Page border', '页面边框'), T('Draw a border', '绘制边框')], ['background', T('Background and margins', '背景与边距'), T('Background colour (painted under the page content)', '背景颜色（绘制在页面内容下方）')]];
  const posSel = (o, k) => { const s = h('select', {class: 'f'}); for (const [v, l] of [['tl', T('Top left', '左上')], ['tc', T('Top centre', '中上')], ['tr', T('Top right', '右上')], ['bl', T('Bottom left', '左下')], ['bc', T('Bottom centre', '中下')], ['br', T('Bottom right', '右下')]]) s.append(h('option', {value: v, selected: o[k] === v ? true : null}, l)); s.onchange = () => { o[k] = s.value; }; return s; };
  const numIn = (o, k, attrs) => { const i = inputF(o[k], Object.assign({type: 'number'}, attrs || {})); i.oninput = () => { o[k] = parseFloat(i.value) || 0; }; return i; };
  const txtIn = (o, k, ph) => { const i = inputF(o[k], {placeholder: ph || ''}); i.setAttribute('data-no-i18n', ''); i.oninput = () => { o[k] = i.value; }; return i; };
  const colIn = (o, k) => { const c = colorIn(o[k] || '#000000'); c.oninput = () => { o[k] = c.value; }; return c; };
  for (const [k, title, swl] of secs) {
    const box = h('div', {class: 'dsec'}); const inner = h('div', {hidden: !d[k]});
    const fill = () => {
      inner.textContent = ''; const o = d[k]; if (!o) return;
      const famSel = (o2) => { const sl = h('select', {class: 'f'}); for (const [v, l] of [['sans', T('Sans', '无衬线')], ['serif', T('Serif', '衬线')], ['mono', T('Mono', '等宽')]]) sl.append(h('option', {value: v, selected: (o2.family || 'sans') === v ? true : null}, l)); sl.onchange = () => { o2.family = sl.value; }; return sl; };
      const presets = (o2, key, list) => { const r = h('div', {class: 'row'}); for (const v of list) r.append(h('button', {class: 'chip', 'data-no-i18n': '', onclick: () => { o2[key] = v; fill(); }}, v)); return r; };
      if (k === 'pageNumbers') inner.append(presets(o, 'text', ['{n}', 'Page {n}', 'Page {n} of {total}', '{n} / {total}', '— {n} —']),
        h('div', {class: 'grid2'}, lab(T('Font', '字体'), famSel(o)), lab(T('Margin (pt)', '边距（磅）'), numIn(o, 'margin', {min: 4, max: 200}))),
        lab(T('Text', '文字'), txtIn(o, 'text')), h('div', {class: 'grid2'}, lab(T('Position', '位置'), posSel(o, 'pos')), lab(T('Start at', '起始编号'), numIn(o, 'startAt', {min: 0})), lab(T('Size', '字号'), numIn(o, 'size', {min: 4, max: 72})), lab(T('Colour', '颜色'), colIn(o, 'color'))));
      if (k === 'header' || k === 'footer') inner.append(h('div', {class: 'grid2', style: {gridTemplateColumns: '1fr 1fr 1fr'}}, lab(T('Left', '左'), txtIn(o, 'left')), lab(T('Centre', '中'), txtIn(o, 'center')), lab(T('Right', '右'), txtIn(o, 'right'))), h('div', {class: 'grid2'}, lab(T('Size', '字号'), numIn(o, 'size', {min: 4, max: 72})), lab(T('Colour', '颜色'), colIn(o, 'color')), lab(T('Font', '字体'), famSel(o)), lab(T('Margin (pt)', '边距（磅）'), numIn(o, 'margin', {min: 4, max: 200}))));
      if (k === 'bates') inner.append(h('div', {class: 'grid2'}, lab(T('Prefix', '前缀'), txtIn(o, 'prefix')), lab(T('Digits', '位数'), numIn(o, 'digits', {min: 1, max: 12})), lab(T('Start at', '起始编号'), numIn(o, 'start', {min: 0})), lab(T('Position', '位置'), posSel(o, 'pos'))));
      if (k === 'watermark') inner.append(presets(o, 'text', ['CONFIDENTIAL', 'DRAFT', 'COPY', 'SAMPLE', 'DO NOT COPY', 'APPROVED']), lab(T('Watermark text', '水印文字'), txtIn(o, 'text')), h('div', {class: 'grid2'}, lab(T('Size', '字号'), numIn(o, 'size', {min: 8, max: 300})), lab(T('Angle', '角度'), numIn(o, 'angle', {min: -90, max: 90})), lab(T('Opacity (%)', '不透明度（%）'), numIn(o, 'opacity', {min: 5, max: 100})), lab(T('Colour', '颜色'), colIn(o, 'color'))));
      if (k === 'border') inner.append(h('div', {class: 'grid2'}, lab(T('Width (pt)', '宽度（磅）'), numIn(o, 'width', {min: 0.25, max: 40})), lab(T('Inset (pt)', '内缩（磅）'), numIn(o, 'inset', {min: 0, max: 200})), lab(T('Colour', '颜色'), colIn(o, 'color'))));
      if (k === 'background') { const em = inputF(d.extraMargin || 0, {type: 'number', min: 0, max: 288}); em.oninput = () => { d.extraMargin = clamp(parseFloat(em.value) || 0, 0, 288); }; inner.append(lab(T('Colour', '颜色'), colIn(o, 'color')), lab(T('Extra margin around every page (pt)', '每页四周增加的边距（磅）'), em), h('p', {class: 'note'}, T('Makes each page bigger; the content keeps its size.', '让每页变大；内容保持原尺寸。'))); }
      if (k === 'header' || k === 'footer' || k === 'pageNumbers') { const ai = h('button', {class: 'btn', style: {marginTop: '4px'}, onclick: () => PE.aiDecorSuggest(d, k, fill)}, h('span', {html: ic('claude')}), T('Suggest with Claude', '让 Claude 建议')); inner.append(ai); }
    };
    fill();
    const s = sw(!!d[k], swl, (v) => { d[k] = v ? (d[k] || Object.assign({}, DEF[k])) : null; inner.hidden = !v; fill(); });
    box.append(h('div', {class: 'cap'}, title), h('div', {class: 'row', style: {justifyContent: 'space-between', margin: '6px 0'}}, h('span', null, swl), s), inner);
    body.append(box);
  }
  const pg = inputF(Array.isArray(d.pages) ? d.pages.map(x => x + 1).join(',') : '', {placeholder: Tf(T('All (1-{n})', '全部（1-{n}）'), {n: S.pages.length}), 'aria-label': T('Pages', '页面')});
  body.append(h('div', {class: 'dsec'}, lab(T('Pages', '页面'), pg)));
  PE.dialog({title: T('Header, footer and page decorations', '页眉、页脚和页面装饰'), wide: false, body, buttons: [
    {label: T('Remove all', '全部移除'), run: () => { if (!S.decor) return; S.decor = null; PE.commit(T('Remove decorations', '移除页面装饰')); PE.refreshPages(); }},
    {label: T('Done', '完成'), primary: true, run: () => {
      const any = ['pageNumbers', 'header', 'footer', 'bates', 'watermark', 'border', 'background'].some(k => d[k]) || d.extraMargin;
      d.pages = pg.value.trim() ? PE.parseRanges(pg.value, S.pages.length) : 'all';
      const nd = any ? d : null; if (JSON.stringify(nd) === JSON.stringify(S.decor)) return;
      S.decor = nd; PE.commit(T('Header, footer, page numbers', '页眉页脚和页码')); PE.refreshPages(); }}]});
};
// ---- properties / inspectors ----------------------------------------------------------------------------
PE.propsDialog = async (tab) => {
  if (!S.pages.length) return;
  const src0 = PE.srcById(S.pages.find(p => !p.blank)?.s) || S.sources[0];
  let info = {}; try { const m = src0 ? await src0.pdf.getMetadata() : null; info = (m && m.info) || {}; src0 && (src0.meta = m); } catch (e) {}
  const cur = Object.assign({title: info.Title || '', author: info.Author || '', subject: info.Subject || '', keywords: info.Keywords || '', creator: info.Creator || '', producer: info.Producer || ''}, S.meta || {});
  const st = {tab: tab || 'desc'};
  const body = h('div'); const tabs = h('div', {class: 'tabs', role: 'tablist'}); const pane = h('div');
  const TABS = [['desc', T('Description', '描述')], ['pages', T('Pages', '页面')], ['fonts', T('Fonts', '字体')], ['attach', T('Attachments', '附件')], ['images', T('Images & annotations', '图片与注释')], ['size', T('Size analysis', '大小分析')], ['words', T('Word count', '字数统计')]];
  const fields = {};
  const render = async () => {
    tabs.textContent = ''; for (const [k, l] of TABS) tabs.append(h('button', {role: 'tab', 'aria-selected': String(st.tab === k), class: st.tab === k ? 'on' : '', onclick: () => { st.tab = k; render(); }}, l));
    pane.textContent = '';
    if (st.tab === 'desc') {
      for (const [k, l] of [['title', T('Title', '标题')], ['author', T('Author', '作者')], ['subject', T('Subject', '主题')], ['keywords', T('Keywords (comma-separated)', '关键词（逗号分隔）')], ['creator', T('Creator', '创建程序')], ['producer', T('Producer', '生成程序')]]) { const i = inputF(cur[k], {'aria-label': l, 'data-no-i18n': ''}); i.oninput = () => { cur[k] = i.value; }; fields[k] = i; pane.append(lab(l, i)); }
      const scrub = h('input', {type: 'checkbox', checked: S.scrubOnExport ? true : null}); scrub.onchange = () => { S.scrubOnExport = scrub.checked; };
      pane.append(h('div', {class: 'row'}, h('button', {class: 'btn', onclick: () => PE.aiMetaSuggest(cur, fields)}, h('span', {html: ic('claude')}), T('Suggest title, subject and keywords with Claude', '让 Claude 建议标题、主题和关键词'))),
        h('div', {class: 'dsec'}, h('span', {class: 'cap'}, T('Privacy', '隐私')), h('label', {class: 'chk'}, scrub, T('On export, remove all metadata, attachments and document scripts', '导出时删除所有元数据、附件和文档脚本'))));
      const facts = h('table', {class: 'kv'}); const fa = (k, v) => facts.append(h('tr', null, h('th', null, k), h('td', {'data-no-i18n': ''}, v)));
      fa(T('File', '文件'), S.doc.name); fa(T('Pages', '页数'), String(S.pages.length)); fa(T('Size', '大小'), PE.fmtBytes(src0 ? src0.size : 0));
      if (src0 && src0.meta) { fa(T('PDF version', 'PDF 版本'), src0.meta.info.PDFFormatVersion || '—'); fa(T('Created', '创建时间'), dateStr(info.CreationDate)); fa(T('Modified', '修改时间'), dateStr(info.ModDate)); fa('XMP', src0.meta.metadata ? T('Yes', '有') : T('No', '无')); fa(T('Encrypted', '加密'), src0.enc ? (src0.enc.method || T('Yes', '是')) : T('No', '否')); fa(T('Tagged', '带标签'), info.IsAcroFormPresent ? T('Form: yes', '表单：有') : '—'); }
      pane.append(h('div', {class: 'dsec'}, h('span', {class: 'cap'}, T('Document', '文档')), facts));
    } else if (st.tab === 'pages') {
      const t = h('table', {class: 'kv'}, h('tr', null, h('th', null, '#'), h('th', null, T('Size (pt)', '尺寸（磅）')), h('th', null, 'mm'), h('th', null, T('Rotation', '旋转')), h('th', null, T('Orientation', '方向'))));
      S.pages.slice(0, 1000).forEach((p, i) => { const g = PE.geomFor(p, 1); t.append(h('tr', null, h('td', null, i + 1), h('td', null, `${g.w.toFixed(1)} × ${g.h.toFixed(1)}`), h('td', null, `${Math.round(g.w / 72 * 25.4)} × ${Math.round(g.h / 72 * 25.4)}`), h('td', null, PE.pageGeom(p).rot + '°'), h('td', null, g.w > g.h ? T('Landscape', '横向') : T('Portrait', '纵向')))); });
      pane.append(t);
    } else {
      pane.append(h('p', {class: 'note'}, T('Reading the file…', '正在读取文件…')));
      try { const out = await inspectTab(st.tab, src0); pane.textContent = ''; pane.append(out); } catch (e) { pane.textContent = ''; pane.append(h('p', {class: 'note'}, PE.errMsg(e))); }
    }
  };
  body.append(tabs, pane); render();
  PE.dialog({title: T('Document properties', '文档属性'), wide: true, body, buttons: [{label: T('Cancel', '取消')}, {label: T('Done', '完成'), primary: true, run: () => {
    const m = {title: cur.title, author: cur.author, subject: cur.subject, keywords: cur.keywords, creator: cur.creator, producer: cur.producer};
    const orig = {title: info.Title || '', author: info.Author || '', subject: info.Subject || '', keywords: info.Keywords || '', creator: info.Creator || '', producer: info.Producer || ''};
    const changed = Object.keys(m).some(k => (m[k] || '') !== (orig[k] || '')); const nm = changed ? m : null;
    if (JSON.stringify(nm) !== JSON.stringify(S.meta)) { S.meta = nm; PE.commit(T('Edit metadata', '编辑元数据')); }
  }}]});
};
function dateStr(d) { const m = /^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(d || ''); return m ? `${m[1]}-${m[2] || '01'}-${m[3] || '01'} ${m[4] || '00'}:${m[5] || '00'}` : '—'; }
async function inspectTab(tab, src) {
  if (!src) return h('p', {class: 'note'}, '—');
  if (tab === 'attach') {
    const at = await src.pdf.getAttachments().catch(() => null); const list = h('div', {class: 'list'});
    const names = at ? Object.keys(at) : []; if (!names.length) return h('p', {class: 'note'}, T('No attached files.', '没有附件。'));
    for (const k of names.slice(0, 500)) { const a = at[k]; list.append(h('div', {class: 'li'}, h('span', {class: 'nm', 'data-no-i18n': ''}, a.filename || k), h('span', {class: 'meta'}, PE.fmtBytes(a.content ? a.content.length : 0)), h('button', {class: 'btn', onclick: () => PE.saveFile(PE.safeName(a.filename || k) + (/(\.[a-z0-9]{1,5})$/i.exec(a.filename || '') || [''])[0], a.content, 'application/octet-stream').catch(PE.reportError)}, T('Save', '保存')))); }
    return list;
  }
  const doc = await PE.libDocFor(src); const ctx = doc.context; const P = L();
  if (tab === 'fonts') {
    const seen = new Map(); const pages = doc.getPages();
    pages.slice(0, 800).forEach((pg, i) => { try { const res = pg.node.Resources(); const fd = res && res.lookup(P.PDFName.of('Font')); if (!(fd instanceof P.PDFDict)) return; for (const [k, ref] of fd.entries()) { const f = ctx.lookup(ref); if (!(f instanceof P.PDFDict)) continue; const name = (f.get(P.PDFName.of('BaseFont')) || k).toString().replace(/^\//, ''); const sub = (f.get(P.PDFName.of('Subtype')) || '').toString().replace(/^\//, '');
      let emb = false; const fdesc = (o) => { const d = o && ctx.lookup(o.get(P.PDFName.of('FontDescriptor'))); return d instanceof P.PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some(x => d.has(P.PDFName.of(x))); };
      if (sub === 'Type0') { const df = ctx.lookup(f.get(P.PDFName.of('DescendantFonts'))); const c = df instanceof P.PDFArray ? ctx.lookup(df.get(0)) : null; emb = fdesc(c); } else emb = sub === 'Type3' || fdesc(f);
      const e = seen.get(name) || {name, sub, emb, pages: []}; if (!e.pages.includes(i + 1)) e.pages.push(i + 1); seen.set(name, e); } } catch (e) {} });
    const t = h('table', {class: 'kv'}, h('tr', null, h('th', null, T('Font', '字体')), h('th', null, T('Type', '类型')), h('th', null, T('Embedded', '已嵌入')), h('th', null, T('Pages', '页面'))));
    for (const e of seen.values()) t.append(h('tr', null, h('td', {'data-no-i18n': ''}, e.name), h('td', null, e.sub), h('td', null, e.emb ? T('Yes', '是') : T('No', '否')), h('td', null, e.pages.slice(0, 12).join(', ') + (e.pages.length > 12 ? '…' : ''))));
    return seen.size ? t : h('p', {class: 'note'}, T('No fonts (the pages have no text, or it is scanned).', '没有字体（页面没有文字或是扫描件）。'));
  }
  if (tab === 'images' || tab === 'size') {
    let img = 0, imgB = 0, fontB = 0, contentB = 0, otherB = 0, objs = 0; const big = []; const fontsList = [];
    for (const [ref, o] of ctx.enumerateIndirectObjects()) { objs++; if (!(o instanceof P.PDFRawStream || o instanceof P.PDFStream)) continue; const len = o.contents ? o.contents.length : 0; const st = o.dict.get(P.PDFName.of('Subtype')); const ty = o.dict.get(P.PDFName.of('Type'));
      if (st && st.toString() === '/Image') { img++; imgB += len; big.push({ref: ref.toString(), w: +(o.dict.get(P.PDFName.of('Width')) || 0).toString(), h: +(o.dict.get(P.PDFName.of('Height')) || 0).toString(), len, f: String(o.dict.get(P.PDFName.of('Filter')) || '').replace(/\//g, ''), cs: (() => { const c = o.dict.get(P.PDFName.of('ColorSpace')); const cc = c instanceof P.PDFRef ? ctx.lookup(c) : c; return cc instanceof P.PDFArray ? String(cc.get(0)).replace('/', '') + (String(cc.get(0)) === '/ICCBased' ? ' (N=' + ((ctx.lookup(cc.get(1)) || {}).dict ? String(ctx.lookup(cc.get(1)).dict.get(P.PDFName.of('N'))) : '?') + ')' : '') : String(cc || (o.dict.get(P.PDFName.of('ImageMask')) ? 'ImageMask' : '—')).replace('/', ''); })()}); }
      else if (o.dict.has(P.PDFName.of('Length1')) || o.dict.has(P.PDFName.of('Length2')) || (st && /FontFile|Type1C|CIDFontType0C|OpenType/.test(st.toString()))) { fontB += len; fontsList.push(len); }
      else if (!ty && !st) contentB += len; else otherB += len; }
    if (tab === 'size') {
      const total = src.size; const t = h('table', {class: 'kv'}); const r = (k, v) => t.append(h('tr', null, h('th', null, k), h('td', null, PE.fmtBytes(v) + ' (' + Math.round(v / Math.max(1, total) * 100) + '%)')));
      r(T('Images', '图片'), imgB); r(T('Fonts', '字体'), fontB); r(T('Page content', '页面内容'), contentB); r(T('Other streams', '其他数据流'), otherB);
      big.sort((a, b) => b.len - a.len);
      const t2 = h('table', {class: 'kv'}, h('tr', null, h('th', null, T('Largest images', '最大的图片')), h('th', null, 'px'), h('th', null, T('Filter', '编码')), h('th', null, T('Colour space', '色彩空间')), h('th', null, T('Size', '大小'))));
      for (const b of big.slice(0, 10)) t2.append(h('tr', null, h('td', null, b.ref), h('td', null, b.w + '×' + b.h), h('td', null, b.f), h('td', null, b.cs), h('td', null, PE.fmtBytes(b.len))));
      return h('div', null, h('p', {class: 'note'}, Tf(T('{n} objects in {size}.', '{n} 个对象，共 {size}。'), {n: objs, size: PE.fmtBytes(total)})), t, h('div', {class: 'dsec'}, t2),
        h('p', {class: 'note'}, imgB > total * 0.5 ? T('Images are most of this file: File > Reduce file size can shrink them and keeps the text.', '图片占了文件的大部分：文件 > 减小文件大小可以压缩图片，并保留文字。') : T('Images are not the main part of this file; compression will save less.', '图片不是文件的主要部分，压缩效果有限。')));
    }
    let annCount = {}; const pages = doc.getPages(); pages.slice(0, 1000).forEach(pg => { const a = pg.node.Annots(); if (!a) return; for (let i = 0; i < a.size(); i++) { const d = ctx.lookup(a.get(i)); const s = d instanceof P.PDFDict ? String(d.get(P.PDFName.of('Subtype')) || '').replace('/', '') : '?'; annCount[s] = (annCount[s] || 0) + 1; } });
    const t = h('table', {class: 'kv'}); t.append(h('tr', null, h('th', null, T('Images', '图片')), h('td', null, String(img))));
    const csc = {}; for (const b of big) csc[b.cs] = (csc[b.cs] || 0) + 1; for (const k in csc) t.append(h('tr', null, h('th', null, T('Colour space', '色彩空间') + ': ' + k), h('td', null, String(csc[k]))));
    for (const k in annCount) t.append(h('tr', null, h('th', null, k), h('td', null, String(annCount[k]))));
    return t;
  }
  if (tab === 'words') {
    let words = 0, chars = 0, empty = 0, lines = 0; const per = [];
    for (let i = 0; i < Math.min(S.pages.length, 2000); i++) { const t = await PE.pageText(i); const w = (t.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).reduce((a, x) => a + (/[㐀-鿿぀-ヿ가-힯]/.test(x) ? x.replace(/[^㐀-鿿぀-ヿ가-힯]/g, '').length + (x.replace(/[㐀-鿿぀-ヿ가-힯]/g, '') ? 1 : 0) : 1), 0);
      words += w; chars += t.replace(/\s/g, '').length; lines += t ? t.split('\n').length : 0; if (!t.trim()) empty++; per.push(w); if (i % 20 === 19) await PE.yieldUI(); }
    const t = h('table', {class: 'kv'}); const r = (k, v) => t.append(h('tr', null, h('th', null, k), h('td', null, v)));
    r(T('Words', '字词'), words.toLocaleString()); r(T('Characters (no spaces)', '字符（不含空格）'), chars.toLocaleString()); r(T('Reading time', '阅读时间'), Math.max(1, Math.round(words / 238)) + ' min'); r(T('Speaking time', '朗读时间'), Math.max(1, Math.round(words / 150)) + ' min');
    r(T('Pages', '页数'), String(S.pages.length)); r(T('Words per page', '每页字词'), String(Math.round(words / Math.max(1, S.pages.length)))); r(T('Lines', '行数'), lines.toLocaleString()); r(T('Pages without text', '没有文字的页面'), String(empty));
    return h('div', null, t, empty ? h('p', {class: 'note'}, T('Pages without text are usually scans: Tools > Recognize text (OCR) adds a searchable text layer.', '没有文字的页面通常是扫描件：工具 > 识别文字（OCR）可以添加可搜索的文字层。')) : null);
  }
  return h('div');
}
// ---- protect ------------------------------------------------------------------------------------------------
PE.protectDialog = (mode) => {
  if (!S.pages.length) return;
  const DEFP = {printing: 'highResolution', modifying: false, copying: false, annotating: false, fillingForms: true, contentAccessibility: true, documentAssembly: false};
  const p = S.protect ? JSON.parse(JSON.stringify(S.protect)) : {userPassword: '', ownerPassword: '', algorithm: 'AES-256', restrict: mode === 'restrict', permissions: {}};
  if (!p.restrict || !p.permissions || !Object.keys(p.permissions).length) p.permissions = Object.assign({}, DEFP);
  if (mode === 'restrict') p.restrict = true;
  const pw = inputF(p.userPassword, {type: 'password', autocomplete: 'new-password', 'aria-label': T('Password', '密码')}), pw2 = inputF(p.userPassword, {type: 'password', autocomplete: 'new-password', 'aria-label': T('Confirm password', '确认密码')});
  const show = h('input', {type: 'checkbox'}); show.onchange = () => { pw.type = pw2.type = own.type = show.checked ? 'text' : 'password'; };
  const alg = h('select', {class: 'f'}); for (const [v, l] of [['AES-256', T('AES-256 (recommended)', 'AES-256（推荐）')], ['AES-128', T('AES-128 (older readers)', 'AES-128（较旧的阅读器）')]]) alg.append(h('option', {value: v, selected: p.algorithm === v ? true : null}, l));
  const own = inputF(p.ownerPassword || '', {type: 'password', autocomplete: 'new-password', 'aria-label': T('Owner password (optional)', '所有者密码（可选）')});
  const permBox = h('div', {hidden: !p.restrict}); const PERMS = [['printing', T('Allow: Print', '允许：打印')], ['hiprint', T('Allow: Print at full quality', '允许：高质量打印')], ['copying', T('Allow: Copy text and images', '允许：复制文字和图片')], ['modifying', T('Allow: Edit content', '允许：编辑内容')], ['annotating', T('Allow: Comment and annotate', '允许：注释和批注')], ['fillingForms', T('Allow: Fill in forms', '允许：填写表单')], ['documentAssembly', T('Allow: Insert, rotate and delete pages', '允许：插入、旋转和删除页面')], ['contentAccessibility', T('Allow: Screen readers', '允许：屏幕阅读器')]];
  const pv = {printing: !!p.permissions.printing, hiprint: p.permissions.printing === 'highResolution', copying: !!p.permissions.copying, modifying: !!p.permissions.modifying, annotating: !!p.permissions.annotating, fillingForms: !!p.permissions.fillingForms, documentAssembly: !!p.permissions.documentAssembly, contentAccessibility: p.permissions.contentAccessibility !== false};
  for (const [k, l] of PERMS) { const c = h('input', {type: 'checkbox', checked: pv[k] ? true : null}); c.onchange = () => { pv[k] = c.checked; }; permBox.append(h('label', {class: 'chk'}, c, l)); }
  permBox.append(lab(T('Owner password (needed to change the restrictions)', '所有者密码（修改限制时需要）'), own));
  const rs = h('input', {type: 'checkbox', checked: p.restrict ? true : null}); rs.onchange = () => { p.restrict = rs.checked; permBox.hidden = !rs.checked; };
  const err = h('div', {class: 'warnbox', role: 'alert', hidden: true});
  const body = h('div', null, lab(T('Password to open the file', '打开文件的密码'), pw), lab(T('Confirm password', '确认密码'), pw2), h('label', {class: 'chk'}, show, T('Show passwords', '显示密码')), lab(T('Encryption', '加密方式'), alg),
    h('label', {class: 'chk'}, rs, T('Restrict what readers can do', '限制读者的操作')), permBox, err,
    h('p', {class: 'note'}, T('AES-256 is written as the current standard (revision 6). Leave the open password empty to only restrict permissions; most readers honour restrictions but they are not strong protection.', 'AES-256 按当前标准（第 6 版）写入。打开密码留空则只限制权限；大多数阅读器会遵守限制，但限制本身不是强保护。')),
    h('p', {class: 'note'}, T('Protection is applied when you export. Keep your password safe: it cannot be recovered.', '保护在导出时生效。请保管好密码，它无法找回。')));
  const btns = [{label: T('Cancel', '取消')}];
  if (S.protect) btns.unshift({label: T('Remove protection', '取消保护'), run: () => { S.protect = null; PE.commit(T('Remove protection', '取消保护')); toast(T('The export will not be password-protected.', '导出的文件将不受密码保护。')); }});
  btns.push({label: T('Protect', '保护'), primary: true, run: () => {
    err.hidden = true; const u = pw.value; if (u !== pw2.value) { err.textContent = T('The passwords do not match.', '两次输入的密码不一致。'); err.hidden = false; return false; }
    if (!u && !p.restrict) { err.textContent = T('Enter a password, or choose restrictions.', '请输入密码，或选择限制。'); err.hidden = false; return false; }
    if (alg.value === 'AES-128' && (/[^\x00-\xff]/.test(u + own.value) || u.length > 32)) { err.textContent = T('AES-128 passwords must be Latin characters, at most 32. Use AES-256 for other passwords.', 'AES-128 的密码只能是拉丁字符，最多 32 个。其他密码请使用 AES-256。'); err.hidden = false; return false; }
    // QA r2: AES-256 passwords are limited to 127 UTF-8 bytes; say so here instead of failing later at export
    const tooLong = [u, own.value].some(x => { let t = x; try { t = t.normalize('NFKC'); } catch (e2) {} return new TextEncoder().encode(t).length > 127; });
    if (tooLong) { err.textContent = T('A password can be at most 127 bytes: about 127 Latin letters or 42 Chinese characters.', '密码最多 127 字节：约 127 个拉丁字母或 42 个汉字。'); err.hidden = false; return false; }
    const perms = p.restrict ? {printing: pv.printing ? (pv.hiprint ? 'highResolution' : 'lowResolution') : false, modifying: pv.modifying, copying: pv.copying, annotating: pv.annotating, fillingForms: pv.fillingForms, contentAccessibility: pv.contentAccessibility, documentAssembly: pv.documentAssembly} : {};
    S.protect = {userPassword: u, ownerPassword: own.value || undefined, algorithm: alg.value, restrict: p.restrict, permissions: perms};
    PE.commit(T('Protect', '保护')); toast(T('Protection will be applied when you export.', '导出时将应用保护。'));
  }});
  PE.dialog({title: mode === 'restrict' ? T('Restrict permissions', '限制权限') : S.protect ? T('Change password', '更改密码') : T('Protect PDF', '保护 PDF'), body, buttons: btns});
};
// ---- reduce file size -------------------------------------------------------------------------------------
PE.compressDialog = () => {
  if (!S.pages.length) return;
  const st = {preset: 'balanced'}; const res = h('div');
  const seg = h('div', {class: 'seg', style: {marginBottom: '10px'}});
  const opts = [['lossless', T('Lossless', '无损')], ['high', T('High quality', '高质量')], ['balanced', T('Balanced', '平衡')], ['small', T('Smallest', '最小')]];
  const draw = () => { seg.textContent = ''; for (const [v, l] of opts) seg.append(h('button', {class: st.preset === v ? 'on' : '', onclick: () => { st.preset = v; draw(); }}, l)); };
  draw();
  const body = h('div', null, seg, h('p', {class: 'note'}, T('Images are downsampled and re-encoded where they are sharper than needed (High 200 dpi, Balanced 144 dpi, Smallest 96 dpi). Text stays text, fonts stay embedded, links and bookmarks stay. Lossless only cleans up the file structure.', '图片在清晰度超出需要时会降采样并重新编码（高质量 200 dpi，平衡 144 dpi，最小 96 dpi）。文字仍是文字，字体仍然嵌入，链接和书签保留。无损只整理文件结构。')), res);
  let last = null;
  PE.dialog({title: T('Reduce file size', '减小文件大小'), body, buttons: [{label: T('Close', '关闭')}, {label: T('Compress', '压缩'), primary: true, run: async () => {
    const before = S.sources.reduce((a, s) => a + s.size, 0);
    await PE.withBusy(T('Compressing…', '正在压缩…'), async (b) => { const r = await PE.buildPdf({compress: st.preset, inputBytes: before, onProgress: b.progress, signal: b.signal}); last = r; });
    if (!last) return false;
    const after = last.bytes.length; const sav = before ? Math.round((1 - after / before) * 100) : 0;
    res.textContent = ''; const t = h('table', {class: 'kv'}, h('tr', null, h('th', null, T('Original', '原始')), h('th', null, T('Compressed', '压缩后')), h('th', null, T('Savings', '节省'))), h('tr', null, h('td', null, PE.fmtBytes(before)), h('td', null, PE.fmtBytes(after)), h('td', null, sav + '%')));
    const c = last.report.compress || {};
    res.append(h('div', {class: 'dsec'}, t, h('p', {class: 'note'}, Tf(T('{a} of {b} images re-encoded; {c} left as they were.', '{b} 张图片中重新编码了 {a} 张；{c} 张保持不变。'), {a: c.imagesRecompressed || 0, b: c.imagesTotal || 0, c: c.imagesSkipped || 0})),
      h('button', {class: 'btn primary', onclick: async () => { await PE.saveFile(PE.safeName(S.doc.name) + '-compressed.pdf', last.bytes, 'application/pdf').then(ok => { if (ok) { S.dirty = false; PE.updateStatus(); toast(T('Saved.', '已保存。')); } }).catch(PE.reportError); }}, h('span', {html: ic('export')}), T('Download', '下载'))));
    return false;
  }}]});
};
// ---- create PDF from ------------------------------------------------------------------------------------------
const CONV_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.md,.markdown,.html,.htm,.txt,.text,.docx,.xlsx,.pptx,application/pdf,image/*,text/*';
async function recordsFromFile(file, opts = {}) {
  const name = file.name || 'file'; const ext = (/\.([a-z0-9]+)$/i.exec(name) || [])[1]?.toLowerCase() || '';
  if (file.size > 1.5 * 1024 * 1024 * 1024) throw new Error(Tf(T('"{name}" is larger than 1.5 GB, which this app cannot hold in memory.', '"{name}" 超过 1.5 GB，本应用无法载入内存。'), {name}));
  const buf = new Uint8Array(await file.arrayBuffer()); const sn = PE.sniff(buf);
  if (ext === 'docx') await PE.needLib('mammoth'); else if (ext === 'xlsx') await PE.needLib('XLSX'); else if (ext === 'md' || ext === 'markdown') await PE.needLib('marked');
  let pdfBytes = null, pdfName = name;
  const conv = async (fn) => { const b = PE.busy(Tf(T('Converting {name}…', '正在转换 {name}…'), {name}), true); try { return await fn(b); } finally { PE.endBusy(); } };
  const copts = (b) => Object.assign({onProgress: b.progress, signal: b.signal, title: name.replace(/\.[^.]+$/, '')}, opts.convert || {});
  if (sn === 'pdf' || ext === 'pdf') pdfBytes = buf;
  else if (['png', 'jpg', 'gif', 'webp', 'bmp'].includes(sn) || /^(png|jpe?g|gif|webp|bmp)$/.test(ext)) { pdfBytes = await conv((b) => PE.convertTo.fromImages([{bytes: buf, mime: file.type || '', name}], Object.assign({}, copts(b), opts.images || {}))); pdfName = name.replace(/\.[^.]+$/, '') + '.pdf'; }
  else if (ext === 'docx') { pdfBytes = await conv((b) => PE.convertTo.fromDocx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), copts(b))); pdfName = name.replace(/\.[^.]+$/, '') + '.pdf'; }
  else if (ext === 'xlsx') { pdfBytes = await conv((b) => PE.convertTo.fromXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), copts(b))); pdfName = name.replace(/\.[^.]+$/, '') + '.pdf'; }
  else if (ext === 'pptx') { pdfBytes = await conv((b) => PE.convertTo.fromPptx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), copts(b))); pdfName = name.replace(/\.[^.]+$/, '') + '.pdf'; }
  else if (ext === 'md' || ext === 'markdown') { pdfBytes = await conv((b) => PE.convertTo.fromMarkdown(new TextDecoder().decode(buf), copts(b))); pdfName = name.replace(/\.[^.]+$/, '') + '.pdf'; }
  else if (ext === 'html' || ext === 'htm') { pdfBytes = await conv((b) => PE.convertTo.fromHTML(new TextDecoder().decode(buf), copts(b))); pdfName = name.replace(/\.[^.]+$/, '') + '.pdf'; }
  else if (ext === 'txt' || ext === 'text' || (file.type || '').startsWith('text/')) { pdfBytes = await conv((b) => PE.convertTo.fromText(buf, copts(b))); pdfName = name.replace(/\.[^.]+$/, '') + '.pdf'; }
  else throw new Error(Tf(T('"{name}" is not a file type this app can open. Use PDF, images, Word, Excel, PowerPoint, Markdown, HTML or text.', '"{name}" 不是本应用能打开的文件类型。请使用 PDF、图片、Word、Excel、PowerPoint、Markdown、HTML 或文本。'), {name}));
  const src = await PE.addSource(pdfBytes, pdfName);
  const recs = []; for (let i = 0; i < src.n; i++) recs.push(PE.newPageRec(src.id, i, null));
  return recs;
}
PE.recordsFromFile = recordsFromFile; PE.CONV_ACCEPT = CONV_ACCEPT;
PE.createDialog = (kind) => {
  const st = {src: kind || 'markdown', text: '', size: 'A4', family: 'sans', pn: true, margins: 54, base: 11, fit: 'inside', orient: 'auto', quality: 0.85, title: ''};
  const body = h('div'); const ta = h('textarea', {class: 'f', style: {minHeight: '220px', fontFamily: 'var(--mono)', fontSize: '12.5px'}, 'aria-label': T('Source text', '源文本'), 'data-no-i18n': ''}); ta.addEventListener('keydown', e => e.stopPropagation());
  const render = () => {
    body.textContent = '';
    const seg = h('div', {class: 'seg', style: {marginBottom: '10px'}}); for (const [v, l] of [['markdown', 'Markdown'], ['html', 'HTML'], ['text', T('Text', '文本')], ['file', T('From a file', '从文件')]]) seg.append(h('button', {class: st.src === v ? 'on' : '', onclick: () => { st.src = v; render(); }}, l));
    body.append(seg);
    if (st.src === 'file') body.append(h('p', {class: 'note'}, T('Images, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), Markdown, HTML and text files become real PDF pages with selectable text (images become one page each). Fidelity: headings, paragraphs, lists, tables, images and links are kept; Office fonts, colours and exact layout are approximated.', '图片、Word（.docx）、Excel（.xlsx）、PowerPoint（.pptx）、Markdown、HTML 和文本文件会变成可选择文字的真实 PDF 页面（图片每张一页）。保真度：保留标题、段落、列表、表格、图片和链接；Office 的字体、颜色和精确版式为近似。')),
      h('button', {class: 'btn', onclick: () => { api.close(); const co = convOpts(); PE.openFiles(null, {accept: CONV_ACCEPT, convert: co, images: co.images}); }}, h('span', {html: ic('upload')}), T('Choose files…', '选择文件…')));
    else { ta.placeholder = st.src === 'markdown' ? '# Title\n\nSome **bold** text…' : st.src === 'html' ? '<h1>Title</h1><p>…</p>' : T('Paste or type text…', '粘贴或输入文字…'); ta.value = st.text; ta.oninput = () => { st.text = ta.value; }; body.append(ta); }
    const ps = h('select', {class: 'f'}); for (const v of ['A4', 'Letter', 'Legal', 'A5'].concat(st.src === 'file' ? ['fit'] : [])) ps.append(h('option', {value: v, selected: st.size === v ? true : null}, v === 'fit' ? T('Fit image (images)', '适合图片（图片）') : v)); ps.onchange = () => { st.size = ps.value; };
    const ti = inputF(st.title || '', {placeholder: T('Title (optional)', '标题（可选）'), 'aria-label': T('Title (optional)', '标题（可选）')}); ti.oninput = () => { st.title = ti.value; };
    if (st.src !== 'file') body.append(lab(T('Title (optional)', '标题（可选）'), ti, {marginTop: '10px'}));
    if (st.src === 'file') { const sel2 = (k2, opts) => { const s2 = h('select', {class: 'f'}); for (const [v, l] of opts) s2.append(h('option', {value: v, selected: st[k2] === v ? true : null}, l)); s2.onchange = () => { st[k2] = s2.value; }; return s2; };
      const q = inputF(Math.round((st.quality || 0.85) * 100), {type: 'number', min: 40, max: 100}); q.oninput = () => { st.quality = clamp(+q.value || 85, 40, 100) / 100; };
      body.append(h('div', {class: 'cap', style: {marginTop: '12px'}}, T('Images: page setup', '图片：页面设置')), h('div', {class: 'grid2'}, lab(T('Orientation', '方向'), sel2('orient', [['auto', T('Auto', '自动')], ['portrait', T('Portrait', '纵向')], ['landscape', T('Landscape', '横向')]])), lab(T('Image placement', '图片位置'), sel2('fit', [['inside', T('Fit inside', '完整放入')], ['fill', T('Fill page', '铺满页面')]])), lab(T('Image quality (%)', '图片质量（%）'), q))); }
    const ff = h('select', {class: 'f'}); for (const [v, l] of [['sans', T('Sans', '无衬线')], ['serif', T('Serif', '衬线')], ['mono', T('Mono', '等宽')]]) ff.append(h('option', {value: v, selected: st.family === v ? true : null}, l)); ff.onchange = () => { st.family = ff.value; };
    const fs = inputF(st.base, {type: 'number', min: 7, max: 24}); fs.oninput = () => { st.base = clamp(+fs.value || 11, 7, 24); };
    const mg = inputF(st.margins, {type: 'number', min: 18, max: 108}); mg.oninput = () => { st.margins = clamp(+mg.value || 54, 18, 108); };
    const pn = h('input', {type: 'checkbox', checked: st.pn ? true : null}); pn.onchange = () => { st.pn = pn.checked; };
    body.append(h('div', {class: 'grid2', style: {marginTop: '10px'}}, lab(T('Page size', '纸张大小'), ps), lab(T('Font', '字体'), ff), lab(T('Font size', '字号'), fs), lab(T('Margins (pt)', '页边距（磅）'), mg)), h('label', {class: 'chk'}, pn, T('Page numbers', '页码')));
  };
  const convOpts = () => ({pageSize: st.size === 'fit' ? 'A4' : st.size, family: st.family, baseSize: st.base, margins: {t: st.margins, r: st.margins, b: st.margins, l: st.margins}, pageNumbers: st.pn, title: st.title || undefined, images: {pageSize: st.size, orientation: st.orient, fit: st.fit, margin: Math.min(72, st.margins / 2), quality: st.quality || 0.85}});
  render();
  const api = PE.dialog({title: T('Create PDF', '创建 PDF'), wide: true, body, buttons: [{label: T('Cancel', '取消')}, {label: T('Create PDF', '创建 PDF'), primary: true, run: async () => {
    if (st.src === 'file') return false;
    if (!st.text.trim()) { toast(T('Type or paste some content first.', '请先输入或粘贴内容。'), {err: true}); return false; }
    if (st.src === 'markdown') await PE.needLib('marked');
    const b = PE.busy(T('Creating the PDF…', '正在创建 PDF…'), true);
    try { const o = Object.assign(convOpts(), {onProgress: b.progress, signal: b.signal}); const bytes = st.src === 'markdown' ? await PE.convertTo.fromMarkdown(st.text, o) : st.src === 'html' ? await PE.convertTo.fromHTML(st.text, o) : await PE.convertTo.fromText(st.text, o);
      PE.endBusy(); await PE.openBytes(bytes, T('document', '文档') + '.pdf'); } finally { PE.endBusy(); }
  }}]});
};
// ---- page setup: resize / margins / n-up / booklet / interleave (rebuild then reopen as one undo step) -----
async function rebase(bytes, label) {
  const src = await PE.addSource(bytes, S.doc.name);
  S.pages = []; for (let i = 0; i < src.n; i++) S.pages.push(PE.newPageRec(src.id, i, null));
  S.fields = {}; S.newFields = []; S.decor = null; S.outline = null; S.meta = null; S.cur = 0; S.sel.clear(); S.pageSel.clear();
  PE.commit(label); PE.refreshPages({keepScroll: false});
}
PE.rebase = rebase;
PE.pageSetupDialog = (tab) => {
  if (!S.pages.length) return;
  const st = {tab: tab || 'resize', size: 'A4', fit: 'contain', t: 15, r: 15, b: 15, l: 15, mmode: 'enlarge', per: 4, paper: 'A4', orient: 'auto', margin: 6, gap: 4, order: 'across', border: false, bmargin: 0, gutter: 0, reverse: true};
  const SIZES = {A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224]};
  const MM = 72 / 25.4; const body = h('div'); const pane = h('div');
  const tabs = h('div', {class: 'tabs'});
  const n = (k, attrs) => { const i = inputF(st[k], Object.assign({type: 'number'}, attrs || {})); i.oninput = () => { st[k] = parseFloat(i.value) || 0; }; return i; };
  const sel = (k, opts) => { const s = h('select', {class: 'f'}); for (const [v, l] of opts) s.append(h('option', {value: v, selected: String(st[k]) === String(v) ? true : null}, l)); s.onchange = () => { st[k] = s.value; }; return s; };
  const sizes = Object.keys(SIZES).map(k => [k, k]);
  const render = () => {
    tabs.textContent = ''; for (const [k, l] of [['resize', T('Resize', '调整尺寸')], ['margins', T('Margins', '边距')], ['nup', T('N-up', '多页合一')], ['booklet', T('Booklet', '小册子')], ['interleave', T('Front & back scans', '正反面扫描合并')]]) tabs.append(h('button', {class: st.tab === k ? 'on' : '', onclick: () => { st.tab = k; render(); }}, l));
    pane.textContent = '';
    if (st.tab === 'resize') pane.append(h('div', {class: 'grid2'}, lab(T('Paper', '纸张'), sel('size', sizes)), lab(T('Fit', '适应方式'), sel('fit', [['contain', T('Whole page visible', '整页可见')], ['cover', T('Fill the page', '铺满页面')], ['stretch', T('Stretch', '拉伸')]]))), h('p', {class: 'note'}, T('Content, links and annotations are scaled with the page.', '内容、链接和注释随页面一起缩放。')));
    if (st.tab === 'margins') pane.append(h('div', {class: 'grid2'}, lab(T('Top (mm)', '上（毫米）'), n('t')), lab(T('Right (mm)', '右（毫米）'), n('r')), lab(T('Bottom (mm)', '下（毫米）'), n('b')), lab(T('Left (mm)', '左（毫米）'), n('l'))), lab(T('Mode', '方式'), sel('mmode', [['enlarge', T('Enlarge pages', '放大页面')], ['shrink', T('Keep size, shrink content', '保持尺寸，缩小内容')]])));
    if (st.tab === 'nup') pane.append(h('div', {class: 'grid2'}, lab(T('Pages per sheet', '每张纸页数'), sel('per', [2, 4, 6, 8, 9, 16].map(v => [v, String(v)]))), lab(T('Paper', '纸张'), sel('paper', [['same', T('Same as pages', '与页面相同')], ...sizes])), lab(T('Orientation', '方向'), sel('orient', [['auto', T('Auto', '自动')], ['portrait', T('Portrait', '纵向')], ['landscape', T('Landscape', '横向')]])), lab(T('Order', '顺序'), sel('order', [['across', T('Across ⟶', '横向 ⟶')], ['down', T('Down ↓', '纵向 ↓')]])), lab(T('Margin (mm)', '边距（毫米）'), n('margin')), lab(T('Gap (mm)', '间距（毫米）'), n('gap'))),
      (() => { const c = h('input', {type: 'checkbox'}); c.onchange = () => { st.border = c.checked; }; return h('label', {class: 'chk'}, c, T('Draw a thin border', '绘制细边框')); })(), h('p', {class: 'note'}, T('Builds a new layout: links and annotations on the pages are not kept (text stays text).', '生成新版式：页面上的链接和注释不保留（文字仍是文字）。')));
    if (st.tab === 'booklet') pane.append(h('div', {class: 'grid2'}, lab(T('Paper', '纸张'), sel('paper', [['same', T('Same as pages', '与页面相同')], ...sizes])), lab(T('Margin (mm)', '边距（毫米）'), n('bmargin')), lab(T('Gutter (mm)', '装订线（毫米）'), n('gutter'))), h('p', {class: 'note'}, T('Pages are arranged for saddle-stitch printing (padded to a multiple of 4). Print double-sided, flip on the short edge.', '按骑马钉印刷排列页面（补足到 4 的倍数）。双面打印，短边翻转。')));
    if (st.tab === 'interleave') pane.append(h('p', {class: 'note'}, T('The current document holds the fronts. Choose the PDF with the backs; pages are merged front, back, front, back…', '当前文档是正面。选择包含背面的 PDF；页面将按正、反、正、反……合并。')), (() => { const c = h('input', {type: 'checkbox', checked: st.reverse ? true : null}); c.onchange = () => { st.reverse = c.checked; }; return h('label', {class: 'chk'}, c, T('Reverse the back pages (scanned last page first)', '反转背面页（扫描时最后一页在前）')); })(), (() => { const c = h('input', {type: 'checkbox'}); c.onchange = () => { st.swap = c.checked; }; return h('label', {class: 'chk'}, c, T('Swap fronts and backs', '交换正面和背面')); })());
  };
  body.append(tabs, pane); render();
  PE.dialog({title: T('Page setup', '页面设置'), body, buttons: [{label: T('Cancel', '取消')}, {label: T('Apply', '应用'), primary: true, run: async () => {
    const tabNow = st.tab; let backs = null;
    if (tabNow === 'interleave') { backs = await new Promise(res => { const inp = $('#fileOpen'); inp.multiple = false; inp.value = ''; inp.onchange = () => { inp.onchange = null; res(inp.files[0] || null); }; inp.click(); }); if (!backs) return false; }
    await PE.withBusy(T('Applying page setup…', '正在应用页面设置…'), async (b) => {
      const r = await PE.buildPdf({protect: false, onProgress: (f, l) => b.progress(f * 0.6, l), signal: b.signal});
      const doc = await L().PDFDocument.load(r.bytes, {updateMetadata: false}); let out;
      const paper = (k) => st[k] === 'same' ? null : SIZES[st[k]];
      if (tabNow === 'resize') { await PE.decor.resize(doc, 'all', {size: SIZES[st.size], fit: st.fit}); out = await doc.save({useObjectStreams: true}); }
      else if (tabNow === 'margins') { await PE.decor.margins(doc, 'all', {t: st.t * MM, r: st.r * MM, b: st.b * MM, l: st.l * MM, mode: st.mmode}); out = await doc.save({useObjectStreams: true}); }
      else if (tabNow === 'nup') out = await PE.decor.nup(doc, {perSheet: +st.per, paper: paper('paper'), orientation: st.orient, margin: st.margin * MM, gap: st.gap * MM, order: st.order, border: st.border, signal: b.signal});
      else if (tabNow === 'booklet') out = await PE.decor.booklet(doc, {paper: paper('paper') ? [paper('paper')[1], paper('paper')[0]] : null, margin: st.bmargin * MM, gutter: st.gutter * MM, signal: b.signal});
      else if (tabNow === 'interleave') { const bb = new Uint8Array(await backs.arrayBuffer()); const bd = await L().PDFDocument.load(bb, {updateMetadata: false}); out = st.swap ? await PE.decor.interleave(bd, doc, {reverseBacks: st.reverse, signal: b.signal}) : await PE.decor.interleave(doc, bd, {reverseBacks: st.reverse, signal: b.signal}); }
      b.progress(0.9, ''); await rebase(out, {resize: T('Resize pages', '调整页面尺寸'), margins: T('Add margins', '添加边距'), nup: T('N-up', '多页合一'), booklet: T('Booklet', '小册子'), interleave: T('Merge front & back scans', '合并正反面扫描')}[tabNow]);
    });
  }}]});
};
// ---- add pages (merge) ----------------------------------------------------------------------------------------
PE.addPagesDialog = () => {
  if (!S.pages.length) { PE.openFiles(); return; }
  const st = {where: 'end'};
  const seg = h('div', {class: 'seg'}); const draw = () => { seg.textContent = ''; for (const [v, l] of [['after', T('After the current page', '当前页之后')], ['start', T('At the start', '开头')], ['end', T('At the end', '末尾')]]) seg.append(h('button', {class: st.where === v ? 'on' : '', onclick: () => { st.where = v; draw(); }}, l)); }; draw();
  PE.dialog({title: T('Add pages from PDF (merge)', '从 PDF 插入页面（合并）'), body: h('div', null, h('p', {class: 'note', style: {marginTop: 0}}, T('Choose one or more PDFs or images. Their pages are added with their bookmarks, links, form fields and annotations.', '选择一个或多个 PDF 或图片。它们的页面会连同书签、链接、表单域和注释一起添加。')), seg),
    buttons: [{label: T('Cancel', '取消')}, {label: T('Choose files…', '选择文件…'), primary: true, run: () => {
      const inp = $('#fileAny'); inp.accept = '.pdf,application/pdf,image/*,.docx,.xlsx,.pptx,.md,.html,.htm,.txt'; inp.multiple = true; inp.value = '';
      inp.onchange = async () => { const files = [...inp.files]; inp.onchange = null; if (!files.length) return; const after = st.where === 'start' ? -1 : st.where === 'after' ? S.cur : S.pages.length - 1; await PE.pageCmd.insertFromFiles(files, after); };
      inp.click(); }}]});
};
// ---- compare -----------------------------------------------------------------------------------------------
PE.compareDialog = () => {
  if (!S.pages.length) return;
  const inp = $('#fileOpen'); inp.multiple = false; inp.value = '';
  inp.onchange = async () => {
    const f = inp.files[0]; inp.onchange = null; if (!f) return;
    let other; try { const bytes = new Uint8Array(await f.arrayBuffer()); other = (await PE.loadPdfjs(bytes, f.name)).pdf; } catch (e) { PE.reportError(e); return; }
    const st = {view: 'side', page: 0}; const n = Math.max(S.pages.length, other.numPages);
    const body = h('div'); const list = h('div', {class: 'list'}); const view = h('div', {style: {display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap', minHeight: '200px'}});
    const scores = new Array(n).fill(null); const texts = [];
    const renderTo = async (pdfOrRec, isMine, i, scale) => { const c = document.createElement('canvas'); try { let page, vp; if (isMine) { const rec = S.pages[i]; if (!rec) return null; if (rec.blank) { const g = PE.geomFor(rec, scale); c.width = g.w; c.height = g.h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return c; } page = await PE.getPage(PE.srcById(rec.s), rec.i); vp = PE.makeViewport(rec, scale); } else { if (i >= other.numPages) return null; page = await other.getPage(i + 1); vp = page.getViewport({scale}); }
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await page.render({canvasContext: x, viewport: vp}).promise; return c; } catch (e) { return null; } };
    const diff = (a, b) => { if (!a || !b) return {pct: 100, img: null}; const w = Math.min(a.width, b.width), hh = Math.min(a.height, b.height); const da = a.getContext('2d').getImageData(0, 0, w, hh).data, db = b.getContext('2d').getImageData(0, 0, w, hh).data; const out = document.createElement('canvas'); out.width = w; out.height = hh; const ox = out.getContext('2d'); const id = ox.createImageData(w, hh); let cnt = 0;
      for (let k = 0; k < da.length; k += 4) { const d = Math.abs(da[k] - db[k]) + Math.abs(da[k + 1] - db[k + 1]) + Math.abs(da[k + 2] - db[k + 2]); const g = (da[k] + da[k + 1] + da[k + 2]) / 3; if (d > 60) { cnt++; id.data[k] = 230; id.data[k + 1] = 30; id.data[k + 2] = 30; id.data[k + 3] = 255; } else { id.data[k] = id.data[k + 1] = id.data[k + 2] = 200 + g / 5; id.data[k + 3] = 255; } }
      ox.putImageData(id, 0, 0); const extra = Math.abs(a.width * a.height - b.width * b.height); return {pct: Math.round((cnt + extra) / Math.max(a.width * a.height, b.width * b.height) * 1000) / 10, img: out}; };
    const show = async () => {
      view.textContent = h('span', {class: 'note'}, '…').textContent; const a = await renderTo(null, true, st.page, 0.8), b = await renderTo(null, false, st.page, 0.8); view.textContent = '';
      const d = diff(a, b); scores[st.page] = d.pct; drawList();
      const fr = (c, label) => h('figure', {style: {margin: 0, textAlign: 'center'}}, c || h('div', {class: 'note', style: {width: '200px'}}, T('No page', '无此页')), h('figcaption', {class: 'note'}, label));
      clearInterval(st.blinkT); if (st.view === 'side') view.append(fr(a, T('Current document', '当前文档')), fr(b, f.name));
      else if (st.view === 'overlay') { const o = document.createElement('canvas'); const drawO = () => { if (a && b) { o.width = Math.max(a.width, b.width); o.height = Math.max(a.height, b.height); const x = o.getContext('2d'); x.globalAlpha = 1; x.drawImage(a, 0, 0); x.globalAlpha = st.alpha == null ? 0.5 : st.alpha; x.drawImage(b, 0, 0); } }; drawO();
        const rg = h('input', {type: 'range', min: 0, max: 100, value: Math.round((st.alpha == null ? 0.5 : st.alpha) * 100), 'aria-label': T('Changed PDF opacity', '对比 PDF 的不透明度')}); rg.oninput = () => { st.alpha = +rg.value / 100; drawO(); };
        view.append(h('div', null, h('div', {class: 'range'}, T('Changed PDF opacity', '对比 PDF 的不透明度'), rg), fr(o, T('Overlay', '叠加')))); }
      else if (st.view === 'blink') { const holder = h('div'); view.append(fr(holder, T('Blink: alternates the two versions', '闪烁：交替显示两个版本'))); let k = 0; clearInterval(st.blinkT); const sw2 = () => { holder.textContent = ''; holder.append((k++ % 2 ? b : a) || h('span')); }; sw2(); st.blinkT = setInterval(() => { if (!holder.isConnected) { clearInterval(st.blinkT); return; } sw2(); }, 600); }
      else view.append(fr(d.img, Tf(T('{p}% of pixels differ', '{p}% 的像素不同'), {p: d.pct})));
    };
    const drawList = () => { list.textContent = ''; for (let i = 0; i < n; i++) list.append(h('button', {class: 'li link', style: {width: '100%', textAlign: 'left', fontWeight: i === st.page ? 800 : 500}, onclick: () => { st.page = i; show(); }}, Tf(T('Page {n}', '第 {n} 页'), {n: i + 1}) + (scores[i] == null ? '' : ' · ' + scores[i] + '%'))); };
    const seg = h('div', {class: 'seg', style: {marginBottom: '10px'}}); const drawSeg = () => { seg.textContent = ''; for (const [v, l] of [['side', T('Side', '并排')], ['overlay', T('Overlay', '叠加')], ['blink', T('Blink', '闪烁')], ['diff', T('Diff', '差异')]]) seg.append(h('button', {class: st.view === v ? 'on' : '', onclick: () => { st.view = v; drawSeg(); show(); }}, l)); }; drawSeg();
    const explain = h('button', {class: 'btn', onclick: async () => { const tA = [], tB = []; for (let i = 0; i < Math.min(n, 60); i++) { tA.push(await PE.pageText(i)); try { const p = await other.getPage(i + 1); const tc = await p.getTextContent(); tB.push(tc.items.map(it => it.str).join(' ')); } catch (e) { tB.push(''); } } PE.aiCompare(tA, tB, f.name); }}, h('span', {html: ic('claude')}), T('Explain the differences with Claude', '让 Claude 解释差异'));
    body.append(h('div', {style: {display: 'flex', gap: '14px', flexWrap: 'wrap'}}, h('div', {style: {width: '160px', flex: 'none', maxHeight: '60vh', overflow: 'auto'}}, list), h('div', {style: {flex: 1, minWidth: '240px'}}, seg, view)), h('div', {class: 'dsec'}, explain, h('p', {class: 'note'}, T('The picture comparison is pixel-based; Claude compares the words.', '图片对比基于像素；Claude 对比文字内容。'))));
    drawList(); show(); void texts;
    PE.dialog({title: T('Compare files', '比较文件'), wide: true, body, onClose: () => { try { other.destroy(); } catch (e) {} }, buttons: [{label: T('Close', '关闭'), primary: true}]});
  };
  inp.click();
};
// ---- presentation -----------------------------------------------------------------------------------------
PE.present = async () => {
  if (!S.pages.length) return;
  let pi = S.cur; const box = h('div', {id: 'present', tabindex: '0', role: 'dialog', 'aria-label': T('Presentation mode', '演示模式')}); const info = h('div', {class: 'pinfo'}); document.body.append(box);
  const draw = async () => { const rec = S.pages[pi]; const g = PE.geomFor(rec, 1); const sc = Math.min(innerWidth / g.w, innerHeight / g.h) * Math.min(2, devicePixelRatio || 1); const c = document.createElement('canvas'); const gg = PE.geomFor(rec, sc); c.width = gg.w; c.height = gg.h; c.style.width = gg.w / Math.min(2, devicePixelRatio || 1) + 'px'; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    if (!rec.blank) { const page = await PE.getPage(PE.srcById(rec.s), rec.i); await page.render({canvasContext: x, viewport: PE.makeViewport(rec, sc), transform: [1, 0, 0, 1, -gg.ox, -gg.oy]}).promise; }
    box.textContent = ''; box.append(c, info); info.textContent = Tf(T('Slide {n} of {total} · ← → to navigate · F for full screen · Esc to exit', '第 {n} 张，共 {total} 张 · ← → 翻页 · F 全屏 · Esc 退出'), {n: pi + 1, total: S.pages.length}); };
  const close = () => { box.remove(); try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {} PE.scrollToPage(pi); };
  box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); if (pi < S.pages.length - 1) { pi++; draw(); } } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); if (pi > 0) { pi--; draw(); } } else if (e.key.toLowerCase() === 'f') { try { box.requestFullscreen(); } catch (x) {} } });
  box.addEventListener('click', (e) => { if (e.clientX > innerWidth / 2) { if (pi < S.pages.length - 1) { pi++; draw(); } } else if (pi > 0) { pi--; draw(); } });
  box.focus(); await draw();
};
// ---- help & settings --------------------------------------------------------------------------------------------
PE.helpDialog = () => {
  const K = PE.sc; const rows = [[K('⌘O'), T('Open a PDF', '打开 PDF')], [K('⌘S'), T('Export PDF', '导出 PDF')], [K('⌘⇧Y'), T('Ask Claude (open or close the panel)', '询问 Claude（打开或关闭面板）')], [K('⌘K'), T('Tools launcher (search every command)', '工具启动器（搜索所有命令）')],
    [K('⌘Z') + ' / ' + K('⌘⇧Z'), T('Undo / Redo', '撤销 / 恢复')], [K('⌘C') + ' / ' + K('⌘V') + ' / ' + K('⌘D'), T('Copy / Paste / Duplicate objects', '复制 / 粘贴 / 创建副本')], ['Delete', T('Delete selection', '删除所选')], [K('⌘A'), T('Select all on page', '全选本页')],
    [K('⌘F'), T('Search text', '查找文字')], [K('⌘+') + ' / ' + K('⌘−') + ' / ' + K('⌘0'), T('Zoom in / out / actual size', '放大 / 缩小 / 实际大小')], ['PgUp / PgDn', T('Previous / next page', '上一页 / 下一页')], ['← ↑ → ↓', T('Nudge 1 pt (Shift: 10 pt)', '微移 1 磅（Shift：10 磅）')], ['Esc', T('Deselect, back to Select', '取消选择，回到选择工具')],
    ['V E T P H R X W S F', T('Select, Edit text, Add text, Pen, Highlight, Rectangle, Redact, White-out, Stamp, Form field', '选择、编辑文字、添加文字、画笔、高亮、矩形、密文、涂白、图章、表单域')], [K('⌘⇧O'), T('Organize pages (grid)', '整理页面（网格）')], [K('⌘⇧P') + ' / F5', T('Presentation mode', '演示模式')]];
  const t = h('table', {class: 'kv'}); for (const [k, v] of rows) t.append(h('tr', null, h('td', {class: 'mono', style: {whiteSpace: 'nowrap'}}, k), h('td', null, v)));
  const lim = [T('Real annotations: highlight, underline, strikethrough, pen, highlighter, shapes, comments, stamps and links are standard PDF annotations that other readers show and can delete.', '真正的注释：高亮、下划线、删除线、画笔、荧光笔、形状、注释、图章和链接都是标准 PDF 注释，其他阅读器可显示并删除。'),
    T('Redaction removes the text, image pixels and links under the boxes from the file; the rest of the page keeps its text.', '密文会从文件中删除框下的文字、图片像素和链接；页面其余部分保留文字。'),
    T('Edit existing text replaces a line: the old words are covered (or erased from the file if you choose), and the new text is drawn on top. Paragraphs do not reflow.', '编辑现有文字是替换一行：旧文字被遮盖（或按你的选择从文件中删除），新文字画在上面。段落不会重新排版。'),
    T('Page operations keep bookmarks, internal links, metadata, form fields and annotations.', '页面操作保留书签、内部链接、元数据、表单域和注释。'),
    T('Text in other scripts (Chinese and more) is written as real, searchable text with small built-in glyph images; it looks soft at very high zoom.', '其他文字（中文等）写成真实、可搜索的文字，字形为内置的小图片；放得很大时会略显模糊。'),
    T('Signatures are images, not certificate-based digital signatures. Existing digital signatures become invalid when a signed file is changed.', '签名是图片，不是基于证书的数字签名。修改已签名的文件会使原有的数字签名失效。'),
    T('XFA forms and PDF JavaScript are not supported (scripts never run). Printing: export, then print from your PDF reader.', '不支持 XFA 表单和 PDF JavaScript（脚本从不运行）。打印：先导出，再在 PDF 阅读器中打印。'),
    T('Everything runs on this computer. Claude only sees what you send it from the Claude panel or an AI command.', '所有处理都在本机完成。Claude 只会看到你从 Claude 面板或 AI 命令发送的内容。')];
  PE.dialog({title: T('PDF Editor help', 'PDF 编辑器帮助'), wide: true, body: h('div', null, h('span', {class: 'cap'}, T('Keyboard shortcuts', '键盘快捷键')), t, h('div', {class: 'dsec'}, h('span', {class: 'cap'}, T('What is supported, and honest limits', '支持的功能与如实说明的限制')), h('ul', null, lim.map(x => h('li', null, x))))), buttons: [{label: T('Close', '关闭'), primary: true}]});
};
PE.settingsDialog = () => {
  const theme = LS.get('theme', 'system');
  const seg = h('div', {class: 'seg'}); const drawT = (cur) => { seg.textContent = ''; for (const [v, l] of [['light', T('Light', '浅色')], ['dark', T('Dark', '深色')], ['system', T('System', '跟随系统')]]) seg.append(h('button', {class: cur === v ? 'on' : '', onclick: () => { LS.set('theme', v); PE.applyTheme(); drawT(v); }}, l)); }; drawT(theme);
  let langCur = 'auto'; try { langCur = localStorage.getItem('appstore.lang') || 'auto'; } catch (e) {}
  const lang = h('select', {class: 'f'}); for (const [v, l] of [['auto', T('Same as the system', '跟随系统')], ['en', 'English'], ['zh', '中文']]) lang.append(h('option', {value: v, selected: langCur === v ? true : null}, l));
  lang.onchange = () => { try { if (lang.value === 'auto') localStorage.removeItem('appstore.lang'); else localStorage.setItem('appstore.lang', lang.value); } catch (e) {} toast(T('The language changes the next time the app opens.', '下次打开应用时切换语言。')); };
  const rec = sw(LS.get('rememberRecent', true), T('Recent files', '最近的文件'), v => { LS.set('rememberRecent', v); });
  const cop = sw(S.recovery, T('Keep a recovery copy in this browser', '在本浏览器保留恢复副本'), v => { S.recovery = v; LS.set('recovery', v); if (v) PE.saveSession(); });
  const body = h('div', null, h('div', {class: 'dsec'}, h('span', {class: 'cap'}, T('Theme', '主题')), seg), h('div', {class: 'dsec'}, lab(T('Language', '语言'), lang)),
    h('div', {class: 'dsec'}, h('div', {class: 'row', style: {justifyContent: 'space-between'}}, h('span', null, T('Remember recent files (names, sizes and small thumbnails)', '记住最近的文件（名称、大小和小缩略图）')), rec), h('button', {class: 'link', onclick: () => { LS.set('recent', []); toast(T('Recent files cleared.', '已清除最近的文件。')); }}, T('Clear recent files', '清除最近的文件'))),
    h('div', {class: 'dsec'}, h('div', {class: 'row', style: {justifyContent: 'space-between'}}, h('span', null, T('Keep a recovery copy of open documents on this computer', '在本机保留打开文档的恢复副本')), cop), h('p', {class: 'note'}, T('Kept in this browser only; never synced or sent.', '只保存在本浏览器中，从不同步或发送。'))),
    h('div', {class: 'dsec'}, h('button', {class: 'btn danger', onclick: async () => { const ok = await PE.confirmDlg(T('Erase all local data', '清除所有本地数据'), T('This deletes recovery copies, recent files, saved signature and settings stored by this app on this computer. It cannot be undone.', '这会删除本应用在本机保存的恢复副本、最近文件、已保存的签名和设置。此操作无法撤销。'), T('Erase', '清除'), {danger: true}); if (!ok) return; const ss = await PE.listSessions(); for (const s of ss) await PE.deleteSession(s.id); try { for (const k of Object.keys(localStorage)) if (k.startsWith('pdfed.')) localStorage.removeItem(k); } catch (e) {} toast(T('Local data erased.', '本地数据已清除。')); }}, T('Erase all local data', '清除所有本地数据'))));
  PE.dialog({title: T('Settings', '设置'), body, buttons: [{label: T('Done', '完成'), primary: true}]});
};
PE.applyTheme = () => { const t = LS.get('theme', 'system'); if (t === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t); };
})();
