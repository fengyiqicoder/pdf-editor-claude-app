#!/bin/bash
# PDF Editor: rebuild apps/pdf-editor/index.html from src/, then the maintainer steps. Refuses to finish if a marker is missing.
set -e
W=$SCRATCH/pdf-editor2
R=$STORE_REPO
APP=$R/apps/pdf-editor/index.html
python3 $W/build.py "$APP"
cp $W/i18n/pdf-editor.json $R/data/i18n/pdf-editor.json
(cd $R && python3 data/i18n/apply.py pdf-editor && python3 data/apply_install_prompt.py pdf-editor)
# Dock icon: same code as data/icons/apply_dock_icons.py, with our own SVG (data/icons/pdf-editor.svg is the maintainer's to add)
python3 - "$APP" "$W/icon/pdf-editor.svg" <<'PY'
import sys, json, re, pathlib
f = pathlib.Path(sys.argv[1]); s = f.read_text(); svg = pathlib.Path(sys.argv[2]).read_text()
START, END = "/*DOCK_ART*/", "/*END_DOCK_ART*/"
fn = (START + "\nconst DOCK_SVG=" + json.dumps(svg).replace("</", "<\\/") + ";window.DOCK_SVG=DOCK_SVG;\n"
      "function dockIconArt(){return new Promise(res=>{const img=new Image();img.onload=()=>{try{const c=document.createElement(\"canvas\");c.width=c.height=512;const x=c.getContext(\"2d\");"
      "x.shadowColor=\"rgba(0,0,0,.3)\";x.shadowBlur=20;x.shadowOffsetY=8;x.drawImage(img,50,44,412,412);res(c.toDataURL(\"image/png\"))}catch{res(dockIcon())}};"
      "img.onerror=()=>res(dockIcon());img.src=\"data:image/svg+xml;charset=utf-8,\"+encodeURIComponent(DOCK_SVG)})}\n" + END + "\n")
if START in s:
    a, b = s.index(START), s.index(END) + len(END) + 1; s = s[:a] + fn + s[b:]
else:
    i = s.index("function dockIcon("); s = s[:i] + fn + s[i:]
s = re.sub(r"desktop\.app(\??)\.dock(\??)\.setIcon(\?\.)?\(dockIcon\(\)\)", lambda m: f"dockIconArt().then(u=>desktop.app{m[1]}.dock{m[2]}.setIcon{m[3] or ''}(u))", s)
f.write_text(s); print("dock icon embedded")
PY
# The artifact publisher rejects the literal replacement character U+FFFD: write it as the � escape in sources.
python3 -c 'import sys;d=open(sys.argv[1],"rb").read();n=d.count(b"\xef\xbf\xbd");print("U+FFFD literals:",n);sys.exit(1 if n else 0)' "$APP" || { echo "BUILD REFUSED: literal U+FFFD in output"; exit 1; }
for k in 'DOCK_ART' 'INSTALL_PROMPT' 'st!=="installed"'; do grep -q -- "$k" "$APP" || { echo "BUILD REFUSED: $k missing"; exit 1; }; done
node -e '
const s=require("fs").readFileSync(process.argv[1],"utf8");const re=/<script(?![^>]*src=)(?![^>]*type="application\/json")[^>]*>([\s\S]*?)<\/script>/g;let m,i=0,bad=0;
while((m=re.exec(s))){i++;try{new Function(m[1])}catch(e){bad++;console.log("ERR script",i,e.message)}}console.log("scripts",i,"bad",bad);process.exit(bad?1:0)' "$APP"
echo "BUILD OK $(wc -c < $APP) bytes"
