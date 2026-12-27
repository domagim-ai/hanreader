// 아래 광고 한 줄. 운영자(바른기술)의 사이트 광고(자체 광고)만 보여 준다.
// 원칙: 표준 배너 크기(50dp, 약 0.8cm) 한 줄만. 전면·동영상·팝업 광고는 넣지 않는다.
// 광고 회사 광고(AdMob 등)는 넣지 않는다(대표 결정 2026-12-07). 광고 줄은 1달러 앱 안 결제로 2년 동안 없앤다(adRemoved·adPaidAt).
(function () {
  // 광고 문구는 사실만 쓴다(“확실히”, “100%” 같은 단정 표현 금지 — 표시광고법·구글 정책).
  var HOUSE_ADS = [
    {
      title: '기술사가 만든 입찰 도우미',
      sub: '업무쟁이 · 공고 검색·투찰가 산정',
      go: '보러 가기',
      url: 'https://upmuj.kr/' // 업무쟁이.kr(xn--v92b76q8jb1i.kr)이 넘겨 주는 주소
    }
  ];

  // 웹판(han.jeongtech.kr)은 디캐드 광고를 보여 준다(대표 결정 2026-12-27). 웹판에는 결제가 없고 광고 줄이 늘 나온다.
  var WEB_ADS = [
    {
      title: '무료 2D 캐드, 디캐드',
      sub: 'decad.jeongtech.kr',
      go: '보러 가기',
      url: 'https://decad.jeongtech.kr/'
    }
  ];

  var bar = document.getElementById('adbar');
  if (!bar) return;
  var cap = window.Capacitor;
  var isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());

  var ads = isNative ? HOUSE_ADS : WEB_ADS;
  var ad = ads[Math.floor(Math.random() * ads.length)];
  bar.href = ad.url;
  // 앱(웹뷰)에서는 바깥 주소를 누르면 Capacitor가 휴대폰 브라우저로 넘긴다. PC 미리보기만 새 탭.
  if (!isNative) bar.target = '_blank';
  bar.rel = 'noopener';
  bar.querySelector('.ad-title').textContent = ad.title;
  bar.querySelector('.ad-sub').textContent = ad.sub;
  bar.querySelector('.ad-go').textContent = ad.go;
  bar.setAttribute('aria-label', '광고: ' + ad.title);

  // ----- 광고 없는 기간 -----
  // 처음 켠 날부터 30일은 광고 없음. '한리더 알려 주기'를 3번 하면 30일 더(보상은 평가가 아니라 알려 주기에만 건다 —
  // 평가에 보상을 거는 것은 구글 플레이 정책 위반). 연달아 눌러 쌓는 것을 막으려 오늘부터 최대 62일 앞까지만 쌓인다.
  // 기록은 이 기기 안(localStorage)에만 둔다. 앱 데이터를 지우면 처음부터 다시 센다.
  var DAY = 86400000, FREE_DAYS = 30, BONUS_DAYS = 30, SHARES_PER_BONUS = 3, MAX_AHEAD_DAYS = 62;
  function num(k) { var v = parseInt(localStorage.getItem(k), 10); return isFinite(v) ? v : 0; }
  var first = num('firstRun');
  if (!first) { first = Date.now(); localStorage.setItem('firstRun', String(first)); }

  function freeUntil() { return Math.max(first + FREE_DAYS * DAY, num('adFreeUntil')); }

  // ----- 광고 줄 없애기 결제(HanBillingPlugin) -----
  // 한 번 결제하면 결제한 날부터 2년 동안 광고 줄이 없다. 2년이 지나면 광고 줄이 돌아오고, 다시 살지 광고와 함께 쓸지 고른다
  // (자동 청구 없음, 대표 결정 2026-12-11). 기한 없는 구매는 없다(2026-12-27 대표 결정으로 '평생' 규정 삭제).
  var PAID_DAYS = 730;
  function bought() { return localStorage.getItem('adRemoved') === '1'; }
  // 결제 시각(구글 플레이 구매 내역에서 받음). 시각을 모르는 구매는 처음 확인한 때를 결제 시각으로 적는다
  // (0으로 두면 기한이 없어지거나 곧바로 끝나 버린다).
  function paidAt() {
    var t = num('adPaidAt');
    if (!t && bought()) { t = Date.now(); localStorage.setItem('adPaidAt', String(t)); }
    return t;
  }
  function paidUntil() { return paidAt() + PAID_DAYS * DAY; }
  function expired() { return bought() && Date.now() >= paidUntil(); } // 2년이 지났다(다시 고를 때)
  function removed() { return bought() && Date.now() < paidUntil(); }
  function isFree() { return isNative && (removed() || Date.now() < freeUntil()); } // 웹판은 늘 광고 줄
  function refresh() { document.body.classList.toggle('no-ad', isFree()); }
  // 결제·구매 불러오기 결과를 기록한다. 기록은 이 기기 안에만 두고, 진짜 근거는 구글 플레이 구매 내역이다.
  function setRemoved(on, time) {
    if (on) {
      localStorage.setItem('adRemoved', '1');
      if (time) localStorage.setItem('adPaidAt', String(time));
      else if (!num('adPaidAt')) localStorage.setItem('adPaidAt', String(Date.now()));
    } else {
      localStorage.removeItem('adRemoved');
      localStorage.removeItem('adPaidAt');
    }
    refresh();
  }
  function dateText(ms) { var d = new Date(ms); return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }

  // 알려 주기 한 번 마쳤을 때 부른다. 반환: { count: 이번 묶음에서 몇 번째(1~3), gained: 한 달이 늘었나, capped: 이미 최대라 못 늘었나 }
  function noteShare() {
    var n = num('shareCount') + 1;
    var res = { count: n, gained: false, capped: false };
    if (n >= SHARES_PER_BONUS) {
      var now = Date.now(), limit = now + MAX_AHEAD_DAYS * DAY;
      var base = Math.max(now, freeUntil());
      var until = Math.min(base + BONUS_DAYS * DAY, limit);
      if (until > freeUntil()) { localStorage.setItem('adFreeUntil', String(until)); res.gained = true; }
      else res.capped = true;
      n = 0;
    }
    localStorage.setItem('shareCount', String(n));
    refresh();
    return res;
  }

  // 메뉴에 보여 줄 한 줄
  function statusText() {
    if (!isNative) return '';
    if (removed()) {
      return dateText(paidUntil()) + '까지 광고 없는 한리더입니다. 고맙습니다!';
    }
    var left = SHARES_PER_BONUS - num('shareCount');
    var more = '친구에게 ' + left + '번 더 알려 주시면 광고 없이 한 달 더.';
    if (!isFree()) return more;
    var d = new Date(freeUntil());
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일까지 광고 없이 보실 수 있습니다. ' + more;
  }

  refresh();
  setInterval(refresh, 60 * 1000); // 기간이 끝나면 앱을 다시 켜지 않아도 광고 줄이 나타난다
  window.HanAds = { noteShare: noteShare, statusText: statusText, isFree: isFree, refresh: refresh, removed: removed, setRemoved: setRemoved, expired: expired };
})();
