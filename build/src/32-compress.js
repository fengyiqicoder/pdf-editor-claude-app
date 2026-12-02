/* 32-compress.js — shrink a PDF without rasterising it. Needs 30-cs.js and 31-redact.js (image codecs).
 *
 * PE.compress.run(pdfDoc, {preset:'lossless'|'high'|'balanced'|'small', dpi, jpegQuality, grayscale:false,
 *                          inputBytes, onProgress(fraction,label), signal}) -> Promise<report>
 *   presets: high = 200 dpi / JPEG q0.85, balanced = 144 dpi / q0.72, small = 96 dpi / q0.55, lossless = no image change.
 *   - Each image XObject's largest displayed size is found by interpreting every page (Form XObjects included, CTM at
 *     each Do) and every annotation appearance stream. Effective dpi = pixels / displayed inches (smaller axis).
 *     Downsampled only when effective dpi > target x 1.2 (never upscaled), re-encoded as JPEG (photos) or Flate (few
 *     colours / line art, or when Flate is smaller); its SMask is downsampled alongside (Flate gray). The image object
 *     is replaced in place (same object number, so every reference follows). The original is kept when the new
 *     encoding is not smaller. Lossy presets also re-encode full-resolution DCT/Flate photos when that saves >= 15 %.
 *   - Left untouched and counted in report.skipped: CMYK/Indexed/Separation/DeviceN/Lab, JPX/JBIG2/CCITT, image masks,
 *     non-8-bit samples, /Decode arrays, colour-key masks, images never drawn by page content or appearance streams
 *     (patterns, Type3 glyphs, alternates), images on pages that could not be interpreted.
 *   - Unfiltered streams get FlateDecode (content streams, CMaps, raw images in 'lossless'...); font programs, XMP
 *     metadata and encrypted-in-place streams are left as they are. Identical image / font-file / ICC streams are
 *     merged (references rewired), then every object not reachable from the trailer is deleted.
 *   - Text, fonts, links, bookmarks, form fields and structure are not modified.
 *   report: {preset, before (= opts.inputBytes), imagesTotal, imagesRecompressed, imagesSkipped, skipped:{reason:n},
 *            bytesSavedImages, streamsCompressed, bytesSavedStreams, duplicatesRemoved, objectsRemoved, ms, warnings}
 *   Cancelling via signal throws Error('Compression was cancelled.'); images finished before that stay replaced
 *   (the document is still valid).
 * PE.compress.saveOptions = {useObjectStreams:true, objectsPerTick:200}  -> pass to pdfDoc.save(...) afterwards.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const P = () => window.PDFLib;
const X = () => PE.cs._;
const R = () => PE.redact._;
const N = (k) => P().PDFName.of(k);
const PRESETS = {lossless: null, high: {dpi: 200, q: 0.85}, balanced: {dpi: 144, q: 0.72}, small: {dpi: 96, q: 0.55}};

async function bitmapFrom(src, w, h) {
  const o = {colorSpaceConversion: 'none', premultiplyAlpha: 'none'};
  if (w && h) Object.assign(o, {resizeWidth: w, resizeHeight: h, resizeQuality: 'high'});
  return createImageBitmap(src, o);
}
function canvasPixels(bmp, w, h) {
  const c = new OffscreenCanvas(w, h); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h);
  return {c, data: g.getImageData(0, 0, w, h).data};
}
async function toJpeg(c, q) { const b = await c.convertToBlob({type: 'image/jpeg', quality: q}); return new Uint8Array(await b.arrayBuffer()); }
function rgbaFrom(px, nc, n) { const o = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { if (nc === 1) { o[4 * i] = o[4 * i + 1] = o[4 * i + 2] = px[i]; } else { o[4 * i] = px[3 * i]; o[4 * i + 1] = px[3 * i + 1]; o[4 * i + 2] = px[3 * i + 2]; } o[4 * i + 3] = 255; } return o; }
function fewColours(rgba, n) {
  const set = new Set(); const step = Math.max(1, Math.floor(n / 65536));
  for (let i = 0; i < n; i += step) { set.add((rgba[4 * i] << 16) | (rgba[4 * i + 1] << 8) | rgba[4 * i + 2]); if (set.size > 256) return false; }
  return true;
}
function toGray(rgba, n) { for (let i = 0; i < n; i++) { const y = Math.round(0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2]); rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = y; } }
const isGrayData = (rgba, n) => { const step = Math.max(1, Math.floor(n / 20000)); for (let i = 0; i < n; i += step) if (rgba[4 * i] !== rgba[4 * i + 1] || rgba[4 * i] !== rgba[4 * i + 2]) return false; return true; };

async function run(doc, opts) {
  const L = P(), x = X(), ctx = doc.context; const t0 = performance.now();
  opts = opts || {};
  const presetName = PRESETS.hasOwnProperty(opts.preset) ? opts.preset : 'balanced';
  let cfg = PRESETS[presetName] ? Object.assign({}, PRESETS[presetName]) : null;
  if (cfg && opts.dpi > 0) cfg.dpi = +opts.dpi; if (cfg && opts.jpegQuality > 0 && opts.jpegQuality <= 1) cfg.q = +opts.jpegQuality;
  const grayscale = !!opts.grayscale && !!cfg;
  const report = {preset: presetName, before: opts.inputBytes || null, imagesTotal: 0, imagesRecompressed: 0, imagesSkipped: 0, skipped: {}, bytesSavedImages: 0, streamsCompressed: 0, bytesSavedStreams: 0, duplicatesRemoved: 0, objectsRemoved: 0, ms: 0, warnings: []};
  const warn = (m) => { if (!report.warnings.includes(m) && report.warnings.length < 50) report.warnings.push(m); };
  const prog = (f, l) => { try { opts.onProgress && opts.onProgress(Math.min(1, Math.max(0, f)), l); } catch (e) { /* ignore */ } };
  const checkAbort = () => { if (opts.signal && opts.signal.aborted) throw new Error('Compression was cancelled.'); };
  const skip = (why) => { report.imagesSkipped++; report.skipped[why] = (report.skipped[why] || 0) + 1; };
  const tag = (r) => r.tag || r.toString();

  // all image XObjects; SMask / Mask images belong to their parent
  const images = new Map(), maskRefs = new Set();
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (!(o instanceof L.PDFStream)) continue;
    if (x.nm(o.dict.get(N('Subtype'))) !== 'Image') continue;
    images.set(tag(ref), {ref, o});
    for (const k of ['SMask', 'Mask']) { const m = o.dict.get(N(k)); if (m instanceof L.PDFRef) maskRefs.add(tag(m)); }
  }
  for (const k of maskRefs) images.delete(k);
  report.imagesTotal = images.size;

  // 1. displayed sizes
  const use = new Map(), bad = new Set();
  const note = (e) => { if (!(e.ref instanceof L.PDFRef)) return; const k = tag(e.ref); const w = Math.hypot(e.ctm[0], e.ctm[1]), h = Math.hypot(e.ctm[2], e.ctm[3]); const u = use.get(k); if (!u) use.set(k, {w, h}); else { u.w = Math.max(u.w, w); u.h = Math.max(u.h, h); } };
  const np = x.pageCount(doc);
  if (cfg && images.size) {
    for (let i = 0; i < np; i++) {
      checkAbort(); prog(0.3 * i / np, 'Measuring images');
      const it = new x.Interp(doc, {image: note}, {forms: true, signal: opts.signal});
      try { await it.page(i); } catch (e) {
        if (/cancel/i.test(e.message)) throw new Error('Compression was cancelled.');
        warn('Page ' + (i + 1) + ' could not be analysed; its images were left as they are.');
        try { const res = x.getPage(doc, i).node.Resources(); const xo = res && x.dget(doc, res, 'XObject'); if (xo instanceof L.PDFDict) for (const v of xo.values()) if (v instanceof L.PDFRef) bad.add(tag(v)); } catch (e2) { /* ignore */ }
      }
      // appearance streams
      try {
        const annots = x.lk(doc, x.getPage(doc, i).node.get(N('Annots')));
        if (annots instanceof L.PDFArray) for (const a0 of annots.asArray().slice(0, 5000)) {
          const a = x.lk(doc, a0); if (!(a instanceof L.PDFDict)) continue;
          const apd = x.dget(doc, a, 'AP'); const nAp = apd instanceof L.PDFDict ? apd.get(N('N')) : null; const nObj = x.lk(doc, nAp);
          const streams = nObj instanceof L.PDFStream ? [nAp] : (nObj instanceof L.PDFDict ? nObj.values().slice(0, 16) : []);
          const rect = x.arrNums(doc, a.get(N('Rect'))) || [0, 0, 1, 1];
          for (const sref of streams) {
            const s = x.lk(doc, sref); if (!(s instanceof L.PDFStream)) continue;
            const bb = x.arrNums(doc, s.dict.get(N('BBox'))) || [0, 0, 1, 1]; const m = x.arrNums(doc, s.dict.get(N('Matrix'))) || x.ID;
            const tb = x.boxOf(m.length === 6 ? m : x.ID, bb[0], bb[1], bb[2], bb[3]);
            const sx = (Math.abs(rect[2] - rect[0]) || 1) / ((tb[2] - tb[0]) || 1), sy = (Math.abs(rect[3] - rect[1]) || 1) / ((tb[3] - tb[1]) || 1);
            const ctm = [sx, 0, 0, sy, Math.min(rect[0], rect[2]) - tb[0] * sx, Math.min(rect[1], rect[3]) - tb[1] * sy];
            const ai = new x.Interp(doc, {image: note}, {forms: true, signal: opts.signal});
            await ai.runForm(sref, ctm, undefined);
          }
        }
      } catch (e) { if (/cancel/i.test(e.message)) throw e; }
    }
  }

  // 2. images
  if (cfg) {
    let k = 0;
    for (const [key, im] of images) {
      checkAbort(); prog(0.3 + 0.55 * (k++) / Math.max(1, images.size), 'Recompressing images');
      const u = use.get(key);
      if (!u) { skip('not drawn on any page'); continue; }
      if (bad.has(key)) { skip('page could not be analysed'); continue; }
      try {
        const r = await recompress(doc, im.ref, im.o, u, cfg, grayscale);
        if (r.skip) skip(r.skip); else { report.imagesRecompressed++; report.bytesSavedImages += r.saved; }
      } catch (e) { skip('error: ' + String(e && e.message || e).slice(0, 60)); }
      await x.tick();
    }
  } else report.imagesSkipped = 0;

  // 3. flate unfiltered streams (fonts / metadata untouched)
  checkAbort(); prog(0.86, 'Compressing streams');
  const fontFiles = new Set();
  for (const [, o] of ctx.enumerateIndirectObjects()) {
    const d = o instanceof L.PDFDict ? o : null; if (!d) continue;
    for (const k of ['FontFile', 'FontFile2', 'FontFile3']) { const r = d.get(N(k)); if (r instanceof L.PDFRef) fontFiles.add(tag(r)); }
  }
  let cnt = 0;
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (!(o instanceof L.PDFRawStream) || o.transform || fontFiles.has(tag(ref))) continue;
    if (o.dict.get(N('Filter')) || o.dict.get(N('DecodeParms'))) continue;
    const t = x.nm(o.dict.get(N('Type'))); if (t === 'Metadata' || t === 'XRef' || t === 'ObjStm' || o.dict.has(N('Length1')) || o.dict.has(N('Length2'))) continue;
    const st = x.nm(o.dict.get(N('Subtype'))); if (st === 'XML' || st === 'Type1C' || st === 'CIDFontType0C' || st === 'OpenType') continue;
    if (o.contents.length < 64) continue;
    const z = await x.deflate(o.contents);
    if (z.length < o.contents.length * 0.95) { report.bytesSavedStreams += o.contents.length - z.length; o.dict.set(N('Filter'), N('FlateDecode')); o.updateContents(z); report.streamsCompressed++; }
    if ((++cnt & 63) === 0) { checkAbort(); await x.tick(); }
  }

  // 4. dedupe identical image / font-file / ICC streams
  prog(0.92, 'Merging duplicates');
  for (let pass = 0; pass < 2; pass++) report.duplicatesRemoved += await dedupe(doc, fontFiles);

  // 5. garbage-collect
  prog(0.97, 'Removing unused objects');
  report.objectsRemoved = x.gc(doc, 'all');
  report.ms = Math.round(performance.now() - t0);
  prog(1, 'Done');
  return report;
}

