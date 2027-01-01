# 한리더 (HanReader)

**관공서 문서 보기에 가장 편한 앱.** 공문·고시·안내문으로 많이 오는 **한글 HWPX · HWP**를 비롯해 **PDF · 워드(DOCX) · 엑셀(XLSX·XLS·CSV) · 파워포인트(PPTX) · ODF(ODT·ODS·ODP) · HTML · TXT** 문서와 **DWG(R13~2013 판)·DXF 도면**을 안드로이드 휴대폰에서 여는 가벼운 무료 뷰어입니다.

- **어떤 문서든 PDF로 저장합니다.** 한글 프로그램이 없는 사람에게도 PDF로 보낼 수 있습니다.

- **문서는 기기 밖으로 나가지 않습니다.** 모든 처리는 휴대폰 안에서 이루어지고, 인터넷이 없어도 동작합니다.
- 카카오톡·내 파일·메일에서 문서를 누르면 **연결 프로그램** 목록에 나타납니다.
- 확장자가 없는 파일도 파일 앞부분(매직 넘버)을 보고 형식을 알아냅니다.
- 코드는 누구나 보고, 고치고, 다시 배포할 수 있습니다(MIT 라이선스).
- 개인정보를 수집하지 않습니다. [개인정보처리방침](PRIVACY.md)

## 설치

