/* 44-forms.js — AcroForm fields: list, fill (with our own appearance streams, CJK-safe), flatten, create.
 *
 * Works at the PDF dictionary level (pdf-lib's PDFForm is not used: its appearance generator cannot draw CJK).
 * Every text in an appearance stream is drawn with PE.fonts (fk.ops), so any Unicode value renders and stays
 * extractable; the fonts are put into the appearance stream's own /Resources.
 *
 * API
 *  PE.forms.list(doc) -> [{name, type, value, options, multiline, readOnly, required, maxLen, widgets}]
 *     name     fully-qualified "a.b.c" (partial names /T joined with '.')
 *     type     'text' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'button' | 'signature'
 *     value    text: string ('' when unset) | checkbox: bool | radio: selected on-state (export value) string or null
 *              | dropdown: string ('' when unset) | list: string[] | button/signature: null
 *     options  dropdown/list: [{value (export value), label (display text)}]
 *              checkbox/radio: [string] = the export values of its widgets in widget order, unique (the on-state
 *              names, or the /Opt entries when the field has a matching /Opt array; value uses the same strings)
 *              text/button/signature: []
 *     widgets  [{pageIndex (-1 when the widget is on no page), rect [x1,y1,x2,y2] normalised, hidden (bool),
 *              onState? (buttons: this widget's /AS on-state name; inferred when the file has none),
 *              exportValue? (buttons with /Opt: the /Opt text of this widget)}]
 *  PE.forms.fill(doc, values) -> {report: {warnings: [string]}}
 *     values {fullyQualifiedName: string | bool | string[]}
 *       text: String(value) (truncated to /MaxLen with a warning); checkbox: true/false (or an on-state name);
 *       radio: export value (on-state) or null/''/false to clear; dropdown: export value or display label;
 *       list: string or string[] (export values or labels).
 *     Sets /V (text strings as PDF text strings: literal for ASCII, UTF-16BE hex otherwise), /AS on button widgets,
 *     /I for choice fields; regenerates the appearance of every changed text/choice field (and of every text/choice
 *     field when the file had /NeedAppearances true, or whose widget has no appearance); creates simple on/off
 *     appearances for button widgets that have none. /NeedAppearances becomes false when every widget (signature
 *     fields excepted) has an /AP /N, else true. Unknown names, read-only fields and impossible values are skipped
 *     with a warning.
 *  PE.forms.flatten(doc, {names?}) -> {report: {warnings}, flattened: <number of fields>}
 *     names: fully-qualified names (a name also selects its descendants "name.x"); default all fields.
 *     Appearances are (re)generated first when /NeedAppearances is true or a widget lacks one; then every visible
 *     widget's /AP /N (the /AS state for buttons) is drawn into its page as a Form XObject placed per ISO 32000
 *     12.5.5 (BBox transformed by Matrix, fitted to Rect) after wrapping the existing page content in q..Q; the widgets
 *     leave /Annots, the fields leave the field tree (emptied parents pruned) and /AcroForm is removed when no field
 *     is left. Hidden / NoView widgets are not drawn.
 *  PE.forms.create(doc, pageIndex, spec) -> PDFRef of the (terminal / radio parent) field
 *     spec {type:'text'|'checkbox'|'radio'|'dropdown', name, rect:[x1,y1,x2,y2], rects?:[[..],..] (radio),
 *           options (dropdown: strings; radio: export values, one rect per option in `rects`, or one option + `rect`),
 *           value, group (radio group name, defaults to name), multiline, fontSize (0 = auto), required, readOnly}
 *     Creates /AcroForm when missing (/DR with /Helv, /DA "/Helv 0 Tf 0 g"). Dotted names create parent nodes.
 *     Throws a plain-English Error on a duplicate name (except: radio with an existing radio group of that name adds
 *     the given options as more buttons of the same group). Widgets get /F 4, /P, /MK (border + background), /BS;
 *     /MK /R follows the page /Rotate so the field reads upright. Appearances are generated immediately.
 *     Non-ASCII radio export values are stored as /Opt with index on-state names ("0","1",...).
 *
 * Limits: rich text (/RV) is ignored (plain /V is drawn); border styles beveled/inset drawn as solid, dashed as dashed;
 * on-states of button widgets without any appearance are inferred from /Opt, then from a short text label drawn just to
 * the right of the widget on the page, else 'Yes' (checkbox) / 'Choice<n>' (radio). No JavaScript, no calculation.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const L = () => window.PDFLib;
const MAX_DEPTH = 64, MAX_FIELDS = 20000, MAX_KIDS = 5000, MAX_OPTS = 2000, MAX_LINES = 500;

const F_RO = 1, F_REQ = 2;
const F_MULTI = 1 << 12, F_PASS = 1 << 13, F_COMB = 1 << 24;
const F_NOTOGGLE = 1 << 14, F_RADIO = 1 << 15, F_PUSH = 1 << 16;
const F_COMBO = 1 << 17, F_EDIT = 1 << 18, F_MULTISEL = 1 << 21;

// ---- small object helpers -------------------------------------------------------------------------------------
function H(doc) {
  if (!doc || !doc.context || !doc.catalog) throw new Error('PE.forms needs a pdf-lib PDFDocument');
  const P = L(), ctx = doc.context;
  const N = (s) => P.PDFName.of(s);
  const lk = (o) => { try { return o instanceof P.PDFRef ? ctx.lookup(o) : o; } catch (e) { return undefined; } };
  const isDict = (o) => o instanceof P.PDFDict;
  const isArr = (o) => o instanceof P.PDFArray;
  const isStream = (o) => o instanceof P.PDFStream;
  const get = (d, k) => { if (!isDict(d)) return undefined; try { return lk(d.get(N(k))); } catch (e) { return undefined; } };
  const num = (o, def) => { if (o instanceof P.PDFNumber) { const v = o.asNumber(); return isFinite(v) ? v : def; } return def; };
  const arr = (o, max) => { if (!isArr(o)) return []; const out = []; const n = Math.min(o.size(), max || MAX_KIDS); for (let i = 0; i < n; i++) out.push(o.get(i)); return out; };
  const nameText = (n) => {
    let s;
    try { s = n.decodeText(); } catch (e) { s = String(n.asString ? n.asString() : n).replace(/^\//, ''); }
    if (/[\x80-\xff]/.test(s)) { try { s = new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(s, c => c.charCodeAt(0) & 255)); } catch (e) {} }
    return s;
  };
  const txt = (o) => {
    if (o instanceof P.PDFString || o instanceof P.PDFHexString) { try { return o.decodeText(); } catch (e) { return ''; } }
    if (o instanceof P.PDFName) return nameText(o);
    if (o instanceof P.PDFNumber) return String(o.asNumber());
    return null;
  };
  const enc = (s) => {
    s = String(s == null ? '' : s);
    if (/^[\x20-\x7e\n\r\t]*$/.test(s)) return P.PDFString.of(s.replace(/[\\()]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t'));
    return P.PDFHexString.fromText(s);
  };
  const rectOf = (d) => {
    const r = arr(get(d, 'Rect'), 4).map(x => num(lk(x), NaN));
    if (r.length < 4 || r.some(v => !isFinite(v))) return [0, 0, 0, 0];
    return [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  };
  return {P, ctx, N, lk, isDict, isArr, isStream, get, num, arr, txt, enc, nameText, rectOf};
}

const r3 = (v) => { v = Math.round(v * 1000) / 1000; return Object.is(v, -0) ? 0 : v; };
const fmt = (...a) => a.map(r3).join(' ');

// ---- page label inference (for button widgets that carry no on-state at all) ---------------------------------
function pageTextRuns(h, pageNode) {
  const out = [];
  try {
    const P = h.P; let c = h.lk(pageNode.get(h.N('Contents')));
    const streams = h.isArr(c) ? h.arr(c, 64).map(h.lk) : [c];
    let src = '';
    for (const s of streams) {
      if (!(s instanceof P.PDFRawStream)) continue;
      let bytes; try { bytes = P.decodePDFRawStream(s).decode(); } catch (e) { continue; }
      if (bytes.length > 4e6) bytes = bytes.subarray(0, 4e6);
      let t = ''; for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      src += t + '\n';
      if (src.length > 4e6) break;
    }
    const re = /\((?:\\.|[^\\)])*\)|\[|\]|\/[^\s\/\[\]()<>{}%]*|<[0-9A-Fa-f\s]*>|[-+]?\d*\.?\d+|[A-Za-z'"*]+[0-9]?|%[^\n]*/g;
    let st = [], tm = [1, 0, 0, 1, 0, 0], tl = [1, 0, 0, 1, 0, 0], inArr = null, m, count = 0;
    const unesc = (s) => s.slice(1, -1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (x, g) => ({n: '\n', r: '', t: '\t', b: '', f: ''}[g] ?? (/^[0-7]/.test(g) ? String.fromCharCode(parseInt(g, 8)) : g)));
    while ((m = re.exec(src)) && count++ < 400000 && out.length < 5000) {
      const t = m[0];
      if (t[0] === '%') continue;
      if (t === '[') { inArr = []; continue; }
      if (t === ']') { st.push(inArr || []); inArr = null; continue; }
      if (inArr) { if (t[0] === '(') inArr.push(unesc(t)); continue; }
      if (t[0] === '(' || t[0] === '/' || t[0] === '<' || /^[-+.\d]/.test(t)) { st.push(t[0] === '(' ? unesc(t) : t); if (st.length > 64) st.shift(); continue; }
      const nums = () => st.map(Number);
      switch (t) {
        case 'BT': tm = [1, 0, 0, 1, 0, 0]; tl = tm.slice(); break;
        case 'Tm': { const n = nums().slice(-6); if (n.length === 6 && n.every(isFinite)) { tm = n; tl = n.slice(); } break; }
        case 'Td': case 'TD': { const n = nums().slice(-2); if (n.length === 2 && n.every(isFinite)) { tl = [tl[0], tl[1], tl[2], tl[3], tl[4] + n[0] * tl[0] + n[1] * tl[2], tl[5] + n[0] * tl[1] + n[1] * tl[3]]; tm = tl.slice(); } break; }
        case 'Tj': case "'": case '"': { const s = st[st.length - 1]; if (typeof s === 'string' && !/^[\/<\d.+-]/.test(s)) out.push({x: tm[4], y: tm[5], text: s}); break; }
        case 'TJ': { const a = st[st.length - 1]; if (Array.isArray(a)) out.push({x: tm[4], y: tm[5], text: a.join('')}); break; }
      }
      st = [];
    }
  } catch (e) {}
  return out;
}

