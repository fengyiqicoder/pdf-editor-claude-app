# Build

`../index.html` is generated from the files in this folder. From this folder run:

    bash mk.sh

`mk.sh` joins `src/` into one page (`build.py`, which also writes `i18n/pdf-editor.json`), copies the dictionary to the store, runs `data/i18n/apply.py` and `data/apply_install_prompt.py`, embeds `icon/pdf-editor.svg` as the Dock icon and checks script syntax.

The build writes `$STORE_REPO/apps/pdf-editor/index.html`, so it needs a checkout of [Claude AppStore](https://github.com/fengyiqicoder/claude-appstore). Paths written as `$STORE_REPO` (that checkout) and `$SCRATCH` (the folder that holds this `build/` folder, renamed `pdf-editor2`) are placeholders and must be set before building: replace them in the scripts (the Python files use them as literal text). It needs Python 3 and Node, and no network.

Checked on 2026-12-02: with the store at the commit that shipped this `index.html`, the build reproduces it except the embedded Dock icon picture, which the build now takes from the newer icon in this folder.

- `build.py` embeds eight CMap files (listed in `cmaps.json`) from `lib/cmaps/*.bcmap`. They are not included here: copy those eight files from the CMaps that pdf.js publishes (`pdfjs-dist/cmaps/` on npm) into `lib/cmaps/` before building.
- `FEATURES.md` generator, test fixtures and tests are not included.
