// HWP(구형 이진 형식): hwp.js로 쪽 모양대로 그린 뒤 화면 폭에 맞춰 축소한다.
// hwp.js가 그리지 못하는 문서는 글자만 뽑아서 보여 준다.
(function () {
  // hwp.js 뷰어는 데스크톱 화면을 전제로 자체 머리띠·여백·스크롤을 만든다. 휴대폰에 맞게 걷어 낸다.
  function adapt(viewerEl) {
    viewerEl.style.overflow = 'visible';
    viewerEl.style.height = 'auto';
    viewerEl.style.backgroundColor = 'transparent';
    var content = null;
    for (var c = viewerEl.firstElementChild; c; c = c.nextElementSibling) {
      if (c.querySelector('[data-page-number]')) content = c;
      else c.style.display = 'none'; // 머리띠, 정보 창
    }
    if (content) {
      content.style.padding = '0';
      content.style.overflow = 'visible';
      content.style.height = 'auto';
    }
    return content;
  }

  function collectText(paragraphs, out, depth) {
    if (!paragraphs || depth > 8) return;
    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i], line = '';
      var chars = (p && p.content) || [];
      for (var j = 0; j < chars.length; j++) {
        var v = chars[j].value;
        if (typeof v === 'string') line += v;
        else if (v === 10 || v === 13) line += '\n';
        else if (v === 9) line += '\t';
      }
      out.push(line);
      var controls = (p && p.controls) || [];
      for (var k = 0; k < controls.length; k++) {
        var lists = (controls[k] && controls[k].content) || [];
        for (var m = 0; m < lists.length; m++) {
          var list = lists[m];
          if (Array.isArray(list)) {
            for (var q = 0; q < list.length; q++) collectText(list[q] && list[q].items, out, depth + 1);
          } else if (list && list.items) {
            collectText(list.items, out, depth + 1);
          }
        }
      }
    }
  }

  function renderTextOnly(container, bytes) {
    var doc = HWP.parse(bytes, { type: 'array' });
    var out = [];
    (doc.sections || []).forEach(function (s) { collectText(s.content, out, 0); });
    var text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) throw new Error('문서에서 글자를 찾지 못했습니다.');
    var root = document.createElement('div');
    root.className = 'doc-hwp';
    // 안내는 문서 위 표시 한계 줄(limits.js)이 띄운다. 표·그림·쪽 모양이 모두 빠진다는 뜻이라 꼭 알린다.
    HanLimits.note('이 문서는 서식을 그릴 수 없어 글자만 표시합니다. 표·그림·쪽 모양이 빠져 있습니다.');
    var body = document.createElement('div');
    body.className = 'hwp-text';
    body.textContent = text;
    root.appendChild(body);
    container.appendChild(root);
    return { zoomable: false };
  }

  // 표·그림이 종이 폭보다 넓으면(용지는 세로인데 표는 가로 용지 폭으로 만든 문서, 휴대폰 글꼴이 원본보다 넓은 경우 등)
  // 흰 종이 밖 바탕 위로 삐져나가 어두운 화면에서는 보이지도 않는다. 세로와 마찬가지로 종이를 내용 폭만큼 넓힌다.
  function widenSheets(sheets) {
    for (var i = 0; i < sheets.length; i++) {
      var sh = sheets[i];
      if (sh.classList.contains('hwpjs-observer')) continue;
      var cs = getComputedStyle(sh);
      var padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
      var box = sh.getBoundingClientRect();
      var inner = box.width - padL - padR;
      var left = box.left + padL, right = left;
      // 문단 div는 종이 폭을 그대로 따르므로 보지 않는다(쪽 번호용 hwpjs-observer도 종이 폭 전체라 빼야 한다).
      var items = sh.querySelectorAll('table, img, svg, canvas, span');
      for (var k = 0; k < items.length; k++) {
        if (items[k].classList.contains('hwpjs-observer')) continue;
        var r = items[k].getBoundingClientRect();
        if (r.width && r.right > right) right = r.right;
      }
      var need = right - left;
      if (need > inner + 1) {
        if (!sh.style.minWidth) sh.style.minWidth = sh.style.width;
        // 한리더 CSS는 모든 요소를 border-box로 잡으므로 폭에 좌우 여백을 더해야 내용이 여백 안에 들어간다.
        sh.style.width = Math.ceil(need + (cs.boxSizing === 'border-box' ? padL + padR : 0)) + 'px';
      }
    }
  }

  function renderHwp(container, bytes) {
    var root = document.createElement('div');
    root.className = 'doc-hwp';
    var scaleBox = document.createElement('div');
    scaleBox.className = 'hwp-scale';
    root.appendChild(scaleBox);
    container.appendChild(root);

    var viewer;
    try {
      viewer = new HWP.Viewer(scaleBox, bytes, { type: 'array' });
    } catch (e) {
      root.remove();
      try {
        return renderTextOnly(container, bytes);
      } catch (e2) {
        var msg = String((e && e.message) || e);
        if (/password|암호|encrypt/i.test(msg)) throw new Error('암호가 걸린 HWP 문서는 열 수 없습니다.');
        throw new Error('이 HWP 문서는 열 수 없습니다. (' + msg + ')');
      }
    }

    var content = adapt(scaleBox.firstElementChild);
    // hwp.js는 쪽 높이를 종이 크기로 못박는다. 휴대폰 글꼴이 원본과 달라 글이 조금만 길어져도 흰 종이 밖
    // (어두운 화면에서는 검은 바탕 위 검은 글자)으로 밀려나므로, 종이가 글을 따라 늘어나게 한다.
    var sheets = scaleBox.querySelectorAll('[data-page-number]');
    for (var si = 0; si < sheets.length; si++) {
      var sh = sheets[si];
      if (sh.classList.contains('hwpjs-observer') || !sh.style.height) continue;
      sh.style.minHeight = sh.style.height;
      sh.style.height = 'auto';
    }
    HanTextZoom.fix(scaleBox); // 휴대폰 글자 크게 설정으로 글자만 커져 종이 밖으로 넘치는 것을 막는다
    widenSheets(sheets);
    var zoom = 1;

    function pageWidth() {
      var w = 0;
      var pages = scaleBox.querySelectorAll('[data-page-number]');
      for (var i = 0; i < pages.length; i++) {
        if (pages[i].classList.contains('hwpjs-observer')) continue;
        // 표가 쪽 밖으로 삐져나간 경우까지 화면에 들어오게 내용 폭(scrollWidth)도 본다.
        w = Math.max(w, pages[i].offsetWidth, pages[i].scrollWidth);
      }
      return w;
    }

    var natural = 0;
    function fit() {
      scaleBox.style.zoom = '1';
      natural = pageWidth() || natural;
      if (!natural) return;
      var avail = Math.max(200, root.clientWidth);
      scaleBox.style.zoom = String((avail / natural) * zoom);
    }
    fit();

    var timer = null;
    function onResize() { clearTimeout(timer); timer = setTimeout(fit, 200); }
    window.addEventListener('resize', onResize);

    return {
      zoomable: true,
      setZoom: function (z) { zoom = z; fit(); },
      dispose: function () {
        window.removeEventListener('resize', onResize);
        try { viewer.distory(); } catch (e) {}
      }
    };
  }

  window.HanHwp = { render: renderHwp };
})();
