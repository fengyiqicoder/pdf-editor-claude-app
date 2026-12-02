/* 40-struct.js — document structure: rebuild the page tree (reorder / delete / duplicate / rotate / crop / insert blank /
 * merge other PDFs) while keeping bookmarks, named destinations, internal links, annotations, form fields, metadata.
 *
 * API
 *  await PE.struct.build(doc, recipe, {docs:[doc, other1, ...], fileNames:[...], importOutlines:true,
 *                                      outlineMode:'retarget'|'drop', onProgress, signal}) -> {report:{warnings:[]}}
 *    recipe.pages = [{src:{doc:k, index:i} | {blank:[w,h]}, rotate: 0|90|180|270 (absolute /Rotate; omitted = keep),
 *                     crop: null | {t,r,b,l}}]
 *      crop: trims in pt measured from the page's ORIGINAL CropBox (else MediaBox) edges, as the reader sees the page
 *            (t = visual top, after the entry's final /Rotate). The new CropBox is clipped to the MediaBox.
 *    - The page tree becomes one flat /Kids list in recipe order; Resources/MediaBox/CropBox/Rotate inherited from
 *      intermediate nodes are resolved onto every page first.
 *    - First use of a page of doc 0 reuses that page object (refs stay valid). Later uses are copies: the page dict
 *      is copied (content streams / resources shared), annotations get their own copies with a new /P (popups and
 *      /IRT re-linked). Widgets are duplicated as new kids of the same field (a widget merged with its field is first
 *      split into field + kid); signature widgets and malformed ones are dropped from the copy (reported).
 *    - Pages of other docs are imported with an own object copier: annotations kept; link /Dest and GoTo actions are
 *      remapped to the imported pages (named dests resolved first) or the link is removed when its target page was
 *      not imported; outline appended under one top-level bookmark named after fileNames[k] (importOutlines);
 *      AcroForm fields merged (root field renamed "name_2", ... on collision; /DR entries, /DA, NeedAppearances).
 *      A second use of the same imported page is a copy as above. Other docs are not modified.
 *    - Doc-0 pages not in the recipe are removed. Links to them are removed; outline items to them are retargeted to
 *      the nearest following kept page (else previous; outlineMode 'drop' removes them instead, keeping an item
 *      without destination when it still has children); named dests are retargeted the same way; /OpenAction to a
 *      removed page is dropped; their widgets are removed from the AcroForm; article threads are dropped. Every
 *      object only reachable through removed content is deleted from the document (the file shrinks).
 *    - /PageLabels kept only when the result is exactly doc 0's pages in the original order, otherwise removed.
 *      /StructTreeRoot is kept but may be stale after reordering (reported).
 *  await PE.struct.split(bytes, groups /*[[0-based indices]]*\/, {password, fileNames, keepOutline:true}) -> [Uint8Array]
 *    each part: fresh load + build with only its pages (outlineMode 'drop'); outline items inside the part keep their
 *    targets; metadata (Info + XMP) kept.
 *  PE.struct.outline.read(doc) -> [{title, pageIndex (-1 when unresolved), children, open}]
 *  PE.struct.outline.write(doc, items)  items: [{title, pageIndex, top? (pt, user space; else /Fit), open?, children?}]
 *    replaces the whole outline (an empty list removes it).
 * Note: load documents with {updateMetadata:false} if Producer/ModDate must stay exactly as in the file.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const L = () => window.PDFLib;
const MAX_DEPTH = 64, MAX_OUTLINE = 100000, MAX_NAMES = 200000;

// ---- small helpers -------------------------------------------------------------------------------------------
function N(s) { return L().PDFName.of(s); }
function isRef(v) { return v instanceof L().PDFRef; }
function isDict(v) { return v instanceof L().PDFDict; }
function isArr(v) { return v instanceof L().PDFArray; }
function isStream(v) { return v instanceof L().PDFStream; }
function lk(ctx, v) { try { return isRef(v) ? ctx.lookup(v) : v; } catch (e) { return undefined; } }
function dget(ctx, d, key) { if (!isDict(d)) return undefined; return lk(ctx, d.get(N(key))); }
function nameOf(v) { return v instanceof L().PDFName ? v.decodeText() : null; }
function numOf(v) { return v instanceof L().PDFNumber ? v.asNumber() : null; }
function textOf(v) {
  const P = L();
  try { if (v instanceof P.PDFString || v instanceof P.PDFHexString) return v.decodeText(); if (v instanceof P.PDFName) return v.decodeText(); } catch (e) {}
  return null;
}
function pdfText(s) {
  const P = L(); s = String(s == null ? '' : s);
  return /^[\x20-\x7e]*$/.test(s) && !/[()\\]/.test(s) ? P.PDFString.of(s) : P.PDFHexString.fromText(s);
}
const yieldNow = () => new Promise(r => setTimeout(r, 0));
// per-page labels of a document: [{S:'D'|'R'|'r'|'A'|'a'|'', P:prefix, n:number}] or null when it has none (bounded walk)
function pageLabelsOf(ctx, cat, count) {
  const root = lk(ctx, cat.get(N('PageLabels'))); if (!isDict(root)) return null;
  const ranges = []; const st = [[root, 0]]; let guard = 0;
  while (st.length && guard++ < 10000) {
    const [nd, depth] = st.pop(); if (!isDict(nd) || depth > 32) continue;
    const nums = lk(ctx, nd.get(N('Nums')));
    if (isArr(nums)) for (let i = 0; i + 1 < nums.size() && i < 200000; i += 2) { const s = numOf(lk(ctx, nums.get(i))); const d = lk(ctx, nums.get(i + 1)); if (s == null || !isDict(d) || s < 0) continue;
      const st0 = numOf(lk(ctx, d.get(N('St')))); ranges.push({at: Math.floor(s), S: nameOf(lk(ctx, d.get(N('S')))) || '', P: textOf(lk(ctx, d.get(N('P')))) || '', St: st0 != null && st0 >= 1 ? Math.floor(st0) : 1}); }
    const kids = lk(ctx, nd.get(N('Kids'))); if (isArr(kids)) for (let i = 0; i < kids.size() && i < 10000; i++) st.push([lk(ctx, kids.get(i)), depth + 1]);
  }
  if (!ranges.length) return null;
  ranges.sort((a, b) => a.at - b.at); const out = []; let r = 0;
  for (let i = 0; i < count; i++) { while (r + 1 < ranges.length && ranges[r + 1].at <= i) r++; const g = ranges[r]; out.push(g.at <= i ? {S: g.S, P: g.P, n: g.St + i - g.at} : null); }
  return out;
}
function makeTicker(o) {
  let t = performance.now();
  return async (frac, label) => {
    if (o && o.signal && o.signal.aborted) throw new Error('Cancelled.');
    if (performance.now() - t > 50) {
      try { if (o && typeof o.onProgress === 'function') o.onProgress(Math.max(0, Math.min(1, frac)), label || ''); } catch (e) {}
      await yieldNow(); t = performance.now();
    }
  };
}
function arrNums(ctx, a) {
  a = lk(ctx, a); if (!isArr(a) || a.size() < 4) return null;
  const v = []; for (let i = 0; i < 4; i++) { const n = numOf(lk(ctx, a.get(i))); if (n === null || !isFinite(n)) return null; v.push(n); }
  return [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])];
}
// clone a direct object tree (refs are kept as refs)
function cloneDirect(ctx, v, depth) {
  const P = L(); depth = depth || 0;
  if (depth > MAX_DEPTH) return P.PDFNull;
  if (v instanceof P.PDFPageLeaf) { const d = P.PDFPageLeaf.fromMapWithContext(new Map(), ctx); for (const [k, x] of v.entries()) d.set(k, cloneDirect(ctx, x, depth + 1)); return d; }
  if (isStream(v)) return v;   // streams are always indirect in valid files; share
  if (isDict(v)) { const d = ctx.obj({}); for (const [k, x] of v.entries()) d.set(k, cloneDirect(ctx, x, depth + 1)); return d; }
  if (isArr(v)) { const a = ctx.obj([]); for (let i = 0; i < v.size(); i++) a.push(cloneDirect(ctx, v.get(i), depth + 1)); return a; }
  return v;
}
// iterative traversal of everything reachable from the trailer; visitDict(dict) may edit entries
function reachable(ctx, visit) {
  const P = L(); const seen = new Set(); const stack = [];
  const ti = ctx.trailerInfo || {};
  for (const k of ['Root', 'Info', 'Encrypt', 'ID']) if (ti[k]) stack.push(ti[k]);
  let steps = 0;
  while (stack.length) {
    if (++steps > 50e6) break;
    const v = stack.pop();
    if (isRef(v)) { if (seen.has(v)) continue; seen.add(v); const o = lk(ctx, v); if (o !== undefined) stack.push(o); continue; }
    if (isStream(v)) { stack.push(v.dict); continue; }
    if (isDict(v)) { if (visit) visit(v, null); for (const x of v.values()) stack.push(x); continue; }
    if (isArr(v)) { if (visit) visit(null, v); for (let i = 0; i < v.size(); i++) stack.push(v.get(i)); continue; }
  }
  return seen;
}

// ---- named destinations ---------------------------------------------------------------------------------------
// returns Map(key -> {holder: PDFArray|PDFDict container, idx|key, value}) ; key is decoded text
function namedDests(doc) {
  const ctx = doc.context, out = new Map();
  const cat = doc.catalog;
  const names = dget(ctx, cat, 'Names');
  const tree = dget(ctx, names, 'Dests');
  if (isDict(tree)) {
    const stack = [[tree, 0]]; const seen = new Set(); let n = 0;
    while (stack.length && n < MAX_NAMES) {
      const [node, depth] = stack.pop();
      if (!isDict(node) || seen.has(node) || depth > MAX_DEPTH) continue; seen.add(node);
      const kids = dget(ctx, node, 'Kids');
      if (isArr(kids)) for (let i = 0; i < kids.size() && i < MAX_NAMES; i++) stack.push([lk(ctx, kids.get(i)), depth + 1]);
      const arr = dget(ctx, node, 'Names');
      if (isArr(arr)) for (let i = 0; i + 1 < arr.size(); i += 2) { const k = textOf(lk(ctx, arr.get(i))); if (k !== null && !out.has(k)) { out.set(k, {arr, idx: i + 1}); n++; } }
    }
  }
  const old = dget(ctx, cat, 'Dests');
  if (isDict(old)) for (const [k, v] of old.entries()) { const key = k.decodeText(); if (!out.has(key)) out.set(key, {dict: old, key: k}); }
  return out;
}
function namedValue(ctx, e) { return e ? lk(ctx, e.arr ? e.arr.get(e.idx) : e.dict.get(e.key)) : undefined; }
// explicit dest array for a dest value (array | dict with /D | name | string)
function destArray(ctx, v, names, depth) {
  depth = depth || 0; v = lk(ctx, v);
  if (depth > 8 || v === undefined) return null;
  if (isArr(v)) return v;
  if (isDict(v)) return destArray(ctx, v.get(N('D')), names, depth + 1);
  const k = textOf(v);
  if (k !== null && names) return destArray(ctx, namedValue(ctx, names.get(k)), names, depth + 1);
  return null;
}
// {arr, named:key|null, holder, hkey} for a link / outline item / action
function itemDest(ctx, d, names) {
  let v = d.get(N('Dest')), holder = d, hkey = 'Dest';
  if (v === undefined) {
    const a = dget(ctx, d, 'A');
    if (isDict(a) && nameOf(lk(ctx, a.get(N('S')))) === 'GoTo') { v = a.get(N('D')); holder = a; hkey = 'D'; }
  }
  if (v === undefined) return null;
  const rv = lk(ctx, v);
  const named = (isArr(rv) || isDict(rv)) ? null : textOf(rv);
  return {arr: destArray(ctx, v, names), named, holder, hkey};
}
function destPageRef(ctx, arr, pageRefs) {
  if (!isArr(arr) || arr.size() < 1) return null;
  const p = arr.get(0);
  if (isRef(p)) return p;
  const n = numOf(p); if (n !== null && pageRefs && n >= 0 && n < pageRefs.length) return pageRefs[n | 0];
  return null;
}

// ---- outline ---------------------------------------------------------------------------------------------------
function walkOutline(doc, names, pageRefs) {
  const ctx = doc.context;
  const root = dget(ctx, doc.catalog, 'Outlines');
  const seen = new Set(); let count = 0;
  const idx = new Map(); (pageRefs || []).forEach((r, i) => idx.set(r, i));
  function level(first, depth) {
    const out = []; let cur = first;
    while (cur && count < MAX_OUTLINE) {
      const d = lk(ctx, cur); if (!isDict(d) || seen.has(d)) break; seen.add(d); count++;
      const dest = itemDest(ctx, d, names);
      const pref = dest ? destPageRef(ctx, dest.arr, pageRefs) : null;
      const cnt = numOf(lk(ctx, d.get(N('Count'))));
      out.push({dict: d, ref: isRef(cur) ? cur : null, title: textOf(lk(ctx, d.get(N('Title')))) || '', dest, pageRef: pref,
        pageIndex: pref && idx.has(pref) ? idx.get(pref) : -1, open: cnt !== null && cnt > 0,
        children: depth < MAX_DEPTH ? level(d.get(N('First')), depth + 1) : []});
      cur = d.get(N('Next'));
    }
    return out;
  }
  return isDict(root) ? level(root.get(N('First')), 0) : [];
}
// write items [{title, dest: PDFArray|null, open, children}] under parentRef; returns {first, last, count(visible)}
function writeOutlineLevel(ctx, parentRef, items, depth) {
  const refs = items.map(() => ctx.nextRef());
  let visible = 0;
  items.forEach((it, i) => {
    const d = ctx.obj({Title: pdfText(it.title), Parent: parentRef});
    if (i > 0) d.set(N('Prev'), refs[i - 1]);
    if (i < items.length - 1) d.set(N('Next'), refs[i + 1]);
    if (it.dest) d.set(N('Dest'), it.dest);
    if (it.extra) for (const [k, v] of it.extra) d.set(k, v);
    const kids = (it.children && depth < MAX_DEPTH) ? it.children : [];
    if (kids.length) {
      const r = writeOutlineLevel(ctx, refs[i], kids, depth + 1);
      d.set(N('First'), r.first); d.set(N('Last'), r.last);
      d.set(N('Count'), L().PDFNumber.of(it.open ? r.count : -r.count));
      if (it.open) visible += r.count;
    }
    ctx.assign(refs[i], d);
    visible++;
  });
  return {first: refs[0], last: refs[refs.length - 1], count: visible};
}
function deleteOutlineObjects(doc) {
  const ctx = doc.context; const rootRef = doc.catalog.get(N('Outlines'));
  const items = walkOutline(doc, null, null);
  const del = (list) => { for (const it of list) { if (it.ref) ctx.delete(it.ref); del(it.children); } };
  del(items);
  return rootRef;
}
function outlineRead(doc) {
  if (!doc || !doc.context) throw new Error('outline.read needs a PDF document.');
  const refs = doc.getPages().map(p => p.ref);
  const conv = (list) => list.map(it => ({title: it.title, pageIndex: it.pageIndex, open: it.open, children: conv(it.children)}));
  return conv(walkOutline(doc, namedDests(doc), refs));
}
function outlineWrite(doc, items) {
  if (!doc || !doc.context) throw new Error('outline.write needs a PDF document.');
  if (!Array.isArray(items)) throw new Error('Bookmarks must be a list.');
  const ctx = doc.context, P = L();
  const pages = doc.getPages();
  let n = 0;
  const conv = (list, depth) => {
    const out = [];
    for (const it of list) {
      if (++n > MAX_OUTLINE) throw new Error('Too many bookmarks.');
      if (!it || typeof it !== 'object') continue;
      let dest = null;
      const pi = Number(it.pageIndex);
      if (Number.isInteger(pi) && pi >= 0 && pi < pages.length) {
        const top = Number(it.top);
        dest = isFinite(top) && it.top !== null && it.top !== undefined
          ? ctx.obj([pages[pi].ref, N('XYZ'), P.PDFNull, P.PDFNumber.of(Math.round(top * 100) / 100), P.PDFNull])
          : ctx.obj([pages[pi].ref, N('Fit')]);
      }
      out.push({title: String(it.title == null ? '' : it.title).slice(0, 4000), dest, open: !!it.open,
        children: depth < MAX_DEPTH && Array.isArray(it.children) ? conv(it.children, depth + 1) : []});
    }
    return out;
  };
  const list = conv(items, 0);
  let rootRef = deleteOutlineObjects(doc);
  if (!list.length) { doc.catalog.delete(N('Outlines')); if (rootRef && isRef(rootRef)) ctx.delete(rootRef); return; }
  if (!isRef(rootRef)) rootRef = ctx.nextRef();
  const r = writeOutlineLevel(ctx, rootRef, list, 0);
  ctx.assign(rootRef, ctx.obj({Type: 'Outlines', First: r.first, Last: r.last, Count: r.count}));
  doc.catalog.set(N('Outlines'), rootRef);
}
// append items at the end of the existing outline (creating it if needed)
function outlineAppend(doc, list) {
  if (!list.length) return;
  const ctx = doc.context;
  let rootRef = doc.catalog.get(N('Outlines'));
  let root = lk(ctx, rootRef);
  if (!isDict(root)) { root = ctx.obj({Type: 'Outlines'}); rootRef = ctx.register(root); doc.catalog.set(N('Outlines'), rootRef); }
  else if (!isRef(rootRef)) { rootRef = ctx.register(root); doc.catalog.set(N('Outlines'), rootRef); }
  const r = writeOutlineLevel(ctx, rootRef, list, 0);
  const lastRef = root.get(N('Last')); const last = lk(ctx, lastRef);
  if (isDict(last) && isRef(lastRef)) { last.set(N('Next'), r.first); lk(ctx, r.first).set(N('Prev'), lastRef); }
  else root.set(N('First'), r.first);
  root.set(N('Last'), r.last);
  const c = numOf(lk(ctx, root.get(N('Count')))) || 0;
  root.set(N('Count'), L().PDFNumber.of(Math.abs(c) + r.count));
}

// ---- AcroForm helpers -------------------------------------------------------------------------------------------
const FIELD_KEYS = new Set(['FT', 'Parent', 'Kids', 'T', 'TU', 'TM', 'Ff', 'V', 'DV', 'AA', 'DA', 'Q', 'DS', 'RV', 'Opt', 'TI', 'I', 'MaxLen', 'Lock', 'SV']);
function getAcroForm(doc, create) {
  const ctx = doc.context; const cat = doc.catalog;
  let ref = cat.get(N('AcroForm')); let af = lk(ctx, ref);
  if (!isDict(af)) { if (!create) return null; af = ctx.obj({Fields: []}); cat.set(N('AcroForm'), ctx.register(af)); }
  if (!isArr(dget(ctx, af, 'Fields'))) af.set(N('Fields'), ctx.obj([]));
  return af;
}
function fieldType(ctx, d) {
  let cur = d; for (let i = 0; i < MAX_DEPTH && isDict(cur); i++) { const ft = nameOf(lk(ctx, cur.get(N('FT')))); if (ft) return ft; cur = lk(ctx, cur.get(N('Parent'))); }
  return null;
}
function removeFromArray(ctx, arr, target) {
  arr = lk(ctx, arr); if (!isArr(arr)) return false;
  let hit = false;
  for (let i = arr.size() - 1; i >= 0; i--) { const v = arr.get(i); if (v === target || lk(ctx, v) === target) { arr.remove(i); hit = true; } }
  return hit;
}
// remove a widget (ref) from the field tree; prune empty parents
function removeWidget(doc, wRef) {
  const ctx = doc.context; const af = getAcroForm(doc, false); if (!af) return;
  const fields = dget(ctx, af, 'Fields');
  let curRef = wRef, cur = lk(ctx, wRef);
  for (let i = 0; i < MAX_DEPTH && isDict(cur); i++) {
    const pRef = cur.get(N('Parent')); const p = lk(ctx, pRef);
    if (isDict(p)) {
      const kids = dget(ctx, p, 'Kids');
      removeFromArray(ctx, kids, curRef);
      if (isArr(kids) && kids.size() > 0) return;
      p.delete(N('Kids'));
      curRef = pRef; cur = p;
    } else {
      removeFromArray(ctx, fields, curRef);
      const co = dget(ctx, af, 'CO'); if (co) removeFromArray(ctx, co, curRef);
      return;
    }
  }
}
// split a widget merged with its field into field + kid; returns kid ref (page /Annots entry replaced)
function splitMerged(ctx, pageDict, wRef) {
  const w = lk(ctx, wRef);
  const kid = ctx.obj({});
  for (const [k, v] of w.entries()) if (!FIELD_KEYS.has(k.decodeText())) kid.set(k, v);
  for (const k of kid.keys()) w.delete(k);
  kid.set(N('Parent'), wRef);
  const kidRef = ctx.register(kid);
  w.set(N('Kids'), ctx.obj([kidRef]));
  const annots = dget(ctx, pageDict, 'Annots');
  if (isArr(annots)) for (let i = 0; i < annots.size(); i++) if (annots.get(i) === wRef) annots.set(i, kidRef);
  return kidRef;
}

// ---- duplicate a page inside doc ---------------------------------------------------------------------------------
function duplicatePage(doc, srcRef, warn) {
  const P = L(), ctx = doc.context;
  const src = lk(ctx, srcRef);
  const leaf = P.PDFPageLeaf.fromMapWithContext(new Map(), ctx);
  for (const [k, v] of src.entries()) {
    const kn = k.decodeText();
    if (kn === 'Annots' || kn === 'Parent' || kn === 'B' || kn === 'StructParents') continue;
    leaf.set(k, cloneDirect(ctx, v));
  }
  const newRef = ctx.register(leaf);
  let annots = dget(ctx, src, 'Annots');
  if (!isArr(annots) || !annots.size()) return newRef;
  // split merged widgets first so the original page keeps a widget kid
  for (let i = 0; i < annots.size(); i++) {
    const r = annots.get(i), a = lk(ctx, r);
    if (isRef(r) && isDict(a) && nameOf(lk(ctx, a.get(N('Subtype')))) === 'Widget' && a.get(N('T')) !== undefined && fieldType(ctx, a) !== 'Sig') splitMerged(ctx, src, r);
  }
  annots = dget(ctx, src, 'Annots');
  const map = new Map();
  for (let i = 0; i < annots.size(); i++) { const r = annots.get(i); if (isRef(r)) map.set(r, ctx.nextRef()); }
  const out = ctx.obj([]); let dropped = 0;
  for (let i = 0; i < annots.size(); i++) {
    const r = annots.get(i), a = lk(ctx, r);
    if (!isDict(a)) continue;
    const st = nameOf(lk(ctx, a.get(N('Subtype'))));
    const c = cloneDirect(ctx, a);
    c.set(N('P'), newRef); c.delete(N('StructParent'));
    for (const key of ['Popup', 'Parent', 'IRT']) { const v = a.get(N(key)); if (isRef(v) && map.has(v)) c.set(N(key), map.get(v)); }
    if (st === 'Widget') {
      const parent = lk(ctx, a.get(N('Parent')));
      if (!isDict(parent) || a.get(N('T')) !== undefined || fieldType(ctx, a) === 'Sig' || !isArr(dget(ctx, parent, 'Kids'))) { dropped++; if (isRef(r)) map.delete(r); continue; }
    }
    let nr;
    if (isRef(r)) { nr = map.get(r); ctx.assign(nr, c); } else nr = c;
    if (st === 'Widget') dget(ctx, lk(ctx, a.get(N('Parent'))), 'Kids').push(nr);
    out.push(nr);
  }
  // refs allocated for dropped/non-dict entries stay unassigned (nextRef only); harmless
  if (dropped) warn(`A copied page lost ${dropped} form field widget(s) that could not be duplicated safely.`);
  if (out.size()) leaf.set(N('Annots'), out);
  return newRef;
}

// ---- import pages of another document -------------------------------------------------------------------------
function importDoc(doc, src, indices, opts) {
  const P = L(), ctx = doc.context, sctx = src.context;
  const SENT = N('PERemovedPage');
  const srcPages = src.getPages();
  const srcRefs = srcPages.map(p => p.ref);
  const names = namedDests(src);
  const pageMap = new Map();      // src ref -> new ref | SENT
  for (const r of srcRefs) pageMap.set(r, SENT);
  const newRefs = new Map();      // src index -> new ref
  for (const i of indices) { const nr = ctx.nextRef(); newRefs.set(i, nr); pageMap.set(srcRefs[i], nr); }
  // things that must never be dragged along
  const cat = src.catalog; const stop = new Set();
  const catRef = sctx.trailerInfo && sctx.trailerInfo.Root; if (catRef) stop.add(catRef);
  for (const k of ['Pages', 'Outlines', 'AcroForm', 'Names', 'StructTreeRoot', 'Dests']) { const v = cat.get(N(k)); if (isRef(v)) stop.add(v); }
  // QA r2: tagged-PDF structure of a merged file. Its tree is appended under the result's StructTreeRoot; page
  // /StructParents and annotation /StructParent keys are shifted past the keys already used (they were dropped before,
  // so the merged pages lost their tags).
  const sTree = dget(sctx, cat, 'StructTreeRoot'); let stOff = null;
  if (isDict(sTree)) {
    stOff = 0; const dt = dget(ctx, doc.catalog, 'StructTreeRoot');
    if (isDict(dt)) {
      const nk = lk(ctx, dt.get(N('ParentTreeNextKey'))); if (nk instanceof P.PDFNumber) stOff = nk.asNumber();
      const pt = dget(ctx, dt, 'ParentTree'); const st2 = [[pt, 0]]; let g = 0;
      while (st2.length && g++ < 20000) { const [nd, dep] = st2.pop(); if (!isDict(nd) || dep > MAX_DEPTH) continue; const kids = dget(ctx, nd, 'Kids'); if (isArr(kids)) for (let i = 0; i < kids.size(); i++) st2.push([lk(ctx, kids.get(i)), dep + 1]);
        const nums = dget(ctx, nd, 'Nums'); if (isArr(nums)) for (let i = 0; i < nums.size(); i += 2) { const k = lk(ctx, nums.get(i)); if (k instanceof P.PDFNumber) stOff = Math.max(stOff, k.asNumber() + 1); } }
    }
  }
  const shiftKey = (x) => { const n = lk(sctx, x); return n instanceof P.PDFNumber ? P.PDFNumber.of(n.asNumber() + stOff) : null; };
  // keep set: widgets on imported pages + their ancestor fields
  const keep = new Set(); const roots = []; const rootSeen = new Set();
  for (const i of indices) {
    const annots = lk(sctx, srcPages[i].node.get(N('Annots')));
    if (!isArr(annots)) continue;
    for (let j = 0; j < annots.size(); j++) {
      const r = annots.get(j), a = lk(sctx, r);
      if (!isRef(r) || !isDict(a) || nameOf(lk(sctx, a.get(N('Subtype')))) !== 'Widget') continue;
      let cur = r, d = a;
      for (let k = 0; k < MAX_DEPTH && isDict(d); k++) {
        keep.add(cur);
        const p = d.get(N('Parent'));
        if (!isRef(p) || !isDict(lk(sctx, p))) { if (!rootSeen.has(cur)) { rootSeen.add(cur); roots.push(cur); } break; }
        cur = p; d = lk(sctx, p);
      }
    }
  }
  const map = new Map(); const queue = [];
  const refFor = (r) => {
    if (pageMap.has(r)) return pageMap.get(r);
    if (stop.has(r)) return SENT;
    let nr = map.get(r); if (nr) return nr;
    nr = ctx.nextRef(); map.set(r, nr); queue.push([r, nr]); return nr;
  };
  const copyVal = (v, depth, ctxInfo) => {
    if (depth > MAX_DEPTH) return P.PDFNull;
    if (isRef(v)) return refFor(v);
    if (isStream(v)) {
      const d = copyVal(v.dict, depth + 1);
      if (v instanceof P.PDFRawStream) return P.PDFRawStream.of(d, v.contents, v.transform);
      let c; try { c = v.getContents(); } catch (e) { c = new Uint8Array(0); }
      return P.PDFRawStream.of(d, c);
    }
    if (isDict(v)) return copyDict(v, depth, ctxInfo);
    if (isArr(v)) {
      const a = ctx.obj([]);
      for (let i = 0; i < v.size(); i++) {
        const x = v.get(i);
        if (ctxInfo && ctxInfo.kidsFilter && isRef(x) && !keep.has(x)) continue;
        a.push(copyVal(x, depth + 1));
      }
      return a;
    }
    return v;
  };
  function copyDict(v, depth, info) {
    const isPage = v instanceof P.PDFPageLeaf || nameOf(lk(sctx, v.get(N('Type')))) === 'Page';
    const d = isPage ? P.PDFPageLeaf.fromMapWithContext(new Map(), ctx) : ctx.obj({});
    const st = nameOf(lk(sctx, v.get(N('Subtype'))));
    const isAnnot = !isPage && (nameOf(lk(sctx, v.get(N('Type')))) === 'Annot' || (st && v.get(N('Rect')) !== undefined));
    const isFieldNode = info && info.srcRef && keep.has(info.srcRef);
    for (const [k, x] of v.entries()) {
      const kn = k.decodeText();
      if (stOff !== null && ((isPage && kn === 'StructParents') || (isAnnot && kn === 'StructParent'))) { const v2 = shiftKey(x); if (v2) d.set(k, v2); continue; }
      if (isPage && (kn === 'Parent' || kn === 'B' || kn === 'StructParents' || kn === 'PieceInfo')) continue;
      if (isAnnot && kn === 'StructParent') continue;
      if (isAnnot && kn === 'Dest') { const arr = destArray(sctx, x, names); d.set(k, arr ? copyVal(arr, depth + 1) : SENT); continue; }
      if (kn === 'D' && nameOf(lk(sctx, v.get(N('S')))) === 'GoTo') { const arr = destArray(sctx, x, names); d.set(k, arr ? copyVal(arr, depth + 1) : SENT); continue; }
      if (kn === 'Kids' && isFieldNode && !isPage) { const kx = lk(sctx, x); d.set(k, isArr(kx) ? copyVal(kx, depth + 1, {kidsFilter: true}) : copyVal(x, depth + 1)); continue; }
      d.set(k, copyVal(x, depth + 1));
    }
    return d;
  }
  // pages first (resolve inheritance from the source tree)
  for (const i of indices) {
    const leaf = srcPages[i].node;
    const d = copyDict(leaf, 0, {srcRef: srcRefs[i]});
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      if (d.get(N(k)) !== undefined) continue;
      let v; try { v = leaf.getInheritableAttribute(N(k)); } catch (e) {}
      if (v !== undefined) d.set(N(k), copyVal(v, 1));
    }
    if (d.get(N('MediaBox')) === undefined) d.set(N('MediaBox'), ctx.obj([0, 0, 612, 792]));
    if (d.get(N('Resources')) === undefined) d.set(N('Resources'), ctx.obj({}));
    d.set(N('Type'), N('Page'));
    ctx.assign(newRefs.get(i), d);
  }
  let steps = 0;
  while (queue.length) {
    if (++steps > 5e6) throw new Error('The document to merge is too complex to copy.');
    const [sr, nr] = queue.shift();
    const o = lk(sctx, sr);
    ctx.assign(nr, o === undefined ? P.PDFNull : copyVal(o, 0, {srcRef: sr}));
  }
  // links whose target page was not imported
  let droppedLinks = 0;
  for (const i of indices) {
    const pd = lk(ctx, newRefs.get(i)); const annots = dget(ctx, pd, 'Annots');
    if (!isArr(annots)) continue;
    for (let j = annots.size() - 1; j >= 0; j--) {
      const a = lk(ctx, annots.get(j)); if (!isDict(a) || nameOf(lk(ctx, a.get(N('Subtype')))) !== 'Link') continue;
      const dst = itemDest(ctx, a, null);
      if (dst && (lk(ctx, dst.holder.get(N(dst.hkey))) === SENT || (dst.arr && dst.arr.get(0) === SENT))) { annots.remove(j); droppedLinks++; }
    }
  }
  if (droppedLinks) opts.warn(`${droppedLinks} link(s) in ${opts.label} pointed to pages that were not merged and were removed.`);
  // form fields
  if (roots.length) {
    const saf = getAcroForm(src, false);
    const af = getAcroForm(doc, true);
    const fields = dget(ctx, af, 'Fields');
    const taken = new Set();
    for (let i = 0; i < fields.size(); i++) { const f = lk(ctx, fields.get(i)); const t = isDict(f) ? textOf(lk(ctx, f.get(N('T')))) : null; if (t !== null) taken.add(t); }
    const sDA = saf ? lk(sctx, saf.get(N('DA'))) : undefined, sQ = saf ? lk(sctx, saf.get(N('Q'))) : undefined;
    let renamed = 0;
    for (const sr of roots) {
      const nr = map.get(sr) || refFor(sr);
      const f = lk(ctx, nr); if (!isDict(f)) continue;
      f.delete(N('Parent'));
      const t = textOf(lk(ctx, f.get(N('T'))));
      if (t !== null) {
        let name = t, n = 2; while (taken.has(name) && n < 100000) name = t + '_' + n++;
        if (name !== t) { f.set(N('T'), pdfText(name)); renamed++; }
        taken.add(name);
      }
      if (sDA !== undefined && f.get(N('DA')) === undefined && !(fieldType(ctx, f) === 'Btn')) f.set(N('DA'), sDA);
      if (sQ !== undefined && f.get(N('Q')) === undefined) f.set(N('Q'), sQ);
      fields.push(nr);
    }
    // queue may have grown with refFor above
    while (queue.length) { const [sr, nr] = queue.shift(); const o = lk(sctx, sr); ctx.assign(nr, o === undefined ? P.PDFNull : copyVal(o, 0, {srcRef: sr})); }
    if (saf) {
      const sdr = dget(sctx, saf, 'DR');
      if (isDict(sdr)) {
        let dr = dget(ctx, af, 'DR'); if (!isDict(dr)) { dr = ctx.obj({}); af.set(N('DR'), dr); }
        for (const [k, sub] of sdr.entries()) {
          const ssub = lk(sctx, sub); let dsub = dget(ctx, dr, k.decodeText());
          if (!isDict(ssub)) { if (dsub === undefined) dr.set(k, copyVal(sub, 1)); continue; }
          if (!isDict(dsub)) { dsub = ctx.obj({}); dr.set(k, dsub); }
          for (const [n2, val] of ssub.entries()) if (dsub.get(n2) === undefined) dsub.set(n2, copyVal(val, 2));
        }
        while (queue.length) { const [sr, nr] = queue.shift(); const o = lk(sctx, sr); ctx.assign(nr, o === undefined ? P.PDFNull : copyVal(o, 0, {srcRef: sr})); }
      }
      if (af.get(N('DA')) === undefined && sDA !== undefined) af.set(N('DA'), sDA);
      const na = lk(sctx, saf.get(N('NeedAppearances')));
      if (na instanceof P.PDFBool && na.asBoolean()) af.set(N('NeedAppearances'), P.PDFBool.True);
    }
    if (renamed) opts.warn(`${renamed} form field(s) from ${opts.label} were renamed because a field with the same name already exists.`);
  }
  // QA r1: optional content (layers) and attachments of the merged file. Without the layer list, content of a hidden
  // layer becomes visible in the merged result; attachments were silently lost.
  const drain = () => { while (queue.length) { const [sr, nr] = queue.shift(); const o = lk(sctx, sr); ctx.assign(nr, o === undefined ? P.PDFNull : copyVal(o, 0, {srcRef: sr})); } };
  try {
    const socp = dget(sctx, cat, 'OCProperties'); const socgs = dget(sctx, socp, 'OCGs');
    if (isArr(socgs) && socgs.size()) {
      const dcat = doc.catalog; let ocp = dget(ctx, dcat, 'OCProperties');
      if (!isDict(ocp)) { ocp = ctx.obj({}); dcat.set(N('OCProperties'), ocp); }
      let ocgs = dget(ctx, ocp, 'OCGs'); if (!isArr(ocgs)) { ocgs = ctx.obj([]); ocp.set(N('OCGs'), ocgs); }
      let D = dget(ctx, ocp, 'D'); if (!isDict(D)) { D = ctx.obj({}); ocp.set(N('D'), D); }
      const arrOf = (dict, k) => { let a = dget(ctx, dict, k); if (!isArr(a)) { a = ctx.obj([]); dict.set(N(k), a); } return a; };
      const sD = dget(sctx, socp, 'D'); const sOff = dget(sctx, sD, 'OFF'), sOn = dget(sctx, sD, 'ON');
      const baseOff = nameOf(dget(sctx, sD, 'BaseState')) === 'OFF';
      const onSet = new Set(); if (isArr(sOn)) for (let i = 0; i < sOn.size(); i++) onSet.add(sOn.get(i));
      const offSet = new Set(); if (isArr(sOff)) for (let i = 0; i < sOff.size(); i++) offSet.add(sOff.get(i));
      const dOff = arrOf(D, 'OFF'); let order = dget(ctx, D, 'Order');
      for (let i = 0; i < socgs.size() && i < 10000; i++) {
        const r = socgs.get(i); if (!isRef(r)) continue; const nr = refFor(r); ocgs.push(nr);
        if (offSet.has(r) || (baseOff && !onSet.has(r))) dOff.push(nr);
        if (isArr(order) && !isArr(dget(sctx, sD, 'Order'))) order.push(nr);
      }
      const sOrder = dget(sctx, sD, 'Order');
      if (isArr(sOrder)) { if (!isArr(order)) { order = ctx.obj([]); D.set(N('Order'), order); } order.push(copyVal(sOrder, 1)); }
      drain();
    }
  } catch (e) { opts.warn(`The layers of ${opts.label} could not be merged: ${e.message}`); }
  try {
    const snames = dget(sctx, cat, 'Names'); const stree = dget(sctx, snames, 'EmbeddedFiles');
    if (isDict(stree)) {
      const pairs = []; const stack = [[stree, 0]]; let guard = 0;
      while (stack.length && guard++ < 10000) { const [nd, depth] = stack.pop(); if (!isDict(nd) || depth > MAX_DEPTH) continue;
        const kids = dget(sctx, nd, 'Kids'); if (isArr(kids)) for (let i = 0; i < kids.size(); i++) stack.push([lk(sctx, kids.get(i)), depth + 1]);
        const arr = dget(sctx, nd, 'Names'); if (isArr(arr)) for (let i = 0; i + 1 < arr.size() && pairs.length < 10000; i += 2) { const k = textOf(lk(sctx, arr.get(i))); if (k !== null) pairs.push([k, arr.get(i + 1)]); } }
      if (pairs.length) {
        const dcat = doc.catalog; let dn = dget(ctx, dcat, 'Names'); if (!isDict(dn)) { dn = ctx.obj({}); dcat.set(N('Names'), dn); }
        let dt = dget(ctx, dn, 'EmbeddedFiles'); const have = [];
        if (isDict(dt)) { const st = [[dt, 0]]; let g = 0; while (st.length && g++ < 10000) { const [nd, depth] = st.pop(); if (!isDict(nd) || depth > MAX_DEPTH) continue; const kids = dget(ctx, nd, 'Kids'); if (isArr(kids)) for (let i = 0; i < kids.size(); i++) st.push([lk(ctx, kids.get(i)), depth + 1]); const arr = dget(ctx, nd, 'Names'); if (isArr(arr)) for (let i = 0; i + 1 < arr.size(); i += 2) { const k = textOf(lk(ctx, arr.get(i))); if (k !== null) have.push([k, arr.get(i + 1)]); } } }
        const taken = new Set(have.map(x => x[0]));
        for (const [k, v] of pairs) { let name = k, n = 2; while (taken.has(name) && n < 100000) name = k + ' (' + n++ + ')'; taken.add(name); have.push([name, copyVal(v, 1)]); }
        drain();
        have.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
        const flat = []; for (const [k, v] of have) flat.push(pdfText(k), v);
        dn.set(N('EmbeddedFiles'), ctx.register(ctx.obj({Names: flat})));
      }
    }
  } catch (e) { opts.warn(`The attachments of ${opts.label} could not be merged: ${e.message}`); }
  if (stOff !== null) try {
    const dcat = doc.catalog; let rootRef = dcat.get(N('StructTreeRoot')); let droot = lk(ctx, rootRef);
    if (!isDict(droot)) { droot = ctx.obj({Type: 'StructTreeRoot'}); rootRef = ctx.register(droot); dcat.set(N('StructTreeRoot'), rootRef); }
    else if (!isRef(rootRef)) { rootRef = ctx.register(droot); dcat.set(N('StructTreeRoot'), rootRef); }
    const sRootRef = cat.get(N('StructTreeRoot')); if (isRef(sRootRef)) { stop.delete(sRootRef); map.set(sRootRef, rootRef); }
    let K = lk(ctx, droot.get(N('K'))); if (!isArr(K)) { const old = droot.get(N('K')); K = ctx.obj([]); if (old !== undefined) K.push(old); droot.set(N('K'), K); }
    const sK = sTree.get(N('K')); const sKa = lk(sctx, sK);
    if (isArr(sKa)) for (let i = 0; i < sKa.size(); i++) K.push(copyVal(sKa.get(i), 1)); else if (sK !== undefined) K.push(copyVal(sK, 1));
    // parent tree: every pair of the merged file, key shifted
    const pairs = []; const st3 = [[dget(sctx, sTree, 'ParentTree'), 0]]; let g = 0;
    while (st3.length && g++ < 20000) { const [nd, dep] = st3.pop(); if (!isDict(nd) || dep > MAX_DEPTH) continue; const kids = dget(sctx, nd, 'Kids'); if (isArr(kids)) for (let i = 0; i < kids.size(); i++) st3.push([lk(sctx, kids.get(i)), dep + 1]);
      const nums = dget(sctx, nd, 'Nums'); if (isArr(nums)) for (let i = 0; i + 1 < nums.size() && pairs.length < 200000; i += 2) { const k = lk(sctx, nums.get(i)); if (k instanceof P.PDFNumber) pairs.push([k.asNumber() + stOff, nums.get(i + 1)]); } }
    pairs.sort((a, b) => a[0] - b[0]);
    if (pairs.length) {
      let pt = dget(ctx, droot, 'ParentTree'); if (!isDict(pt)) { pt = ctx.obj({}); droot.set(N('ParentTree'), ctx.register(pt)); }
      const flat = []; for (const [k, v] of pairs) flat.push(P.PDFNumber.of(k), copyVal(v, 1));
      if (isArr(dget(ctx, pt, 'Kids'))) dget(ctx, pt, 'Kids').push(ctx.register(ctx.obj({Nums: ctx.obj(flat), Limits: ctx.obj([P.PDFNumber.of(pairs[0][0]), P.PDFNumber.of(pairs[pairs.length - 1][0])])})));
      else { let nums = dget(ctx, pt, 'Nums'); if (!isArr(nums)) { nums = ctx.obj([]); pt.set(N('Nums'), nums); } for (const x of flat) nums.push(x); }
      const sNext = lk(sctx, sTree.get(N('ParentTreeNextKey')));
      droot.set(N('ParentTreeNextKey'), P.PDFNumber.of(Math.max(pairs[pairs.length - 1][0] + 1, sNext instanceof P.PDFNumber ? sNext.asNumber() + stOff : 0)));
    }
    for (const kn of ['RoleMap', 'ClassMap']) { const sm = dget(sctx, sTree, kn); if (!isDict(sm)) continue; let dm = dget(ctx, droot, kn); if (!isDict(dm)) { dm = ctx.obj({}); droot.set(N(kn), dm); } for (const [k2, v2] of sm.entries()) if (dm.get(k2) === undefined) dm.set(k2, copyVal(v2, 1)); }
    drain();
    const mi = dget(ctx, dcat, 'MarkInfo'); if (!isDict(mi)) dcat.set(N('MarkInfo'), ctx.obj({Marked: true}));
  } catch (e) { opts.warn(`The tags (structure) of ${opts.label} could not be merged: ${e.message}`); }
  // outline
  let outline = null;
  if (opts.importOutlines) {
    const items = walkOutline(src, names, srcRefs);
    let kept = 0, dropped = 0;
    const conv = (list) => {
      const out = [];
      for (const it of list) {
        const kids = conv(it.children);
        const tgt = it.pageRef ? pageMap.get(it.pageRef) : undefined;
        let dest = null;
        if (tgt && tgt !== SENT && it.dest && it.dest.arr) {
          dest = ctx.obj([tgt]);
          for (let i = 1; i < it.dest.arr.size() && i < 6; i++) { const x = lk(sctx, it.dest.arr.get(i)); dest.push(x instanceof P.PDFNumber || x instanceof P.PDFName || x === P.PDFNull ? x : P.PDFNull); }
        }
        if (!dest && !kids.length) { dropped++; continue; }
        kept++;
        out.push({title: it.title, dest, open: it.open, children: kids});
      }
      return out;
    };
    const children = conv(items);
    const first = newRefs.get(indices[0]);
    outline = {title: opts.label, dest: ctx.obj([first, N('Fit')]), open: false, children};
    if (dropped) opts.warn(`${dropped} bookmark(s) of ${opts.label} pointed to pages that were not merged and were left out.`);
  }
  return {newRefs, outline, SENT};
}

// ---- build ---------------------------------------------------------------------------------------------------------
async function build(doc, recipe, options) {
  const P = L();
  if (!doc || !doc.context || !doc.catalog) throw new Error('No PDF document is open.');
  const o = options || {};
  const tick = makeTicker(o);
  const report = {warnings: []};
  const warn = (m) => { if (report.warnings.length < 200 && !report.warnings.includes(m)) report.warnings.push(m); };
  const docs = Array.isArray(o.docs) && o.docs.length ? o.docs.slice() : [doc];
  if (docs[0] !== doc) docs.unshift(doc);
  const fileNames = Array.isArray(o.fileNames) ? o.fileNames : [];
  const outlineMode = o.outlineMode === 'drop' ? 'drop' : 'retarget';
  const ctx = doc.context;
  // ---- validate
  if (!recipe || !Array.isArray(recipe.pages)) throw new Error('The page list is missing.');
  if (recipe.pages.length > 100000) throw new Error('Too many pages.');
  if (!recipe.pages.length) throw new Error('A PDF needs at least one page.');
  const pageCounts = docs.map((d, k) => { if (!d || !d.context || typeof d.getPageCount !== 'function') throw new Error(`Document ${k + 1} is not a PDF.`); try { return d.getPageCount(); } catch (e) { throw new Error(`Document ${k + 1} has an unreadable page tree.`); } });
  const entries = recipe.pages.map((e, n) => {
    if (!e || typeof e !== 'object') throw new Error(`Page entry ${n + 1} is invalid.`);
    const out = {rotate: undefined, crop: null};
    if (e.blank) {
      const w = Number(e.blank[0]), h = Number(e.blank[1]);
      if (!(w >= 1 && w <= 14400 && h >= 1 && h <= 14400)) throw new Error(`Blank page ${n + 1} has an invalid size (1 to 14400 pt).`);
      out.blank = [w, h];
    } else {
      const s = e.src || {}; const k = s.doc === undefined ? 0 : Number(s.doc), i = Number(s.index);
      if (!Number.isInteger(k) || k < 0 || k >= docs.length) throw new Error(`Page entry ${n + 1} refers to a document that is not open.`);
      if (!Number.isInteger(i) || i < 0 || i >= pageCounts[k]) throw new Error(`Page entry ${n + 1} refers to page ${i + 1}, which does not exist.`);
      out.k = k; out.i = i;
    }
    if (e.rotate !== undefined && e.rotate !== null) {
      const r = ((Number(e.rotate) % 360) + 360) % 360;
      if (![0, 90, 180, 270].includes(r)) throw new Error('Rotation must be 0, 90, 180 or 270 degrees.');
      out.rotate = r;
    }
    if (e.crop) {
      const c = {}; for (const s of ['t', 'r', 'b', 'l']) { const v = Number(e.crop[s] || 0); if (!isFinite(v) || v < 0) throw new Error('Crop margins must be zero or positive numbers.'); c[s] = v; }
      out.crop = c;
    }
    return out;
  });
  for (let k = 1; k < docs.length; k++) if (docs[k] === doc) throw new Error('To insert pages of the same document, refer to document 0.');
  await tick(0, 'Reading pages');
  const before = reachable(ctx);
  const cat = doc.catalog;
  const pagesRef = cat.get(N('Pages'));
  const root = lk(ctx, pagesRef);
  if (!isRef(pagesRef) || !isDict(root)) throw new Error('The page tree of this PDF is damaged.');
  const pages0 = doc.getPages();
  const refs0 = pages0.map(p => p.ref);
  const names0 = namedDests(doc);
  // resolve inheritable attributes onto doc-0 leaves
  for (const p of pages0) {
    const leaf = p.node;
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      if (leaf.get(N(k)) !== undefined) continue;
      let v; try { v = leaf.getInheritableAttribute(N(k)); } catch (e) {}
      if (v !== undefined) leaf.set(N(k), cloneDirect(ctx, v));
    }
    if (leaf.get(N('MediaBox')) === undefined) { leaf.set(N('MediaBox'), ctx.obj([0, 0, 612, 792])); warn('A page without a MediaBox was given the Letter size.'); }
    if (leaf.get(N('Resources')) === undefined) leaf.set(N('Resources'), ctx.obj({}));
  }
  // ---- imports
  const imported = new Map();   // k -> {newRefs, outline}
  for (let k = 1; k < docs.length; k++) {
    const idx = []; const seen = new Set();
    for (const e of entries) if (e.k === k && !seen.has(e.i)) { seen.add(e.i); idx.push(e.i); }
    if (!idx.length) continue;
    const label = String(fileNames[k] || `Document ${k + 1}`).replace(/\.pdf$/i, '') || `Document ${k + 1}`;
    try { imported.set(k, importDoc(doc, docs[k], idx, {warn, label, importOutlines: o.importOutlines !== false})); }
    catch (e) { throw new Error(`Could not merge ${label}: ${e && e.message ? e.message : e}`); }
    await tick(0.2 + 0.3 * k / docs.length, 'Merging');
  }
  // snapshot original boxes (crop is relative to the original page)
  const boxOf = (ref) => { const d = lk(ctx, ref); const m = arrNums(ctx, d.get(N('MediaBox'))) || [0, 0, 612, 792]; const c = arrNums(ctx, d.get(N('CropBox'))); return {m, c: c || m}; };
  // ---- new page list
  const used0 = new Set(), usedK = new Set();
  const newRefs = [];
  for (let n = 0; n < entries.length; n++) {
    const e = entries[n]; let ref, orig;
    if (e.blank) {
      const leaf = P.PDFPageLeaf.withContextAndParent(ctx, pagesRef);
      leaf.set(N('MediaBox'), ctx.obj([0, 0, e.blank[0], e.blank[1]]));
      ref = ctx.register(leaf); orig = ref;
    } else if (e.k === 0) {
      orig = refs0[e.i];
      if (!used0.has(e.i)) { used0.add(e.i); ref = orig; }
      else ref = duplicatePage(doc, orig, warn);
    } else {
      orig = imported.get(e.k).newRefs.get(e.i);
      const key = e.k + ':' + e.i;
      if (!usedK.has(key)) { usedK.add(key); ref = orig; } else ref = duplicatePage(doc, orig, warn);
    }
    e.ref = ref; e.orig = orig;
    newRefs.push(ref);
    if ((n & 63) === 0) await tick(0.5 + 0.2 * n / entries.length, 'Arranging pages');
  }
  const boxes = new Map();
  for (const e of entries) if (!boxes.has(e.orig)) boxes.set(e.orig, boxOf(e.orig));
  for (const e of entries) {
    const d = lk(ctx, e.ref);
    d.set(N('Parent'), pagesRef);
    if (e.rotate !== undefined) { if (e.rotate) d.set(N('Rotate'), P.PDFNumber.of(e.rotate)); else d.delete(N('Rotate')); }
    if (e.crop) {
      const b = boxes.get(e.orig); let [x1, y1, x2, y2] = b.c;
      const rot = ((((numOf(lk(ctx, d.get(N('Rotate')))) || 0) % 360) + 360) % 360);
      const {t, r, b: bt, l} = e.crop;
      if (rot === 90) { x1 += t; y2 -= r; x2 -= bt; y1 += l; }
      else if (rot === 180) { y1 += t; x1 += r; y2 -= bt; x2 -= l; }
      else if (rot === 270) { x2 -= t; y1 += r; x1 += bt; y2 -= l; }
      else { y2 -= t; x2 -= r; y1 += bt; x1 += l; }
      const m = b.m;
      x1 = Math.max(x1, m[0]); y1 = Math.max(y1, m[1]); x2 = Math.min(x2, m[2]); y2 = Math.min(y2, m[3]);
      if (x2 - x1 < 1 || y2 - y1 < 1) warn('A crop was larger than the page and was ignored.');
      else d.set(N('CropBox'), ctx.obj([x1, y1, x2, y2].map(v => Math.round(v * 1000) / 1000)));
    }
  }
  // ---- flat page tree
  root.set(N('Kids'), ctx.obj(newRefs));
  root.set(N('Count'), P.PDFNumber.of(newRefs.length));
  for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate', 'Parent']) root.delete(N(k));
  try { doc.pageCache.invalidate(); doc.pageCount = undefined; } catch (e) {} // QA r1: pdf-lib caches getPageCount(); stale after a rebuild with more pages (merge, duplicate, blank) -> later page ops threw "Page 7 does not exist"
  // ---- removed pages of doc 0
  const removedIdx = []; for (let i = 0; i < refs0.length; i++) if (!used0.has(i)) removedIdx.push(i);
  const removed = new Set(removedIdx.map(i => refs0[i]));
  const nearest = (oldRef) => {
    const i = refs0.indexOf(oldRef);
    for (let j = i + 1; j < refs0.length; j++) if (used0.has(j)) return refs0[j];
    for (let j = i - 1; j >= 0; j--) if (used0.has(j)) return refs0[j];
    return newRefs[0];
  };
  const targetRemoved = (arr) => { const r = destPageRef(ctx, arr, refs0); return r && removed.has(r) ? r : null; };
  if (removed.size) {
    // links (on every page of the result) to removed pages
    let links = 0;
    for (const r of newRefs) {
      const annots = dget(ctx, lk(ctx, r), 'Annots'); if (!isArr(annots)) continue;
      for (let j = annots.size() - 1; j >= 0; j--) {
        const a = lk(ctx, annots.get(j)); if (!isDict(a) || nameOf(lk(ctx, a.get(N('Subtype')))) !== 'Link') continue;
        const dst = itemDest(ctx, a, names0);
        if (dst && dst.arr && targetRemoved(dst.arr)) { annots.remove(j); links++; }
      }
    }
    if (links) warn(`${links} link(s) pointed to deleted pages and were removed.`);
    // outline
    const items = walkOutline(doc, names0, refs0);
    let retargeted = 0, droppedItems = 0;
    const fix = (list, parentDict) => {
      for (const it of list) {
        fix(it.children, it.dict);
        const tr = it.dest && it.dest.arr ? targetRemoved(it.dest.arr) : null;
        if (!tr) continue;
        if (outlineMode === 'drop') {
          const kids = it.dict.get(N('First'));
          if (kids !== undefined && isDict(lk(ctx, kids))) { it.dict.delete(N('Dest')); it.dict.delete(N('A')); }
          else { unlinkOutline(ctx, it); droppedItems++; }
        } else if (!it.dest.named) {
          it.dest.holder.set(N(it.dest.hkey), ctx.obj([nearest(tr), N('XYZ'), P.PDFNull, P.PDFNull, P.PDFNull]));
          retargeted++;
        } else retargeted++;   // fixed through the named destination below
      }
    };
    fix(items, null);
    if (retargeted) warn(`${retargeted} bookmark(s) pointed to deleted pages and now point to the nearest remaining page.`);
    if (droppedItems) warn(`${droppedItems} bookmark(s) pointed to pages outside this part and were removed.`);
    if (droppedItems) recountOutline(doc);
    // named destinations
    let nd = 0;
    for (const [, e] of names0) {
      let v = namedValue(ctx, e); if (isDict(v)) v = lk(ctx, v.get(N('D')));
      if (isArr(v) && v.size() && targetRemoved(v)) { const nr = nearest(destPageRef(ctx, v, refs0)); v.set(0, nr); for (let i = 1; i < v.size(); i++) { const x = v.get(i); if (x instanceof P.PDFNumber) v.set(i, P.PDFNull); } nd++; }
    }
    if (nd) warn(`${nd} named destination(s) pointed to deleted pages and now point to the nearest remaining page.`);
    // open action
    const oa = lk(ctx, cat.get(N('OpenAction')));
    if (oa !== undefined) {
      const arr = isArr(oa) ? oa : (isDict(oa) && nameOf(lk(ctx, oa.get(N('S')))) === 'GoTo' ? destArray(ctx, oa.get(N('D')), names0) : null);
      if (arr && targetRemoved(arr)) cat.delete(N('OpenAction'));
    }
    // form widgets on removed pages
    let widgets = 0;
    for (const i of removedIdx) {
      const annots = dget(ctx, pages0[i].node, 'Annots'); if (!isArr(annots)) continue;
      for (let j = 0; j < annots.size(); j++) { const r = annots.get(j), a = lk(ctx, r); if (isRef(r) && isDict(a) && nameOf(lk(ctx, a.get(N('Subtype')))) === 'Widget') { removeWidget(doc, r); widgets++; } }
    }
    if (widgets) warn(`${widgets} form field widget(s) on deleted pages were removed.`);
    if (cat.get(N('Threads')) !== undefined) { cat.delete(N('Threads')); for (const r of newRefs) lk(ctx, r).delete(N('B')); warn('Article threads were removed.'); }
  }
  // page labels
  const identity = entries.length === refs0.length && entries.every((e, n) => e.k === 0 && e.i === n);
  if (!identity) {
    // QA r1: carry every page's own label (style, prefix, number) to its new position instead of dropping all labels.
    // Unlabelled pages (blank, or from a file without labels) continue the previous range.
    const labs = docs.map((d, k) => { try { return pageLabelsOf(d.context, d.catalog, k === 0 ? refs0.length : d.getPageCount()); } catch (e) { return null; } });
    if (labs.some(Boolean)) {
      const P = L(); const nums = []; let cur = null, next = 1, j = 0;
      for (const e of entries) {
        const d = e.k !== undefined && labs[e.k] ? labs[e.k][e.i] : null;
        if (d && !(cur && cur.S === d.S && cur.P === d.P && next === d.n)) {
          const dd = P.PDFDict.withContext(ctx); if (d.S) dd.set(N('S'), N(d.S)); if (d.P) dd.set(N('P'), pdfText(d.P)); if (d.n !== 1) dd.set(N('St'), P.PDFNumber.of(d.n));
          nums.push(P.PDFNumber.of(j), dd); cur = d; next = d.n + 1;
        } else if (!d && !cur) { const dd = P.PDFDict.withContext(ctx); dd.set(N('S'), N('D')); nums.push(P.PDFNumber.of(j), dd); cur = {S: 'D', P: '', n: 1}; next = 2; }
        else next++;
        j++;
      }
      const tree = P.PDFDict.withContext(ctx); tree.set(N('Nums'), ctx.obj(nums)); cat.set(N('PageLabels'), ctx.register(tree));
    } else if (cat.get(N('PageLabels')) !== undefined) cat.delete(N('PageLabels'));
  }
  if (!identity && cat.get(N('StructTreeRoot')) !== undefined) warn('The tagged-PDF structure was kept but may no longer match the new page order.');
  // imported outlines
  const add = [];
  for (const [, im] of imported) if (im.outline) add.push(im.outline);
  if (add.length) outlineAppend(doc, add);
  await tick(0.8, 'Cleaning up');
  // ---- scrub refs to removed pages / sentinels, then delete garbage
  const SENT = N('PERemovedPage');
  const bad = (v) => (isRef(v) && removed.has(v)) || v === SENT;
  const after = reachable(ctx, (d, a) => {
    if (d) { for (const [k, v] of d.entries()) if (bad(v)) d.delete(k); }
    else for (let i = 0; i < a.size(); i++) if (bad(a.get(i))) a.set(i, P.PDFNull);
  });
  let deleted = 0;
  for (const r of before) if (!after.has(r)) { ctx.delete(r); deleted++; }
  try { doc.pageCache.invalidate(); doc.pageCount = undefined; } catch (e) {} // QA r1: pdf-lib caches getPageCount(); stale after a rebuild with more pages (merge, duplicate, blank) -> later page ops threw "Page 7 does not exist"
  report.deletedObjects = deleted;
  report.pageCount = newRefs.length;
  try { if (o.onProgress) o.onProgress(1, 'Done'); } catch (e) {}
  return {report};
}
function unlinkOutline(ctx, it) {
  const d = it.dict;
  const prevRef = d.get(N('Prev')), nextRef = d.get(N('Next')), parRef = d.get(N('Parent'));
  const prev = lk(ctx, prevRef), next = lk(ctx, nextRef), par = lk(ctx, parRef);
  if (isDict(prev)) { if (nextRef !== undefined) prev.set(N('Next'), nextRef); else prev.delete(N('Next')); }
  if (isDict(next)) { if (prevRef !== undefined) next.set(N('Prev'), prevRef); else next.delete(N('Prev')); }
  if (isDict(par)) {
    if (par.get(N('First')) === it.ref || lk(ctx, par.get(N('First'))) === d) { if (nextRef !== undefined) par.set(N('First'), nextRef); else par.delete(N('First')); }
    if (par.get(N('Last')) === it.ref || lk(ctx, par.get(N('Last'))) === d) { if (prevRef !== undefined) par.set(N('Last'), prevRef); else par.delete(N('Last')); }
  }
}
function recountOutline(doc) {
  const ctx = doc.context; const root = dget(ctx, doc.catalog, 'Outlines'); if (!isDict(root)) return;
  const seen = new Set();
  const count = (node, depth) => {   // returns number of visible descendants when node is open
    let n = 0, cur = node.get(N('First')), c = 0;
    while (cur !== undefined && c++ < MAX_OUTLINE) {
      const d = lk(ctx, cur); if (!isDict(d) || seen.has(d)) break; seen.add(d);
      const sub = depth < MAX_DEPTH ? count(d, depth + 1) : 0;
      if (sub) { const old = numOf(lk(ctx, d.get(N('Count')))); const open = old !== null && old > 0; d.set(N('Count'), L().PDFNumber.of(open ? sub : -sub)); if (open) n += sub; }
      else d.delete(N('Count'));
      n++; cur = d.get(N('Next'));
    }
    return n;
  };
  const n = count(root, 0);
  if (!n) { doc.catalog.delete(N('Outlines')); return; }
  root.set(N('Count'), L().PDFNumber.of(n));
}

// ---- split ---------------------------------------------------------------------------------------------------------
async function split(bytes, groups, options) {
  const P = L(); const o = options || {};
  if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) throw new Error('No PDF data to split.');
  if (!Array.isArray(groups) || !groups.length) throw new Error('Choose at least one part.');
  if (groups.length > 10000) throw new Error('Too many parts.');
  const out = [];
  for (let g = 0; g < groups.length; g++) {
    const grp = groups[g];
    if (!Array.isArray(grp) || !grp.length) throw new Error(`Part ${g + 1} has no pages.`);
    let doc;
    try { doc = await P.PDFDocument.load(bytes, {password: o.password, updateMetadata: false}); }
    catch (e) { const m = String(e && e.message || e); throw new Error(/encrypt|password/i.test(m) ? 'This PDF is password protected; the password is missing or wrong.' : 'This file could not be read as a PDF.'); }
    await build(doc, {pages: grp.map(i => ({src: {doc: 0, index: Number(i)}}))}, {outlineMode: 'drop', signal: o.signal});
    if (o.keepOutline === false && doc.catalog.get(N('Outlines')) !== undefined) outlineWrite(doc, []);
    out.push(await doc.save({updateFieldAppearances: false}));
    try { if (o.onProgress) o.onProgress((g + 1) / groups.length, 'Splitting'); } catch (e) {}
    await yieldNow();
  }
  return out;
}

PE.struct = {build, split, outline: {read: outlineRead, write: outlineWrite}, _namedDests: namedDests};
})();
