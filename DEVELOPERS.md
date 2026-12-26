# Tenori-Loop for the web — developer notes

How the web version is built, hosted and tested. For how to use the app, see README.md.

The Android build of Tenori·Loop, rebuilt as one HTML page. It keeps the
16 × 16 matrix, the four layers, the six voices, the twelve scales and twelve
keys, swing, the tempo-locked ping-pong echo, the eight pattern slots and the
plain-text `.tnl` format. Bell and Pluck were reworked, and four voices were
added that the Android build doesn't have: Keys, Wood, Organ and Strings.

It comes in three forms, all built from the same source by `build.py`:

| Build | For |
| --- | --- |
| `dist/TenoriLoop.html` | the Claude artifact (a page fragment; fonts from Google Fonts) |
| `dist/TenoriLoop-standalone.html` | one file that opens from disk |
| `docs/` | the installable web app, served by GitHub Pages |

Press **PLAY** first: browsers only start sound after a tap or a click.

## The installable app (PWA)

`docs/` is a complete static site. All of it is generated, and a build deletes
anything else put there:

    index.html              the app; fonts and icons are local, nothing loads from other sites
    manifest.webmanifest    name, icons, colours, screenshots, the app's id
    sw.js                   service worker: keeps every file for offline use
    icons/                  192 and 512 px icons, maskable versions, Apple touch icon, SVG favicon
    fonts/                  Martian Mono and Saira Semi Condensed (WOFF2, latin), with their OFL licences;
                            the LCD fonts are inside index.html
    screenshots/            wide and narrow WebP images for the richer install dialog

### Hosting it

GitHub Pages serves `docs/` from the `master` branch at
<https://edmorais.github.io/Tenori-web/>, so pushing to `master` publishes it.
To host it somewhere else as well:

1. Upload the **contents** of `docs/` to a folder of its own, for example
   `www.eduardomorais.com/interactives/tenori-loop/`. Every path in it is
   relative, so any folder works.
2. Serve it over **HTTPS**. Browsers refuse service workers and installation
   on plain HTTP (only `localhost` is exempt).
3. Optional: serve `.webmanifest` as `application/manifest+json`. Chrome
   accepts the file without it, but some validators complain. On Apache:
   `AddType application/manifest+json .webmanifest`.
4. Don't give `sw.js` a long cache lifetime. Browsers check it for updates at
   most every 24 hours whatever the header says, but a short or `no-cache`
   header makes updates arrive on the next visit.

To update the app, run `build.py`, commit and push. On another server, upload
the whole folder again, with `sw.js` last or all at once.

`build.py --no-art` keeps the icons and screenshots as they are. A full build
renders them again, and even an invisible difference changes the service
worker's version, which sends every user an update.

### The app's identity

The manifest's `id` is `/tenori-loop`. Browsers resolve it against the site's
origin, so on your site the app is `https://www.eduardomorais.com/tenori-loop`
wherever its folder is. **Never change it**: an installed app with a different
id is a different app, and people would have two. It must not be `"./"` or
`"/"`: those resolve to the site root and would clash with any other web app
on the same site.

### Installing: the Web Install API and the fallbacks

The small **INSTALL** key in the case's top margin chooses a route when the
page loads, and shows only if one exists:

| Route | Browser | What the key does |
| --- | --- | --- |
| `web-install` | Chrome and Edge 158+ on desktop | calls `navigator.install()` |
| `prompt` | Chromium without the Web Install API, mainly Chrome on Android | shows the saved `beforeinstallprompt` event |
| `ios` | Safari on iPhone and iPad | shows a hint about Share → Add to Home Screen |
| none | Firefox, Safari on Mac, the artifact, the single file, any framed copy | the key stays hidden |

The key is also hidden when the app already runs as an installed app
(`display-mode: standalone`), after an `appinstalled` event, and when the page
is inside a frame, because the API refuses frames.

