# The hosted build as a browser sees it: manifest, installability, the Web
# Install API, the fallback routes, the service worker and offline use.
import sys, json, threading, functools, http.server, pathlib, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.stdout.reconfigure(encoding='utf-8')     # the messages hold symbols a piped Windows console can't encode
fails = 0
def check(ok, what):
    global fails
    print(('  PASS  ' if ok else '  FAIL  ') + what)
    if not ok: fails += 1

class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.webmanifest': 'application/manifest+json', '.js': 'text/javascript'}
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d' % srv.server_address[1]
APP = BASE + '/docs/'

with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])

    # ---------------------------------------------------------- the manifest as Chrome reads it
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(APP); pg.wait_for_timeout(500)
    cdp = ctx.new_cdp_session(pg)
    man = cdp.send('Page.getAppManifest')
    parsed = json.loads(man.get('data') or '{}')
    check(man['url'].endswith('/docs/manifest.webmanifest') and not man['errors'], 'Chrome reads the manifest with no errors %s' % man['errors'])
    mid = (man.get('manifest') or {}).get('id')
    print('        manifest keys from Chrome:', sorted(man.keys()), '| parsed id:', mid)
    check(mid == BASE + '/tenori-loop', 'the app has an identity of its own on the site: %s' % mid)
    inst = cdp.send('Page.getInstallabilityErrors')['installabilityErrors']
    check(not inst, 'Chrome reports no installability errors %s' % inst)
    for k in ('id', 'start_url', 'name'):
        check(k in parsed, 'the manifest states %s explicitly, as the Web Install API requires' % k)
    check(any('any' in (i.get('purpose') or 'any') for i in parsed['icons']), 'there is an icon with purpose "any"')
    for i in parsed['icons'] + parsed['screenshots']:
        r = pg.request.get(APP + i['src'])
        ok = r.ok
        if ok and i.get('sizes', 'any') != 'any':
            dims = pg.evaluate("async (u) => { const im = new Image(); im.src = u; await im.decode(); return im.naturalWidth + 'x' + im.naturalHeight; }", APP + i['src'])
            ok = dims == i['sizes']
        check(ok, '%s exists and is %s' % (i['src'], i.get('sizes')))
    check(pg.evaluate("typeof navigator.install") == 'function', 'this Chromium has navigator.install()')
    check(pg.evaluate("window.__tenori.installRoute()") == 'web-install' and pg.is_visible('#btInstall'), 'INSTALL shows and will use the Web Install API')
    i, k = pg.locator('#btInstall').bounding_box(), pg.locator('#btLook').bounding_box(); bar = "document.querySelector('meta[name=theme-color]').content"
    dark = pg.evaluate(bar); pg.click('#btLook'); light = pg.evaluate(bar); pg.click('#btLook')
    check(i['x'] + i['width'] + 5 <= k['x'] and light != dark and pg.evaluate(bar) == dark, 'the look key has its own place beside INSTALL, and changes the title bar (%s, %s)' % (dark, light))

    # ---------------------------------------------------------- the real API, from a real click
    pg.evaluate("""() => { const real = navigator.install.bind(navigator); window.__calls = [];
        navigator.install = function () { window.__calls.push({ args: arguments.length, activation: navigator.userActivation.isActive });
          const p = real.apply(null, arguments); p.then(r => window.__res = 'resolved', e => window.__res = e.name + ': ' + e.message); return p; }; }""")
    pg.click('#btInstall'); pg.wait_for_timeout(2500)
    calls, res = pg.evaluate("window.__calls"), pg.evaluate("window.__res")
    check(len(calls) == 1 and calls[0]['args'] == 0 and calls[0]['activation'], 'the click calls navigator.install() with no arguments, inside the user activation')
    print('        browser answered:', res or 'still waiting (install dialog open)')
    check(not res or not res.startswith('DataError'), 'Chrome accepts the manifest for installing (no DataError)')
    msg = pg.inner_text('#rdMsg'); print('        display:', msg or '(nothing yet)')
    # close that window and its dialog; in a fresh one, a call with no click is refused
    ctx.close()
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    # Playwright's own evaluate() counts as a user gesture, so the page makes
    # this call itself from a timer, with no click and no evaluate before it.
    ctx.add_init_script("""addEventListener('load', () => setTimeout(() => {
        window.__noclick = 'activation ' + navigator.userActivation.isActive + ', ';
        let p; try { p = navigator.install(); } catch (e) { window.__noclick += 'thrown ' + e.name; return; }
        p.then(() => window.__noclick += 'resolved', e => window.__noclick += 'rejected ' + e.name);
        setTimeout(() => { if (!/ed /.test(window.__noclick)) window.__noclick += 'no answer'; }, 3000); }, 1500));""")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(APP); pg.wait_for_timeout(5000)
    r2 = pg.evaluate("window.__noclick")
    check(r2 is not None and 'activation false' in r2 and 'NotAllowedError' in r2, 'a call with no click is refused: %s' % r2)

    # ---------------------------------------------------------- the service worker and offline use
    pg.reload(); pg.wait_for_timeout(400)
    pg.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)
    cache = pg.evaluate("async () => { const k = await caches.keys(); const c = await caches.open(k[0]); return [k, (await c.keys()).map(r => r.url.replace(location.origin, ''))]; }")
    check(len(cache[0]) == 1 and cache[0][0].startswith('tenori-loop-'), 'one versioned cache: %s' % cache[0][0])
    check(len(cache[1]) >= 15, '%d files kept for offline use' % len(cache[1]))
    ctx.set_offline(True)
    pg.reload(); pg.wait_for_timeout(600)
    fonts = pg.evaluate("Promise.all(['600 12px \"Saira Semi Condensed\"', '400 12px \"Martian Mono\"', '15px \"Tenori LCD\"', '32px \"Tenori Seg\"'].map(f => document.fonts.load(f))).then(r => r.every(x => x.length && x[0].status === 'loaded'), () => false)")
    check(pg.is_visible('#grid') and pg.title() == 'Tenori-Loop', 'offline, the app opens from the cache')
    check(fonts, 'offline, both typefaces load from the app folder')
    pg.click('#btPlay'); pg.wait_for_timeout(1200)
    steps = set()
    for _ in range(8): pg.wait_for_timeout(100); steps.add(pg.inner_text('#rdStep'))
    check(len(steps) >= 4, 'offline, the pattern plays (%d steps seen)' % len(steps))
    pg.evaluate("() => { const x = window.__tenori.EX; x.loops = 1; x.seamless = true; }")
    with pg.expect_download() as dl: pg.click('#btWav')
    check(dl.value.suggested_filename.endswith('.wav'), 'offline, SAVE AUDIO saves %s' % dl.value.suggested_filename)
    ctx.set_offline(False)
    check(not [e for e in errs if 'net::' not in e], 'no page errors %s' % errs[:3])
    ctx.close()

    # ---------------------------------------------------------- running as an installed app
    # Chrome's emulation has no display-mode, so the page is told it directly
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    ctx.add_init_script("""const mm = window.matchMedia.bind(window);
        window.matchMedia = (q) => /display-mode:\\s*standalone/.test(q)
          ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q);""")
    pg = ctx.new_page()
    pg.goto(APP); pg.wait_for_timeout(400)
    check(pg.evaluate("matchMedia('(display-mode: standalone)').matches") and not pg.is_visible('#btInstall'), 'in the installed app the INSTALL key is hidden')
    check(pg.is_visible('.brand small'), 'and the case shows its subtitle again')
    ctx.close()

    # ---------------------------------------------------------- browsers without the Web Install API
    # Chrome on Android: the saved beforeinstallprompt event
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    ctx.add_init_script("delete Navigator.prototype.install;")
    pg = ctx.new_page(); pg.goto(APP); pg.wait_for_timeout(300)
    check(not pg.is_visible('#btInstall'), 'with no install route yet, the key stays hidden')
    pg.evaluate("""() => { const e = new Event('beforeinstallprompt', { cancelable: true });
        e.prompt = () => { window.__prompted = true; return Promise.resolve(); };
        e.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
        window.dispatchEvent(e); window.__prevented = e.defaultPrevented; }""")
    check(pg.evaluate("window.__prevented") and pg.is_visible('#btInstall'), 'beforeinstallprompt: the browser bar is held back and INSTALL appears')
    pg.tap('#btInstall'); pg.wait_for_timeout(300)
    check(pg.evaluate("window.__prompted") and not pg.is_visible('#btInstall'), 'INSTALL opens that prompt; accepted, the key goes away')
    ctx.close()
    # Safari on iPhone: a hint, since only the Share menu can install
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True,
        user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1')
    ctx.add_init_script("delete Navigator.prototype.install;")
    pg = ctx.new_page(); pg.goto(APP); pg.wait_for_timeout(300)
    pg.tap('#btInstall'); pg.wait_for_timeout(100)
    check('Add to Home Screen' in pg.inner_text('#rdMsg'), 'iPhone: INSTALL explains the Share menu: ' + pg.inner_text('#rdMsg'))
    pg.screenshot(path=str(ROOT / 'test' / 'iphone.png'))
    ctx.close()
    # error answers from the API are explained on the display
    for name, want in (('AbortError', 'cancelled'), ('DataError', "can't be installed")):
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}); pg = ctx.new_page()
        ctx.add_init_script("Navigator.prototype.install = function () { return Promise.reject(new DOMException('x', '%s')); };" % name)
        pg.goto(APP); pg.wait_for_timeout(300); pg.click('#btInstall'); pg.wait_for_timeout(200)
        check(want in pg.inner_text('#rdMsg') and pg.is_visible('#btInstall'), '%s is reported (%s) and INSTALL stays' % (name, pg.inner_text('#rdMsg')))
        ctx.close()

    # ---------------------------------------------------------- the other two builds stay as they were
    for f in ('TenoriLoop-standalone.html',):
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}); pg = ctx.new_page()
        pg.goto(BASE + '/dist/' + f); pg.wait_for_timeout(400)
        regs = pg.evaluate("navigator.serviceWorker.getRegistrations().then(r => r.length)")
        check(not pg.is_visible('#btInstall') and regs == 0, '%s: no INSTALL key and no service worker' % f)
        ctx.close()
    # inside a frame (as on claude.ai) the hosted app hides the key too
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}); pg = ctx.new_page()
    pg.set_content('<iframe src="%s" style="width:1200px;height:800px"></iframe>' % APP); pg.wait_for_timeout(800)
    fr = pg.frames[1]
    check(not fr.is_visible('#btInstall'), 'framed by another page, the INSTALL key is hidden')
    ctx.close()
    b.close()
srv.shutdown()
print('ALL PWA CHECKS PASSED' if not fails else '%d FAILURE(S)' % fails)
sys.exit(1 if fails else 0)
