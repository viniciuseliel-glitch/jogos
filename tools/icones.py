# Gera os ícones do menu (docs/icones), das Palavras Cruzadas e do Rumo ao Topo.
# Rodar: python tools/icones.py
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
S = 1024
RAIZ = os.path.join(os.path.dirname(__file__), '..', 'docs')
F = 'C:/Windows/Fonts/ariblk.ttf'

def fundo():
    im = Image.new('RGB', (S, S)); px = im.load()
    for y in range(S):
        for x in range(S):
            d = min((((x - S * .3) ** 2 + (y - S * .2) ** 2) ** .5) / (S * 1.1), 1)
            a, b = (92, 48, 190), (18, 10, 43)
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * d) for i in range(3))
    return im.convert('RGBA')

def peca(im, x0, y0, w, cor, base, letra=None, fonte=None, cor_letra=(255, 255, 255), raio=.18):
    sb = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sb).rounded_rectangle((x0, y0 + w * .1, x0 + w, y0 + w * 1.12), w * raio, fill=(0, 0, 0, 120))
    im.alpha_composite(sb.filter(ImageFilter.GaussianBlur(w * .06)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((x0, y0 + w * .07, x0 + w, y0 + w * 1.07), w * raio, fill=base)
    d.rounded_rectangle((x0, y0, x0 + w, y0 + w), w * raio, fill=cor)
    if letra: d.text((x0 + w / 2, y0 + w / 2 + w * .02), letra, font=fonte, fill=cor_letra, anchor='mm')

def salvar(im, pasta):
    os.makedirs(pasta, exist_ok=True)
    im = im.convert('RGB')
    for n in (512, 192, 180, 96):
        im.resize((n, n), Image.LANCZOS).save(os.path.join(pasta, f'icone-{n}.png'), optimize=True)

# menu: 4 peças coloridas (um jogo cada) + ponto verde "ao vivo"
im = fundo()
w = S * .3; gap = S * .05; x0 = (S - 2 * w - gap) / 2; y0 = S * .17
f = ImageFont.truetype(F, int(w * .58))
cores = [((255, 79, 163, 255), (181, 31, 102, 255), 'J'), ((41, 216, 255, 255), (0, 130, 170, 255), 'O'),
         ((63, 242, 141, 255), (26, 169, 91, 255), 'G'), ((255, 210, 63, 255), (179, 122, 0, 255), 'O')]
for i, (c, b, l) in enumerate(cores):
    peca(im, x0 + (i % 2) * (w + gap), y0 + (i // 2) * (w + gap), w, c, b, l, f, (40, 18, 80))
d = ImageDraw.Draw(im)
r = S * .045; cx, cy = S * .5, S * .085
d.ellipse((cx - r * 1.5, cy - r * 1.5, cx + r * 1.5, cy + r * 1.5), fill=(63, 242, 141, 70))
d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(63, 242, 141, 255))
salvar(im, os.path.join(RAIZ, 'icones'))

# palavras cruzadas: pedaço de grade com duas palavras se cruzando
im = fundo()
w = S * .15; g = S * .018
f = ImageFont.truetype(F, int(w * .6))
BR, BR_B = (255, 255, 255, 255), (185, 168, 232, 255)
RX, RX_B = (180, 140, 255, 255), (110, 70, 200, 255)
ox = (S - (5 * w + 4 * g)) / 2; oy = (S - (5 * w + 4 * g)) / 2
horiz = 'CRUZA'   # linha 2
vert = 'GRADE'    # coluna 1 (cruza no R)
for i, l in enumerate(vert):
    if i == 1: continue
    peca(im, ox + 1 * (w + g), oy + i * (w + g), w, BR, BR_B, l, f, (42, 20, 96))
for i, l in enumerate(horiz):
    cor, base = (RX, RX_B) if i == 1 else (BR, BR_B)
    peca(im, ox + i * (w + g), oy + 1 * (w + g), w, cor, base, l, f, (255, 255, 255) if i == 1 else (42, 20, 96))
salvar(im, os.path.join(RAIZ, 'palavras-cruzadas', 'icones'))
# rumo ao topo: escada de peças subindo até uma peça dourada com "?"
im = fundo()
w = S * .17; g = S * .02
f = ImageFont.truetype(F, int(w * .62))
ox = (S - (4 * w + 3 * g)) / 2; oy = (S - (4 * w + 3 * g)) / 2 + S * .02
ROXO, ROXO_B = (139, 92, 255, 255), (80, 40, 190, 255)
OURO, OURO_B = (255, 207, 74, 255), (176, 110, 0, 255)
for col in range(4):
    for lin in range(col + 1):
        y = oy + (3 - lin) * (w + g)
        topo = col == 3 and lin == 3
        peca(im, ox + col * (w + g), y, w, OURO if topo else ROXO, OURO_B if topo else ROXO_B, '?' if topo else None, f, (74, 42, 0))
salvar(im, os.path.join(RAIZ, 'rumo-ao-topo', 'icones'))
print('ok')
