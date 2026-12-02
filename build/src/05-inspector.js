/* 05-inspector.js — the right panel: page panel (size, rotation, crop, document), tool settings, selected object. */
(()=>{"use strict"; const PE = window.PE; const {S, V, T, Tf, h, $, ic, clamp, toast, uid} = PE;
const cfg = PE.toolCfg;
const sec = (title, ...kids) => h('div', {class: 'sec'}, h('h4', null, h('span', {class: 'cap'}, title)), ...kids);
function num(label, val, on, o = {}) {
  const inp = h('input', {class: 'f', type: 'number', step: o.step || 'any', min: o.min, max: o.max, value: val == null ? '' : +(+val).toFixed(o.dp == null ? 1 : o.dp), 'aria-label': label, id: o.id || null});
  inp.addEventListener('change', () => { let v = parseFloat(inp.value); if (!isFinite(v)) return; if (o.min != null) v = Math.max(+o.min, v); if (o.max != null) v = Math.min(+o.max, v); on(v); });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) inp.blur(); e.stopPropagation(); });
  return h('label', null, label, inp);
}
function color(label, val, on) {
  const c = h('input', {type: 'color', value: /^#[0-9a-f]{6}$/i.test(val) ? val : '#000000', 'aria-label': label});
  const t = h('input', {class: 'f mono', value: (val || '#000000').toUpperCase(), 'aria-label': label + ' hex', maxlength: 7});
  c.addEventListener('input', () => { t.value = c.value.toUpperCase(); }); c.addEventListener('change', () => on(c.value));
  t.addEventListener('change', () => { const v = t.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { const x = v[0] === '#' ? v : '#' + v; c.value = x; on(x.toLowerCase()); } else t.value = c.value.toUpperCase(); });
  t.addEventListener('keydown', (e) => e.stopPropagation());
  return h('label', null, label, h('div', {class: 'color'}, c, t));
}
function select(label, val, opts, on) {
  const s = h('select', {class: 'f', 'aria-label': label}); for (const [v, l] of opts) s.append(h('option', {value: v, selected: v === val ? true : null}, l));
  s.addEventListener('change', () => on(s.value)); return h('label', null, label, s);
}
function range(label, val, min, max, step, on, fmt) {
  const out = h('span', {class: 'mono'}, fmt ? fmt(val) : val); const r = h('input', {type: 'range', min, max, step, value: val, 'aria-label': label});
  r.addEventListener('input', () => { out.textContent = fmt ? fmt(+r.value) : r.value; }); r.addEventListener('change', () => on(+r.value));
  return h('div', {style: {marginBottom: '8px'}}, h('div', {class: 'range'}, h('span', {style: {flex: 1}}, label), out), h('div', {class: 'range'}, r));
}
function check(label, val, on) { const c = h('input', {type: 'checkbox', checked: val ? true : null}); c.addEventListener('change', () => on(c.checked)); return h('label', {class: 'chk'}, c, label); }
const row = (...k) => h('div', {class: 'row'}, ...k);
const FONTS = () => [['sans', T('Helvetica (sans-serif)', 'Helvetica（无衬线）')], ['serif', T('Times (serif)', 'Times（衬线）')], ['mono', T('Courier (monospace)', 'Courier（等宽）')]];
function commitObj(label) { PE.commit(label || T('Change', '修改')); PE.redrawSel(); }
/* visual geometry (pt, origin top-left of the page as shown, zoom 1) */
function visRect(pi, r) { const rec = S.pages[pi]; const g = PE.geomFor(rec, 1); return PE.rectToView(g, r); }
function setVisRect(pi, o, key, v) {
  const rec = S.pages[pi]; const g = PE.geomFor(rec, 1); const b = PE.rectToView(g, o.rect);
  if (key === 'x') b.left = v; if (key === 'y') b.top = v; if (key === 'w') b.width = Math.max(2, v); if (key === 'h') b.height = Math.max(2, v);
  const nr = PE.viewToRect(g, b.left, b.top, b.width, b.height);
  if (o.cover && (key === 'x' || key === 'y')) { const dx = nr[0] - o.rect[0], dy = nr[1] - o.rect[1]; o.cover = [o.cover[0] + dx, o.cover[1] + dy, o.cover[2] + dx, o.cover[3] + dy]; }
  o.rect = nr;
}
function geomRows(pi, o) {
  const b = visRect(pi, o.rect);
  return [row(num(T('X (pt)', 'X（磅）'), b.left, v => { setVisRect(pi, o, 'x', v); commitObj(T('Move', '移动')); }), num(T('Y (pt)', 'Y（磅）'), b.top, v => { setVisRect(pi, o, 'y', v); commitObj(T('Move', '移动')); })),
    row(num(T('Width (pt)', '宽度（磅）'), b.width, v => { setVisRect(pi, o, 'w', v); commitObj(T('Resize', '调整大小')); }, {min: 2}), num(T('Height (pt)', '高度（磅）'), b.height, v => { setVisRect(pi, o, 'h', v); commitObj(T('Resize', '调整大小')); }, {min: 2}))];
}
const opacityRow = (o) => range(T('Opacity', '不透明度'), o.opacity == null ? 100 : o.opacity, 5, 100, 1, v => { o.opacity = v; commitObj(); }, v => v + '%');
function objHeader(title) {
  const b = (icn, lab, fn) => h('button', {class: 'ib', title: lab, 'aria-label': lab, html: ic(icn), onclick: fn});
  return h('h4', null, h('span', {class: 'cap'}, title), b('front', T('Bring to front', '置于顶层'), () => PE.objCmd.front()), b('back', T('Send to back', '置于底层'), () => PE.objCmd.back()),
    b('copy', T('Duplicate', '创建副本'), () => PE.objCmd.duplicate()), b('trash', T('Delete', '删除'), () => PE.objCmd.delete()));
}
function objPanel(f) {
  const {o, pi} = f; const box = h('div', {class: 'sec'});
  const TITLES = {text: T('Text', '文字'), edit: T('Text', '文字'), freetext: T('Text box', '文本框'), image: T('Image', '图片'), sig: T('Signature', '签名'), pen: T('Drawing', '绘图'), hlpen: T('Drawing', '绘图'),
    hl: T('Highlight', '高亮'), ul: T('Underline', '下划线'), st: T('Strikethrough', '删除线'), rect: T('Rectangle', '矩形'), ellipse: T('Ellipse', '椭圆'), line: T('Line', '直线'), arrow: T('Arrow', '箭头'),
    note: T('Comment', '注释'), link: T('Link', '链接'), redact: T('Redaction', '密文'), whiteout: T('White-out', '涂白'), stamp: T('Stamp', '图章'), field: T('Form field', '表单域')};
  box.append(objHeader(TITLES[o.t] || o.t));
  if (o.t === 'text' || o.t === 'edit' || o.t === 'freetext') {
    const ta = h('textarea', {class: 'f', id: 'insp-first', 'aria-label': T('Text', '文字'), 'data-no-i18n': ''}); ta.value = o.text || '';
    ta.addEventListener('change', () => { o.text = ta.value; const pv = V.views[pi]; if (pv) PE.fitTextBox(pv, o); commitObj(T('Edit text', '编辑文字')); });
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    box.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}}, T('Text', '文字'), ta));
    box.append(row(select(T('Font', '字体'), o.font || 'sans', FONTS(), v => { o.font = v; commitObj(); }), num(T('Size (pt)', '字号（磅）'), o.size || 12, v => { o.size = v; const pv = V.views[pi]; if (pv) PE.fitTextBox(pv, o); commitObj(); }, {min: 4, max: 300, step: 0.5})));
    const tg = (k, icn, lab) => { const b = h('button', {class: 'ib' + (o[k] ? ' on' : ''), title: lab, 'aria-label': lab, 'aria-pressed': String(!!o[k]), html: icn}); b.onclick = () => { o[k] = !o[k]; commitObj(); }; return b; };
    const al = (v, lab) => { const b = h('button', {class: 'ib' + ((o.align || 'left') === v ? ' on' : ''), title: lab, 'aria-label': lab, html: `<svg class="i" viewBox="0 0 24 24"><path d="${v === 'left' ? 'M4 6h16M4 10h10M4 14h16M4 18h10' : v === 'center' ? 'M4 6h16M7 10h10M4 14h16M7 18h10' : 'M4 6h16M10 10h10M4 14h16M10 18h10'}"/></svg>`}); b.onclick = () => { o.align = v; commitObj(); }; return b; };
    box.append(h('div', {class: 'row'}, tg('b', '<b>B</b>', T('Bold', '加粗')), tg('i', '<i>I</i>', T('Italic', '倾斜')), tg('u', '<u>U</u>', T('Underline', '下划线')), tg('s', '<s>S</s>', T('Strikethrough', '删除线')), h('span', {class: 'sep'}), al('left', T('Align left', '左对齐')), al('center', T('Align centre', '居中')), al('right', T('Align right', '右对齐'))));
    box.append(row(color(T('Text colour', '文字颜色'), o.color || '#000000', v => { o.color = v; commitObj(); })));
    box.append(range(T('Line spacing', '行距'), o.lh || 1.3, 0.8, 3, 0.05, v => { o.lh = v; commitObj(); }, v => (+v).toFixed(2)));
    box.append(range(T('Letter spacing', '字间距'), o.ls || 0, -2, 20, 0.1, v => { o.ls = v; commitObj(); }, v => (+v).toFixed(1) + ' pt'));
    if (o.t !== 'edit') box.append(check(T('Background box', '背景框'), !!o.bg, v => { o.bg = v ? '#ffffff' : null; commitObj(); }));
    if (o.t === 'edit') {
      box.append(row(color(T('Background', '背景'), o.bg || '#ffffff', v => { o.bg = v; commitObj(); })));
      const b = h('button', {class: 'btn', style: {width: '100%'}}, o.erase ? T('Keep the original text in the file', '在文件中保留原文字') : T('Also erase the original from the file', '同时从文件中删除原文字'));
      b.onclick = () => { o.erase = !o.erase; commitObj(o.erase ? T('Erase original text', '删除原文字') : T('Keep original text', '保留原文字')); };
      box.append(b, h('p', {class: 'note'}, o.erase ? T('On export the original words are removed from the page content (only that text, the rest of the page stays as it is).', '导出时会从页面内容中删除原来的文字（仅这些文字，页面其他内容保持不变）。') : T('The original words are covered by a box in the background colour; they stay in the file underneath.', '原文字被背景色方框遮盖，仍保留在文件中。')));
    }
    box.append(...geomRows(pi, o), opacityRow(o));
  } else if (o.t === 'image' || o.t === 'sig') {
    if (o.t === 'sig') { box.append(h('p', {class: 'note'}, T('A signature placed here is a picture of your signature, not a certificate-based digital signature.', '这里放置的是签名的图片，不是基于证书的数字签名。')));
      box.append(h('button', {class: 'btn', style: {width: '100%', marginBottom: '10px'}, onclick: () => placeEveryPage(o, pi)}, T('Place on every page', '放到每一页'))); }
    box.append(...geomRows(pi, o), opacityRow(o));
  } else if (o.t === 'pen' || o.t === 'hlpen') {
    box.append(row(color(T('Colour', '颜色'), o.color, v => { o.color = v; commitObj(); })), range(T('Width', '粗细'), o.width || 2, 0.5, 40, 0.5, v => { o.width = v; commitObj(); }, v => v + ' pt'), opacityRow(o));
  } else if (o.t === 'hl' || o.t === 'ul' || o.t === 'st') {
    box.append(row(color(T('Colour', '颜色'), o.color, v => { o.color = v; commitObj(); })), opacityRow(o));
    box.append(h('p', {class: 'note'}, T('Saved as a standard PDF annotation: other PDF readers show it and can delete it.', '保存为标准 PDF 注释：其他 PDF 阅读器可以显示并删除它。')));
  } else if (o.t === 'rect' || o.t === 'ellipse') {
    box.append(row(color(T('Outline colour', '边框颜色'), o.color, v => { o.color = v; commitObj(); })), range(T('Outline width', '边框粗细'), o.width || 2, 0, 40, 0.5, v => { o.width = v; commitObj(); }, v => v + ' pt'),
      check(T('Fill', '填充'), !!o.fill, v => { o.fill = v; commitObj(); }), o.fill ? row(color(T('Fill colour', '填充颜色'), o.fillColor || '#ffe14d', v => { o.fillColor = v; commitObj(); })) : null, ...geomRows(pi, o), opacityRow(o));
  } else if (o.t === 'line' || o.t === 'arrow') {
    const sg = h('div', {class: 'seg', style: {marginBottom: '8px'}}); for (const [v, l] of [['line', T('Line', '直线')], ['arrow', T('Arrow', '箭头')]]) sg.append(h('button', {class: o.t === v ? 'on' : '', onclick: () => { o.t = v; commitObj(); }}, l));
    box.append(sg, row(color(T('Colour', '颜色'), o.color, v => { o.color = v; commitObj(); })), range(T('Width', '粗细'), o.width || 2, 0.5, 40, 0.5, v => { o.width = v; commitObj(); }, v => v + ' pt'), opacityRow(o));
  } else if (o.t === 'note') {
    const ta = h('textarea', {class: 'f', id: 'insp-note', placeholder: T('Write a comment', '写一条注释'), 'aria-label': T('Comment', '注释'), 'data-no-i18n': ''}); ta.value = o.text || '';
    ta.addEventListener('change', () => { o.text = ta.value; commitObj(T('Edit comment', '编辑注释')); }); ta.addEventListener('keydown', (e) => e.stopPropagation());
    box.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px'}}, T('Comment', '注释'), ta), row(color(T('Icon colour', '图标颜色'), o.color || '#ffd84d', v => { o.color = v; commitObj(); })));
  } else if (o.t === 'link') {
    const mode = o.page ? 'page' : 'url';
    const sg = h('div', {class: 'seg', style: {marginBottom: '8px'}}); for (const [v, l] of [['url', T('Web address', '网址')], ['page', T('Page in this file', '本文件中的页面')]]) sg.append(h('button', {class: mode === v ? 'on' : '', onclick: () => { if (v === 'page') { o.page = o.page || 1; o.uri = null; } else { o.page = null; o.uri = o.uri || 'https://'; } commitObj(); }}, l));
    box.append(sg);
    if (mode === 'url') { const u = h('input', {class: 'f', id: 'insp-first', value: o.uri || 'https://', 'aria-label': T('Link address', '链接地址'), 'data-no-i18n': ''}); u.addEventListener('keydown', e => e.stopPropagation());
      u.addEventListener('change', () => { const v = u.value.trim(); const ok = PE.safeUrl(v) || PE.safeUrl('https://' + v); if (!ok) { toast(T('Use a web address that starts with https://, http:// or mailto:', '请使用以 https://、http:// 或 mailto: 开头的地址'), {err: true}); return; } o.uri = ok; commitObj(T('Edit link', '编辑链接')); });
      box.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}}, T('Link address', '链接地址'), u)); }
    else box.append(row(num(T('Page number', '页码'), o.page, v => { o.page = clamp(Math.round(v), 1, S.pages.length); commitObj(T('Edit link', '编辑链接')); }, {min: 1, max: S.pages.length, dp: 0, id: 'insp-first'})));
    box.append(...geomRows(pi, o));
  } else if (o.t === 'redact') {
    box.append(h('p', {class: 'note'}, T('Everything under this box (text, image pixels, drawings fully inside, links and form fields) is removed from the file when you export.', '导出时，此框下的所有内容（文字、图片像素、完全在框内的图形、链接和表单域）都会从文件中删除。')), ...geomRows(pi, o));
  } else if (o.t === 'whiteout') {
    box.append(row(color(T('Colour', '颜色'), o.color || '#ffffff', v => { o.color = v; commitObj(); })), h('p', {class: 'note'}, T('White-out only covers. The text underneath stays in the file and can still be copied. Use Redact to remove it.', '涂白只是遮盖，下面的文字仍在文件中，仍可被复制。要删除请使用密文。')), ...geomRows(pi, o));
  } else if (o.t === 'stamp') {
    const lab = h('input', {class: 'f', value: o.label || '', 'aria-label': T('Stamp text', '图章文字'), 'data-no-i18n': ''}); lab.addEventListener('keydown', e => e.stopPropagation());
    lab.addEventListener('change', () => { o.label = lab.value.trim().slice(0, 40) || 'APPROVED'; commitObj(); });
    box.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}}, T('Stamp text', '图章文字'), lab), row(color(T('Colour', '颜色'), o.color || '#2e7d32', v => { o.color = v; commitObj(); })), ...geomRows(pi, o), opacityRow(o));
  } else if (o.t === 'field') {
    const nm = h('input', {class: 'f', id: 'insp-first', value: o.name, 'aria-label': T('Field name', '域名称'), 'data-no-i18n': ''}); nm.addEventListener('keydown', e => e.stopPropagation());
    nm.addEventListener('change', () => { const v = nm.value.trim().replace(/[.\s]+/g, '_').slice(0, 60); if (v) { o.name = v; commitObj(T('Rename field', '重命名表单域')); } });
    box.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}}, T('Field name', '域名称'), nm),
      row(select(T('Type', '类型'), o.ftype, fieldTypes(), v => { o.ftype = v; if (v === 'dropdown' && !o.options.length) o.options = ['Option 1', 'Option 2']; commitObj(); })));
    if (o.ftype === 'dropdown' || o.ftype === 'radio') { const ta = h('textarea', {class: 'f', 'aria-label': T('Options (one per line)', '选项（每行一个）'), 'data-no-i18n': ''}); ta.value = (o.options || []).join('\n'); ta.addEventListener('keydown', e => e.stopPropagation());
      ta.addEventListener('change', () => { o.options = ta.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 200); commitObj(); });
      box.append(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}}, o.ftype === 'radio' ? T('Export value', '导出值') : T('Options (one per line)', '选项（每行一个）'), ta)); }
    box.append(...geomRows(pi, o), h('p', {class: 'note'}, T('Written as a real AcroForm field when you export; other PDF readers can fill it in.', '导出时写成真正的 AcroForm 表单域，其他 PDF 阅读器可以填写。')));
  }
  return box;
}
const fieldTypes = () => [['text', T('Text field', '文本域')], ['checkbox', T('Checkbox', '复选框')], ['radio', T('Radio button', '单选按钮')], ['dropdown', T('Dropdown', '下拉列表')]];
function placeEveryPage(o, pi) {
  const base = visRect(pi, o.rect); let n = 0;
  S.pages.forEach((rec, k) => { if (k === pi) return; const g = PE.geomFor(rec, 1); const c = JSON.parse(JSON.stringify(o)); c.id = uid();
    c.rect = PE.viewToRect(g, Math.min(base.left, g.w - base.width), Math.min(base.top, g.h - base.height), base.width, base.height); rec.objs.push(c); n++; });
  if (n) { PE.commit(T('Place signature on every page', '签名放到每一页')); PE.redrawSel(); toast(Tf(T('Placed on {n} more pages.', '已放到另外 {n} 页。'), {n})); }
}
function toolPanel(tool) {
  const c = cfg[tool]; const save = () => { PE.saveToolCfg(); };
  const title = {text: T('Text settings', '文字设置'), pen: T('Pen settings', '画笔设置'), hlpen: T('Highlighter settings', '荧光笔设置'), highlight: T('Highlight settings', '高亮设置'), underline: T('Underline settings', '下划线设置'),
    strike: T('Strikethrough settings', '删除线设置'), rect: T('Rectangle settings', '矩形设置'), ellipse: T('Ellipse settings', '椭圆设置'), line: T('Line settings', '直线设置'), arrow: T('Arrow settings', '箭头设置'),
    stamp: T('Stamp settings', '图章设置'), field: T('Form field settings', '表单域设置'), comment: T('Comment settings', '注释设置')}[tool];
  if (tool === 'redact') return PE.redactPanel();
  if (!c || !title) return null;
  const kids = [];
  if (tool === 'text') kids.push(row(color(T('Colour', '颜色'), c.color, v => { c.color = v; save(); })), row(select(T('Font', '字体'), c.font, FONTS(), v => { c.font = v; save(); }), num(T('Size (pt)', '字号（磅）'), c.size, v => { c.size = v; save(); }, {min: 4, max: 200})));
  if (['pen', 'hlpen', 'line', 'arrow', 'rect', 'ellipse'].includes(tool)) kids.push(row(color(tool === 'hlpen' ? T('Highlight colour', '高亮颜色') : T('Colour', '颜色'), c.color, v => { c.color = v; save(); })), range(T('Stroke width', '线条粗细'), c.width, 0.5, 40, 0.5, v => { c.width = v; save(); }, v => v + ' pt'));
  if (['highlight', 'underline', 'strike'].includes(tool)) kids.push(row(color(tool === 'highlight' ? T('Highlight colour', '高亮颜色') : T('Colour', '颜色'), c.color, v => { c.color = v; save(); })));
  if (tool === 'rect' || tool === 'ellipse') kids.push(check(T('Fill with colour', '填充颜色'), c.fill, v => { c.fill = v; save(); PE.renderInspector(); }), c.fill ? row(color(T('Fill colour', '填充颜色'), c.fillColor, v => { c.fillColor = v; save(); })) : null);
  if (['pen', 'hlpen', 'highlight', 'underline', 'strike', 'rect', 'ellipse', 'line', 'arrow'].includes(tool)) kids.push(range(T('Opacity', '不透明度'), c.opacity, 5, 100, 1, v => { c.opacity = v; save(); }, v => v + '%'));
  if (tool === 'comment') kids.push(row(color(T('Icon colour', '图标颜色'), c.color, v => { c.color = v; save(); })));
  if (tool === 'stamp') { const sel = h('select', {class: 'f', 'aria-label': T('Stamp', '图章')}); for (const l of ['APPROVED', 'NOT APPROVED', 'DRAFT', 'FINAL', 'CONFIDENTIAL', 'FOR COMMENT', 'RECEIVED', 'PAID', 'VOID']) sel.append(h('option', {value: l, selected: l === c.label ? true : null}, l));
    sel.setAttribute('data-no-i18n', ''); sel.onchange = () => { c.label = sel.value; save(); }; kids.push(h('label', {style: {display: 'block', fontWeight: 600, fontSize: '12.5px', marginBottom: '8px'}}, T('Stamp', '图章'), sel), row(color(T('Colour', '颜色'), c.color, v => { c.color = v; save(); }))); }
  if (tool === 'field') kids.push(row(select(T('Type', '类型'), c.ftype, fieldTypes(), v => { c.ftype = v; save(); })));
  if (tool === 'highlight') kids.push(h('p', {class: 'note'}, T('Select words to highlight exactly those words. Highlights are saved as real PDF annotations.', '选中文字即可精确高亮这些文字。高亮会保存为真正的 PDF 注释。')));
  return sec(title, ...kids);
}
PE.saveToolCfg = () => PE.LS.set('toolCfg', cfg);
function pagePanel() {
  const pi = S.cur; const rec = S.pages[pi]; if (!rec) return h('div');
  const g = PE.pageGeom(rec); const rot = g.rot; const vw = rot % 180 ? g.h : g.w, vh = rot % 180 ? g.w : g.h;
  const mm = (v) => Math.round(v / 72 * 25.4);
  const out = [];
  const crop = rec.crop || {t: 0, r: 0, b: 0, l: 0};
  const setCrop = (k, v) => { const c = Object.assign({t: 0, r: 0, b: 0, l: 0}, rec.crop || {}); c[k] = clamp(v, 0, (k === 't' || k === 'b' ? vh : vw) / 2 - 1); rec.crop = (c.t || c.r || c.b || c.l) ? c : null; PE.commit(T('Crop page', '裁剪页面')); PE.refreshPages(); };
  out.push(sec(Tf(T('Page {n} of {total}', '第 {n} 页，共 {total} 页'), {n: pi + 1, total: S.pages.length}),
    h('div', {class: 'note mono', style: {marginTop: 0}}, `${vw.toFixed(1)} × ${vh.toFixed(1)} pt (${mm(vw)} × ${mm(vh)} mm)`),
    h('div', {class: 'row', style: {marginTop: '10px'}}, h('span', {class: 'cap', style: {flex: 1}}, Tf(T('Rotation {d}°', '旋转 {d}°'), {d: rot})),
      h('button', {class: 'btn', title: T('Rotate page left', '页面向左旋转'), 'aria-label': T('Rotate page left', '页面向左旋转'), html: ic('rotl'), onclick: () => PE.pageCmd.rotate([pi], -90)}),
      h('button', {class: 'btn', title: T('Rotate page right', '页面向右旋转'), 'aria-label': T('Rotate page right', '页面向右旋转'), html: ic('rotr'), onclick: () => PE.pageCmd.rotate([pi], 90)})),
    h('div', {class: 'cap', style: {margin: '12px 0 8px'}}, T('Crop (points trimmed from each edge)', '裁剪（每边裁掉的磅数）')),
    row(num(T('Top', '上'), crop.t, v => setCrop('t', v), {min: 0}), num(T('Bottom', '下'), crop.b, v => setCrop('b', v), {min: 0})),
    row(num(T('Left', '左'), crop.l, v => setCrop('l', v), {min: 0}), num(T('Right', '右'), crop.r, v => setCrop('r', v), {min: 0})),
    h('div', {class: 'row'}, h('button', {class: 'btn', onclick: () => { const c = rec.crop; S.pages.forEach(p => { p.crop = c ? Object.assign({}, c) : null; }); PE.commit(T('Crop all pages', '裁剪所有页面')); PE.refreshPages(); }}, T('Apply to all pages', '应用到所有页面')),
      h('button', {class: 'link', onclick: () => { if (!rec.crop) return; rec.crop = null; PE.commit(T('Reset crop', '重置裁剪')); PE.refreshPages(); }}, T('Reset', '重置'))),
    h('button', {class: 'btn', style: {width: '100%', marginBottom: '6px'}, onclick: () => detectMargins(pi)}, T('Detect white margins', '检测白边')),
    h('p', {class: 'note'}, T('The crop only hides the page edges (CropBox); nothing is deleted. Use Redact to remove content.', '裁剪只隐藏页面边缘（CropBox），不会删除内容。要删除内容请使用密文。'))));
  const nred = rec.objs.filter(o => o.t === 'redact').length;
  if (nred) out.push(h('div', {class: 'sec'}, h('div', {class: 'warnbox'}, h('span', {html: ic('warn')}), h('span', null, Tf(T('{n} redactions on this page. On export only what is under the boxes is removed; the rest of the page keeps its text, links and quality.', '本页有 {n} 处密文。导出时只删除框下的内容，页面其余部分保留文字、链接和画质。'), {n: nred})))));
  // existing annotations of the file on this page
  const pv = V.views[pi]; const anns = (pv && pv.anns || []).filter(a => a.subtype && !['Link', 'Widget', 'Popup'].includes(a.subtype));
  if (anns.length) {
    const list = h('div', {class: 'list'});
    for (const a of anns) { const del = (rec.delAnn || []).includes(a.id);
      list.append(h('div', {class: 'li'}, h('span', {class: 'nm', 'data-no-i18n': ''}, a.subtype + (a.contentsObj && a.contentsObj.str ? ': ' + a.contentsObj.str.slice(0, 40) : '')),
        h('button', {class: 'link', onclick: () => { rec.delAnn = rec.delAnn || []; if (del) rec.delAnn = rec.delAnn.filter(x => x !== a.id); else rec.delAnn.push(a.id); PE.commit(del ? T('Keep annotation', '保留注释') : T('Delete annotation', '删除注释')); PE.refreshPages(); }}, del ? T('Keep', '保留') : T('Delete', '删除')))); }
    out.push(sec(T('Annotations in the file', '文件中的注释'), list));
  }
  out.push(sec(T('Document', '文档'),
    h('button', {class: 'btn', style: {width: '100%', marginBottom: '8px'}, onclick: () => PE.decorDialog()}, h('span', {html: ic('layers')}), T('Header, footer, page numbers…', '页眉页脚、页码…')),
    h('button', {class: 'btn', style: {width: '100%'}, onclick: () => PE.propsDialog()}, T('Properties and metadata…', '属性与元数据…'))));
  return out;
}
async function detectMargins(pi) {
  const rec = S.pages[pi]; if (!rec || rec.blank) return;
  try {
    const g = PE.pageGeom(rec); const PV = pdfjsLib.PageViewport || PE.PageViewport; const sc = 0.6;
    const vp = new PV({viewBox: g.view, scale: sc, rotation: g.rot, offsetX: 0, offsetY: 0});
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    const page = await PE.getPage(PE.srcById(rec.s), rec.i); await page.render({canvasContext: x, viewport: vp}).promise;
    const d = x.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let yy = 0; yy < c.height; yy++) for (let xx = 0; xx < c.width; xx++) { const k = (yy * c.width + xx) * 4; if (d[k] < 245 || d[k + 1] < 245 || d[k + 2] < 245) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; } }
    if (x1 < 0) { toast(T('This page is empty: nothing to detect.', '此页是空白的，无法检测。')); return; }
    const pad = 4 * sc; const tr = (v) => Math.max(0, Math.round(v / sc * 10) / 10);
    rec.crop = {t: tr(y0 - pad), b: tr(c.height - 1 - y1 - pad), l: tr(x0 - pad), r: tr(c.width - 1 - x1 - pad)};
    if (!(rec.crop.t || rec.crop.b || rec.crop.l || rec.crop.r)) { rec.crop = null; toast(T('No white margins found.', '没有发现白边。')); return; }
    PE.commit(T('Crop white margins', '裁剪白边')); PE.refreshPages();
  } catch (e) { PE.reportError(e); }
}
PE.detectMargins = detectMargins;
function renderInspector() {
  const R = $('#right'); if (!R || !S.pages.length) return; shownPage = null;
  const act = document.activeElement; const keep = act && R.contains(act) && act.matches('textarea,input[type=text],input:not([type])') ? act.getAttribute('aria-label') : null;
  R.textContent = '';
  const objs = PE.selObjs();
  if (objs.length === 1) R.append(objPanel(objs[0]));
  else if (objs.length > 1) R.append(h('div', {class: 'sec'}, objHeader(Tf(T('{n} selected', '已选 {n} 个'), {n: objs.length})), h('p', {class: 'note'}, T('Drag to move them together. Arrow keys nudge by 1 pt (Shift: 10 pt).', '拖动可一起移动。方向键微移 1 磅（Shift：10 磅）。'))));
  else {
    const tp = toolPanel(PE.tool); if (tp) R.append(tp);
    R.append(...pagePanel()); shownPage = S.pages[S.cur] && S.pages[S.cur].u;
  }
  if (keep) { const el = [...R.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === keep); if (el) el.focus(); }
}
PE.renderInspector = renderInspector;
// QA r2: the page panel follows the current page while scrolling (it used to keep showing the page that was current when
// it was drawn, then jump to another page after the first edit). Not while an object is selected or a field has focus.
let curT = 0, shownPage = null;
PE.onCurPage = () => { clearTimeout(curT); curT = setTimeout(() => { const r = $('#right'); const rec = S.pages[S.cur]; if (S.sel.size || !r || !rec || rec.u === shownPage || (document.activeElement && r.contains(document.activeElement))) return; renderInspector(); }, 60); };
})();
