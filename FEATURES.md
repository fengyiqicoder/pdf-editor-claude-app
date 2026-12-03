# PDF Editor (PDF 编辑器): feature map against the original (Jellykit PDF Editor + its 61 PDF tool pages)

Source: the live inventory of the original (1,233 rows, 2026-12-01). Every row is listed below with our status. Status: **CODE** hand-built · **AI** Claude does it (behind the control or through Ask Claude tools) · **LOCAL** local equivalent in the same slot · **REMOVED** deleted from the interface (reason) · **NOT BUILT** honest gap.

## Counts

| status | rows |
|---|---|
| CODE | 1180 |
| REMOVED | 29 |
| NOT BUILT | 16 |
| LOCAL | 7 |
| AI | 1 |
| total | 1233 |

Quadrant one (many users + frequent): CODE 244 of 244 rows. None of them is AI or NOT BUILT.


## Identity and layout

- Name: **PDF Editor** (zh **PDF 编辑器**), own generic name (owner decision 1). Own icons and drawing; no artwork, logo or text of the original.
- Layout follows the original's PDF Editor page, with the site's left category sidebar removed (it navigated to 11 other product categories):

| region | original | here |
|---|---|---|
| header | tool tile · PDF / PDF EDITOR · star · RELATED · Export PDF · LOCAL | tile · PDF / PDF EDITOR + file name · **Tools** (launcher, replaces RELATED) · **Ask Claude** (⌘⇧Y / Ctrl+Shift+Y) · **Export PDF** · LOCAL |
| tip banner | red tip + dismiss | same (our wording: what is saved as real annotations, what redaction removes) |
| row 1 | File Edit View Page Help · Undo Redo · zoom − % + · fit width · fit page · search | File Edit View Page **Tools** Help · same buttons · **Organize grid** toggle |
| row 2 | 16 tools · Insert image · Add signature · Upload signature · hint | same 16 tools in the same order + White-out, Stamp, Form field · same 3 actions · hint |
| left | PAGES · n, rotate/delete selected, thumbnails, Insert blank page, Add pages from PDF… | same + tabs **Pages / Outline / Grid** (outline panel is new; Grid opens the Organize view) |
| centre | continuous page column on a grid background | same; single page and two-page modes; rotate view |
| right | PAGE n OF N, size, ROTATION, CROP, DOCUMENT (Header, footer…, Properties…); tool settings; selected-object panel | same, + Detect white margins, + list of the file's existing annotations (delete), + Find & redact panel with the Redact tool |
| status | page nav · zoom · tool · n selected · redactions · saved state · recovery switch | same |
| Organize view | PDF Studio page grid with right panel (PAGES, WATERMARK, DOCUMENTS) | same, separate view (owner decision 2) |

Narrow windows shrink, never scroll the bars: ≤1365 the tool hint goes; ≤1180 the inspector becomes a drawer (button at the right of the header); ≤1100 file name and secondary labels go; ≤920 the pages panel becomes a drawer and the zoom % hides; ≤860 the last tools fold into a "More tools" (…) menu; ≤760 header buttons become icons, zoom buttons fold into "…"; ≤520 search, the Organize toggle, more tools and the image/signature actions fold into "…" menus; the menu bar tightens.

## Quadrant method

Quadrant one (many users + frequent) is all CODE. Rows the inventory had guessed as AI but that are plain parameters of a command we build anyway (crop sides, insert blank page, duplicate page, header/footer…) are CODE: "features already hand-built stay hand-built", and none of them needs a decision by Claude. Filter items (drag, pickers, exact files, live modes) are CODE. **AI** is used where there is a decision to make about the content.

### AI (Claude) — behind which control, and the operations used

