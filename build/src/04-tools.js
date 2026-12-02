/* 04-tools.js — editor tools, objects on pages (draw, select, move, resize), form widgets, OCR layer, inspector panel. */
(()=>{"use strict"; const PE = window.PE; const {S, V, T, Tf, h, $, $$, ic, clamp, toast, uid, LS, hexToRgb} = PE;
// ---- tool registry (order = the tool row) ------------------------------------------------------------------
const TOOLS = [
 {id: 'select', icon: 'select', label: T('Select and move', '选择'), key: 'v', hint: T('Click selects · Shift-click adds · drag moves · double-click edits text', '单击选择 · Shift 单击加选 · 拖动移动 · 双击编辑文字')},
 {id: 'edittext', icon: 'edittext', label: T('Edit existing text', '编辑文字'), key: 'e', hint: T('Click a line on the page to replace it', '单击页面上的一行文字进行替换')},
 {id: 'text', icon: 'text', label: T('Add text', '添加文字'), key: 't', hint: T('Click where the text should go', '在要放文字的位置单击')},
 {id: 'pen', icon: 'pen', label: T('Pen', '画笔'), key: 'p', hint: T('Drag to draw (saved as an ink annotation)', '拖动绘制（保存为墨迹注释）')},
 {id: 'hlpen', icon: 'highlighter', label: T('Highlighter pen', '荧光笔'), hint: T('Drag to draw (saved as an ink annotation)', '拖动绘制（保存为墨迹注释）')},
 {id: 'eraser', icon: 'eraser', label: T('Eraser (removes strokes)', '橡皮擦（删除笔迹）'), hint: T('Drag across strokes to erase them', '在笔迹上拖过即可擦除')},
 {id: 'highlight', icon: 'highlight', label: T('Highlight area', '高亮'), key: 'h', hint: T('Select text to highlight it, or drag a box', '选中文字即可高亮，或拖出一个框')},
 {id: 'underline', icon: 'underline', label: T('Underline', '下划线'), hint: T('Select text to underline it', '选中文字添加下划线')},
 {id: 'strike', icon: 'strike', label: T('Strikethrough', '删除线'), hint: T('Select text to strike it through', '选中文字添加删除线')},
 {id: 'rect', icon: 'rect', label: T('Rectangle', '矩形'), key: 'r', hint: T('Drag on the page', '在页面上拖动')},
 {id: 'ellipse', icon: 'ellipse', label: T('Ellipse', '椭圆'), hint: T('Drag on the page', '在页面上拖动')},
 {id: 'line', icon: 'line', label: T('Line', '直线'), hint: T('Drag on the page', '在页面上拖动')},
 {id: 'arrow', icon: 'arrow', label: T('Arrow', '箭头'), hint: T('Drag on the page', '在页面上拖动')},
 {id: 'comment', icon: 'comment', label: T('Comment', '注释'), hint: T('Click where the comment goes', '在注释的位置单击')},
 {id: 'link', icon: 'link', label: T('Link', '链接'), hint: T('Drag to mark the clickable area', '拖动标出可点击的区域')},
 {id: 'redact', icon: 'redact', label: T('Redact (removes content)', '密文（删除内容）'), key: 'x', hint: T('Drag across anything to remove it permanently, or find words in the panel', '拖过要永久删除的内容，或在右侧面板中查找文字')},
 {id: 'whiteout', icon: 'whiteout', label: T('White-out (cover content)', '涂白（遮盖内容）'), key: 'w', hint: T('Drag to cover content with a white box (the content stays in the file; use Redact to remove it)', '拖动用白框遮盖内容（内容仍在文件中；要删除请用密文）')},
 {id: 'stamp', icon: 'stamp', label: T('Stamp', '图章'), key: 's', hint: T('Click to place a stamp', '单击放置图章')},
 {id: 'field', icon: 'form', label: T('Add form field', '添加表单域'), key: 'f', hint: T('Drag to place a form field', '拖动放置表单域')}
];
const ACTIONS = [
 {id: 'image', icon: 'image', label: T('Insert image', '插入图片')},
 {id: 'sign', icon: 'sign', label: T('Add signature', '添加签名')},
 {id: 'signup', icon: 'signup', label: T('Upload a signature image', '上传签名图片')}
];
const DEF = {text: {color: '#1f3fbf', font: 'sans', size: 14}, pen: {color: '#1f3fbf', width: 2, opacity: 100}, hlpen: {color: '#ffe14d', width: 12, opacity: 40},
  highlight: {color: '#ffe14d', opacity: 40}, underline: {color: '#1f3fbf', opacity: 100}, strike: {color: '#d62828', opacity: 100},
  rect: {color: '#1f3fbf', width: 2, fill: false, fillColor: '#ffe14d', opacity: 100}, ellipse: {color: '#1f3fbf', width: 2, fill: false, fillColor: '#ffe14d', opacity: 100},
  line: {color: '#1f3fbf', width: 2, opacity: 100}, arrow: {color: '#1f3fbf', width: 2, opacity: 100}, stamp: {label: 'APPROVED', color: '#2e7d32'},
  field: {ftype: 'text'}, redact: {fill: '#000000'}, comment: {color: '#ffd84d'}};
const cfg = PE.toolCfg = Object.assign({}, DEF, LS.get('toolCfg', {}));
for (const k in DEF) cfg[k] = Object.assign({}, DEF[k], cfg[k] || {});
const saveCfg = () => LS.set('toolCfg', cfg);
PE.TOOLS = TOOLS; PE.ACTIONS = ACTIONS; PE.tool = 'select';
function setTool(id) {
  if (!TOOLS.find(t => t.id === id)) id = 'select';
  PE.tool = id; if (id !== 'select') S.sel.clear();
  for (const b of $$('[data-tool]')) { b.classList.toggle('on', b.dataset.tool === id); b.setAttribute('aria-pressed', String(b.dataset.tool === id)); }
  const t = TOOLS.find(x => x.id === id); const hint = $('#hint'); if (hint) hint.textContent = t ? t.hint : '';
  document.body.dataset.tool = id;
  for (const pv of V.views) if (pv) PE.drawOverlay(pv);
  PE.renderInspector(); PE.updateStatus && PE.updateStatus();
}
PE.setTool = setTool;
// ---- objects: geometry helpers -------------------------------------------------------------------------
const findObj = (id) => { for (let pi = 0; pi < S.pages.length; pi++) { const o = S.pages[pi].objs.find(x => x.id === id); if (o) return {o, pi}; } return null; };
const selObjs = () => { const out = []; for (const id of S.sel) { const f = findObj(id); if (f) out.push(f); } return out; };
PE.findObj = findObj; PE.selObjs = selObjs;
function objRect(o) {
  if (o.rect) return o.rect;
  if (o.quads) { let a = [1e9, 1e9, -1e9, -1e9]; for (const q of o.quads) for (let k = 0; k < 8; k += 2) { a[0] = Math.min(a[0], q[k]); a[1] = Math.min(a[1], q[k + 1]); a[2] = Math.max(a[2], q[k]); a[3] = Math.max(a[3], q[k + 1]); } return a; }
  if (o.paths) { let a = [1e9, 1e9, -1e9, -1e9]; for (const p of o.paths) for (let k = 0; k < p.length; k += 2) { a[0] = Math.min(a[0], p[k]); a[1] = Math.min(a[1], p[k + 1]); a[2] = Math.max(a[2], p[k]); a[3] = Math.max(a[3], p[k + 1]); } const w = (o.width || 2) / 2; return [a[0] - w, a[1] - w, a[2] + w, a[3] + w]; }
  if (o.p1) return [Math.min(o.p1[0], o.p2[0]), Math.min(o.p1[1], o.p2[1]), Math.max(o.p1[0], o.p2[0]), Math.max(o.p1[1], o.p2[1])];
  if (o.at) return [o.at[0], o.at[1] - 22, o.at[0] + 22, o.at[1]];
  return [0, 0, 0, 0];
}
function moveObj(o, dx, dy) {
  if (o.rect) o.rect = [o.rect[0] + dx, o.rect[1] + dy, o.rect[2] + dx, o.rect[3] + dy];
  if (o.cover) o.cover = [o.cover[0] + dx, o.cover[1] + dy, o.cover[2] + dx, o.cover[3] + dy];
  if (o.quads) o.quads = o.quads.map(q => q.map((v, k) => v + (k % 2 ? dy : dx)));
  if (o.paths) o.paths = o.paths.map(p => p.map((v, k) => v + (k % 2 ? dy : dx)));
  if (o.p1) { o.p1 = [o.p1[0] + dx, o.p1[1] + dy]; o.p2 = [o.p2[0] + dx, o.p2[1] + dy]; }
  if (o.at) o.at = [o.at[0] + dx, o.at[1] + dy];
}
PE.objRect = objRect; PE.moveObj = moveObj;
const css = (c) => typeof c === 'string' ? c : PE.rgbToHex(c);
const pxSize = (pv, pt) => pt * pv.z;
// ---- overlay drawing ---------------------------------------------------------------------------------------
function drawOverlay(pv) {
  if (!pv || !pv.el) return;
  let ov = pv.el.querySelector('.ov');
  // QA r1: removing an overlay that holds the focused inline editor fires its blur handler, which redraws this overlay
  // re-entrantly; the outer remove() then threw NotFoundError and the page overlay stayed stale. Commit (blur) first.
  if (ov) { const a = document.activeElement; if (a && ov.contains(a)) a.blur(); ov = pv.el.querySelector('.ov'); if (ov && ov.parentNode) ov.remove(); }
  ov = h('div', {class: 'ov'}); pv.el.append(ov); pv.ov = ov;
  const rec = pv.rec; const tool = PE.tool;
  pv.el.classList.toggle('tool-draw', ['pen', 'hlpen', 'eraser'].includes(tool));
  pv.el.classList.toggle('tool-rect', ['text', 'rect', 'ellipse', 'line', 'arrow', 'comment', 'link', 'redact', 'whiteout', 'stamp', 'field', 'edittext'].includes(tool));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', pv.w); svg.setAttribute('height', pv.h); ov.append(svg);
  pv.svg = svg;
  // decorations preview (header/footer/watermark…)
  if (S.decor) drawDecorPreview(pv, ov);
  for (const o of rec.objs) drawObj(pv, o, ov, svg);
  // existing annotations removed: marker
  if (rec.delAnn && rec.delAnn.length && pv.anns) for (const a of pv.anns) {
    if (!rec.delAnn.includes(a.id)) continue; const r = PE.rectToView(pv, a.rect);
    ov.append(h('div', {class: 'obj', title: T('This annotation will be removed when you export', '导出时将删除此注释'), style: {left: r.left + 'px', top: r.top + 'px', width: Math.max(r.width, 14) + 'px', height: Math.max(r.height, 14) + 'px', border: '2px dashed #d62828', background: 'rgba(214,40,40,.12)', pointerEvents: 'none'}}));
  }
  // edit-text hit boxes
  if (tool === 'edittext') drawEditHits(pv, ov);
  if (tool === 'redact' && PE.redactFind && PE.redactFind.preview) drawRedactPreview(pv, ov);
  attachPageHandlers(pv);
  if (pv.anns) for (const a of pv.anns) if (a.subtype === 'Widget' && a.fieldName && !pv.el.querySelector(`.fld[data-aid="${CSS.escape(a.id || '')}"]`)) formWidget(pv, a, PE.rectToView(pv, a.rect));
}
PE.drawOverlay = drawOverlay;
function svgEl(tag, attrs) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
function drawObj(pv, o, ov, svg) {
  const sel = S.sel.has(o.id);
  const op = (o.opacity == null ? 100 : o.opacity) / 100;
  const box = (r) => PE.rectToView(pv, r);
  const add = (el) => { el.dataset.oid = o.id; ov.append(el); return el; };
  switch (o.t) {
    case 'text': case 'edit': case 'freetext': {
      const b = box(o.rect);
      if (o.t === 'edit' && o.cover) { const c = box(o.cover); ov.append(h('div', {class: 'obj', style: {left: c.left + 'px', top: c.top + 'px', width: c.width + 'px', height: c.height + 'px', background: o.bg || '#fff', pointerEvents: 'none'}})); }
      const rotCss = ((PE.dispRot(pv.rec) - (o.r || 0)) % 360 + 360) % 360;
      const el = h('div', {class: 'obj txt' + (sel ? ' sel' : ''), 'data-no-i18n': '', role: 'textbox', 'aria-label': T('Text box', '文本框')});
      const fam = {sans: 'Helvetica,Arial,sans-serif', serif: '"Times New Roman",Times,serif', mono: '"Courier New",Courier,monospace'}[o.font || 'sans'];
      let W = b.width, H = b.height; if (rotCss === 90 || rotCss === 270) { W = b.height; H = b.width; }
      Object.assign(el.style, {left: b.left + (b.width - W) / 2 + 'px', top: b.top + (b.height - H) / 2 + 'px', width: W + 'px', minHeight: H + 'px', height: H + 'px', transform: rotCss ? `rotate(${rotCss}deg)` : '',
        fontFamily: fam, fontSize: pxSize(pv, o.size || 12) + 'px', color: css(o.color || '#000'), fontWeight: o.b ? '700' : '400', fontStyle: o.i ? 'italic' : 'normal',
        textDecoration: [o.u ? 'underline' : '', o.s ? 'line-through' : ''].join(' ').trim() || 'none', textAlign: o.align || 'left', lineHeight: (o.lh || 1.3), letterSpacing: pxSize(pv, o.ls || 0) + 'px',
        background: o.bg && o.t !== 'edit' ? css(o.bg) : (o.t === 'edit' ? (o.bg || '#fff') : 'transparent'), opacity: op, overflow: 'visible'});
      el.textContent = o.text || '';
      if (o.t === 'freetext') el.style.outline = sel ? '' : '1px solid ' + css(o.color || '#000');
      add(el); if (sel && S.sel.size === 1) handles(pv, ov, b, o);
      if (pv._editId === o.id) startInlineEdit(pv, el, o);
      break;
    }
    case 'image': case 'sig': {
      const b = box(o.rect); const a = S.assets[o.asset]; if (!a) break;
      const el = h('div', {class: 'obj img' + (sel ? ' sel' : ''), style: {left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', opacity: op, cursor: 'move'}});
      const rotCss = ((PE.dispRot(pv.rec) - (o.r || 0)) % 360 + 360) % 360;
      const img = h('img', {alt: '', draggable: 'false', src: assetUrl(o.asset)});
      if (rotCss) { const sw = rotCss % 180 ? b.height : b.width, shh = rotCss % 180 ? b.width : b.height; Object.assign(img.style, {position: 'absolute', width: sw + 'px', height: shh + 'px', left: (b.width - sw) / 2 + 'px', top: (b.height - shh) / 2 + 'px', transform: `rotate(${rotCss}deg)`}); }
      el.append(img); add(el); if (sel && S.sel.size === 1) handles(pv, ov, b, o); break;
    }
    case 'pen': case 'hlpen': {
      const g = svgEl('g', {'data-oid': o.id, opacity: op, style: o.t === 'hlpen' ? 'mix-blend-mode:multiply' : ''});
      for (const p of o.paths) { let d = ''; for (let k = 0; k < p.length; k += 2) { const v = pv.u2v(p[k], p[k + 1]); d += (k ? 'L' : 'M') + v[0].toFixed(1) + ' ' + v[1].toFixed(1); } if (p.length === 2) d += 'l0.1 0'; g.append(svgEl('path', {d, fill: 'none', stroke: css(o.color), 'stroke-width': Math.max(1, pxSize(pv, o.width || 2)), 'stroke-linecap': 'round', 'stroke-linejoin': 'round'})); }
      if (sel) { const b = box(objRect(o)); g.append(svgEl('rect', {x: b.left, y: b.top, width: b.width, height: b.height, fill: 'none', stroke: '#ef6a5a', 'stroke-dasharray': '4 3'})); }
      svg.append(g); break;
    }
    case 'hl': case 'ul': case 'st': {
      const g = svgEl('g', {'data-oid': o.id, opacity: o.t === 'hl' ? Math.min(op, 0.6) : op, style: o.t === 'hl' ? 'mix-blend-mode:multiply' : ''});
      for (const q of o.quads) {
        const pts = [pv.u2v(q[0], q[1]), pv.u2v(q[2], q[3]), pv.u2v(q[4], q[5]), pv.u2v(q[6], q[7])];
        if (o.t === 'hl') g.append(svgEl('polygon', {points: [pts[0], pts[1], pts[3], pts[2]].map(p => p.join(',')).join(' '), fill: css(o.color)}));
        else { const fr = o.t === 'ul' ? 0.92 : 0.5; const a = [pts[0][0] + (pts[2][0] - pts[0][0]) * fr, pts[0][1] + (pts[2][1] - pts[0][1]) * fr], b2 = [pts[1][0] + (pts[3][0] - pts[1][0]) * fr, pts[1][1] + (pts[3][1] - pts[1][1]) * fr];
          g.append(svgEl('line', {x1: a[0], y1: a[1], x2: b2[0], y2: b2[1], stroke: css(o.color), 'stroke-width': Math.max(1, pv.z * 1.2)})); }
      }
      const b = box(objRect(o)); g.append(svgEl('rect', {x: b.left, y: b.top, width: b.width, height: b.height, fill: 'transparent', stroke: sel ? '#ef6a5a' : 'none', 'stroke-dasharray': '4 3'}));
      svg.append(g); break;
    }
    case 'rect': case 'ellipse': case 'whiteout': {
      const b = box(o.rect); const sw = o.t === 'whiteout' ? 0 : Math.max(0.5, pxSize(pv, o.width || 2));
      const g = svgEl('g', {'data-oid': o.id, opacity: op});
      const fill = o.t === 'whiteout' ? css(o.color || '#ffffff') : (o.fill ? css(o.fillColor || '#ffe14d') : 'transparent');
      if (o.t === 'ellipse') g.append(svgEl('ellipse', {cx: b.left + b.width / 2, cy: b.top + b.height / 2, rx: Math.max(0, b.width / 2 - sw / 2), ry: Math.max(0, b.height / 2 - sw / 2), fill, stroke: css(o.color), 'stroke-width': sw}));
      else g.append(svgEl('rect', {x: b.left + sw / 2, y: b.top + sw / 2, width: Math.max(0, b.width - sw), height: Math.max(0, b.height - sw), fill, stroke: o.t === 'whiteout' ? (sel ? '#ef6a5a' : 'rgba(0,0,0,.08)') : css(o.color), 'stroke-width': o.t === 'whiteout' ? 1 : sw, 'stroke-dasharray': o.t === 'whiteout' ? '3 3' : ''}));
      svg.append(g); if (sel && S.sel.size === 1) handles(pv, ov, b, o); break;
    }
    case 'line': case 'arrow': {
      const a = pv.u2v(o.p1[0], o.p1[1]), b = pv.u2v(o.p2[0], o.p2[1]); const sw = Math.max(1, pxSize(pv, o.width || 2));
      const g = svgEl('g', {'data-oid': o.id, opacity: op});
      g.append(svgEl('line', {x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: 'transparent', 'stroke-width': Math.max(10, sw + 8)}));
      g.append(svgEl('line', {x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: css(o.color), 'stroke-width': sw, 'stroke-linecap': 'round'}));
      if (o.t === 'arrow') { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = Math.max(8, sw * 4); const p1 = [b[0] - L * Math.cos(ang - 0.45), b[1] - L * Math.sin(ang - 0.45)], p2 = [b[0] - L * Math.cos(ang + 0.45), b[1] - L * Math.sin(ang + 0.45)]; g.append(svgEl('path', {d: `M${p1}L${b}L${p2}`, fill: 'none', stroke: css(o.color), 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'})); }
      svg.append(g);
      if (sel && S.sel.size === 1) { for (const [k, p] of [['p1', a], ['p2', b]]) { const hd = h('div', {class: 'hdl', 'data-h': k, style: {left: p[0] - 5 + 'px', top: p[1] - 5 + 'px', cursor: 'move'}}); hd.dataset.oid = o.id; ov.append(hd); } }
      break;
    }
    case 'note': {
      const p = pv.u2v(o.at[0], o.at[1]);
      const el = h('div', {class: 'obj note' + (sel ? ' sel' : ''), title: o.text || T('Comment', '注释'), style: {left: p[0] + 'px', top: p[1] + 'px', background: css(o.color || '#ffd84d')}, html: ic('comment')});
      el.firstChild.style.width = el.firstChild.style.height = '14px'; add(el); break;
    }
    case 'link': {
      const b = box(o.rect); add(h('div', {class: 'obj link' + (sel ? ' sel' : ''), title: o.uri || (o.page ? Tf(T('Go to page {n}', '跳转到第 {n} 页'), {n: o.page}) : T('Link', '链接')), style: {left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', cursor: 'move'}}));
      if (sel && S.sel.size === 1) handles(pv, ov, b, o); break;
    }
    case 'redact': {
      const b = box(o.rect);
      const el = add(h('div', {class: 'obj redact' + (sel ? ' sel' : ''), title: T('Redaction: removed for good when you export', '密文：导出时彻底删除'), style: {left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px'}}));
      el.append(h('button', {class: 'x', 'aria-label': T('Remove redaction box', '移除密文框'), title: T('Remove redaction box', '移除密文框'), onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); removeObjs([o.id], T('Remove redaction box', '移除密文框')); }}, '×'));
      break;
    }
    case 'stamp': {
      const b = box(o.rect); const col = css(o.color || '#2e7d32');
      const el = add(h('div', {class: 'obj' + (sel ? ' sel' : ''), 'data-no-i18n': '', style: {left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', border: Math.max(1.5, pv.z * 2.5) + 'px solid ' + col, borderRadius: pv.z * 6 + 'px', color: col, display: 'grid', placeItems: 'center', font: `800 ${Math.max(6, b.height * 0.5)}px Helvetica,Arial,sans-serif`, letterSpacing: '.04em', opacity: op, cursor: 'move', overflow: 'hidden', whiteSpace: 'nowrap'}}, o.label || 'APPROVED'));
      void el; if (sel && S.sel.size === 1) handles(pv, ov, b, o); break;
    }
    case 'field': {
      const b = box(o.rect);
      add(h('div', {class: 'obj' + (sel ? ' sel' : ''), title: o.name, 'data-no-i18n': '', style: {left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', border: '1.5px solid #2f6fed', background: 'rgba(220,232,255,.6)', font: '11px var(--mono)', color: '#1d4ed8', padding: '1px 3px', overflow: 'hidden', cursor: 'move', whiteSpace: 'nowrap'}}, (o.ftype === 'checkbox' ? '☐ ' : o.ftype === 'radio' ? '◯ ' : o.ftype === 'dropdown' ? '▾ ' : '') + o.name));
      if (sel && S.sel.size === 1) handles(pv, ov, b, o); break;
    }
  }
}
const assetUrls = new Map();
function assetUrl(id) {
  let u = assetUrls.get(id); if (u) return u;
  const a = S.assets[id]; if (!a) return '';
  u = URL.createObjectURL(new Blob([a.bytes], {type: a.mime})); assetUrls.set(id, u); return u;
}
function handles(pv, ov, b, o) {
  const pts = {nw: [0, 0], n: [.5, 0], ne: [1, 0], e: [1, .5], se: [1, 1], s: [.5, 1], sw: [0, 1], w: [0, .5]};
  for (const k in pts) { const p = pts[k]; const hd = h('div', {class: 'hdl', 'data-h': k, style: {left: b.left + b.width * p[0] - 5 + 'px', top: b.top + b.height * p[1] - 5 + 'px', cursor: k + '-resize'}}); hd.dataset.oid = o.id; ov.append(hd); }
}
// ---- decorations preview (approximate; the export draws the real thing) --------------------------------
function drawDecorPreview(pv, ov) {
  const d = S.decor; const pi = pv.pi; const n = S.pages.length;
  if (d.pages && d.pages !== 'all' && Array.isArray(d.pages) && !d.pages.includes(pi)) return;
  const z = pv.z; const W = pv.w, H = pv.h;
  const tok = (s, k) => PE.decorText(s, pi, n, k);
  const put = (txt, pos, o) => { if (!txt) return; const m = (o.margin || 28) * z; const st = {position: 'absolute', font: `${(o.size || 10) * z}px Helvetica,Arial,sans-serif`, color: css(o.color || '#333333'), whiteSpace: 'nowrap', pointerEvents: 'none'};
    if (pos[0] === 't') st.top = m - (o.size || 10) * z + 'px'; else st.bottom = m - (o.size || 10) * z * 0.25 + 'px';
    if (pos[1] === 'l') st.left = m + 'px'; else if (pos[1] === 'r') st.right = m + 'px'; else { st.left = '0'; st.right = '0'; st.textAlign = 'center'; }
    ov.append(h('div', {style: st, 'data-no-i18n': ''}, txt)); };
  if (d.background) ov.prepend(h('div', {style: {position: 'absolute', inset: 0, background: css(d.background.color), mixBlendMode: 'multiply', pointerEvents: 'none'}}));
  if (d.border) { const i = (d.border.inset || 18) * z; ov.append(h('div', {style: {position: 'absolute', left: i + 'px', top: i + 'px', right: i + 'px', bottom: i + 'px', border: Math.max(1, (d.border.width || 2) * z) + 'px solid ' + css(d.border.color || '#111'), pointerEvents: 'none'}})); }
  if (d.pageNumbers) put(tok(d.pageNumbers.text || '{n} / {total}', 'pn'), d.pageNumbers.pos || 'bc', d.pageNumbers);
  if (d.header) { put(tok(d.header.left), 'tl', d.header); put(tok(d.header.center), 'tc', d.header); put(tok(d.header.right), 'tr', d.header); }
  if (d.footer) { put(tok(d.footer.left), 'bl', d.footer); put(tok(d.footer.center), 'bc', d.footer); put(tok(d.footer.right), 'br', d.footer); }
  if (d.bates && !JSON.stringify(d).includes('{bates}')) put(tok('{bates}'), d.bates.pos || 'br', d.bates);
  if (d.watermark && d.watermark.text) ov.append(h('div', {'data-no-i18n': '', style: {position: 'absolute', left: '50%', top: '50%', transform: `translate(-50%,-50%) rotate(${-(d.watermark.angle || 45)}deg)`, font: `700 ${(d.watermark.size || 64) * z}px Helvetica,Arial,sans-serif`, color: css(d.watermark.color || '#ff2d2d'), opacity: (d.watermark.opacity == null ? 15 : d.watermark.opacity) / 100, whiteSpace: 'nowrap', pointerEvents: 'none'}}, d.watermark.text));
  void W; void H;
}
PE.decorText = (s, pi, n, k) => {
  const d = S.decor || {}; if (!s) return '';
  const st = (d.pageNumbers && d.pageNumbers.startAt) || 1; const now = new Date();
  const pad = (v) => String(v).padStart(2, '0');
  const b = d.bates || {}; const bn = (b.prefix || '') + String((b.start || 1) + pi).padStart(b.digits || 6, '0') + (b.suffix || '');
  return String(s).replace(/\{n\}|\{page\}/g, st + pi).replace(/\{total\}|\{pages\}/g, st - 1 + n).replace(/\{file\}/g, S.doc ? S.doc.name : '')
    .replace(/\{date\}/g, `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`).replace(/\{time\}/g, `${pad(now.getHours())}:${pad(now.getMinutes())}`).replace(/\{bates\}/g, bn);
};
// ---- edit existing text: line hit boxes from the text layer items ------------------------------------
async function lineBoxes(pv) {
  if (pv.lineBoxes) return pv.lineBoxes;
  const rec = pv.rec; if (rec.blank) return [];
  const src = PE.srcById(rec.s); const tc = await PE.getText(src, rec.i);
  const lines = []; let cur = null;
  for (const it of tc.items) {
    if (!it.str || !it.transform) { if (it.hasEOL) cur = null; continue; }
    const [a, b, c, d, e, f] = it.transform; if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) { cur = null; continue; }
    const fh = Math.hypot(c, d) || Math.abs(d) || 10; const w = it.width;
    const st = tc.styles[it.fontName] || {}; const fam = /mono|courier/i.test((st.fontFamily || '') + it.fontName) ? 'mono' : /serif|times|roman|georgia|song|ming/i.test((st.fontFamily || '') + ' ' + it.fontName) && !/sans/i.test(st.fontFamily || '') ? 'serif' : 'sans';
    if (cur && Math.abs(cur.y - f) < fh * 0.3 && e - cur.x1 < fh * 1.5 && e >= cur.x0 - 1) { const gap = e - cur.x1; cur.text += (gap > fh * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str; cur.x1 = Math.max(cur.x1, e + w); cur.fh = Math.max(cur.fh, fh); }
    else { cur = {x0: e, x1: e + w, y: f, fh, text: it.str, fam, bold: /bold|black|heavy/i.test(it.fontName + ' ' + (st.fontFamily || ''))}; lines.push(cur); }
    if (it.hasEOL) cur = null;
  }
  pv.lineBoxes = lines.filter(l => l.text.trim()).map(l => ({rect: [l.x0, l.y - l.fh * 0.25, l.x1, l.y + l.fh * 0.92], text: l.text.replace(/\s+$/, ''), size: Math.round(l.fh * 10) / 10, fam: l.fam, bold: l.bold, base: l.y}));
  return pv.lineBoxes;
}
async function drawEditHits(pv, ov) {
  const boxes = await lineBoxes(pv); if (PE.tool !== 'edittext' || pv.ov !== ov) return;
  for (const lb of boxes) {
    if (pv.rec.objs.some(o => o.t === 'edit' && o.cover && Math.abs(o.cover[0] - lb.rect[0]) < 0.5 && Math.abs(o.cover[1] - lb.rect[1]) < 0.5)) continue;
    const b = PE.rectToView(pv, lb.rect);
    const el = h('button', {class: 'obj', 'aria-label': T('Edit text: ', '编辑文字：') + lb.text, title: lb.text, style: {left: b.left - 1 + 'px', top: b.top - 1 + 'px', width: b.width + 2 + 'px', height: b.height + 2 + 'px', border: '1px dashed rgba(47,111,237,.55)', background: 'rgba(47,111,237,.05)', padding: 0, cursor: 'text'}});
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => { e.stopPropagation(); beginEditLine(pv, lb); });
    ov.append(el);
  }
}
function sampleBg(pv, r) {
  try { const cv = pv.el.querySelector('canvas.base'); if (!cv) return '#ffffff'; const b = PE.rectToView(pv, r); const sx = cv.width / pv.w;
    const ctx = cv.getContext('2d'); const px = ctx.getImageData(Math.max(0, Math.floor((b.left - 2) * sx)), Math.max(0, Math.floor((b.top + b.height / 2) * sx)), 1, 1).data; return PE.rgbToHex([px[0] / 255, px[1] / 255, px[2] / 255]); } catch (e) { return '#ffffff'; }
}
function beginEditLine(pv, lb) {
  const r = pv.rec.rot == null ? 0 : PE.dispRot(pv.rec) - V.viewRot;
  const o = {id: uid(), t: 'edit', rect: lb.rect.slice(), cover: [lb.rect[0] - 1, lb.rect[1] - 0.5, lb.rect[2] + 1, lb.rect[3] + 0.5], r: ((r % 360) + 360) % 360, text: lb.text, orig: lb.text,
    font: lb.fam, size: lb.size, color: '#000000', b: lb.bold, lh: 1.15, bg: sampleBg(pv, lb.rect), erase: false, opacity: 100};
  o.rect = [lb.rect[0], lb.rect[1], Math.max(lb.rect[2], lb.rect[0] + 40), lb.rect[3]];
  pv.rec.objs.push(o); S.sel.clear(); S.sel.add(o.id); pv._editId = o.id;
  PE.commit(T('Edit text', '编辑文字')); setTool('select');
}
// ---- inline text editing ---------------------------------------------------------------------------------
function startInlineEdit(pv, el, o) {
  pv._editId = null;
  el.contentEditable = 'true'; el.spellcheck = false; el.style.height = 'auto';
  setTimeout(() => { el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }, 0);
  const done = () => {
    el.removeEventListener('blur', done); el.contentEditable = 'false';
    const txt = el.innerText.replace(/\n$/, '');
    if (!txt.trim() && o.t === 'text') {
      const inHist = PE.histo.stack[PE.histo.i].js.includes('"' + o.id + '"');
      if (inHist) removeObjs([o.id], T('Delete', '删除')); else { pv.rec.objs = pv.rec.objs.filter(x => x !== o); S.sel.delete(o.id); redrawSel(); }
      return;
    }
    if (txt !== o.text) { const isNew = !o.text && o.t === 'text'; o.text = txt; fitTextBox(pv, o); PE.commit(isNew ? T('Add text', '添加文字') : T('Edit text', '编辑文字')); }
    drawOverlay(pv); PE.renderInspector();
  };
  el.addEventListener('blur', done);
  el.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); el.blur(); } });
  el.addEventListener('input', () => { const t = el.innerText.replace(/\n$/, ''); const sz = measureText(o, t); const b = PE.rectToView(pv, o.rect); el.style.minWidth = Math.max(b.width, sz.w * pv.z) + 'px'; });
}
const mctx = document.createElement('canvas').getContext('2d');
function measureText(o, text) {
  const fam = {sans: 'Helvetica,Arial,sans-serif', serif: '"Times New Roman",Times,serif', mono: '"Courier New",Courier,monospace'}[o.font || 'sans'];
  mctx.font = `${o.b ? 700 : 400} ${o.i ? 'italic ' : ''}${o.size || 12}px ${fam}`.replace('400 italic', 'italic 400');
  const lines = String(text || ' ').split('\n'); let w = 0; for (const l of lines) w = Math.max(w, mctx.measureText(l || ' ').width + (o.ls || 0) * l.length);
  return {w, h: lines.length * (o.size || 12) * (o.lh || 1.3)};
}
function fitTextBox(pv, o) {
  // grow the box (in reading direction) to fit the text; user space rect, reading rotation o.r
  const m = measureText(o, o.text); const r = ((o.r || 0) % 360 + 360) % 360; const R = o.rect;
  const wNeed = Math.max(m.w + 2, 10), hNeed = Math.max(m.h, (o.size || 12) * 1.2);
  if (r === 0) { R[2] = Math.max(R[2], R[0] + wNeed); R[1] = Math.min(R[1], R[3] - hNeed); }
  else if (r === 90) { R[3] = Math.max(R[3], R[1] + wNeed); R[2] = Math.max(R[2], R[0] + hNeed); }
  else if (r === 180) { R[0] = Math.min(R[0], R[2] - wNeed); R[3] = Math.max(R[3], R[1] + hNeed); }
  else { R[1] = Math.min(R[1], R[3] - wNeed); R[0] = Math.min(R[0], R[2] - hNeed); }
}
PE.fitTextBox = fitTextBox;
// ---- pointer handling on pages ---------------------------------------------------------------------------
function attachPageHandlers(pv) {
  if (pv._handlers) return; pv._handlers = true;
  const el = pv.el;
  el.addEventListener('pointerdown', (e) => onDown(pv, e));
  el.addEventListener('dblclick', (e) => {
    const t = e.target.closest('[data-oid]'); if (!t) return; const f = findObj(t.dataset.oid); if (!f) return;
    if (['text', 'edit', 'freetext'].includes(f.o.t)) { S.sel.clear(); S.sel.add(f.o.id); pv._editId = f.o.id; drawOverlay(pv); }
    else if (f.o.t === 'note') { S.sel.clear(); S.sel.add(f.o.id); PE.renderInspector(); setTimeout(() => $('#insp-note')?.focus(), 0); }
  });
}
function localXY(pv, e) { const r = pv.el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function curRot(pv) { return ((PE.dispRot(pv.rec) - V.viewRot) % 360 + 360) % 360; }
function onDown(pv, e) {
  if (e.button !== 0) return;
  const tool = PE.tool; const [x, y] = localXY(pv, e);
  if (e.target.closest('.fld') || e.target.closest('[contenteditable=true]')) return;
  S.cur = pv.pi; PE.updateStatus && PE.updateStatus();
  if (tool === 'select') {
    const hd = e.target.closest('.hdl'); const t = e.target.closest('[data-oid]');
    if (hd) { e.preventDefault(); return dragHandle(pv, e, hd); }
    if (t) {
      e.preventDefault(); const id = t.dataset.oid;
      if (e.shiftKey || e.metaKey || e.ctrlKey) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); redrawSel(); return; }
      if (!S.sel.has(id)) { S.sel.clear(); S.sel.add(id); redrawSel(); }
      return dragMove(pv, e);
    }
    if (S.sel.size) { S.sel.clear(); redrawSel(); }
    if (e.target.closest('.tl') || e.target.closest('.lk')) return; // text selection / links
    return;
  }
  if (['highlight', 'underline', 'strike'].includes(tool)) { return markupDown(pv, e, x, y); }
  if (tool === 'pen' || tool === 'hlpen') { e.preventDefault(); return drawInk(pv, e); }
  if (tool === 'eraser') { e.preventDefault(); return erase(pv, e); }
  if (tool === 'edittext') return;
  if (tool === 'text' || tool === 'comment' || tool === 'stamp') {
    e.preventDefault(); const u = pv.v2u(x, y); const r = curRot(pv);
    if (tool === 'text') {
      const c = cfg.text; const sz = +c.size || 14; const o = {id: uid(), t: 'text', r, text: '', font: c.font, size: sz, color: c.color, lh: 1.3, opacity: 100};
      const bw = 160, bh = sz * 1.3; o.rect = rotBox(pv, r, x, y, bw * pv.z, bh * pv.z, 'start');
      pv.rec.objs.push(o); S.sel.clear(); S.sel.add(o.id); pv._editId = o.id; setTool('select'); return;
    }
    if (tool === 'comment') { const o = {id: uid(), t: 'note', at: u, text: '', color: cfg.comment.color}; pv.rec.objs.push(o); S.sel.clear(); S.sel.add(o.id); PE.commit(T('Add comment', '添加注释')); setTool('select'); setTimeout(() => $('#insp-note')?.focus(), 30); return; }
    if (tool === 'stamp') { const lab = cfg.stamp.label || 'APPROVED'; const w = Math.max(90, lab.length * 13) * pv.z, hh = 34 * pv.z; const o = {id: uid(), t: 'stamp', r, label: lab, color: cfg.stamp.color, opacity: 100, rect: rotBox(pv, r, x, y, w, hh, 'center')}; pv.rec.objs.push(o); S.sel.clear(); S.sel.add(o.id); PE.commit(T('Add stamp', '添加图章')); setTool('select'); return; }
  }
  if (['rect', 'ellipse', 'line', 'arrow', 'link', 'redact', 'whiteout', 'field'].includes(tool)) { e.preventDefault(); return dragCreate(pv, e, tool); }
}
function rectFromAnchor(pv, left, top, w, hh) { return PE.viewToRect(pv, left, top, w, hh); }
/* QA r2: with View > Rotate view, a new object reads in the PAGE's direction, so on screen it is turned by the view
   rotation. Size the screen box for that turn (w/h swapped at 90/270) and anchor it at the click: 'start' = the text's
   first character, 'center' = the middle. Before, text landed half a box away and stamps/images were squashed. */
function rotBox(pv, r, x, y, w, hh, anchor) {
  const rc = ((PE.dispRot(pv.rec) - (r || 0)) % 360 + 360) % 360; const sw = rc % 180 ? hh : w, sh = rc % 180 ? w : hh;
  let left = x - sw / 2, top = y - sh / 2;
  if (anchor === 'start') { if (rc === 90) { left = x - sw; top = y; } else if (rc === 180) { left = x - sw; top = y - sh; } else if (rc === 270) { left = x; top = y - sh; } else { left = x; top = y; } }
  return PE.viewToRect(pv, left, top, sw, sh);
}
function redrawSel() { for (const pv of V.views) if (pv && pv.el.isConnected && (pv.rec.objs.length || pv.ov)) drawOverlay(pv); PE.renderInspector(); PE.updateStatus && PE.updateStatus(); }
PE.redrawSel = redrawSel;
function rubber(pv, x, y) { const r = h('div', {class: 'rubber', style: {left: x + 'px', top: y + 'px', width: 0, height: 0}}); pv.el.append(r); return r; }
function track(onMove, onUp) {
  const mv = (e) => onMove(e), up = (e) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); onUp(e); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
function dragCreate(pv, e, tool) {
  const [x0, y0] = localXY(pv, e); const rb = tool === 'line' || tool === 'arrow' ? null : rubber(pv, x0, y0);
  let line = null; if (!rb) { line = svgEl('line', {x1: x0, y1: y0, x2: x0, y2: y0, stroke: cfg[tool].color, 'stroke-width': Math.max(1, cfg[tool].width * pv.z)}); pv.svg.append(line); }
  let x1 = x0, y1 = y0;
  track((ev) => { [x1, y1] = localXY(pv, ev); x1 = clamp(x1, 0, pv.w); y1 = clamp(y1, 0, pv.h);
    if (ev.shiftKey && (tool === 'line' || tool === 'arrow')) { if (Math.abs(x1 - x0) > Math.abs(y1 - y0)) y1 = y0; else x1 = x0; }
    if (rb) Object.assign(rb.style, {left: Math.min(x0, x1) + 'px', top: Math.min(y0, y1) + 'px', width: Math.abs(x1 - x0) + 'px', height: Math.abs(y1 - y0) + 'px'});
    else { line.setAttribute('x2', x1); line.setAttribute('y2', y1); } },
  () => {
    rb && rb.remove(); line && line.remove();
    const w = Math.abs(x1 - x0), hh = Math.abs(y1 - y0); const r = curRot(pv);
    if (Math.max(w, hh) < 4) { if (tool === 'field') { x1 = x0 + 160 * pv.z; y1 = y0 + 22 * pv.z; } else if (tool === 'link' || tool === 'redact' || tool === 'whiteout' || tool === 'rect' || tool === 'ellipse') { return; } else return; }
    const rect = PE.viewToRect(pv, Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    let o;
    if (tool === 'line' || tool === 'arrow') o = {id: uid(), t: tool, p1: pv.v2u(x0, y0), p2: pv.v2u(x1, y1), color: cfg[tool].color, width: +cfg[tool].width, opacity: +cfg[tool].opacity};
    else if (tool === 'rect' || tool === 'ellipse') o = {id: uid(), t: tool, rect, color: cfg[tool].color, width: +cfg[tool].width, fill: !!cfg[tool].fill, fillColor: cfg[tool].fillColor, opacity: +cfg[tool].opacity};
    else if (tool === 'link') o = {id: uid(), t: 'link', rect, uri: 'https://', page: null};
    else if (tool === 'redact') o = {id: uid(), t: 'redact', rect};
    else if (tool === 'whiteout') o = {id: uid(), t: 'whiteout', rect, color: '#ffffff'};
    else if (tool === 'field') { const base = {text: 'Text', checkbox: 'Check', radio: 'Choice', dropdown: 'List'}[cfg.field.ftype] || 'Field'; o = {id: uid(), t: 'field', rect, r, ftype: cfg.field.ftype, name: uniqueFieldName(base), options: cfg.field.ftype === 'dropdown' ? ['Option 1', 'Option 2'] : cfg.field.ftype === 'radio' ? ['A'] : []}; if (cfg.field.ftype === 'checkbox' || cfg.field.ftype === 'radio') { const s = Math.min(Math.abs(rect[2] - rect[0]), Math.abs(rect[3] - rect[1]), 18); o.rect = [rect[0], rect[3] - s, rect[0] + s, rect[3]]; } }
    pv.rec.objs.push(o); S.sel.clear(); S.sel.add(o.id);
    const labels = {line: T('Add line', '添加直线'), arrow: T('Add arrow', '添加箭头'), rect: T('Add rectangle', '添加矩形'), ellipse: T('Add ellipse', '添加椭圆'), link: T('Add link', '添加链接'), redact: T('Mark for redaction', '标记密文'), whiteout: T('Add white-out', '添加涂白'), field: T('Add form field', '添加表单域')};
    PE.commit(labels[tool] || tool);
    if (tool === 'link' || tool === 'field') { setTool('select'); setTimeout(() => $('#insp-first')?.focus(), 30); } else { drawOverlay(pv); PE.renderInspector(); PE.updateStatus(); }
  });
}
function uniqueFieldName(base) {
  const used = new Set(S.newFields.map(f => f.name)); for (const p of S.pages) for (const o of p.objs) if (o.t === 'field') used.add(o.name);
  for (const pv of V.views) if (pv && pv.anns) for (const a of pv.anns) if (a.fieldName) used.add(a.fieldName);
  let i = 1; while (used.has(base + i)) i++; return base + i;
}
function drawInk(pv, e) {
  const tool = PE.tool; const c = cfg[tool]; const pts = []; const [x0, y0] = localXY(pv, e); pts.push(x0, y0);
  const path = svgEl('path', {d: `M${x0} ${y0}`, fill: 'none', stroke: c.color, 'stroke-width': Math.max(1, c.width * pv.z), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: c.opacity / 100});
  pv.svg.append(path); let d = `M${x0} ${y0}`;
  track((ev) => { const [x, y] = localXY(pv, ev); const lx = pts[pts.length - 2], ly = pts[pts.length - 1]; if (Math.hypot(x - lx, y - ly) < 1.5) return; pts.push(x, y); d += `L${x.toFixed(1)} ${y.toFixed(1)}`; path.setAttribute('d', d); },
  () => {
    path.remove(); const up = []; for (let k = 0; k < pts.length; k += 2) { const u = pv.v2u(pts[k], pts[k + 1]); up.push(+u[0].toFixed(2), +u[1].toFixed(2)); }
    // merge into the last stroke object of the same tool if drawn within 1.5 s (one ink annotation per drawing burst)
    const last = pv.rec.objs[pv.rec.objs.length - 1];
    if (last && last.t === tool && Date.now() - (last._ts || 0) < 1500 && last.color === c.color && last.width === +c.width) { last.paths.push(up); last._ts = Date.now(); }
    else pv.rec.objs.push({id: uid(), t: tool, paths: [up], color: c.color, width: +c.width, opacity: +c.opacity, _ts: Date.now()});
    PE.commit(tool === 'pen' ? T('Draw', '绘制') : T('Highlighter', '荧光笔')); drawOverlay(pv); PE.updateStatus();
  });
}
function erase(pv, e) {
  let changed = false;
  const hit = (x, y) => {
    const u = pv.v2u(x, y); const tol = 6 / pv.z;
    for (const o of pv.rec.objs) {
      if (o.t !== 'pen' && o.t !== 'hlpen') continue;
      const keep = o.paths.filter(p => { for (let k = 0; k < p.length; k += 2) if (Math.hypot(p[k] - u[0], p[k + 1] - u[1]) < tol + (o.width || 2) / 2) return false; return true; });
      if (keep.length !== o.paths.length) { o.paths = keep; changed = true; }
    }
    if (changed) { pv.rec.objs = pv.rec.objs.filter(o => !((o.t === 'pen' || o.t === 'hlpen') && !o.paths.length)); drawOverlay(pv); }
  };
  hit(...localXY(pv, e));
  track((ev) => hit(...localXY(pv, ev)), () => { if (changed) { PE.commit(T('Erase', '擦除')); PE.updateStatus(); } });
}
function markupDown(pv, e, x0, y0) {
  const tool = PE.tool; const onText = e.target.closest('.tl span');
  // QA r1: a drag that starts in the gap just before/after a line of text (very common) used to fall into the box mode
  // and, being only a few px tall, created nothing. Snap to the nearest text on that line and select from there.
  const near = (cx, cy, any) => { let best = null, bd = 1e9;
    for (const s of pv.el.querySelectorAll('.tl span')) { const r = s.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      const dy = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0; const dx = cx < r.left ? r.left - cx : cx > r.right ? cx - r.right : 0;
      // QA r2: text that runs top-to-bottom on screen (rotated pages, vertical CJK) has a tall, thin box; the "same line" test
      // and the snap distance must follow the text's own direction and thickness, or a box drawn far away snaps onto it.
      const vert = r.height > r.width * 1.5 && (s.textContent || '').length > 1; const thick = vert ? r.width : r.height;
      const across = vert ? dx : dy, along = vert ? dy : dx;
      if (!any && (across > 0 || along > Math.max(24, 3 * thick))) continue; const d = across * 4 + along;
      if (d < bd) { bd = d; best = vert ? {x: (r.left + r.right) / 2, y: Math.min(Math.max(cy, r.top + 0.5), r.bottom - 0.5)} : {x: Math.min(Math.max(cx, r.left + 0.5), r.right - 0.5), y: (r.top + r.bottom) / 2}; } }
    return best; };
  if (onText) {
    // let the browser select text; read the selection on pointer up
    // Real-file test 2026-12-02 (arXiv paper, pdf.js scaleX'd spans): a drag that starts on the edge of a word and ends
    // past the line end, over the empty text layer, left the native selection empty and nothing was highlighted.
    // Then select from the caret under the press to the caret nearest the release point on the same text layer.
    const dx0 = e.clientX, dy0 = e.clientY;
    const up = (ev) => { window.removeEventListener('pointerup', up); setTimeout(() => {
      const sel = getSelection();
      if ((!sel || sel.isCollapsed || !String(sel).trim()) && document.caretRangeFromPoint) {
        const pa = near(dx0, dy0, true); const a = pa && document.caretRangeFromPoint(pa.x, pa.y); const q = near(ev.clientX, ev.clientY, true); const b = q && document.caretRangeFromPoint(q.x, q.y);
        if (a && b && a.startContainer.nodeType === 3 && b.startContainer.nodeType === 3 && !(a.startContainer === b.startContainer && a.startOffset === b.startOffset)) {
          try { sel.setBaseAndExtent(a.startContainer, a.startOffset, b.startContainer, ev.clientX > q.x ? b.startContainer.length : b.startOffset); } catch (x) {} }
      }
      markupFromSelection(tool); }, 0); };
    window.addEventListener('pointerup', up); return;
  }
  const p0 = document.caretRangeFromPoint ? near(e.clientX, e.clientY, false) : null;
  const a0 = p0 ? document.caretRangeFromPoint(p0.x, p0.y) : null;
  if (a0 && a0.startContainer.nodeType === 3) {
    e.preventDefault(); const sel = getSelection();
    const upd = (ev) => { const q = near(ev.clientX, ev.clientY, true); const b = q && document.caretRangeFromPoint(q.x, q.y); if (b && b.startContainer.nodeType === 3) { try { sel.setBaseAndExtent(a0.startContainer, a0.startOffset, b.startContainer, b.startOffset); } catch (x) {} } };
    track(upd, () => setTimeout(() => markupFromSelection(tool), 0)); return;
  }
  e.preventDefault(); const rb = rubber(pv, x0, y0); let x1 = x0, y1 = y0;
  track((ev) => { [x1, y1] = localXY(pv, ev); Object.assign(rb.style, {left: Math.min(x0, x1) + 'px', top: Math.min(y0, y1) + 'px', width: Math.abs(x1 - x0) + 'px', height: Math.abs(y1 - y0) + 'px'}); },
  () => { rb.remove(); if (Math.abs(x1 - x0) < 3 || Math.abs(y1 - y0) < 3) return;
    const L = Math.min(x0, x1), Tp = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
    const q = quadFromView(pv, L, Tp, W, H); addMarkup(pv, tool, [q]); });
}
function quadFromView(pv, L, Tp, W, H) {
  const tl = pv.v2u(L, Tp), tr = pv.v2u(L + W, Tp), bl = pv.v2u(L, Tp + H), br = pv.v2u(L + W, Tp + H);
  return [tl[0], tl[1], tr[0], tr[1], bl[0], bl[1], br[0], br[1]].map(v => +v.toFixed(2));
}
function markupFromSelection(tool) {
  const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const byPage = new Map();
  for (let i = 0; i < sel.rangeCount; i++) {
    const rg = sel.getRangeAt(i);
    for (const cr of rg.getClientRects()) {
      if (cr.width < 1 || cr.height < 1) continue;
      const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
      const pv = V.views.find(v => { if (!v || !v.el.isConnected) return false; const r = v.el.getBoundingClientRect(); return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom; });
      if (!pv) continue; const pr = pv.el.getBoundingClientRect();
      if (!byPage.has(pv)) byPage.set(pv, []); byPage.get(pv).push({l: cr.left - pr.left, t: cr.top - pr.top, w: cr.width, h: cr.height});
    }
  }
  sel.removeAllRanges();
  for (const [pv, rects] of byPage) {
    // merge rects on the same line
    rects.sort((a, b) => a.t - b.t || a.l - b.l); const merged = [];
    for (const r of rects) { const m = merged.find(x => Math.abs(x.t - r.t) < r.h * 0.5 && Math.abs(x.h - r.h) < r.h * 0.6 && r.l <= x.l + x.w + r.h); if (m) { const R = Math.max(m.l + m.w, r.l + r.w); m.l = Math.min(m.l, r.l); m.w = R - m.l; const B = Math.max(m.t + m.h, r.t + r.h); m.t = Math.min(m.t, r.t); m.h = B - m.t; } else merged.push(Object.assign({}, r)); }
    addMarkup(pv, tool, merged.map(r => quadFromView(pv, r.l, r.t, r.w, r.h)));
  }
}
function addMarkup(pv, tool, quads) {
  if (!quads.length) return;
  const t = {highlight: 'hl', underline: 'ul', strike: 'st'}[tool]; const c = cfg[tool];
  const o = {id: uid(), t, quads, color: c.color, opacity: +c.opacity}; pv.rec.objs.push(o);
  PE.commit({hl: T('Highlight', '高亮'), ul: T('Underline', '下划线'), st: T('Strikethrough', '删除线')}[t]); drawOverlay(pv); PE.updateStatus();
}
PE.addMarkupQuads = addMarkup;
function dragMove(pv, e) {
  const [x0, y0] = localXY(pv, e); const objs = selObjs(); let moved = false; let dx = 0, dy = 0;
  const start = objs.map(f => JSON.stringify(f.o));
  track((ev) => { const [x, y] = localXY(pv, ev); if (!moved && Math.hypot(x - x0, y - y0) < 3) return; moved = true;
    const a = pv.v2u(x0, y0), b = pv.v2u(x, y); dx = b[0] - a[0]; dy = b[1] - a[1];
    objs.forEach((f, k) => { const o0 = JSON.parse(start[k]); Object.assign(f.o, o0); moveObj(f.o, dx, dy); });
    drawOverlay(pv); },
  () => { if (moved) { PE.commit(T('Move', '移动')); PE.renderInspector(); } });
}
function dragHandle(pv, e, hd) {
  const f = findObj(hd.dataset.oid); if (!f) return; const o = f.o; const k = hd.dataset.h;
  const start = JSON.stringify(o); let moved = false;
  if (k === 'p1' || k === 'p2') {
    track((ev) => { const [x, y] = localXY(pv, ev); o[k] = pv.v2u(x, y); moved = true; drawOverlay(pv); }, () => { if (moved) PE.commit(T('Resize', '调整大小')); });
    return;
  }
  const b0 = PE.rectToView(pv, o.rect); const [x0, y0] = localXY(pv, e);
  track((ev) => { const [x, y] = localXY(pv, ev); const dx = x - x0, dy = y - y0; moved = true;
    let L = b0.left, Tp = b0.top, R = b0.left + b0.width, B = b0.top + b0.height;
    if (k.includes('w')) L += dx; if (k.includes('e')) R += dx; if (k.includes('n')) Tp += dy; if (k.includes('s')) B += dy;
    if (ev.shiftKey && (o.t === 'image' || o.t === 'sig') && k.length === 2) { const ar = b0.width / b0.height; const nw = R - L; const nh = nw / ar; if (k.includes('n')) Tp = B - nh; else B = Tp + nh; }
    if (R - L < 6) { if (k.includes('w')) L = R - 6; else R = L + 6; } if (B - Tp < 6) { if (k.includes('n')) Tp = B - 6; else B = Tp + 6; }
    const o0 = JSON.parse(start); o.rect = PE.viewToRect(pv, L, Tp, R - L, B - Tp); if (o.cover) o.cover = o0.cover;
    drawOverlay(pv); },
  () => { if (moved) { PE.commit(T('Resize', '调整大小')); PE.renderInspector(); } });
}
// ---- object commands -------------------------------------------------------------------------------------
function removeObjs(ids, label) {
  const set = new Set(ids); let n = 0;
  for (const p of S.pages) { const before = p.objs.length; p.objs = p.objs.filter(o => !set.has(o.id)); n += before - p.objs.length; }
  for (const id of ids) S.sel.delete(id);
  if (n) { PE.commit(label || T('Delete', '删除')); redrawSel(); }
  return n;
}
PE.removeObjs = removeObjs;
let clip = null;
PE.objCmd = {
  delete() { if (S.sel.size) removeObjs([...S.sel], T('Delete', '删除')); },
  copy() { const objs = selObjs(); if (!objs.length) return false; clip = objs.map(f => JSON.parse(JSON.stringify(f.o))); return true; },
  paste() { if (!clip) return false; const rec = S.pages[S.cur]; if (!rec) return false; S.sel.clear(); for (const o0 of clip) { const o = JSON.parse(JSON.stringify(o0)); o.id = uid(); moveObj(o, 10, -10); rec.objs.push(o); S.sel.add(o.id); } PE.commit(T('Paste', '粘贴')); redrawSel(); return true; },
  duplicate() { const objs = selObjs(); if (!objs.length) return false; S.sel.clear(); for (const f of objs) { const o = JSON.parse(JSON.stringify(f.o)); o.id = uid(); moveObj(o, 10, -10); S.pages[f.pi].objs.push(o); S.sel.add(o.id); } PE.commit(T('Duplicate', '创建副本')); redrawSel(); return true; },
  selectAll() { const rec = S.pages[S.cur]; if (!rec || !rec.objs.length) return false; S.sel.clear(); rec.objs.forEach(o => S.sel.add(o.id)); redrawSel(); return true; },
  nudge(dx, dy) { const objs = selObjs(); if (!objs.length) return false; for (const f of objs) { const pv = V.views[f.pi]; const a = pv ? pv.v2u(0, 0) : [0, 0], b = pv ? pv.v2u(dx * pv.z, dy * pv.z) : [dx, -dy]; moveObj(f.o, b[0] - a[0], b[1] - a[1]); } PE.commit(T('Move', '移动')); redrawSel(); return true; },
  front() { for (const f of selObjs()) { const arr = S.pages[f.pi].objs; arr.splice(arr.indexOf(f.o), 1); arr.push(f.o); } PE.commit(T('Bring to front', '置于顶层')); redrawSel(); },
  back() { for (const f of selObjs()) { const arr = S.pages[f.pi].objs; arr.splice(arr.indexOf(f.o), 1); arr.unshift(f.o); } PE.commit(T('Send to back', '置于底层')); redrawSel(); }
};
// ---- images / signatures ------------------------------------------------------------------------------
async function addAsset(bytes, mime) {
  const id = uid(); let w = 0, hh = 0;
  try { const bmp = await createImageBitmap(new Blob([bytes], {type: mime})); w = bmp.width; hh = bmp.height; bmp.close && bmp.close(); } catch (e) { throw new Error(T('This image could not be read.', '无法读取此图片。')); }
  S.assets[id] = {bytes, mime, w, h: hh}; return id;
}
PE.addAsset = addAsset;
async function normaliseImage(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()); let mime = file.type;
  const sn = PE.sniff(bytes); mime = sn === 'png' ? 'image/png' : sn === 'jpg' ? 'image/jpeg' : mime;
  if (mime === 'image/png' || mime === 'image/jpeg') return {bytes, mime};
  // other formats -> PNG through canvas
  let bmp; try { bmp = await createImageBitmap(new Blob([bytes], {type: mime || 'image/*'})); } catch (e) { throw new Error(Tf(T('"{name}" is not an image this app can read.', '"{name}" 不是本应用能读取的图片。'), {name: file.name})); }
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
  const blob = await new Promise(r => c.toBlob(r, 'image/png')); return {bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png'};
}
PE.normaliseImage = normaliseImage;
async function placeImage(file, kind) {
  const {bytes, mime} = await normaliseImage(file); const id = await addAsset(bytes, mime); placeAsset(id, kind);
}
function placeAsset(id, kind, pi) {
  pi = pi == null ? S.cur : pi; const rec = S.pages[pi]; if (!rec) return;
  const pv = V.views[pi] || Object.assign({rec, pi}, PE.geomFor(rec, V.zoom)); const a = S.assets[id];
  const maxW = pv.w * (kind === 'sig' ? 0.3 : 0.5), maxH = pv.h * (kind === 'sig' ? 0.12 : 0.5);
  const s = Math.min(maxW / a.w, maxH / a.h, kind === 'sig' ? 10 : pv.z * 0.75); const w = a.w * s, hh = a.h * s;
  const r0 = curRot(pv); const o = {id: uid(), t: kind, asset: id, r: r0, opacity: 100, rect: rotBox(pv, r0, pv.w / 2, pv.h / 2, w, hh, 'center')};
  rec.objs.push(o); S.sel.clear(); S.sel.add(o.id); PE.commit(kind === 'sig' ? T('Add signature', '添加签名') : T('Insert image', '插入图片')); setTool('select'); redrawSel();
}
PE.placeAsset = placeAsset;
function pickFile(accept, cb) {
  const inp = $('#fileAny'); inp.accept = accept; inp.multiple = false; inp.value = '';
  inp.onchange = async () => { const f = inp.files[0]; inp.onchange = null; if (f) { try { await cb(f); } catch (e) { PE.reportError(e); } } };
  inp.click();
}
PE.pickFile = pickFile;
PE.doAction = (id) => {
  if (!S.pages.length) return;
  if (id === 'image') pickFile('image/png,image/jpeg,image/webp,image/gif,image/bmp', (f) => placeImage(f, 'image'));
  else if (id === 'signup') pickFile('image/png,image/jpeg,image/webp,image/gif', (f) => placeImage(f, 'sig'));
  else if (id === 'sign') PE.signatureDialog();
};
// ---- form widgets -----------------------------------------------------------------------------------------
function formWidget(pv, a, r) {
  const name = a.fieldName; const has = Object.prototype.hasOwnProperty.call(S.fields, name);
  const st = {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', fontSize: Math.max(8, Math.min(r.height * 0.62, 14 * pv.z)) + 'px'};
  let el;
  if (a.hidden) return; // QA r2: a hidden widget (flag 2) is not shown or filled, as in other readers
  // QA r2: one field can have widgets on several pages; keep every visible copy in step with the value just typed
  const sync = (v) => { for (const o of document.querySelectorAll('.fld')) if (o !== el && o.title === name && (o.tagName === 'INPUT' && (o.type === 'text') || o.tagName === 'TEXTAREA' || o.tagName === 'SELECT')) { if (o.tagName === 'SELECT' && Array.isArray(v)) { for (const op of o.options) op.selected = v.includes(op.value); } else o.value = v == null ? '' : v; } };
  const set = (v) => { S.fields[name] = v; sync(v); PE.commit(T('Fill form field', '填写表单域')); PE.updateStatus(); };
  if (a.fieldType === 'Tx') {
    const val = has ? S.fields[name] : (a.fieldValue || '');
    el = a.multiLine ? h('textarea', {class: 'obj field fld', style: Object.assign(st, {resize: 'none', lineHeight: 1.2})}) : h('input', {class: 'obj field fld', type: 'text', style: st});
    el.value = val; if (a.maxLen) el.maxLength = a.maxLen;
    el.addEventListener('change', () => set(el.value));
    el.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; e.stopPropagation(); if (e.key === 'Enter' && !a.multiLine) { e.preventDefault(); el.blur(); } });
  } else if (a.fieldType === 'Btn' && (a.checkBox || a.radioButton)) {
    const on = a.radioButton ? a.buttonValue : (a.exportValue || 'Yes');
    const cur = has ? S.fields[name] : (a.radioButton ? a.fieldValue : (a.fieldValue && a.fieldValue !== 'Off' ? true : false));
    el = h('input', {class: 'obj field fld', type: a.radioButton ? 'radio' : 'checkbox', name: 'r_' + name, style: st});
    el.checked = a.radioButton ? cur === on : (cur === true || (typeof cur === 'string' && cur !== 'Off' && cur !== ''));
    el.addEventListener('change', () => { if (a.radioButton) { set(on); for (const pv2 of V.views) if (pv2) drawFormsAgain(pv2); } else set(el.checked); });
  } else if (a.fieldType === 'Ch') {
    const opts = (a.options || []).map(o => ({v: o.exportValue, l: o.displayValue}));
    el = h('select', {class: 'obj field fld', style: st, multiple: !a.combo && a.multiSelect ? true : null});
    for (const o of opts) el.append(h('option', {value: o.v}, o.l));
    const cur = has ? S.fields[name] : a.fieldValue;
    const vals = Array.isArray(cur) ? cur : [cur];
    for (const op of el.options) op.selected = vals.includes(op.value) || vals.includes(op.textContent);
    if (a.combo && !vals.some(v => v)) el.selectedIndex = -1;
    el.addEventListener('change', () => set(el.multiple ? [...el.selectedOptions].map(o => o.value) : el.value));
  } else return;
  el.dataset.aid = a.id || ''; el.title = name; el.setAttribute('aria-label', a.alternativeText || name);
  if (a.readOnly) el.disabled = true;
  el.setAttribute('data-no-i18n', '');
  pv.el.append(el);
}
function drawFormsAgain(pv) { for (const n of [...pv.el.querySelectorAll('.fld')]) n.remove(); if (pv.anns) for (const a of pv.anns) if (a.subtype === 'Widget' && a.fieldName) formWidget(pv, a, PE.rectToView(pv, a.rect)); }
PE.formWidget = formWidget; PE.drawFormsAgain = drawFormsAgain;
// ---- OCR text layer (invisible text placed by Claude's recognition) ------------------------------------
PE.drawOCR = (pv) => {
  for (const n of [...pv.el.querySelectorAll('.ocrl')]) n.remove();
  const o = pv.rec.ocr; if (!o || !o.lines) return;
  for (const ln of o.lines) {
    const b = PE.rectToView(pv, ln.rect); const fs = Math.max(4, b.height * 0.85);
    const el = h('span', {class: 'ocrl' + (PE.showOCR ? ' show' : ''), 'data-no-i18n': '', style: {left: b.left + 'px', top: b.top + 'px', fontSize: fs + 'px', lineHeight: b.height + 'px', height: b.height + 'px'}}, ln.text);
    pv.el.append(el);
    mctx.font = fs + 'px sans-serif'; const w = mctx.measureText(ln.text).width || 1; el.style.transform = `scaleX(${b.width / w})`; el.style.transformOrigin = '0 0';
  }
};
// ---- redact find preview ------------------------------------------------------------------------------
function drawRedactPreview(pv, ov) {
  for (const m of PE.redactFind.preview) {
    if (m.pi !== pv.pi) continue;
    for (const r of m.rects) { const b = PE.rectToView(pv, r); ov.append(h('div', {style: {position: 'absolute', left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', outline: '2px solid #d62828', background: 'rgba(214,40,40,.18)', pointerEvents: 'none'}})); }
  }
}
// ---- tool row ---------------------------------------------------------------------------------------------
PE.toolRow = () => {
  const row = []; const moreItems = [];
  TOOLS.forEach((t, k) => {
    const b = h('button', {class: 'ib' + (k >= 9 ? ' t-more' : '') + (k >= 3 && k < 9 ? ' t-more2' : ''), 'data-tool': t.id, title: t.label + (t.key ? ' (' + t.key.toUpperCase() + ')' : ''), 'aria-label': t.label, 'aria-pressed': 'false', html: ic(t.icon)});
    b.addEventListener('click', () => setTool(PE.tool === t.id && t.id !== 'select' ? 'select' : t.id));
    row.push(b); if (k === 15) row.push(h('span', {class: 'sep t-more'}));
  });
  row.push(h('span', {class: 'sep t-more2'}));
  for (const a of ACTIONS) { const b = h('button', {class: 'ib t-more2', 'data-act': a.id, title: a.label, 'aria-label': a.label, html: ic(a.icon)}); b.addEventListener('click', () => PE.doAction(a.id)); row.push(b); }
  const more = h('button', {class: 'ib more', title: T('More tools', '更多工具'), 'aria-label': T('More tools', '更多工具'), html: ic('more')});
  more.addEventListener('click', () => { const r = more.getBoundingClientRect(); const narrow = innerWidth <= 520;
    PE.menu([...TOOLS.filter((t, k) => k >= 9 || (narrow && k >= 3)).map(t => ({label: t.label, check: PE.tool === t.id, sc: t.key ? t.key.toUpperCase() : '', run: () => setTool(t.id)})), '-', ...(narrow ? ACTIONS.map(a => ({label: a.label, run: () => PE.doAction(a.id)})) : [])], r.left, r.bottom + 4); });
  row.push(more);
  row.push(h('span', {class: 'hint', id: 'hint'}, TOOLS[0].hint));
  void moreItems; return row;
};
})();