How the code follows the Web Install specification
(<https://wicg.github.io/install-element>):

- It installs the **current document**, so it calls `navigator.install()` with
  no arguments. That form needs no permission prompt; the browser's install
  dialog is the only confirmation.
- It calls it **directly in the click handler**, because the browser requires
  transient user activation and refuses the call without it
  (`NotAllowedError`).
- The manifest states the fields the API checks: an explicit `id` on the same
  origin, an explicit `start_url`, a `name`, and an icon whose purpose is
  `any`. A missing one would make the browser reject the call with `DataError`.
- The specification throws some errors before it returns a promise, so the
  call is wrapped in `try`, and both paths go to one handler. Each error name
  gets a message on the display: `AbortError` (dismissed), `NotAllowedError`,
  `DataError`, and `SecurityError` or `InvalidStateError` (not allowed on this
  page).
- Where the Web Install API exists, `beforeinstallprompt` is left alone. In
  other Chromium browsers its default is prevented, so Chrome on Android shows
  the app's key instead of its own install bar.

The `<install>` element would also work, but the browser draws it and it
can't be styled to match the case. The key is ordinary page UI, so it fits
the instrument.

### Offline and updates

`sw.js` precaches every file except the screenshots and font licences, in one
cache named after a hash of all the files. Navigations get the cached
`index.html`; everything else is served from the cache first. When any file
changes, the hash changes, the browser finds a new `sw.js`, and the new
version installs, takes over at once and deletes the old cache. The page that
is open keeps running the code it started with, and the display says
**Updated. Reopen Tenori-Loop to use the new version.**

In the installed app the page also asks for persistent storage
(`navigator.storage.persist()`), so the browser keeps the slots when space runs
low. `launch_handler: focus-existing` makes a second launch bring back the
window that is already open instead of starting a second instrument.

## What changed from the Android build

**Responsive layout.** The page picks one of three arrangements from the
window:

| Window | Layout |
| --- | --- |
| taller than wide | display on top, matrix full width, layer keys, then a tabbed deck (VOICE, SCALE, MIX, FILE) |
| wider than tall, or shorter than 820 px | matrix full height on the left, display and tabbed deck on the right; the deck scrolls inside itself, the page does not |
| 980 × 820 or larger | matrix on the left, all four control pages open at once, keyboard help shown |

In the largest layout the two columns of panels divide at different heights
(`grid-area` on each panel). VOICE is taller than SCALE and MIX is shorter than
FILE, so the voice keys can be 62 px tall without a taller page. In the tabbed
landscape layout they are 76 px at most.

On a phone (portrait, up to 480 px wide) the case fills the screen's width and the
matrix runs to 4 px from its edges, because the size of a cell is what makes it
easy to hit. It gives back at most 6 % of its width, and only when that makes the
whole page fit. A phone browser with its address bar showing is usually too short
for everything, so the page scrolls and the matrix keeps its size. On larger
portrait windows it can shrink to 85 % of the column.

`layout()` also gives every page the height of the tallest one that fits, so the
grid stays put when you change page.

**Rectangular and raised** (25 December 2026). The first version of this page
copied a piece of hardware closely: a metal case with screws, silicone keys and
ridged fader caps. A completely flat version was tried next and was too minimal.
The look is now in between:

- keys are rectangles with 3 px corners (`--r`), raised and shaded. They are dark:
  `--shade-key` over `--key` runs from #222529 at the top to #1a1e24 at the
  bottom, and the lit top edge and the shadow in `--raised` lift them off the
  panel. Fader caps and black piano keys use the lighter `--shade`. `--sunk` is
  for everything set into the case: the displays and the fader channels. There
  are no screws or metal textures;
- a key goes down 2 px when pressed. A chosen key stays down and is lit in its
  colour, so most keys need no lamp. RING OUT and LOOP only light
  their lamp;
- VOICE, SCALE, MIX and FILE are folder tabs, not keys. The open tab has the colour
  of its page and runs into it, and one frame goes round both; the other tabs
  stand behind, darker and lower. The frame is on `.panels`, so it stays still
  when a page scrolls inside it;
- faders have a raised rectangular cap in a sunk channel that fills with light;
- **the matrix is one sheet of glass, not 256 keys.** A cell is an area between
  thin printed lines, with a heavier line on every beat. A note fills its cell up
  to the lines, so neighbouring notes join into a strip. Cells are whole device
  pixels wide, so the lines stay sharp;
- **the glass glows under each finger**, at the exact point of contact and not
  only in the cell, and fades a quarter of a second after the finger lifts
  (`touches`, `track()`);
- another layer's note is a small square in the middle of the cell, and a muted
  layer's note is an outline.

The teal accent and the four layer colours are the LÖVE build's. Beat columns are
a shade lighter, a tick marks every step (brighter on the beat) and a dot marks
every root row.

**Two looks** (26 December 2026). `#btLook`, in the case's top margin, changes
between dark and light:

- every colour of the page is a token in `:root`, and
  `:root[data-look="light"]` gives the light values. Add a new colour to both.
  The attribute is not `data-theme`, because claude.ai may set that one itself;
- the canvases can't use the tokens directly, so `LOOKS` in `app.js` has the
  matrix's and the scope's colours. The four layer colours are read from the page
  (`readLook()`), and a change of look draws the sprites again;
- adding light shows nothing on white, so the light matrix lays colour over the
  glass: `multiply` for the halos in place of `screen`, and `source-over` in place
  of `lighter`. The notes under the playhead are drawn again on top of it, or it
  would dull them;
- the light display is a reflective LCD, with dark letters on grey-green;
- dark is the default, whatever the system prefers: it is the app's own look. The
  choice is stored as `look`, and a script right after the styles applies it before
  the first paint;
- the installed app's title bar follows (`theme-color`). On an iPhone the status
  text is always white, so its strip stays dark.

**Light and feedback** (25 December 2026). The light is meant to tell you
something, not only to decorate:

- the window's frame and the voice in use take the current layer's colour
  (`--accent`, set by `syncUI()`), and every layer key carries its own colour,
  which flares when that layer sounds;
- a lit cell glows: a square halo close to its edge (`spr.halo`) and fainter light
  further out. They are blended with `screen`, so a crowded pattern doesn't wash
  out;
- a sounding note's flash lasts about as long as the note: `glowRate()` follows
  NOTE LENGTH;
- the playhead lights its tick as well as its column, and the column it leaves
  fades over the step;
- the cell under the mouse gets an outline and the display names the note;
- a message takes the display's second line. Except on a large window it takes
  both lines, and on a phone the tempo's place too, so it isn't cut;
- the scope scales itself to the sound, so a quiet pattern still draws a shape.

With **reduced motion** set in the system there are no ripples, no sliding tab
and no fading column.

**LCD fonts.** `fonts/lcd.py` draws two small fonts with nothing but Python's
standard library: `tenori-lcd.woff`, a 5 × 7 dot matrix for text (ASCII and a few
symbols), and `tenori-seg.woff`, seven-segment digits for the tempo. Run it after
changing a shape; the two files are committed. `build.py` puts them in the page
at `/*__LCD__*/` as data URLs (about 5 KB), so all three builds have them offline.
A dot is a tenth of the font size: 20 px gives 2 px dots. Characters that are not
in the font, such as accents in a file name, fall back to Martian Mono, which is
also still used for the pattern text box and the shortcut list.

**Drawing.** The board at rest (glass, printing, 256 cells, spread light) is drawn into
a canvas of its own and only drawn again when `boardStale()` sees a change. It
compares the cells themselves, so nothing has to remember to invalidate it. A
frame is then one copy plus whatever is sounding, about half the script time of
drawing all the cells each time.

**Bell.** The old Bell was two-operator FM with an inharmonic 3.5 : 1 ratio
and an index of 4.2, which put most of the attack on sidebands that don't
belong to the note. The new Bell is built from the modes of a struck metal bar
(ratios 1, 2, 2.756, 5.404, 8.933, as on a glockenspiel). Each mode decays at
its own rate, the high ones first. A near-unison twin of the fundamental beats
slowly, like the doublet of a real bell. A short self-modulation on the
fundamental gives the mallet's brightness for the first 90 ms.

**Pluck.** The old Pluck rounded the string to a whole number of samples and
didn't compensate the half sample of its averaging filter, so it went flat as
it went up. At 44.1 kHz it was 13 cents flat at A5 and 44 cents flat at D6.
The new Pluck is an extended Karplus-Strong string:

- an allpass filter supplies the fractional period, so every note is in tune;
- the loop gain is solved from NOTE LENGTH, with the averaging filter's own
  loss at the fundamental taken out;
- the pick is noise darkened in proportion to the pitch, so a low string isn't
  hiss and a high one isn't dull, and accents pick brighter;
- a pick-position comb hollows the harmonics a pick near the bridge wouldn't
  excite;
- every pick has new noise, so repeated notes are not identical;
- the excitation is normalised, so all pitches start equally loud.

**Keys, Wood, Organ, Strings.** The first six voices are four plain waves and
two that decay, so these fill the gaps: a mellow keyboard, a dry percussion
sound, and two voices that hold.

- **Keys** is a sine bent by itself (phase modulation at 1 : 1), so every
  harmonic is in tune. The bend is strongest at the strike and fades with the
  note, less for high notes. A second copy 1.6 cents up gives slow movement, and
  a partial 14 times the note for the first 160 ms is the hammer on the tine.
- **Wood** uses the Bell's code with a marimba bar's modes: 1, 3.985 and 9.87,
  with short decays, plus a mode that lasts a few ms for the mallet.
- **Organ** adds six drawbars (16', 5 1/3', 8', 4', 2 2/3', 2') from one phase, so
  they stay locked. It has a percussion on the third harmonic and a 5.8 Hz rotor
  that moves level and pitch slightly. Drawbars above the hearing range of the
  sample rate are left out.
- **Strings** is three sawtooths, one centred and two 6 cents either side, mixed
  differently left and right, through a two-pole low-pass that opens with the
  swell.

Organ and Strings are the only voices with a hold: they stay up for part of the
note's length (`v.hold`, in samples), then release. A Strings note starts silent,
so `level()` counts it as loud while it swells; otherwise the voice stealer would
always take it first.

Their levels are matched to the mean of the first six by K-weighted loudness
(ITU-R BS.1770, loudest 400 ms), within 1.5 dB.

**A voice's number is stored in pattern files**, so new voices go at the end of
the list. The LÖVE port and older copies of this page know only 1 to 6 and refuse
a file that uses 7 to 10. The format version is still 1, so files without the new
voices load everywhere.

Sine, Tri, Saw and Square, the clock, the echo and the soft clipper are the LÖVE
code, ported line for line. The first six voices' output did not change when the
other four were added: compared sample by sample, it is bit-identical.

## How the audio works

The engine (`dsp.js`) is plain JavaScript with no browser calls. The page runs
it in an **AudioWorklet**, loaded from a `blob:` URL, then a `data:` URL. If
the browser refuses both, it runs the same engine in a **ScriptProcessor**.
The sequencer clock counts samples inside the engine, as in the LÖVE build.
Each step comes back with the context time it plays at, and the matrix lights
it only when `getOutputTimestamp()` says that time is reaching the speaker. So
the lights follow the sound, not the screen's frame rate.

Phones get 24 voices and desktops 32. When all voices are busy, the quietest
one is taken.

## Saving

| | |
| --- | --- |
| working pattern | saved 0.4 s after each change and when the page is hidden; restored on the next visit |
| slots 1–8 | **STORE**, then a slot. Tap a lit slot to load it |
| text | **COPY** puts the pattern on the clipboard; **TEXT** shows it for pasting back; ctrl+C / ctrl+V copy and paste it when nothing is selected |
| files | **OPEN** a `.tnl` file, or drop one anywhere on the page |

All of these live in the browser's storage for this page, on this device.
The pattern itself has no Save-as-file button: COPY or TEXT gives you the
file's text, and every audio export (below) carries the `.tnl` too.

## Saving audio

**RENDER TO AUDIO** on the FILE page (or **w**) turns the pattern into a 48 kHz,
16-bit stereo WAV. A second copy of the engine renders it offline, faster
than real time, so the file is what you hear: the same voices, swing, echo
and master level. Muted layers stay out. Everything is computed in the
browser; nothing is uploaded.

| Control | What it does |
| --- | --- |
| PASSES 1× 2× 4× 8× | how many times round the 16 steps |
| RING OUT | starts from silence, then lets the last notes and echoes fade out (up to 8 s) |
| LOOP | plays one pass first and throws it away, then keeps exactly the chosen passes, cut on the samples where step 1 fires. The file starts with the previous pass's echoes already sounding, so it repeats cleanly in a sampler or a DAW |

The file is named from the pattern, for example
`tenori-loop_A-minor-pent_112bpm_2x_loop.wav`.

**Where the file goes.** The standalone page and the installable app download
the `.wav`. The published artifact can only hand over files through the
viewer's save dialog, and `.wav` isn't one of the types it allows, so there
you get a `.zip` holding the `.wav` and the pattern's `.tnl`. It is stored,
not compressed, so it unzips instantly and the audio is untouched.

If the peak reaches full scale, the display says so: lower MASTER for
headroom. The soft clipper still keeps the file from hard clipping.

The format is the LÖVE build's: integer values, then each layer as 16 lines of
`.` and `#`, highest row first. The parser builds the whole new state and
checks every field before it touches the live pattern, so a bad file changes
nothing and the display says what was wrong.

## Keys

| Key | Action |
| --- | --- |
| space | play / stop |
| 1–4 | select layer (tap a selected layer key again to mute it) |
| m | mute the layer |
| c, shift+C | clear the layer, clear all |
| r | random line on the layer |
| ↑ ↓ | tempo |
| ← → | mode |
| [ ] | key |
| shift+1–8, alt+1–8 | load slot, store slot (ctrl+1–8 also stores, where the browser allows it) |

## Files

    README.md           the user guide
    HANDOFF.md          state of the project and what to do next
    CLAUDE.md           rules for Claude Code
    fonts/              the typefaces the PWA bundles, with their licences; lcd.py draws the LCD fonts
    requirements.txt    Python packages for the build and the tests
    DEVELOPERS.md       these notes
    dsp.js              the audio engine and sequencer clock
    app.html            markup and styles
    app.js              matrix, controls, layout, storage, text format, installing
    build.py            builds dist/ (the artifact, the single file) and docs/ (the PWA)
    pwa-src/icon.py     draws the app icon as SVG (normal and maskable)
    pwa-src/render.py   renders the PNG icons and the screenshots with Chromium
    pwa-src/sw.js       the service worker; build.py fills in its version and file list
    test/pwa.py         Playwright: the hosted build, installing and offline use
    test/audio.js       pitch, level and decay of every voice, offline
    test/engine.js      clock, swing, gain staging, CPU cost
    test/ui.py          Playwright: plays, paints, edits, saves, reloads
    test/export.py      Playwright: renders WAVs and zips through the buttons
    test/shots.py       screenshots at six window sizes

## Tests

    node test/audio.js 48000      # also 44100 and 96000
    node test/engine.js
    python build.py --no-art      # the tests below use the built files
    python test/ui.py
    python test/export.py
    python test/shots.py
    python test/pwa.py            # serves the repository on localhost

`python` is the one in `.venv`; CLAUDE.md has the setup. `export.py`, `shots.py`
and `pwa.py` overwrite committed images in `shots/` and `test/`.

**Audio** (all passing at 44.1, 48 and 96 kHz). Every voice is rendered at five
pitches from A2 to D6 and its pitch is measured by autocorrelation. The worst
error for the six instrument voices is 1.2 cents. Their decay follows NOTE
LENGTH, measured to −60 dB of the peak: Bell, Pluck and Wood run 10–35 % short,
the Organ is exact, and Keys and Strings ring on past it. The test fails if one
of the four newer voices is more than 1.5 dB from the mean loudness of the first
six.

**Engine.** 16 checks, all passing:

- 16ths at 120 BPM are exactly 125 ms apart;
- swing lengthens and shortens alternate steps but keeps the pair length;
- with all 1,024 cells lit, echo and master at 100 %, the output stays
  within ±1 and has no NaN, for every voice;
- a new note takes a fading voice, not a Strings note that is still swelling;
- every voice lets go: none is still active 6 s after its note;
- play restarts from step 1; nothing steps while stopped.

CPU on a desktop PC, 32 voices, every cell lit at 240 BPM: Organ 7 %, Bell 6 %,
Keys 6 %, Wood 4 %, Strings 3 %, other voices under 2 % of one core. Two findings fixed on the way: spent bell modes
and the echo feedback were sinking into denormal numbers (a hundredfold
slowdown), and the engine first ran 25 times slower because of global lookups,
so it now lives in a closure.

**Interface.** 56 checks in headless Chromium, all passing, on both audio
paths:

- the demo pattern makes sound and the step readout follows it;
- stop lets notes ring out to silence;
- click, a fast drag with no gaps, and erasing drags;
- the four newer voices: chosen, named on the display, heard, kept in the file;
- the note under the mouse is named, and a phone's grid stays put on every page;
- layers, mute, voices, octave limits, piano key, mode, faders by drag and
  keyboard, keyboard shortcuts;
- store, clear, recall a slot exactly; reload restores the pattern and slots;
- both looks: dark first, the change, the choice remembered, and the key working in
  a sandboxed frame;
- 12 malformed files refused without a crash, the live pattern untouched,
  Windows line endings accepted.

**Audio export.** 28 checks, all passing:

- the WAV is 48 kHz, 16-bit stereo, and its notes land on the sixteenth grid
  to within a millisecond;
- RING OUT is the passes plus a fade that ends in silence;
- LOOP is exactly N passes long to the sample (102,857 frames for one pass at
  112 BPM), opens already sounding, and its end-to-start jump is no larger
  than an ordinary sample step;
- an empty pattern, or one only on muted layers, is refused with a message;
- through a stand-in for the published page's save dialog: the `.zip` is
  valid with correct CRCs, holds the WAV and a `.tnl` identical to the
  pattern, and declining the save says so and frees the button;
- worst case, 56 s of audio (8 passes at 40 BPM, dense bells, full echo)
  renders in about 4 s.

**Installable app.** 37 checks, all passing, with the repository served on a
local web server:

- Chrome reads the manifest with no errors and reports no installability
  errors; the app's id resolves to `/tenori-loop`, not the site root;
- every icon and screenshot exists at the size the manifest states;
- the real `navigator.install()`: a click on INSTALL calls it with no
  arguments, inside the user activation, and Chrome accepts the manifest and
  opens its install dialog. A call the page makes with no click is refused
  with `NotAllowedError`;
- the fallbacks: a `beforeinstallprompt` event shows the key, the key opens
  the prompt, and accepting it hides the key; on an iPhone the key shows the
  Share-menu hint; `AbortError` and `DataError` are reported on the display;
- the key is hidden when the app runs installed, in the single file and in a
  frame;
- offline, after one visit: the app opens from the cache, both typefaces
  load, the pattern plays, and SAVE AUDIO saves a WAV.

**Layout.** Screenshots at 1440 × 900, 1280 × 720, 390 × 844 (phone),
844 × 390 (phone landscape), 820 × 1180 (tablet) and 360 × 640. None scrolls
sideways. Only 360 × 640, and the FILE page on a phone, scroll at all. (A phone browser
with its address bar showing is shorter than these sizes, and scrolls.)

## What was and wasn't verified

**Verified:** everything above, in headless Chromium: Playwright 1.56 for the
audio, interface, export and layout checks (October), Chromium 158 for the
installable app (December). The typefaces were served locally both times.
All of it was run again on 25 December 2026, on Windows with Chromium 161, and
passed.
Touch taps and tab changes at phone size.

**Not verified:**

- **Accepting the install dialog.** The test opens Chrome's real install
  dialog, but a headless browser can't press its button, so the step after
  the dialog (`appinstalled`, the app window) was not seen. The installed
  state was simulated to check that the key hides.
- **Installing on Android and iPhone.** The `prompt` and `ios` routes were
  tested in Chromium with the browser's behaviour imitated.

- **Nobody listened to it.** Bell, Pluck, Keys, Wood, Organ and Strings were
  measured, not heard.
- **No real phone, Safari or Firefox.** Safari's AudioWorklet and
  `getOutputTimestamp` are the likeliest places for a difference; the
  ScriptProcessor path exists for a browser that refuses the worklet.
- **The published artifact's sandbox.** If its policy refuses worklet modules
  from `blob:` and `data:` URLs, the page falls back to the ScriptProcessor,
  which has more latency. The console says which path it took.
- **The real save dialog.** The zip path was tested against a stand-in that
  follows the published `downloads` contract, not against claude.ai's own
  dialog.

**Settled since.** Files from the earlier LÖVE build load correctly: `length`,
the voice numbers and the row order were checked against a file it wrote, while
building Tenori·Loop 2 for LÖVE.
