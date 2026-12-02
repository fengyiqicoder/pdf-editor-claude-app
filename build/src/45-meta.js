/* 45-meta.js — document metadata: the Info dictionary and the XMP packet, kept consistent.
 *
 * API
 *  PE.meta.read(doc) -> {title, author, subject, keywords, creator, producer, creationDate, modDate, xmp}
 *     strings decoded from PDFString / PDFHexString (UTF-16BE or UTF-16LE with BOM, UTF-8 with BOM, PDFDocEncoding);
 *     missing -> null. Dates -> JS Date or null (bad dates -> null). xmp: true when the catalog has a /Metadata stream.
 *     Values come from the Info dictionary; a field missing from Info falls back to the XMP value when there is one.
 *  PE.meta.readXmp(doc) -> XMP packet text or null
 *  PE.meta.write(doc, fields, {createXmp=false}={}) -> {info:[keys written], xmp:'updated'|'created'|'none'|'unreadable'}
 *     fields: any subset of {title, author, subject, keywords (string or array, joined with ", "), creator, producer,
 *     creationDate, modDate (Date, or a string Date() can parse)}. undefined = leave alone; null or '' = remove.
 *     Info: printable ASCII is written as a literal string, everything else as UTF-16BE hex with BOM; dates as
 *     D:YYYYMMDDHHmmSSZ (UTC).
 *     XMP (when a /Metadata stream exists, or createXmp is true): edits the packet with DOMParser/XMLSerializer:
 *     dc:title (x-default of the Alt), dc:creator (Seq with one item), dc:description (x-default), pdf:Keywords
 *     (and dc:subject's Bag when the packet already has one), xmp:CreatorTool, pdf:Producer, xmp:CreateDate,
 *     xmp:ModifyDate; xmp:MetadataDate is set to now. Properties written as attributes of rdf:Description are edited
 *     in place. Every other property (pdfaid:part / conformance, custom schemas, other languages of dc:title...) is kept,
 *     and so is the <?xpacket?> wrapper (added if missing). The stream is rewritten uncompressed (Type /Metadata,
 *     Subtype /XML, UTF-8) under the same object number. An unparseable packet is left untouched (xmp:'unreadable').
 *     Throws Error with a plain English message for bad input.
 *
 * Saving: in this pdf-lib fork, save() does NOT touch the Info dictionary; it is PDFDocument.load()/create() with the
 * default {updateMetadata:true} that overwrites Producer and ModDate (and adds Creator/CreationDate) when the document
 * is opened. So values set by write() survive a default doc.save(). To read back exactly what a file contains, load it
 * with {updateMetadata:false}. A document opened with the default option has pdf-lib's Producer/ModDate in Info but
 * the old values in XMP; calling PE.meta.write(doc, {producer: ..., modDate: ...}) before saving makes them agree.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const L = () => window.PDFLib;

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  dc: 'http://purl.org/dc/elements/1.1/',
  pdf: 'http://ns.adobe.com/pdf/1.3/',
  xmp: 'http://ns.adobe.com/xap/1.0/',
  x: 'adobe:ns:meta/',
  xml: 'http://www.w3.org/XML/1998/namespace',
  xmlns: 'http://www.w3.org/2000/xmlns/',
};
const FIELDS = {
  title: {info: 'Title', ns: 'dc', name: 'title', kind: 'alt'},
  author: {info: 'Author', ns: 'dc', name: 'creator', kind: 'seq'},
  subject: {info: 'Subject', ns: 'dc', name: 'description', kind: 'alt'},
  keywords: {info: 'Keywords', ns: 'pdf', name: 'Keywords', kind: 'text'},
  creator: {info: 'Creator', ns: 'xmp', name: 'CreatorTool', kind: 'text'},
  producer: {info: 'Producer', ns: 'pdf', name: 'Producer', kind: 'text'},
  creationDate: {info: 'CreationDate', ns: 'xmp', name: 'CreateDate', kind: 'date'},
  modDate: {info: 'ModDate', ns: 'xmp', name: 'ModifyDate', kind: 'date'},
};
const MAX_XMP = 8 << 20;

// ---------------------------------------------------------------- text decoding
const PDFDOC_HI = {0x80: 0x2022, 0x81: 0x2020, 0x82: 0x2021, 0x83: 0x2026, 0x84: 0x2014, 0x85: 0x2013, 0x86: 0x0192, 0x87: 0x2044,
  0x88: 0x2039, 0x89: 0x203A, 0x8A: 0x2212, 0x8B: 0x2030, 0x8C: 0x201E, 0x8D: 0x201C, 0x8E: 0x201D, 0x8F: 0x2018, 0x90: 0x2019,
  0x91: 0x201A, 0x92: 0x2122, 0x93: 0xFB01, 0x94: 0xFB02, 0x95: 0x0141, 0x96: 0x0152, 0x97: 0x0160, 0x98: 0x0178, 0x99: 0x017D,
  0x9A: 0x0131, 0x9B: 0x0142, 0x9C: 0x0153, 0x9D: 0x0161, 0x9E: 0x017E, 0xA0: 0x20AC,
  0x18: 0x02D8, 0x19: 0x02C7, 0x1A: 0x02C6, 0x1B: 0x02D9, 0x1C: 0x02DD, 0x1D: 0x02DB, 0x1E: 0x02DA, 0x1F: 0x02DC};
function decodeBytes(b) {
  if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder('utf-8').decode(b.subarray(3));
  let s = '';
  for (let i = 0; i < b.length; i++) { const c = b[i]; s += String.fromCharCode(PDFDOC_HI[c] || c); }
  return s;
}
function strOf(v) {
  const {PDFString, PDFHexString, PDFName} = L();
  try {
    if (v instanceof PDFString || v instanceof PDFHexString) return decodeBytes(v.asBytes()).replace(/\u0000+$/, '');
    if (v instanceof PDFName) return v.decodeText ? v.decodeText() : String(v.asString()).replace(/^\//, '');
  } catch (e) { /* fall through */ }
  return null;
}
function parsePdfDate(s) {
  if (typeof s !== 'string') return null;
  const m = /^\s*(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?\s*(?:([Zz+\-])\s*(\d{2})?'?\s*(\d{2})?'?)?/.exec(s);
  if (!m) return null;
  const Y = +m[1], Mo = m[2] ? +m[2] : 1, D = m[3] ? +m[3] : 1, h = m[4] ? +m[4] : 0, mi = m[5] ? +m[5] : 0, se = m[6] ? +m[6] : 0;
  if (Mo < 1 || Mo > 12 || D < 1 || D > 31 || h > 23 || mi > 59 || se > 60) return null;
  let off = 0;
  if (m[7] === '+' || m[7] === '-') off = (m[7] === '-' ? -1 : 1) * ((m[8] ? +m[8] : 0) * 60 + (m[9] ? +m[9] : 0));
  const t = Date.UTC(Y, Mo - 1, D, h, mi, se) - off * 60000;
  return Number.isFinite(t) ? new Date(t) : null;
}
function parseIsoDate(s) {
  if (typeof s !== 'string' || !/^\s*\d{4}/.test(s)) return null;
  const t = Date.parse(s.trim()); return Number.isFinite(t) ? new Date(t) : null;
}

// ---------------------------------------------------------------- Info encoding
function encInfoString(s) {
  const {PDFString, PDFHexString} = L();
  if (/^[\x20-\x7e]*$/.test(s)) return PDFString.of(s.replace(/[\\()]/g, (c) => '\\' + c));
  return PDFHexString.fromText(s); // UTF-16BE with BOM
}
const pad2 = (n) => String(n).padStart(2, '0');
function pdfDate(d) { return 'D:' + String(d.getUTCFullYear()).padStart(4, '0') + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + 'Z'; }
function isoDate(d) { return d.toISOString().replace(/\.\d{3}Z$/, 'Z'); }

function infoDict(doc, create) {
  const {PDFDict} = L();
  const ctx = doc.context;
  let info = null;
  try { info = ctx.lookup(ctx.trailerInfo.Info); } catch (e) { info = null; }
  if (info instanceof PDFDict) return info;
  if (!create) return null;
  const d = ctx.obj({}); ctx.trailerInfo.Info = ctx.register(d); return d;
}

// ---------------------------------------------------------------- XMP stream access
function metadataStream(doc) {
  const {PDFName, PDFStream, PDFRef} = L();
  let raw = null, ref = null;
  try { raw = doc.catalog.get(PDFName.of('Metadata')); } catch (e) { return null; }
  if (raw instanceof PDFRef) { ref = raw; try { raw = doc.context.lookup(raw); } catch (e) { raw = null; } }
  if (!(raw instanceof PDFStream)) return null;
  return {ref, stream: raw};
}
function streamBytes(stream) {
  const {PDFRawStream, decodePDFRawStream} = L();
  if (stream instanceof PDFRawStream) {
    const f = stream.dict.get(L().PDFName.of('Filter'));
    if (!f) return stream.getContents();
    return decodePDFRawStream(stream).decode();
  }
  if (typeof stream.getUnencodedContents === 'function') return stream.getUnencodedContents();
  return stream.getContents();
}
function readXmp(doc) {
  const m = metadataStream(doc); if (!m) return null;
  let b;
  try { b = streamBytes(m.stream); } catch (e) { return null; }
  if (!b || b.length > MAX_XMP) return null;
  if (b.length >= 2 && ((b[0] === 0xFE && b[1] === 0xFF) || (b[0] === 0xFF && b[1] === 0xFE))) return decodeBytes(b);
  return new TextDecoder('utf-8').decode(b);
}

// ---------------------------------------------------------------- XMP DOM editing
function splitPacket(text) {
  // head = everything before the root element, tail = from <?xpacket end ...?> (or after the root) on
  let i = 0, guard = 0;
  for (;;) {
    if (++guard > 10000) return null;
    const lt = text.indexOf('<', i); if (lt < 0) return null;
    if (text.startsWith('<?', lt)) { const e = text.indexOf('?>', lt); if (e < 0) return null; i = e + 2; continue; }
    if (text.startsWith('<!--', lt)) { const e = text.indexOf('-->', lt); if (e < 0) return null; i = e + 3; continue; }
    if (text.startsWith('<!', lt)) { const e = text.indexOf('>', lt); if (e < 0) return null; i = e + 1; continue; }
    i = lt; break;
  }
  const endPi = text.search(/<\?xpacket\s+end\s*=/);
  const tailStart = endPi > i ? endPi : -1;
  let body = tailStart >= 0 ? text.slice(i, tailStart) : text.slice(i);
  const tail = tailStart >= 0 ? text.slice(tailStart) : '';
  body = body.replace(/\s+$/, '');
  return {head: text.slice(0, i), body, tail};
}
function parseXml(s) {
  const d = new DOMParser().parseFromString(s, 'application/xml');
  if (d.getElementsByTagName('parsererror').length || !d.documentElement) return null;
  return d;
}
function kids(el) { const out = []; for (let c = el.firstElementChild, n = 0; c && n < 100000; c = c.nextElementSibling, n++) out.push(c); return out; }
function prefixFor(el, ns, want) {
  const p = el.lookupPrefix(ns); if (p) return p;
  let pref = want;
  for (let k = 2; k < 50; k++) { const bound = el.lookupNamespaceURI(pref); if (!bound || bound === ns) return pref; pref = want + k; }
  return want + 'x';
}
function ensureDescriptions(xdoc) {
  let rdf = xdoc.getElementsByTagNameNS(NS.rdf, 'RDF')[0];
  if (!rdf) {
    rdf = xdoc.createElementNS(NS.rdf, 'rdf:RDF');
    xdoc.documentElement.appendChild(rdf);
  }
  let descs = kids(rdf).filter((e) => e.namespaceURI === NS.rdf && e.localName === 'Description');
  if (!descs.length) {
    const d = xdoc.createElementNS(NS.rdf, 'rdf:Description');
    d.setAttributeNS(NS.rdf, 'rdf:about', '');
    rdf.appendChild(d); descs = [d];
  }
  return {rdf, descs};
}
function fillValue(xdoc, el, kind, value) {
  const rdfP = prefixFor(el, NS.rdf, 'rdf');
  const mk = (local) => xdoc.createElementNS(NS.rdf, rdfP + ':' + local);
  if (kind === 'text' || kind === 'date') { el.textContent = value; return; }
  if (kind === 'alt') {
    let alt = kids(el).find((c) => c.namespaceURI === NS.rdf && c.localName === 'Alt');
    if (!alt) { el.textContent = ''; alt = mk('Alt'); el.appendChild(alt); }
    const lis = kids(alt).filter((c) => c.namespaceURI === NS.rdf && c.localName === 'li');
    let li = lis.find((c) => c.getAttributeNS(NS.xml, 'lang') === 'x-default' || c.getAttribute('xml:lang') === 'x-default');
    if (!li) {
      li = mk('li'); li.setAttributeNS(NS.xml, 'xml:lang', 'x-default');
      alt.insertBefore(li, alt.firstChild);
    }
    li.textContent = value;
    return;
  }
  // seq / bag
  const items = kind === 'bag' ? value.split(/\s*[,;]\s*/).filter(Boolean) : [value];
  el.textContent = '';
  const box = mk(kind === 'bag' ? 'Bag' : 'Seq'); el.appendChild(box);
  for (const it of items) { const li = mk('li'); li.textContent = it; box.appendChild(li); }
}
function setProp(xdoc, descs, nsKey, name, kind, value, onlyIfExists) {
  const ns = NS[nsKey];
  let done = false;
  for (const d of descs) {
    // attribute form <rdf:Description pdf:Producer="...">
    if (d.hasAttributeNS(ns, name)) {
      if (value == null || done || kind === 'alt' || kind === 'seq' || kind === 'bag') {
        d.removeAttributeNS(ns, name);
        if (value != null && !done) { // structured value: re-add as an element
          const el = xdoc.createElementNS(ns, prefixFor(d, ns, nsKey) + ':' + name); d.appendChild(el); fillValue(xdoc, el, kind, value); done = true;
        }
      } else { d.setAttributeNS(ns, d.lookupPrefix(ns) ? d.lookupPrefix(ns) + ':' + name : name, value); done = true; }
    }
    for (const c of kids(d)) {
      if (c.namespaceURI !== ns || c.localName !== name) continue;
      if (value == null || done) { d.removeChild(c); continue; }
      fillValue(xdoc, c, kind, value); done = true;
    }
  }
  if (!done && value != null && !onlyIfExists) {
    const d = descs.find((x) => kids(x).some((c) => c.namespaceURI === ns) || Array.from(x.attributes).some((a) => a.namespaceURI === ns)) || descs[0];
    const el = xdoc.createElementNS(ns, prefixFor(d, ns, nsKey) + ':' + name);
    d.appendChild(el); fillValue(xdoc, el, kind, value); done = true;
  }
  return done;
}
const SKELETON = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description rdf:about=""/></rdf:RDF></x:xmpmeta>';
const XPACKET_HEAD = '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n';
function padding() { let s = ''; for (let i = 0; i < 20; i++) s += ' '.repeat(99) + '\n'; return s; }

function writeXmpStream(doc, text, existing) {
  const {PDFName} = L();
  const ctx = doc.context;
  const bytes = new TextEncoder().encode(text);
  const stream = ctx.stream(bytes, {Type: 'Metadata', Subtype: 'XML'});
  if (existing) { // keep extra dict entries (except filters / length)
    for (const [k, v] of existing.stream.dict.entries()) {
      const n = k.asString();
      if (['/Filter', '/DecodeParms', '/Length', '/DL', '/Type', '/Subtype'].includes(n)) continue;
      stream.dict.set(k, v);
    }
  }
  if (existing && existing.ref) ctx.assign(existing.ref, stream);
  else doc.catalog.set(PDFName.of('Metadata'), ctx.register(stream));
}

// ---------------------------------------------------------------- public API
function checkDoc(doc) {
  if (!doc || !doc.context || !doc.catalog || !(doc instanceof L().PDFDocument)) throw new Error('Expected a loaded PDF document.');
}

function read(doc) {
  checkDoc(doc);
  const {PDFName} = L();
  const info = infoDict(doc, false);
  const out = {};
  for (const [k, f] of Object.entries(FIELDS)) {
    let v = null;
    if (info) { try { v = strOf(info.lookup(PDFName.of(f.info))); } catch (e) { v = null; } }
    out[k] = f.kind === 'date' ? (v == null ? null : parsePdfDate(v)) : v;
  }
  out.xmp = !!metadataStream(doc);
  // fall back to XMP for fields Info does not have
  if (out.xmp && Object.keys(FIELDS).some((k) => out[k] == null)) {
    const text = readXmp(doc); const parts = text && splitPacket(text); const x = parts && parseXml(parts.body);
    if (x) {
      for (const [k, f] of Object.entries(FIELDS)) {
        if (out[k] != null) continue;
        const v = xmpValue(x, f);
        if (v != null && v !== '') out[k] = f.kind === 'date' ? parseIsoDate(v) : v;
      }
    }
  }
  return out;
}
function xmpValue(x, f) {
  const ns = NS[f.ns];
  for (const d of x.getElementsByTagNameNS(NS.rdf, 'Description')) {
    if (d.hasAttributeNS(ns, f.name)) return d.getAttributeNS(ns, f.name);
    for (const c of kids(d)) {
      if (c.namespaceURI !== ns || c.localName !== f.name) continue;
      const lis = c.getElementsByTagNameNS(NS.rdf, 'li');
      if (!lis.length) return c.textContent.trim();
      if (f.kind === 'alt') { for (const li of lis) if (li.getAttributeNS(NS.xml, 'lang') === 'x-default') return li.textContent; return lis[0].textContent; }
      return Array.from(lis).map((li) => li.textContent).join('; ');
    }
  }
  return null;
}

function normFields(fields) {
  if (!fields || typeof fields !== 'object') throw new Error('Metadata fields must be given as an object, e.g. {title: "..."}.');
  const out = {};
  for (const k of Object.keys(fields)) {
    if (!(k in FIELDS)) throw new Error('Unknown metadata field "' + k + '". Use: ' + Object.keys(FIELDS).join(', ') + '.');
    let v = fields[k];
    if (v === undefined) continue;
    if (v === null || v === '') { out[k] = null; continue; }
    if (FIELDS[k].kind === 'date') {
      const d = v instanceof Date ? v : (typeof v === 'string' || typeof v === 'number') ? new Date(v) : null;
      if (!d || !Number.isFinite(d.getTime())) throw new Error('The ' + k + ' value is not a valid date.');
      if (d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) throw new Error('The ' + k + ' year must be between 1 and 9999.');
      out[k] = d;
    } else {
      if (k === 'keywords' && Array.isArray(v)) v = v.map(String).join(', ');
      if (typeof v !== 'string' && typeof v !== 'number') throw new Error('The ' + k + ' value must be text.');
      v = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
      if (v.length > 32767) throw new Error('The ' + k + ' value is too long.');
      out[k] = v === '' ? null : v;
    }
  }
  return out;
}

function write(doc, fields, opts) {
  checkDoc(doc);
  opts = opts || {};
  const {PDFName} = L();
  const f = normFields(fields);
  const res = {info: [], xmp: 'none'};
  // ---- Info
  const keys = Object.keys(f);
  if (keys.length) {
    const info = infoDict(doc, true);
    for (const k of keys) {
      const key = PDFName.of(FIELDS[k].info), v = f[k];
      if (v == null) info.delete(key);
      else if (FIELDS[k].kind === 'date') info.set(key, L().PDFString.of(pdfDate(v)));
      else info.set(key, encInfoString(v));
      res.info.push(FIELDS[k].info);
    }
  }
  // ---- XMP
  const existing = metadataStream(doc);
  if (!existing && !opts.createXmp) return res;
  let head = XPACKET_HEAD, tail = '<?xpacket end="w"?>', xdoc = null;
  if (existing) {
    const text = readXmp(doc);
    const parts = text != null ? splitPacket(text) : null;
    xdoc = parts ? parseXml(parts.body) : null;
    if (!xdoc) { res.xmp = 'unreadable'; return res; }
    if (/<\?xpacket\s+begin/.test(parts.head)) head = parts.head.replace(/\s*$/, '\n');
    else head = XPACKET_HEAD + parts.head.replace(/<\?xml[^?]*\?>\s*/, '');
    if (parts.tail) tail = parts.tail.replace(/\s+$/, '');
  } else {
    xdoc = parseXml(SKELETON);
  }
  const {descs} = ensureDescriptions(xdoc);
  // values: for a new packet use everything Info now has, else only the fields being written
  let vals = f;
  if (!existing) { const cur = read(doc); vals = {}; for (const k of Object.keys(FIELDS)) if (cur[k] != null) vals[k] = cur[k]; Object.assign(vals, f); }
  for (const [k, v] of Object.entries(vals)) {
    const F = FIELDS[k];
    const sv = v == null ? null : F.kind === 'date' ? isoDate(v) : v;
    setProp(xdoc, descs, F.ns, F.name, F.kind, sv, false);
    if (k === 'keywords') setProp(xdoc, descs, 'dc', 'subject', 'bag', sv, true); // only if dc:subject exists
  }
  setProp(xdoc, descs, 'xmp', 'MetadataDate', 'date', isoDate(new Date()), false);
  const body = new XMLSerializer().serializeToString(xdoc.documentElement);
  writeXmpStream(doc, head + body + '\n' + padding() + tail, existing);
  res.xmp = existing ? 'updated' : 'created';
  return res;
}

/* QA r1: an edited copy is no longer a verified PDF/A file (added text uses non-embedded standard fonts, encryption,
   object streams in PDF/A-1...). Remove the pdfaid identification (attributes or elements) so the file does not claim a
   conformance it may not have. Returns true when a claim was removed. */
function dropPdfA(doc) {
  checkDoc(doc); const m = metadataStream(doc); if (!m) return false;
  const t = readXmp(doc); if (!t || !/pdfaid:/.test(t)) return false;
  const out = t.replace(/\s+pdfaid:(part|conformance|amd|rev|corr)\s*=\s*("[^"]*"|'[^']*')/g, '')
    .replace(/<pdfaid:(part|conformance|amd|rev|corr)\b[^>]*\/>/g, '')
    .replace(/<pdfaid:(part|conformance|amd|rev|corr)\b[^>]*>[\s\S]*?<\/pdfaid:\1\s*>/g, '');
  if (out === t) return false;
  writeXmpStream(doc, out, m); return true;
}
PE.meta = {read, write, dropPdfA, readXmp: (doc) => { checkDoc(doc); return readXmp(doc); }};
})();
