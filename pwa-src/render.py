"""Renders the PNG icons and the store screenshots for the PWA build."""
import pathlib, sys
from playwright.sync_api import sync_playwright

PWA = pathlib.Path(sys.argv[1]).resolve()
ICONS = [('icon.svg', 'icon-192.png', 192, True), ('icon.svg', 'icon-512.png', 512, True),
         ('icon.svg', 'favicon-32.png', 32, True),
         ('icon-maskable.svg', 'icon-maskable-192.png', 192, False),
         ('icon-maskable.svg', 'icon-maskable-512.png', 512, False),
         ('icon-maskable.svg', 'apple-touch-icon.png', 180, False)]   # iOS rounds the corners itself

with sync_playwright() as p:
    b = p.chromium.launch()
    for src, dst, n, clear in ICONS:
        pg = b.new_page(viewport={'width': n, 'height': n})
        svg = (PWA / 'icons' / src).read_text(encoding='utf-8').replace('<svg ', '<svg width="%d" height="%d" ' % (n, n), 1)
        pg.set_content('<html><body style="margin:0;background:transparent">' + svg + '</body></html>')
        pg.screenshot(path=str(PWA / 'icons' / dst), omit_background=clear)
        pg.close()
    # screenshots: the app playing its demo pattern, from the built index.html
    for name, w, h, dpr, touch in (('wide', 1440, 900, 1, False), ('narrow', 390, 844, 2, True)):
        ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, has_touch=touch, is_mobile=touch)
        pg = ctx.new_page()
        pg.goto((PWA / 'index.html').as_uri())
        pg.wait_for_function('document.fonts.status === "loaded"')
        pg.wait_for_timeout(300)
        pg.click('#btPlay')
        pg.wait_for_timeout(1500)
        png = PWA / 'screenshots' / (name + '.png')
        pg.screenshot(path=str(png))
        from PIL import Image
        Image.open(png).convert('RGB').save(png.with_suffix('.webp'), quality=86, method=6)
        png.unlink()
        ctx.close()
    b.close()
print('icons and screenshots rendered')
