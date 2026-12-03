# 앱 아이콘·첫 화면(스플래시) 그림 만들기.
# 원본: resources/icon-source.png (파란 바탕 #1F5FBF 위 흰 붓글씨 'ᄒᆞᆫ', 대표 제작 2026-12-03)
# 결과: resources/android/res/...  (빌드 때 scripts/patch-manifest.mjs가 android/app/src/main/res에 덮어쓴다)
#       resources/store/icon-512.png (플레이 스토어 등록용)
# 실행: py -3 scripts/make-icons.py   (Pillow 필요)
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'resources', 'icon-source.png')
RES = os.path.join(ROOT, 'resources', 'android', 'res')
STORE = os.path.join(ROOT, 'resources', 'store')
BLUE = (31, 95, 191)  # #1F5FBF

def glyph():
    """원본에서 흰 글자만 떼어 투명 배경 그림으로 만든다(파란 정도로 투명도를 정해 가장자리를 부드럽게)."""
    im = Image.open(SRC).convert('RGB')
    w, h = im.size
    out = Image.new('RGBA', (w, h), (255, 255, 255, 0))
    px, op = im.load(), out.load()
    for y in range(h):
        for x in range(w):
            r = px[x, y][0]
            a = max(0, min(255, round((r - BLUE[0]) * 255 / (255 - BLUE[0]))))
            op[x, y] = (255, 255, 255, a)
    return out.crop(out.getbbox())

G = glyph()

def place(size, glyph_h_ratio, bg):
    """정사각형(또는 w×h) 캔버스 가운데에 글자를 높이 비율로 놓는다."""
    W, H = size
    canvas = Image.new('RGBA', (W, H), bg)
    gh = round(min(W, H) * glyph_h_ratio)
    gw = round(G.width * gh / G.height)
    g = G.resize((gw, gh), Image.LANCZOS)
    canvas.alpha_composite(g, ((W - gw) // 2, (H - gh) // 2))
    return canvas

def save(img, *parts, rgb=False):
    path = os.path.join(*parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    (img.convert('RGB') if rgb else img).save(path, optimize=True)

DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for d, k in DENS.items():
    # 예전 방식 아이콘(네모·동그라미): 바탕 포함, 글자 높이 68%
    legacy = place((round(48 * k),) * 2, 0.68, BLUE + (255,))
    save(legacy, RES, 'mipmap-' + d, 'ic_launcher.png', rgb=True)
    save(legacy, RES, 'mipmap-' + d, 'ic_launcher_round.png', rgb=True)
    # 적응형 아이콘 앞그림(108dp): 휴대폰이 가운데 지름 약 61%만 보여 주므로 글자 높이 50%
    fg = place((round(108 * k),) * 2, 0.50, (255, 255, 255, 0))
    save(fg, RES, 'mipmap-' + d, 'ic_launcher_foreground.png')

# 첫 화면(스플래시): 파란 바탕 가운데 글자
SPLASH = {
    'drawable': (480, 320),
    'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480), 'drawable-land-xhdpi': (1280, 720),
    'drawable-land-xxhdpi': (1600, 960), 'drawable-land-xxxhdpi': (1920, 1280),
    'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800), 'drawable-port-xhdpi': (720, 1280),
    'drawable-port-xxhdpi': (960, 1600), 'drawable-port-xxxhdpi': (1280, 1920),
}
for d, size in SPLASH.items():
    save(place(size, 0.34, BLUE + (255,)), RES, d, 'splash.png', rgb=True)

# 적응형 아이콘 바탕색
os.makedirs(os.path.join(RES, 'values'), exist_ok=True)
with open(os.path.join(RES, 'values', 'ic_launcher_background.xml'), 'w', encoding='utf-8') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
            '    <color name="ic_launcher_background">#1F5FBF</color>\n</resources>\n')

# 플레이 스토어 아이콘(512×512, 스토어가 모서리를 둥글게 깎는다)
save(place((512, 512), 0.72, BLUE + (255,)), STORE, 'icon-512.png', rgb=True)
print('아이콘 생성 완료')
