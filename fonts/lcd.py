"""Draws the two display fonts and writes them as WOFF, with no other tools.

    tenori-lcd.woff   5 x 7 dot matrix, for text
    tenori-seg.woff   seven segments, for the tempo

Run:  python fonts/lcd.py     (only after changing a shape here)

build.py puts both files inside the page, so they work offline everywhere.
"""
import pathlib, struct, zlib

EM = 1000
DOT, SIZE = 100, 86            # dot pitch and dot size: a font size of 20 px gives 2 px dots

# Five columns per character; bit 0 is the top row, bits 0-6 stand on the
# baseline and bit 7 hangs below it.
COLS = {
    ' ': '0000000000', '!': '00005F0000', '"': '0007000700', '#': '147F147F14', '$': '242A7F2A12', '%': '2313086462',
    '&': '3649552250', "'": '0000070000', '(': '001C224100', ')': '0041221C00', '*': '14083E0814', '+': '08083E0808',
    ',': '0080600000', '-': '0808080808', '.': '0000600000', '/': '2010080402',
    '0': '3E5149453E', '1': '00427F4000', '2': '4261514946', '3': '2241494936', '4': '1814127F10', '5': '2745454539',
    '6': '3C4A494930', '7': '0171090503', '8': '3649494936', '9': '064949291E', ':': '0000240000', ';': '0080640000',
    '<': '0814224100', '=': '1414141414', '>': '0041221408', '?': '0201510906', '@': '3E415D551E',
    'A': '7E1111117E', 'B': '7F49494936', 'C': '3E41414122', 'D': '7F4141413E', 'E': '7F49494941', 'F': '7F09090901',
    'G': '3E4149497A', 'H': '7F0808087F', 'I': '00417F4100', 'J': '2040413F01', 'K': '7F08142241', 'L': '7F40404040',
    'M': '7F020C027F', 'N': '7F0408107F', 'O': '3E4141413E', 'P': '7F09090906', 'Q': '3E4151215E', 'R': '7F09192946',
    'S': '4649494931', 'T': '01017F0101', 'U': '3F4040403F', 'V': '1F2040201F', 'W': '3F4038403F', 'X': '6314081463',
    'Y': '0708700807', 'Z': '6151494543', '[': '007F414100', '\\': '0204081020', ']': '0041417F00', '^': '0402010204',
    '_': '4040404040', '`': '0001020400',
    'a': '2054545478', 'b': '7F48444438', 'c': '3844444420', 'd': '384444487F', 'e': '3854545418', 'f': '087E090102',
    'g': '18A4A4A47C', 'h': '7F08040478', 'i': '00447D4000', 'j': '4080847D00', 'k': '7F10284400', 'l': '00417F4000',
    'm': '7C04180478', 'n': '7C08040478', 'o': '3844444438', 'p': 'FC24242418', 'q': '18242424FC', 'r': '7C08040408',
    's': '4854545420', 't': '043F444020', 'u': '3C4040207C', 'v': '1C2040201C', 'w': '3C4030403C', 'x': '4428102844',
    'y': '1CA0A0A07C', 'z': '4464544C44', '{': '0008364100', '|': '00007F0000', '}': '0041360800', '~': '0804080804',
    '\u00b7': '0000080000', '\u00d7': '2214081422', '\u2013': '0808080808', '\u2212': '0808080808', '\u2019': '0000070000',
    '\u2026': '4000400040', '\u25b6': '007F3E1C08',
}

def box(x, y, w, h): return [(x, y), (x, y + h), (x + w, y + h), (x + w, y)]

def matrix():
    out = {}
    for ch, hexes in COLS.items():
        cols = bytes.fromhex(hexes); assert len(cols) == 5, ch
        m = (DOT - SIZE) // 2
        out[ch] = [box(50 + c * DOT + m, (6 - r) * DOT + m, SIZE, SIZE) for c in range(5) for r in range(8) if cols[c] >> r & 1]
    return 600, 850, 250, out

def segments():
    W, H, T, X, gap = 440, 760, 104, 70, 9          # digit box, stroke, left margin, half the gap between segments
    t = T // 2
    def hor(y): return [(X + t + gap, y), (X + T + gap, y + t), (X + W - T - gap, y + t), (X + W - t - gap, y), (X + W - T - gap, y - t), (X + T + gap, y - t)]
    def ver(x, a, b): return [(x, a + gap), (x - t, a + t + gap), (x - t, b - t - gap), (x, b - gap), (x + t, b - t - gap), (x + t, a + t + gap)]
    lo, mid, hi, l, r = t, H // 2, H - t, X + t, X + W - t
    seg = {'a': hor(hi), 'b': ver(r, mid, hi), 'c': ver(r, lo, mid), 'd': hor(lo), 'e': ver(l, lo, mid), 'f': ver(l, mid, hi), 'g': hor(mid)}
    lean = lambda pts: [(round(x + y * 0.08), y) for x, y in pts]
    on = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': ''}
    return 620, 850, 250, {ch: [lean(seg[k]) for k in ks] for ch, ks in on.items()}

def glyf(contours):
    if not contours: return b''
    def area(p): return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))
    contours = [p if area(p) < 0 else p[::-1] for p in contours]       # TrueType fills clockwise outlines
    pts = [q for p in contours for q in p]; xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    out = struct.pack('>5h', len(contours), min(xs), min(ys), max(xs), max(ys)); n = -1
    for p in contours: n += len(p); out += struct.pack('>H', n)
    out += struct.pack('>H', 0) + b'\x01' * len(pts)                    # no hinting; every point on the curve
    for v in (xs, ys): out += b''.join(struct.pack('>h', b - a) for a, b in zip([0] + v[:-1], v))
    return out + b'\0' * (-len(out) % 4)

