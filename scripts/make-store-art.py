# 플레이 스토어용 화면 캡처와 그래픽 이미지(1024×500)를 만든다.
# 1) 지어낸 예시 문서(HWPX·XLSX·PDF)를 resources/store/demo/에 만든다(실제 문서는 쓰지 않는다).
# 2) www를 띄워 Chrome(Playwright)으로 휴대폰 크기(360×640, 3배 = 1080×1920) 화면을 찍는다.
# 3) 파란 바탕 위에 설명 문구와 화면을 얹어 resources/store/screenshots/{ko,en}/에 저장한다.
# 실행: py -3 scripts/make-store-art.py   (Pillow, openpyxl, playwright, 설치된 Chrome 필요. 먼저 npm run libs)
import os, io, time, urllib.parse, zipfile, threading, functools, http.server
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import openpyxl
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
WWW = os.path.join(ROOT, 'www')
STORE = os.path.join(ROOT, 'resources', 'store')
DEMO = os.path.join(STORE, 'demo')
RAW = os.path.join(STORE, 'screenshots', 'raw')
BLUE = (31, 95, 191)
FONT_B = 'C:/Windows/Fonts/malgunbd.ttf'
FONT_R = 'C:/Windows/Fonts/malgun.ttf'
for d in (DEMO, RAW):
    os.makedirs(d, exist_ok=True)

# ---------------------------------------------------------------- 예시 문서
def make_hwpx(path):
    NS = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head"'
    header = f'''<?xml version="1.0" encoding="UTF-8"?>
<hh:head {NS}><hh:refList>
<hh:charProperties>
<hh:charPr id="0" height="1000"/>
<hh:charPr id="1" height="1600"><hh:bold/></hh:charPr>
<hh:charPr id="2" height="1150"><hh:bold/></hh:charPr>
<hh:charPr id="3" height="900"/>
</hh:charProperties>
<hh:paraProperties>
<hh:paraPr id="0"><hh:align horizontal="JUSTIFY"/></hh:paraPr>
<hh:paraPr id="1"><hh:align horizontal="CENTER"/></hh:paraPr>
<hh:paraPr id="2"><hh:align horizontal="RIGHT"/></hh:paraPr>
</hh:paraProperties>
</hh:refList></hh:head>'''

    def p(text, cp=0, pp=0):
        return f'<hp:p paraPrIDRef="{pp}"><hp:run charPrIDRef="{cp}"><hp:t>{text}</hp:t></hp:run></hp:p>'

    def cell(text, cp=0, pp=0):
        return f'<hp:tc><hp:subList>{p(text, cp, pp)}</hp:subList></hp:tc>'

    rows = [('구분', '내용'), ('사업 기간', '2027. 1. ~ 2027. 12.'), ('지원 대상', '주민 5명 이상이 함께하는 모임'),
            ('지원 금액', '모임당 최대 500만 원'), ('신청 기간', '2026. 12. 15. ~ 2027. 1. 9.')]
    tbl = '<hp:tbl>' + ''.join(
        '<hp:tr>' + cell(a, 2 if i == 0 else 0, 1) + cell(b, 2 if i == 0 else 0, 1 if i == 0 else 0) + '</hp:tr>'
        for i, (a, b) in enumerate(rows)) + '</hp:tbl>'
    body = ''.join([
        p('2026년 마을 공동체 지원사업 안내', 1, 1),
        p('행복마을 주민자치회', 3, 2),
        p('주민 여러분이 직접 계획하고 함께 만들어 가는 마을 공동체 지원사업을 아래와 같이 안내합니다. 관심 있는 분들의 많은 신청을 바랍니다.'),
        p('1. 사업 개요', 2),
        f'<hp:p paraPrIDRef="0"><hp:run charPrIDRef="0">{tbl}</hp:run></hp:p>',
        p('2. 신청 방법', 2),
        p('가. 신청서와 사업계획서를 작성하여 마을회관에 직접 내거나 전자우편으로 보냅니다.'),
        p('나. 신청서 양식은 마을회관과 주민자치회 게시판에서 받을 수 있습니다.'),
        p('다. 접수된 신청서는 심사를 거쳐 2027년 1월 말에 결과를 알려 드립니다.'),
        p('3. 지원 내용', 2),
        p('가. 모임 활동에 필요한 재료비, 강사비, 장소 사용료'),
        p('나. 활동 결과를 알리는 홍보물 제작비'),
        p('4. 문의', 2),
        p('마을 공동체 지원센터 (평일 오전 9시 ~ 오후 6시)'),
    ])
    section = f'<?xml version="1.0" encoding="UTF-8"?><hp:sec {NS}>{body}</hp:sec>'
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/hwp+zip')
        z.writestr('Contents/header.xml', header)
        z.writestr('Contents/section0.xml', section)