async function recompress(doc, ref, img, u, cfg, grayscale) {
  const L = P(), x = X(), r = R(), ctx = doc.context; const d = img.dict;
  if (!(img instanceof L.PDFRawStream) || img.transform) return {skip: 'stream type'};
  const w = x.num(x.dget(doc, d, 'Width')), h = x.num(x.dget(doc, d, 'Height'));
  if (!(w > 0 && h > 0)) return {skip: 'bad size'};
  const filters = x.filtersOf(doc, d);
  const isDct = filters.length && /^(DCTDecode|DCT)$/.test(filters[filters.length - 1]);
  if (filters.some(f => /^(JPXDecode|JBIG2Decode|CCITTFaxDecode)$/.test(f))) return {skip: filters.find(f => /JPX|JBIG2|CCITT/.test(f))};
  const im = x.dget(doc, d, 'ImageMask'); if (im instanceof L.PDFBool && im.asBoolean()) return {skip: 'image mask'};
  const ci = r.csInfo(doc, d.get(N('ColorSpace')), undefined); if (!ci.n) return {skip: ci.why || 'colour space'};
  const bpc = x.num(x.dget(doc, d, 'BitsPerComponent'), 8); if (bpc !== 8) return {skip: bpc + '-bit samples'};
  const dec = x.arrNums(doc, d.get(N('Decode'))); if (dec && dec.some((v, i) => v !== (i % 2))) return {skip: 'Decode array'};
  if (x.lk(doc, d.get(N('Mask'))) instanceof L.PDFArray) return {skip: 'colour-key mask'};
  if (w * h > 100e6) return {skip: 'too many pixels'};
  const dpi = Math.min(w / Math.max(u.w / 72, 1e-6), h / Math.max(u.h / 72, 1e-6));
  let s = 1; if (dpi > cfg.dpi * 1.2) s = cfg.dpi / dpi;
  const nw = Math.max(1, Math.round(w * s)), nh = Math.max(1, Math.round(h * s));
  if (s === 1 && !grayscale && !(cfg.q <= 0.75 || !isDct)) return {skip: 'already at target resolution'};
  const smRef = d.get(N('SMask')); const sm = x.lk(doc, smRef);
  const oldSize = img.contents.length + (sm instanceof L.PDFRawStream ? sm.contents.length : 0);
  // decode + resize
  let bmp, srcRGBA = null;
  if (isDct) {
    const dr = await r.decodeFilters(doc, d, img.contents, null, filters, null, w * h * 4 + 1e6);
    if (dr.why) return {skip: dr.why};
    let probe; try { probe = await bitmapFrom(new Blob([dr.bytes], {type: 'image/jpeg'})); } catch (e) { return {skip: 'JPEG decode'}; }
    if (probe.width !== w || probe.height !== h) { probe.close && probe.close(); return {skip: 'JPEG size mismatch'}; }
    if (nw === w && nh === h) bmp = probe; else { probe.close && probe.close(); bmp = await bitmapFrom(new Blob([dr.bytes], {type: 'image/jpeg'}), nw, nh); }
  } else {
    const di = await r.decodeImageXObject(doc, img, undefined);
    if (di.why) return {skip: di.why};
    srcRGBA = di.kind === 'dct' ? di.rgba : rgbaFrom(di.px, di.nc, w * h);
    bmp = await bitmapFrom(new ImageData(srcRGBA instanceof Uint8ClampedArray ? srcRGBA : new Uint8ClampedArray(srcRGBA.buffer), w, h), nw === w && nh === h ? 0 : nw, nw === w && nh === h ? 0 : nh);
  }
  const {c, data} = canvasPixels(bmp, nw, nh); bmp.close && bmp.close();
  const n = nw * nh;
  if (grayscale) { toGray(data, n); c.getContext('2d').putImageData(new ImageData(data, nw, nh), 0, 0); }
  const gray = ci.n === 1 || grayscale || (!isDct && isGrayData(data, n));
  let bytes, filter, outGray = false;
  const flatePixels = async () => { const nc = gray ? 1 : 3; const px = new Uint8Array(n * nc); for (let i = 0; i < n; i++) { if (nc === 1) px[i] = data[4 * i]; else { px[3 * i] = data[4 * i]; px[3 * i + 1] = data[4 * i + 1]; px[3 * i + 2] = data[4 * i + 2]; } } return x.deflate(px); };
  if (!isDct && fewColours(data, n)) { bytes = await flatePixels(); filter = 'FlateDecode'; outGray = gray; }
  else {
    bytes = await toJpeg(c, cfg.q); filter = 'DCTDecode';
    if (!isDct) { const z = await flatePixels(); if (z.length < bytes.length) { bytes = z; filter = 'FlateDecode'; outGray = gray; } }
  }
  // smask
  let newSm = null, smSize = 0;
  if (sm instanceof L.PDFStream) {
    const ds = await r.decodeImageXObject(doc, sm, undefined);
    if (ds.why || ds.nc !== 1) return {skip: 'soft mask ' + (ds.why || 'colour space')};
    const a = ds.kind === 'dct' ? ds.rgba : rgbaFrom(ds.px, 1, ds.w * ds.h);
    let mb = await bitmapFrom(new ImageData(a instanceof Uint8ClampedArray ? a : new Uint8ClampedArray(a.buffer), ds.w, ds.h), ds.w === nw && ds.h === nh ? 0 : nw, ds.w === nw && ds.h === nh ? 0 : nh);
    const mp = canvasPixels(mb, nw, nh).data; mb.close && mb.close();
    const g8 = new Uint8Array(n); for (let i = 0; i < n; i++) g8[i] = mp[4 * i];
    const z = await x.deflate(g8); smSize = z.length;
    const sd = sm.dict.clone(ctx); for (const k of ['Filter', 'DecodeParms', 'Length', 'Decode']) sd.delete(N(k));
    sd.set(N('Filter'), N('FlateDecode')); sd.set(N('Width'), L.PDFNumber.of(nw)); sd.set(N('Height'), L.PDFNumber.of(nh)); sd.set(N('BitsPerComponent'), L.PDFNumber.of(8)); sd.set(N('ColorSpace'), N('DeviceGray'));
    newSm = L.PDFRawStream.of(sd, z);
  }
  if (bytes.length + smSize >= oldSize) return {skip: 'new encoding not smaller'};
  const nd = d.clone(ctx); for (const k of ['Filter', 'DecodeParms', 'Length', 'Decode']) nd.delete(N(k));
  nd.set(N('Filter'), N(filter)); nd.set(N('Width'), L.PDFNumber.of(nw)); nd.set(N('Height'), L.PDFNumber.of(nh)); nd.set(N('BitsPerComponent'), L.PDFNumber.of(8));
  if (filter === 'DCTDecode') { if (ci.n !== 3 || grayscale) nd.set(N('ColorSpace'), N('DeviceRGB')); }
  else if (outGray && ci.n !== 1) nd.set(N('ColorSpace'), N('DeviceGray'));
  if (newSm) nd.set(N('SMask'), ctx.register(newSm));
  ctx.assign(ref, L.PDFRawStream.of(nd, bytes));
  return {saved: oldSize - bytes.length - smSize};
}

