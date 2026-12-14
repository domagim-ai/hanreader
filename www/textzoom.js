// 휴대폰의 '글자 크기' 설정 보정.
// 안드로이드 웹뷰는 시스템 글자 크기 설정만큼 글자만 키운다(종이·도형 크기는 그대로). 화면 폭에 맞춰 다시 흐르는 문서
// (TXT·HWPX·워드)에는 좋지만, 쪽 모양대로 그리는 문서(HWP·파워포인트)는 종이는 그대로인데 글자만 커져서
// 줄이 넘치고 쪽 밖으로 밀려난다. 그런 문서는 커진 만큼 글자 크기를 도로 줄여 원본 배치를 지킨다.
// 크게 보고 싶으면 가+ 단추로 쪽 전체를 키운다.
(function () {
  // 지금 글자가 몇 배로 그려지는지 잰다(1 = 그대로). 100px 한 줄의 실제 높이로 판단한다.
  function factor() {
    var d = document.createElement('div');
    d.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;font-size:100px;line-height:1;padding:0;border:0;white-space:nowrap';
    d.textContent = '가';
    document.body.appendChild(d);
    var h = d.getBoundingClientRect().height;
    d.remove();
    var f = h / 100;
    return (f > 0.5 && f < 4 && Math.abs(f - 1) > 0.03) ? f : 1;
  }

  // root 안에서 크기를 직접 적어 둔 글자(style="font-size: …pt|px")를 배율만큼 줄인다. 반환: 적용한 배율
  function fix(root) {
    var f = factor();
    if (f === 1) return 1;
    var els = root.querySelectorAll('[style*="font-size"]');
    for (var i = 0; i < els.length; i++) {
      var m = /^([\d.]+)(pt|px)$/.exec(els[i].style.fontSize);
      if (m) els[i].style.fontSize = (parseFloat(m[1]) / f).toFixed(3) + m[2];
    }
    // 크기를 따로 적지 않은 글자는 바탕 크기를 물려받는다
    var base = parseFloat(getComputedStyle(root).fontSize) || 16;
    root.style.fontSize = (base / f).toFixed(3) + 'px';
    return f;
  }

  window.HanTextZoom = { factor: factor, fix: fix };
})();