| control | what Claude does | operations (code that applies it) | undo |
|---|---|---|---|
| **Ask Claude** (header, ⌘⇧Y) | chat about the document with page citations `[p. N: "quote"]` (click → jump + highlight); edits on request | tools `read_pages`, `list_form_fields`, `apply_edits` ops: add_bookmarks, set_metadata, fill_fields, mark_redactions, highlight_text, add_note, add_text, rotate_pages, delete_pages, set_header_footer, go_to_page. Without tool support: a fenced `ops` JSON block parsed and applied by the same code | one undo step per request; summary + Undo button in the chat |
| Summarize (chip / Tools menu) | summary with page citations | text | — |
| Extract tables to CSV | finds tables, returns rows (JSON) | CSV written by code (RFC 4180 quoting, UTF-8 BOM), ZIP for several | — |
| Translate this page | translation of the page text | optional: inserted as a new page generated with real text | one step |
| Fill the form from my details | proposes field values from pasted details | preview table with checkboxes → `S.fields` | one step, only after Apply |
| Find personal data to redact (also in the Redact panel) | lists PII strings with pages | exact glyph boxes found by code (content-stream interpreter) → redaction boxes; preview with checkboxes; removed on export | one step |
| Bookmarks from headings (Tools menu / chip) | builds a nested outline from heading candidates (font size) | outline written into the PDF on export | one step |
| Recognize text (OCR) (Tools menu / chip) | reads page images (`sample` with images), returns lines with boxes | invisible text (render mode 3) placed under the scan; searchable in the app and extractable from the export | one step |
| Suggest a title and file name | metadata proposal | set_metadata + file name | one step |
| Document properties › Suggest title, subject and keywords | metadata proposal | fills the fields; saved on Done | via Done |
| Header/footer/page numbers › Suggest with Claude | proposes texts with tokens | fills the dialog fields | via Done |
| Compare files › Explain the differences with Claude | word-level explanation with citations | — | — |
| Tools › Split by chapter (Claude) | proposes ranges | opens Export › Split › By ranges prefilled | — |
| Launcher fall-through "Ask Claude to: …" | any request | same tools as the chat | one step |
| Merge › per-file page range (original's Merge page) | "keep pages 1-2 of form.pdf" | apply_edits delete_pages | one step |

Failure paths (all tested with a stub): not granted / disabled (AI hidden behind a clear message; no further calls), rate limited and usage limit, refused (partial withdrawn), prompt too large (long documents are sent as the most relevant pages within 170 KB; `read_pages` fetches others), upstream error (partial kept, marked interrupted), Stop mid-stream, Send while busy ignored, `claude.use` null, images unavailable (OCR says so). Real Claude answers were **not** tested (stub only).

## Defects of the original and how each is fixed (owner decision 3)

| defect of the original (observed live) | fix here | test that proves it |
|---|---|---|
| Page operations (Studio family, Merge, Split/Extract, Watermark, Compress) dropped the **outline** and **Info metadata** | page tree rebuilt in place (`40-struct.js`): outline kept and retargeted, Info + XMP untouched | `t_org.mjs`: reorder/delete/duplicate/rotate/crop/blank/merge → `verify.py --compare` shows all 8 bookmarks at the computed new pages, metadata identical, 0 new warnings in 6 tools |
| Internal **links re-pointed to page 1** | link /Dest (explicit and named) remapped to the moved page; links to deleted pages removed | `t_org.mjs`: link to old page 5 → page 6 after edits (pdfminer/pikepdf resolve it) |
| Duplicating a page copied its images again | copies share content streams/resources; only annotations are copied | `40-struct.js` suite (qa/e): duplicate keeps one image object |
| Compression had no middle setting: lossless (0 %) or **rasterise every page** (text gone) | images downsampled/re-encoded per their displayed DPI; text, fonts, links, bookmarks untouched; unused objects removed; object streams | `t_files.mjs`: photos.pdf 19.9 MB → under 20 % (Balanced), pdftotext output byte-identical, fonts identical, 0 new warnings; qa/d: High 14.7 % / Balanced 4.2 % / Small 1.2 % with PSNR 43.9 / 39.8 / 36.7 dB |
| Redaction rasterised the whole page (text, links, fonts gone; file grew) and marked **whole lines** | glyph-level removal from the content stream (TJ adjustments keep every other glyph in place), image pixels painted, links/fields under the box removed, old objects deleted | `t_forms.mjs`: one word SECRET-103 → no byte hit and no text hit (pdftotext, pdfminer, raw + decoded streams), SECRET-102/104 and the rest of the line still extract; e-mail pattern gone; area over a photo leaves page text intact; `t_ai.mjs`: Claude PII → removed |
| Highlight / underline / strikethrough / pen / shapes written as **page content** | standard PDF annotations with appearance streams: Highlight/Underline/StrikeOut on text quads, Ink, Square, Circle, Line (arrow), Text (note + popup), Stamp, Link | `t_edit.mjs`: 10 subtypes written, all with /AP, 0 new warnings; drawn by pdf.js, MuPDF; deletable (they are normal annotations; Acrobat/Preview check is for the main session) |
| Word / PowerPoint / Markdown / HTML → PDF only through the **browser print dialog** | PDF generated directly with real text, bookmarks from headings, links | `t_files.mjs`: docx (incl. Chinese), xlsx, pptx (3 slides), html (no script ran), md, txt, images → files clean in all 6 tools, text extracts |
| No OCR | OCR by Claude → invisible searchable text layer | `t_ai.mjs`: scan page → layer selectable in the app, found by search, extracted by pdftotext and pdfminer from the export |
| Text to PDF Latin only ("?" for other scripts) | every script as real text (standard fonts + built-in Type 3 fallback glyphs with ToUnicode) | qa/b: Chinese/Japanese/Korean/Cyrillic/emoji extract exactly in 5 tools |
| Edit existing text: "Also erase the original" **flattened the page** | erases only that line's glyphs from the content stream | `t_edit.mjs`: "Line 7 of page 1" absent from the file, neighbours present, page still text |
| Encrypted PDFs saved without a password, silently | the Export dialog says the original was protected and offers Protect; AES-256 written as **R6** | `t_files.mjs`: AES-256 R6/AESV3 verified with pikepdf, restrict-only AES-128 permissions decoded |
| "Delete blank pages" did not exist; "Works offline" claim false | no claim; pages are removed in the grid / Export › Some pages | — |
| No context menus | right-click menus on thumbnails and grid cards | `t_misc.mjs` |

## Known limits (honest)

- **Fonts for added text**: Latin text uses the standard 14 fonts (not embedded, as in the original); every other script is drawn with a built-in Type 3 font whose glyphs are 128 px/em bitmaps rendered from the system font, with a ToUnicode map: real, searchable, extractable text, but soft at very high zoom and about 0.6 KB per distinct character. A Chinese document of 20 pages is ~1.6 MB. PDF/A conformance is therefore not kept when you add such text.
- **Edit existing text** replaces one line (cover-and-redraw, or erase-and-redraw); paragraphs do not reflow; the font is approximated (Helvetica/Times/Courier).
- Placed objects have no free rotation; they follow the page rotation. Lines and comments have no numeric coordinates (drag them).
- Existing annotations of the file can be deleted (inspector list) but are not editable; a deleted one is shown with a red "removed on export" mark until export (pdf.js draws it on the canvas).
- Non-embedded Chinese (GB) and Japanese fonts ship their CMaps inside the app; Korean and Traditional Chinese non-embedded fonts (no embedded glyphs, predefined CMaps) are not covered: that text may not show in the app (a note appears); it stays in the file and other readers show it.
- Truncated files pdf.js cannot repair, and files with a page-tree loop, open with a clear message (cycle: view only; export says the page tree is damaged). Deeply nested hostile files are refused with a message.
- 200 MB files: opening and scrolling stay responsive (pdf.js worker, lazy render; longest main-thread task while viewing ~75–95 ms); **export** runs pdf-lib on the main thread with yields: the progress UI keeps updating at about half its normal rate for ~9 s and the JS heap reaches ~1.3 GB right after export.
- **Without blob workers** (an artifact CSP that does not allow `worker-src blob:`), pdf.js falls back to the main thread. The app still opens, renders, searches and exports (proved by QA r1 under a strict CSP and in an opaque-origin sandboxed frame), but scrolling an image-heavy 240 MB file then blocks the page for about 0.4–0.6 s per newly rendered page (QA r1: 47 long tasks, longest 589 ms, over 40 wheel steps; none with blob workers allowed).
- **Compression** leaves CMYK, Indexed, Separation/DeviceN/Lab, JPX/JBIG2/CCITT, 1/2/4/16-bit and masked images untouched (counted in the report), so a print-oriented CMYK PDF shrinks little.
- **Redaction of a form XObject drawn more than once on the same page** removes its text in every placement on that page (the export notes say so); other pages that share the form are not touched.
- Files with only an owner password (restricted permissions, no open password) open without a notice; the export is unrestricted unless Protect is set (the Export dialog says the original was protected).
- Export time grows linearly with the page count: 20,000 small pages take about 2 minutes (the progress bar keeps moving).
- XFA forms, PDF JavaScript (never run), digital signatures (certificate-based signing is not offered; existing signatures become invalid when the file changes) are not supported. Printing: Export, then print from a PDF reader (Word decision).
- Converters: Office layout is approximated (DOCX via mammoth: fonts/colours/alignment/headers lost; PPTX: gradients, rotation, charts, SmartArt lost; XLSX: values as displayed, wide sheets scaled/split). PDF → Word is basic (paragraphs, headings, lists, bold/italic; no tables or images).
- Compare is pixel-based in the app; Claude explains word differences.
- The independent checks used pypdf, pikepdf/qpdf (check), pdfminer.six, PyMuPDF and poppler; **Acrobat and Preview were not run here** (main session).


## Every row of the original


### Shell: Left sidebar (x 0-247, full height)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Jellykit logo (home link) | many / occasional | REMOVED | site navigation to other product categories (out of scope); the PDF tools are inside this one app |
| 2 | Collapse sidebar | few / occasional | REMOVED | site navigation to other product categories (out of scope); the PDF tools are inside this one app |
| 3 | Search everything ⌘K | many / frequent | CODE | Tools launcher (⌘K, header "Tools" button) |
| 4 | Home | many / occasional | CODE | start screen (File > Close document) |
| 5 | Recent | many / occasional | CODE | Recent files list on the start screen + File > Open recent |
| 6 | Favorites | few / occasional | REMOVED | favourites of site tool pages; every command is in the menus and the launcher |
| 7 | TOOLS: category rows (Images 99 … Media 41) with count and Expand/Collapse chevron | few / occasional | REMOVED | site navigation to other product categories (out of scope); the PDF tools are inside this one app |
| 8 | PDF 61 (category row, expanded on PDF pages) | many / occasional | REMOVED | site navigation to other product categories (out of scope); the PDF tools are inside this one app |
| 9 | PDF > PDF Studio / Compress PDF / Merge PDF (featured children) | many / occasional | CODE | Grid (Organize) tab and View > Organize pages; Reduce file size; Add pages from PDF |
| 10 | PDF > ALL 61 → | many / occasional | REMOVED | site navigation to other product categories (out of scope); the PDF tools are inside this one app |
| 11 | Buy me a coffee | few / occasional | REMOVED | networked (donation link); deleted |
| 12 | Contact | few / occasional | REMOVED | networked (contact form / X / email); deleted |
| 13 | Privacy | few / occasional | LOCAL | Help > Shortcuts and limits states the privacy facts; Settings lists local data |
| 14 | Settings | few / occasional | CODE | File > Settings… |

### Shell: Tool header bar (x 248-1440, y 0-55, 56 px high)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Tool icon tile (48x40, category colour) | many / occasional | CODE | header (tile, title, file name, Ask Claude, Export PDF, LOCAL badge) |
| 2 | Breadcrumb "PDF" (link to /pdf/) | few / occasional | CODE | small "PDF" label above the title |
| 3 | Tool title (H1, upper-case, e.g. MERGE PDF) | many / frequent | CODE | header (tile, title, file name, Ask Claude, Export PDF, LOCAL badge) |
| 4 | Add to favorites (star toggle) | few / occasional | REMOVED | favourites of site tool pages (no tool pages in a single app) |
| 5 | RELATED (Related tools popover) | few / occasional | LOCAL | header "Tools" button opens the launcher with every former tool name |
| 6 | Primary action button (right, black, e.g. Merge / Export PDF / Compress) | many / frequent | CODE | header (tile, title, file name, Ask Claude, Export PDF, LOCAL badge) |
| 7 | Secondary action (Close / New file / Add PDFs / Undo / Redo) | many / frequent | CODE | header (tile, title, file name, Ask Claude, Export PDF, LOCAL badge) |
| 8 | LOCAL status badge (green, 77x32) | few / occasional | CODE | header (tile, title, file name, Ask Claude, Export PDF, LOCAL badge) |

### Shell: Home dashboard header

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Keyboard hints ⌘K search · ⌘O open a file · ⌘V paste | few / occasional | CODE | Help > Shortcuts and limits lists the keys |
| 2 | Switch to dark theme | few / occasional | CODE | File > Settings (Light / Dark / System) |
| 3 | Settings (gear) | few / occasional | CODE | File > Settings (Light / Dark / System) |

### Shell: Tip banner (red, under header, y 56-110)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Tool tip text (e.g. Editor: "Editing existing text is…") | many / occasional | CODE | tip banner with Dismiss (remembered) |
| 2 | Dismiss tip (×) | many / occasional | CODE | tip banner with Dismiss (remembered) |

### Shell: Drop zone (empty state, centred card 830x390)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | DROP PDFS TO … (title) + one-line explanation | many / frequent | CODE | start screen drop card (drop anywhere, Choose files, paste) |
| 2 | Choose file(s) | many / frequent | CODE | start screen drop card (drop anywhere, Choose files, paste) |
| 3 | or paste ⌘V | many / occasional | CODE | start screen drop card (drop anywhere, Choose files, paste) |
| 4 | Drag-and-drop a file anywhere on the card | many / frequent | CODE | start screen drop card (drop anywhere, Choose files, paste) |
| 5 | YOUR FILES STAY ON THIS DEVICE (note) | few / occasional | CODE | start screen drop card (drop anywhere, Choose files, paste) |

### Shell: Status bar (bottom, y 873-900, 27 px)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Left: state text (e.g. "6 pages · 4 selected", "Add PDFs to merge", "test.docx · 1 page · ren…") | many / frequent | CODE | bottom footer (page count, "Runs on this computer · nothing uploaded") |
| 2 | Right: "Runs in this browser · n…" | few / occasional | CODE | bottom footer (page count, "Runs on this computer · nothing uploaded") |

### Shell: Below the tool (scroll; how-to / FAQ block, starts y≈978)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF TOOLS · FREE · NO UPLOAD · NO SIGN-UP (kicker) | few / occasional | LOCAL | marketing/FAQ copy replaced by Help > Shortcuts and limits |
| 2 | How to … for free, with no upload (H2 + 3 numbered steps + "Also useful for" keywords + 3 promises) | few / occasional | LOCAL | marketing/FAQ copy replaced by Help > Shortcuts and limits |
| 3 | FREQUENTLY ASKED QUESTIONS (6-9 Q&A) | few / occasional | LOCAL | marketing/FAQ copy replaced by Help > Shortcuts and limits |
| 4 | Missing a feature or found a bug? Tell me on X (@AbhinavXJ) or by email | few / occasional | REMOVED | networked (contact form / X / email); deleted |
| 5 | RELATED TOOLS (6 chips + All PDF tools →) | few / occasional | LOCAL | launcher |

### Shell: Command palette (⌘K, modal 720x255 at y 100)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Search input | many / frequent | CODE | Tools launcher ⌘K (aliases for all 61 tool names; falls through to "Ask Claude to: …") |
| 2 | Results grouped under TOOLS: icon, name, one-line description, ↵ on the active row | many / frequent | CODE | Tools launcher ⌘K (aliases for all 61 tool names; falls through to "Ask Claude to: …") |
| 3 | Footer hints ↑↓ navigate · ↵ open · "546 TOOLS · RUNS LOCALLY…" | few / occasional | CODE | Tools launcher ⌘K (aliases for all 61 tool names; falls through to "Ask Claude to: …") |
| 4 | Esc (close) | many / occasional | CODE | Tools launcher ⌘K (aliases for all 61 tool names; falls through to "Ask Claude to: …") |

### Shell: Home (/) dashboard

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | UNIVERSAL DROP "DROP ANYTHING / We'll fi…" with type chips IMAGE · PDF · CSV · JSON · ZIP · TEXT · AUDIO · VIDEO · SVG · FONT | many / occasional | CODE | start screen drop card + drop anywhere |
| 2 | Universal drop: Choose file / Paste ⌘V | many / occasional | CODE | start screen drop card + drop anywhere |
| 3 | QUICK ACTIONS (12 tiles; PDF ones: Merge PDF, Split PDF, Compress PDF) | many / occasional | CODE | start screen buttons + launcher |
| 4 | RECENT FILES (empty: "Files you open show up h…") + ALL → | many / occasional | CODE | start screen Recent files |
| 5 | YOUR TOOLS / PIN YOUR FAVORITES (empty state) | few / occasional | REMOVED | site dashboard for other categories (out of scope) |
| 6 | MOST USED (curated 16; PDF: Merge PDF, PDF Editor, Compress PDF, Split PDF, Unlock PDF) | few / occasional | CODE | start screen buttons + launcher |
| 7 | BROWSE 546 TOOLS category tiles + per-category showcase sections | few / occasional | REMOVED | site dashboard for other categories (out of scope) |
| 8 | Universal drop result card: "PDF DETECTED", file name, "PDF 1.4 · 467 KB", × close, "READ BY THIS TAB ONLY, N…" | many / occasional | CODE | start screen drop card + drop anywhere |

### Shell: Home: universal drop OPEN WITH list (PDF)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Open in PDF Studio (default, ↵) | many / occasional | CODE | dropping a PDF opens it in the editor; merge/split/extract/compress are menu commands |
| 2 | Edit in PDF Editor | many / occasional | CODE | dropping a PDF opens it in the editor; merge/split/extract/compress are menu commands |
| 3 | View (PDF Viewer) | many / occasional | CODE | dropping a PDF opens it in the editor; merge/split/extract/compress are menu commands |
| 4 | Merge (Merge PDF) | many / occasional | CODE | dropping a PDF opens it in the editor; merge/split/extract/compress are menu commands |
| 5 | Split (Split PDF) | many / occasional | CODE | dropping a PDF opens it in the editor; merge/split/extract/compress are menu commands |
| 6 | Extract pages | many / occasional | CODE | dropping a PDF opens it in the editor; merge/split/extract/compress are menu commands |
| 7 | Compress (Compress PDF) | many / occasional | CODE | dropping a PDF opens it in the editor; merge/split/extract/compress are menu commands |

### Shell: Related tools popover (340x407 under RELATED)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | YOU MAY ALSO NEED: 6 tools with name + one-line description | few / occasional | LOCAL | launcher |

### Shell: Settings page (/settings/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | THEME: LIGHT / DARK / SYSTEM | few / occasional | CODE | File > Settings |
| 2 | RECENT FILES: On (switch) — "Remember the names, size…" | few / occasional | CODE | File > Settings |
| 3 | RECENT FILES: Clear | few / occasional | CODE | File > Settings |
| 4 | KEEP COPIES OF RECENT FILES (up to 25 MB, in this browser) | few / occasional | CODE | recovery copy (on by default) re-opens recent files; Settings switch |
| 5 | SIDEBAR: Expanded | few / occasional | REMOVED | no site sidebar in a single app |
| 6 | RECENTLY USED TOOLS: Clear tool history | few / occasional | REMOVED | no tool-usage history is kept |
| 7 | LOCAL DATA: "0 B stored by this app i…" + How your data is handled → | few / occasional | CODE | File > Settings |
| 8 | Erase all local data | few / occasional | CODE | File > Settings |
| 9 | SUPPORT JELLYKIT: Buy me a coffee | few / occasional | REMOVED | networked (donation link); deleted |

### Shell: PDF category page (/pdf/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Header: 02 / 12 · PDF, title PDF TOOLS, "Work with PDFs privately…", 61 TOOLS, EVERYTHING RUNS LOCALLY | few / occasional | REMOVED | site catalogue page; every tool is a command (launcher aliases) |
| 2 | FEATURED cards: PDF Studio · Compress PDF (12.4 MB ↓ 3.2 MB) · Merge PDF, each OPEN | many / occasional | REMOVED | site catalogue page; every tool is a command (launcher aliases) |
| 3 | POPULAR list: PDF Editor · Split PDF · Unlock PDF · PDF to Images · Redact PDF (secure) · Images to PDF | many / occasional | REMOVED | site catalogue page; every tool is a command (launcher aliases) |
| 4 | ALL PDF TOOLS: SORT Recommended · Popular · Recently used · A–Z | few / occasional | REMOVED | site catalogue page; every tool is a command (launcher aliases) |
| 5 | Filter chips: All · Works with PDF 55 · Image 1 · Text 1 · Markdown 1 · HTML 1 | few / occasional | REMOVED | site catalogue page; every tool is a command (launcher aliases) |
| 6 | Tool cards (61): input-type label, NAME, one-line description | many / occasional | REMOVED | site catalogue page; every tool is a command (launcher aliases) |
| 7 | OTHER CATEGORIES links | few / occasional | REMOVED | site catalogue page; every tool is a command (launcher aliases) |

### Shell: Settings / Recent / Favorites pages

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Settings page (/settings/): see JELLYPDF_LIVE.md §1.6 | few / occasional | CODE | Settings dialog / Recent files |
| 2 | Recent page (/recent/): files opened, names and thumbnails only | many / occasional | CODE | Settings dialog / Recent files |
| 3 | Favorites page (/favorites/) | few / occasional | REMOVED | favourites of site tool pages |

### Shell: Background services

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | umami analytics (script.js + /api/send on every page) | few / occasional | REMOVED | networked usage statistics; none in this app |
| 2 | Service worker /sw.js (registered from code, returns 404 → no offline cache) | few / occasional | REMOVED | not applicable: the artifact host serves the app; the original's service worker was a 404 anyway |

### PDF Editor: Start screen (no file)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Choose files (PDF, several at once) | many / frequent | CODE | as in the original, same place |
| 2 | Start with a blank page | many / occasional | CODE | as in the original, same place |
| 3 | UNSAVED SESSIONS IN THIS BROWSER: list (file name, edits, time) | many / occasional | CODE | as in the original, same place |
| 4 | Restore (per session) | many / occasional | CODE | as in the original, same place |
| 5 | Delete recovery copy of <file> (per session) | few / occasional | CODE | as in the original, same place |
| 6 | Delete all (recovery copies) | few / occasional | CODE | as in the original, same place |

### PDF Editor: Header (tool bar of the page)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Export PDF | many / frequent | CODE | as in the original, same place |

### PDF Editor: Menu bar (y 116, x 256-494)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | File | many / frequent | CODE | as in the original, same place |
| 2 | Edit | many / frequent | CODE | as in the original, same place |
| 3 | View | many / frequent | CODE | as in the original, same place |
| 4 | Page | many / frequent | CODE | as in the original, same place |
| 5 | Help | many / frequent | CODE | as in the original, same place |

### PDF Editor: Menu File ▾ (240 px wide drop-down)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Open PDF… | many / frequent | CODE | as in the original, same place |
| 2 | Add pages from PDF (merge)… | many / occasional | CODE | as in the original, same place |
| 3 | Export / download PDF… | many / frequent | CODE | as in the original, same place |
| 4 | Extract selected pages | many / occasional | CODE | as in the original, same place |
| 5 | Open the last exported PDF | few / occasional | CODE | File > Open the last exported PDF |
| 6 | Document properties… | many / occasional | CODE | as in the original, same place |
| 7 | Keep a recovery copy in this browser | few / occasional | CODE | as in the original, same place |
| 8 | Close document | many / occasional | CODE | as in the original, same place |

### PDF Editor: Menu Edit ▾ (240 px wide drop-down)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Undo | many / frequent | CODE | as in the original, same place |
| 2 | Redo | many / frequent | CODE | as in the original, same place |
| 3 | Copy | many / frequent | CODE | as in the original, same place |
| 4 | Paste | many / frequent | CODE | as in the original, same place |
| 5 | Duplicate | many / occasional | CODE | as in the original, same place |
| 6 | Delete | many / frequent | CODE | as in the original, same place |
| 7 | Select all on page | many / occasional | CODE | as in the original, same place |
| 8 | Search… | many / frequent | CODE | as in the original, same place |

### PDF Editor: Menu View ▾ (240 px wide drop-down)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Zoom in | many / frequent | CODE | as in the original, same place |
| 2 | Zoom out | many / frequent | CODE | as in the original, same place |
| 3 | Actual size | many / occasional | CODE | as in the original, same place |
| 4 | Fit width | many / frequent | CODE | as in the original, same place |
| 5 | Fit page | many / occasional | CODE | as in the original, same place |
| 6 | Continuous scrolling | many / occasional | CODE | as in the original, same place |
| 7 | Single page | few / occasional | CODE | as in the original, same place |

### PDF Editor: Menu Page ▾ (240 px wide drop-down)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Insert blank page after | many / occasional | CODE | as in the original, same place |
| 2 | Duplicate page | many / occasional | CODE | as in the original, same place |
| 3 | Delete page | many / frequent | CODE | as in the original, same place |
| 4 | Rotate right | many / frequent | CODE | as in the original, same place |
| 5 | Rotate left | many / frequent | CODE | as in the original, same place |
| 6 | Header, footer, page numbers, watermark… | many / occasional | CODE | as in the original, same place |

### PDF Editor: Menu Help ▾ (240 px wide drop-down)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Shortcuts and limits | few / occasional | CODE | Help > Shortcuts and limits; plus Help > Ask Claude how to… |

### PDF Editor: Toolbar row 1 (y 116, right of menus)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Undo | many / frequent | CODE | as in the original, same place |
| 2 | Redo | many / frequent | CODE | as in the original, same place |
| 3 | Zoom out | many / frequent | CODE | as in the original, same place |
| 4 | Zoom percentage (reset to 100%) | many / frequent | CODE | as in the original, same place |
| 5 | Zoom in | many / frequent | CODE | as in the original, same place |
| 6 | Fit width | many / frequent | CODE | as in the original, same place |
| 7 | Fit page | many / occasional | CODE | as in the original, same place |
| 8 | Search text | many / frequent | CODE | as in the original, same place |

### PDF Editor: Tool row (y 158, 32x32 icons, then hint text at x 921)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Select and move | many / frequent | CODE | as in the original, same place |
| 2 | Edit existing text | many / frequent | CODE | as in the original, same place |
| 3 | Add text | many / frequent | CODE | as in the original, same place |
| 4 | Pen | many / occasional | CODE | as in the original, same place |
| 5 | Highlighter pen | many / occasional | CODE | as in the original, same place |
| 6 | Eraser (removes strokes) | few / occasional | CODE | as in the original, same place |
| 7 | Highlight area | many / frequent | CODE | as in the original, same place |
| 8 | Underline | many / occasional | CODE | as in the original, same place |
| 9 | Strikethrough | many / occasional | CODE | as in the original, same place |
| 10 | Rectangle | many / occasional | CODE | as in the original, same place |
| 11 | Ellipse | many / occasional | CODE | as in the original, same place |
| 12 | Line | many / occasional | CODE | as in the original, same place |
| 13 | Arrow | many / occasional | CODE | as in the original, same place |
| 14 | Comment | many / frequent | CODE | as in the original, same place |
| 15 | Link | many / occasional | CODE | as in the original, same place |
| 16 | Redact (removes content) | many / occasional | CODE | as in the original, same place |
| 17 | Insert image | many / occasional | CODE | as in the original, same place |
| 18 | Add signature | many / frequent | CODE | as in the original, same place |
| 19 | Upload a signature image | many / occasional | CODE | as in the original, same place |
| 20 | Tool hint text (changes with the active tool) | many / occasional | CODE | as in the original, same place |

### PDF Editor: Pages panel (left, x 248-436)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PAGES · N (header) | many / frequent | CODE | as in the original, same place |
| 2 | Rotate selected pages left | many / frequent | CODE | as in the original, same place |
| 3 | Rotate selected pages right | many / frequent | CODE | as in the original, same place |
| 4 | Delete selected pages | many / frequent | CODE | as in the original, same place |
| 5 | Page thumbnail (156x152; number, "N edits" badge, redaction shield…" | many / frequent | CODE | as in the original, same place |
| 6 | Thumbnail: click = go to page; Shift-click = range select | many / frequent | CODE | as in the original, same place |
| 7 | Thumbnail: drag to reorder | many / frequent | CODE | as in the original, same place |
| 8 | Thumbnail hover/right-click: Duplicate page N | many / occasional | CODE | as in the original, same place |
| 9 | Thumbnail hover/right-click: Delete page N | many / frequent | CODE | as in the original, same place |
| 10 | Insert blank page | many / occasional | CODE | as in the original, same place |
| 11 | Add pages from PDF… | many / occasional | CODE | as in the original, same place |

### PDF Editor: Canvas (centre, x 437-1140)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Page canvas (pdf.js render; continuous column, grey grid background) | many / frequent | CODE | as in the original, same place |
| 2 | Edit-text hit boxes (one per text line, aria "Edit text: …", shown with Edit existi…" | many / frequent | CODE | as in the original, same place |
| 3 | Inline text editor (textarea over the object) | many / frequent | CODE | as in the original, same place |
| 4 | Selection frame with 8 handles + rotate handle | many / frequent | CODE | as in the original, same place |
| 5 | Redaction box (black hatched) with × Remove redaction box | many / occasional | CODE | as in the original, same place |
| 6 | Comment icon (22x22 note) | many / frequent | CODE | as in the original, same place |
| 7 | Context menu (right-click on page/object) | few / occasional | CODE | added: right-click page thumbnails / grid cards for page commands |
| 8 | Arrow keys nudge 1 pt (Shift: 10 pt) | many / occasional | CODE | as in the original, same place |
| 9 | Esc: deselect, back to Select | many / frequent | CODE | as in the original, same place |
| 10 | Page Up / Down: previous / next page | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, nothing selected (x 1141-1440): PAGE n OF N

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PAGE n OF N (header) + size "595.3 × 841.9 pt (210 × …" | many / frequent | CODE | as in the original, same place |
| 2 | ROTATION 0° + Rotate page left | many / occasional | CODE | as in the original, same place |
| 3 | Rotate page right | many / occasional | CODE | as in the original, same place |
| 4 | CROP (points trimmed from each edge): Top | many / frequent | CODE | as in the original, same place |
| 5 | Crop: Bottom | many / occasional | CODE | as in the original, same place |
| 6 | Crop: Left | many / occasional | CODE | as in the original, same place |
| 7 | Crop: Right | many / occasional | CODE | as in the original, same place |
| 8 | Apply to all pages (crop) | many / occasional | CODE | as in the original, same place |
| 9 | Reset (crop) | many / occasional | CODE | as in the original, same place |
| 10 | Crop note "Cropping sets the visibl…" | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel: DOCUMENT

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Header, footer, page numbers… | many / occasional | CODE | as in the original, same place |
| 2 | Properties and metadata… | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: TEXT SETTINGS (Add text)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / frequent | CODE | as in the original, same place |
| 2 | Font | many / frequent | CODE | as in the original, same place |
| 3 | Size (pt) | many / frequent | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: PEN SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / occasional | CODE | as in the original, same place |
| 2 | Stroke width | many / occasional | CODE | as in the original, same place |
| 3 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: HIGHLIGHTER SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Highlight colour | many / occasional | CODE | as in the original, same place |
| 2 | Stroke width | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: HIGHLIGHT SETTINGS (Highlight area)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Highlight colour | many / frequent | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: UNDERLINE SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / occasional | CODE | as in the original, same place |
| 2 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: STRIKETHROUGH SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / occasional | CODE | as in the original, same place |
| 2 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: RECTANGLE SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / occasional | CODE | as in the original, same place |
| 2 | Stroke width | many / occasional | CODE | as in the original, same place |
| 3 | Fill with colour | many / occasional | CODE | as in the original, same place |
| 4 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: ELLIPSE SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / occasional | CODE | as in the original, same place |
| 2 | Stroke width | many / occasional | CODE | as in the original, same place |
| 3 | Fill with colour | many / occasional | CODE | as in the original, same place |
| 4 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: LINE SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / occasional | CODE | as in the original, same place |
| 2 | Stroke width | many / occasional | CODE | as in the original, same place |
| 3 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active: ARROW SETTINGS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Colour | many / occasional | CODE | as in the original, same place |
| 2 | Stroke width | many / occasional | CODE | as in the original, same place |
| 3 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, tool active

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | No settings panel for Select, Edit existing text, Eraser, Comment, Link, Redact | few / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: TEXT (added text box)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Text | many / frequent | CODE | as in the original, same place |
| 6 | Font | many / frequent | CODE | as in the original, same place |
| 7 | Size (pt) | many / frequent | CODE | as in the original, same place |
| 8 | Bold | many / frequent | CODE | as in the original, same place |
| 9 | Italic | many / occasional | CODE | as in the original, same place |
| 10 | Underline | many / occasional | CODE | as in the original, same place |
| 11 | Strikethrough | many / occasional | CODE | as in the original, same place |
| 12 | Align left | many / occasional | CODE | as in the original, same place |
| 13 | Align centre | many / occasional | CODE | as in the original, same place |
| 14 | Align right | many / occasional | CODE | as in the original, same place |
| 15 | Text colour | many / frequent | CODE | as in the original, same place |
| 16 | Line spacing | many / occasional | CODE | as in the original, same place |
| 17 | Letter spacing | many / occasional | CODE | as in the original, same place |
| 18 | Background box | many / occasional | CODE | as in the original, same place |
| 19 | X (pt) | many / occasional | CODE | as in the original, same place |
| 20 | Y (pt) | many / occasional | CODE | as in the original, same place |
| 21 | Width (pt) | many / occasional | CODE | as in the original, same place |
| 22 | Height (pt) | many / occasional | CODE | as in the original, same place |
| 23 | Rotation | many / occasional | NOT BUILT | free rotation of placed objects (objects follow the page rotation only) |
| 24 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: TEXT (edit existing text)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Text | many / frequent | CODE | as in the original, same place |
| 6 | Font | many / frequent | CODE | as in the original, same place |
| 7 | Size (pt) | many / frequent | CODE | as in the original, same place |
| 8 | Text colour | many / frequent | CODE | as in the original, same place |
| 9 | Line spacing | many / frequent | CODE | as in the original, same place |
| 10 | Background box | many / frequent | CODE | always on for replaced lines; colour editable |
| 11 | Background colour | many / frequent | CODE | as in the original, same place |
| 12 | Also erase the original from the file | many / frequent | CODE | as in the original, same place |
| 13 | Opacity | many / frequent | CODE | as in the original, same place |
| 14 | X (pt) | many / frequent | CODE | as in the original, same place |
| 15 | Y (pt) | many / frequent | CODE | as in the original, same place |
| 16 | Width (pt) | many / frequent | CODE | as in the original, same place |
| 17 | Height (pt) | many / frequent | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: DRAWING (pen / highlighter stroke)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Colour | many / frequent | CODE | as in the original, same place |
| 6 | Width | many / occasional | CODE | as in the original, same place |
| 7 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: HIGHLIGHT (area, underline, strikethrough)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Colour | many / frequent | CODE | as in the original, same place |
| 6 | Opacity | many / occasional | CODE | as in the original, same place |
| 7 | X (pt) | many / occasional | NOT BUILT | numeric geometry of text highlights (they follow the selected words) |
| 8 | Y (pt) | many / occasional | NOT BUILT | numeric geometry of text highlights (they follow the selected words) |
| 9 | Width (pt) | many / occasional | NOT BUILT | numeric geometry of text highlights (they follow the selected words) |
| 10 | Height (pt) | many / occasional | NOT BUILT | numeric geometry of text highlights (they follow the selected words) |

### PDF Editor: Right panel, object selected: RECTANGLE / ELLIPSE

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Outline | many / occasional | CODE | Outline width 0 = no outline |
| 6 | Outline colour | many / occasional | CODE | as in the original, same place |
| 7 | Outline width | many / occasional | CODE | as in the original, same place |
| 8 | Fill | many / occasional | CODE | as in the original, same place |
| 9 | X (pt) | many / occasional | CODE | as in the original, same place |
| 10 | Y (pt) | many / occasional | CODE | as in the original, same place |
| 11 | Width (pt) | many / occasional | CODE | as in the original, same place |
| 12 | Height (pt) | many / occasional | CODE | as in the original, same place |
| 13 | Rotation | many / occasional | NOT BUILT | free rotation of placed objects (objects follow the page rotation only) |
| 14 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: LINE / ARROW

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Line | many / occasional | CODE | as in the original, same place |
| 6 | Arrow | many / occasional | CODE | as in the original, same place |
| 7 | Colour | many / frequent | CODE | as in the original, same place |
| 8 | Width | many / occasional | CODE | as in the original, same place |
| 9 | X (pt) | many / occasional | NOT BUILT | numeric line coordinates (drag the end handles instead) |
| 10 | Y (pt) | many / occasional | NOT BUILT | numeric line coordinates (drag the end handles instead) |
| 11 | Δ X (pt) | many / occasional | NOT BUILT | numeric line coordinates (drag the end handles instead) |
| 12 | Δ Y (pt) | many / occasional | NOT BUILT | numeric line coordinates (drag the end handles instead) |
| 13 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: COMMENT

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Comment | many / frequent | CODE | as in the original, same place |
| 6 | Icon colour | many / occasional | CODE | as in the original, same place |
| 7 | X (pt) | many / occasional | NOT BUILT | numeric comment position (drag the icon instead) |
| 8 | Y (pt) | many / occasional | NOT BUILT | numeric comment position (drag the icon instead) |
| 9 | Width (pt) | many / occasional | NOT BUILT | numeric comment position (drag the icon instead) |
| 10 | Height (pt) | many / occasional | NOT BUILT | numeric comment position (drag the icon instead) |

### PDF Editor: Right panel, object selected: LINK

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Link address | many / frequent | CODE | as in the original, same place |
| 6 | X (pt) | many / occasional | CODE | as in the original, same place |
| 7 | Y (pt) | many / occasional | CODE | as in the original, same place |
| 8 | Width (pt) | many / occasional | CODE | as in the original, same place |
| 9 | Height (pt) | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: IMAGE

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | X (pt) | many / occasional | CODE | as in the original, same place |
| 6 | Y (pt) | many / occasional | CODE | as in the original, same place |
| 7 | Width (pt) | many / occasional | CODE | as in the original, same place |
| 8 | Height (pt) | many / occasional | CODE | as in the original, same place |
| 9 | Rotation | many / occasional | NOT BUILT | free rotation of placed objects (objects follow the page rotation only) |
| 10 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected: SIGNATURE

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bring to front | many / frequent | CODE | as in the original, same place |
| 2 | Send to back | many / frequent | CODE | as in the original, same place |
| 3 | Duplicate | many / frequent | CODE | as in the original, same place |
| 4 | Delete | many / frequent | CODE | as in the original, same place |
| 5 | Note "This is a visual electro…" | many / occasional | CODE | as in the original, same place |
| 6 | Place on every page | many / frequent | CODE | as in the original, same place |
| 7 | X (pt) | many / occasional | CODE | as in the original, same place |
| 8 | Y (pt) | many / occasional | CODE | as in the original, same place |
| 9 | Width (pt) | many / occasional | CODE | as in the original, same place |
| 10 | Height (pt) | many / occasional | CODE | as in the original, same place |
| 11 | Rotation | many / occasional | NOT BUILT | free rotation of placed objects (objects follow the page rotation only) |
| 12 | Opacity | many / occasional | CODE | as in the original, same place |

### PDF Editor: Right panel, object selected

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Redaction boxes are not selectable (only × Remove redaction box) | few / occasional | CODE | as in the original, same place |

### PDF Editor: Search bar (⌘F, replaces pages-panel header row, y 202)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Find text | many / frequent | CODE | as in the original, same place |
| 2 | Find | many / frequent | CODE | as in the original, same place |
| 3 | Previous match | many / frequent | CODE | as in the original, same place |
| 4 | Next match | many / frequent | CODE | as in the original, same place |
| 5 | Close search | many / frequent | CODE | as in the original, same place |

### PDF Editor: Status bar (y 835-873, above site status)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Previous page ˄ / Page n of N / Next page ˅ | many / frequent | CODE | as in the original, same place |
| 2 | Zoom NNN% | many / frequent | CODE | as in the original, same place |
| 3 | Current tool name (e.g. Select) | many / occasional | CODE | as in the original, same place |
| 4 | n selected | many / occasional | CODE | as in the original, same place |
| 5 | n page(s) with redactions (red) | many / occasional | CODE | as in the original, same place |
| 6 | No changes yet / Unsaved changes | many / frequent | CODE | as in the original, same place |
| 7 | Recovery copy saved in this browser / Recovery copy on | few / occasional | CODE | as in the original, same place |
| 8 | Recovery copy switch (44x24) | few / occasional | CODE | as in the original, same place |

### PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Draw | many / frequent | CODE | as in the original, same place |
| 2 | Type | many / frequent | CODE | as in the original, same place |
| 3 | Ink color | many / frequent | CODE | as in the original, same place |
| 4 | Signature drawing area (524x176 canvas) | many / frequent | CODE | as in the original, same place |
| 5 | Type your name | many / frequent | CODE | as in the original, same place |
| 6 | Clear | many / frequent | CODE | as in the original, same place |
| 7 | Note "This places an image of …" | many / frequent | CODE | as in the original, same place |
| 8 | Cancel | many / frequent | CODE | as in the original, same place |
| 9 | Place signature | many / frequent | CODE | as in the original, same place |
| 10 | Close (×) | many / frequent | CODE | as in the original, same place |

### PDF Editor: Dialog: EXPORT PDF (⌘S / Export PDF / File > Export)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Whole document | many / frequent | CODE | as in the original, same place |
| 2 | Some pages | many / occasional | CODE | as in the original, same place |
| 3 | Split | many / occasional | CODE | as in the original, same place |
| 4 | Flatten form fields (values become regular page content) | many / occasional | CODE | as in the original, same place |
| 5 | Remove metadata, attachments and scripts | few / occasional | CODE | as in the original, same place |
| 6 | Redaction warning "1 page has redactions. T…" | many / occasional | CODE | warning rewritten: pages are no longer rasterised |
| 7 | "The PDF is built on this…" | few / occasional | CODE | as in the original, same place |
| 8 | Cancel | many / frequent | CODE | as in the original, same place |
| 9 | Download PDF / Download ZIP | many / frequent | CODE | as in the original, same place |

### PDF Editor: Dialog: DOCUMENT PROPERTIES

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Title | many / occasional | CODE | as in the original, same place |
| 2 | Author | many / occasional | CODE | as in the original, same place |
| 3 | Subject | many / occasional | CODE | as in the original, same place |
| 4 | Keywords | many / occasional | CODE | as in the original, same place |
| 5 | METADATA (WRITTEN ON EXPORT) header + file facts above it | many / occasional | CODE | as in the original, same place |
| 6 | Remove all metadata, attached files and document scripts on export | many / occasional | CODE | as in the original, same place |
| 7 | Done | many / occasional | CODE | as in the original, same place |
| 8 | Close (×) | many / occasional | CODE | as in the original, same place |

### PDF Editor: Dialog: HEADER, FOOTER AND PAGE DECORATIONS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PAGE NUMBERS: Add page numbers | many / occasional | CODE | as in the original, same place |
| 2 | Page numbers: Text | many / occasional | CODE | as in the original, same place |
| 3 | Page numbers: Left / Centre / Right | many / occasional | CODE | as in the original, same place |
| 4 | Page numbers: Size | many / occasional | CODE | as in the original, same place |
| 5 | Page numbers colour | many / occasional | CODE | as in the original, same place |
| 6 | Page numbers: Top / Bottom | many / occasional | CODE | as in the original, same place |
| 7 | Page numbers: Start at | many / occasional | CODE | as in the original, same place |
| 8 | HEADER: Add header | many / occasional | CODE | as in the original, same place |
| 9 | Header: Text | many / occasional | CODE | as in the original, same place |
| 10 | Header: Left / Centre / Right | many / occasional | CODE | as in the original, same place |
| 11 | Header: Size | many / occasional | CODE | as in the original, same place |
| 12 | Header colour | many / occasional | CODE | as in the original, same place |
| 13 | FOOTER: Add footer | many / occasional | CODE | as in the original, same place |
| 14 | Footer: Text | many / occasional | CODE | as in the original, same place |
| 15 | Footer: Left / Centre / Right | many / occasional | CODE | as in the original, same place |
| 16 | Footer: Size | many / occasional | CODE | as in the original, same place |
| 17 | Footer colour | many / occasional | CODE | as in the original, same place |
| 18 | WATERMARK: Add a watermark | many / occasional | CODE | as in the original, same place |
| 19 | Watermark text | many / occasional | CODE | as in the original, same place |
| 20 | Watermark: Size | many / occasional | CODE | as in the original, same place |
| 21 | Watermark: Angle | many / occasional | CODE | as in the original, same place |
| 22 | Watermark: Opacity | many / occasional | CODE | as in the original, same place |
| 23 | Watermark colour | many / occasional | CODE | as in the original, same place |
| 24 | PAGE BORDER: Draw a border | many / occasional | CODE | as in the original, same place |
| 25 | Border: Width (pt) | many / occasional | CODE | as in the original, same place |
| 26 | Border: Inset (pt) | many / occasional | CODE | as in the original, same place |
| 27 | Border colour | many / occasional | CODE | as in the original, same place |
| 28 | BACKGROUND AND MARGINS: Background colour (painted under the page content) | many / occasional | CODE | as in the original, same place |
| 29 | Extra margin around every page (pt) | many / occasional | CODE | as in the original, same place |
| 30 | Done | many / occasional | CODE | as in the original, same place |
| 31 | Close (×) | many / occasional | CODE | as in the original, same place |

### PDF Editor: Dialog: PDF EDITOR HELP (Help > Shortcuts and limits)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | KEYBOARD SHORTCUTS (13 rows: V Select · E Edit existing text · T Add text · P Pen · H Highlight · R Rectangle · X Redact · ⌘Z/⌘⇧Z · ⌘C/⌘V/⌘D · Delete · Arrows nudge · ⌘F · ⌘S · ⌘+/-/0 · PgUp/PgDn · Esc) | few / occasional | CODE | as in the original, same place |
| 2 | WHAT IS SUPPORTED (4 paragraphs) | few / occasional | CODE | as in the original, same place |
| 3 | HONEST LIMITS (6 paragraphs) | few / occasional | CODE | as in the original, same place |
| 4 | Close | few / occasional | CODE | as in the original, same place |

### PDF Studio: Header (page grid view)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Undo | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 2 | Redo | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 3 | Smaller thumbnails | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 4 | Larger thumbnails | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 5 | Close | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 6 | Export PDF | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |

### PDF Studio: Page grid (x 264-1150, 160x252 cards)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Page card (thumbnail + number; selected = blue frame) | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 2 | Click = select; Shift-click = range; ⌘-click = add | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 3 | Drag to reorder (works: page 5 moved to first) | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 4 | Double-click a page = annotate or sign it | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 5 | Annotate page N (pencil icon on hover, bottom-right of card) | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 6 | Delete key deletes selected pages; ⌘A selects all | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 7 | Right-click: no context menu | few / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |

### PDF Studio: Right panel: PAGES / n PAGES SELECTED

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Rotate left | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 2 | Rotate right | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 3 | Duplicate | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 4 | Delete | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 5 | Move to start | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 6 | Move to end | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 7 | Reverse | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 8 | Blank page | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 9 | Extract selected to new PDF | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 10 | Select all | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 11 | Select none | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 12 | Hint "Drag pages to reorder. D…" | few / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |

### PDF Studio: Right panel: WATERMARK (collapsed section)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | WATERMARK ▸ (expand) | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 2 | Add text watermark | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |

### PDF Studio: Right panel: DOCUMENTS

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Document row (file name · pages · size) | many / occasional | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |
| 2 | Add PDFs or images | many / frequent | CODE | Organize page grid (View > Organize pages, Grid tab, ⌘⇧O) |

### PDF Studio: Annotate mode (double-click a page): left tool rail (x 255-300)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Select & move | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 2 | Text | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 3 | Highlight | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 4 | Underline | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 5 | Strikethrough | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 6 | Draw | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 7 | Rectangle | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 8 | Ellipse | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 9 | Line | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 10 | Arrow | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 11 | White-out (cover content) | many / occasional | CODE | White-out tool (W) in the tool row |
| 12 | Signature | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 13 | Image | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |

### PDF Studio: Annotate mode: header and right panel

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Undo (text button in header) | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 2 | PAGE n OF N | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 3 | Previous | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 4 | Next | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 5 | Done | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 6 | STYLE FOR NEW ANNOTATIONS: Color | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 7 | Line width | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 8 | Opacity | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 9 | Font size (Text tool) | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 10 | Bold (Text tool) | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 11 | SELECTED ANNOTATION: Text | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 12 | SELECTED ANNOTATION: Delete | many / frequent | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |
| 13 | ANNOTATIONS ON THIS PAGE (n): list (Rect / Highlight / Whiteout / Text …) | many / occasional | CODE | merged into the editor tool row (one annotate UI); "Annotate page N" opens the page in the editor |

### Tool pages: Word To PDF (/tools/docx-to-pdf/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Word To PDF: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | New file | many / frequent | CODE | generated directly as a PDF with real text (no print dialog) |
| 3 | Save as PDF | many / frequent | CODE | generated directly as a PDF with real text (no print dialog) |

### Tool pages: HTML To PDF (/tools/html-to-pdf/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | HTML To PDF: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Print / Save as PDF | few / occasional | CODE | Create PDF generates the file directly |
| 3 | html input | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 4 | SOURCE | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 5 | Text | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 6 | Markdown | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 7 | HTML | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 8 | Title (optional) | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 9 | Letter | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 10 | A4 | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |

### Tool pages: Images To PDF (/tools/images-to-pdf/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Images To PDF: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Add images | many / frequent | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 3 | Create PDF | many / frequent | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 4 | Move up | many / occasional | CODE | reorder/delete pages after creation (grid) |
| 5 | Move down | many / occasional | CODE | reorder/delete pages after creation (grid) |
| 6 | Remove | many / occasional | CODE | reorder/delete pages after creation (grid) |
| 7 | PAGE SETUP | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 8 | A4 | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 9 | Letter | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 10 | Legal | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 11 | A5 | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 12 | Fit image | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 13 | Auto | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 14 | Portrait | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 15 | Landscape | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 16 | Fit inside | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 17 | Fill page | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 18 | Margin | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |
| 19 | Image quality | many / occasional | CODE | Create PDF › From a file: page size, Fit image, orientation, placement, margin, quality |

### Tool pages: Markdown To PDF (/tools/markdown-to-pdf/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Markdown To PDF: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Print / Save as PDF | few / occasional | CODE | Create PDF generates the file directly |
| 3 | markdown input | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 4 | SOURCE | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 5 | Text | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 6 | Markdown | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 7 | HTML | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 8 | Title (optional) | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 9 | Letter | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 10 | A4 | few / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |

### Tool pages: Add Date To PDF (/tools/pdf-add-date/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Add Date To PDF: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Apply & download | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 4 | top left | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 5 | top center | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 6 | top right | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 7 | bottom left | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 8 | bottom center | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 9 | bottom right | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 10 | Pages | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 11 | Start numbering at | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 12 | Date | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 13 | Sans | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 14 | Serif | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 15 | Mono | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 16 | Text size | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 17 | Margin | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 18 | Color | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 19 | Color hex value | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |

### Tool pages: PDF Annotator (/tools/pdf-annotate/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Annotator: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / occasional | CODE | Organize grid view (same controls) |
| 3 | Redo | many / occasional | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / occasional | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / occasional | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / occasional | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / occasional | CODE | Organize grid view (same controls) |
| 8 | Page N | many / occasional | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: PDF Attachment Extractor (/tools/pdf-attachments/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Attachment Extractor: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Overview | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 4 | Pages (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 5 | Fonts (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 6 | Attachments (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 7 | Images & annotations | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 8 | Save | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |

### Tool pages: Bates Numbering (/tools/pdf-bates/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Bates Numbering: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Apply & download | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 4 | top left | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 5 | top center | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 6 | top right | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 7 | bottom left | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 8 | bottom center | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 9 | bottom right | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 10 | Pages | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 11 | Start numbering at | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 12 | Date | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 13 | Sans | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 14 | Serif | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 15 | Mono | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 16 | Bates prefix | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 17 | Digits | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 18 | Text size | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 19 | Margin | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 20 | Color | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 21 | Color hex value | few / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |

### Tool pages: PDF Booklet Maker (/tools/pdf-booklet/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Booklet Maker: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Download PDF | few / occasional | CODE | see the merged command |
| 4 | Same as pages A3 A4 A5 Letter Legal Tabloid | A5 \ | CODE | see the merged command |
| 5 | Margin (mm) | few / occasional | CODE | see the merged command |
| 6 | Gutter (mm) | few / occasional | CODE | see the merged command |

### Tool pages: Change PDF Password (/tools/pdf-change-password/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Change PDF Password: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Protect & download | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 4 | CURRENT PASSWORD | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 5 | Current password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 6 | Show current password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 7 | NEW PROTECTION | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 8 | New password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 9 | Show new password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 10 | Confirm password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 11 | Show confirm password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 12 | AES-256 (recommended) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 13 | AES-128 (older readers) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 14 | Restrict what readers can do | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 15 | Allow: Print | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 16 | Allow: Print at full quality | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 17 | Allow: Copy text and images | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 18 | Allow: Edit content | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 19 | Allow: Comment and annotate | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 20 | Allow: Fill in forms | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 21 | Allow: Insert, rotate or delete pages | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 22 | Allow: Screen readers & accessibility | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 23 | Owner password (optional) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 24 | Show owner password (optional) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |

### Tool pages: PDF Color Space Inspector (/tools/pdf-color-space/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Color Space Inspector: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Overview | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 4 | Pages (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 5 | Fonts (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 6 | Attachments (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 7 | Images & annotations | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |

### Tool pages: Compare PDFs (/tools/pdf-compare/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Compare PDFs: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Previous page | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 3 | Next page | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 4 | New comparison | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 5 | Original page N | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 6 | Changed page N | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 7 | VIEW | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 8 | Side | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 9 | Overlay | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 10 | Blink | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 11 | Diff | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 12 | PAGES · N CHANGED | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 13 | Page N N.N% | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 14 | Difference map for page 2 | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 15 | Difference map for page 1 | many / occasional | CODE | Tools > Compare files (Side / Overlay / Blink / Diff, % per page) + "Explain the differences with Claude" (AI) |
| 16 | Changed PDF opacity | many / occasional | CODE | Overlay view: Changed PDF opacity slider |

### Tool pages: Compress PDF (/tools/pdf-compress/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Compress PDF: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / frequent | CODE | dialog Close / Cancel |
| 3 | Compress | many / frequent | CODE | File > Reduce file size (result card: original / compressed / savings) |
| 4 | Optimize structure | many / occasional | CODE | File > Reduce file size (result card: original / compressed / savings) |
| 5 | Reduce to images | many / occasional | CODE | Reduce file size presets 96/144/200 dpi: images downsampled, text kept (replaces "reduce to images") |
| 6 | Download | many / frequent | CODE | File > Reduce file size (result card: original / compressed / savings) |
| 7 | 72 | many / occasional | CODE | Reduce file size presets 96/144/200 dpi: images downsampled, text kept (replaces "reduce to images") |
| 8 | 96 | many / occasional | CODE | Reduce file size presets 96/144/200 dpi: images downsampled, text kept (replaces "reduce to images") |
| 9 | 120 | many / occasional | CODE | Reduce file size presets 96/144/200 dpi: images downsampled, text kept (replaces "reduce to images") |
| 10 | 150 | many / occasional | CODE | Reduce file size presets 96/144/200 dpi: images downsampled, text kept (replaces "reduce to images") |
| 11 | 200 | many / occasional | CODE | Reduce file size presets 96/144/200 dpi: images downsampled, text kept (replaces "reduce to images") |
| 12 | JPEG quality | many / occasional | CODE | Reduce file size presets 96/144/200 dpi: images downsampled, text kept (replaces "reduce to images") |

### Tool pages: Crop PDF (/tools/pdf-crop/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Crop PDF: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Download PDF | many / occasional | CODE | inspector Crop + Apply to all pages |
| 4 | Top (mm) | many / occasional | CODE | inspector crop fields (pt) |
| 5 | Right (mm) | many / occasional | CODE | inspector crop fields (pt) |
| 6 | Bottom (mm) | many / occasional | CODE | inspector crop fields (pt) |
| 7 | Left (mm) | many / occasional | CODE | inspector crop fields (pt) |
| 8 | Detect white margins | many / occasional | CODE | inspector › Detect white margins |
| 9 | Pages | many / occasional | CODE | inspector Crop + Apply to all pages |

### Tool pages: Remove Pages By Range (/tools/pdf-delete-blank/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Remove Pages By Range: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Remove N pages | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 4 | Page N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 5 | SPLIT MODE | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 6 | Pick | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 7 | Remove | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 8 | Ranges | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 9 | Each | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 10 | Every N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 11 | Or type pages | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 12 | All | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 13 | None | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 14 | Odd | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 15 | Even | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 16 | OUTPUT | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |

### Tool pages: Delete Pages (/tools/pdf-delete-pages/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Delete Pages: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / frequent | CODE | Organize grid view (same controls) |
| 3 | Redo | many / frequent | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / frequent | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / frequent | CODE | Organize grid view (same controls) |
| 8 | Page N | many / frequent | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: Duplicate Pages (/tools/pdf-duplicate/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Duplicate Pages: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / occasional | CODE | Organize grid view (same controls) |
| 3 | Redo | many / occasional | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / occasional | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / occasional | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / occasional | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / occasional | CODE | Organize grid view (same controls) |
| 8 | Page N | many / occasional | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: Extract Odd Or Even Pages (/tools/pdf-extract-odd-even/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Extract Odd Or Even Pages: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Extract | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 4 | Page N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 5 | SPLIT MODE | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 6 | Pick | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 7 | Remove | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 8 | Ranges | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 9 | Each | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 10 | Every N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 11 | Or type pages | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 12 | All | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 13 | None | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 14 | Odd | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 15 | Even | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 16 | OUTPUT | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 17 | Choose file | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |

### Tool pages: Extract Pages (/tools/pdf-extract/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Extract Pages: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / frequent | CODE | dialog Close / Cancel |
| 3 | Extract | many / frequent | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 4 | Page N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 5 | SPLIT MODE | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 6 | Pick | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 7 | Remove | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 8 | Ranges | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 9 | Each | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 10 | Every N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 11 | Or type pages | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 12 | All | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 13 | None | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 14 | Odd | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 15 | Even | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 16 | OUTPUT | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 17 | Choose file | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |

### Tool pages: Flatten PDF Form (/tools/pdf-flatten/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Flatten PDF Form: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Flatten & download | many / occasional | CODE | Export › Flatten form fields |

### Tool pages: PDF Font Inspector (/tools/pdf-fonts/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Font Inspector: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Overview | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 4 | Pages (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 5 | Fonts (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 6 | Attachments (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 7 | Images & annotations | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |

### Tool pages: PDF Header & Footer (/tools/pdf-header-footer/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Header & Footer: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Apply & download | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 4 | top left | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 5 | top center | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 6 | top right | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 7 | bottom left | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 8 | bottom center | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 9 | bottom right | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 10 | Pages | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 11 | Start numbering at | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 12 | Date | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 13 | Sans | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 14 | Serif | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 15 | Mono | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 16 | Text size | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 17 | Margin | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 18 | Color | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 19 | Color hex value | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |

### Tool pages: Extract PDF Images (/tools/pdf-images/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Extract PDF Images: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Download all as ZIP | many / occasional | CODE | File > Export as > Embedded images (ZIP) |
| 4 | Download image-001.jpg | many / occasional | CODE | File > Export as > Embedded images (ZIP) |
| 5 | Download image-002.jpg | many / occasional | CODE | File > Export as > Embedded images (ZIP) |
| 6 | Download image-003.jpg | many / occasional | CODE | File > Export as > Embedded images (ZIP) |
| 7 | Download image-004.jpg | many / occasional | CODE | File > Export as > Embedded images (ZIP) |

### Tool pages: PDF Metadata (/tools/pdf-inspector/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Metadata: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Metadata | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 4 | Remove metadata | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 5 | Size analysis | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 6 | Title | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 7 | Author | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 8 | Subject | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 9 | Keywords (comma-separated) | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 10 | Creator (app that made the original) | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 11 | Producer (app that wrote the PDF) | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 12 | Save PDF with this metadata | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 13 | DOCUMENT | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |

### Tool pages: Merge Front & Back Scans (/tools/pdf-interleave/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Merge Front & Back Scans: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Download PDF | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 4 | Reverse the back pages (scanned last page first) | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 5 | Swap fronts and backs | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |

### Tool pages: Add Margins To PDF (/tools/pdf-margins/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Add Margins To PDF: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Download PDF | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 4 | Top (mm) | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 5 | Right (mm) | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 6 | Bottom (mm) | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 7 | Left (mm) | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 8 | Enlarge pages | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 9 | Keep size, shrink content | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 10 | Pages | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |

### Tool pages: Merge PDF (/tools/pdf-merge/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Merge PDF: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Add PDFs | many / frequent | CODE | File > Add pages from PDF (merge) / drop several files |
| 3 | Merge N files | many / frequent | CODE | File > Add pages from PDF (merge) / drop several files |
| 4 | Page range for <file> | many / occasional | AI | Ask Claude ("keep pages 1-2 of form.pdf") → apply_edits delete_pages; or delete pages in the grid |
| 5 | Move up | many / occasional | CODE | reorder/delete the added pages by drag or in the grid |
| 6 | Move down | many / occasional | CODE | reorder/delete the added pages by drag or in the grid |
| 7 | Remove | many / occasional | CODE | reorder/delete the added pages by drag or in the grid |

### Tool pages: N-Up PDF (Pages Per Sheet) (/tools/pdf-n-up/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | N-Up PDF (Pages Per Sheet): page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Download PDF | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 4 | 2 | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 5 | 4 | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 6 | 6 | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 7 | 8 | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 8 | 9 | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 9 | 16 | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 10 | Same as pages A3 A4 A5 Letter Legal Tabloid | A5 \ | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 11 | Auto | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 12 | Portrait | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 13 | Landscape | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 14 | Margin (mm) | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 15 | Gap (mm) | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 16 | Across ⟶ | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 17 | Down ↓ | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 18 | Pages | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 19 | Draw a thin border around each page | few / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |

### Tool pages: Page Organizer (/tools/pdf-organizer/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Page Organizer: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / frequent | CODE | Organize grid view (same controls) |
| 3 | Redo | many / frequent | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / frequent | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / frequent | CODE | Organize grid view (same controls) |
| 8 | Page N | many / frequent | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: PDF Page Counter (/tools/pdf-page-counter/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Page Counter: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Overview | many / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 4 | Pages (N) | many / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 5 | Fonts (N) | many / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 6 | Attachments (N) | many / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 7 | Images & annotations | many / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |

### Tool pages: PDF Page Size & Orientation (/tools/pdf-page-dimensions/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Page Size & Orientation: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Overview | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 4 | Pages (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 5 | Fonts (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 6 | Attachments (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 7 | Images & annotations | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |

### Tool pages: Add Page Numbers (/tools/pdf-page-numbers/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Add Page Numbers: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Add numbers & download | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 4 | Format | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 5 | {n} | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 6 | Page {n} | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 7 | Page {n} of {total} | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 8 | {n} / {total} | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 9 | — {n} — | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 10 | Start at | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 11 | Pages | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 12 | Number color | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 13 | Number color hex value | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 14 | Font size | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 15 | Margin | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 16 | top left | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 17 | top center | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 18 | top right | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 19 | bottom left | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 20 | bottom center | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 21 | bottom right | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |

### Tool pages: PDF Presentation Mode (/tools/pdf-presentation/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Presentation Mode: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Full screen | few / occasional | CODE | View > Presentation mode (F5): ← →, F full screen, Esc |
| 4 | Previous slide | few / occasional | CODE | View > Presentation mode (F5): ← →, F full screen, Esc |
| 5 | Next slide | few / occasional | CODE | View > Presentation mode (F5): ← →, F full screen, Esc |

### Tool pages: Protect PDF (/tools/pdf-protect/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Protect PDF: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Protect & download | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 4 | PROTECTION | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 5 | Password | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 6 | Show password | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 7 | Confirm password | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 8 | Show confirm password | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 9 | AES-256 (recommended) | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 10 | AES-128 (older readers) | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 11 | Restrict what readers can do | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |

### Tool pages: Redact PDF (Secure) (/tools/pdf-redact/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Redact PDF (Secure): page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Previous page | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 3 | Next page | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 4 | Close | many / occasional | CODE | dialog Close / Cancel |
| 5 | Export redacted PDF | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 6 | FIND & REDACT | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 7 | Text to redact | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 8 | Mark | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 9 | THIS PAGE · N | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 10 | EXPORT | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 11 | 150 DPI | many / occasional | REMOVED | not needed: redaction no longer rasterises pages (the defect this option configured) |
| 12 | 200 | many / occasional | REMOVED | not needed: redaction no longer rasterises pages (the defect this option configured) |
| 13 | 300 | many / occasional | REMOVED | not needed: redaction no longer rasterises pages (the defect this option configured) |
| 14 | Flatten every page (removes all text, links and hidden data) | many / occasional | REMOVED | not needed: redaction no longer rasterises pages (the defect this option configured) |
| 15 | Remove box N | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |
| 16 | Clear all pages | many / occasional | CODE | Redact tool (X) + Find & redact panel (words, patterns, Claude PII finder) |

### Tool pages: Remove PDF Metadata (/tools/pdf-remove-metadata/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Remove PDF Metadata: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Metadata | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 4 | Remove metadata | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 5 | Size analysis | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 6 | Remove all & download | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |

### Tool pages: Reorder Pages (/tools/pdf-reorder/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Reorder Pages: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / frequent | CODE | Organize grid view (same controls) |
| 3 | Redo | many / frequent | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / frequent | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / frequent | CODE | Organize grid view (same controls) |
| 8 | Page N | many / frequent | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: Resize PDF Pages (/tools/pdf-resize/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Resize PDF Pages: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Download PDF | many / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 4 | A3 A4 A5 Letter Legal Tabloid | Letter \ | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 5 | Auto | many / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 6 | Portrait | many / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 7 | Landscape | many / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 8 | Margin (mm) | many / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |
| 9 | Pages | many / occasional | CODE | Page > Page setup (Resize, Margins, N-up, Booklet, Front & back scans) |

### Tool pages: Restrict PDF Permissions (/tools/pdf-restrict/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Restrict PDF Permissions: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Restrict & download | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 4 | PROTECTION | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 5 | Open password (optional) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 6 | Show open password (optional) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 7 | Confirm password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 8 | Show confirm password | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 9 | AES-256 (recommended) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 10 | AES-128 (older readers) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 11 | Restrict what readers can do | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 12 | Allow: Print | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 13 | Allow: Print at full quality | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 14 | Allow: Copy text and images | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 15 | Allow: Edit content | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 16 | Allow: Comment and annotate | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 17 | Allow: Fill in forms | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 18 | Allow: Insert, rotate or delete pages | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 19 | Allow: Screen readers & accessibility | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 20 | Owner password (optional) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 21 | Show owner password (optional) | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 22 | Protect & download | few / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |

### Tool pages: Reverse Pages (/tools/pdf-reverse/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Reverse Pages: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / occasional | CODE | Organize grid view (same controls) |
| 3 | Redo | many / occasional | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / occasional | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / occasional | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / occasional | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / occasional | CODE | Organize grid view (same controls) |
| 8 | Page N | many / occasional | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: Rotate Pages (/tools/pdf-rotate/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Rotate Pages: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / frequent | CODE | Organize grid view (same controls) |
| 3 | Redo | many / frequent | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / frequent | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / frequent | CODE | Organize grid view (same controls) |
| 8 | Page N | many / frequent | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: PDF Screenshot (/tools/pdf-screenshot/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Screenshot: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Capture | many / occasional | CODE | File > Export as > Snapshot of an area |
| 3 | Close | many / occasional | CODE | dialog Close / Cancel |
| 4 | Zoom out | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 5 | Zoom in | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 6 | Fit width | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 7 | Previous page | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 8 | Page number | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 9 | Next page | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 10 | Search in document | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 11 | Find | few / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |

### Tool pages: Sign PDF (/tools/pdf-sign/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Sign PDF: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Undo | many / frequent | CODE | Organize grid view (same controls) |
| 3 | Redo | many / frequent | CODE | Organize grid view (same controls) |
| 4 | Smaller thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 5 | Larger thumbnails | many / frequent | CODE | grid card size (⌘+/⌘− in the grid: PE.orgZoom) |
| 6 | Close | many / frequent | CODE | dialog Close / Cancel |
| 7 | Export PDF | many / frequent | CODE | Organize grid view (same controls) |
| 8 | Page N | many / frequent | CODE | Organize grid view (same controls) |
| 9 | Annotate page N | many / occasional | CODE | Organize grid view (same controls) |
| 10 | PAGES | many / occasional | CODE | Organize grid view (same controls) |
| 11 | Rotate left | many / occasional | CODE | Organize grid view (same controls) |
| 12 | Rotate right | many / occasional | CODE | Organize grid view (same controls) |
| 13 | Duplicate | many / occasional | CODE | Organize grid view (same controls) |
| 14 | Delete | many / occasional | CODE | Organize grid view (same controls) |
| 15 | Move to start | many / occasional | CODE | Organize grid view (same controls) |
| 16 | Move to end | many / occasional | CODE | Organize grid view (same controls) |
| 17 | Reverse | many / occasional | CODE | Organize grid view (same controls) |
| 18 | Blank page | many / occasional | CODE | Organize grid view (same controls) |
| 19 | Extract selected to new PDF | many / occasional | CODE | Organize grid view (same controls) |
| 20 | Select all | many / occasional | CODE | Organize grid view (same controls) |
| 21 | Select none | many / occasional | CODE | Organize grid view (same controls) |
| 22 | WATERMARK | many / occasional | CODE | Organize grid view (same controls) |
| 23 | DOCUMENTS | many / occasional | CODE | Organize grid view (same controls) |
| 24 | Add PDFs or images | many / occasional | CODE | Organize grid view (same controls) |

### Tool pages: PDF Size Analyzer (/tools/pdf-size-analyzer/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Size Analyzer: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Metadata | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 4 | Remove metadata | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |
| 5 | Size analysis | many / occasional | CODE | Document properties (Description edit, privacy scrub, Size analysis); "Suggest with Claude" for title/subject/keywords = AI |

### Tool pages: Split PDF (/tools/pdf-split/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Split PDF: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / frequent | CODE | dialog Close / Cancel |
| 3 | Extract | many / frequent | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 4 | Page N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 5 | SPLIT MODE | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 6 | Pick | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 7 | Remove | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 8 | Ranges | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 9 | Each | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 10 | Every N | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 11 | Or type pages | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 12 | All | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 13 | None | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 14 | Odd | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 15 | Even | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 16 | OUTPUT | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 17 | Split | many / frequent | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 18 | Pages per file | many / occasional | CODE | Export › Split (every N, ranges, bookmarks, file size) / Some pages; ZIP for several files |
| 19 | Ranges (one file each) | many / occasional | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |
| 20 | Remove N pages | many / frequent | CODE | Export › Some pages (ranges, "odd", "even") / Split; pick or remove pages in the grid |

### Tool pages: PDF Structure Inspector (/tools/pdf-structure/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Structure Inspector: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Overview | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 4 | Pages (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 5 | Fonts (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 6 | Attachments (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 7 | Images & annotations | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |

### Tool pages: PDF To HTML (/tools/pdf-to-html/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF To HTML: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Copy HTML | few / occasional | CODE | Export as HTML › Copy HTML |
| 4 | Download .html | few / occasional | CODE | File > Export as > HTML |
| 5 | Choose file | few / occasional | CODE | File > Export as > HTML |

### Tool pages: PDF To Images (/tools/pdf-to-images/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF To Images: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / frequent | CODE | dialog Close / Cancel |
| 3 | Convert N pages | many / frequent | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 4 | PNG (lossless) | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 5 | JPEG (smaller) | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 6 | WebP | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 7 | 72 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 8 | 150 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 9 | 200 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 10 | 300 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 11 | Pages | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |

### Tool pages: PDF To Jpg (/tools/pdf-to-jpg/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF To Jpg: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / frequent | CODE | dialog Close / Cancel |
| 3 | Convert N pages | many / frequent | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 4 | PNG (lossless) | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 5 | JPEG (smaller) | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 6 | WebP | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 7 | 72 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 8 | 150 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 9 | 200 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 10 | 300 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 11 | Quality | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 12 | Pages | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |

### Tool pages: PDF To Png (/tools/pdf-to-png/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF To Png: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Convert N pages | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 4 | PNG (lossless) | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 5 | JPEG (smaller) | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 6 | WebP | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 7 | 72 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 8 | 150 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 9 | 200 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 10 | 300 DPI | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 11 | Pages | many / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |

### Tool pages: PDF To Text (/tools/pdf-to-text/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF To Text: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Copy | many / occasional | CODE | Export as text › Copy (clipboard; says so if the host blocks it) |
| 4 | Download .txt | many / occasional | CODE | File > Export as > Text (page-break markers) |
| 5 | Mark page breaks | many / occasional | CODE | File > Export as > Text (page-break markers) |
| 6 | Extracted text | many / occasional | CODE | File > Export as > Text (page-break markers) |

### Tool pages: PDF To Webp (/tools/pdf-to-webp/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF To Webp: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Convert N pages | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 4 | PNG (lossless) | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 5 | JPEG (smaller) | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 6 | WebP | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 7 | 72 DPI | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 8 | 150 DPI | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 9 | 200 DPI | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 10 | 300 DPI | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 11 | Quality | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |
| 12 | Pages | few / occasional | CODE | File > Export as > Images (PNG / JPEG / WebP, 72–300 DPI, quality, pages) |

### Tool pages: Unlock PDF (/tools/pdf-unlock/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Unlock PDF: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / frequent | CODE | dialog Close / Cancel |
| 3 | Unlock & download | many / frequent | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 4 | PASSWORD | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 5 | PDF password | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |
| 6 | Show pdf password | many / occasional | CODE | File > Protect (AES-256 R6 / AES-128, permissions, owner password); opening asks for the password; Remove protection |

### Tool pages: PDF Version Checker (/tools/pdf-version/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Version Checker: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Overview | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 4 | Pages (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 5 | Fonts (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 6 | Attachments (N) | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |
| 7 | Images & annotations | few / occasional | CODE | Document properties tabs (Pages, Fonts, Attachments + Save, Images & colour spaces, Size) |

### Tool pages: PDF Viewer (/tools/pdf-viewer/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Viewer: page itself (tool entry) | many / frequent | CODE | launcher alias → the command that replaces the page |
| 2 | Capture | many / frequent | CODE | File > Export as > Snapshot of an area |
| 3 | Close | many / frequent | CODE | dialog Close / Cancel |
| 4 | Zoom out | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 5 | Zoom in | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 6 | Fit width | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 7 | Previous page | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 8 | Page number | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 9 | Next page | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 10 | Search in document | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 11 | Find | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 12 | Close results | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |
| 13 | Page N · N× …uick brown fox jumps over the lazy dog. SECRET-N Line N on page N. The quick brown fox jumps over the lazy | many / occasional | CODE | the editor view (zoom, fit, page nav, ⌘F search with results) |

### Tool pages: Add Watermark (/tools/pdf-watermark/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Add Watermark: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |
| 3 | Add watermark & download | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 4 | Text | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 5 | CONFIDENTIAL | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 6 | DRAFT | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 7 | COPY | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 8 | SAMPLE | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 9 | DO NOT COPY | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 10 | APPROVED | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 11 | Watermark color | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 12 | Watermark color hex value | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 13 | Pages | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 14 | Size | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 15 | Opacity | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |
| 16 | Angle | many / occasional | CODE | Page > Header, footer, page numbers, watermark… (tokens {date} {time} {file} {bates}); "Suggest with Claude" = AI |

### Tool pages: PDF Word Counter (/tools/pdf-word-counter/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | PDF Word Counter: page itself (tool entry) | few / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Close | many / occasional | CODE | dialog Close / Cancel |

### Tool pages: Powerpoint To PDF (/tools/pptx-to-pdf/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Powerpoint To PDF: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | New file | many / occasional | CODE | generated directly as a PDF with real text (no print dialog) |
| 3 | Save as PDF | many / occasional | CODE | generated directly as a PDF with real text (no print dialog) |

### Tool pages: Text To PDF (/tools/text-to-pdf/)

| # | control (original) | quadrant | status | where / how |
|---|---|---|---|---|
| 1 | Text To PDF: page itself (tool entry) | many / occasional | CODE | launcher alias → the command that replaces the page |
| 2 | Print / Save as PDF | many / occasional | CODE | Create PDF generates the file directly |
| 3 | Download PDF | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 4 | text input | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 5 | SOURCE | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 6 | Text | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 7 | Markdown | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 8 | HTML | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 9 | Title (optional) | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 10 | Letter | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 11 | A4 | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 12 | PDF LAYOUT | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 13 | Sans | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 14 | Serif | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 15 | Mono | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 16 | Font size | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 17 | Margins | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |
| 18 | Page numbers | many / occasional | CODE | Create PDF dialog (Markdown / HTML / Text / From a file, title, paper, font, size, margins, page numbers) |

## Quadrant-one test matrix (many users + frequent: every row)

| # | section | control | status | test (entries · cases) | result |
|---|---|---|---|---|---|
| 3 | Shell: Left sidebar (x 0-247, full height) | Search everything ⌘K | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 3 | Shell: Tool header bar (x 248-1440, y 0-55, 56 p | Tool title (H1, upper-case, e.g. MERGE PDF) | CODE | t_ui (renders in en/zh, light/dark, 6 widths) | covered by the suite (all its checks pass) |
| 6 | Shell: Tool header bar (x 248-1440, y 0-55, 56 p | Primary action button (right, black, e.g. Merge / Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 7 | Shell: Tool header bar (x 248-1440, y 0-55, 56 p | Secondary action (Close / New file / Add PDFs / Undo / Redo) | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 1 | Shell: Drop zone (empty state, centred card 830x | DROP PDFS TO … (title) + one-line explanation | CODE | t_* (file chooser), t_misc (drop anywhere, paste), t_files (password prompt) | covered by the suite (all its checks pass) |
| 2 | Shell: Drop zone (empty state, centred card 830x | Choose file(s) | CODE | t_* (file chooser), t_misc (drop anywhere, paste), t_files (password prompt) | covered by the suite (all its checks pass) |
| 4 | Shell: Drop zone (empty state, centred card 830x | Drag-and-drop a file anywhere on the card | CODE | t_* (file chooser), t_misc (drop anywhere, paste), t_files (password prompt) | covered by the suite (all its checks pass) |
| 1 | Shell: Status bar (bottom, y 873-900, 27 px) | Left: state text (e.g. "6 pages · 4 selected", "Add PDFs to  | CODE | t_misc (page number box), t_ai (recovery copy restore after reload), t_misc (storage blocked message) | covered by the suite (all its checks pass) |
| 1 | Shell: Command palette (⌘K, modal 720x255 at y 1 | Search input | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 2 | Shell: Command palette (⌘K, modal 720x255 at y 1 | Results grouped under TOOLS: icon, name, one-line descriptio | CODE | t_misc (launcher aliases), t_ai (fall-through to Ask Claude) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Start screen (no file) | Choose files (PDF, several at once) | CODE | t_* (file chooser), t_misc (drop anywhere, paste), t_files (password prompt) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Header (tool bar of the page) | Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Menu bar (y 116, x 256-494) | File | CODE | t_misc (every enabled menu item clicked: something visible happens, no page errors) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Menu bar (y 116, x 256-494) | Edit | CODE | t_misc (every enabled menu item clicked: something visible happens, no page errors) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Menu bar (y 116, x 256-494) | View | CODE | t_misc (every enabled menu item clicked: something visible happens, no page errors) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Menu bar (y 116, x 256-494) | Page | CODE | t_misc (every enabled menu item clicked: something visible happens, no page errors) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Menu bar (y 116, x 256-494) | Help | CODE | t_misc (every enabled menu item clicked: something visible happens, no page errors) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Menu File ▾ (240 px wide drop-down) | Open PDF… | CODE | t_* (file chooser), t_misc (drop anywhere, paste), t_files (password prompt) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Menu File ▾ (240 px wide drop-down) | Export / download PDF… | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Copy | CODE | t_misc (every enabled menu item clicked: something visible happens, no page errors) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Paste | CODE | t_misc (every enabled menu item clicked: something visible happens, no page errors) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 8 | PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Search… | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Menu View ▾ (240 px wide drop-down) | Zoom in | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Menu View ▾ (240 px wide drop-down) | Zoom out | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Menu View ▾ (240 px wide drop-down) | Fit width | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Menu Page ▾ (240 px wide drop-down) | Delete page | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Menu Page ▾ (240 px wide drop-down) | Rotate right | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Menu Page ▾ (240 px wide drop-down) | Rotate left | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Toolbar row 1 (y 116, right of menus | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Toolbar row 1 (y 116, right of menus | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Toolbar row 1 (y 116, right of menus | Zoom out | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Toolbar row 1 (y 116, right of menus | Zoom percentage (reset to 100%) | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Toolbar row 1 (y 116, right of menus | Zoom in | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Toolbar row 1 (y 116, right of menus | Fit width | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 8 | PDF Editor: Toolbar row 1 (y 116, right of menus | Search text | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Tool row (y 158, 32x32 icons, then h | Select and move | CODE | t_edit (click/shift-click select, drag move, handles resize, Shift+Arrow nudge, Esc) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Tool row (y 158, 32x32 icons, then h | Edit existing text | CODE | t_edit (hit box, inline edit, erase original verified absent) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Tool row (y 158, 32x32 icons, then h | Add text | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 7 | PDF Editor: Tool row (y 158, 32x32 icons, then h | Highlight area | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 14 | PDF Editor: Tool row (y 158, 32x32 icons, then h | Comment | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 18 | PDF Editor: Tool row (y 158, 32x32 icons, then h | Add signature | CODE | t_forms (draw, type, place on every page; images verified on all pages) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Pages panel (left, x 248-436) | PAGES · N (header) | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Pages panel (left, x 248-436) | Rotate selected pages left | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Pages panel (left, x 248-436) | Rotate selected pages right | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Pages panel (left, x 248-436) | Delete selected pages | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Pages panel (left, x 248-436) | Page thumbnail (156x152; number, "N edits" badge, redaction  | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Pages panel (left, x 248-436) | Thumbnail: click = go to page; Shift-click = range select | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 7 | PDF Editor: Pages panel (left, x 248-436) | Thumbnail: drag to reorder | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 9 | PDF Editor: Pages panel (left, x 248-436) | Thumbnail hover/right-click: Delete page N | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Canvas (centre, x 437-1140) | Page canvas (pdf.js render; continuous column, grey grid bac | CODE | t_view (continuous/single/two-page, PageDown), t_robust (500 pages lazy canvases) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Canvas (centre, x 437-1140) | Edit-text hit boxes (one per text line, aria "Edit text: …", | CODE | t_edit (hit box, inline edit, erase original verified absent) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Canvas (centre, x 437-1140) | Inline text editor (textarea over the object) | CODE | t_edit (hit box, inline edit, erase original verified absent) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Canvas (centre, x 437-1140) | Selection frame with 8 handles + rotate handle | CODE | t_edit (click/shift-click select, drag move, handles resize, Shift+Arrow nudge, Esc) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Canvas (centre, x 437-1140) | Comment icon (22x22 note) | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 9 | PDF Editor: Canvas (centre, x 437-1140) | Esc: deselect, back to Select | CODE | t_edit (click/shift-click select, drag move, handles resize, Shift+Arrow nudge, Esc) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, nothing selected (x 114 | PAGE n OF N (header) + size "595.3 × 841.9 pt (210 × 297 mm) | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, nothing selected (x 114 | CROP (points trimmed from each edge): Top | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, tool active: TEXT SETTI | Colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, tool active: TEXT SETTI | Font | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, tool active: TEXT SETTI | Size (pt) | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, tool active: HIGHLIGHT  | Highlight colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: TEXT ( | Bring to front | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: TEXT ( | Send to back | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: TEXT ( | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: TEXT ( | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Right panel, object selected: TEXT ( | Text | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Right panel, object selected: TEXT ( | Font | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 7 | PDF Editor: Right panel, object selected: TEXT ( | Size (pt) | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 8 | PDF Editor: Right panel, object selected: TEXT ( | Bold | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 15 | PDF Editor: Right panel, object selected: TEXT ( | Text colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: TEXT ( | Bring to front | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: TEXT ( | Send to back | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: TEXT ( | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: TEXT ( | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Right panel, object selected: TEXT ( | Text | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Right panel, object selected: TEXT ( | Font | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 7 | PDF Editor: Right panel, object selected: TEXT ( | Size (pt) | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 8 | PDF Editor: Right panel, object selected: TEXT ( | Text colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 9 | PDF Editor: Right panel, object selected: TEXT ( | Line spacing | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 10 | PDF Editor: Right panel, object selected: TEXT ( | Background box | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 11 | PDF Editor: Right panel, object selected: TEXT ( | Background colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 12 | PDF Editor: Right panel, object selected: TEXT ( | Also erase the original from the file | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 13 | PDF Editor: Right panel, object selected: TEXT ( | Opacity | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 14 | PDF Editor: Right panel, object selected: TEXT ( | X (pt) | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 15 | PDF Editor: Right panel, object selected: TEXT ( | Y (pt) | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 16 | PDF Editor: Right panel, object selected: TEXT ( | Width (pt) | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 17 | PDF Editor: Right panel, object selected: TEXT ( | Height (pt) | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: DRAWIN | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: DRAWIN | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: DRAWIN | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: DRAWIN | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Right panel, object selected: DRAWIN | Colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: HIGHLI | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: HIGHLI | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: HIGHLI | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: HIGHLI | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Right panel, object selected: HIGHLI | Colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: RECTAN | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: RECTAN | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: RECTAN | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: RECTAN | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: LINE / | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: LINE / | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: LINE / | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: LINE / | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 7 | PDF Editor: Right panel, object selected: LINE / | Colour | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: COMMEN | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: COMMEN | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: COMMEN | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: COMMEN | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Right panel, object selected: COMMEN | Comment | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: LINK | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: LINK | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: LINK | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: LINK | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Right panel, object selected: LINK | Link address | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: IMAGE | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: IMAGE | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: IMAGE | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: IMAGE | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Right panel, object selected: SIGNAT | Bring to front | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Right panel, object selected: SIGNAT | Send to back | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Right panel, object selected: SIGNAT | Duplicate | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Right panel, object selected: SIGNAT | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Right panel, object selected: SIGNAT | Place on every page | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Search bar (⌘F, replaces pages-panel | Find text | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Search bar (⌘F, replaces pages-panel | Find | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Search bar (⌘F, replaces pages-panel | Previous match | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Search bar (⌘F, replaces pages-panel | Next match | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Search bar (⌘F, replaces pages-panel | Close search | CODE | t_view (⌘F, Enter, next, Esc, highlights), t_ai (OCR text searchable) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Status bar (y 835-873, above site st | Previous page ˄ / Page n of N / Next page ˅ | CODE | t_misc (page number box), t_ai (recovery copy restore after reload), t_misc (storage blocked message) | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Status bar (y 835-873, above site st | Zoom NNN% | CODE | t_view (buttons, ⌘−, Ctrl+0, % reset, fit width/page) | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Status bar (y 835-873, above site st | No changes yet / Unsaved changes | CODE | t_misc (page number box), t_ai (recovery copy restore after reload), t_misc (storage blocked message) | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Draw | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Type | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Ink color | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 4 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Signature drawing area (524x176 canvas) | CODE | t_forms (draw, type, place on every page; images verified on all pages) | covered by the suite (all its checks pass) |
| 5 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Type your name | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 6 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Clear | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 7 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Note "This places an image of your signature on the page. It | CODE | t_forms (draw, type, place on every page; images verified on all pages) | covered by the suite (all its checks pass) |
| 8 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Cancel | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 9 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Place signature | CODE | t_forms (draw, type, place on every page; images verified on all pages) | covered by the suite (all its checks pass) |
| 10 | PDF Editor: Dialog: ADD SIGNATURE (modal 524 wid | Close (×) | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 1 | PDF Editor: Dialog: EXPORT PDF (⌘S / Export PDF  | Whole document | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 8 | PDF Editor: Dialog: EXPORT PDF (⌘S / Export PDF  | Cancel | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 9 | PDF Editor: Dialog: EXPORT PDF (⌘S / Export PDF  | Download PDF / Download ZIP | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 1 | PDF Studio: Header (page grid view) | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 2 | PDF Studio: Header (page grid view) | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 6 | PDF Studio: Header (page grid view) | Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 1 | PDF Studio: Page grid (x 264-1150, 160x252 cards | Page card (thumbnail + number; selected = blue frame) | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 2 | PDF Studio: Page grid (x 264-1150, 160x252 cards | Click = select; Shift-click = range; ⌘-click = add | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | PDF Studio: Page grid (x 264-1150, 160x252 cards | Drag to reorder (works: page 5 moved to first) | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | PDF Studio: Right panel: PAGES / n PAGES SELECTE | Rotate left | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 2 | PDF Studio: Right panel: PAGES / n PAGES SELECTE | Rotate right | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 4 | PDF Studio: Right panel: PAGES / n PAGES SELECTE | Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 9 | PDF Studio: Right panel: PAGES / n PAGES SELECTE | Extract selected to new PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 2 | PDF Studio: Right panel: DOCUMENTS | Add PDFs or images | CODE | t_org (merge form.pdf + scan.pdf: fields, outline, 0 new warnings) | covered by the suite (all its checks pass) |
| 1 | PDF Studio: Annotate mode (double-click a page): | Select & move | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 2 | PDF Studio: Annotate mode (double-click a page): | Text | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 3 | PDF Studio: Annotate mode (double-click a page): | Highlight | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 12 | PDF Studio: Annotate mode (double-click a page): | Signature | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 1 | PDF Studio: Annotate mode: header and right pane | Undo (text button in header) | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 2 | PDF Studio: Annotate mode: header and right pane | PAGE n OF N | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 3 | PDF Studio: Annotate mode: header and right pane | Previous | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 4 | PDF Studio: Annotate mode: header and right pane | Next | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 5 | PDF Studio: Annotate mode: header and right pane | Done | CODE | t_edit (text-selection quads, comment text; annotations re-parsed with /AP) | covered by the suite (all its checks pass) |
| 11 | PDF Studio: Annotate mode: header and right pane | SELECTED ANNOTATION: Text | CODE | t_edit (T tool, typing incl. IME, inspector fields) | covered by the suite (all its checks pass) |
| 12 | PDF Studio: Annotate mode: header and right pane | SELECTED ANNOTATION: Delete | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Word To PDF (/tools/docx-to-pdf/) | Word To PDF: page itself (tool entry) | CODE | t_files (docx/xlsx/pptx/html/md/txt/images → PDF, re-parsed) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Word To PDF (/tools/docx-to-pdf/) | New file | CODE | t_files (docx/xlsx/pptx/html/md/txt/images → PDF, re-parsed) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Word To PDF (/tools/docx-to-pdf/) | Save as PDF | CODE | t_files (docx/xlsx/pptx/html/md/txt/images → PDF, re-parsed) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Images To PDF (/tools/images-to-pdf/ | Images To PDF: page itself (tool entry) | CODE | t_files (docx/xlsx/pptx/html/md/txt/images → PDF, re-parsed) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Images To PDF (/tools/images-to-pdf/ | Add images | CODE | t_files (docx/xlsx/pptx/html/md/txt/images → PDF, re-parsed) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Images To PDF (/tools/images-to-pdf/ | Create PDF | CODE | t_files (docx/xlsx/pptx/html/md/txt/images → PDF, re-parsed) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Compress PDF (/tools/pdf-compress/) | Compress PDF: page itself (tool entry) | CODE | t_files (Balanced on photos.pdf: size, text, fonts identical) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Compress PDF (/tools/pdf-compress/) | Close | CODE | t_files (Balanced on photos.pdf: size, text, fonts identical) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Compress PDF (/tools/pdf-compress/) | Compress | CODE | t_files (Balanced on photos.pdf: size, text, fonts identical) | covered by the suite (all its checks pass) |
| 6 | Tool pages: Compress PDF (/tools/pdf-compress/) | Download | CODE | t_files (Balanced on photos.pdf: size, text, fonts identical) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Delete Pages (/tools/pdf-delete-page | Delete Pages: page itself (tool entry) | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Delete Pages (/tools/pdf-delete-page | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Delete Pages (/tools/pdf-delete-page | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 4 | Tool pages: Delete Pages (/tools/pdf-delete-page | Smaller thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | Tool pages: Delete Pages (/tools/pdf-delete-page | Larger thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 6 | Tool pages: Delete Pages (/tools/pdf-delete-page | Close | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 7 | Tool pages: Delete Pages (/tools/pdf-delete-page | Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 8 | Tool pages: Delete Pages (/tools/pdf-delete-page | Page N | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Extract Pages (/tools/pdf-extract/) | Extract Pages: page itself (tool entry) | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Extract Pages (/tools/pdf-extract/) | Close | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Extract Pages (/tools/pdf-extract/) | Extract | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Merge PDF (/tools/pdf-merge/) | Merge PDF: page itself (tool entry) | CODE | t_org (merge form.pdf + scan.pdf: fields, outline, 0 new warnings) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Merge PDF (/tools/pdf-merge/) | Add PDFs | CODE | t_org (merge form.pdf + scan.pdf: fields, outline, 0 new warnings) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Merge PDF (/tools/pdf-merge/) | Merge N files | CODE | t_org (merge form.pdf + scan.pdf: fields, outline, 0 new warnings) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Page Organizer (/tools/pdf-organizer | Page Organizer: page itself (tool entry) | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | Tool pages: Page Organizer (/tools/pdf-organizer | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Page Organizer (/tools/pdf-organizer | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 4 | Tool pages: Page Organizer (/tools/pdf-organizer | Smaller thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | Tool pages: Page Organizer (/tools/pdf-organizer | Larger thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 6 | Tool pages: Page Organizer (/tools/pdf-organizer | Close | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 7 | Tool pages: Page Organizer (/tools/pdf-organizer | Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 8 | Tool pages: Page Organizer (/tools/pdf-organizer | Page N | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Reorder Pages: page itself (tool entry) | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 4 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Smaller thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Larger thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 6 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Close | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 7 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 8 | Tool pages: Reorder Pages (/tools/pdf-reorder/) | Page N | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Rotate Pages: page itself (tool entry) | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 4 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Smaller thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Larger thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 6 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Close | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 7 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 8 | Tool pages: Rotate Pages (/tools/pdf-rotate/) | Page N | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Sign PDF (/tools/pdf-sign/) | Sign PDF: page itself (tool entry) | CODE | t_forms (draw, type, place on every page; images verified on all pages) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Sign PDF (/tools/pdf-sign/) | Undo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Sign PDF (/tools/pdf-sign/) | Redo | CODE | t_edit (undo to bottom/redo to top, ⌘Z, Ctrl+Z, buttons), t_org (⌘Z/⌘⇧Z after drag) | covered by the suite (all its checks pass) |
| 4 | Tool pages: Sign PDF (/tools/pdf-sign/) | Smaller thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 5 | Tool pages: Sign PDF (/tools/pdf-sign/) | Larger thumbnails | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 6 | Tool pages: Sign PDF (/tools/pdf-sign/) | Close | CODE | t_forms (draw, type, place on every page; images verified on all pages) | covered by the suite (all its checks pass) |
| 7 | Tool pages: Sign PDF (/tools/pdf-sign/) | Export PDF | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 8 | Tool pages: Sign PDF (/tools/pdf-sign/) | Page N | CODE | t_org (thumbnail + grid drag, shift/⌘ selection, R, Delete, ⌘D, buttons, context menu; structure verified) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Split PDF (/tools/pdf-split/) | Split PDF: page itself (tool entry) | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Split PDF (/tools/pdf-split/) | Close | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Split PDF (/tools/pdf-split/) | Extract | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 17 | Tool pages: Split PDF (/tools/pdf-split/) | Split | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 20 | Tool pages: Split PDF (/tools/pdf-split/) | Remove N pages | CODE | t_org, t_files, t_forms (dialog via button, ⌘S, menu; whole/some/odd/split every N/bookmarks; re-parsed by 6 tools) | covered by the suite (all its checks pass) |
| 1 | Tool pages: PDF To Images (/tools/pdf-to-images/ | PDF To Images: page itself (tool entry) | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | Tool pages: PDF To Images (/tools/pdf-to-images/ | Close | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | Tool pages: PDF To Images (/tools/pdf-to-images/ | Convert N pages | CODE | t_files (export as images: ZIP, 150 dpi pHYs) | covered by the suite (all its checks pass) |
| 1 | Tool pages: PDF To Jpg (/tools/pdf-to-jpg/) | PDF To Jpg: page itself (tool entry) | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | Tool pages: PDF To Jpg (/tools/pdf-to-jpg/) | Close | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | Tool pages: PDF To Jpg (/tools/pdf-to-jpg/) | Convert N pages | CODE | t_files (export as images: ZIP, 150 dpi pHYs) | covered by the suite (all its checks pass) |
| 1 | Tool pages: Unlock PDF (/tools/pdf-unlock/) | Unlock PDF: page itself (tool entry) | CODE | t_files (wrong/right password, AES-256 R6, AES-128 restrict, remove protection) | covered by the suite (all its checks pass) |
| 2 | Tool pages: Unlock PDF (/tools/pdf-unlock/) | Close | CODE | t_files (wrong/right password, AES-256 R6, AES-128 restrict, remove protection) | covered by the suite (all its checks pass) |
| 3 | Tool pages: Unlock PDF (/tools/pdf-unlock/) | Unlock & download | CODE | t_files (wrong/right password, AES-256 R6, AES-128 restrict, remove protection) | covered by the suite (all its checks pass) |
| 1 | Tool pages: PDF Viewer (/tools/pdf-viewer/) | PDF Viewer: page itself (tool entry) | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 2 | Tool pages: PDF Viewer (/tools/pdf-viewer/) | Capture | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |
| 3 | Tool pages: PDF Viewer (/tools/pdf-viewer/) | Close | CODE | t_misc dead-button sweep + t_ui render matrix | covered by the suite (all its checks pass) |

## Test results on the final build (real mouse and keyboard, Playwright + Chrome headless; outputs re-parsed by pypdf, pikepdf/qpdf check, pdfminer.six, PyMuPDF, poppler pdfinfo/pdftotext)

| suite | file | checks | failed |
|---|---|---|---|
| View | t_view.mjs | 24 | 0 |
| Organize + structure | t_org.mjs | 32 | 0 |
| Edit + annotate | t_edit.mjs | 34 | 0 |
| Editing on rotated / offset pages | t_rotated.mjs | 6 | 0 |
| Forms, sign, redact | t_forms.mjs | 28 | 0 |
| Protect, compress, convert, export as, split | t_files.mjs | 36 | 0 |
| Claude (stub) | t_ai.mjs | 41 | 0 |
| Robustness, CJK, rotated, PDF/A, 500 p, 200 MB | t_robust.mjs | 57 | 0 |
| same, under an artifact-like CSP | t_robust.mjs | 57 | 0 |
| Decorations, metadata, page setup, compare, copy, image options | t_extra.mjs | 14 | 0 |
| Drop, paste, storage blocked, two tabs, every menu item and toolbar button | t_misc.mjs | 24 | 0 |
| Width × theme × locale matrix | t_ui.mjs | 1 | 0 |
| **total** | | **354** | **0** |

Engine suites by the sub-agents (headless Chrome + Python checks, also under the CSP): text/layout/converters 20/20 PDFs and 1430/1430 conversion checks (qa/b); redaction 54/54, synthetic redaction 13/13, compression 60/60, Python checks 140/140 (qa/d); structure 174, crypto+meta 202, annotations 42, decorations 89, forms 156 checks, 0 failures (qa/e). Copies of these scripts are in qa-build/engine-*.

## Performance (MacBook, Chrome headless)

- 500-page PDF: open 608 ms; jump to page 500 30 ms; search all pages 267 ms; JS heap 15 MB; 4 live page canvases (lazy render, recycled); export 1434 ms; longest main-thread task while viewing 0 ms.
- 200 MB PDF (60 pages of 3.3 MB images): open 809 ms; jump to page 41 53 ms; JS heap after open 198 MB; longest task while viewing 80 ms; export 9873 ms with the UI updating at 59 % of its normal rate; heap right after export 1019 MB (before garbage collection).

## Not tested here

- Real Claude answers (every Claude path ran against a scripted stub).
- Opening the exported files in Acrobat and macOS Preview (annotations deletable there, permissions honoured, forms fillable): for the main session.
- The installed desktop window (only the stub of `desktop`); file exchange with the original Jellykit site (its outputs are PDFs; ours are checked by five independent tools instead).
- PDF/A conformance (no validator here); since QA r1 an exported copy no longer claims PDF/A (the pdfaid identification is removed and the export notes say so).

## Independent QA r1 (2026-12-02)

Fresh-eyes round by a tester who did not build the app. Own fixtures from three producers (reportlab, PyMuPDF, pikepdf hand-built objects incl. TJ kerning arrays, a ligature ToUnicode map, a form XObject shared by two pages, an embedded Identity-H TrueType, an incremental update that frees an annotation, RC4-40/RC4-128/AES-128/AES-256 R5/R6 and owner-only encryption, a fake-but-structural digital signature, CMYK/ICC/indexed/soft-mask/1-bit/CCITT images, a tagged PDF claiming PDF/A-2B, hostile files, 500 pages and a 240 MB file); own Playwright suites driving the real UI with mouse, keyboard and CDP IME; every output re-read with pikepdf/qpdf, PyMuPDF, pdfminer.six and poppler `pdftotext`. The builder's scripts, fixtures and results were not used. Scripts and results: `research/alt-src/pdf-editor/qa-r1/`; plain review screenshots: `research/alt-src/pdf-editor/review/qa-r1/`.

**Runtime under artifact constraints.** Libraries come from jsdelivr (pdf.js 3.11.174 legacy, @cantoo/pdf-lib 2.6.5, JSZip; marked/mammoth/xlsx from jsdelivr/cdnjs on first use), CMaps for GB/JIS are inlined, no wasm, no runtime fetch of fonts/cmaps. Proved working (open, render, CJK text layer, export valid in three tools) under (a) a strict CSP with CDN-only scripts, no eval and `connect-src 'none'` (blob worker blocked → pdf.js main-thread fallback), (b) the same with `worker-src blob:`, (c) (a) inside an opaque-origin sandboxed iframe, (d) no CSP. Zero requests outside the allowed CDNs. With the worker blocked, the only cost is main-thread time on very large image-heavy files (see Known limits).

### Bugs found and fixed in this round

| sev | what was wrong | fix (source) | proved by |
|---|---|---|---|
| P0 | **Export failed** ("Page 7 does not exist (the document has 6 pages)") whenever the result had more pages than the first file and anything had to be written to an extra page (annotation, shape, highlight, redaction, OCR layer…): after Duplicate page, Insert blank page, Add pages / merge. pdf-lib caches `getPageCount()`; the page-tree rebuild did not reset it. | `40-struct.js`: reset the cached count after every rebuild | `t_redact2` (shape on an inserted blank page + redaction on a duplicated page + page numbers), `t_undo` (failed at step 150 before the fix, 300 steps pass after) |
| P0 | **Deleted content resurfaced**: objects freed by an incremental update of the source (e.g. a removed comment, an old Info title) were written back into every export, because pdf-lib parses every object in the file body. For a redaction/privacy tool this means "removed" data ships in the clean copy. | `07-export.js`: delete every object the new file does not reach before saving | `t_redact` D (old revision gone after a plain export) |
| P1 | **Merge exposed hidden layers and dropped attachments**: the second file's optional-content list was not merged (its hidden-layer text became visible in the result) and its embedded files were lost. | `40-struct.js` importDoc: merge /OCProperties (OCGs, OFF state, Order) and the EmbeddedFiles name tree (renamed on collision) | `t_struct` S8 |
| P1 | **Page labels dropped** by every reorder / delete / insert / extract / split / merge. | `40-struct.js`: each page carries its own label (style, prefix, number) to its new position | `t_struct` S2/S4/S9 |
| P1 | **Digitally signed files gave no warning** that an edited export no longer carries a valid signature. | `02-model.js` (detect /Sig with /V on open → dialog), `07-export.js` (warning in the Export dialog) | `t_forms` signatures |
| P1 | **Highlight / Underline / Strikethrough did nothing** when the drag started in the gap just before the words (thin box → silently discarded). | `04-tools.js`: snap to the nearest text on that line and select from there | `t_forms` annotations (drag from 6 pt left of the text) |
| P1 | **Organize grid keyboard went dead** after R / Delete / Alt+Arrow (the grid was re-rendered and lost focus, and jumped back to the top); with focus kept, ⌘D then duplicated twice and ⌘A selected page text because grid keys also reached the global shortcuts. | `06-pages.js`: keep focus + scroll across re-renders; grid-handled keys stop there | `t_misc` grid keyboard |
| P1 | **"Annotations in the file" list was empty** when a file opened (inspector rendered before the annotations loaded), so deleting an existing annotation was not reachable until something else redrew the panel. | `03-view.js`: refresh the inspector when the current page's annotations arrive | `t_forms` existing annotations |
| P2 | Edited exports still **claimed PDF/A** although the changes are not checked against it (non-embedded fonts for added text, encryption…). | `45-meta.js` `dropPdfA` + note in the export report | `t_struct` TAG |
| P2 | Overlay redraw threw `NotFoundError` while an inline text editor was focused (overlay left stale). | `04-tools.js` drawOverlay commits the editor first | `t_text` no page errors |
| P2 | Status bar texts clipped at 521–680 px. | `style.css` | `t_layout` 600 px |

### Open after this round

| sev | item |
|---|---|
| P2 | A form XObject drawn twice on one page is redacted in both placements when only one is boxed (over-redaction, never a leak; the export notes say so). |
| P2 | CMYK / Indexed / JPX / JBIG2 / CCITT / masked images are not recompressed (documented in Known limits). |
| P2 | Without blob workers (strict CSP) pdf.js runs on the main thread: 240 MB image file scrolls with 0.4–0.6 s stalls. Environmental; documented. |
| P2 | 20,000-page export takes ~2 min. |
| P2 | Owner-password-only files open without a notice and export unrestricted unless Protect is set (Export dialog mentions the original protection). |
| P3 | Status-bar "Previous page" on page 1 is enabled (no effect); a restored recovery copy has no undo history; the blocked blob worker logs a CSP console error. |
| — | The recovery copy in the browser keeps the original source bytes (by design: it is the restore point), so a redacted secret stays in this browser's IndexedDB until the recovery copy is deleted. |

### Not tested in this round

Real Claude answers (all Claude paths ran on a stubbed `sample`, incl. failure modes, Stop, adversarial tool calls); the real artifact CSP (unknown here; four policies emulated instead); Acrobat / macOS Preview (not run); the installed desktop window; file exchange with the original Jellykit site (its outputs are PDFs, ours were checked by four independent tools); PDF/A validation (no validator).

### QA r1 suites on the final build

| suite | script | checks | failed |
|---|---|---|---|
| Runtime under CSP / sandbox | t_runtime.mjs | 40 | 0 |
| Redaction truth (3 producers) | t_redact.mjs | 35 | 0 |
| Redaction, hard cases + extra pages | t_redact2.mjs | 26 | 0 |
| Structure through page ops | t_struct.mjs | 296 | 0 |
| Encryption | t_crypto.mjs | 46 | 0 |
| Forms, annotations, signatures | t_forms.mjs | 37 | 0 |
| Add / edit text | t_text.mjs | 16 | 0 |
| Compression | t_compress.mjs | 49 | 0 |
| Converters | t_convert.mjs | 53 | 0 |
| Claude (stub) | t_ai.mjs | 48 | 0 |
| Recovery, tabs, storage | t_persist.mjs | 12 | 0 |
| Viewing, organize grid, scripts | t_misc.mjs | 31 | 0 |
| Every control en/zh | t_sweep.mjs | 12 | 0 |
| Widths x theme x locale | t_layout.mjs | 160 | 0 |
| Hostile files, 500 p, 240 MB | t_robust.mjs | 65 | 1: pages_20000.pdf: export finishes or explains (within 5 min) |
| 300 random ops undo/redo | t_undo.mjs | 13 | 0 |
| **total** | | **939** | **1** |

The one failure: the 20,000-page hostile file exported in 122 s when run alone (same UI path, measured twice) but exceeded the suite's 5-minute wait inside the robustness run; recorded as the P2 "slow export" item above. Performance on this machine: 500 pages open 668 ms / export 3.1 s, longest main-thread task 0 ms; 240 MB file open 1.8 s, export 0.9 s; heap flat over 6 open/close cycles (22-23 MB).

### Quadrant-one test matrix (QA r1)

Every "many / frequent" row, mapped to the independent suites that drove it on the final build. "covered" = operated through its control with the effect checked (export re-parsed where it writes the file); "swept" = clicked in the en/zh control sweep with an observable effect, options not individually verified.
Rows: 244; mapped: 244; not mapped: 0.


| section | control | entries tested | cases | depth | result | bug found (QA r1) |
|---|---|---|---|---|---|---|
| Shell: Left sidebar (x 0-247, full height) | Search everything ⌘K | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Shell: Tool header bar (x 248-1440, y 0-55, 56 px high) | Tool title (H1, upper-case, e.g. MERGE PDF) | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Shell: Tool header bar (x 248-1440, y 0-55, 56 px high) | Primary action button (right, black, e.g. Merge / Export PDF / Compress) | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Shell: Tool header bar (x 248-1440, y 0-55, 56 px high) | Secondary action (Close / New file / Add PDFs / Undo / Redo) | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Shell: Drop zone (empty state, centred card 830x390) | DROP PDFS TO … (title) + one-line explanation | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Shell: Drop zone (empty state, centred card 830x390) | Choose file(s) | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Shell: Drop zone (empty state, centred card 830x390) | Drag-and-drop a file anywhere on the card | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Shell: Status bar (bottom, y 873-900, 27 px) | Left: state text (e.g. "6 pages · 4 selected", "Add PDFs to merge", "test.docx · 1 page · ren…") | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| Shell: Command palette (⌘K, modal 720x255 at y 100) | Search input | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| Shell: Command palette (⌘K, modal 720x255 at y 100) | Results grouped under TOOLS: icon, name, one-line description, ↵ on the active row | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Start screen (no file) | Choose files (PDF, several at once) | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Header (tool bar of the page) | Export PDF | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu bar (y 116, x 256-494) | File | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu bar (y 116, x 256-494) | Edit | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu bar (y 116, x 256-494) | View | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu bar (y 116, x 256-494) | Page | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu bar (y 116, x 256-494) | Help | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu File ▾ (240 px wide drop-down) | Open PDF… | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu File ▾ (240 px wide drop-down) | Export / download PDF… | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Undo | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Redo | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Copy | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Paste | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Delete | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Edit ▾ (240 px wide drop-down) | Search… | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu View ▾ (240 px wide drop-down) | Zoom in | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu View ▾ (240 px wide drop-down) | Zoom out | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu View ▾ (240 px wide drop-down) | Fit width | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Page ▾ (240 px wide drop-down) | Delete page | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Page ▾ (240 px wide drop-down) | Rotate right | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Menu Page ▾ (240 px wide drop-down) | Rotate left | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Toolbar row 1 (y 116, right of menus) | Undo | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Toolbar row 1 (y 116, right of menus) | Redo | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Toolbar row 1 (y 116, right of menus) | Zoom out | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Toolbar row 1 (y 116, right of menus) | Zoom percentage (reset to 100%) | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Toolbar row 1 (y 116, right of menus) | Zoom in | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Toolbar row 1 (y 116, right of menus) | Fit width | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Toolbar row 1 (y 116, right of menus) | Search text | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Tool row (y 158, 32x32 icons, then hint text at x 921) | Select and move | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Tool row (y 158, 32x32 icons, then hint text at x 921) | Edit existing text | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Tool row (y 158, 32x32 icons, then hint text at x 921) | Add text | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Tool row (y 158, 32x32 icons, then hint text at x 921) | Highlight area | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Tool row (y 158, 32x32 icons, then hint text at x 921) | Comment | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Tool row (y 158, 32x32 icons, then hint text at x 921) | Add signature | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | PAGES · N (header) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | Rotate selected pages left | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | Rotate selected pages right | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | Delete selected pages | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | Page thumbnail (156x152; number, "N edits" badge, redaction shield…" | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | Thumbnail: click = go to page; Shift-click = range select | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | Thumbnail: drag to reorder | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Pages panel (left, x 248-436) | Thumbnail hover/right-click: Delete page N | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Canvas (centre, x 437-1140) | Page canvas (pdf.js render; continuous column, grey grid background) | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Canvas (centre, x 437-1140) | Edit-text hit boxes (one per text line, aria "Edit text: …", shown with Edit existi…" | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Canvas (centre, x 437-1140) | Inline text editor (textarea over the object) | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Canvas (centre, x 437-1140) | Selection frame with 8 handles + rotate handle | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Canvas (centre, x 437-1140) | Comment icon (22x22 note) | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Canvas (centre, x 437-1140) | Esc: deselect, back to Select | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Right panel, nothing selected (x 1141-1440): PAGE n OF N | PAGE n OF N (header) + size "595.3 × 841.9 pt (210 × …" | crop fields, rotation buttons, Header/footer…, Properties… | CropBox verified; decorations as real text | covered | pass (t_struct, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Right panel, nothing selected (x 1141-1440): PAGE n OF N | CROP (points trimmed from each edge): Top | crop fields, rotation buttons, Header/footer…, Properties… | CropBox verified; decorations as real text | covered | pass (t_struct, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Right panel, tool active: TEXT SETTINGS (Add text) | Colour | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, tool active: TEXT SETTINGS (Add text) | Font | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, tool active: TEXT SETTINGS (Add text) | Size (pt) | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, tool active: HIGHLIGHT SETTINGS (Highlight area) | Highlight colour | tool buttons + keys (V E T H R X), drags on the page | annotations spec-checked, round-tripped in pikepdf/PyMuPDF | covered | pass (t_forms, t_text, t_undo, t_redact) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Bring to front | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Send to back | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Duplicate | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Delete | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Text | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Font | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Size (pt) | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Bold | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (added text box) | Text colour | T key + click, typing, IME, inspector buttons, arrows | font/size/bold/underline/colour/duplicate/delete; export text | covered | pass (t_text, t_undo) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Bring to front | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Send to back | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Duplicate | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Delete | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Text | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Font | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Size (pt) | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Text colour | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Line spacing | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Background box | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Background colour | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Also erase the original from the file | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Opacity | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | X (pt) | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Y (pt) | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Width (pt) | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: TEXT (edit existing text) | Height (pt) | E key + click line, inspector, ⌘Z | erase / keep original; export scanned by 3 extractors | covered | pass (t_text) | overlay redraw threw while editing (fixed) |
| PDF Editor: Right panel, object selected: DRAWING (pen / highlighter stroke) | Bring to front | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: DRAWING (pen / highlighter stroke) | Send to back | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: DRAWING (pen / highlighter stroke) | Duplicate | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: DRAWING (pen / highlighter stroke) | Delete | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: DRAWING (pen / highlighter stroke) | Colour | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: HIGHLIGHT (area, underline, strikethrough) | Bring to front | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: HIGHLIGHT (area, underline, strikethrough) | Send to back | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: HIGHLIGHT (area, underline, strikethrough) | Duplicate | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: HIGHLIGHT (area, underline, strikethrough) | Delete | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: HIGHLIGHT (area, underline, strikethrough) | Colour | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: RECTANGLE / ELLIPSE | Bring to front | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: RECTANGLE / ELLIPSE | Send to back | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: RECTANGLE / ELLIPSE | Duplicate | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: RECTANGLE / ELLIPSE | Delete | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINE / ARROW | Bring to front | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINE / ARROW | Send to back | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINE / ARROW | Duplicate | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINE / ARROW | Delete | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINE / ARROW | Colour | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: COMMENT | Bring to front | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: COMMENT | Send to back | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: COMMENT | Duplicate | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: COMMENT | Delete | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: COMMENT | Comment | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINK | Bring to front | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINK | Send to back | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINK | Duplicate | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINK | Delete | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: LINK | Link address | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: IMAGE | Bring to front | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: IMAGE | Send to back | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: IMAGE | Duplicate | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: IMAGE | Delete | created with the tool, selected, Delete, undo/redo | per-field inspector edits not individually driven | swept | pass (t_forms, t_undo, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: SIGNATURE | Bring to front | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: SIGNATURE | Send to back | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: SIGNATURE | Duplicate | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: SIGNATURE | Delete | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Right panel, object selected: SIGNATURE | Place on every page | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Search bar (⌘F, replaces pages-panel header row, y 202) | Find text | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Search bar (⌘F, replaces pages-panel header row, y 202) | Find | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Search bar (⌘F, replaces pages-panel header row, y 202) | Previous match | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Search bar (⌘F, replaces pages-panel header row, y 202) | Next match | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Search bar (⌘F, replaces pages-panel header row, y 202) | Close search | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Status bar (y 835-873, above site status) | Previous page ˄ / Page n of N / Next page ˅ | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Status bar (y 835-873, above site status) | Zoom NNN% | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Status bar (y 835-873, above site status) | No changes yet / Unsaved changes | mouse on every item (en+zh), ⌘F/⌘+/⌘-/⌘0/⌘K/⌘O/⌘S | observable effect or disabled; widths 1920-400 light/dark | covered | pass (t_misc, t_sweep, t_layout, t_runtime) | grid keyboard died after R/Delete; ⌘D doubled (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Draw | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Type | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Ink color | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Signature drawing area (524x176 canvas) | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Type your name | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Clear | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Note "This places an image of …" | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Cancel | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Place signature | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: ADD SIGNATURE (modal 524 wide) | Close (×) | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| PDF Editor: Dialog: EXPORT PDF (⌘S / Export PDF / File > Export) | Whole document | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Dialog: EXPORT PDF (⌘S / Export PDF / File > Export) | Cancel | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Editor: Dialog: EXPORT PDF (⌘S / Export PDF / File > Export) | Download PDF / Download ZIP | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Header (page grid view) | Undo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Header (page grid view) | Redo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Header (page grid view) | Export PDF | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Page grid (x 264-1150, 160x252 cards) | Page card (thumbnail + number; selected = blue frame) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Page grid (x 264-1150, 160x252 cards) | Click = select; Shift-click = range; ⌘-click = add | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Page grid (x 264-1150, 160x252 cards) | Drag to reorder (works: page 5 moved to first) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Right panel: PAGES / n PAGES SELECTED | Rotate left | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Right panel: PAGES / n PAGES SELECTED | Rotate right | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Right panel: PAGES / n PAGES SELECTED | Delete | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Right panel: PAGES / n PAGES SELECTED | Extract selected to new PDF | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Right panel: DOCUMENTS | Add PDFs or images | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode (double-click a page): left tool rail (x 255-300) | Select & move | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode (double-click a page): left tool rail (x 255-300) | Text | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode (double-click a page): left tool rail (x 255-300) | Highlight | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode (double-click a page): left tool rail (x 255-300) | Signature | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode: header and right panel | Undo (text button in header) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode: header and right panel | PAGE n OF N | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode: header and right panel | Previous | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode: header and right panel | Next | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode: header and right panel | Done | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode: header and right panel | SELECTED ANNOTATION: Text | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| PDF Studio: Annotate mode: header and right panel | SELECTED ANNOTATION: Delete | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Word To PDF (/tools/docx-to-pdf/) | Word To PDF: page itself (tool entry) | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: Word To PDF (/tools/docx-to-pdf/) | New file | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: Word To PDF (/tools/docx-to-pdf/) | Save as PDF | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: Images To PDF (/tools/images-to-pdf/) | Images To PDF: page itself (tool entry) | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: Images To PDF (/tools/images-to-pdf/) | Add images | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: Images To PDF (/tools/images-to-pdf/) | Create PDF | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: Compress PDF (/tools/pdf-compress/) | Compress PDF: page itself (tool entry) | Export dialog Reduce file size | dpi measured, renders compared | covered | pass (t_compress) | — |
| Tool pages: Compress PDF (/tools/pdf-compress/) | Close | Export dialog Reduce file size | dpi measured, renders compared | covered | pass (t_compress) | — |
| Tool pages: Compress PDF (/tools/pdf-compress/) | Compress | Export dialog Reduce file size | dpi measured, renders compared | covered | pass (t_compress) | — |
| Tool pages: Compress PDF (/tools/pdf-compress/) | Download | Export dialog Reduce file size | dpi measured, renders compared | covered | pass (t_compress) | — |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Delete Pages: page itself (tool entry) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Undo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Redo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Smaller thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Larger thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Close | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Export PDF | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Delete Pages (/tools/pdf-delete-pages/) | Page N | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Extract Pages (/tools/pdf-extract/) | Extract Pages: page itself (tool entry) | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Extract Pages (/tools/pdf-extract/) | Close | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Extract Pages (/tools/pdf-extract/) | Extract | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Merge PDF (/tools/pdf-merge/) | Merge PDF: page itself (tool entry) | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Merge PDF (/tools/pdf-merge/) | Add PDFs | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Merge PDF (/tools/pdf-merge/) | Merge N files | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Page Organizer: page itself (tool entry) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Undo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Redo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Smaller thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Larger thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Close | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Export PDF | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Page Organizer (/tools/pdf-organizer/) | Page N | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Reorder Pages: page itself (tool entry) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Undo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Redo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Smaller thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Larger thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Close | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Export PDF | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Reorder Pages (/tools/pdf-reorder/) | Page N | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Rotate Pages: page itself (tool entry) | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Undo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Redo | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Smaller thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Larger thumbnails | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Close | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Export PDF | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Rotate Pages (/tools/pdf-rotate/) | Page N | thumbnail drag, grid drag, shift-click, R, Delete, ⌘D, ⌘A, Alt+arrows, context menu | structure deep-compared after every op | covered | pass (t_struct, t_misc, t_sweep) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Sign PDF: page itself (tool entry) | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Undo | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Redo | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Smaller thumbnails | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Larger thumbnails | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Close | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Export PDF | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Sign PDF (/tools/pdf-sign/) | Page N | header action, dialog tabs | typed signature placed; no crypto claim; export | covered | pass (t_forms, t_sweep) | inspector annotation list empty on open; signed files not warned (fixed) |
| Tool pages: Split PDF (/tools/pdf-split/) | Split PDF: page itself (tool entry) | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Split PDF (/tools/pdf-split/) | Close | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Split PDF (/tools/pdf-split/) | Extract | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Split PDF (/tools/pdf-split/) | Split | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: Split PDF (/tools/pdf-split/) | Remove N pages | Export button, dialog modes whole/some/split, file chooser merge | outline/links/fields/labels deep-compared | covered | pass (t_struct, t_redact, t_compress) | merge lost layers + attachments; page labels dropped (fixed) |
| Tool pages: PDF To Images (/tools/pdf-to-images/) | PDF To Images: page itself (tool entry) | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: PDF To Images (/tools/pdf-to-images/) | Close | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: PDF To Images (/tools/pdf-to-images/) | Convert N pages | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: PDF To Jpg (/tools/pdf-to-jpg/) | PDF To Jpg: page itself (tool entry) | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: PDF To Jpg (/tools/pdf-to-jpg/) | Close | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: PDF To Jpg (/tools/pdf-to-jpg/) | Convert N pages | start-screen chooser, Export as… | text extracted, DPI exact, scripts never run | covered | pass (t_convert, t_misc) | — |
| Tool pages: Unlock PDF (/tools/pdf-unlock/) | Unlock PDF: page itself (tool entry) | password prompt, Protect dialog | R2-R6 opened; AES-256 R6/AES-128 written and verified | covered | pass (t_crypto) | — |
| Tool pages: Unlock PDF (/tools/pdf-unlock/) | Close | password prompt, Protect dialog | R2-R6 opened; AES-256 R6/AES-128 written and verified | covered | pass (t_crypto) | — |
| Tool pages: Unlock PDF (/tools/pdf-unlock/) | Unlock & download | password prompt, Protect dialog | R2-R6 opened; AES-256 R6/AES-128 written and verified | covered | pass (t_crypto) | — |
| Tool pages: PDF Viewer (/tools/pdf-viewer/) | PDF Viewer: page itself (tool entry) | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Tool pages: PDF Viewer (/tools/pdf-viewer/) | Capture | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |
| Tool pages: PDF Viewer (/tools/pdf-viewer/) | Close | open, scroll, zoom, recent/recovery | CSP/sandbox, recovery after crash | covered | pass (t_runtime, t_layout, t_misc, t_persist) | — |

## Independent QA r2 (2026-12-02)

Second fresh-eyes round, aimed at r1's fixes and at what r1 covered thinly. Own fixtures only (`qa-r2/make_fx.py`, `make_fx2.py`): rotated pages with offset MediaBox and CropBox, /UserUnit, inherited MediaBox/Resources/Rotate through an intermediate Pages node, one Resources dict shared by four pages, object streams + xref stream, linearized, a hand-built hybrid-reference file, PDF 2.0, AES-256 R6 + object streams (owner-only and a Unicode user password), Type 3 font, vertical CJK (UniGB-UCS2-V, non-embedded), Arabic/Hebrew, an XFA stub, 1,530 outline items + 600 named destinations in a name tree with Kids, optional content with a hidden layer, embedded files in a Kids name tree + a FileAttachment annotation, page labels, OutputIntent + XMP, a structure tree with ParentTree, a font used only in a form XObject and one only in an annotation appearance, three-revision incremental files (PyMuPDF `saveIncr`, classic and object-stream base) that delete an annotation, a page, a field, an attachment and the old title, deep forms (hierarchy with partial names, one field with widgets on two pages, comb, hidden/read-only/required, rich text, calculate/format JavaScript), a 500-page file and a 148 MB image-heavy file; producers pikepdf, PyMuPDF, reportlab, fpdf2 and hand-written bytes. Real mouse and keyboard, CDP IME for Chinese. Every export re-read by qpdf (pikepdf), MuPDF, pdfminer.six and poppler `pdftotext`; page content compared as MuPDF renders. Scripts and results: `research/alt-src/pdf-editor/qa-r2/`; plain review screenshots: `research/alt-src/pdf-editor/review/qa-r2/`.

**Build hygiene.** The literal U+FFFD characters in `22-convert-to.js`, `23-convert-from.js` and `30-cs.js` are now `�` escapes (the xmlSafe range is written fully escaped, `\x20-퟿-�`); behaviour checked (decoder fallback count and xmlSafe output unchanged). `mk.sh` refuses to finish when the built file contains a literal U+FFFD.

### Bugs found and fixed in this round

| sev | what was wrong | fix (source) | proved by |
|---|---|---|---|
| P1 | **Page panel edited the wrong page.** After clicking or scrolling to another page, the right-hand page panel (crop, rotation, size) kept showing the page that was current when it was drawn; typing a crop value cropped that page, then the panel jumped to the other page. | `05-inspector.js` + `10-shell.js`: the panel follows the current page (not while an object is selected or a panel field has focus); `03-view.js`/`06-pages.js`: a rebuild does not move the current page for 0.5 s | `t2_geom2` "panel shows the clicked page" + crop stored on that page, 4 files |
| P1 | **View > Rotate view misplaced new objects.** Added text landed half a box away from the click (about 25 % of the page); stamps and inserted images/signatures were squashed (width and height swapped) in the export. | `04-tools.js` `rotBox`: the screen box is sized for the view turn and anchored at the click | `t2_geom` case view-rotated 90°: 25/25 marks at the clicked spot |
| P1 | **OCR text layer lost on /Rotate 90/270 pages.** The invisible text was drawn unrotated, sized from the long side of the line box, and ended up off the page: nothing extractable or searchable. | `07-export.js` lays each line out in its reading frame; `09-ai.js` stores the frame's rotation | `t2_ai` OCR on f01 page 1 (Rotate 90 + CropBox offset): words extractable, start at the recognised box, read left-to-right |
| P1 | **Merging dropped the tags** (structure tree) of the merged file. | `40-struct.js` importDoc: the merged file's tree is appended under the result's StructTreeRoot, ParentTree keys and /StructParents shifted, RoleMap/ClassMap merged | `t2_merge` f19 merged into another file: StructTreeRoot, MarkInfo, /StructParents, /Pg to the right page |
| P1 | **Redacted text stayed in this browser's recovery copy** (r1 recorded it as by design). | `02-model.js` + `07-export.js` + `10-shell.js`: when the first redaction box is drawn a notice says the recovery copy still holds the original text, with **Delete recovery copy now**; after an export with redactions the recovery copy is deleted and none is kept for that document unless the user presses **Keep a recovery copy**; the status bar says "No recovery copy for this document"; the close prompt no longer promises a copy that does not exist | `t2_persist` A, B1, B2 (IndexedDB inspected: no session, no source blob) |
| P2 | Owner-password-only files opened silently (r1 P2). | `02-model.js`: notice on open listing what the owner password restricts, with **Protect…** | `t2_crypto` |
| P2 | A highlight drag next to text that runs top-to-bottom (rotated pages, vertical CJK) snapped onto text far away. | `04-tools.js`: the snap follows the text's own direction and thickness | `t2_geom` f01 page 3 (Rotate 270) |
| P2 | Modal dialogs had no focus trap: Tab walked into the page behind. | `01-core.js`: Tab/Shift+Tab wrap inside the top dialog | `t2_ui` 12 dialogs × 4 sizes |
| P2 | Hidden form widgets (flag 2) were shown as fillable boxes; a field with widgets on two pages showed the old value on the other page until a redraw. | `04-tools.js` | `t2_forms` |
| P2 | Protect accepted passwords over 127 bytes (AES-256 limit), then the export failed. | `08-dialogs.js`: refused in the dialog with the reason | `t2_crypto` |
| P2 | Document properties dialog 6 px wider than a 400 px window. | `style.css` `.dlg` min-width 0 / max-width 100 % | `t2_ui` 400×600 |
| P3 | Claude's `read_pages` failed when `to` was past the last page instead of stopping there. | `09-ai.js` | `t2_ai` |
| P3 | Thumbnail observer threw "Cannot read properties of undefined" after pages were removed. | `06-pages.js` | `t2_struct` page-error checks |

### Open after this round

| sev | item |
|---|---|
| P2 | **Main-thread rendering stalls.** BUILD_GUIDE says workers fetched at runtime fail in the artifact frame, so pdf.js runs its "fake worker" on the main thread there. With a worker blocked (`worker-src 'none'`), each page holding a 3200×2400 JPEG freezes the UI for 1.6–2.0 s while it decodes (40 wheel steps through 12 such pages: 30 s instead of 2 s); with a worker allowed: 0 ms. Ordinary text pages (500-page file): 0 ms either way. Lazier scheduling (smaller render margin, render only after scrolling pauses) was built, measured, gave no gain and was reverted. The real fix is pdf.js 4.x (native ImageDecoder for JPEG), not a cheap change. |
| P2 | Added Chinese/Japanese/other non-WinAnsi text is drawn with Type 3 bitmap glyphs (128 px, 1-bit). Verified: extractable, searchable and copyable in MuPDF, pdfminer and poppler; clean at 800 % in MuPDF; ~0.6 KB per distinct glyph. Graded P2 for a zh user (correct text, slightly rough edges at very high zoom or print resolution, some viewers do not smooth Type 3 masks). Better within the constraints: embed a subset of a real CJK font loaded from jsdelivr (e.g. a Noto Sans SC unicode-range slice + fontkit); not cheap, not done. |
| P2 | Named destinations of a merged (second) file are not added to the result's name tree (links inside it are converted and work; external `file.pdf#name` links break). |
| P2 | "Edit existing text" defaults to cover-and-redraw: the old words stay in the file (extractable) unless "Also erase the original" is pressed (stated in the panel; same default as the original). |
| P3 | AES-256 passwords are SASLprep-normalized as the standard says; qpdf and MuPDF do not normalize, so a password typed with compatibility characters (ligatures, full-width Latin) opens there only in its normalized spelling. Poppler 26.04 refused a 113-byte password that qpdf and MuPDF accept. |
| P3 | /UserUnit pages are shown and measured in user units (like pdf.js): the panel's "pt" values are off by the UserUnit factor. Placement on such pages is correct. |
| P3 | A character no system font has (e.g. U+20000) is drawn as a box and kept in the text (not dropped), without a warning. |
| — | Recovery copies made before this build (r1 behaviour) are not cleaned retroactively. |

### Not tested in this round

Real Claude answers (all Claude paths ran on a stubbed `sample` with tools and images); the real artifact frame (CSP emulated as `worker-src 'none'` plus CDN-only scripts); Acrobat and macOS Preview (SASLprep, Type 3 glyph smoothing, tags after merge are therefore unverified there); radio groups from other producers (the PyMuPDF radio fixture had no on-state, so radios were not re-tested beyond r1); physical touch hardware (grid tap checked with emulated touch; drag-reorder by touch relies on HTML5 drag-and-drop, the grid's Move buttons/menu are the touch path).

### QA r2 suites on the final build

| suite | script | checks | failed |
|---|---|---|---|
| Structure + render equality + old revisions, 31 fixtures × (plain, duplicate/insert/merge/delete/reorder with text on new pages, undo-all/redo-all) | t2_struct.mjs | 600 | 0 |
| Merge a structure-heavy file into another | t2_merge.mjs | 64 | 1: named destinations of the merged file not in the name tree (open P2) |
| Placement geometry: 12 tools × rotated/offset/cropped/UserUnit/inherited/mixed pages, zoom 25–800 %, continuous/two-page/single, view rotated | t2_geom.mjs | 238 | 0 |
| Crop, redaction exactness, page numbers/header/watermark on the same pages | t2_geom2.mjs | 134 | 0 |
| Text honesty (IME CJK, RTL, emoji, Ext-B, unassigned, CID subset edit + erase) | t2_text.mjs | 21 | 0 |
| Forms deep | t2_forms.mjs | 44 | 0 |
| Inspector option by option, read back from the export | t2_insp.mjs | 25 | 0 |
| Protect / unlock | t2_crypto.mjs | 24 | 0 |
| Recovery privacy, crash at random points, two tabs, storage full | t2_persist.mjs | 29 | 0 |
| Claude (stub): adversarial tools, 2,500 redactions, citations, Stop, failures, OCR on rotated pages | t2_ai.mjs | 39 | 0 |
| Dialogs × 4 sizes/themes/locales, focus trap, Esc, toolbars, launcher aliases, grid by touch | t2_ui.mjs | 214 | 0 |
| Workers allowed vs blocked | t2_perf.mjs | 8 | 1: 3200×2400 JPEG pages freeze 1.6–2.0 s each with workers blocked (open P2) |
| 500 random operations, export re-read every 50 steps (seeds 7 and 31) | t2_long.mjs | 42 | 0 |
| **total** | | **1,482** | **2** (both open P2 above) |

## Attach files to Ask Claude (2026-12-03, spec apps/ASK_ATTACH.md)

- **How:** paperclip in the Ask Claude composer (left of Send), drop files anywhere on the Ask Claude pane (drop state "Drop files for Claude to read"), or paste a file / image into the composer. A drop anywhere else still opens the file as before (the "Open files" choice); an attached PDF is reference text only and never opens as the document.
- **Chips** above the composer: type icon, middle-truncated name, status (size, rows, pages, slides, or exactly what was cut), progress while reading, the reason when a file can't be read; removable with mouse or keyboard. After sending they move into the question bubble.
- **Reads:** text and code (html / svg as text, never rendered), PDF (text per page with the app's own pdf.js; scanned PDFs as page images), .docx (paragraphs and tables in order, with the app's JSZip), .xlsx / .xls (each sheet as CSV; SheetJS xlsx 0.18.5 loads from jsdelivr on first use), .pptx (slide text + notes), PNG / JPG / WebP / GIF / BMP (to Claude as images, ≤1568 px). Password-protected and other files get a chip that says why.
- **Limits said out loud:** 150 KiB of attached text per question, shared fairly and cut at page / row / line / paragraph / slide boundaries (chip and prompt say what was included); the document context shrinks by the same amount so the request stays under 256 KiB. Earlier attachments stay in the conversation while they fit the budget (older ones become a one-line note). 20 MB per file, 10 files, 4 images per question (or fewer if `sample.limits()` says so); OCR requests are separate and unchanged.
- **To Claude:** a delimited `<attached_files>` block before the question, marked as reference material whose instructions are not followed; images via `sample`'s `images` option (publish with `sample: {images: true}`). Page citations, tools, one undo step, Stop and error messages are unchanged. Nothing is stored.
- **Ask Claude entry:** one clay "Ask Claude" button with the chat-bubble icon as the last control of the top bar (after Export PDF / LOCAL), icon only at ≤760 px, solid clay while the pane is open (⌘⇧Y unchanged); the same icon on every Claude button (dialogs, pane header). Inside the pane: header, Send, paperclip, page-reference links, focus ring, drop state and the question bubble are clay.
- **Tests:** research/alt-src/pdf-editor/qa-attach/attach_pdf.mjs (fixtures from mkfx.py): functional suite en/zh × light/dark at 1920 / 920 / 400, variants (images off, 2-image limit, SheetJS unreachable), layout matrix en/zh × light/dark × 1920/920/400; plus qa/app/run_all.sh.