def woff(name, adv, asc, desc, glyphs):
    chars = sorted(glyphs); shapes = [[box(60, 0, 40, 700), box(60, 660, 440, 40), box(460, 0, 40, 700), box(60, 0, 440, 40)]] + [glyphs[c] for c in chars]
    data = [glyf(s) for s in shapes]; loca, at = [0], 0
    for d in data: at += len(d); loca.append(at)
    pts = [[q for p in s for q in p] for s in shapes]; every = [q for p in pts for q in p]
    x0, y0, x1, y1 = min(q[0] for q in every), min(q[1] for q in every), max(q[0] for q in every), max(q[1] for q in every)
    lsb = [min([q[0] for q in p], default=0) for p in pts]; n = len(shapes)
    runs = []                                                           # cmap format 4: runs of consecutive characters
    for i, c in enumerate(chars):
        if runs and ord(c) == runs[-1][1] + 1: runs[-1][1] += 1
        else: runs.append([ord(c), ord(c), i + 1])
    ends = [r[1] for r in runs] + [0xFFFF]; starts = [r[0] for r in runs] + [0xFFFF]; k = len(ends)
    delta = [(r[2] - r[0]) & 0xFFFF for r in runs] + [1]; e = k.bit_length() - 1; sr = 2 << e
    sub = struct.pack('>4H', k * 2, sr, e, k * 2 - sr) + struct.pack('>%dH' % k, *ends) + b'\0\0' + struct.pack('>%dH' % k, *starts) + struct.pack('>%dH' % k, *delta) + b'\0\0' * k
    cmap = struct.pack('>4HL', 0, 1, 3, 1, 12) + struct.pack('>3H', 4, len(sub) + 6, 0) + sub
    ps = name.replace(' ', ''); names = [(1, name), (2, 'Regular'), (3, ps + ' 1'), (4, name), (5, 'Version 1.0'), (6, ps + '-Regular')]
    rec = store = b''
    for i, t in names: t = t.encode('utf-16-be'); rec += struct.pack('>6H', 3, 1, 0x409, i, len(t), len(store)); store += t
    os2 = struct.pack('>HhHHH', 4, adv, 400, 5, 0) + struct.pack('>10h', 650, 600, 0, 75, 650, 600, 0, 350, 50, 300) + struct.pack('>h', 0) + bytes([2, 0, 5, 9, 0, 0, 0, 0, 0, 0]) \
        + struct.pack('>4L', 1, 0, 0, 0) + b'NONE' + struct.pack('>3H', 0x40, ord(chars[0]), ord(chars[-1])) + struct.pack('>3h2H', asc, -desc, 0, asc, desc) \
        + struct.pack('>2L', 1, 0) + struct.pack('>2h3H', 500, 700, 0, 32, 0)
    tables = {
        b'OS/2': os2, b'cmap': cmap, b'glyf': b''.join(data),
        b'head': struct.pack('>4L2H2q4h2H3h', 0x10000, 0x10000, 0, 0x5F0F3CF5, 3, EM, 0, 0, x0, y0, x1, y1, 0, 8, 2, 1, 0),
        b'hhea': struct.pack('>L3hH11hH', 0x10000, asc, -desc, 0, adv, min(lsb), min(adv - max([q[0] for q in p], default=0) for p in pts), x1, 1, 0, 0, 0, 0, 0, 0, 0, n),
        b'hmtx': b''.join(struct.pack('>Hh', adv, v) for v in lsb), b'loca': struct.pack('>%dL' % (n + 1), *loca),
        b'maxp': struct.pack('>L14H', 0x10000, n, max(map(len, pts)), max(map(len, shapes)), 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0),
        b'name': struct.pack('>3H', 0, len(names), 6 + len(rec)) + rec + store, b'post': struct.pack('>2L2h5L', 0x30000, 0, -100, 50, 1, 0, 0, 0, 0),
    }
    def total(b): b += b'\0' * (-len(b) % 4); return sum(struct.unpack('>%dL' % (len(b) // 4), b)) & 0xFFFFFFFF
    m = len(tables); e = m.bit_length() - 1; sr = 16 << e; at = 12 + 16 * m
    top = struct.pack('>L4H', 0x10000, m, sr, e, m * 16 - sr); body = b''
    for t, d in sorted(tables.items()): top += t + struct.pack('>3L', total(d), at, len(d)); body += d + b'\0' * (-len(d) % 4); at += len(d) + (-len(d) % 4)
    sums = {t: total(d) for t, d in tables.items()}; h = tables[b'head']
    tables[b'head'] = h[:8] + struct.pack('>L', (0xB1B0AFBA - total(top + body)) & 0xFFFFFFFF) + h[12:]
    entries = files = b''; pos = 44 + 20 * m
    for t, d in sorted(tables.items()):
        z = zlib.compress(d, 9); z = z if len(z) < len(d) else d
        entries += t + struct.pack('>4L', pos + len(files), len(z), len(d), sums[t]); files += z + b'\0' * (-len(z) % 4)
    return b'wOFF' + struct.pack('>2L2HL2H5L', 0x10000, pos + len(files), m, 0, at, 1, 0, 0, 0, 0, 0, 0) + entries + files

if __name__ == '__main__':
    here = pathlib.Path(__file__).resolve().parent
    for f, name, font in (('tenori-lcd.woff', 'Tenori LCD', matrix()), ('tenori-seg.woff', 'Tenori Seg', segments())):
        b = woff(name, *font); (here / f).write_bytes(b); print(f, len(b), 'bytes,', len(font[3]), 'characters')
