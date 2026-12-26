# Drives the page the way a person would and checks state, sound and storage.
import sys, json, pathlib
from playwright.sync_api import sync_playwright
url = (pathlib.Path(__file__).resolve().parent.parent / 'dist' / 'TenoriLoop-standalone.html').as_uri()
sys.stdout.reconfigure(encoding='utf-8')     # the messages hold symbols a piped Windows console can't encode
fails = 0
def check(ok, what):
    global fails
    print(('  PASS  ' if ok else '  FAIL  ') + what)
    if not ok: fails += 1
JS_LEVEL = "() => { const a = window.__tenori.A.analyser; if (!a) return 0; const b = new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); return Math.max(...b.map(Math.abs)); }"
def level(pg, ms=1200):
    best = 0
    for _ in range(ms // 100):
        pg.wait_for_timeout(100); best = max(best, pg.evaluate(JS_LEVEL))
    return best

def cell_point(pg, c, r):
    return pg.evaluate("""([c, r]) => { const cv = document.getElementById('grid'), b = cv.getBoundingClientRect();
      const s = b.width, pad = s * 0.035, cell = (s - 2 * pad) / 16;
      return [b.left + pad + (c + 0.5) * cell, b.top + pad + (15 - r + 0.5) * cell]; }""", [c, r])
CELL = "([L,c,r]) => window.__tenori.S.cells[(L*16+c)*16+r]"

with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    for mode in ('worklet', 'script'):
        ctx = b.new_context(viewport={'width': 1440, 'height': 900})
        if mode == 'script':
            ctx.add_init_script("delete window.AudioWorkletNode;")
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(300)
        print('--', mode)
        pg.click('#btPlay'); lv = level(pg)
        check(pg.evaluate("window.__tenori.A.mode") == mode, 'audio path is ' + mode)
        check(lv > 0.02, 'the demo pattern makes sound (peak %.3f)' % lv)
        steps = set()
        for _ in range(14):
            pg.wait_for_timeout(90); steps.add(pg.inner_text('#rdStep'))
        check(len(steps) >= 6, 'the step readout follows the audio (%d distinct)' % len(steps))
        pg.click('#btPlay'); pg.wait_for_timeout(1500)
        check(level(pg, 500) < 0.003, 'STOP lets the notes ring out to silence')
        if mode == 'script': ctx.close(); continue

        # painting: click toggles, a drag paints a run, a drag from a lit cell erases
        pg.evaluate("window.__tenori.S.cells.fill(0)")
        x, y = cell_point(pg, 3, 4); pg.mouse.click(x, y)
        check(pg.evaluate(CELL, [0, 3, 4]) == 1, 'click lights a cell on the current layer')
        pg.mouse.click(x, y)
        check(pg.evaluate(CELL, [0, 3, 4]) == 0, 'a second click clears it')
        x0, y0 = cell_point(pg, 0, 8); x1, y1 = cell_point(pg, 15, 8)
        pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x1, y1, steps=3); pg.mouse.up()
        run = sum(pg.evaluate(CELL, [0, c, 8]) for c in range(16))
        check(run == 16, 'a fast drag across the row leaves no gaps (%d/16)' % run)
        pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x1, y1, steps=2); pg.mouse.up()
        check(sum(pg.evaluate(CELL, [0, c, 8]) for c in range(16)) == 0, 'a drag that starts on a lit cell erases')

        # layers, mute, voice, octave
        pg.click('.lkey[data-l="2"]'); pg.mouse.click(x, y)
        check(pg.evaluate(CELL, [2, 3, 4]) == 1 and pg.evaluate(CELL, [0, 3, 4]) == 0, 'layer 3 paints on its own pattern')
        pg.click('.lkey[data-l="2"]')
        check(pg.evaluate("window.__tenori.S.mute[2]") == 1, 'tapping the selected layer again mutes it')
        pg.click('#btMute')
        check(pg.evaluate("window.__tenori.S.mute[2]") == 0, 'MUTE unmutes it')
        pg.click('.wkey[data-w="4"]')
        check(pg.evaluate("window.__tenori.S.wave[2]") == 4, 'BELL sets the layer voice')
        check(pg.locator('.wkey').count() == 10, 'there are ten voice keys')
        for w, name in ((6, 'KEYS'), (7, 'WOOD'), (8, 'ORGAN'), (9, 'STRINGS')):
            pg.click('.wkey[data-w="%d"]' % w)
            heard = pg.evaluate("""async (w) => { const t = window.__tenori, S = t.S, was = S.cells.slice(), mute = S.mute; S.cells.fill(0); S.mute = [0, 0, 0, 0]; S.cells[2 * 256 + 5] = 1;
              const r = await t.renderPattern({ loops: 1, seamless: false }, () => {}); S.cells.set(was); S.mute = mute; return r.peak; }""", w)
            again = pg.evaluate("() => { const r = window.__tenori.parse(window.__tenori.serialize()); return r.err || r.st.wave[2]; }")
            check(pg.evaluate("window.__tenori.S.wave[2]") == w and name in pg.inner_text('#rdVoice') and heard > 0.03 and again == w,
                  '%s: chosen, named on the display, heard (peak %.2f) and kept in the file' % (name, heard))
        pg.click('.wkey[data-w="4"]')
        px, py = cell_point(pg, 6, 0); pg.mouse.move(px, py); low = pg.inner_text('#rdNote')
        px, py = cell_point(pg, 6, 5); pg.mouse.move(px, py); high = pg.inner_text('#rdNote'); pg.mouse.move(2, 2)
        check((low, high) == ('A4', 'A5') and pg.inner_text('#rdNote') == '', 'the display names the note under the mouse (%s, an octave up %s)' % (low, high))
        pg.click('#octUp'); pg.click('#octUp'); pg.click('#octUp')
        check(pg.evaluate("window.__tenori.S.oct[2]") == 2, 'octave stops at +2')
        pg.click('.pk[data-k="2"]')
        check(pg.evaluate("window.__tenori.S.P.keyRoot") == 2, 'the piano key sets the key to D')
        pg.click('#scUp')
        check(pg.evaluate("window.__tenori.S.P.scaleIdx") == 9, 'MODE ▶ steps to Blues')

        # faders by drag and by keyboard
        box = pg.locator('#fBpm .slot').bounding_box()
        pg.mouse.move(box['x'] + 11, box['y'] + 15); pg.mouse.down(); pg.mouse.move(box['x'] + box['width'] - 11, box['y'] + 15, steps=4); pg.mouse.up()
        check(pg.evaluate("window.__tenori.S.P.bpm") == 240, 'dragging TEMPO to the end gives 240')
        pg.focus('#fBpm'); pg.keyboard.press('PageDown')
        check(pg.evaluate("window.__tenori.S.P.bpm") == 230 and pg.inner_text('#rdBpm') == '230', 'PageDown on the fader steps 10 and the display follows')

        # keyboard shortcuts
        pg.focus('#grid')
        pg.keyboard.press('2'); check(pg.evaluate("1+0") and pg.evaluate("document.querySelector('.lkey[data-l=\"1\"]').classList.contains('latched')"), 'key 2 selects layer 2')
        pg.keyboard.press('ArrowUp'); check(pg.evaluate("window.__tenori.S.P.bpm") == 231, 'up arrow nudges the tempo')
        pg.keyboard.press(']'); check(pg.evaluate("window.__tenori.S.P.keyRoot") == 3, '] transposes up')
        pg.keyboard.press('r'); check(sum(pg.evaluate("Array.from(window.__tenori.S.cells.slice(256,512))")) > 4, 'r writes a random line on layer 2')

        # storage: store, change, recall; then reload restores the autosave
        before = pg.evaluate("window.__tenori.serialize()")
        pg.click('.tab[data-tab="file"]') if pg.is_visible('.tab[data-tab="file"]') else None
        pg.click('#btSave'); pg.click('.skey[data-i="2"]')
        check(pg.evaluate("document.querySelector('.skey[data-i=\"2\"]').classList.contains('lit')"), 'slot 3 lights after STORE')
        pg.keyboard.press('Shift+C')
        check(sum(pg.evaluate("Array.from(window.__tenori.S.cells)")) == 0, 'shift+C clears every layer')
        pg.click('.skey[data-i="2"]')
        check(pg.evaluate("window.__tenori.serialize()") == before, 'slot 3 brings the pattern back exactly')
        pg.wait_for_timeout(600)
        pg.reload(); pg.wait_for_timeout(400)
        check(pg.evaluate("window.__tenori.serialize()") == before, 'a reload restores the working pattern')
        check(pg.evaluate("document.querySelector('.skey[data-i=\"2\"]').classList.contains('lit')"), 'slots survive a reload')

        # the text format: round trip and hostile input
        txt = pg.evaluate("window.__tenori.serialize()")
        rows = [l for l in txt.split('\n') if l and set(l) <= set('.#')]
        check(len(rows) == 64 and all(len(r) == 16 for r in rows), 'the file is 64 grid rows of 16 dots and hashes')
        check('.' not in ''.join(l for l in txt.split('\n') if not set(l) <= set('.#')).replace('TENORILOOP', ''), 'no decimal points anywhere in the numbers')
        bad = ['', 'hello world', 'TENORILOOP 99\nbpm 120\n', 'TENORILOOP 1\nbpm 999999\n', 'TENORILOOP 1\nbpm -50\nscale 400\n',
               'TENORILOOP 1\nlayer 9 1 0 0\n####\n', 'TENORILOOP 1\nlayer 1 99 -80 1\n', txt[:len(txt)//2],
               'TENORILOOP 1\n' + '#' * 5000, 'TENORILOOP 1\nlayer 1 1 0 0\n' + '#' * 400, 'TENORILOOP 1\n\0\0\0binary\0junk\n', 'TENORILOOP 1\nbpm 12.5\n']
        res = pg.evaluate("(cases) => cases.map(c => { try { const r = window.__tenori.parse(c); return r.err ? 'err' : 'ok'; } catch (e) { return 'crash ' + e; } })", bad)
        check(all(r == 'err' for r in res), 'all 12 malformed inputs are refused without a crash ' + str(res))
        check(pg.evaluate("(t) => !window.__tenori.parse(t).err", txt.replace('\n', '\r\n')), 'Windows line endings load')
        check(pg.evaluate("window.__tenori.serialize()") == txt, 'refused files leave the live pattern alone')
        pg.click('#btText'); pg.fill('#patText', 'nonsense'); pg.click('#btLoadText')
        check('not a Tenori' in pg.inner_text('#rdMsg'), 'a bad paste is reported on the display: ' + pg.inner_text('#rdMsg'))
        lcd = pg.evaluate("[...document.fonts].filter(f => f.family.includes('Tenori') && f.status === 'loaded').length")
        check(lcd == 2, 'both LCD fonts are in the page and in use')
        check(not errs, 'no page errors ' + str(errs[:3]))
        ctx.close()
    # on a phone, changing page must not move the grid under the finger
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); pg = ctx.new_page()
    pg.goto(url); pg.wait_for_timeout(400); seen = set()
    for t in ('voice', 'scale', 'mix', 'file'):
        pg.tap('.tab[data-tab="%s"]' % t); pg.wait_for_timeout(60)
        seen.add(tuple(pg.evaluate("() => { const r = document.getElementById('grid').getBoundingClientRect(); return [Math.round(r.top + scrollY), Math.round(r.width)]; }")))
    pg.locator('.skey').nth(2).tap(); pg.wait_for_timeout(80)
    check(pg.evaluate("() => { const e = document.getElementById('rdMsg'); return e.textContent.length > 40 && e.scrollHeight <= e.clientHeight + 2; }"), 'a long message fits on a phone display')
    for w, h in ((390, 844), (390, 664), (360, 640), (430, 932)):
        pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(250)
        r = pg.evaluate("() => [document.querySelector('.bezel').getBoundingClientRect().width / innerWidth, document.documentElement.scrollWidth <= innerWidth]")
        got = []
        for c, row in ((0, 0), (15, 15), (0, 15), (15, 0)):          # the four corners
            was = pg.evaluate("([c, r]) => window.__tenori.S.cells[c * 16 + r]", [c, row]); x, y = cell_point(pg, c, row); pg.touchscreen.tap(x, y)
            got.append(pg.evaluate("([c, r]) => window.__tenori.S.cells[c * 16 + r]", [c, row]) != was)
        check(r[0] > 0.96 and r[1] and all(got), 'at %d x %d the matrix takes %d%% of the width, and its corners answer to touch' % (w, h, r[0] * 100))
    check(len(seen) == 1, 'the grid stays put on all four pages of a phone %s' % sorted(seen))
    ctx.close()

    # the two looks
    PX = "() => { const c = document.getElementById('grid'), p = c.getContext('2d').getImageData(c.width * 0.6 | 0, c.height * 0.12 | 0, 1, 1).data; return p[0] + p[1] + p[2]; }"
    LOOK = "() => document.documentElement.dataset.look || 'dark'"
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, color_scheme='light'); pg = ctx.new_page(); pg.goto(url); pg.wait_for_timeout(300)
    check(pg.evaluate(LOOK) == 'dark' and pg.evaluate(PX) < 150, 'the look is dark until the light one is chosen')
    before = pg.evaluate("window.__tenori.serialize()"); pg.click('#btLook'); pg.wait_for_timeout(200)
    check(pg.evaluate(LOOK) == 'light' and pg.evaluate(PX) > 650 and 'dark' in pg.get_attribute('#btLook', 'aria-label'), 'the key at the top right turns the page and the matrix light')
    check(pg.evaluate("window.__tenori.serialize()") == before, 'and leaves the pattern alone')
    pg.reload(); pg.wait_for_timeout(300)
    check(pg.evaluate(LOOK) == 'light' and pg.evaluate(PX) > 650, 'the light look is remembered')
    pg.click('#btLook'); pg.reload(); pg.wait_for_timeout(300)
    check(pg.evaluate(LOOK) == 'dark' and pg.evaluate(PX) < 150, 'and so is going back to dark')
    pg.evaluate("t => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99'; f.srcdoc = t; document.body.append(f); }", pathlib.Path(__file__).resolve().parent.parent.joinpath('dist', 'TenoriLoop-standalone.html').read_text(encoding='utf-8'))
    pg.wait_for_timeout(700); fr = pg.frames[-1]; fr.click('#btLook'); pg.wait_for_timeout(200)
    check(fr.evaluate(LOOK) == 'light' and fr.evaluate(PX) > 650, 'the key also works in a sandboxed frame, where nothing can be stored')
    ctx.close()
    b.close()
print('ALL UI CHECKS PASSED' if not fails else '%d FAILURE(S)' % fails)
sys.exit(1 if fails else 0)
