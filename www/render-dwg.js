// DWG 도면 보기(보기 전용): 디캐드의 DWG 읽기 부품(dwg/dwg.js)으로 DWG를 DXF 글자로 바꾼 뒤 DXF 화면(render-dxf.js)에 넘긴다.
// 읽는 판: 캐드 R13·R14, 2000~2002, 2004~2006, 2007~2009, 2010~2012, 2013~2017(AC1012~AC1027).
// 그 밖의 판(R12 이하, 2018 이후)·암호 걸린 도면은 부품이 읽는 판 목록과 "2013·2007 판이나 DXF로 저장해 달라"는 안내를 담아 오류를 낸다.
// 문서는 기기 안에서만 처리하며 어디로도 보내지 않는다.
(function () {
  var MAX_BYTES = 30 * 1024 * 1024; // 휴대폰 메모리를 지키기 위한 파일 크기 한도

  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }

  async function render(container, bytes, ctx) {
    var core = window.SC && window.SC.dwgToDXF;
    if (!core) throw new Error('DWG 읽기 부품을 불러오지 못했습니다.');
    if (bytes.length > MAX_BYTES) throw new Error('DWG 도면이 너무 커서(' + Math.round(bytes.length / 1048576) + 'MB) 이 기기에서 열지 않았습니다. 30MB 이하로 나누어 저장해 주세요.');
    ctx.status('DWG 도면 읽는 중…');
    await pause();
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
