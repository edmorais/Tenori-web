# Tenori-Loop web: handoff

Written 25 December 2026. The code is that of the 18 December build. Only the
fonts' location, `build.py` and the documents changed for this package.

Updated the same day, when the package was merged into the repository
<https://github.com/edmorais/Tenori-web>.

## Where things stand

The app is complete and working. On 25 December 2026 it gained four voices (Keys,
Wood, Organ, Strings) and a reworked look; `DEVELOPERS.md` has the details.

`build.py` makes three versions of it:

| Output | Used for | State |
| --- | --- | --- |
| `docs/` | the installable app, for a web server | live on GitHub Pages: <https://edmorais.github.io/Tenori-web/> |
| `dist/TenoriLoop-standalone.html` | one file, opened from disk | current |
| `dist/TenoriLoop.html` | the Claude artifact | the published copy is from 12 October. It has six voices and the earlier look, so it is out of date |

Published artifact: <https://claude.ai/artifact/ViUXfLZjU2GUTPNS8MgM5r>. To
update it, publish to that same address and keep its `downloads` capability;
SAVE AUDIO needs it.

## Setup

The setup and build commands are in `CLAUDE.md`. The October tests are in
`test/` and use the paths of this repository. `padlum.py` is not one of them: it
was a one-off brightness comparison and still has its old path.

## Code map

| File | What is in it |
| --- | --- |
| `dsp.js` | voices, sequencer clock, echo, soft clipper: `TENORI.TenoriEngine(sampleRate, maxVoices)` |
| `app.js` | everything else, in sections marked `// ====`: audio start, grid drawing (`makeSprites`, `drawGrid`), painting, controls, text format (`serialize`, `parse`), storage, audio export, keyboard, `layout`, frame loop, install |
| `app.html` | markup and CSS; design tokens are in `:root` |
| `pwa-src/` | icon, service worker, and the script that renders icons and screenshots |
| `build.py` | the three builds (`dist/` and `docs/`), the manifest, and the service worker's version hash |

State is one object, `S`. A change goes: edit `S`, call `changed()` (sends it to
the engine and schedules the autosave), then `syncUI()`. Tests reach the
internals through `window.__tenori`.

## Decisions to keep

Asked for by Eduardo:

- a modern look with **rectangular buttons, raised and shaded**, responsive on
  desktop and mobile. It sits between the earlier skeuomorphic look and a flat
  one that was too minimal (25 December 2026);
- a matrix that looks like **a touch-sensitive grid, not buttons**, with a bit
  of glow around the lit cells;
- the display's font looks like an LCD (`fonts/lcd.py` draws it);
- a light look, with a key at the top right that changes it (26 December 2026);
- the name "Tenori-Loop" visible at every size, small and discreet;
- Bell and Pluck reworked, because the originals sounded poor;
- four more voices, and a better look and feel (25 December 2026).

Made during development, with the reasons in `DEVELOPERS.md`:

- lights follow the audio clock, not the frame rate;
- the artifact saves a `.zip`, because its save dialog doesn't accept `.wav`;
- the install key uses `navigator.install()`, then `beforeinstallprompt`, then
  a hint on iOS, and is hidden where none applies.

## Not verified

- Nobody reported on how Bell, Pluck, Keys, Wood, Organ and Strings sound; they
  were only measured.
- No real phone, and no Safari or Firefox.
- Accepting Chrome's install dialog, and the installed window after it.
- Real installs on Android and iOS; both were imitated in Chromium.
- Saving through claude.ai's real save dialog.

## What to do next

1. Add the app to the interactives index (`pages.json`). It is already online
   on GitHub Pages; `DEVELOPERS.md`, "Hosting it", covers other servers.
2. Install it on a real desktop Chrome or Edge, an Android phone and an iPhone.
   Check sound, offline use and that the lights stay in time.
3. Change something, push it, and check that the update message appears.

Small clean-up: `installed()` in `app.js` stores an `installed` key that nothing
reads. Use it or remove it.

Possible features, none requested: undo for CLEAR, RANDOM and loading; a link
that carries a pattern; chaining slots into a song; MIDI output.

## Related

- **Tenori·Loop 2 for LÖVE / Android** is a port of the six-voice version, with
  tests that compare it with this code. It refuses patterns that use Keys, Wood,
  Organ or Strings until those are ported. Its notes are in the Claude project "Creative
  Code", as `claude/tenori-loop-love2-README.md`.
- The API the install key uses: <https://wicg.github.io/install-element>
