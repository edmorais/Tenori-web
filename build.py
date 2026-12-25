"""Builds Tenori-Loop in three forms from one source.

    dist/TenoriLoop.html             the Claude artifact (a page fragment, Google Fonts)
    dist/TenoriLoop-standalone.html  one file that opens from disk
    docs/                            the installable web app, served by GitHub Pages

Run:  python3 build.py            (everything)
      python3 build.py --no-art   (skip re-rendering icons and screenshots)

Everything in docs/ is generated: a build deletes whatever else is in there.
"""
import base64, hashlib, json, pathlib, re, shutil, sys, subprocess

D = pathlib.Path(__file__).resolve().parent
OUT = D / 'dist'
PWA = D / 'docs'               # GitHub Pages serves this folder
FONTS = D / 'fonts'            # latin WOFF2 files and OFL licences, from @fontsource 5.3.1

NAME = 'Tenori-Loop'
DESC = ('A light-up 16 × 16 step sequencer: paint notes on a grid of pads and they play back '
        'in a loop. Four layers, ten voices, twelve scales, swing, echo and WAV export.')
THEME, BG = '#171a20', '#0b0d11'

# always UTF-8 with LF endings: Windows would otherwise use its own code page
# and CRLF, which breaks symbols and changes the service worker's version
def read(path): return path.read_text(encoding='utf-8')
def write(path, text): path.write_text(text, encoding='utf-8', newline='\n')

dsp = read(D / 'dsp.js')
app = read(D / 'app.js')
assert '</script' not in dsp and '</script' not in app
frag = read(D / 'app.html').replace('/*__DSP__*/', dsp).replace('/*__APP__*/', app)
# the two small display fonts go inside the page, so every build has them offline
LCD = ''.join("@font-face { font-family: '%s'; src: url(data:font/woff;base64,%s) format('woff'); }\n"
              % (fam, base64.b64encode((FONTS / f).read_bytes()).decode())
              for fam, f in (('Tenori LCD', 'tenori-lcd.woff'), ('Tenori Seg', 'tenori-seg.woff')))
assert '/*__LCD__*/\n' in frag
frag = frag.replace('/*__LCD__*/\n', LCD)

OUT.mkdir(exist_ok=True)
write(OUT / 'TenoriLoop.html', frag)
SKELETON = ('<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}'
            'body{margin:0}[hidden]{display:none!important}</style>\n')
write(OUT / 'TenoriLoop-standalone.html',
    '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
    + SKELETON + '</head>\n<body>\n' + frag + '\n</body>\n</html>\n')

# ------------------------------------------------------------------ the PWA
if PWA.exists():
    keep = {p.relative_to(PWA) for p in PWA.rglob('*') if p.suffix in ('.png', '.webp')} if '--no-art' in sys.argv else set()
    for p in sorted(PWA.rglob('*'), reverse=True):
        if p.is_file() and p.relative_to(PWA) not in keep: p.unlink()
for sub in ('fonts', 'icons', 'screenshots'): (PWA / sub).mkdir(parents=True, exist_ok=True)

# fonts on the same origin, so the app works offline
FACES = [('Martian Mono', 'martian-mono', (400, 600)),
         ('Saira Semi Condensed', 'saira-semi-condensed', (500, 600, 700))]
css = []
for fam, slug, weights in FACES:
    for w in weights:
        f = '%s-latin-%d-normal.woff2' % (slug, w)
        shutil.copy(FONTS / f, PWA / 'fonts' / f)
        css.append("@font-face{font-family:'%s';font-style:normal;font-weight:%d;font-display:swap;"
                   "src:url(fonts/%s) format('woff2')}" % (fam, w, f))
    write(PWA / 'fonts' / ('%s-OFL.txt' % slug), read(FONTS / ('%s-OFL.txt' % slug)))

