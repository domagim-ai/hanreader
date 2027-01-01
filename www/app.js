// 한리더 본체: 파일을 받아 형식을 판별하고 알맞은 렌더러에 넘긴다.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var viewerEl = $('viewer'), nameEl = $('filename'), statusEl = $('status'), fileInput = $('file-input');

  var FONT_STEPS = [13, 15, 17, 19, 22, 25, 29, 34, 40, 48];
  var FONT_DEFAULT = 17;
  var ZOOM_STEPS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  var state = {
    fontIndex: clampIndex(parseInt(localStorage.getItem('fontIndex'), 10), FONT_STEPS, 2),
    zoomIndex: 0,
    current: null,   // 현재 렌더러가 돌려준 핸들
    loadId: 0,       // 새 문서를 열면 이전 작업을 무효로 만드는 번호
    doc: null,       // 보고 있는 문서 { blob, name } — 다시 보내기에 쓴다
    fromOutside: false // 카카오톡 등 다른 앱이 넘겨 준 문서인가(뒤로 가기 때 앱을 닫는다)
  };
  // 한리더 알려주기에 넣을 주소. 플레이 스토어에 올리면 스토어 주소로 바꾼다.
  var SHARE_URL = 'https://github.com/domagim-ai/hanreader/releases/latest';
  var SHARE_TEXT = '관공서 문서 보기에 가장 편한 무료 앱 "한리더"예요. 공문으로 오는 한글 HWPX·HWP와 PDF·엑셀·워드 문서를 광고 창 없이 바로 열고, PDF로도 저장해요.';
  // 플레이 스토어에 올린 뒤 true로 바꾼다: 평가 단추가 나타나고 알려 주기 주소가 스토어 주소로 바뀐다.
  var STORE_LIVE = true;
  var STORE_URL = 'https://play.google.com/store/apps/details?id=kr.co.ddanggae.hanreader';
  if (STORE_LIVE) SHARE_URL = STORE_URL;
  // 웹판(han.jeongtech.kr, 아이폰 사파리 등): 앱이 아닐 때. 알려 주기 주소는 웹판 주소, 평가·결제·화면 돌리기는 숨긴다.
  var IS_WEB = !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  var WEB_URL = 'https://han.jeongtech.kr/';
  if (IS_WEB) {
    SHARE_URL = WEB_URL;
    SHARE_TEXT = '관공서 문서 보기에 가장 편한 무료 뷰어 "한리더"예요. 공문으로 오는 한글 HWPX·HWP와 PDF·엑셀·워드 문서를 설치 없이 바로 열어요. 아이폰은 사파리에서 열면 됩니다.';
  }
  var ASK_AFTER_OPENS = 10; // 문서를 이만큼 연 사람에게 알려 주기·평가 부탁 카드를 한 번 보여 준다

  function clampIndex(i, arr, fallback) {
    return (Number.isInteger(i) && i >= 0 && i < arr.length) ? i : fallback;
  }

  // ----- 모양(글자 크기·화면 색) -----
  function applyFont() {
    document.documentElement.style.setProperty('--font-size', FONT_STEPS[state.fontIndex] + 'px');
    localStorage.setItem('fontIndex', String(state.fontIndex));
  }
  // 화면 색 세 가지: light(흰 바탕) · paper(미색 바탕, 오래 읽기 편함) · dark(검은 바탕)
  function applyTheme(name) {
    if (name !== 'paper' && name !== 'dark') name = 'light';
    var root = document.documentElement;
    root.classList.toggle('dark', name === 'dark');
    root.classList.toggle('paper', name === 'paper');
    localStorage.setItem('theme', name);
    var btns = document.querySelectorAll('#m-theme button');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i].getAttribute('data-theme') === name);
    syncSystemBars(name === 'dark');
  }
  // 상태 표시줄·내비게이션 바의 아이콘 색을 앱 화면(밝음/어두움)에 맞춘다.
  function syncSystemBars(dark) {
    try {
      var c = window.Capacitor;
      if (c && c.isNativePlatform && c.isNativePlatform() && c.Plugins && c.Plugins.SystemBars) {
        c.Plugins.SystemBars.setStyle({ style: dark ? 'DARK' : 'LIGHT' });
      }
    } catch (e) {}
  }
  // 고른 적이 없으면 휴대폰 설정(어두운 화면)을 따른다. 'dark'는 화면 색이 둘뿐이던 옛 판의 기록이다.
  var savedTheme = localStorage.getItem('theme'), savedDark = localStorage.getItem('dark');
  applyTheme(savedTheme || (savedDark === null
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : (savedDark === '1' ? 'dark' : 'light')));
  applyFont();

  // A- / A+ : 글 문서(TXT·HWPX)는 글자 크기를, 쪽 문서(PDF·HWP)는 배율을 바꾼다.
  function step(delta) {
    var cur = state.current;
    if (cur && cur.zoomBy) { cur.zoomBy(delta > 0 ? 1.5 : 1 / 1.5); return; }
    if (cur && cur.zoomable) {
      var z = Math.max(0, Math.min(ZOOM_STEPS.length - 1, state.zoomIndex + delta));
      if (z !== state.zoomIndex) { state.zoomIndex = z; cur.setZoom(ZOOM_STEPS[z]); toast(Math.round(ZOOM_STEPS[z] * 100) + '%'); }
    } else {
      var f = Math.max(0, Math.min(FONT_STEPS.length - 1, state.fontIndex + delta));
      if (f !== state.fontIndex) { state.fontIndex = f; applyFont(); }
      toast('글자 크기 ' + Math.round(FONT_STEPS[f] / FONT_DEFAULT * 100) + '%');
    }
  }

  // ----- 안내 문구 -----
  var toastTimer = null;
  function setStatus(text) {
    clearTimeout(toastTimer);
    if (text) { statusEl.textContent = text; statusEl.hidden = false; }
    else statusEl.hidden = true;
  }
  function toast(text) {
    setStatus(text);
    toastTimer = setTimeout(function () { statusEl.hidden = true; }, 1200);
  }

  // 화면 가운데에 크게 띄우는 '파일 여는 중' 표시. detail은 진행 상황(예: 3/5 구역).
  var loadingEl = $('loading'), loadingDetailEl = $('loading-detail');
  function setLoading(on, detail) {
    loadingEl.hidden = !on;
    loadingDetailEl.textContent = (on && detail) || '';
  }
  // 무거운 작업을 시작하기 전에 화면이 한 번 그려지도록 잠깐 쉰다.
  function nextPaint() {
    return new Promise(function (resolve) {
      var done = false, go = function () { if (!done) { done = true; resolve(); } };
      requestAnimationFrame(function () { setTimeout(go, 0); });
      setTimeout(go, 80);
    });
  }

  function showError(title, detail) {
    viewerEl.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'error-box';
    var h = document.createElement('h2'); h.textContent = title;
    box.appendChild(h);
    if (detail) { var p = document.createElement('p'); p.textContent = detail; box.appendChild(p); }
    viewerEl.appendChild(box);
  }

  // ----- 암호 걸린 HWPX -----
  // 암호를 묻고(틀리면 다시 묻고), 맞으면 푼 zip을 돌려준다. 취소하면 null.
  function askPassword(wrong) {
    return new Promise(function (resolve) {
      var dlg = $('pw'), input = $('pw-input'), form = $('pw-form'), cancel = $('pw-cancel'), msg = $('pw-msg');
      msg.hidden = !wrong;
      input.value = '';
      function finish(val) {
        form.removeEventListener('submit', onOk);
        cancel.removeEventListener('click', onCancel);
        dlg.removeEventListener('cancel', onCancel);
        if (dlg.open) dlg.close();
        resolve(val);
      }
      function onOk(e) { e.preventDefault(); finish(input.value); }
      function onCancel(e) { if (e) e.preventDefault(); finish(null); }
      form.addEventListener('submit', onOk);
      cancel.addEventListener('click', onCancel);
      dlg.addEventListener('cancel', onCancel); // Esc·뒤로가기
      closeDialogs();
      dlg.showModal();
      setTimeout(function () { input.focus(); }, 50);
    });
  }
  async function unlockHwpx(zip, ctx) {
    var wrong = false;
    for (;;) {
      var pw = await askPassword(wrong);
      if (ctx.cancelled()) return null;
      if (pw === null) return null;
      setLoading(true, '암호 확인 중…');
      await nextPaint();
      try {
        return await HanHwpxCrypto.decrypt(zip, pw);
      } catch (e) {
        if (e && e.message === 'WRONG_PASSWORD') { wrong = true; continue; }
        throw e;
      }
    }
  }

  // ----- 문서 안 찾기 -----
  var finder = new HanSearch.Finder(viewerEl);
  var findBar = $('findbar'), findInput = $('find-input'), findCount = $('find-count');
  var findTimer = null, findSeq = 0;
  function showCount(extra) {
    if (!findInput.value) { findCount.textContent = ''; return; }
    findCount.textContent = finder.count ? (finder.index + 1) + '/' + finder.count + (finder.count >= 2000 ? '+' : '') + (extra ? ' · ' + extra : '') : '없음';
  }
  async function doFind() {
    var seq = ++findSeq, q = findInput.value.trim();
    if (!state.current) { findCount.textContent = '문서를 먼저 여세요'; return; }
    if (q) findCount.textContent = '찾는 중…';
    await finder.run(q);
    if (seq !== findSeq) return;
    var extra = finder.count ? await finder.go(+1) : '';
    showCount(extra);
  }
  async function stepFind(d) {
    if (finder.query !== findInput.value.trim()) { await doFind(); return; }
    showCount(await finder.go(d));
  }
  function openFind() {
    findBar.hidden = false;
    document.body.classList.add('finding');
    findInput.focus();
    findInput.select();
  }
  function closeFind() {
    if (!findBar || findBar.hidden) return;
    findBar.hidden = true;
    document.body.classList.remove('finding');
    clearTimeout(findTimer);
    findSeq++;
    finder.reset(state.current);
    findCount.textContent = '';
    findInput.blur();
  }
  $('btn-find').addEventListener('click', function () { if (findBar.hidden) openFind(); else closeFind(); });
  $('find-close').addEventListener('click', closeFind);
  // 엑셀에서 시트를 바꾸면 그 시트에서 다시 찾는다
  viewerEl.addEventListener('click', function (e) {
    if (!findBar.hidden && findInput.value.trim() && e.target.closest && e.target.closest('.sheet-tabs button')) setTimeout(doFind, 0);
  });
  $('find-prev').addEventListener('click', function () { stepFind(-1); });
  $('find-next').addEventListener('click', function () { stepFind(+1); });
  findInput.addEventListener('input', function () { clearTimeout(findTimer); findTimer = setTimeout(doFind, 350); });
  findInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(findTimer); stepFind(e.shiftKey ? -1 : +1); }
    else if (e.key === 'Escape') closeFind();
  });

  // ----- 문서 열기 -----
  // opts.fromRecent: 최근 목록에서 연 것(목록에 다시 넣지 않는다)
  // opts.outside: 다른 앱이 넘겨 준 것
  async function openBytes(bytes, name, opts) {
    opts = opts || {};
    var id = ++state.loadId;
    state.fromOutside = !!opts.outside;
    closeDialogs();
    // PDF.js는 넘겨받은 버퍼를 일꾼 스레드로 옮겨 비워 버리므로 사본을 먼저 떠 둔다.
    var keep = bytes && bytes.length ? new Blob([bytes]) : null;
    state.doc = null;
    var ctx = {
      cancelled: function () { return id !== state.loadId; },
      status: function (t) { if (id === state.loadId && t) setLoading(true, t); }
    };

    closeFind();
    if (state.current && state.current.dispose) { try { state.current.dispose(); } catch (e) {} }
    state.current = null;
    state.zoomIndex = 0;
    viewerEl.innerHTML = '';
    HanLimits.reset();
    window.scrollTo(0, 0);
    nameEl.textContent = name || '문서';
    nameEl.title = name || '';
    setStatus(null);
    setLoading(true);
    await nextPaint();
    if (ctx.cancelled()) return;

    try {
      if (!bytes || !bytes.length) throw new Error('빈 파일입니다.');
      var fmt = await HanDetect.detectFormat(bytes);
      if (ctx.cancelled()) return;
      var handle;
      if (fmt.kind === 'pdf') handle = await HanPdf.render(viewerEl, fmt.offset ? bytes.subarray(fmt.offset) : bytes, ctx);
      else if (fmt.kind === 'hwpx') {
        var hzip = fmt.zip;
        if (fmt.encrypted) {
          hzip = await unlockHwpx(fmt.zip, ctx);
          if (ctx.cancelled()) return;
          if (!hzip) { setLoading(false); showError('잠긴 문서입니다', '암호를 입력하면 볼 수 있습니다. 문서를 다시 열어 암호를 넣어 주세요.'); return; }
        }
        handle = await HanHwpx.render(viewerEl, hzip, ctx);
      }
      else if (fmt.kind === 'hwp') handle = HanHwp.render(viewerEl, bytes, ctx);
      else if (fmt.kind === 'xlsx') handle = await HanXlsx.render(viewerEl, bytes, ctx);
      else if (fmt.kind === 'dxf') handle = await HanDxf.render(viewerEl, bytes, ctx);
      else if (fmt.kind === 'dwg') handle = await HanDwg.render(viewerEl, bytes, ctx);
      else if (fmt.kind === 'pptx') handle = await HanPptx.render(viewerEl, fmt.zip, ctx);
      else if (fmt.kind === 'docx') handle = await HanDocx.render(viewerEl, fmt.zip, ctx);
      else if (fmt.kind === 'odt' || fmt.kind === 'odp') {
        var ozip = fmt.zip;
        if (fmt.encrypted) {
          ozip = await unlockHwpx(fmt.zip, ctx); // ODF 표준 암호(HWPX와 같은 방식)
          if (ctx.cancelled()) return;
          if (!ozip) { setLoading(false); showError('잠긴 문서입니다', '암호를 입력하면 볼 수 있습니다. 문서를 다시 열어 암호를 넣어 주세요.'); return; }
        }
        handle = await (fmt.kind === 'odt' ? HanOdt : HanOdp).render(viewerEl, ozip, ctx);
      }
      else if (fmt.kind === 'html' || (fmt.kind === 'txt' && /[.]x?html?$/i.test(name || '') && !HanTxt.looksBinary(bytes))) {
        fmt = { kind: 'html' };
        handle = HanHtml.render(viewerEl, HanTxt.decodeText(bytes));
      }
      else if (fmt.kind === 'txt' && /\.csv$/i.test(name || '') && !HanTxt.looksBinary(bytes)) {
        fmt = { kind: 'xlsx' };
        handle = await HanXlsx.renderCsv(viewerEl, HanTxt.decodeText(bytes), ctx);
      }
      else if (fmt.kind === 'txt' && /[.](md|markdown)$/i.test(name || '') && !HanTxt.looksBinary(bytes)) {
        handle = HanMd.render(viewerEl, HanTxt.decodeText(bytes)); // 마크다운은 기호를 제목·목록·표로 꾸며 보여 준다
      }
      else if (fmt.kind === 'txt') handle = HanTxt.render(viewerEl, bytes, ctx);
      else throw new Error(fmt.reason || '지원하지 않는 형식입니다.');

      if (ctx.cancelled() || !handle) { if (handle && handle.dispose) handle.dispose(); return; }
      state.current = handle;
      state.doc = keep && { blob: keep, name: name || '문서' };
      finder.reset(handle);
      document.body.dataset.kind = fmt.kind;
      document.body.classList.add('has-doc');
      setLoading(false);
      if (fmt.kind === 'xlsx' && fmt.zip) HanLimits.fromXlsxZip(fmt.zip);
      showLimits(fmt.kind);
      if (keep && !opts.fromRecent) HanRecent.add(keep, name, fmt.kind).then(refreshRecent);
      localStorage.setItem('openCount', String((parseInt(localStorage.getItem('openCount'), 10) || 0) + 1));
    } catch (e) {
      if (ctx.cancelled()) return;
      console.error(e);
      setLoading(false);
      showError('문서를 열 수 없습니다', String((e && e.message) || e));
    }
  }

  // 렌더러가 그리지 못한 요소가 있으면 문서 맨 위에 안내 줄을 띄운다(limits.js).
  // 도면(DXF)은 자체 안내가 있어 줄은 띄우지 않고, 'PDF로 저장' 확인에만 쓴다.
  function showLimits(kind) {
    if (!HanLimits.any() || kind === 'dxf' || kind === 'dwg') return;
    var bar = document.createElement('div');
    bar.className = 'limits-bar';
    bar.setAttribute('role', 'note');
    var text = document.createElement('span');
    text.textContent = '⚠ 원본과 다르게 보일 수 있습니다. ' + HanLimits.summary();
    var close = document.createElement('button');
    close.type = 'button';
    close.textContent = '✕';
    close.setAttribute('aria-label', '안내 닫기');
    close.addEventListener('click', function () { bar.remove(); });
    bar.appendChild(text);
    bar.appendChild(close);
    viewerEl.insertBefore(bar, viewerEl.firstChild);
  }

  function base64ToBytes(b64) {
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function nameFromUrl(url) {
    try {
      var last = decodeURIComponent(url.split('?')[0].split('#')[0]).split('/').pop() || '';
      last = last.split(':').pop();
      return /\.[A-Za-z0-9]{2,5}$/.test(last) ? last : '';
    } catch (e) { return ''; }
  }

  // ----- 안드로이드: 다른 앱이 넘겨 준 문서 열기 -----
  var cap = window.Capacitor;
  var isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  var lastUrl = null, lastUrlAt = 0;

  async function readNative(url) {
    // 1순위: 웹뷰 주소로 바꿔 직접 읽는다(큰 파일도 빠르다).
    try {
      var res = await fetch(cap.convertFileSrc(url));
      if (res.ok) {
        var buf = await res.arrayBuffer();
        if (buf.byteLength) return new Uint8Array(buf);
      }
    } catch (e) { /* 아래 방법으로 다시 시도 */ }
    // 2순위: Filesystem 플러그인(base64로 전달된다).
    var r = await cap.Plugins.Filesystem.readFile({ path: url });
    if (typeof r.data === 'string') return base64ToBytes(r.data);
    return new Uint8Array(await r.data.arrayBuffer());
  }

  async function openNativeUrl(url) {
    if (!url || !/^(content|file):/i.test(url)) return;
    // 콜드 스타트 때 getLaunchUrl과 appUrlOpen이 같은 주소를 연달아 주는 경우를 거른다.
    var now = Date.now();
    if (url === lastUrl && now - lastUrlAt < 3000) return;
    lastUrl = url; lastUrlAt = now;

    var name = nameFromUrl(url);
    try {
      var st = await cap.Plugins.Filesystem.stat({ path: url });
      if (st && st.name) name = st.name;
    } catch (e) { /* 이름을 못 얻어도 내용은 연다 */ }

    setLoading(true);
    try {
      var bytes = await readNative(url);
      await openBytes(bytes, name || '받은 문서', { outside: true });
    } catch (e) {
      console.error(e);
      setLoading(false);
      showError('문서를 읽을 수 없습니다', String((e && e.message) || e));
    }
  }

  if (isNative && cap.Plugins && cap.Plugins.App) {
    // 뒤로 가기: 열린 창·찾기 줄을 먼저 닫는다. 앱 안에서 고른 문서면 첫 화면(최근 문서)으로,
    // 카카오톡 등에서 넘어온 문서나 첫 화면이면 앱을 닫아 이전 앱으로 돌아간다.
    cap.Plugins.App.addListener('backButton', function () {
      var open = document.querySelector('dialog[open]');
      if (open) { open.close(); return; }
      if (!findBar.hidden) { closeFind(); return; }
      if (state.current && !state.fromOutside) { showHome(); return; }
      cap.Plugins.App.exitApp();
    });
    cap.Plugins.App.addListener('appUrlOpen', function (ev) { openNativeUrl(ev && ev.url); });
    cap.Plugins.App.getLaunchUrl().then(function (r) { if (r && r.url) openNativeUrl(r.url); }).catch(function () {});
  }

  // ----- 첫 화면·최근 문서 -----
  var welcomeEl = $('welcome');
  function closeDialogs() {
    document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); });
  }
  function showHome() {
    state.loadId++;
    closeFind();
    if (state.current && state.current.dispose) { try { state.current.dispose(); } catch (e) {} }
    state.current = null; state.doc = null; state.fromOutside = false;
    viewerEl.innerHTML = '';
    viewerEl.appendChild(welcomeEl);
    nameEl.textContent = '문서를 열어 주세요'; nameEl.title = '';
    document.body.classList.remove('has-doc');
    delete document.body.dataset.kind;
    setLoading(false); setStatus(null);
    window.scrollTo(0, 0);
    refreshRecent();
    maybeAsk();
  }

  var KIND_LABEL = { pdf: 'PDF', hwp: 'HWP', hwpx: 'HWPX', xlsx: '엑셀', dxf: 'DXF', dwg: 'DWG', pptx: 'PPT', docx: '워드', odt: 'ODT', odp: 'ODP', html: 'HTML', txt: 'TXT' };
  function sizeText(n) {
    if (n < 1024) return n + 'B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + 'KB';
    return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + 'MB';
  }
  function whenText(t) {
    var d = new Date(t), now = new Date();
    var hm = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return '오늘 ' + hm;
    var y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return '어제 ' + hm;
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }

  async function refreshRecent() {
    var items = await HanRecent.list();
    document.querySelectorAll('.recent-box').forEach(function (box) {
      var ul = box.querySelector('.recent-list');
      ul.innerHTML = '';
      items.forEach(function (it) {
        var li = document.createElement('li');
        var open = document.createElement('button');
        open.type = 'button'; open.className = 'open';
        var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = it.name;
        var meta = document.createElement('span'); meta.className = 'meta';
        var kind = document.createElement('span'); kind.className = 'kind'; kind.textContent = KIND_LABEL[it.kind] || '';
        meta.appendChild(kind);
        meta.appendChild(document.createTextNode(whenText(it.at) + ' · ' + sizeText(it.size)));
        open.appendChild(nm); open.appendChild(meta);
        open.addEventListener('click', function () { openRecent(it.id); });
        var del = document.createElement('button');
        del.type = 'button'; del.className = 'del'; del.textContent = '✕';
        del.setAttribute('aria-label', it.name + ' 목록에서 빼기');
        del.addEventListener('click', function () { HanRecent.remove(it.id).then(refreshRecent); });
        li.appendChild(open); li.appendChild(del);
        ul.appendChild(li);
      });
      box.hidden = !items.length;
    });
    return items;
  }

  async function openRecent(id) {
    closeDialogs();
    setLoading(true);
    try {
      var r = await HanRecent.get(id);
      if (!r) throw new Error('보관된 사본이 없습니다. 원래 파일을 다시 열어 주세요.');
      await openBytes(r.bytes, r.name, { fromRecent: true });
    } catch (e) {
      setLoading(false);
      showError('문서를 열 수 없습니다', String((e && e.message) || e));
    }
    refreshRecent();
  }

  document.querySelectorAll('.recent-clear').forEach(function (b) {
    b.addEventListener('click', function () {
      if (confirm('최근 문서 목록과 보관된 사본을 모두 지울까요?')) HanRecent.clear().then(refreshRecent);
    });
  });

  // ----- 보내기·알려주기 -----
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { var s = String(fr.result); resolve(s.slice(s.indexOf(',') + 1)); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsDataURL(blob);
    });
  }
  function isCancel(e) { return /cancel/i.test(String((e && (e.message || e.name)) || e)); }

  // 보고 있는 문서를 카카오톡·메일 등으로 다시 보낸다(원본 그대로).
  async function sendCurrent() {
    closeDialogs();
    var doc = state.doc;
    if (!doc) { toast('먼저 문서를 여세요'); return; }
    var safe = doc.name.replace(/[\\/:*?"<>|]/g, '_') || '문서';
    try {
      if (isNative && cap.Plugins.Share && cap.Plugins.Filesystem) {
        setStatus('보낼 준비 중…');
        var data = await blobToBase64(doc.blob);
        var w = await cap.Plugins.Filesystem.writeFile({ path: 'share/' + safe, data: data, directory: 'CACHE', recursive: true });
        setStatus(null);
        await cap.Plugins.Share.share({ files: [w.uri], dialogTitle: '이 문서 보내기' });
        return;
      }
      var file = new File([doc.blob], safe, { type: doc.blob.type || 'application/octet-stream' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: safe }); return; }
      // 공유를 못 하는 환경(PC 브라우저 등): 내려받기로 대신한다.
      var a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = safe;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
    } catch (e) {
      setStatus(null);
      if (!isCancel(e)) { console.error(e); toast('보내지 못했습니다'); }
    }
  }

  // 한리더를 친구에게 알려 준다(앱 주소와 소개 한 줄).
  // 공유 창에서 받는 곳을 고르면(닫으면 안 셈) 1회로 세고, 3회마다 광고 없는 기간이 한 달 는다(ads.js).
  async function tellFriends() {
    closeDialogs();
    try {
      if (isNative && cap.Plugins.Share) {
        await cap.Plugins.Share.share({ title: '한리더', text: SHARE_TEXT, url: SHARE_URL, dialogTitle: '한리더 알려 주기' });
      } else if (navigator.share) {
        await navigator.share({ title: '한리더', text: SHARE_TEXT, url: SHARE_URL });
      } else {
        await navigator.clipboard.writeText(SHARE_TEXT + '\n' + SHARE_URL);
        toast('소개 글과 주소를 복사했습니다');
        return; // 복사만 한 것은 세지 않는다
      }
      thankShare();
    } catch (e) {
      if (!isCancel(e)) toast('알려 주기를 열지 못했습니다');
    }
  }
  function thankShare() {
    if (!window.HanAds) return;
    var r = HanAds.noteShare();
    if (r.gained) toast('고맙습니다! 광고 없는 기간이 한 달 늘었습니다');
    else if (r.capped) toast('고맙습니다! 광고 없는 기간이 이미 가장 길게 쌓여 있습니다');
    else toast('고맙습니다! (' + r.count + '/3)');
  }

  // 평가 부탁: 보상 없이 부탁만 한다(평가에 보상을 걸면 구글 플레이 정책 위반).
  function rateApp() {
    closeDialogs();
    location.href = STORE_URL; // 앱에서는 Capacitor가 플레이 스토어 앱으로 넘긴다
  }

  // 첫 화면의 부탁 카드: 문서를 여러 번 연 사람에게 한 번만, 문서를 보는 중에는 띄우지 않는다.
  function maybeAsk() {
    var card = $('ask-card');
    var opens = parseInt(localStorage.getItem('openCount'), 10) || 0;
    card.hidden = !(opens >= ASK_AFTER_OPENS && localStorage.getItem('askDone') !== '1');
  }
  function askDone() { localStorage.setItem('askDone', '1'); $('ask-card').hidden = true; }

  // ----- 화면 단추 -----
  function pick() { closeDialogs(); fileInput.value = ''; fileInput.click(); }
  // 열기: 최근 문서가 있으면 목록 창을, 없으면 바로 파일 고르기를 연다.
  $('btn-open').addEventListener('click', async function () {
    var items = await refreshRecent();
    if (items.length) $('recent').showModal(); else pick();
  });
  $('btn-open2').addEventListener('click', pick);
  $('btn-pick').addEventListener('click', pick);
  $('btn-send').addEventListener('click', sendCurrent);
  $('m-send').addEventListener('click', sendCurrent);
  $('m-tell').addEventListener('click', tellFriends);
  $('btn-tell2').addEventListener('click', tellFriends);
  $('btn-more').addEventListener('click', function () {
    $('m-status').textContent = window.HanAds ? HanAds.statusText() : '';
    // PDF로 저장: 문서가 열려 있고 이미 PDF가 아닐 때만
    $('m-pdf').hidden = !state.doc || document.body.dataset.kind === 'pdf';
    showNoAdButton();
    $('menu').showModal();
  });
  $('m-noad').addEventListener('click', buyNoAd);
  $('m-restore').addEventListener('click', function () { restoreNoAd(false); });

  // ----- 광고 지우기(1달러, 결제한 날부터 2년) — 구글 플레이 결제(HanBillingPlugin) -----
  // 앱(플레이 스토어 판)에서만 보인다. 상품을 콘솔에 아직 안 만들었거나 연결이 안 되면 단추를 숨긴다.
  // 2년이 지나면 광고 줄이 돌아오고 안내 창(#expired)이 한 번 뜬다: 다시 사거나, 광고 한 줄과 함께 계속 쓴다.
  // 자동 청구는 없다. 기한 계산은 ads.js에 있다.
  var billing = isNative && cap.Plugins && cap.Plugins.HanBilling;
  var noAdPrice = null; // 한 번 가져온 가격(예: ₩1,400)
  async function loadNoAdPrice() {
    if (!noAdPrice) noAdPrice = (await billing.product()).price || '1달러';
    return noAdPrice;
  }
  async function showNoAdButton() {
    var show = !!billing && !!window.HanAds && !HanAds.removed();
    $('m-noad').hidden = $('m-restore-row').hidden = $('w-noad-row').hidden = true;
    if (!show) return;
    try {
      $('m-noad').textContent = '✨ 광고 줄 없애기 · ' + (await loadNoAdPrice()) + ' (2년)';
      $('m-noad').hidden = $('m-restore-row').hidden = false;
      // 첫 화면의 '알려 주기' 아래에도 같은 길을 둔다(가격을 함께 보여 준다)
      $('w-noad').textContent = '2년 동안 광고 없이 쓰기 · ' + noAdPrice;
      $('w-noad-row').hidden = false;
    } catch (e) { /* 상품이 없거나 연결 실패: 단추 없이 둔다 */ }
  }
  async function buyNoAd() {
    closeDialogs();
    try {
      // 2년이 지난 구매가 남아 있으면 먼저 정리한다(안 하면 구글이 "이미 가진 상품"이라며 결제를 막는다).
      if (HanAds.expired()) { await billing.consume(); HanAds.setRemoved(false); }
      var r = await billing.buy();
      if (r.owned) {
        var t = 0;
        try { t = (await billing.restore()).time || 0; } catch (e) { /* 시각을 못 받으면 지금으로 적는다 */ }
        HanAds.setRemoved(true, t || Date.now());
        showNoAdButton(); // 첫 화면의 결제 안내 줄을 거둔다
        toast('고맙습니다! ' + (HanAds.removed() ? '이제 광고 줄이 나오지 않습니다' : '구매를 확인하고 있습니다'));
      }
      else if (r.pending) toast('결제가 끝나면 광고 줄이 사라집니다');
    } catch (e) {
      toast('결제하지 못했습니다: ' + ((e && e.message) || e));
    }
  }
  // quiet: 앱을 켤 때 조용히 확인(알림 없음). 환불된 구매는 광고 줄을 되살린다.
  async function restoreNoAd(quiet) {
    if (!window.HanAds) return;
    if (billing) {
      if (!quiet) closeDialogs();
      try {
        var r = await billing.restore();
        HanAds.setRemoved(!!r.owned, r.time);
        if (!quiet) {
          toast(!r.owned ? '이 구글 계정으로 산 기록이 없습니다'
            : HanAds.removed() ? '구매를 불러왔습니다. 광고 줄이 나오지 않습니다'
            : '구매한 지 2년이 지났습니다');
        }
      } catch (e) {
        if (!quiet) toast('구매 내역을 불러오지 못했습니다: ' + ((e && e.message) || e)); // 연결이 안 되면 기록을 그대로 둔다
      }
    }
    checkExpired();
  }
  // 2년이 지났으면 안내 창을 한 번만 보여 준다(같은 구매로는 다시 안 뜬다). 지난 구매는 정리해서 다시 살 수 있게 한다.
  async function checkExpired() {
    if (!HanAds.expired()) return;
    var key = localStorage.getItem('adPaidAt') || '1';
    var seen = localStorage.getItem('adExpiredSeen') === key;
    if (billing) {
      try { await billing.consume(); HanAds.setRemoved(false); } catch (e) { /* 연결 안 됨: 살 때 다시 정리한다 */ }
    }
    if (seen) return;
    localStorage.setItem('adExpiredSeen', key);
    $('x-buy').hidden = true;
    if (billing) {
      try {
        $('x-buy').textContent = '✨ 2년 더 광고 없이 쓰기 · ' + (await loadNoAdPrice());
        $('x-buy').hidden = false;
      } catch (e) { /* 상품을 못 불러오면 안내만 한다 */ }
    }
    closeDialogs();
    $('expired').showModal();
  }
  $('x-buy').addEventListener('click', buyNoAd);
  $('w-noad').addEventListener('click', buyNoAd);
  // ads.js가 app.js 다음에 실리므로 화면이 다 실린 뒤 확인한다.
  window.addEventListener('load', function () { restoreNoAd(true).then(showNoAdButton); });
  $('m-pdf').addEventListener('click', savePdf);

  // 보고 있는 문서(한글·워드·엑셀 등)를 PDF로 저장한다. 안드로이드 인쇄 창이 열리면 프린터로 'PDF로 저장'을 고른다.
  // 모양은 style.css의 @media print가 정한다(단추·광고 빼고 흰 A4 종이, 엑셀은 지금 시트).
  async function savePdf() {
    closeDialogs();
    var doc = state.doc;
    if (!doc) { toast('먼저 문서를 여세요'); return; }
    // 빠진 요소가 있는 채로 PDF를 만들면 받는 사람은 빠진 줄 모른다. 한 번 더 묻는다.
    if (HanLimits.any() && !window.confirm('이 문서는 원본과 다르게 표시된 부분이 있습니다.\n' + HanLimits.summary() + '\n\n보이는 그대로 PDF로 만들까요?')) return;
    var title = doc.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || '문서';
    await new Promise(function (r) { requestAnimationFrame(function () { setTimeout(r, 50); }); }); // 메뉴가 닫힌 화면으로
    try {
      if (isNative) {
        if (!cap.Plugins.HanPrint) throw new Error('이 판에는 PDF 저장 기능이 없습니다');
        await cap.Plugins.HanPrint.print({ name: title });
        toast('프린터에서 ‘PDF로 저장’을 고르세요');
      } else {
        var old = document.title;
        document.title = title; // PC 브라우저는 제목을 PDF 파일 이름으로 쓴다
        window.print();
        document.title = old;
      }
    } catch (e) {
      toast('PDF로 저장할 수 없습니다: ' + ((e && e.message) || e)); // 보던 문서는 그대로 둔다
    }
  }
  $('m-rate').hidden = $('ask-rate').hidden = !STORE_LIVE || IS_WEB;
  if (!STORE_LIVE || IS_WEB) $('ask-text').textContent = '한리더가 편하셨나요? 카톡 문서를 못 여는 분께 알려 주시면 큰 힘이 됩니다.';
  $('m-rate').addEventListener('click', rateApp);
  $('ask-tell').addEventListener('click', function () { askDone(); tellFriends(); });
  $('ask-rate').addEventListener('click', function () { askDone(); rateApp(); });
  $('ask-close').addEventListener('click', askDone);
  refreshRecent();
  maybeAsk();
  fileInput.addEventListener('change', async function () {
    var f = fileInput.files && fileInput.files[0];
    if (!f) return;
    setLoading(true);
    try {
      await openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
    } catch (e) {
      setLoading(false);
      showError('파일을 읽을 수 없습니다', String((e && e.message) || e));
    }
  });
  $('btn-smaller').addEventListener('click', function () { step(-1); });
  $('btn-bigger').addEventListener('click', function () { step(+1); });
  $('m-theme').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-theme]');
    if (b) applyTheme(b.getAttribute('data-theme')); // 창을 닫지 않는다: 바뀐 색을 보고 다시 고를 수 있게
  });
  $('m-info').addEventListener('click', function () { closeDialogs(); $('info').showModal(); });

  // 화면 돌리기: 누를 때마다 가로 ↔ 세로로 고정한다(앱을 다시 켜면 휴대폰 설정을 따른다).
  $('btn-rotate').addEventListener('click', async function () {
    var so = isNative && cap.Plugins && cap.Plugins.ScreenOrientation;
    var landscape = window.innerWidth > window.innerHeight;
    var want = landscape ? 'portrait' : 'landscape';
    try {
      if (so) await so.lock({ orientation: want });
      else if (screen.orientation && screen.orientation.lock) await screen.orientation.lock(want);
      else throw new Error('no api');
      toast(want === 'landscape' ? '가로 화면' : '세로 화면');
    } catch (e) {
      toast('이 기기에서는 화면을 돌릴 수 없습니다');
    }
  });

  // ----- 웹판 -----
  if (IS_WEB) {
    $('btn-rotate').hidden = true;  // 브라우저는 화면 방향을 고정하지 못한다
    $('w-bonus').hidden = true;     // 웹판은 광고 줄이 늘 나온다(ads.js). 알려 주기 보상이 없다
    var ua = navigator.userAgent || '';
    var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    var android = /Android/.test(ua);
    var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (ios || android) $('web-guide').hidden = false;
    $('guide-ios').hidden = !ios;
    $('guide-android').hidden = !android;
    $('guide-play').href = STORE_URL;
    if (ios && standalone) { // 홈 화면에서 연 경우: '홈 화면에 추가' 안내는 빼고 여는 순서만
      var tip = document.querySelector('#guide-ios .small');
      if (tip) tip.hidden = true;
    }
    // 인터넷 없이도 열리게(https에서만 동작). 문서는 저장하지 않고 한리더 화면·코드만 저장한다(sw.js).
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
    }
  }

  // 개발용: 같은 서버의 문서를 주소로 열어 본다(예: ?src=/samples/a.hwpx). 앱에서는 쓰이지 않는다.
  if (!isNative) {
    var src = new URLSearchParams(location.search).get('src');
    if (src && src.charAt(0) === '/' && src.charAt(1) !== '/') {
      fetch(src).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      }).then(function (buf) {
        return openBytes(new Uint8Array(buf), decodeURIComponent(src.split('/').pop()));
      }).catch(function (e) { showError('문서를 불러올 수 없습니다', String(e.message || e)); });
    }
  }

  window.HanReader = { openBytes: openBytes };
})();