// ---- field tree -----------------------------------------------------------------------------------------------
const INH = ['FT', 'Ff', 'V', 'DA', 'Q', 'Opt', 'MaxLen', 'TI', 'I', 'DV'];

function collect(doc) {
  const h = H(doc), {P, N, lk, isDict, get, arr, txt, num} = h;
  const af = lk(doc.catalog.get(N('AcroForm')));
  const pages = (() => { try { return doc.getPages(); } catch (e) { return []; } })();
  const annotPage = new Map();            // annot dict -> page index
  const pageByRef = new Map();
  pages.forEach((pg, i) => {
    try { pageByRef.set(pg.ref.toString(), i); } catch (e) {}
    for (const a of h.arr(lk(pg.node.get(N('Annots'))), 20000)) { const d = lk(a); if (isDict(d) && !annotPage.has(d)) annotPage.set(d, i); }
  });
  const fields = [];
  if (!isDict(af)) return {h, af: null, fields, pages, annotPage};
  const seen = new Set();
  const labelCache = new Map();
  const widgetPage = (wd) => {
    if (annotPage.has(wd)) return annotPage.get(wd);
    const p = wd.get(N('P'));
    if (p instanceof P.PDFRef && pageByRef.has(p.toString())) return pageByRef.get(p.toString());
    return -1;
  };
  const isWidgetish = (d) => { const st = get(d, 'Subtype'); return (st instanceof P.PDFName && st.asString() === '/Widget') || get(d, 'Rect') !== undefined; };
  function walk(ref, node, parentName, inh, depth, parentNode) {
    if (!isDict(node) || depth > MAX_DEPTH || fields.length >= MAX_FIELDS) return;
    if (seen.has(node)) return;
    seen.add(node);
    const T = txt(get(node, 'T'));
    const name = T != null ? (parentName ? parentName + '.' + T : T) : parentName;
    const inh2 = Object.assign({}, inh);
    for (const k of INH) { const v = get(node, k); if (v !== undefined) inh2[k] = v; }
    const kidsArr = get(node, 'Kids');
    const kids = h.arr(kidsArr, MAX_KIDS).map(r => ({ref: r instanceof P.PDFRef ? r : null, d: lk(r)})).filter(k => isDict(k.d));
    const fieldKids = kids.filter(k => get(k.d, 'T') !== undefined || (get(k.d, 'Kids') !== undefined && !isWidgetish(k.d)));
    const widgetKids = kids.filter(k => !fieldKids.includes(k) && !seen.has(k.d));
    for (const k of fieldKids) walk(k.ref, k.d, name, inh2, depth + 1, node);
    if (fieldKids.length && !widgetKids.length) return;
    const widgets = [];
    if (widgetKids.length) for (const k of widgetKids) { seen.add(k.d); widgets.push({ref: k.ref, dict: k.d}); }
    else if (!kids.length && isWidgetish(node)) widgets.push({ref, dict: node});
    const ft = inh2.FT instanceof P.PDFName ? inh2.FT.asString().slice(1) : '';
    const ff = num(inh2.Ff, 0) | 0;
    let type;
    if (ft === 'Tx') type = 'text';
    else if (ft === 'Btn') type = ff & F_PUSH ? 'button' : ff & F_RADIO ? 'radio' : 'checkbox';
    else if (ft === 'Ch') type = ff & F_COMBO ? 'dropdown' : 'list';
    else if (ft === 'Sig') type = 'signature';
    else type = null;
    if (!type) return;
    const rec = {name: name || '', ref, dict: node, parent: parentNode, inh: inh2, ff, type, widgets, h, af};
    for (const w of widgets) {
      w.pageIndex = widgetPage(w.dict);
      w.rect = h.rectOf(w.dict);
      w.hidden = !!((num(get(w.dict, 'F'), 0) | 0) & (2 | 32));
    }
    if (type === 'checkbox' || type === 'radio') {
      const opt = h.arr(inh2.Opt, MAX_OPTS).map(o => txt(lk(o)));
      widgets.forEach((w, i) => {
        w.onState = onStateOf(h, w.dict);
        if (w.onState == null && opt[i] != null && widgets.length === opt.length) { w.onState = String(i); w.inferred = true; }
        if (w.onState == null && w.pageIndex >= 0 && pages[w.pageIndex]) {
          if (!labelCache.has(w.pageIndex)) labelCache.set(w.pageIndex, pageTextRuns(h, pages[w.pageIndex].node));
          const lab = nearLabel(labelCache.get(w.pageIndex), w.rect);
          if (lab && !widgets.some(o => o.onState === lab)) { w.onState = lab; w.inferred = true; }
        }
      });
      widgets.forEach((w, i) => {
        if (w.onState == null) { w.onState = type === 'checkbox' ? 'Yes' : 'Choice' + (i + 1); w.inferred = true; }
        w.exportValue = (opt.length === widgets.length && opt[i] != null) ? opt[i] : w.onState;
      });
      rec.opt = opt;
    }
    fields.push(rec);
  }
  for (const f of h.arr(get(af, 'Fields'), MAX_FIELDS)) {
    const d = lk(f);
    walk(f instanceof P.PDFRef ? f : null, d, '', {}, 0, null);
  }
  return {h, af, fields, pages, annotPage};
}

