# PDF Editor sources: conventions for every module author

The app ships as ONE inline `<script>` made by concatenating `src/NN-*.js` in name order (plus a CSS file and body.html).
It runs as a Claude artifact: scripts only from cdnjs / cdn.jsdelivr.net / unpkg (pinned), NO fetch/XHR to any host,
no `alert/confirm/prompt`, no `window.print`, no `<a download>`, no eval of document content, no iframes.

## Globals available (loaded with <script src> before ours, exactly these URLs)
- `PDFLib`    https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.6.5/dist/pdf-lib.min.js   (pdf-lib fork: load({password}) decrypts; doc.encrypt({...}))
              also exports PDFName PDFDict PDFArray PDFRef PDFRawStream PDFContentStream PDFOperator PDFObjectParser
              StandardFontEmbedder decodePDFRawStream PDFSecurity ...
- `pdfjsLib`  https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/legacy/build/pdf.min.js
- `JSZip`     https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js
- `marked`    https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js
- `mammoth`   https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js
- `XLSX`      https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js
Local copies for reading: ../lib/ (cantoo.js is the unminified pdf-lib fork).

## Module shape
Each file is plain script (no import/export), wrapped as
```js
(()=>{"use strict"; const PE = window.PE = window.PE || {}; /* ... */ PE.thing = {...}; })();
```
Never touch the DOM of the app outside what your API is asked to do. No console noise in normal operation.

## Robustness (hostile files are a test case)
- Every loop over file-controlled data is bounded; recursion has a depth limit (e.g. 64); cycles in object graphs are detected.
- Never throw raw library errors at the UI: throw `Error` with a plain English message.
- Never execute anything from a PDF/HTML/DOCX (no JS actions, no script tags, no remote images; links only http(s)/mailto).
- Long work yields to the event loop (`await new Promise(r=>setTimeout(r))` every ~50 ms of work) and accepts an optional
  `{onProgress(fraction, label), signal}` where it makes sense.

## Coordinates
PDF user space (points, origin bottom-left of the page's MediaBox, unrotated), unless a function says otherwise.

## Tests
Your own test pages/scripts live in `qa/<your letter>/` (private). Serve with `node ../serve.mjs <dir> <port>` (sends
`text/html; charset=utf-8`; add `1` as 3rd arg for an artifact-like CSP). Playwright: `import {chromium} from
'playwright-core'`, `chromium.launch({channel:'chrome',headless:true})`.
Independent verification in Python: `../venv/bin/python` has pypdf, pikepdf (qpdf), pdfminer.six, pymupdf (fitz), reportlab,
python-docx, openpyxl, python-pptx; poppler `pdfinfo`/`pdftotext` are on PATH.
Never delete any directory. Write only inside your own files listed in your brief and qa/<letter>/.