async function dedupe(doc, fontFiles) {
  const L = P(), x = X(), ctx = doc.context; const tag = (r) => r.tag || r.toString();
  const groups = new Map();
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (!(o instanceof L.PDFRawStream) || o.transform) continue;
    const st = x.nm(o.dict.get(N('Subtype')));
    const isIcc = o.dict.has(N('N')) && (o.dict.has(N('Alternate')) || o.dict.has(N('Range')) || !st);
    if (!(st === 'Image' || fontFiles.has(tag(ref)) || isIcc)) continue;
    const k = o.contents.length + '|' + st; let g = groups.get(k); if (!g) groups.set(k, g = []); g.push([ref, o]);
  }
  const remap = new Map();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const seen = new Map();
    for (const [ref, o] of g) {
      const dd = o.dict.clone(ctx); dd.delete(N('Length'));
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', o.contents)); let hk = dd.toString() + '|'; for (const b of h) hk += b.toString(16);
      const first = seen.get(hk); if (first) remap.set(tag(ref), first); else seen.set(hk, ref);
    }
  }
  if (!remap.size) return 0;
  const fix = (o, depth) => {
    if (depth > 64) return;
    if (o instanceof L.PDFDict) { for (const [k, v] of o.entries()) { if (v instanceof L.PDFRef) { const t = remap.get(tag(v)); if (t) o.set(k, t); } else fix(v, depth + 1); } }
    else if (o instanceof L.PDFArray) { for (let i = 0; i < o.size(); i++) { const v = o.get(i); if (v instanceof L.PDFRef) { const t = remap.get(tag(v)); if (t) o.set(i, t); } else fix(v, depth + 1); } }
    else if (o instanceof L.PDFStream) fix(o.dict, depth + 1);
  };
  for (const [, o] of ctx.enumerateIndirectObjects()) fix(o, 0);
  for (const [ref] of ctx.enumerateIndirectObjects()) if (remap.has(tag(ref))) ctx.delete(ref);
  return remap.size;
}

PE.compress = {run, saveOptions: {useObjectStreams: true, objectsPerTick: 200}, presets: PRESETS};
})();