function onStateOf(h, wd) {
  const ap = h.get(wd, 'AP');
  for (const k of ['N', 'D']) {
    const s = h.get(ap, k);
    if (h.isDict(s)) {
      for (const key of s.keys()) { const t = h.nameText(key); if (t !== 'Off') return t; }
    }
  }
  const as = h.get(wd, 'AS');
  if (as instanceof h.P.PDFName) { const t = h.nameText(as); if (t !== 'Off') return t; }
  return null;
}

function nearLabel(runs, rect) {
  if (!runs || !runs.length) return null;
  let best = null, bd = 1e9;
  const [x1, y1, x2, y2] = rect;
  for (const r of runs) {
    const t = String(r.text).trim();
    if (!t || t.length > 32 || /[\x00-\x1f]/.test(t)) continue;
    if (r.x < x2 - 1 || r.x > x2 + 40) continue;
    if (r.y < y1 - 4 || r.y > y2 + 2) continue;
    const d = r.x - x2;
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

function optionsOf(h, rec) {
  return h.arr(rec.inh.Opt, MAX_OPTS).map(o => {
    o = h.lk(o);
    if (h.isArr(o)) { const a = h.txt(h.lk(o.get(0))), b = o.size() > 1 ? h.txt(h.lk(o.get(1))) : a; return {value: a == null ? '' : a, label: b == null ? (a || '') : b}; }
    const s = h.txt(o); return {value: s == null ? '' : s, label: s == null ? '' : s};
  });
}

function valueOf(h, rec) {
  const v = rec.inh.V;
  switch (rec.type) {
    case 'text': { const s = h.txt(v); return s == null ? '' : s; }
    case 'checkbox': return v instanceof h.P.PDFName ? h.nameText(v) !== 'Off' : (h.txt(v) || 'Off') !== 'Off';
    case 'radio': {
      const s = v instanceof h.P.PDFName ? h.nameText(v) : h.txt(v);
      if (s == null || s === 'Off' || s === '') return null;
      const w = rec.widgets.find(w => w.onState === s);
      return w && w.exportValue != null ? w.exportValue : s;
    }
    case 'dropdown': { if (h.isArr(v)) return h.txt(h.lk(v.get(0))) || ''; const s = h.txt(v); return s == null ? '' : s; }
    case 'list': {
      if (h.isArr(v)) return h.arr(v, MAX_OPTS).map(x => h.txt(h.lk(x))).filter(x => x != null);
      const s = h.txt(v); return s == null || s === '' ? [] : [s];
    }
    default: return null;
  }
}

// ---- list -----------------------------------------------------------------------------------------------------
function list(doc) {
  const {h, fields} = collect(doc);
  return fields.map(rec => {
    let options = [];
    if (rec.type === 'dropdown' || rec.type === 'list') options = optionsOf(h, rec);
    else if (rec.type === 'checkbox' || rec.type === 'radio') { const s = []; for (const w of rec.widgets) if (!s.includes(w.exportValue)) s.push(w.exportValue); options = s; }
    const ml = h.num(rec.inh.MaxLen, NaN);
    return {
      name: rec.name, type: rec.type, value: valueOf(h, rec), options,
      multiline: rec.type === 'text' && !!(rec.ff & F_MULTI), readOnly: !!(rec.ff & F_RO), required: !!(rec.ff & F_REQ),
      maxLen: isFinite(ml) && ml > 0 ? ml | 0 : null,
      widgets: rec.widgets.map(w => {
        const o = {pageIndex: w.pageIndex, rect: w.rect.slice(), hidden: w.hidden};
        if (rec.type === 'checkbox' || rec.type === 'radio') { o.onState = w.onState; if (w.exportValue !== w.onState) o.exportValue = w.exportValue; }
        return o;
      }),
    };
  });
}

// ---- appearance generation ------------------------------------------------------------------------------------
function colorOps(arrObj, h, stroke) {
  const c = h.arr(arrObj, 4).map(x => h.num(h.lk(x), 0));
  if (c.length === 1) return fmt(c[0]) + (stroke ? ' G' : ' g');
  if (c.length === 3) return fmt(...c) + (stroke ? ' RG' : ' rg');
  if (c.length === 4) return fmt(...c) + (stroke ? ' K' : ' k');
  return null;
}
function parseDA(s) {
  const out = {font: 'Helv', size: 0, color: [0, 0, 0]};
  if (!s) return out;
  const t = String(s).slice(0, 2000).split(/\s+/).filter(Boolean);
  for (let i = 0; i < t.length; i++) {
    const n = (k) => parseFloat(t[i - k]);
    if (t[i] === 'Tf' && i >= 2) { out.font = t[i - 2].replace(/^\//, ''); const v = n(1); out.size = isFinite(v) && v >= 0 ? Math.min(v, 300) : 0; }
    else if (t[i] === 'g' && i >= 1 && isFinite(n(1))) out.color = [n(1), n(1), n(1)];
    else if (t[i] === 'rg' && i >= 3 && [1, 2, 3].every(k => isFinite(n(k)))) out.color = [n(3), n(2), n(1)];
    else if (t[i] === 'k' && i >= 4 && [1, 2, 3, 4].every(k => isFinite(n(k)))) { const [c, m, y, k] = [n(4), n(3), n(2), n(1)]; out.color = [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]; }
  }
  out.color = out.color.map(v => Math.max(0, Math.min(1, v)));
  return out;
}
function styleFor(h, af, fontName) {
  const st = {family: 'sans', bold: false, italic: false};
  let base = fontName || '';
  try {
    const f = h.get(h.get(h.get(af, 'DR'), 'Font'), fontName);
    const b = h.get(f, 'BaseFont'); if (b) base = h.nameText(b);
  } catch (e) {}
  if (/times|serif|song|ming|tiro/i.test(base) && !/sans/i.test(base)) st.family = 'serif';
  if (/cour|mono|cour/i.test(base)) st.family = 'mono';
  if (/bold|black|heavy|bd\b/i.test(base)) st.bold = true;
  if (/italic|oblique/i.test(base)) st.italic = true;
  return st;
}
function geom(h, wd) {
  const r = h.rectOf(wd);
  let w = r[2] - r[0], ht = r[3] - r[1];
  if (!(w > 0)) w = 1; if (!(ht > 0)) ht = 1;
  let rot = ((Math.round(h.num(h.get(h.get(wd, 'MK'), 'R'), 0) / 90) * 90) % 360 + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const W = swap ? ht : w, Hh = swap ? w : ht;
  const M = {0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, -1, 1, 0, 0, 0]}[rot];
  return {W, H: Hh, M, rot};
}
function borderInfo(h, wd) {
  const mk = h.get(wd, 'MK'), bs = h.get(wd, 'BS');
  const bg = colorOps(h.get(mk, 'BG'), h, false), bc = colorOps(h.get(mk, 'BC'), h, true);
  let bw = h.num(h.get(bs, 'W'), NaN);
  if (!isFinite(bw)) { const b = h.arr(h.get(wd, 'Border'), 3); bw = b.length >= 3 ? h.num(h.lk(b[2]), 1) : 1; }
  bw = Math.max(0, Math.min(bw, 20));
  const s = h.get(bs, 'S'); const style = s instanceof h.P.PDFName ? s.asString().slice(1) : 'S';
  return {bg, bc, bw: bc ? bw : 0, style};
}
function frameOps(b, W, Hh, round) {
  let s = '';
  if (round) {
    const cx = W / 2, cy = Hh / 2, r = Math.max(0.5, Math.min(W, Hh) / 2 - b.bw / 2);
    const k = 0.5523 * r;
    const circle = `${fmt(cx + r, cy)} m ${fmt(cx + r, cy + k, cx + k, cy + r, cx, cy + r)} c ${fmt(cx - k, cy + r, cx - r, cy + k, cx - r, cy)} c ${fmt(cx - r, cy - k, cx - k, cy - r, cx, cy - r)} c ${fmt(cx + k, cy - r, cx + r, cy - k, cx + r, cy)} c`;
    if (b.bg) s += `${b.bg}\n${circle} f\n`;
    if (b.bc && b.bw > 0) s += `${b.bc}\n${fmt(b.bw)} w\n${circle} s\n`;
    return s;
  }
  if (b.bg) s += `${b.bg}\n0 0 ${fmt(W, Hh)} re f\n`;
  if (b.bc && b.bw > 0) {
    if (b.style === 'U') s += `${b.bc}\n${fmt(b.bw)} w\n0 ${fmt(b.bw / 2)} m ${fmt(W, b.bw / 2)} l S\n`;
    else s += `${b.bc}\n${fmt(b.bw)} w\n${b.style === 'D' ? '[3] 0 d\n' : ''}${fmt(b.bw / 2, b.bw / 2, W - b.bw, Hh - b.bw)} re S\n${b.style === 'D' ? '[] 0 d\n' : ''}`;
  }
  return s;
}

function textOps(fk, res, text, o) {
  const r = fk.ops(text, o);
  Object.assign(res.fonts, r.resources.fonts || {});
  Object.assign(res.extGStates, r.resources.extGStates || {});
  return r.operators.map(x => x.toString()).join('\n') + '\n';
}

let segmenter = null;
try { segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'}); } catch (e) {}
const graphemes = (s) => segmenter ? Array.from(segmenter.segment(s), x => x.segment) : Array.from(s);

function wrapLines(fk, text, size, style, maxW) {
  const out = [];
  for (const para of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (out.length >= MAX_LINES) break;
    if (fk.width(para, size, style) <= maxW) { out.push(para); continue; }
    // tokens: runs of non-space Latin, single CJK graphemes, spaces
    const toks = para.match(/\s+|[⺀-鿿가-힯豈-﫿＀-￯　-〿]|[^\s⺀-鿿가-힯豈-﫿＀-￯　-〿]+/g) || [];
    let line = '';
    for (let tk of toks) {
      if (out.length >= MAX_LINES) break;
      const cand = line + tk;
      if (fk.width(cand, size, style) <= maxW || !line.trim()) {
        if (!line.trim() && fk.width(cand, size, style) > maxW && !/^\s+$/.test(tk)) {
          // a single over-long word: break by graphemes
          let cur = line.trim() ? line : '';
          for (const g of graphemes(tk)) {
            if (cur && fk.width(cur + g, size, style) > maxW) { out.push(cur); cur = ''; if (out.length >= MAX_LINES) break; }
            cur += g;
          }
          line = cur;
        } else line = cand;
      } else {
        out.push(line.replace(/\s+$/, ''));
        line = /^\s+$/.test(tk) ? '' : tk;
        if (line && fk.width(line, size, style) > maxW) {
          let cur = '';
          for (const g of graphemes(line)) {
            if (cur && fk.width(cur + g, size, style) > maxW) { out.push(cur); cur = ''; }
            cur += g;
          }
          line = cur;
        }
      }
    }
    out.push(line.replace(/\s+$/, ''));
  }
  return out;
}

function makeForm(h, content, g, res, extraRes) {
  const P = h.P, ctx = h.ctx;
  const resObj = {};
  if (Object.keys(res.fonts).length) resObj.Font = Object.assign({}, res.fonts);
  if (Object.keys(res.extGStates).length) resObj.ExtGState = Object.assign({}, res.extGStates);
  Object.assign(resObj, extraRes || {});
  const st = ctx.flateStream(content, {Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: [0, 0, r3(g.W), r3(g.H)], Matrix: g.M, Resources: resObj});
  return ctx.register(st);
}

// variable-text field (text / dropdown / list) appearance for every widget
function genVT(rec, fk) {
  const h = rec.h, af = rec.af;
  const value = valueOf(h, rec);
  const opts = (rec.type === 'dropdown' || rec.type === 'list') ? optionsOf(h, rec) : [];
  for (const w of rec.widgets) {
    const wd = w.dict;
    const g = geom(h, wd), b = borderInfo(h, wd);
    const daStr = h.txt(h.get(wd, 'DA')) || h.txt(rec.inh.DA) || h.txt(h.get(af, 'DA')) || '/Helv 0 Tf 0 g';
    const da = parseDA(daStr);
    const style = styleFor(h, af, da.font);
    const qv = h.get(wd, 'Q') !== undefined ? h.get(wd, 'Q') : rec.inh.Q;
    const q = Math.max(0, Math.min(2, h.num(qv, 0) | 0));
    const res = {fonts: {}, extGStates: {}};
    const pad = Math.max(2, b.bw * 2);
    const innerW = Math.max(1, g.W - 2 * pad), innerH = Math.max(1, g.H - 2 * pad);
    let s = frameOps(b, g.W, g.H, false);
    s += '/Tx BMC\nq\n' + fmt(b.bw, b.bw, Math.max(0, g.W - 2 * b.bw), Math.max(0, g.H - 2 * b.bw)) + ' re W n\n';
    const xFor = (line, size) => {
      if (q === 0) return pad;
      const lw = fk.width(line, size, style);
      return q === 1 ? (g.W - lw) / 2 : g.W - pad - lw;
    };
    const draw = (line, x, y, size) => textOps(fk, res, line, {x, y, size, color: da.color, family: style.family, bold: style.bold, italic: style.italic});
    if (rec.type === 'list') {
      const size = da.size > 0 ? da.size : 12;
      const rowH = size * 1.2 + 0.4;
      const sel = new Set(Array.isArray(value) ? value : []);
      let top = h.num(rec.inh.TI, 0) | 0;
      const selIdx = opts.map((o, i) => sel.has(o.value) || sel.has(o.label) ? i : -1).filter(i => i >= 0);
      const visible = Math.max(1, Math.floor(innerH / rowH));
      if (selIdx.length && (selIdx[0] < top || selIdx[0] >= top + visible)) top = Math.max(0, selIdx[0]);
      if (top >= opts.length) top = 0;
      let y = g.H - b.bw - 1;
      for (let i = top; i < opts.length && i < top + visible + 1 && i - top < MAX_LINES; i++) {
        const yTop = y - (i - top) * rowH;
        if (selIdx.includes(i)) s += `q 0.6 0.757 0.855 rg ${fmt(b.bw, yTop - rowH, g.W - 2 * b.bw, rowH)} re f Q\n`;
        s += draw(opts[i].label, xFor(opts[i].label, size), yTop - rowH + 0.25 * size + 0.4 * (rowH - 1.15 * size) / 0.8 * 0.5, size);
      }
    } else {
      let text;
      if (rec.type === 'dropdown') { const o = opts.find(o => o.value === value); text = o ? o.label : String(value || ''); }
      else { text = String(value || ''); if (rec.ff & F_PASS) text = '*'.repeat(graphemes(text).length); }
      const multiline = rec.type === 'text' && (rec.ff & F_MULTI);
      const maxLen = h.num(rec.inh.MaxLen, 0) | 0;
      if (multiline) {
        let size = da.size > 0 ? da.size : 12, lines;
        for (let tries = 0; tries < 40; tries++) {
          lines = wrapLines(fk, text, size, style, innerW);
          if (da.size > 0 || lines.length * size * 1.2 <= innerH + 0.2 * size || size <= 4) break;
          size = Math.max(4, size - 0.5);
        }
        let y = g.H - pad - size * 0.9;
        for (const line of lines) {
          if (y < -size) break;
          if (line) s += draw(line, xFor(line, size), y, size);
          y -= size * 1.2;
        }
      } else if ((rec.ff & F_COMB) && maxLen > 0 && rec.type === 'text' && !(rec.ff & F_PASS)) {
        const cell = g.W / maxLen;
        let size = da.size > 0 ? da.size : Math.max(2, Math.min(12, innerH / 1.15, cell * 0.9));
        const y = (g.H - 1.15 * size) / 2 + 0.25 * size;
        graphemes(text).slice(0, maxLen).forEach((ch, i) => { s += draw(ch, i * cell + (cell - fk.width(ch, size, style)) / 2, y, size); });
      } else {
        text = text.replace(/[\r\n]+/g, ' ');
        let size = da.size;
        if (!(size > 0)) {
          size = Math.max(2, Math.min(12, innerH / 1.15));
          const tw = fk.width(text, size, style);
          if (tw > innerW && tw > 0) size = Math.max(2, size * innerW / tw);
        }
        const y = (g.H - 1.15 * size) / 2 + 0.25 * size;
        if (text) s += draw(text, xFor(text, size), y, size);
      }
    }
    s += 'Q\nEMC\n';
    const ref = makeForm(h, s, g, res);
    wd.set(h.N('AP'), h.ctx.obj({N: ref}));
  }
}

// button (checkbox / radio) appearances: /N and /D with on-state + /Off
function genBtn(rec, w) {
  const h = rec.h, wd = w.dict;
  const g = geom(h, wd), b = borderInfo(h, wd);
  const round = rec.type === 'radio';
  const da = parseDA(h.txt(h.get(wd, 'DA')) || h.txt(rec.inh.DA) || '');
  const col = da.color.map(r3).join(' ') + ' rg';
  const colS = da.color.map(r3).join(' ') + ' RG';
  const sz = Math.min(g.W, g.H), ox = (g.W - sz) / 2, oy = (g.H - sz) / 2;
  let mark;
  if (round) {
    const cx = g.W / 2, cy = g.H / 2, r = Math.max(0.5, sz * 0.25), k = 0.5523 * r;
    mark = `${col}\n${fmt(cx + r, cy)} m ${fmt(cx + r, cy + k, cx + k, cy + r, cx, cy + r)} c ${fmt(cx - k, cy + r, cx - r, cy + k, cx - r, cy)} c ${fmt(cx - r, cy - k, cx - k, cy - r, cx, cy - r)} c ${fmt(cx + k, cy - r, cx + r, cy - k, cx + r, cy)} c f\n`;
  } else {
    mark = `${colS}\n${fmt(Math.max(0.8, sz * 0.12))} w 1 J 1 j\n${fmt(ox + sz * 0.22, oy + sz * 0.52)} m ${fmt(ox + sz * 0.42, oy + sz * 0.28)} l ${fmt(ox + sz * 0.8, oy + sz * 0.76)} l S\n`;
  }
  const down = Object.assign({}, b, {bg: '0.75 g'});
  const mk = (frame, on) => makeForm(h, 'q\n' + frame + (on ? mark : '') + 'Q\n', g, {fonts: {}, extGStates: {}});
  const on = w.onState;
  const nOn = mk(frameOps(b, g.W, g.H, round), true), nOff = mk(frameOps(b, g.W, g.H, round), false);
  const dOn = mk(frameOps(down, g.W, g.H, round), true), dOff = mk(frameOps(down, g.W, g.H, round), false);
  const N = h.ctx.obj({}), D = h.ctx.obj({});
  N.set(h.N(on), nOn); N.set(h.N('Off'), nOff); D.set(h.N(on), dOn); D.set(h.N('Off'), dOff);
  wd.set(h.N('AP'), h.ctx.obj({N, D}));
  if (!(h.get(wd, 'AS') instanceof h.P.PDFName)) wd.set(h.N('AS'), h.N('Off'));
}

function hasAPN(h, wd, stateNeeded) {
  const n = h.get(h.get(wd, 'AP'), 'N');
  if (h.isStream(n)) return true;
  if (h.isDict(n)) {
    if (!stateNeeded) return n.keys().length > 0;
    return true;
  }
  return false;
}

// set /AS for buttons from a chosen on-state ('Off' / null clears)
function setButtons(rec, chosen) {
  const h = rec.h;
  for (const w of rec.widgets) {
    const st = chosen != null && w.onState === chosen ? w.onState : 'Off';
    if (!hasAPN(h, w.dict)) genBtn(rec, w);
    // widget with an inferred state but an existing AP without that key: rebuild
    const n = h.get(h.get(w.dict, 'AP'), 'N');
    if (st !== 'Off' && h.isDict(n) && !n.get(h.N(st))) genBtn(rec, w);
    w.dict.set(h.N('AS'), h.N(st));
  }
  rec.dict.set(h.N('V'), h.N(chosen == null ? 'Off' : chosen));
}

function ensureAll(st, fk, force) {
  const h = st.h;
  const na = !!(st.af && h.get(st.af, 'NeedAppearances') instanceof h.P.PDFBool && h.get(st.af, 'NeedAppearances').asBoolean());
  for (const rec of st.fields) {
    if (rec.type === 'text' || rec.type === 'dropdown' || rec.type === 'list') {
      if (force.has(rec) || na || rec.widgets.some(w => !hasAPN(h, w.dict))) genVT(rec, fk);
    } else if (rec.type === 'checkbox' || rec.type === 'radio') {
      for (const w of rec.widgets) {
        if (!hasAPN(h, w.dict)) genBtn(rec, w);
        if (!(h.get(w.dict, 'AS') instanceof h.P.PDFName)) {
          const v = valueOf(h, rec);
          const on = rec.type === 'checkbox' ? (v ? w.onState : 'Off') : (v === w.onState ? v : 'Off');
          w.dict.set(h.N('AS'), h.N(on || 'Off'));
        }
      }
    }
  }
}
function updateNeedAppearances(st, allowFalse) {
  const h = st.h;
  if (!st.af) return;
  const all = st.fields.every(rec => rec.type === 'signature' || rec.widgets.every(w => hasAPN(h, w.dict)));
  if (!all) st.af.set(h.N('NeedAppearances'), h.P.PDFBool.True);
  else if (allowFalse) st.af.set(h.N('NeedAppearances'), h.P.PDFBool.False);
}

// ---- fill -----------------------------------------------------------------------------------------------------
function fill(doc, values) {
  const warnings = [];
  const st = collect(doc), h = st.h;
  if (!st.af) { if (values && Object.keys(values).length) warnings.push('This document has no form fields.'); return {report: {warnings}}; }
  const fk = PE.fonts.attach(doc);
  const byName = new Map();
  for (const r of st.fields) { if (!byName.has(r.name)) byName.set(r.name, []); byName.get(r.name).push(r); }
  const changed = new Set();
  let n = 0;
  for (const [name, val] of Object.entries(values || {})) {
    if (++n > MAX_FIELDS) break;
    const recs = byName.get(name);
    if (!recs) { warnings.push(`No form field named "${name}".`); continue; }
    for (const rec of recs) {
      if (rec.ff & F_RO) { warnings.push(`Field "${name}" is read-only and was not changed.`); continue; }
      try {
        switch (rec.type) {
          case 'text': {
            let s = Array.isArray(val) ? val.join(', ') : (val == null || val === false ? '' : val === true ? 'Yes' : String(val));
            const ml = h.num(rec.inh.MaxLen, 0) | 0;
            if (ml > 0) { const gs = graphemes(s); if (gs.length > ml) { s = gs.slice(0, ml).join(''); warnings.push(`Field "${name}" allows at most ${ml} characters; the value was shortened.`); } }
            rec.dict.set(h.N('V'), h.enc(s));
            changed.add(rec); break;
          }
          case 'checkbox': {
            let chosen = null;
            if (typeof val === 'string' && rec.widgets.some(w => w.onState === val)) chosen = val;
            else if (val === true || (typeof val === 'string' && !/^(|off|false|no|0)$/i.test(val.trim())) || (typeof val === 'number' && val)) chosen = rec.widgets.length ? rec.widgets[0].onState : 'Yes';
            setButtons(rec, chosen); break;
          }
          case 'radio': {
            if (val == null || val === false || val === '' || val === 'Off') {
              if (rec.ff & F_NOTOGGLE) warnings.push(`Radio group "${name}" normally keeps one option selected; it was cleared anyway.`);
              setButtons(rec, null); break;
            }
            const sv = String(val);
            let w = rec.widgets.find(w => w.onState === sv);
            if (!w && rec.opt) { const i = rec.opt.indexOf(sv); if (i >= 0 && rec.widgets[i]) w = rec.widgets[i]; }
            if (!w) w = rec.widgets.find(w => w.onState.toLowerCase() === sv.toLowerCase());
            if (!w) { warnings.push(`Radio group "${name}" has no option "${sv}" (options: ${rec.widgets.map(w => w.onState).join(', ')}).`); break; }
            setButtons(rec, w.onState); break;
          }
          case 'dropdown': case 'list': {
            const opts = optionsOf(h, rec);
            const want = Array.isArray(val) ? val.map(String) : (val == null || val === false ? [] : [String(val)]);
            const pick = [], idx = [];
            for (const v of want.slice(0, MAX_OPTS)) {
              let i = opts.findIndex(o => o.value === v);
              if (i < 0) i = opts.findIndex(o => o.label === v);
              if (i < 0) {
                if (rec.type === 'dropdown' && (rec.ff & F_EDIT)) { pick.push(v); continue; }
                warnings.push(`Field "${name}" has no option "${v}".`); continue;
              }
              if (!idx.includes(i)) { idx.push(i); pick.push(opts[i].value); }
            }
            if (want.length && !pick.length) break;
            const multi = rec.type === 'list' && (rec.ff & F_MULTISEL);
            if (!multi && pick.length > 1) { warnings.push(`Field "${name}" accepts one choice; only "${pick[0]}" was used.`); pick.length = 1; idx.length = Math.min(idx.length, 1); }
            if (!pick.length) rec.dict.delete(h.N('V'));
            else if (pick.length === 1) rec.dict.set(h.N('V'), h.enc(pick[0]));
            else rec.dict.set(h.N('V'), h.ctx.obj(pick.map(p => h.enc(p))));
            idx.sort((a, b) => a - b);
            if (idx.length) rec.dict.set(h.N('I'), h.ctx.obj(idx)); else rec.dict.delete(h.N('I'));
            rec.inh.V = h.get(rec.dict, 'V'); rec.inh.I = h.get(rec.dict, 'I');
            changed.add(rec); break;
          }
          default: warnings.push(`Field "${name}" is a ${rec.type} and cannot be filled.`);
        }
        rec.inh.V = h.get(rec.dict, 'V');
      } catch (e) { warnings.push(`Field "${name}" could not be filled (${e && e.message || e}).`); }
    }
  }
  ensureAll(st, fk, changed);
  updateNeedAppearances(st, true);
  return {report: {warnings}};
}

// ---- flatten --------------------------------------------------------------------------------------------------
function flatten(doc, opts) {
  opts = opts || {};
  const warnings = [];
  const st = collect(doc), h = st.h, {P, N, ctx} = h;
  if (!st.af) return {report: {warnings}, flattened: 0};
  const names = Array.isArray(opts.names) ? opts.names.map(String) : null;
  const sel = names ? st.fields.filter(r => names.some(n => r.name === n || r.name.startsWith(n + '.'))) : st.fields.slice();
  if (names) for (const n of names) if (!st.fields.some(r => r.name === n || r.name.startsWith(n + '.'))) warnings.push(`No form field named "${n}".`);
  if (!sel.length) return {report: {warnings}, flattened: 0};
  const fk = PE.fonts.attach(doc);
  // (re)generate appearances where needed — only for the selected fields
  ensureAll(Object.assign({}, st, {fields: sel}), fk, new Set());
  const dr = h.get(st.af, 'DR');
  const perPage = new Map();
  const removeRefs = new Set(), removeDicts = new Set();
  for (const rec of sel) {
    for (const w of rec.widgets) {
      removeDicts.add(w.dict);
      if (w.hidden || w.pageIndex < 0 || !st.pages[w.pageIndex]) continue;
      let n = h.get(h.get(w.dict, 'AP'), 'N'), nRef = h.get(w.dict, 'AP') ? h.get(w.dict, 'AP').get(N('N')) : null;
      if (h.isDict(n)) {
        const as = h.get(w.dict, 'AS');
        if (!(as instanceof P.PDFName)) continue;
        nRef = n.get(as); n = h.lk(nRef);
      }
      if (!h.isStream(n)) continue;
      if (!(nRef instanceof P.PDFRef)) { nRef = ctx.register(n); }
      const sd = n.dict;
      if (!(sd.get(N('Subtype')))) sd.set(N('Subtype'), N('Form'));
      if (!(sd.get(N('Type')))) sd.set(N('Type'), N('XObject'));
      if (!sd.get(N('Resources')) && h.isDict(dr)) sd.set(N('Resources'), dr);
      const bb = h.arr(h.get(sd, 'BBox'), 4).map(x => h.num(h.lk(x), NaN));
      if (bb.length < 4 || bb.some(v => !isFinite(v))) continue;
      let m = h.arr(h.get(sd, 'Matrix'), 6).map(x => h.num(h.lk(x), NaN));
      if (m.length < 6 || m.some(v => !isFinite(v))) m = [1, 0, 0, 1, 0, 0];
      const pts = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const bx1 = Math.min(...pts.map(p => p[0])), bx2 = Math.max(...pts.map(p => p[0]));
      const by1 = Math.min(...pts.map(p => p[1])), by2 = Math.max(...pts.map(p => p[1]));
      const r = w.rect;
      if (!(bx2 - bx1 > 0) || !(by2 - by1 > 0) || !(r[2] - r[0] > 0) || !(r[3] - r[1] > 0)) continue;
      const sx = (r[2] - r[0]) / (bx2 - bx1), sy = (r[3] - r[1]) / (by2 - by1);
      const tx = r[0] - bx1 * sx, ty = r[1] - by1 * sy;
      const page = st.pages[w.pageIndex];
      if (!perPage.has(page)) perPage.set(page, []);
      perPage.get(page).push({ref: nRef, cm: [sx, 0, 0, sy, tx, ty]});
    }
    if (rec.ref) removeRefs.add(rec.ref);
    for (const w of rec.widgets) if (w.ref) removeRefs.add(w.ref);
  }
  // draw into pages
  for (const [page, items] of perPage) {
    const node = page.node;
    try { node.normalize(); } catch (e) {}
    let s = 'Q\n';
    for (const it of items) {
      const key = node.newXObject('PEfx', it.ref);
      s += `q ${fmt(...it.cm)} cm ${key.toString()} Do Q\n`;
    }
    const qRef = ctx.register(ctx.stream('q\n'));
    const endRef = ctx.register(ctx.flateStream(s));
    const c = node.get(N('Contents')), cl = h.lk(c);
    let list = [];
    if (h.isArr(cl)) list = h.arr(cl, 100000); else if (c) list = [c];
    node.set(N('Contents'), ctx.obj([qRef, ...list, endRef]));
  }
  // remove widgets from page annotations
  for (const pg of st.pages) {
    const ann = h.lk(pg.node.get(N('Annots')));
    if (!h.isArr(ann)) continue;
    const keep = h.arr(ann, 100000).filter(a => !removeDicts.has(h.lk(a)));
    if (keep.length === ann.size()) continue;
    if (keep.length) pg.node.set(N('Annots'), ctx.obj(keep)); else pg.node.delete(N('Annots'));
  }
  // remove fields from the tree, pruning empty parents
  const fieldsArr = h.get(st.af, 'Fields');
  const removeFrom = (holder, key, target) => {
    const a = h.get(holder, key);
    if (!h.isArr(a)) return 0;
    const keep = h.arr(a, MAX_KIDS * 4).filter(x => h.lk(x) !== target);
    holder.set(N(key), ctx.obj(keep));
    return keep.length;
  };
  const parentOf = new Map();
  (function index(holderArr, parent, depth) {
    if (depth > MAX_DEPTH) return;
    for (const x of h.arr(holderArr, MAX_KIDS)) {
      const d = h.lk(x);
      if (!h.isDict(d) || parentOf.has(d)) continue;
      parentOf.set(d, parent);
      index(h.get(d, 'Kids'), d, depth + 1);
    }
  })(fieldsArr, null, 0);
  for (const rec of sel) {
    let node = rec.dict, depth = 0;
    while (node && depth++ < MAX_DEPTH) {
      const parent = parentOf.has(node) ? parentOf.get(node) : null;
      if (parent) {
        const left = removeFrom(parent, 'Kids', node);
        if (left > 0) break;
        node = parent;
      } else { removeFrom(st.af, 'Fields', node); break; }
    }
  }
  // calculation order
  const co = h.get(st.af, 'CO');
  if (h.isArr(co)) {
    const sd = new Set(sel.map(r => r.dict));
    const keep = h.arr(co, MAX_FIELDS).filter(x => !sd.has(h.lk(x)));
    if (keep.length) st.af.set(N('CO'), ctx.obj(keep)); else st.af.delete(N('CO'));
  }
  const left = h.arr(h.get(st.af, 'Fields'), 1).length;
  if (!left) doc.catalog.delete(N('AcroForm'));
  else { const rest = collect(doc); updateNeedAppearances(rest, false); }
  for (const ref of removeRefs) { try { ctx.delete(ref); } catch (e) {} }
  return {report: {warnings}, flattened: sel.length};
}

// ---- create ---------------------------------------------------------------------------------------------------
function ensureAcroForm(doc, h) {
  const {N, ctx} = h;
  let af = h.lk(doc.catalog.get(N('AcroForm')));
  if (!h.isDict(af)) {
    af = ctx.obj({Fields: []});
    doc.catalog.set(N('AcroForm'), ctx.register(af));
  }
  if (!h.isArr(h.get(af, 'Fields'))) af.set(N('Fields'), ctx.obj([]));
  let dr = h.get(af, 'DR');
  if (!h.isDict(dr)) { dr = ctx.obj({}); af.set(N('DR'), dr); }
  let fonts = h.get(dr, 'Font');
  if (!h.isDict(fonts)) { fonts = ctx.obj({}); dr.set(N('Font'), fonts); }
  if (!fonts.get(N('Helv'))) fonts.set(N('Helv'), ctx.register(ctx.obj({Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding'})));
  if (!h.get(af, 'DA')) af.set(N('DA'), h.P.PDFString.of('/Helv 0 Tf 0 g'));
  return af;
}

function create(doc, pageIndex, spec) {
  spec = spec || {};
  const h = H(doc), {P, N, ctx} = h;
  const type = spec.type;
  if (!['text', 'checkbox', 'radio', 'dropdown'].includes(type)) throw new Error('Form field type must be text, checkbox, radio or dropdown.');
  const pages = doc.getPages();
  if (!(pageIndex >= 0 && pageIndex < pages.length) || (pageIndex | 0) !== pageIndex) throw new Error(`Page ${pageIndex + 1} does not exist (the document has ${pages.length} pages).`);
  const page = pages[pageIndex];
  const fullName = String(type === 'radio' ? (spec.group || spec.name || '') : (spec.name || '')).trim();
  if (!fullName) throw new Error('A form field needs a name.');
  const parts = fullName.split('.');
  if (parts.some(p => !p)) throw new Error(`"${fullName}" is not a valid field name (empty part between dots).`);
  const normRect = (r) => {
    if (!Array.isArray(r) || r.length < 4 || r.slice(0, 4).some(v => typeof v !== 'number' || !isFinite(v))) throw new Error('A form field needs a rectangle [x1, y1, x2, y2] of numbers.');
    const o = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
    if (o[2] - o[0] < 1 || o[3] - o[1] < 1) throw new Error('The form field rectangle is too small.');
    return o;
  };
  const existing = collect(doc);
  const same = existing.fields.find(r => r.name === fullName);
  const conflict = existing.fields.find(r => r.name.startsWith(fullName + '.') || fullName.startsWith(r.name + '.'));
  if (conflict) throw new Error(`A form field named "${conflict.name}" already exists and clashes with "${fullName}".`);
  if (same && !(type === 'radio' && same.type === 'radio')) throw new Error(`A form field named "${fullName}" already exists.`);
  const af = ensureAcroForm(doc, h);
  const fk = PE.fonts.attach(doc);
  const rot = ((Math.round((page.getRotation().angle || 0) / 90) * 90) % 360 + 360) % 360;
  const mk = () => { const o = {BC: [0, 0, 0], BG: [1, 1, 1]}; if (rot) o.R = rot; return o; };
  const ff = (spec.required ? F_REQ : 0) | (spec.readOnly ? F_RO : 0);
  // parent chain for dotted names
  const attach = (fieldRef) => {
    let holder = af, key = 'Fields', parentRef = null;
    for (let i = 0; i < parts.length - 1; i++) {
      const a = h.get(holder, key);
      let found = null;
      for (const x of h.arr(a, MAX_KIDS)) { const d = h.lk(x); if (h.isDict(d) && h.txt(h.get(d, 'T')) === parts[i]) { found = {ref: x, d}; break; } }
      if (!found) {
        const d = ctx.obj({T: h.enc(parts[i]), Kids: []});
        if (parentRef) d.set(N('Parent'), parentRef);
        const ref = ctx.register(d);
        a.push(ref); found = {ref, d};
      }
      if (!h.isArr(h.get(found.d, 'Kids'))) found.d.set(N('Kids'), ctx.obj([]));
      holder = found.d; key = 'Kids'; parentRef = found.ref instanceof P.PDFRef ? found.ref : null;
    }
    h.get(holder, key).push(fieldRef);
    if (parentRef) h.lk(fieldRef).set(N('Parent'), parentRef);
  };
  const addAnnot = (ref) => { page.node.addAnnot(ref); };
  const T = h.enc(parts[parts.length - 1]);
  let fieldRef;
  if (type === 'radio') {
    let exports = Array.isArray(spec.options) && spec.options.length ? spec.options.map(String) : (spec.value != null ? [String(spec.value)] : []);
    let rects = Array.isArray(spec.rects) ? spec.rects : (spec.rect ? [spec.rect] : []);
    if (!exports.length) throw new Error('A radio button needs at least one option (export value).');
    if (rects.length !== exports.length) throw new Error(`A radio group needs one rectangle per option (${exports.length} options, ${rects.length} rectangles).`);
    rects = rects.map(normRect);
    let parent;
    if (same) { parent = same.dict; fieldRef = same.ref; }
    else {
      parent = ctx.obj({FT: 'Btn', Ff: F_RADIO | F_NOTOGGLE | ff, T, Kids: [], V: 'Off'});
      fieldRef = ctx.register(parent);
      attach(fieldRef);
    }
    const kids = h.get(parent, 'Kids');
    const prevCount = h.arr(kids, MAX_KIDS).length;
    let opt = h.get(parent, 'Opt');
    const needOpt = h.isArr(opt) || exports.some(e => !/^[\x21-\x7e]+$/.test(e) || /[#\/()<>\[\]{}%]/.test(e));
    if (needOpt && !h.isArr(opt)) {
      // convert to /Opt: existing kids keep their state names as their text
      const prev = same ? same.widgets.map(w => w.onState) : [];
      opt = ctx.obj(prev.map(s => h.enc(s)));
      parent.set(N('Opt'), opt);
      if (same) same.widgets.forEach((w, i) => { renameState(h, w.dict, w.onState, String(i)); });
      const v = h.get(parent, 'V');
      if (same && v instanceof P.PDFName) { const i = prev.indexOf(h.nameText(v)); parent.set(N('V'), N(i >= 0 ? String(i) : 'Off')); }
    }
    const used = same ? same.widgets.map(w => w.onState) : [];
    exports.forEach((e, i) => {
      if (used.includes(e) || (needOpt && h.arr(opt, MAX_OPTS).some(o => h.txt(h.lk(o)) === e))) throw new Error(`Radio group "${fullName}" already has an option "${e}".`);
      const state = needOpt ? String(prevCount + i) : e;
      if (needOpt) opt.push(h.enc(e));
      const wd = ctx.obj({Type: 'Annot', Subtype: 'Widget', Rect: rects[i], F: 4, P: page.ref, Parent: fieldRef, MK: Object.assign(mk(), {CA: h.P.PDFString.of('l')}), BS: {W: 1, S: 'S'}, AS: 'Off'});
      const wref = ctx.register(wd);
      kids.push(wref); addAnnot(wref);
      genBtn({h, type: 'radio', inh: {}, dict: parent}, {dict: wd, onState: state});
    });
    const st2 = collect(doc);
    const rec = st2.fields.find(r => r.name === fullName);
    if (rec) {
      if (spec.value != null && spec.value !== false && spec.value !== '') {
        const sv = String(spec.value);
        let w = rec.widgets.find(w => w.onState === sv);
        if (!w && h.isArr(h.get(rec.dict, 'Opt'))) { const i = h.arr(h.get(rec.dict, 'Opt'), MAX_OPTS).findIndex(o => h.txt(h.lk(o)) === sv); if (i >= 0) w = rec.widgets[i]; }
        if (w) setButtons(rec, w.onState); else throw new Error(`Radio group "${fullName}" has no option "${sv}".`);
      } else if (!same) setButtons(rec, null);
    }
  } else {
    const rect = normRect(spec.rect);
    const fs = typeof spec.fontSize === 'number' && isFinite(spec.fontSize) && spec.fontSize >= 0 ? spec.fontSize : 0;
    const d = ctx.obj({Type: 'Annot', Subtype: 'Widget', T, Rect: rect, F: 4, P: page.ref, MK: mk(), BS: {W: 1, S: 'S'}});
    if (type === 'text') {
      d.set(N('FT'), N('Tx'));
      d.set(N('Ff'), ctx.obj(ff | (spec.multiline ? F_MULTI : 0)));
      d.set(N('DA'), P.PDFString.of(`/Helv ${r3(fs)} Tf 0 g`));
      if (spec.maxLen > 0) d.set(N('MaxLen'), ctx.obj(spec.maxLen | 0));
    } else if (type === 'dropdown') {
      const options = (Array.isArray(spec.options) ? spec.options : []).slice(0, MAX_OPTS).map(String);
      if (!options.length) throw new Error('A dropdown needs at least one option.');
      d.set(N('FT'), N('Ch'));
      d.set(N('Ff'), ctx.obj(ff | F_COMBO));
      d.set(N('DA'), P.PDFString.of(`/Helv ${r3(fs)} Tf 0 g`));
      d.set(N('Opt'), ctx.obj(options.map(o => h.enc(o))));
    } else {
      d.set(N('FT'), N('Btn'));
      d.set(N('Ff'), ctx.obj(ff));
      d.get(N('MK')).set(N('CA'), P.PDFString.of('4'));
      d.set(N('V'), N('Off')); d.set(N('AS'), N('Off'));
    }
    fieldRef = ctx.register(d);
    attach(fieldRef);
    addAnnot(fieldRef);
    const st2 = collect(doc);
    const rec = st2.fields.find(r => r.name === fullName);
    if (rec) {
      if (type === 'checkbox') { for (const w of rec.widgets) { w.onState = 'Yes'; genBtn(rec, w); } setButtons(rec, spec.value === true || (typeof spec.value === 'string' && /^(yes|on|true|1)$/i.test(spec.value)) ? 'Yes' : null); }
      else if (spec.value != null && spec.value !== '') {
        const r = fill(doc, {[fullName]: spec.value});
        if (r.report.warnings.length) throw new Error(r.report.warnings[0]);
      } else genVT(rec, fk);
    }
  }
  const st3 = collect(doc);
  updateNeedAppearances(st3, false);
  return fieldRef;
}

function renameState(h, wd, from, to) {
  const ap = h.get(wd, 'AP');
  for (const k of ['N', 'D']) {
    const s = h.get(ap, k);
    if (h.isDict(s) && s.get(h.N(from))) { const v = s.get(h.N(from)); s.delete(h.N(from)); s.set(h.N(to), v); }
  }
  const as = h.get(wd, 'AS');
  if (as instanceof h.P.PDFName && h.nameText(as) === from) wd.set(h.N('AS'), h.N(to));
}

function guard(fn, what) {
  return function () {
    try { return fn.apply(null, arguments); }
    catch (e) {
      if (e && e.peForms) throw e;
      const msg = e && e.message || String(e);
      if (/^(A |No |Page |Radio |Form |This |The |"|Field )/.test(msg)) throw e;
      throw new Error(`Could not ${what}: ${msg}`);
    }
  };
}

PE.forms = {
  list: guard(list, 'read the form fields'),
  fill: guard(fill, 'fill the form'),
  flatten: guard(flatten, 'flatten the form'),
  create: guard(create, 'create the form field'),
};
})();