# split the fragment: its <style> goes to the head, its markup to the body
m = re.match(r'(?s)<title>.*?</title>\n<meta name="description"[^\n]*\n(?:<link[^\n]*\n)*(<style>.*?</style>)\n(.*)', frag)
assert m, 'app.html no longer starts with title, description, font links and style'
style, markup = m.group(1), m.group(2)
head = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{NAME}</title>
<meta name="description" content="{DESC}">
<meta name="theme-color" content="{THEME}">
<meta name="color-scheme" content="dark">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/icon.svg" type="image/svg+xml">
<link rel="icon" href="icons/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-title" content="{NAME}">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="mobile-web-app-capable" content="yes">
<link rel="preload" href="fonts/saira-semi-condensed-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<style>{''.join(css)}</style>
{SKELETON}{style}
</head>
<body>
'''
write(PWA / 'index.html', head + markup + '\n</body>\n</html>\n')

# icons and store screenshots are rendered by Chromium from the SVG and the built app
sys.path.insert(0, str(D / 'pwa-src'))
import icon
write(PWA / 'icons' / 'icon.svg', icon.svg('any'))
write(PWA / 'icons' / 'icon-maskable.svg', icon.svg('maskable'))
if '--no-art' not in sys.argv:
    subprocess.run([sys.executable, str(D / 'pwa-src' / 'render.py'), str(PWA)], check=True)

manifest = {
    # The id is required by the Web Install API and fixes the app's identity:
    # change it and browsers treat it as a different app. Browsers resolve it
    # against the site's origin, not this folder, so it must be a name of its
    # own: "./" would become the site root and clash with any other app there.
    'id': '/tenori-loop',
    'name': NAME,
    'short_name': NAME,
    'description': DESC,
    'lang': 'en', 'dir': 'ltr',
    'start_url': './',
    'scope': './',
    'display': 'standalone',
    'orientation': 'any',
    'background_color': BG,
    'theme_color': THEME,
    'categories': ['music', 'entertainment', 'education'],
    # opening the app again brings back the window already playing, not a second one
    'launch_handler': {'client_mode': ['focus-existing', 'auto']},
    'icons': [
        {'src': 'icons/icon-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'any'},
        {'src': 'icons/icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'},
        {'src': 'icons/icon.svg', 'sizes': 'any', 'type': 'image/svg+xml', 'purpose': 'any'},
        {'src': 'icons/icon-maskable-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'maskable'},
        {'src': 'icons/icon-maskable-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'},
    ],
    'screenshots': [
        {'src': 'screenshots/wide.webp', 'sizes': '1440x900', 'type': 'image/webp', 'form_factor': 'wide',
         'label': 'The grid playing, with every control page open'},
        {'src': 'screenshots/narrow.webp', 'sizes': '780x1688', 'type': 'image/webp', 'form_factor': 'narrow',
         'label': 'Tenori-Loop on a phone'},
    ],
}
write(PWA / 'manifest.webmanifest', json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')

# the service worker precaches every file of the app; its version is a hash of
# them all, so any change to any file makes browsers fetch the new set
files = sorted(p.relative_to(PWA).as_posix() for p in PWA.rglob('*') if p.is_file() and p.name != 'sw.js')
h = hashlib.sha256()
for f in files: h.update(f.encode()); h.update((PWA / f).read_bytes())
sw_src = read(D / 'pwa-src' / 'sw.js')
h.update(sw_src.encode())
# the screenshots are only for the install dialog, so they stay out of the offline copy
precache = ['./'] + [f for f in files if f != 'index.html' and not f.endswith('-OFL.txt') and not f.startswith('screenshots/')]
write(PWA / 'sw.js', sw_src.replace("'__VERSION__'", repr(h.hexdigest()[:12]))
                     .replace('__FILES__', json.dumps(precache, indent=2)))
print('built: artifact %d B, standalone, pwa %d files, version %s' % (len(frag), len(files) + 1, h.hexdigest()[:12]))
