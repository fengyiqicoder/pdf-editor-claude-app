"""Assemble PDF Editor (apps/pdf-editor/index.html) from src/. Usage: python3 build.py [OUT]
T("en","zh") pairs move to i18n/pdf-editor.json (dict) and become T("en") in the shipped file."""
import pathlib, subprocess, sys, tempfile, re, json, base64
W = pathlib.Path(__file__).resolve().parent; SRC = W / "src"
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path("$STORE_REPO/apps/pdf-editor/index.html")
# embedded CMaps (non-embedded Chinese/Japanese fonts)
cm = {}
for f in sorted((W / "lib/cmaps").glob("*.bcmap")):
    if f.stem in json.loads((W / "cmaps.json").read_text()): cm[f.stem] = base64.b64encode(f.read_bytes()).decode()
cmaps_js = "(()=>{const PE=window.PE=window.PE||{};PE.CMAPS=" + json.dumps(cm) + ";})();"
files = sorted(p.name for p in SRC.glob("[0-9][0-9]-*.js"))
js = cmaps_js + "\n" + "\n".join((SRC / f).read_text() for f in files)
PAIR = re.compile(r'T\(\'((?:[^\'\\]|\\.)*)\', \'((?:[^\'\\]|\\.)*)\'\)')
def dec(x): return x.encode('utf-8').decode('unicode_escape').encode('latin-1').decode('utf-8') if '\\' in x else x
seen = {}
for en, zh in PAIR.findall(js): seen.setdefault(dec(en), set()).add(dec(zh))
conflict = {k for k, v in seen.items() if len(v) > 1}
I18N = W / "i18n" / "pdf-editor.json"
data = {"dict": {}, "patterns": [], "skip": ""}  # regenerated on every build (no stale keys)
data.setdefault("dict", {})
moved = 0
def sub(m):
    global moved
    en, zh = dec(m.group(1)), dec(m.group(2))
    if not re.search(r"[A-Za-z]", en) or en in conflict or " ".join(en.split()) != en: return m.group(0)
    data["dict"][en] = zh; moved += 1
    return "T('" + m.group(1) + "')"
js = PAIR.sub(sub, js)
STATIC = json.loads((W / "i18n" / "static.json").read_text())
data["dict"].update(STATIC)
ENG = json.loads((W / "i18n" / "engine.json").read_text()); data["dict"].update(ENG["dict"]); data["patterns"] = ENG["patterns"]
data["skip"] = "[data-no-i18n],.tl,.ocrl,#docName,.obj.txt,#aimsgs .msg.me,.prevtbl td"
I18N.write_text(json.dumps(data, ensure_ascii=False, indent=1))
body = (SRC / "body.html").read_text()
# every visible English string in body.html must have a translation
for t in re.findall(r'>([^<>]*[A-Za-z][^<>]*)<', body) + re.findall(r'(?:title|aria-label|placeholder)="([^"]*[A-Za-z][^"]*)"', body):
    t = " ".join(t.split())
    if t and t not in data["dict"] and t not in ("PDF", "LOCAL"): print("WARNING untranslated static:", t)
LIBTAGS = "\n".join(f'<script src="{u}"></script>' for u in [
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/legacy/build/pdf.min.js",
  "https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.6.5/dist/pdf-lib.min.js",
  "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"])
html = f"""<title>PDF Editor</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
{(SRC / "style.css").read_text()}
{(SRC / "ask_attach.css").read_text()}
{(SRC / "ask-entry.css").read_text()}
{(SRC / "ask-pdf.css").read_text()}
</style>
{body}
{LIBTAGS}
<script>
{js.replace('</script', '<\\/script')}
</script>
"""
with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f: f.write(js)
r = subprocess.run(["node", "--check", f.name], capture_output=True, text=True)
if r.returncode: sys.exit("syntax error, not written:\n" + r.stderr[:3000])
OUT.parent.mkdir(parents=True, exist_ok=True); OUT.write_text(html)
print("i18n moved", moved, "pairs; dict", len(data["dict"]), "conflicts", len(conflict), [c for c in list(conflict)[:8]])
print("wrote", OUT, OUT.stat().st_size, "bytes")
