// 아래 광고 한 줄. 지금은 우리 쪽 사이트 광고(자체 광고)만 보여 준다.
// 원칙: 표준 배너 크기(50dp, 약 0.8cm) 한 줄만. 전면·동영상·팝업 광고는 넣지 않는다.
// 나중에 AdMob을 붙이면 광고가 안 들어올 때 이 자체 광고를 대신 보여 준다.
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

  var bar = document.getElementById('adbar');
  if (!bar) return;
  var cap = window.Capacitor;
  var isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());

  var ad = HOUSE_ADS[Math.floor(Math.random() * HOUSE_ADS.length)];
  bar.href = ad.url;
  // 앱(웹뷰)에서는 바깥 주소를 누르면 Capacitor가 휴대폰 브라우저로 넘긴다. PC 미리보기만 새 탭.
  if (!isNative) bar.target = '_blank';
  bar.rel = 'noopener';
  bar.querySelector('.ad-title').textContent = ad.title;
  bar.querySelector('.ad-sub').textContent = ad.sub;
  bar.querySelector('.ad-go').textContent = ad.go;
  bar.setAttribute('aria-label', '광고: ' + ad.title);
})();
