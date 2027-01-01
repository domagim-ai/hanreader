// 웹판(han.jeongtech.kr) 서비스 워커: 한 번 연 뒤에는 인터넷 없이도 한리더가 열리게 한다.
// 앱(안드로이드)에서는 등록하지 않는다(app.js가 웹판일 때만 등록).
// 문서는 다루지 않는다. 이 워커는 한리더 자신의 화면·코드 파일만 저장해 둔다.
// 방식: 같은 주소의 파일은 저장해 둔 것을 먼저 보여 주고 뒤에서 새것을 받아 둔다(다음에 열 때 새 판).
//       첫 화면(HTML)은 인터넷이 되면 늘 새것을 받는다.
var CACHE = 'hanreader-web-v6';
var CORE = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'limits.js', 'textzoom.js', 'detect.js', 'render-xlsx.js', 'render-dxf.js', 'dwg/bridge.js', 'dwg/dwg.js', 'render-dwg.js', 'render-pptx.js',
  'render-docx.js', 'render-odf.js', 'render-html.js', 'hwpx-crypto.js', 'search.js', 'recent.js', 'render-txt.js', 'render-md.js', 'render-hwpx.js',
  'render-hwp.js', 'render-pdf.js', 'app.js', 'ads.js',
  'libs/jszip.min.js', 'libs/hwp.js', 'libs/hwpx-crypto-lib.js', 'libs/xlsx.full.min.js', 'libs/dxf-parser.js',
  'libs/pdf.min.js', 'libs/pdf.worker.min.js',
  'icons/icon-192.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 광고 주소 등 바깥 주소는 건드리지 않는다

  // 첫 화면: 인터넷 먼저, 안 되면 저장해 둔 것
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put('index.html', copy); });
      return res;
    }).catch(function () { return caches.match('index.html'); }));
    return;
  }

  // 나머지(코드·글꼴·CMap 등): 저장해 둔 것 먼저, 뒤에서 새것으로 바꿔 둔다
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) c.put(req, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