[Releases](https://github.com/domagim-ai/hanreader/releases/latest)에서 `.apk` 파일을 내려받아 설치합니다. GitHub 로그인은 필요 없습니다.

> 시험판입니다. v0.1.2부터는 같은 키로 서명되어 새 판이 이전 판 위에 그대로 덮어 설치됩니다. v0.1.1을 쓰고 있었다면 한 번만 지우고 설치해 주세요.

## 웹판 (아이폰·PC)

https://han.jeongtech.kr — 같은 코드(`www/`)를 브라우저에서 엽니다. 설치 없이 아이폰 사파리에서 쓰고, `공유 → 홈 화면에 추가`로 앱처럼 쓸 수 있습니다(인터넷 없이도 열림, `www/sw.js`).

- 앱이 아니면(`IS_WEB`) 결제·평가·화면 돌리기를 숨기고, 알려 주기 주소를 웹판 주소로 바꾸며, 첫 화면에 아이폰에서 카톡 문서를 여는 순서를 보여 줍니다.
- 광고 줄은 디캐드(decad.jeongtech.kr) 소개 한 줄이 늘 나옵니다(`www/ads.js`의 `WEB_ADS`). 결제는 없습니다.
- 아이폰에서는 카카오톡 '연결 프로그램'에 나타나지 않습니다. 카톡에서 `파일에 저장`한 뒤 웹판에서 엽니다.
- 배포: Cloudflare Pages가 main을 받아 `npm ci && npm run libs`로 빌드하고 `www`를 올립니다(환경 변수 `NODE_VERSION=22`). 응답 머리글은 `www/_headers`.

## 지원 형식

| 형식 | 방식 | 상태 |
| --- | --- | --- |
| TXT | UTF-8로 읽고, 실패하면 EUC-KR(CP949)로 다시 읽음 | 지원 |
| PDF | PDF.js로 쪽마다 그림. 화면 가까이 온 쪽만 그려 메모리를 아낌 | 지원 (암호 걸린 PDF 제외) |
| HWPX | 압축을 풀어 `Contents/section*.xml`을 읽고, 화면 폭에 맞게 문단·표·그림을 다시 배치 | 지원 (원본 쪽 모양 그대로는 아님) |
| HWP | hwp.js로 쪽 모양대로(가로 용지 포함) 그리고 화면 폭에 맞춰 축소. 표가 종이보다 넓으면 종이를 넓힘. 그릴 수 없으면 글자만 표시 | 기본 지원 (복잡한 표·서식은 깨질 수 있음) |
| XLSX · XLS · CSV | SheetJS로 읽어 시트별 표로 표시. 시트 탭, 병합 셀, 숨김 행·열 반영 | 지원 (값 위주. 셀 색·테두리·차트·그림은 표시 안 함, 암호 걸린 파일 제외) |
| DOCX | word/document.xml을 읽어 문단·표·그림·번호 매기기를 화면 폭에 맞게 다시 배치 | 지원 (원본 쪽 모양 그대로는 아님, 옛 DOC 제외) |
| PPTX | 슬라이드 XML을 읽어 도형·글상자·그림·표를 제자리에 배치하고 화면 폭에 맞춤 | 기본 지원 (차트·스마트아트·애니메이션·동영상은 표시 안 함, 옛 PPT 제외) |
| ODT | 영국 정부 등의 공유·편집 표준(ODF). content.xml을 읽어 문단·제목·목록·표(병합)·그림·글상자·각주를 화면 폭에 맞게 다시 배치. 암호 걸린 ODT는 암호를 넣고 봄(ODF 표준 AES) | 지원 (원본 쪽 모양 그대로는 아님) |
| ODS | SheetJS로 읽어 엑셀과 같은 시트 표로 표시 | 지원 (값 위주, 암호 걸린 파일 제외) |
| ODP | 슬라이드마다 도형·글상자·그림·표를 제자리에 배치하고 화면 폭에 맞춤 | 기본 지원 (차트·애니메이션·마스터 쪽 꾸밈은 표시 안 함) |
| HTML | 영국 정부 등의 보기 표준(HTML5). 스크립트·양식·바깥 주소의 그림·글꼴·스타일을 모두 빼고 글·표·내장 그림만 안전하게 보여 줌. 링크는 주소만 보여 줌 | 지원 (문서 자체의 꾸밈은 한리더 읽기 모양으로 바뀜) |
| DXF | dxf-parser로 읽어 캔버스에 표시. 확대·이동, 레이어 켜고 끄기 | 보기 전용 (해치·지시선은 표시 안 함, 글꼴은 기본 글꼴로 대체, 이진 DXF 제외) |
| DWG | 디캐드(DeCAD)의 DWG 읽기 부품(`www/dwg/dwg.js`)으로 DXF 글자로 바꾼 뒤 DXF 화면에 표시. 한글 코드 페이지 자동 판정 | 캐드 R13·R14, 2000, 2004, 2007, 2010, 2013, 2018 판 이후(AC1012~AC1032, 2018~2027 판이 모두 AC1032). R12 이하는 새 판이나 DXF로 저장해 달라고 안내. 30MB까지, 종이 공간·3D·해치·지시선 등은 표시 안 함 |

## 화면

- `열기` — 최근 문서 목록에서 다시 열거나 기기에서 문서를 고릅니다. 최근 문서(최대 12개, 150MB)는 사본이 이 기기의 앱 저장소에만 보관되며 `목록 지우기`로 지웁니다. 카카오톡으로 받은 문서도 나중에 다시 열 수 있습니다.
- `📤` — 보고 있는 문서를 원본 그대로 카카오톡·메일 등으로 다시 보냅니다.
- `⋮` → `PDF로 저장` — 한글·워드·엑셀·파워포인트·도면·텍스트 문서를 PDF로 만듭니다. 안드로이드 인쇄 창에서 프린터를 `PDF로 저장`으로 고르면 됩니다. 글자는 글자 그대로 들어가 PDF에서도 찾기·복사가 됩니다. HWP는 쪽 모양대로, HWPX·워드는 A4에 다시 배치해서, 엑셀은 지금 보고 있는 시트만 찍습니다. 인쇄용 모양은 `www/style.css`의 `@media print`, 인쇄 창을 여는 코드는 `resources/android/java/.../HanPrintPlugin.java`.
- 표시 한계 안내 — 차트·스마트아트·OLE 개체·지원하지 않는 그림처럼 원본대로 그리지 못한 요소가 있거나, 수식을 글자로만 보여 주거나, HWP를 글자만 표시할 때는 문서 맨 위에 노란 줄로 무엇이 몇 개 빠졌는지 알립니다. 이런 문서를 `PDF로 저장`하면 한 번 더 묻습니다(받는 사람은 빠진 줄 모르기 때문). 세는 곳은 각 렌더러의 `HanLimits.add()`, 모으는 곳은 `www/limits.js`.
- `⋮` — 화면 색(흰색·미색·검정), 한리더 친구에게 알려 주기(소개 글과 내려받기 주소 공유), 정보·라이선스.
- `🔍` — 문서 안에서 낱말을 찾아 칠하고 ▲▼로 옮겨 다닙니다(엑셀은 지금 시트, PDF는 글자가 들어 있는 PDF만).
- `가−` / `가+` — 글 문서(TXT·HWPX)와 엑셀은 글자 크기, 쪽 문서(PDF·HWP)는 배율을 바꿉니다.
- `⟳` — 화면을 가로·세로로 돌려 고정합니다(앱을 다시 켜면 휴대폰 설정을 따름).
- 두 손가락으로 확대·축소할 수 있습니다.
- 화면 맨 아래에 광고 한 줄(표준 배너 크기, 약 0.8cm)이 있습니다. 만든 이의 사이트를 알리는 자체 광고만 넣고(`www/ads.js`) 광고 회사 광고는 넣지 않으며, 전면·동영상·팝업 광고도 넣지 않습니다. 광고 줄은 `⋮` → `광고 줄 없애기`에서 1달러 앱 안 결제(구글 플레이 결제)로 결제한 날부터 2년 동안 없앨 수 있습니다. 2년이 지나면 광고 줄이 돌아오고, 다시 살지 광고 한 줄과 함께 계속 쓸지 고릅니다(자동 결제 없음). 앱을 다시 깔거나 휴대폰을 바꿔도 같은 구글 계정이면 앱이 켜질 때 구매를 불러옵니다. 플레이 스토어 판에서만 보입니다. 처음 설치한 뒤 30일은 광고가 없고, `한리더 친구에게 알려 주기`를 3번 하면 30일씩 늘어납니다(오늘부터 최대 62일 앞까지). 평가 부탁에는 보상을 걸지 않습니다(구글 플레이 정책).

## 직접 빌드하기

Node.js 22 이상이 필요합니다. APK까지 만들려면 JDK 21과 Android SDK도 필요합니다.

```sh
npm ci
npm run libs          # 외부 라이브러리를 www/libs로 묶음
npm run serve         # http://localhost:5173 에서 브라우저로 확인

npx cap add android
npm run android:patch # 인텐트 필터·버전 적용
npx cap sync android
cd android && ./gradlew assembleDebug
```

출시할 때 GitHub 저장소의 Actions → "APK 빌드" → `Run workflow`를 누르면 같은 순서로 APK·AAB를 만들어 Releases(APK)와 Actions 결과물(AAB)에 올립니다(`.github/workflows/build.yml`). 푸시만으로는 APK를 만들지 않습니다. 웹판은 main에 푸시할 때마다 Cloudflare Pages가 배포합니다.

## 구조

```
www/
  index.html, style.css
  app.js          앱 본체 (파일 받기, 외부 앱에서 열기, 글자 크기·화면 색)
  detect.js       매직 넘버로 형식 판별
  textzoom.js     휴대폰 글자 크게 설정 보정(쪽 모양대로 그리는 HWP·파워포인트에서 글자만 커져 넘치는 것 막기)
  render-md.js    마크다운(.md) 꾸며 보기: 제목·굵게·목록·표·코드(HTML은 실행하지 않고 글자로, 그림은 불러오지 않음)
  limits.js       표시 한계(그리지 못한 요소) 모으기 → 문서 위 안내 줄·PDF 저장 확인
  render-txt.js   TXT
  render-pdf.js   PDF
  render-hwpx.js  HWPX
  render-hwp.js   HWP
  render-xlsx.js  엑셀(XLSX·XLS·CSV)
  render-dxf.js   DXF 도면
  render-dwg.js   DWG 도면(dwg/dwg.js로 DXF 글자로 바꿔 DXF 화면에 넘김)
  dwg/dwg.js      디캐드 저장소(domagim-ai/decad) js/dwg.js 사본(auto/phase-1 브랜치 40b68ae). 고칠 때는 디캐드 쪽을 고치고 다시 복사
  dwg/bridge.js   dwg.js가 쓰는 전역 자리(SC) 마련
  render-pptx.js  파워포인트(PPTX)
  render-docx.js  워드(DOCX)
  search.js       문서 안 찾기
  sw.js           웹판 서비스 워커(인터넷 없이 열기). 앱에서는 등록하지 않음
  manifest.webmanifest, icons/, _headers   웹판(홈 화면에 추가, Cloudflare 머리글)
scripts/
  copy-libs.mjs       라이브러리를 www/libs로 복사·묶음
  patch-manifest.mjs  AndroidManifest.xml 인텐트 필터, 버전
  serve.mjs           개발용 서버
```

## 고지

본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.

사용한 오픈소스: [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0), [hwp.js](https://github.com/hahnlee/hwp.js) (Apache-2.0), [JSZip](https://github.com/Stuk/jszip) (MIT), [SheetJS CE](https://sheetjs.com) (Apache-2.0), [dxf-parser](https://github.com/gdsestimating/dxf-parser) (MIT), [Capacitor](https://github.com/ionic-team/capacitor) (MIT).

## 라이선스

[MIT](LICENSE)

## 아이콘

`resources/icon-source.png`(파란 바탕 #1F5FBF 위 흰 붓글씨 옛 글자 'ᄒᆞᆫ')에서 `py -3 scripts/make-icons.py`로 안드로이드 아이콘(적응형 포함)·첫 화면 그림·스토어 아이콘(`resources/store/icon-512.png`)을 만들고, 빌드 때 `npm run android:patch`가 덮어씁니다.
