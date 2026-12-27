// DWG 도면 보기(보기 전용): 디캐드의 DWG 읽기 부품(dwg/dwg.js)으로 DWG를 DXF 글자로 바꾼 뒤 DXF 화면(render-dxf.js)에 넘긴다.
// 읽는 판: 캐드 2000·2000i·2002(AC1015). 다른 판은 부품이 "2000 판으로 저장해 달라"는 안내와 함께 오류를 낸다.
// 문서는 기기 안에서만 처리하며 어디로도 보내지 않는다.
(function () {
  var MAX_BYTES = 30 * 1024 * 1024; // 휴대폰 메모리를 지키기 위한 파일 크기 한도

  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }

  // 2000 판보다 오래된 판(R14·R13·R12 등): "2000 이하로 낮춰 저장"하다 R14를 고르는 일이 잦아, 무엇을 골라야 하는지 정확히 알려 준다.
  var OLD = { AC1014: 'R14', AC1012: 'R13', AC1009: 'R11·R12', AC1006: 'R10', AC1004: 'R9' };
  function oldVersionMessage(ver) {
    var name = OLD[ver] || '아주 오래된';
    return '이 도면은 캐드 ' + name + ' 판 형식이라 열지 못합니다. 한리더는 정확히 "AutoCAD 2000" 형식만 읽습니다(그보다 오래된 판도 안 됩니다). '
      + '캐드에서 "다른 이름으로 저장" → 파일 형식에서 "AutoCAD 2000/LT2000 도면(*.dwg)"을 골라 저장하거나, DXF로 저장해 보내 주세요.';
  }

  async function render(container, bytes, ctx) {
    var core = window.SC && window.SC.dwgToDXF;
    if (!core) throw new Error('DWG 읽기 부품을 불러오지 못했습니다.');
    if (bytes.length > MAX_BYTES) throw new Error('DWG 도면이 너무 커서(' + Math.round(bytes.length / 1048576) + 'MB) 이 기기에서 열지 않았습니다. 30MB 이하로 나누어 저장해 주세요.');
    ctx.status('DWG 도면 읽는 중…');
    await pause();
    var ver = String.fromCharCode.apply(null, bytes.subarray(0, 6));
    if (/^AC10(0\d|1[0-4])$/.test(ver) || /^AC\d\.\d/.test(ver) || ver === 'MC0.0') throw new Error(oldVersionMessage(ver));
    var r = core(bytes); // 판이 맞지 않거나 깨진 파일이면 안내 글이 담긴 오류를 던진다
    if (ctx.cancelled()) return null;
    (r.notes || []).forEach(function (n) { HanLimits.note(n); });
    var handle = await HanDxf.renderText(container, r.text, ctx);
    if (handle && r.notes && r.notes.length) {
      // 도면 화면 아래 안내(.dxf-note)에 DWG 쪽 안내도 덧붙인다
      var note = container.querySelector('.dxf-note');
      if (!note) { note = document.createElement('div'); note.className = 'dxf-note'; var root = container.querySelector('.doc-dxf'); (root || container).appendChild(note); }
      note.textContent = (note.textContent ? note.textContent + ' · ' : '') + r.notes.join(' · ');
    }
    return handle;
  }

  window.HanDwg = { render: render };
})();