def make_xlsx(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = '견적서'
    thin = Side(style='thin', color='999999')
    box = Border(left=thin, right=thin, top=thin, bottom=thin)
    ws.append(['견 적 서'])
    ws.merge_cells('A1:F1')
    ws['A1'].font = Font(bold=True, size=16)
    ws['A1'].alignment = Alignment(horizontal='center')
    ws.append(['받는 곳: 행복마을 주민자치회', None, None, None, None, '2026. 12. 4.'])
    ws.merge_cells('A2:D2')  # 긴 글이 A열을 넓히지 않게
    ws.append([])
    ws.append(['품명', '규격', '수량', '단위', '단가', '금액'])
    items = [('회의용 책상', '1800×600', 6, '개', 185000), ('접이식 의자', '철제', 30, '개', 32000),
             ('화이트보드', '1200×900', 2, '개', 98000), ('빔 프로젝터', '4000안시', 1, '대', 690000),
             ('스크린', '100인치', 1, '개', 145000), ('멀티탭', '6구 3m', 8, '개', 15000),
             ('설치비', '', 1, '식', 150000)]
    for i, (a, b, q, u, price) in enumerate(items, start=5):
        ws.append([a, b, q, u, price, f'=C{i}*E{i}'])
    last = 4 + len(items)
    ws.append(['합계', None, None, None, None, f'=SUM(F5:F{last})'])
    for row in ws.iter_rows(min_row=4, max_row=last + 1, max_col=6):
        for c in row:
            c.border = box
            if c.column >= 5:
                c.number_format = '#,##0'
    for c in ws[4]:
        c.font = Font(bold=True)
        c.fill = PatternFill('solid', fgColor='DDE6F4')
    ws.cell(last + 1, 1).font = Font(bold=True)
    for col, w in zip('ABCDEF', (9, 8, 4, 4, 8, 9)):
        ws.column_dimensions[col].width = w
    ref = wb.create_sheet('참고')
    ref.append(['납품 기한', '주문 후 2주'])
    ref.append(['부가세', '포함'])
    wb.save(path)
    # 수식 값을 미리 넣어 둔다(뷰어는 저장된 값을 보여 주므로). openpyxl은 계산을 못 하니 값으로 다시 쓴다.
    wb = openpyxl.load_workbook(path)
    ws = wb['견적서']
    total = 0
    for i, it in enumerate(items, start=5):
        v = it[2] * it[4]
        ws.cell(i, 6).value = v
        total += v
    ws.cell(last + 1, 6).value = total
    wb.save(path)

PDF_HTML = '''<!doctype html><meta charset="utf-8"><style>
body{font-family:"Malgun Gothic";margin:0;color:#222}
.pg{width:210mm;height:296mm;padding:22mm 20mm;box-sizing:border-box;page-break-after:always}
h1{font-size:24pt;margin:0 0 4mm;color:#1F5FBF}
.sub{color:#666;margin-bottom:10mm}
h2{font-size:15pt;border-left:5px solid #1F5FBF;padding-left:8px;margin:10mm 0 4mm}
li{margin:2mm 0;font-size:12pt}
.bars div{display:flex;align-items:center;margin:3mm 0;font-size:11pt}
.bars span{width:28mm}
.bars i{display:block;height:7mm;background:#1F5FBF;border-radius:2px;margin-right:3mm}
table{border-collapse:collapse;width:100%;font-size:11pt}
td,th{border:1px solid #aaa;padding:2.5mm}
th{background:#DDE6F4}
</style>
<div class="pg"><h1>12월 정기 회의 자료</h1><div class="sub">행복마을 주민자치회 · 2026년 12월 10일</div>
<h2>1. 지난달 활동</h2><ul><li>마을 텃밭 가을 수확 행사 (참여 42명)</li><li>어르신 휴대폰 배움터 4회 운영</li><li>골목길 꽃밭 가꾸기 2구간 완료</li></ul>
<h2>2. 활동별 참여 인원</h2><div class="bars">
<div><span>텃밭 행사</span><i style="width:84mm"></i>42명</div>
<div><span>휴대폰 배움터</span><i style="width:56mm"></i>28명</div>
<div><span>꽃밭 가꾸기</span><i style="width:38mm"></i>19명</div>
<div><span>독서 모임</span><i style="width:24mm"></i>12명</div></div>
<h2>3. 이번 달 논의할 일</h2><ul><li>공동체 지원사업 신청 여부</li><li>마을회관 회의실 비품 교체</li><li>새해 맞이 마을 잔치 준비</li></ul></div>
<div class="pg"><h1>회의실 비품 교체 계획</h1><div class="sub">견적 비교</div>
<table><tr><th>품목</th><th>수량</th><th>예상 금액</th></tr><tr><td>회의용 책상</td><td>6개</td><td>1,110,000원</td></tr>
<tr><td>접이식 의자</td><td>30개</td><td>960,000원</td></tr><tr><td>빔 프로젝터·스크린</td><td>1식</td><td>835,000원</td></tr></table></div>'''

def make_pdf(page, path):
    page.set_content(PDF_HTML)
    page.pdf(path=path, format='A4', print_background=True)

# ---------------------------------------------------------------- 화면 찍기
def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    handler = functools.partial(Quiet, directory=WWW)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 5199), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

