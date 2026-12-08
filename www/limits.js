// 표시 한계 알림: 렌더러가 그리지 못한(또는 다른 모양으로 바꿔 그린) 요소를 세어 두었다가
// 문서 위 안내 줄과 'PDF로 저장' 확인에 쓴다. "열리긴 했는데 표·그림이 조용히 빠지는" 일을 사용자가 알게 하려는 것.
// 문서를 열 때마다 app.js가 reset()하고, 렌더러는 add('차트') 처럼 부른다.
(function () {
  var counts = {}, order = [], notes = [];

  function reset() { counts = {}; order = []; notes = []; }

  // label: '차트', '그림', '수식' 같은 이름. n: 개수(기본 1).
  function add(label, n) {
    n = n || 1;
    if (!counts[label]) { counts[label] = 0; order.push(label); }
    counts[label] += n;
  }

  // 개수로 셀 수 없는 문서 전체 안내(예: '서식을 그릴 수 없어 글자만 표시').
  function note(text) { if (notes.indexOf(text) < 0) notes.push(text); }

  function items() {
    return order.map(function (k) { return k + ' ' + counts[k] + '개'; });
  }

  function any() { return order.length > 0 || notes.length > 0; }

  // 한 줄 요약. 예: '차트 2개, 수식 1개를 원본대로 표시하지 못했습니다.'
  function summary() {
    var parts = [];
    if (notes.length) parts.push(notes.join(' '));
    var it = items();
    if (it.length) parts.push(it.join(', ') + '를 원본대로 표시하지 못했습니다.');
    return parts.join(' ');
  }

  // 엑셀: 시트 값만 표로 보여 주므로 파일 안의 차트·그림 개수를 압축 목록에서 센다.
  function fromXlsxZip(zip) {
    if (!zip || !zip.files) return;
    var charts = 0, pics = 0;
    Object.keys(zip.files).forEach(function (p) {
      if (/^xl\/charts\/chart\d*\.xml$/i.test(p)) charts++;
      else if (/^xl\/media\//i.test(p)) pics++;
    });
    if (charts) add('차트', charts);
    if (pics) add('그림', pics);
  }

  window.HanLimits = { reset: reset, add: add, note: note, any: any, items: items, summary: summary, fromXlsxZip: fromXlsxZip };
})();
