"""ManaLoop アイコン生成（図柄のパラメータから icon.svg と PNG 一式を書き出す）
使い方:  python tools/make_icons.py
出力:    icon.svg, icons/icon-192.png, icons/icon-512.png, icons/icon-maskable-512.png, icons/apple-touch-icon.png, icons/favicon-32.png
図柄:    学習→テスト→復習の「ループ矢印」＋ 中央の黄色い点（ひらめき）
"""
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'icons')
os.makedirs(OUT, exist_ok=True)

C1, C2, C3 = (79, 70, 229), (124, 58, 237), (219, 39, 119)   # #4f46e5 → #7c3aed → #db2777

# ---- 図柄（512x512座標） ----
CX, CY, R, W = 256.0, 256.0, 128.0, 46.0     # ループの中心・半径・線幅
A0, A1 = -30.0, 250.0                        # 弧の開始/終了角（画面座標・時計回り）
DOT_R = 46.0


def pt(a, r=R):
    return (CX + r * math.cos(math.radians(a)), CY + r * math.sin(math.radians(a)))


def arrow_head():
    """終端の矢じり（三角形）の3頂点"""
    e = pt(A1)
    t = math.radians(A1)
    d = (-math.sin(t), math.cos(t))          # 時計回りの接線方向
    n = (math.cos(t), math.sin(t))           # 半径方向
    tip = (e[0] + d[0] * 56, e[1] + d[1] * 56)
    b1 = (e[0] + n[0] * 64, e[1] + n[1] * 54)
    b2 = (e[0] - n[0] * 64, e[1] - n[1] * 54)
    return tip, b1, b2


def svg():
    s, e = pt(A0), pt(A1)
    tip, b1, b2 = arrow_head()
    f = lambda p: f'{p[0]:.1f} {p[1]:.1f}'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#4f46e5"/>
      <stop offset=".6" stop-color="#7c3aed"/>
      <stop offset="1" stop-color="#db2777"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#g)"/>
  <path d="M{f(s)}A{R:.0f} {R:.0f} 0 1 1 {f(e)}" fill="none" stroke="#fff" stroke-width="{W:.0f}" stroke-linecap="round"/>
  <path d="M{f(tip)}L{f(b1)}L{f(b2)}Z" fill="#fff" stroke="#fff" stroke-width="10" stroke-linejoin="round"/>
  <circle cx="{CX:.0f}" cy="{CY:.0f}" r="{DOT_R:.0f}" fill="#fde047"/>
</svg>
'''


def gradient(size):
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            a, b, u = (C1, C2, t / 0.6) if t < 0.6 else (C2, C3, (t - 0.6) / 0.4)
            px[x, y] = tuple(round(a[i] + (b[i] - a[i]) * u) for i in range(3))
    return img


def glyph(size, scale):
    S = 4
    N = size * S
    k = N / 512 * scale
    off = (N - 512 * k) / 2
    P = lambda x, y: (off + x * k, off + y * k)

    ring = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(ring)
    c = P(CX, CY)
    ro = (R + W / 2) * k                    # PILのarcは外周基準で内側へ線幅を取る
    d.arc([c[0] - ro, c[1] - ro, c[0] + ro, c[1] + ro], A0, A1, fill=255, width=round(W * k))
    s = P(*pt(A0))
    d.ellipse([s[0] - W * k / 2, s[1] - W * k / 2, s[0] + W * k / 2, s[1] + W * k / 2], fill=255)
    tip, b1, b2 = arrow_head()
    d.polygon([P(*tip), P(*b1), P(*b2)], fill=255)
    d.line([P(*tip), P(*b1), P(*b2), P(*tip)], fill=255, width=round(10 * k), joint='curve')
    ring = ring.resize((size, size), Image.LANCZOS)

    ball = Image.new('L', (N, N), 0)
    p = P(CX, CY)
    ImageDraw.Draw(ball).ellipse([p[0] - DOT_R * k, p[1] - DOT_R * k, p[0] + DOT_R * k, p[1] + DOT_R * k], fill=255)
    return ring, ball.resize((size, size), Image.LANCZOS)


def render(size, rounded, scale):
    bg = gradient(size).convert('RGBA')
    g, ball = glyph(size, scale)
    bg.paste(Image.new('RGBA', (size, size), (255, 255, 255, 255)), (0, 0), g)
    bg.paste(Image.new('RGBA', (size, size), (253, 224, 71, 255)), (0, 0), ball)
    if not rounded:
        return bg
    S = 4
    m = Image.new('L', (size * S, size * S), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size * S - 1, size * S - 1], radius=112 / 512 * size * S, fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(bg, (0, 0), m.resize((size, size), Image.LANCZOS))
    return out


def save(img, name):
    img.save(os.path.join(OUT, name), optimize=True)
    print('wrote', name, img.size)


with open(os.path.join(ROOT, 'icon.svg'), 'w', encoding='utf-8', newline='\n') as fh:
    fh.write(svg())
save(render(512, True, 1.0), 'icon-512.png')
save(render(192, True, 1.0), 'icon-192.png')
save(render(512, False, 0.78), 'icon-maskable-512.png')                  # 全面塗り＋安全領域(中央80%)内に図柄
save(render(180, False, 0.9).convert('RGB'), 'apple-touch-icon.png')     # iOSは角丸を自動で付ける（透過不可）
save(render(32, True, 1.0), 'favicon-32.png')