BASE = 'http://127.0.0.1:5199'
INIT = '''(() => {
  const day = 86400000;
  localStorage.setItem('firstRun', String(Date.now() - 40 * day)); // 광고 줄이 보이는 상태로 찍는다(사실대로)
  localStorage.setItem('dark', window.__dark ? '1' : '0');
})();'''

def new_ctx(browser, dark=False):
    ctx = browser.new_context(viewport={'width': 360, 'height': 640}, device_scale_factor=3,
                              is_mobile=True, has_touch=True, locale='ko-KR')
    ctx.add_init_script(('window.__dark=true;' if dark else '') + INIT)
    def demo(route):
        name = urllib.parse.unquote(urllib.parse.urlparse(route.request.url).path[len('/samples/'):])
        with open(os.path.join(DEMO, name), 'rb') as f:
            route.fulfill(body=f.read(), content_type='application/octet-stream')
    ctx.route(lambda u: urllib.parse.urlparse(u).path.startswith('/samples/'), demo)  # 주소 뒤 ?src=도 /samples/를 담으므로 경로만 본다
    return ctx

def open_doc(page, name):
    page.goto(f'{BASE}/?src=/samples/{urllib.parse.quote(name)}', wait_until='domcontentloaded')
    page.wait_for_selector('body.has-doc', timeout=20000)
    page.wait_for_timeout(1800)

def shoot(page, name):
    page.screenshot(path=os.path.join(RAW, name + '.png'))

def take_shots(browser):
    # 1. 한글(HWPX) 문서
    ctx = new_ctx(browser); pg = ctx.new_page()
    open_doc(pg, '마을공동체_지원사업_안내.hwpx'); shoot(pg, '1-hwpx')
    # 2. 찾기
    pg.click('#btn-find'); pg.fill('#find-input', '신청'); pg.press('#find-input', 'Enter')
    pg.wait_for_timeout(800); shoot(pg, '5-find')
    # 3. 엑셀
    open_doc(pg, '비품_견적서.xlsx')
    for _ in range(2): pg.click('#btn-smaller'); pg.wait_for_timeout(300)  # 금액 열까지 한 화면에
    pg.wait_for_timeout(3000)  # '글자 크기' 알림이 사라질 때까지
    shoot(pg, '3-xlsx')
    for _ in range(2): pg.click('#btn-bigger')
    # 4. PDF
    open_doc(pg, '12월_회의자료.pdf'); pg.wait_for_timeout(1500); shoot(pg, '4-pdf')
    # 5. 처음 화면(최근 문서 목록) — 위에서 연 세 문서가 목록에 남아 있다
    pg.goto(BASE + '/', wait_until='domcontentloaded'); pg.wait_for_selector('.recent-list li', timeout=10000); pg.wait_for_timeout(500)
    shoot(pg, '2-home')
    ctx.close()
    # 6. 다크 모드
    ctx = new_ctx(browser, dark=True); pg = ctx.new_page()
    open_doc(pg, '마을공동체_지원사업_안내.hwpx'); shoot(pg, '6-dark')
    ctx.close()

