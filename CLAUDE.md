# Tenori-Loop (web)

A 16 × 16 step sequencer in plain JavaScript, with no framework and no runtime
dependencies. Read `HANDOFF.md` for the current state and next steps, and
`DEVELOPERS.md` for how each part works. `README.md` is the user guide.

## Commands

    python -m venv .venv                                       # once
    .venv/Scripts/python -m pip install -r requirements.txt    # once
    .venv/Scripts/python -m playwright install chromium        # once
    .venv/Scripts/python build.py --no-art   # the usual build: dist/ and docs/
    .venv/Scripts/python build.py            # also renders icons and screenshots again
    .venv/Scripts/python test/pwa.py         # after a build; also ui.py, export.py, shots.py
    node test/engine.js                      # also test/audio.js 44100, 48000 or 96000
    python -m http.server -d docs 8000       # try the app on localhost

On macOS and Linux it is `.venv/bin/python`. The tests don't depend on each
other, so they can run at the same time, except `engine.js`, which measures
CPU cost. `export.py`, `shots.py` and `pwa.py` overwrite committed images in
`shots/` and `test/`.

## Rules

- Edit `app.html`, `app.js`, `dsp.js` and `pwa-src/`. Never edit `dist/` or
  `docs/`; they are generated, and a build deletes anything else in `docs/`.
- `dist/` and `docs/` are committed. `docs/` is the live site (GitHub Pages), so
  pushing to `master` publishes it.
- Build with `--no-art` unless the icon or the look changed. New renders change
  the service worker's version, which sends every user an update.
- `dsp.js` must stay free of browser calls. It runs in an AudioWorklet, a
  ScriptProcessor, the offline WAV render and Node.
- No allocation or global lookups in the `dsp.js` render loops, and no
  denormals. Each of these caused a large slowdown before.
- Neither script may contain `</script`; `build.py` inlines both.
- `app.html` must start with title, description, font links and style, in that
  order. `build.py` splits it there.
- Never change the manifest `id` (`/tenori-loop`) or the `tenori-loop:` storage
  prefix. Users would get a second app, or lose their patterns.
- The `.tnl` format, the engine's output and the parser's messages are matched
  by the LÖVE port (Tenori·Loop 2). Changing any of them means changing the
  port and its reference files too.
- A voice's number is stored in pattern files: add new voices at the end of
  `WAVE_NAMES` and `WAVE_GAIN`, never in between. The LÖVE port has only the
  first six.
- `navigator.install()` must be called directly in the click handler.
- Page features have to survive three hosts: the PWA, a single file opened from
  disk, and a sandboxed claude.ai frame. Wrap storage in try/catch and don't
  use `alert`, `confirm` or `prompt`.
- When a feature changes, update `README.md` and `DEVELOPERS.md`.
