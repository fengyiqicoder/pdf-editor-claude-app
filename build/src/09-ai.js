/* 09-ai.js — Claude: the Ask Claude panel (chat with page citations, edits through tools, one undo step per request)
   and the AI commands behind the original's controls (summary, tables, translate, form fill, PII redaction, bookmarks,
   OCR, metadata, header/footer suggestions, compare, split by chapter). */
(()=>{"use strict"; const PE = window.PE; const {S, V, T, Tf, h, $, ic, clamp, toast, uid} = PE;
let sampleP = null, limitsP = null;
async function getSample() {
  if (!sampleP) sampleP = (window.claude && window.claude.use) ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
  const s = await sampleP; return s;
}
async function limits() { const s = await getSample(); if (!s) return null; if (!limitsP) limitsP = (s.limits ? s.limits().catch(() => null) : Promise.resolve(null)); return limitsP; }
const AI = PE.AI = {busy: false, ctl: null, msgs: [], disabled: null};
/* shared copy (2026-12-03): inside a Claude window, Claude unavailable (no sample, or not_granted) means someone else's shared
   artifact => open the "Make your own copy first" dialog (data/install-prompt.js) and say how to copy. Outside Claude: old wording. */
function claudeOff(msg) { if (!(window.claude&&window.claude.use)) return msg; try { window.AppStoreCopyPrompt && window.AppStoreCopyPrompt.show(); } catch (e) {}
  return T('Claude is switched off in this shared copy. Click Share at the top right, then Create a copy. Ask Claude works in your own copy.', '这是别人分享的副本，里面的 Claude 是关着的。点右上角的「分享」，再选「创建副本」，在你自己的副本里就能用 Ask Claude。'); }
PE.claudeOff = claudeOff;
function aiErr(e) {
  const c = e && e.code;
  if (c === 'not_granted' && (window.claude&&window.claude.use)) { AI.disabled = c; return claudeOff(''); }
  if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(c)) { AI.disabled = c; return T('Claude is not available for this app (it was not allowed or is turned off for your account). Everything else keeps working.', 'Claude 在本应用中不可用（未获允许或你的账户已关闭）。其他功能照常可用。'); }
  if (c === 'rate_limited') return e.reason === 'usage_limit' ? T('You have reached your Claude usage limit. Try again later.', '你已达到 Claude 使用上限，请稍后再试。') : T('Claude is busy right now. Wait a moment and try again.', 'Claude 现在很忙，请稍等再试。');
  if (c === 'refused') return T('Claude declined this request. Try asking in a different way.', 'Claude 拒绝了这个请求。请换一种方式提问。');
  if (c === 'prompt_too_large') return T('That was too much text for one request. Ask about fewer pages.', '一次请求的文字太多。请针对更少的页面提问。');
  if (c === 'session_expired') return T('Your Claude session expired. Sign in again, then retry.', 'Claude 会话已过期，请重新登录后再试。');
  if (c === 'images_unavailable' || c === 'image_rejected') return T('Claude cannot read images here, so text recognition and attached images are not available.', '这里 Claude 无法读取图片，因此不能识别文字，也不能读附加的图片。');
  if (c === 'tools_unavailable') return T('Claude cannot make edits in this view; it can still answer questions.', '此视图中 Claude 不能编辑文档，但仍可回答问题。');
  if (c === 'empty_completion') return T('Claude returned no answer. Try a simpler request.', 'Claude 没有给出回答，请换个更简单的请求。');
  if (c === 'invalid_json') return T('Claude\'s answer was not in the expected format. Try again.', 'Claude 的回答格式不对，请重试。');
  if (c === 'cancelled') return T('Stopped.', '已停止。');
  return T('Claude could not answer (connection or service problem). Try again.', 'Claude 无法回答（连接或服务问题），请重试。');
}
PE.aiErr = aiErr;
function lang() { return PE.ZH() ? 'Simplified Chinese' : 'English'; }
// ---- document context --------------------------------------------------------------------------------
async function docContext(question, budget = 170000, pagesOnly) {
  const n = S.pages.length; const texts = [];
  for (let i = 0; i < n; i++) { texts.push(await PE.pageText(i)); if (i % 25 === 24) await PE.yieldUI(); }
  let total = texts.reduce((a, t) => a + t.length + 20, 0); let chosen = texts.map((_, i) => i);
  if (pagesOnly) chosen = pagesOnly;
  else if (total > budget) {
    const words = String(question || '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];
    const score = texts.map((t, i) => { const lt = t.toLowerCase(); let s = 0; for (const w of words) { let k = 0, c = 0; while ((k = lt.indexOf(w, k)) >= 0 && c < 50) { s++; k += w.length; c++; } } if (Math.abs(i - S.cur) <= 1) s += 3; if (i < 2) s += 1; return [i, s]; });
    score.sort((a, b) => b[1] - a[1]); chosen = []; let used = 0;
    for (const [i] of score) { const l = texts[i].length + 20; if (used + l > budget) continue; chosen.push(i); used += l; }
    chosen.sort((a, b) => a - b);
  }
  let out = ''; for (const i of chosen) { let t = texts[i]; if (out.length + t.length > budget) t = t.slice(0, Math.max(0, budget - out.length)); out += `\n<page n="${i + 1}">\n${t}\n</page>`; }
  const empty = texts.filter(t => !t.trim()).length;
  return {text: out, chosen, n, partial: chosen.length < n, empty};
}
PE.docContext = docContext;
// ---- tools Claude can call (page functions) ------------------------------------------------------------------
function makeTools(changes) {
  const pageArg = (p) => { const i = Math.round(+p) - 1; if (!(i >= 0 && i < S.pages.length)) throw new Error('page must be 1..' + S.pages.length); return i; };
  return [
    {name: 'read_pages', description: 'Returns the text of pages from..to (1-based, at most 20 pages per call). Use it to read pages that were not included in the prompt.', inputSchema: {type: 'object', properties: {from: {type: 'integer'}, to: {type: 'integer'}}, required: ['from']},
      async execute(inp) { const a = pageArg(inp.from), b = Math.min(S.pages.length - 1, Math.max(a, (inp.to ? Math.min(S.pages.length, Math.round(+inp.to) || 0) - 1 : a)), a + 19); let s = ''; for (let i = a; i <= b; i++) s += `<page n="${i + 1}">\n${(await PE.pageText(i)).slice(0, 12000)}\n</page>\n`; return s; }},
    {name: 'apply_edits', description: 'Applies edits to the open PDF. Returns what was done. ops: [{op:"add_bookmarks", items:[{title, page, children?}]} | {op:"set_metadata", title?, author?, subject?, keywords?} | {op:"fill_fields", values:{fieldName:value}} | {op:"mark_redactions", texts:[exact strings to redact]} | {op:"highlight_text", page, text} | {op:"add_note", page, text} | {op:"add_text", page, text, size?} | {op:"rotate_pages", pages:[n], degrees:90|-90|180} | {op:"delete_pages", pages:[n]} | {op:"set_header_footer", header?, footer?, pageNumbers?:bool, watermark?} | {op:"go_to_page", page}]. Pages are 1-based. All edits of one request become one undo step.',
      inputSchema: {type: 'object', properties: {ops: {type: 'array', items: {type: 'object'}}}, required: ['ops']},
      async execute(inp, ctx) { const ops = Array.isArray(inp.ops) ? inp.ops.slice(0, 200) : []; const out = []; for (const o of ops) { if (ctx && ctx.signal && ctx.signal.aborted) break; try { out.push(await applyOp(o, changes)); } catch (e) { out.push('FAILED ' + (o && o.op) + ': ' + e.message); } } return out.join('\n'); }},
    {name: 'list_form_fields', description: 'Returns the form fields of the document: name, type, current value, options.', async execute() { return JSON.stringify((await formFields()).slice(0, 300)); }}
  ];
}
async function formFields() {
  const out = []; const seen = new Set();
  for (const src of S.sources) { let fo = null; try { fo = await src.pdf.getFieldObjects(); } catch (e) {} if (!fo) continue;
    for (const name in fo) { if (seen.has(name)) continue; const w = fo[name].find(x => x.type) || fo[name][0]; if (!w || !w.type || w.type === 'button' && !w.exportValues) continue; seen.add(name);
      out.push({name, type: w.type, value: Object.prototype.hasOwnProperty.call(S.fields, name) ? S.fields[name] : w.value, options: (w.items || []).map(x => x.exportValue || x.displayValue).slice(0, 50), exportValues: fo[name].map(x => x.exportValues).filter(Boolean)}); } }
  for (const p of S.pages) for (const o of p.objs) if (o.t === 'field' && !seen.has(o.name)) out.push({name: o.name, type: o.ftype, value: S.fields[o.name] || '', options: o.options});
  return out;
}
PE.formFields = formFields;
async function findInDoc(text, opts = {}) {
  // exact glyph boxes through the content-stream interpreter; falls back to the OCR layer
  const out = [];
  for (let pi = 0; pi < S.pages.length; pi++) {
    if (opts.pages && !opts.pages.includes(pi)) continue;
    const rec = S.pages[pi]; if (rec.blank) continue; const src = PE.srcById(rec.s);
    try { const d = await PE.libDocFor(src); const g = rec._g || (rec._g = null); void g; const hits = await PE.cs.findText(d, rec.i, text, {caseSensitive: !!opts.caseSensitive, wholeWord: !!opts.wholeWord, regex: !!opts.regex}); for (const hh of hits) out.push({pi, rects: hh.rects, text: hh.text}); }
    catch (e) { if (opts.regex && /regular|regex|Invalid/i.test(e.message)) throw e; }
    if (rec.ocr && rec.ocr.lines && !opts.regex) for (const ln of rec.ocr.lines) if (ln.text.toLowerCase().includes(String(text).toLowerCase())) out.push({pi, rects: [ln.rect], text: ln.text, ocr: true});
    if (pi % 10 === 9) await PE.yieldUI();
  }
  return out;
}
PE.findInDoc = findInDoc;
async function applyOp(o, changes) {
  if (!o || typeof o !== 'object') throw new Error('not an object');
  const pg = (p) => { const i = Math.round(+p) - 1; if (!(i >= 0 && i < S.pages.length)) throw new Error('no page ' + p); return i; };
  switch (o.op) {
    case 'add_bookmarks': { const conv = (items, d) => (Array.isArray(items) ? items : []).slice(0, 500).map(it => ({title: String(it.title || '').slice(0, 200), pageIndex: pg(it.page), children: d < 6 ? conv(it.children, d + 1) : []})); S.outline = conv(o.items, 0); changes.push(Tf(T('Bookmarks: {n} top-level items', '书签：{n} 个顶级项'), {n: S.outline.length})); return 'bookmarks set: ' + S.outline.length; }
    case 'set_metadata': { const m = Object.assign({}, S.meta || {}); for (const k of ['title', 'author', 'subject', 'keywords']) if (typeof o[k] === 'string') m[k] = o[k].slice(0, 500); S.meta = m; changes.push(T('Metadata updated', '已更新元数据')); return 'metadata set'; }
    case 'fill_fields': { const fields = await formFields(); const names = new Set(fields.map(f => f.name)); let n = 0; const bad = []; for (const k in (o.values || {})) { if (!names.has(k)) { bad.push(k); continue; } const v = o.values[k]; S.fields[k] = typeof v === 'boolean' || Array.isArray(v) ? v : String(v); n++; } changes.push(Tf(T('Filled {n} form fields', '填写了 {n} 个表单域'), {n})); return `filled ${n}` + (bad.length ? `; unknown fields: ${bad.join(', ')}` : ''); }
    case 'mark_redactions': { let n = 0; const miss = []; for (const t of (o.texts || []).slice(0, 100)) { const s = String(t || '').trim(); if (s.length < 2) continue; const hits = await findInDoc(s); if (!hits.length) miss.push(s); for (const hh of hits) for (const r of hh.rects) { S.pages[hh.pi].objs.push({id: uid(), t: 'redact', rect: pad(r, 0.5)}); n++; } } changes.push(Tf(T('Marked {n} areas for redaction', '标记了 {n} 处密文'), {n})); return `marked ${n}` + (miss.length ? `; not found: ${miss.join(' | ')}` : ''); }
    case 'highlight_text': { const i = pg(o.page); const hits = await findInDoc(String(o.text || ''), {pages: [i]}); for (const hh of hits) S.pages[i].objs.push({id: uid(), t: 'hl', quads: hh.rects.map(r => [r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]), color: '#ffe14d', opacity: 40}); changes.push(Tf(T('Highlighted {n} places on page {p}', '在第 {p} 页高亮了 {n} 处'), {n: hits.length, p: i + 1})); return 'highlighted ' + hits.length; }
    case 'add_note': { const i = pg(o.page); const g = PE.geomFor(S.pages[i], 1); const u = g.v2u(g.w - 40, 30 + 26 * S.pages[i].objs.filter(x => x.t === 'note').length); S.pages[i].objs.push({id: uid(), t: 'note', at: u, text: String(o.text || '').slice(0, 5000), color: '#ffd84d'}); changes.push(Tf(T('Comment added on page {p}', '在第 {p} 页添加了注释'), {p: i + 1})); return 'note added'; }
    case 'add_text': { const i = pg(o.page); const rec = S.pages[i]; const g = PE.geomFor(rec, 1); const size = clamp(+o.size || 12, 6, 72); const ob = {id: uid(), t: 'text', r: PE.pageGeom(rec).rot, text: String(o.text || '').slice(0, 5000), font: 'sans', size, color: '#1f3fbf', lh: 1.3, opacity: 100}; ob.rect = PE.viewToRect(g, 40, 40, Math.min(g.w - 80, 400), size * 1.3); PE.fitTextBox(g, ob); rec.objs.push(ob); changes.push(Tf(T('Text added on page {p}', '在第 {p} 页添加了文字'), {p: i + 1})); return 'text added'; }
    case 'rotate_pages': { const d = [90, -90, 180, 270].includes(+o.degrees) ? +o.degrees : 90; const ps = (o.pages || []).map(pg); for (const i of ps) { const g = PE.pageGeom(S.pages[i]); S.pages[i].rot = ((g.rot + d) % 360 + 360) % 360; } changes.push(Tf(T('Rotated {n} pages', '旋转了 {n} 页'), {n: ps.length})); return 'rotated ' + ps.length; }
    case 'delete_pages': { const ps = new Set((o.pages || []).map(pg)); if (ps.size >= S.pages.length) throw new Error('cannot delete every page'); S.pages = S.pages.filter((_, i) => !ps.has(i)); S.cur = Math.min(S.cur, S.pages.length - 1); changes.push(Tf(T('Deleted {n} pages', '删除了 {n} 页'), {n: ps.size})); return 'deleted ' + ps.size; }
    case 'set_header_footer': { const d = Object.assign({}, S.decor || {}); if (o.header) d.header = Object.assign({size: 9, color: '#333333', margin: 28}, typeof o.header === 'string' ? {center: o.header} : o.header); if (o.footer) d.footer = Object.assign({size: 9, color: '#333333', margin: 28}, typeof o.footer === 'string' ? {center: o.footer} : o.footer); if (o.pageNumbers) d.pageNumbers = {text: '{n} / {total}', pos: 'bc', size: 10, color: '#111111', startAt: 1, margin: 28}; if (o.watermark) d.watermark = {text: String(o.watermark).slice(0, 60), size: 64, angle: 45, opacity: 15, color: '#ff2d2d'}; S.decor = d; changes.push(T('Header, footer or watermark set', '已设置页眉、页脚或水印')); return 'decorations set'; }
    case 'go_to_page': { const i = pg(o.page); setTimeout(() => PE.scrollToPage(i), 50); return 'ok'; }
    default: throw new Error('unknown op ' + o.op);
  }
}
const pad = (r, p) => [r[0] - p, r[1] - p, r[2] + p, r[3] + p];
// ---- the panel -----------------------------------------------------------------------------------------------
function panelOpen() { return !$('#ai').hidden; }
PE.toggleClaude = (force) => {
  const el = $('#ai'); if (!S.pages.length) { toast(T('Open a PDF first, then ask Claude about it.', '请先打开 PDF，再向 Claude 提问。')); return; }
  const open = force == null ? el.hidden : force; el.hidden = !open;
  if (open) { if (!el.firstChild) buildPanel(); setTimeout(() => $('#aiin')?.focus(), 0); }
  $('#btnClaude')?.setAttribute('aria-pressed', String(open));
};
function buildPanel() {
  const el = $('#ai'); el.textContent = '';
  const chips = [[T('Summarize', '总结'), () => summarize()], [T('Extract tables to CSV', '提取表格为 CSV'), () => extractTables()], [T('Translate this page', '翻译本页'), () => translatePage()], [T('Fill the form from my details', '用我的信息填写表单'), () => fillForm()],
    [T('Find personal data to redact', '查找要删除的个人信息'), () => suggestRedactions()], [T('Bookmarks from headings', '根据标题生成书签'), () => bookmarks()], [T('Recognize text (OCR)', '识别文字（OCR）'), () => ocrDialog()], [T('Suggest a title and file name', '建议标题和文件名'), () => suggestName()]];
  const msgs = h('div', {id: 'aimsgs', role: 'log', 'aria-live': 'polite'});
  const inp = h('textarea', {id: 'aiin', placeholder: T('Ask about this PDF, or tell Claude what to change…', '询问这份 PDF，或告诉 Claude 要改什么…'), 'aria-label': T('Message to Claude', '给 Claude 的消息'), rows: 2});
  const send = h('button', {class: 'btn primary', id: 'aisend', 'aria-label': T('Send', '发送'), title: T('Send', '发送'), html: ic('send')});
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!AI.busy) send.click(); } });
  send.addEventListener('click', () => { if (AI.busy) { if (AI.ctl) AI.ctl.abort(); return; } const q = inp.value.trim(); if (!q && !(PE.ASKATT && PE.ASKATT.count())) return; inp.value = ''; chat(q); });
  el.append(h('div', {class: 'aihead'}, h('span', {html: ic('claude')}), h('span', {class: 'cap'}, T('Ask Claude', '问 Claude')), h('button', {class: 'ib', title: T('New conversation', '新对话'), 'aria-label': T('New conversation', '新对话'), html: ic('plus'), onclick: () => { if (AI.busy) return; AI.msgs = []; msgs.textContent = ''; intro(); }}),
    h('button', {class: 'ib', title: T('Close', '关闭'), 'aria-label': T('Close', '关闭'), html: ic('x'), onclick: () => PE.toggleClaude(false)})), msgs, h('div', {class: 'chips'}, chips.map(([l, fn]) => h('button', {class: 'chip', onclick: () => { if (!AI.busy) fn(); }}, l))), h('div', {id: 'aiform'}, inp, send));
  intro();
  if (PE.mountAskAttach) PE.mountAskAttach(el, inp, send);
}
function intro() { addMsg('bot', T('I can answer questions about this PDF with page references (click a reference to jump there), and make changes: bookmarks, form filling, redaction marks, highlights, comments, metadata, page rotation. Every change I make is one undo step.', '我可以回答关于这份 PDF 的问题并给出页码引用（点击引用即可跳转），也可以修改文档：书签、填写表单、标记密文、高亮、注释、元数据、旋转页面。我做的每次修改都是一个撤销步骤。')); }
function addMsg(kind, text) {
  const box = $('#aimsgs'); if (!box) return null;
  const m = h('div', {class: 'msg' + (kind === 'me' ? ' me' : kind === 'err' ? ' err' : ''), 'data-no-i18n': kind === 'me' || kind === 'bot-ai' ? '' : null});
  setMsgText(m, text || ''); box.append(m); box.scrollTop = box.scrollHeight; return m;
}
function setMsgText(m, text) {
  // render [p. N] / [p. N: "quote"] citations as buttons; everything else as text
  const body = m.querySelector('.bd') || m.appendChild(h('div', {class: 'bd'})); body.textContent = '';
  const re = /\[(?:p\.?|page|第)\s*(\d+)\s*(?:页)?(?:\s*[:：]\s*[“"「]([^”"」\]]{1,200})[”"」])?\]/gi; let last = 0, mm;
  while ((mm = re.exec(text))) { body.append(text.slice(last, mm.index)); const n = +mm[1], q = mm[2]; const b = h('button', {class: 'cite', title: q ? '"' + q + '"' : Tf(T('Go to page {n}', '跳转到第 {n} 页'), {n})}, 'p.' + n); b.onclick = () => cite(n, q); body.append(b); last = re.lastIndex; }
  body.append(text.slice(last));
}
async function cite(n, quote) {
  const pi = n - 1; if (pi < 0 || pi >= S.pages.length) { toast(Tf(T('Page {n} is not in this document.', '本文档没有第 {n} 页。'), {n})); return; }
  PE.scrollToPage(pi);
  if (quote) { await PE.runSearch(quote.slice(0, 80)); const sr = V.search; if (sr && sr.hits.length) { const k = sr.hits.findIndex(x => x.pi === pi); if (k >= 0) { sr.idx = k - 1; PE.nextHit(1); } } PE.onSearch && PE.onSearch(); }
}
PE.cite = cite;
function setBusy(b) { AI.busy = b; const s = $('#aisend'); if (s) { s.innerHTML = ic(b ? 'stop' : 'send'); s.title = b ? T('Stop', '停止') : T('Send', '发送'); s.setAttribute('aria-label', s.title); s.classList.toggle('danger', b); } }
/* run one Claude request: returns {text} or null on error (message shown) */
async function run(prompt, o = {}) {
  const sample = await getSample();
  const release = () => { if (AI.preparing) { AI.preparing = false; setBusy(false); } };
  if (!sample) { release(); addMsg('err', claudeOff(T('Claude is not available here. Open this app inside Claude to use these features; everything else works without it.', '这里无法使用 Claude。请在 Claude 中打开本应用以使用这些功能；其他功能不受影响。'))); return null; }
  if (AI.disabled) { release(); addMsg('err', aiErr({code: AI.disabled})); return null; }
  if (AI.busy && !AI.preparing) return null;
  AI.preparing = false; setBusy(true); AI.ctl = new AbortController(); const m = o.msg || addMsg('bot-ai', T('Thinking…', '思考中…'));
  try {
    const opts = {signal: AI.ctl.signal, modelTier: o.tier || 'default', cache: false};
    if (o.stream !== false) opts.onText = ({text}) => { setMsgText(m, text); const b = $('#aimsgs'); if (b) b.scrollTop = b.scrollHeight; };
    if (o.tools) opts.tools = o.tools; if (o.images) opts.images = o.images;
    const r = o.json ? await sample.json(prompt, opts) : await sample(prompt, opts);
    if (o.json) { if (!o.keepMsg) m.remove(); return {json: r}; }
    setMsgText(m, r.text + (r.truncated ? '\n\n' + T('(The answer was cut short. Ask for less to get the rest.)', '（回答被截断了。请缩小问题范围以获得其余部分。）') : ''));
    return {text: r.text, msg: m};
  } catch (e) {
    if (e && e.code === 'cancelled') { if (e.text) setMsgText(m, e.text + '\n\n' + T('(stopped)', '（已停止）')); else m.remove(); addMsg('bot', T('Stopped.', '已停止。')); return null; }
    if (e && e.code === 'refused') { m.remove(); } else if (e && e.text) setMsgText(m, e.text + '\n\n' + T('(interrupted)', '（已中断）')); else m.remove();
    if (e && e.code === 'images_unavailable' && PE.ASKATT) PE.ASKATT.imagesUnavailable();
    addMsg('err', aiErr(e)); return null;
  } finally { setBusy(false); AI.ctl = null; }
}
PE.aiRun = run;
PE.aiGetSample = getSample;
/* one undo step for whatever a request changed */
function withOneUndo(label, changes) {
  if (!changes.length) return false;
  PE.commit('Claude: ' + label); PE.refreshPages(); PE.renderLeft();
  return true;
}
// ---- chat ---------------------------------------------------------------------------------------------------------
async function chat(q) {
  if (AI.busy) return;
  // attachments (11-ask-attach.js): reference text before the question, images through sample's images option
  const AA = !!(PE.ASKATT && PE.ASKATT.count()); if (!q && !AA) return;
  if (AA && PE.ASKATT.busy()) { PE.ASKATT.note(PE.ASKATT.T('waitRead')); return; }
  const AT = PE.ASKATT ? PE.ASKATT.take() : null; if (PE.ASKATT && !AT) PE.ASKATT.clear(); if (!q) { if (!AT) return; q = AT.question; }
  const meEl = addMsg('me', q); if (AT && meEl) meEl.prepend(PE.ASKATT.sentChips(AT.names)); AI.preparing = true; setBusy(true);
  // earlier attachments stay in the conversation while they fit the 150 KiB budget with the new ones (newest first)
  const u8 = (x) => new TextEncoder().encode(x).length; const OK = new Set(); { let left = 153600 - (AT ? AT.bytes : 0); for (const m of AI.msgs.slice(-6).reverse()) { if (!m.att) continue; const b = u8(m.att); if (b <= left) { OK.add(m); left -= b; } } }
  const attUsed = (AT ? AT.bytes : 0) + [...OK].reduce((a, m) => a + u8(m.att), 0);
  let ctx; try { ctx = await docContext(q, attUsed ? Math.max(20000, 170000 - attUsed) : 170000); } catch (e) { AI.preparing = false; setBusy(false); addMsg('err', PE.errMsg(e)); return; }
  const lim = await limits(); const canTools = !!(lim && lim.tools);
  const fields = await formFields();
  const hist = AI.msgs.slice(-6).map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${OK.has(m) ? m.att + '\n' : m.files ? '[Files attached earlier (' + m.files.map(f => f.name).join(', ') + ') are no longer included.]\n' : ''}${m.content}`).join('\n');
  const prompt = `You are the assistant inside a PDF editor. The user has this PDF open: "${S.doc.name}", ${ctx.n} pages, current page ${S.cur + 1}.${ctx.partial ? ` Only pages ${ctx.chosen.map(i => i + 1).join(', ')} are included below (the document is long)${canTools ? '; use read_pages for others' : ''}.` : ''}${ctx.empty ? ` ${ctx.empty} pages have no text (scans; the user can run OCR).` : ''}
${fields.length ? `Form fields: ${JSON.stringify(fields.slice(0, 80))}\n` : ''}Document text:
<document>${ctx.text}
</document>
${hist ? 'Conversation so far:\n' + hist + '\n' : ''}${AT ? AT.block + '\n' : ''}User: ${q}

Rules: Answer in ${lang()} unless the user writes in another language. Cite the page of every fact as [p. N], and when you quote exact words use [p. N: "exact words from the page"] (the quote must be copied exactly, at most 12 words). Be concise. ${canTools ? 'If the user asks you to change the document, call apply_edits with the edits, then say in one or two sentences what you changed. Never claim a change you did not make.' : 'If the user asks you to change the document, end your answer with a fenced block ```ops\n[...]\n``` containing a JSON array of edits in this format: ' + makeTools([])[1].description + ' Never claim a change you did not make.'}`;
  const changes = [];
  const r = await run(prompt, {tools: canTools ? makeTools(changes) : undefined, images: AT && AT.images.length ? AT.images : undefined});
  if (!r) { if (changes.length) withOneUndo(q.slice(0, 40), changes); return; }
  let text = r.text;
  if (!canTools) { const m = /```ops\s*([\s\S]*?)```/.exec(text); if (m) { let ops = null; try { ops = JSON.parse(m[1]); } catch (e) {} text = text.replace(m[0], '').trim(); setMsgText(r.msg, text);
      if (Array.isArray(ops)) { const res = []; for (const o of ops.slice(0, 200)) { try { res.push(await applyOp(o, changes)); } catch (e) { res.push('FAILED: ' + e.message); } } if (res.some(x => /^FAILED/.test(x))) addMsg('err', T('Some edits could not be applied: ', '部分修改无法应用：') + res.filter(x => /^FAILED/.test(x)).join('; ')); } } }
  AI.msgs.push({role: 'user', content: q.slice(0, 2000), att: AT ? AT.block : undefined, files: AT ? AT.names : undefined}, {role: 'assistant', content: text.slice(0, 4000)});
  if (changes.length) { withOneUndo(q.slice(0, 40), changes); const c = h('div', {class: 'chg'}, '✓ ' + changes.join(' · ') + ' ', h('button', {class: 'link', onclick: () => { PE.undo(); PE.refreshPages(); toast(T('Undone.', '已撤销。')); }}, T('Undo', '撤销'))); r.msg.append(c); }
}
PE.aiAsk = (q) => { PE.toggleClaude(true); setTimeout(() => chat(q), 0); };
// ---- summarize ------------------------------------------------------------------------------------------------------
async function summarize() {
  addMsg('me', T('Summarize this document', '总结这份文档'));
  const ctx = await docContext('', 170000);
  await run(`Summarize this PDF ("${S.doc.name}", ${ctx.n} pages) in ${lang()}: a 2-3 sentence overview, then the key points as a short list. Cite pages as [p. N] after each point.${ctx.partial ? ' (Only part of the document fits; say which pages you read.)' : ''}\n<document>${ctx.text}\n</document>`);
}
// ---- tables -> CSV ----------------------------------------------------------------------------------------------------
async function extractTables() {
  addMsg('me', T('Extract the tables to CSV', '把表格提取为 CSV'));
  const ctx = await docContext('table', 150000);
  const r = await run(`Find every table in this PDF and return it as JSON: {"tables":[{"title":"short title","page":N,"rows":[["cell",...],...]}]}. Keep cell text exactly as in the document, one row per table row, header row first. Return {"tables":[]} if there are none.\n<document>${ctx.text}\n</document>`, {json: true});
  if (!r) return;
  const tables = (r.json && Array.isArray(r.json.tables) ? r.json.tables : []).filter(t => Array.isArray(t.rows) && t.rows.length).slice(0, 50);
  if (!tables.length) { addMsg('bot', T('I did not find any tables in the text of this document.', '我在这份文档的文字中没有找到表格。')); return; }
  const csv = (rows) => rows.map(r2 => (Array.isArray(r2) ? r2 : [r2]).map(c => { const s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  const m = addMsg('bot', Tf(T('Found {n} tables:', '找到 {n} 个表格：'), {n: tables.length}));
  for (const [k, t] of tables.entries()) {
    const tb = h('table', {class: 'prevtbl'}); for (const row of t.rows.slice(0, 6)) tb.append(h('tr', null, (Array.isArray(row) ? row : [row]).slice(0, 8).map(c => h('td', {'data-no-i18n': ''}, String(c == null ? '' : c).slice(0, 40)))));
    m.append(h('div', {style: {marginTop: '8px'}}, h('b', {'data-no-i18n': ''}, (t.title || 'Table ' + (k + 1))), ' ', h('button', {class: 'cite', onclick: () => cite(+t.page || 1)}, 'p.' + (+t.page || '?')), tb,
      h('div', {class: 'acts'}, h('button', {class: 'btn', onclick: () => PE.saveFile(PE.safeName((t.title || 'table-' + (k + 1))) + '.csv', '﻿' + csv(t.rows), 'text/csv;charset=utf-8').catch(PE.reportError)}, T('Download CSV', '下载 CSV')))));
  }
  if (tables.length > 1) m.append(h('div', {class: 'acts'}, h('button', {class: 'btn primary', onclick: async () => { const z = new JSZip(); tables.forEach((t, k) => z.file(PE.safeName(t.title || 'table-' + (k + 1)) + '-' + (k + 1) + '.csv', '﻿' + csv(t.rows))); await PE.saveFile(PE.safeName(S.doc.name) + '-tables.zip', await z.generateAsync({type: 'uint8array'}), 'application/zip').catch(PE.reportError); }}, T('Download all (ZIP)', '全部下载（ZIP）'))));
}
// ---- translate a page -------------------------------------------------------------------------------------------------
async function translatePage() {
  const pi = S.cur; const txt = await PE.pageText(pi);
  if (!txt.trim()) { addMsg('bot', T('This page has no text. Run text recognition (OCR) first.', '本页没有文字。请先识别文字（OCR）。')); return; }
  const target = PE.ZH() ? '简体中文' : 'English';
  const inp = h('input', {class: 'f', value: target, 'aria-label': T('Translate into', '翻译成')});
  PE.dialog({title: T('Translate this page', '翻译本页'), enterKey: 'go', body: h('div', null, h('label', {style: {display: 'block', fontWeight: 600}}, T('Translate into', '翻译成'), inp)), buttons: [{label: T('Cancel', '取消')}, {label: T('Translate', '翻译'), key: 'go', primary: true, run: async () => {
    const lang2 = inp.value.trim() || target; addMsg('me', Tf(T('Translate page {n} into {l}', '把第 {n} 页翻译成{l}'), {n: pi + 1, l: lang2}));
    const r = await run(`Translate the text of page ${pi + 1} into ${lang2}. Keep paragraphs and list structure; output only the translation.\n<page>${txt.slice(0, 60000)}</page>`);
    if (!r) return;
    r.msg.append(h('div', {class: 'acts'}, h('button', {class: 'btn', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(r.text).then(() => toast(T('Copied.', '已复制。'))).catch(() => toast(T('Copy is not allowed here; select the text instead.', '此处不允许复制，请直接选择文字。'), {err: true})); }}, T('Copy', '复制')),
      h('button', {class: 'btn primary', onclick: async () => { try { const bytes = await PE.convertTo.fromText(r.text, {pageSize: [PE.geomFor(S.pages[pi], 1).w, PE.geomFor(S.pages[pi], 1).h], title: 'Translation'}); const src = await PE.addSource(bytes, Tf(T('Translation of page {n}', '第 {n} 页译文'), {n: pi + 1}) + '.pdf'); const recs = []; for (let i = 0; i < src.n; i++) recs.push(PE.newPageRec(src.id, i, null)); S.pages.splice(pi + 1, 0, ...recs); PE.commit('Claude: ' + T('Insert translation', '插入译文')); PE.refreshPages(); PE.scrollToPage(pi + 1); toast(T('Translation added after the page. Undo removes it.', '译文已添加到该页之后，撤销即可移除。')); } catch (e) { PE.reportError(e); } }}, Tf(T('Add as a page after page {n}', '作为新页面添加到第 {n} 页后'), {n: pi + 1}))));
  }}]});
}
// ---- fill a form from pasted details ------------------------------------------------------------------------------------
async function fillForm() {
  const fields = await formFields();
  if (!fields.length) { addMsg('bot', T('This document has no fillable form fields. You can add fields with the Form field tool.', '本文档没有可填写的表单域。可以用表单域工具添加。')); return; }
  const ta = h('textarea', {class: 'f', style: {minHeight: '160px'}, placeholder: T('Paste your details here, e.g. name, address, email…', '在这里粘贴你的信息，例如姓名、地址、邮箱…'), 'aria-label': T('Your details', '你的信息'), 'data-no-i18n': ''});
  PE.dialog({title: T('Fill the form from my details', '用我的信息填写表单'), body: h('div', null, h('p', {class: 'note', style: {marginTop: 0}}, Tf(T('{n} fields. Claude proposes values; you review them before anything is filled.', '共 {n} 个表单域。Claude 给出建议值，你确认后才会填写。'), {n: fields.length})), ta),
    buttons: [{label: T('Cancel', '取消')}, {label: T('Propose values', '给出建议值'), primary: true, run: async () => {
      const details = ta.value.trim(); if (!details) return false;
      PE.toggleClaude(true); addMsg('me', T('Fill the form from my details', '用我的信息填写表单'));
      const r = await run(`Fill this PDF form from the user's details. Fields (name, type, options): ${JSON.stringify(fields.map(f => ({name: f.name, type: f.type, options: f.options, exportValues: f.exportValues})).slice(0, 200))}
User's details:
<details>${details.slice(0, 20000)}</details>
Return JSON {"values":{"<field name>": value}} with only the fields you can fill from the details. Checkbox: true/false. Radio/dropdown: one of the options exactly. Do not invent data.`, {json: true});
      if (!r) return;
      const vals = r.json && r.json.values && typeof r.json.values === 'object' ? r.json.values : {}; const names = new Set(fields.map(f => f.name));
      const rows = Object.keys(vals).filter(k => names.has(k)).slice(0, 300);
      if (!rows.length) { addMsg('bot', T('I could not match your details to any field.', '我无法把你的信息对应到任何表单域。')); return; }
      const m = addMsg('bot', T('Proposed values (untick any you do not want):', '建议的填写值（取消勾选不需要的）：'));
      const tb = h('table', {class: 'prevtbl'}); const keep = {};
      for (const k of rows) { const c = h('input', {type: 'checkbox', checked: true}); keep[k] = c; tb.append(h('tr', null, h('td', null, c), h('td', {'data-no-i18n': ''}, k), h('td', {'data-no-i18n': ''}, String(vals[k])))); }
      m.append(tb, h('div', {class: 'acts'}, h('button', {class: 'btn primary', onclick: (e) => { const changes = []; let n = 0; for (const k of rows) if (keep[k].checked) { const v = vals[k]; S.fields[k] = typeof v === 'boolean' || Array.isArray(v) ? v : String(v); n++; } if (n) { changes.push(Tf(T('Filled {n} form fields', '填写了 {n} 个表单域'), {n})); withOneUndo(T('Fill form', '填写表单'), changes); for (const pv of V.views) if (pv) PE.drawFormsAgain(pv); m.append(h('div', {class: 'chg'}, '✓ ' + changes[0])); } e.target.disabled = true; }}, T('Apply', '应用'))));
    }}]});
}
// ---- PII finder -------------------------------------------------------------------------------------------------------------
async function suggestRedactions() {
  addMsg('me', T('Find personal data to redact', '查找要删除的个人信息'));
  const ctx = await docContext('', 150000);
  const r = await run(`Find personal or sensitive data in this PDF that someone may want to redact before sharing: names of people, email addresses, phone numbers, postal addresses, ID/passport/tax numbers, bank/IBAN/card numbers, dates of birth, signatures text. Return JSON {"items":[{"text":"exact text as it appears","kind":"email|phone|name|address|id|account|date|other","page":N}]}. Copy the text exactly so it can be found; one item per distinct string; at most 200.\n<document>${ctx.text}\n</document>`, {json: true});
  if (!r) return;
  const items = (r.json && Array.isArray(r.json.items) ? r.json.items : []).filter(x => x && typeof x.text === 'string' && x.text.trim().length >= 2).slice(0, 200);
  if (!items.length) { addMsg('bot', T('I found no personal data in the text.', '我在文字中没有找到个人信息。')); return; }
  const m = addMsg('bot', T('Possible personal data (untick what should stay). Nothing is removed until you apply and export:', '可能的个人信息（取消勾选要保留的）。在你应用并导出之前不会删除任何内容：'));
  const tb = h('table', {class: 'prevtbl'}); const keep = [];
  for (const it of items) { const c = h('input', {type: 'checkbox', checked: true}); keep.push(c); tb.append(h('tr', null, h('td', null, c), h('td', {'data-no-i18n': ''}, it.text.slice(0, 80)), h('td', null, it.kind || ''), h('td', null, h('button', {class: 'cite', onclick: () => cite(+it.page || 1, it.text)}, 'p.' + (+it.page || '?'))))); }
  m.append(tb, h('div', {class: 'acts'}, h('button', {class: 'btn primary', onclick: async (e) => { e.target.disabled = true; const changes = []; const texts = items.filter((_, k) => keep[k].checked).map(x => x.text); const res = await applyOp({op: 'mark_redactions', texts}, changes); withOneUndo(T('Mark redactions', '标记密文'), changes); m.append(h('div', {class: 'chg'}, '✓ ' + changes.join(' · ') + (/not found/.test(res) ? ' · ' + T('some were not found on the pages', '部分内容未在页面中找到') : ''))); PE.setTool('redact'); }}, T('Mark for redaction', '标记为密文'))));
}
// ---- bookmarks from headings ------------------------------------------------------------------------------------------------
async function bookmarks() {
  addMsg('me', T('Make bookmarks from the headings', '根据标题生成书签'));
  // candidate headings: lines whose font is larger than the body text
  const cands = []; let sizes = [];
  for (let i = 0; i < S.pages.length && cands.length < 3000; i++) {
    const rec = S.pages[i]; if (rec.blank) continue; const src = PE.srcById(rec.s); let tc; try { tc = await PE.getText(src, rec.i); } catch (e) { continue; }
    for (const it of tc.items) { if (!it.str || !it.str.trim() || !it.transform) continue; const s = Math.round(Math.hypot(it.transform[2], it.transform[3]) * 10) / 10; sizes.push(s); it._s = s; }
    for (const it of tc.items) if (it._s && it.str.trim().length > 1) cands.push({p: i + 1, s: it._s, t: it.str.trim().slice(0, 120), bold: /bold/i.test(it.fontName + (tc.styles[it.fontName] || {}).fontFamily)});
    if (i % 20 === 19) await PE.yieldUI();
  }
  sizes.sort((a, b) => a - b); const body = sizes[Math.floor(sizes.length / 2)] || 10;
  const heads = cands.filter(c => c.s > body * 1.12 || (c.bold && c.t.length < 80)).slice(0, 1500);
  if (!heads.length) { addMsg('bot', T('I could not find headings (text larger or bolder than the body). Ask me in your own words what the bookmarks should be.', '我没找到标题（比正文更大或更粗的文字）。请用你的话告诉我书签应该是什么。')); return; }
  const r = await run(`Build a bookmark outline for this PDF from these heading candidates (page, font size, bold, text). Body text size is ${body}. Merge headings split over several lines, drop running headers/footers and noise, nest by size (at most 3 levels). Return JSON {"bookmarks":[{"title":"…","page":N,"children":[…]}]}.\n${JSON.stringify(heads.map(c => [c.p, c.s, c.bold ? 1 : 0, c.t]))}`, {json: true});
  if (!r) return;
  const items = r.json && Array.isArray(r.json.bookmarks) ? r.json.bookmarks : [];
  if (!items.length) { addMsg('bot', T('No bookmarks were proposed.', '没有生成书签。')); return; }
  const m = addMsg('bot', T('Proposed bookmarks:', '建议的书签：'));
  const list = h('div', {style: {whiteSpace: 'normal'}}); const walk = (its, d) => { for (const it of (its || []).slice(0, 300)) { list.append(h('div', {style: {paddingLeft: d * 14 + 'px'}}, h('span', {'data-no-i18n': ''}, String(it.title || '').slice(0, 120)), ' ', h('button', {class: 'cite', onclick: () => cite(+it.page || 1)}, 'p.' + it.page))); if (d < 3) walk(it.children, d + 1); } }; walk(items, 0);
  m.append(list, h('div', {class: 'acts'}, h('button', {class: 'btn primary', onclick: async (e) => { e.target.disabled = true; const changes = []; try { await applyOp({op: 'add_bookmarks', items}, changes); withOneUndo(T('Bookmarks', '书签'), changes); PE.leftTab = 'outline'; PE.renderLeft(); m.append(h('div', {class: 'chg'}, '✓ ' + changes.join(' · '))); } catch (x) { addMsg('err', x.message); } }}, T('Apply bookmarks', '应用书签'))));
}
// ---- OCR (Claude reads the page images; we place an invisible text layer under the image) ------------------------------------
function ocrDialog() {
  const n = S.pages.length; const textless = [];
  (async () => {
    for (let i = 0; i < n; i++) { const t = await PE.pageText(i); if (!t.trim()) textless.push(i); }
    const st = {which: textless.includes(S.cur) || !textless.length ? 'current' : 'textless'};
    const seg = h('div', {class: 'seg'}); const draw = () => { seg.textContent = ''; for (const [v, l] of [['current', Tf(T('This page ({n})', '本页（{n}）'), {n: S.cur + 1})], ['textless', Tf(T('All pages without text ({n})', '所有无文字页面（{n}）'), {n: textless.length})]]) seg.append(h('button', {class: st.which === v ? 'on' : '', disabled: v === 'textless' && !textless.length ? true : null, onclick: () => { st.which = v; draw(); }}, l)); }; draw();
    PE.dialog({title: T('Recognize text (OCR)', '识别文字（OCR）'), body: h('div', null, h('p', {class: 'note', style: {marginTop: 0}}, T('Claude reads the page images and the app places the recognised text as an invisible, selectable and searchable layer under the scan. The page images are sent to Claude.', 'Claude 读取页面图片，应用把识别出的文字作为不可见、可选择、可搜索的文字层放在扫描图下面。页面图片会发送给 Claude。')), seg),
      buttons: [{label: T('Cancel', '取消')}, {label: T('Recognize', '识别'), primary: true, run: () => { PE.toggleClaude(true); ocrPages(st.which === 'current' ? [S.cur] : textless); }}]});
  })();
}
async function pageJpeg(pi, maxPx = 1800) {
  const rec = S.pages[pi]; const g = PE.geomFor(rec, 1); const sc = Math.min(maxPx / Math.max(g.w, g.h), 3);
  const gg = PE.geomFor(rec, sc); const c = document.createElement('canvas'); c.width = Math.ceil(gg.w); c.height = Math.ceil(gg.h); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  if (!rec.blank) { const page = await PE.getPage(PE.srcById(rec.s), rec.i); await page.render({canvasContext: x, viewport: PE.makeViewport(rec, sc), transform: [1, 0, 0, 1, -gg.ox, -gg.oy]}).promise; }
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85)); return {blob, gg};
}
async function ocrPages(list) {
  if (!list.length) return;
  const lim = await limits(); if (lim && !lim.images) { addMsg('err', aiErr({code: 'images_unavailable'})); return; }
  addMsg('me', Tf(T('Recognize text on {n} pages', '识别 {n} 页的文字'), {n: list.length}));
  const changes = []; let done = 0;
  for (const pi of list) {
    if (AI.disabled) break;
    const {blob, gg} = await pageJpeg(pi);
    const m = addMsg('bot', Tf(T('Reading page {n}…', '正在读取第 {n} 页…'), {n: pi + 1}));
    const r = await run(`This image is page ${pi + 1} of a scanned document. Transcribe every line of text exactly (any language), in reading order. Return JSON {"lines":[{"text":"…","box":[x0,y0,x1,y1]}]} where box is the line's bounding box in thousandths of the image width/height, origin top-left (0..1000).`, {json: true, images: [blob], msg: m, stream: false, keepMsg: true});
    if (!r) break;
    const lines = (r.json && Array.isArray(r.json.lines) ? r.json.lines : []).filter(l => l && typeof l.text === 'string' && l.text.trim() && Array.isArray(l.box) && l.box.length === 4).slice(0, 2000);
    const rec = S.pages[pi];
    rec.ocr = {lines: lines.map(l => { const b = l.box.map(v => clamp(+v || 0, 0, 1000) / 1000); const L = Math.min(b[0], b[2]) * gg.w, Tt = Math.min(b[1], b[3]) * gg.h, W = Math.abs(b[2] - b[0]) * gg.w, H = Math.max(Math.abs(b[3] - b[1]) * gg.h, 2); return {text: l.text.trim().slice(0, 2000), rect: PE.viewToRect(gg, L, Tt, Math.max(W, 2), H), r: PE.dispRot(rec)}; }), by: 'claude', at: Date.now()};
    setMsgText(m, Tf(T('Page {n}: {k} lines recognised.', '第 {n} 页：识别了 {k} 行。'), {n: pi + 1, k: lines.length}));
    done++; changes.push(Tf(T('Text layer on page {n}', '第 {n} 页文字层'), {n: pi + 1}));
  }
  if (changes.length) { withOneUndo(T('Recognize text', '识别文字'), changes); addMsg('bot', Tf(T('Done: {n} pages now have a searchable text layer. It is written into the PDF when you export. View > Show recognised text displays it.', '完成：{n} 页现在有可搜索的文字层，导出时写入 PDF。视图 > 显示识别的文字可以查看。'), {n: done})); }
}
PE.ocrPages = ocrPages; PE.ocrDialog = ocrDialog;
// ---- suggestions behind the original's controls --------------------------------------------------------------------------------
async function suggestName() {
  addMsg('me', T('Suggest a title and file name', '建议标题和文件名'));
  const ctx = await docContext('', 40000);
  const r = await run(`Suggest metadata for this PDF. Return JSON {"fileName":"short-descriptive-name.pdf","title":"…","subject":"one sentence","keywords":"k1, k2, k3"} in the document's own language.\n<document>${ctx.text}\n</document>`, {json: true});
  if (!r || !r.json) return; const j = r.json;
  const m = addMsg('bot', '');
  m.append(h('table', {class: 'prevtbl'}, ['fileName', 'title', 'subject', 'keywords'].map(k => h('tr', null, h('td', null, k), h('td', {'data-no-i18n': ''}, String(j[k] || ''))))),
    h('div', {class: 'acts'}, h('button', {class: 'btn primary', onclick: (e) => { e.target.disabled = true; const changes = []; applyOp({op: 'set_metadata', title: j.title, subject: j.subject, keywords: j.keywords}, changes); if (j.fileName) { S.doc.name = PE.safeName(j.fileName, '.pdf'); PE.updateTitle && PE.updateTitle(); changes.push(T('File name: ', '文件名：') + S.doc.name); } withOneUndo(T('Title and file name', '标题和文件名'), changes); m.append(h('div', {class: 'chg'}, '✓ ' + changes.join(' · '))); }}, T('Apply', '应用'))));
}
PE.aiMetaSuggest = async (cur, fields) => {
  const ctx = await docContext('', 40000); const sample = await getSample(); if (!sample) { toast(claudeOff(T('Claude is not available here.', '这里无法使用 Claude。')), {err: true}); return; }
  const b = PE.busy(T('Asking Claude…', '正在询问 Claude…'), true);
  try { const j = await sample.json(`Suggest metadata for this PDF in its own language. Return JSON {"title":"…","subject":"one sentence","keywords":"k1, k2, k3"}.\n<document>${ctx.text}\n</document>`, {signal: b.signal, modelTier: 'default', cache: false});
    for (const k of ['title', 'subject', 'keywords']) if (j && typeof j[k] === 'string') { cur[k] = j[k]; if (fields[k]) fields[k].value = j[k]; } toast(T('Suggestions filled in. Review them, then press Done.', '已填入建议，请检查后点完成。')); }
  catch (e) { toast(aiErr(e), {err: true}); } finally { PE.endBusy(); }
};
PE.aiDecorSuggest = async (d, k, refill) => {
  const sample = await getSample(); if (!sample) { toast(claudeOff(T('Claude is not available here.', '这里无法使用 Claude。')), {err: true}); return; }
  const ctx = await docContext('', 20000, [0, 1].filter(i => i < S.pages.length));
  const b = PE.busy(T('Asking Claude…', '正在询问 Claude…'), true);
  try { const j = await sample.json(`Suggest a ${k === 'pageNumbers' ? 'page number format' : k} for this document "${S.doc.name}". Tokens available: {n} page number, {total} page count, {file}, {date}, {time}, {bates}. Return JSON ${k === 'pageNumbers' ? '{"text":"…"}' : '{"left":"…","center":"…","right":"…"}'} — short, in the document's language.\n<document>${ctx.text}</document>`, {signal: b.signal, modelTier: 'default', cache: false});
    if (j && typeof j === 'object') { for (const x of ['text', 'left', 'center', 'right']) if (typeof j[x] === 'string') d[k][x] = j[x].slice(0, 120); refill(); }
  } catch (e) { toast(aiErr(e), {err: true}); } finally { PE.endBusy(); }
};
PE.aiCompare = async (a, b, name) => {
  PE.toggleClaude(true); addMsg('me', Tf(T('Explain the differences from {name}', '解释与 {name} 的差异'), {name}));
  const fmt = (arr) => arr.map((t, i) => `<page n="${i + 1}">${t.slice(0, 3000)}</page>`).join('\n').slice(0, 100000);
  await run(`Compare two versions of a document page by page and explain the differences in ${lang()}: what was added, removed or changed, citing pages as [p. N]. Ignore pure layout/whitespace differences.\n<current>${fmt(a)}</current>\n<other name="${String(name).replace(/"/g, '')}">${fmt(b)}</other>`);
};
PE.aiSplitByChapter = async () => {
  PE.toggleClaude(true); addMsg('me', T('Split by chapter', '按章节拆分'));
  const ctx = await docContext('', 120000);
  const r = await run(`Propose how to split this PDF into separate files by chapter or section. Return JSON {"parts":[{"title":"…","from":N,"to":M}]} covering pages 1..${S.pages.length} in order without gaps.\n<document>${ctx.text}\n</document>`, {json: true});
  if (!r) return; const parts = (r.json && Array.isArray(r.json.parts) ? r.json.parts : []).filter(p => +p.from >= 1 && +p.to >= +p.from && +p.to <= S.pages.length);
  if (!parts.length) { addMsg('bot', T('No split was proposed.', '没有给出拆分方案。')); return; }
  const m = addMsg('bot', parts.map(p => `${p.title}: [p. ${p.from}]–${p.to}`).join('\n'));
  m.append(h('div', {class: 'acts'}, h('button', {class: 'btn primary', onclick: () => PE.exportDialogSplit(parts.map(p => p.from + '-' + p.to).join(', '))}, T('Open in Export (split)', '在导出中打开（拆分）'))));
};
PE.aiHelp = (q) => PE.aiAsk(q);
PE.claudeStatus = async () => !!(await getSample());
})();
