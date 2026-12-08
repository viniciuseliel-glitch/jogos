# Ícone da Lua ao Vivo (docs/lua/icones). Rodar: python tools/icone-lua.py
from PIL import Image, ImageDraw, ImageFilter
import os, random, math
S = 1024
PASTA = os.path.join(os.path.dirname(__file__), '..', 'docs', 'lua', 'icones')
random.seed(7)
im = Image.new('RGB', (S, S)); px = im.load()
for y in range(S):
    for x in range(S):
        d = min(((x - S * .75) ** 2 + (y - S * .2) ** 2) ** .5 / (S * 1.2), 1)
        a, b = (30, 42, 78), (4, 6, 14)
        px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * d) for i in range(3))
im = im.convert('RGBA'); d = ImageDraw.Draw(im)
for _ in range(140):
    x, y, r = random.random() * S, random.random() * S, random.random() * 2.6 + .6
    d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, int(90 + random.random() * 160)))
# Terra pequena
ex, ey, er = S * .8, S * .2, S * .075
d.ellipse((ex - er, ey - er, ex + er, ey + er), fill=(60, 130, 230, 255))
d.ellipse((ex - er * .5, ey - er * .55, ex + er * .2, ey + er * .1), fill=(70, 160, 90, 255))
d.ellipse((ex - er * .9, ey + er * .05, ex - er * .1, ey + er * .5), fill=(240, 245, 255, 220))
# Lua grande com sombreamento
cx, cy, R = S * .45, S * .6, S * .36
lua = Image.new('RGBA', (S, S), (0, 0, 0, 0)); lp = lua.load()
L = (-.55, -.5, .67)
for y in range(int(cy - R), int(cy + R)):
    for x in range(int(cx - R), int(cx + R)):
        nx, ny = (x - cx) / R, (y - cy) / R
        q = nx * nx + ny * ny
        if q > 1: continue
        nz = math.sqrt(1 - q)
        l = max(0, nx * L[0] + ny * L[1] + nz * L[2])
        v = .12 + .88 * l ** .8
        mare = .82 if ((nx + .2) ** 2 + (ny + .25) ** 2 < .12 or (nx - .3) ** 2 + (ny - .05) ** 2 < .06) else 1
        c = int(205 * v * mare)
        lp[x, y] = (c, int(c * .98), int(c * .95), 255)
dl = ImageDraw.Draw(lua)
for _ in range(26):
    a, rr = random.random() * 6.28, random.random() ** .6 * .85
    x, y, r = cx + math.cos(a) * rr * R, cy + math.sin(a) * rr * R, R * (.03 + random.random() * .09)
    if ((x - cx) ** 2 + (y - cy) ** 2) ** .5 + r > R * .97: continue
    dl.ellipse((x - r, y - r, x + r, y + r), fill=(0, 0, 0, 55))
    dl.ellipse((x - r * .85, y - r * .7, x + r * .9, y + r), fill=(255, 255, 255, 18))
mask = Image.new('L', (S, S), 0); ImageDraw.Draw(mask).ellipse((cx - R, cy - R, cx + R, cy + R), fill=255)
lua.putalpha(Image.composite(lua.split()[3], Image.new('L', (S, S), 0), mask))
glow = Image.new('RGBA', (S, S), (0, 0, 0, 0)); ImageDraw.Draw(glow).ellipse((cx - R * 1.06, cy - R * 1.06, cx + R * 1.06, cy + R * 1.06), fill=(150, 180, 255, 70))
im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(30)))
im.alpha_composite(lua)
# robozinho na borda da Lua
d = ImageDraw.Draw(im)
rx, ry = cx + R * .42, cy - R * .93
d.rounded_rectangle((rx - 70, ry - 70, rx + 70, ry - 10), 14, fill=(240, 240, 245, 255))
d.rectangle((rx - 66, ry - 40, rx + 66, ry - 32), fill=(214, 160, 40, 255))
d.rectangle((rx - 6, ry - 120, rx + 6, ry - 70), fill=(200, 200, 210, 255))
d.rounded_rectangle((rx - 36, ry - 150, rx + 36, ry - 112), 10, fill=(230, 230, 236, 255))
d.ellipse((rx + 4, ry - 142, rx + 26, ry - 120), fill=(40, 170, 255, 255))
for wx in (-52, 0, 52):
    d.ellipse((rx + wx - 22, ry - 22, rx + wx + 22, ry + 22), fill=(40, 42, 48, 255))
d.line((rx - 70, ry - 60, rx - 130, ry - 110, rx - 150, ry - 70), fill=(220, 220, 228, 255), width=14, joint='curve')
# ponto verde ao vivo
r = S * .045; gx, gy = S * .12, S * .12
d.ellipse((gx - r * 1.6, gy - r * 1.6, gx + r * 1.6, gy + r * 1.6), fill=(63, 242, 141, 70))
d.ellipse((gx - r, gy - r, gx + r, gy + r), fill=(63, 242, 141, 255))
os.makedirs(PASTA, exist_ok=True)
im = im.convert('RGB')
for n in (512, 192, 180, 96):
    im.resize((n, n), Image.LANCZOS).save(os.path.join(PASTA, f'icone-{n}.png'), optimize=True)
print('ok')