# ---------------------------------------------------------------- 문구 얹기
CAPTIONS = {
    'ko': {
        '1-hwpx': ('카톡으로 받은 한글 문서', '누르면 바로 열립니다'),
        '2-home': ('최근 문서는 목록에서 다시', '대화방을 뒤질 필요가 없습니다'),
        '3-xlsx': ('엑셀 견적서도 깔끔하게', '시트 탭·병합 셀까지'),
        '4-pdf': ('PDF도 가볍게', '문서는 휴대폰 밖으로 나가지 않습니다'),
        '5-find': ('문서 안에서 낱말 찾기', '찾은 곳을 칠해서 보여 줍니다'),
        '6-dark': ('화면 가리는 광고 없음', '맨 아래 작은 한 줄뿐 · 다크 모드'),
    },
    'en': {
        '1-hwpx': ('Open Korean HWP files', 'right from KakaoTalk'),
        '2-home': ('Reopen recent documents', 'no need to dig through chats'),
        '3-xlsx': ('Excel sheets, clean and clear', 'sheet tabs and merged cells'),
        '4-pdf': ('Fast, light PDF viewing', 'your files never leave your phone'),
        '5-find': ('Find words in a document', 'matches are highlighted'),
        '6-dark': ('No ads covering your screen', 'just one small line · dark mode'),
    },
}

def rounded(img, r):
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.width - 1, img.height - 1), r, fill=255)
    out = img.convert('RGBA'); out.putalpha(mask)
    return out

def compose(lang):
    out_dir = os.path.join(STORE, 'screenshots', lang)
    os.makedirs(out_dir, exist_ok=True)
    W, H = 1080, 1920
    f1 = ImageFont.truetype(FONT_B, 68 if lang == 'ko' else 60)
    f2 = ImageFont.truetype(FONT_R, 40)
    for key, (t1, t2) in CAPTIONS[lang].items():
        canvas = Image.new('RGBA', (W, H), BLUE + (255,))
        d = ImageDraw.Draw(canvas)
        d.text((W // 2, 150), t1, font=f1, fill='white', anchor='mm')
        d.text((W // 2, 245), t2, font=f2, fill=(220, 232, 250), anchor='mm')
        shot = Image.open(os.path.join(RAW, key + '.png')).convert('RGB')
        sw = 860; sh = round(shot.height * sw / shot.width)
        shot = rounded(shot.resize((sw, sh), Image.LANCZOS), 36)
        x, y = (W - sw) // 2, 330
        shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(shadow).rounded_rectangle((x, y + 14, x + sw, y + sh + 14), 36, fill=(0, 0, 0, 90))
        canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(18)))
        canvas.alpha_composite(shot, (x, y))
        canvas.convert('RGB').save(os.path.join(out_dir, key + '.png'), optimize=True)

def feature_graphic():
    W, H = 1024, 500
    canvas = Image.new('RGBA', (W, H), BLUE + (255,))
    # 아이콘 글자(make-icons.py와 같은 방식으로 흰 글자만 떼어 낸다)
    src = Image.open(os.path.join(ROOT, 'resources', 'icon-source.png')).convert('RGB')
    r = src.split()[0].point(lambda v: max(0, min(255, round((v - BLUE[0]) * 255 / (255 - BLUE[0])))))
    g = Image.new('RGBA', src.size, (255, 255, 255, 0)); g.putalpha(r)
    g = g.crop(g.getbbox())
    gh = 300; gw = round(g.width * gh / g.height)
    canvas.alpha_composite(g.resize((gw, gh), Image.LANCZOS), (110, (H - gh) // 2))
    d = ImageDraw.Draw(canvas)
    x = 110 + gw + 90
    d.text((x, 150), '한리더', font=ImageFont.truetype(FONT_B, 96), fill='white')
    d.text((x, 285), '카톡으로 받은 문서,', font=ImageFont.truetype(FONT_R, 40), fill=(225, 235, 252))
    d.text((x, 340), '광고 창 없이 바로 엽니다', font=ImageFont.truetype(FONT_B, 40), fill='white')
    canvas.convert('RGB').save(os.path.join(STORE, 'feature-1024x500.png'), optimize=True)

if __name__ == '__main__':
    make_hwpx(os.path.join(DEMO, '마을공동체_지원사업_안내.hwpx'))
    make_xlsx(os.path.join(DEMO, '비품_견적서.xlsx'))
    srv = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        pg = browser.new_page(); make_pdf(pg, os.path.join(DEMO, '12월_회의자료.pdf')); pg.close()
        take_shots(browser)
        browser.close()
    srv.shutdown()
    for lang in CAPTIONS:
        compose(lang)
    feature_graphic()
    print('스토어 그림 생성 완료')
