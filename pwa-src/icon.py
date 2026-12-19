# Draws the app icon as SVG. "any" is a rounded tile on transparency;
# "maskable" fills the square and keeps the pads inside the 80% safe zone.
import sys
COL = {'a': '#ffb24c', 'b': '#56d8ff', 'c': '#ff6fc0', 'd': '#9bff7a'}
LIT = {(0, 2): 'a', (1, 3): 'b', (2, 1): 'c', (3, 0): 'd'}     # (column, row from top)

def svg(kind='any'):
    full = kind != 'any'
    k = 0.74 if full else 1.0                  # maskable: shrink the grid into the safe zone
    def X(v): return 256 + (v - 256) * k
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">', '<defs>',
           '<linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b414c"/><stop offset=".5" stop-color="#262b33"/><stop offset="1" stop-color="#15181d"/></linearGradient>',
           '<linearGradient id="pad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#363c46"/><stop offset="1" stop-color="#1b1f25"/></linearGradient>',
           '<filter id="glow" x="-80%%" y="-80%%" width="260%%" height="260%%"><feGaussianBlur stdDeviation="%.1f"/></filter>' % (15 * k)]
    for key, c in COL.items():
        out.append('<radialGradient id="lit%s" cx=".5" cy=".46" r=".62"><stop offset="0" stop-color="#fff"/><stop offset=".12" stop-color="#fff" stop-opacity=".92"/><stop offset=".46" stop-color="%s"/><stop offset=".75" stop-color="%s"/><stop offset="1" stop-color="%s" stop-opacity=".8"/></radialGradient>' % (key, c, c, c))
    out.append('</defs>')
    if full:
        out.append('<rect width="512" height="512" fill="url(#body)"/>')
    else:
        out.append('<rect x="16" y="16" width="480" height="480" rx="108" fill="url(#body)"/>')
        out.append('<rect x="17" y="17" width="478" height="478" rx="107" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="2"/>')
    # the recessed window
    wx, ww = X(70), 372 * k
    out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="#06080b"/>' % (wx, wx, ww, ww, 58 * k))
    out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="%.1f"/>' % (wx, wx + 2 * k, ww, ww, 58 * k, 2 * k))
    step, size, x0 = 84, 68, 96
    for c in range(4):
        for r in range(4):
            x, y, s = X(x0 + c * step), X(x0 + r * step), size * k
            rx = 15 * k
            if (c, r) in LIT:
                key = LIT[(c, r)]
                out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="%s" opacity=".85" filter="url(#glow)"/>' % (x - 6*k, y - 6*k, s + 12*k, s + 12*k, rx, COL[key]))
                out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="url(#lit%s)"/>' % (x, y, s, s, rx, key))
                out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="#fff" opacity=".28"/>' % (x + s * .12, y + s * .06, s * .76, s * .3, rx * .8))
            else:
                out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="#000" opacity=".55"/>' % (x, y + 4 * k, s, s, rx))
                out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="url(#pad)"/>' % (x, y, s, s, rx))
                out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="%.1f"/>' % (x + k, y + k, s - 2*k, s - 2*k, rx, 2 * k))
    out.append('</svg>')
    return '\n'.join(out)

if __name__ == '__main__':
    print(svg(sys.argv[1] if len(sys.argv) > 1 else 'any'))
