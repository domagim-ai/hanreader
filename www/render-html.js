// HTML(영국 정부가 보기용 문서의 표준으로 정한 HTML5 등): 문서를 안전하게 읽을 수 있게만 보여 준다.
// 문서 속 스크립트는 실행하지 않고, 바깥 주소의 그림·글꼴·스타일은 불러오지 않는다(문서를 연 사실이 밖으로 새지 않게).
// 링크는 주소만 보여 주고 누르지 않는다. 문서의 <style>은 한리더 화면을 바꿀 수 있어 버리고, 한리더의 읽기 모양을 쓴다.
(function () {
  // 통째로 버리는 요소
  var DROP = ['script', 'noscript', 'style', 'link', 'meta', 'base', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
    'template', 'portal', 'dialog', 'audio', 'video', 'source', 'track', 'canvas', 'form', 'input', 'button', 'select', 'textarea',
    'option', 'datalist', 'output', 'title', 'head', 'set', 'animate', 'animatemotion', 'animatetransform', 'foreignobject', 'use', 'image'];
  // 주소를 담는 속성
  var URL_ATTRS = ['href', 'src', 'srcset', 'action', 'formaction', 'poster', 'background', 'lowsrc', 'dynsrc', 'longdesc', 'cite', 'data', 'ping', 'xlink:href'];

  function isSafeImage(v) { return /^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(v || ''); }

  function cleanStyle(v) {
    // 바깥 주소(url()), 옛 IE 식(expression), 화면 위에 덮이는 배치(position·z-index)를 뺀다.
    return (v || '').split(';').filter(function (d) {
      var k = d.split(':')[0].trim().toLowerCase();
      return d.trim() && !/url\s*\(|expression\s*\(|javascript:|@import|behavior|-moz-binding/i.test(d) &&
        ['position', 'z-index', 'top', 'left', 'right', 'bottom', 'inset', 'transform', 'filter', 'content', 'cursor', 'pointer-events'].indexOf(k) < 0;
    }).join(';');
  }

  function sanitize(root, counts) {
    var walker = [root];
    while (walker.length) {
      var el = walker.pop();
      for (var c = el.firstChild; c;) {
        var next = c.nextSibling;
        if (c.nodeType === 8) { el.removeChild(c); c = next; continue; } // 주석
        if (c.nodeType !== 1) { c = next; continue; }
        var tag = c.localName.toLowerCase();
        if (DROP.indexOf(tag) >= 0) {
          if (tag === 'iframe' || tag === 'object' || tag === 'embed' || tag === 'video' || tag === 'audio' || tag === 'canvas') counts.embed++;
          var first = null;
          if (tag === 'form') { // 양식 안의 글은 남기고, 옮긴 것도 이어서 검사한다
            first = c.firstChild;
            while (c.firstChild) el.insertBefore(c.firstChild, c);
          }
          el.removeChild(c); c = first || next; continue;
        }
        for (var i = c.attributes.length - 1; i >= 0; i--) {
          var a = c.attributes[i], name = a.name.toLowerCase(), v = a.value;
          if (/^on/.test(name) || name === 'srcdoc' || name === 'formaction' || name === 'autofocus' || name === 'tabindex' || name === 'contenteditable') { c.removeAttribute(a.name); continue; }
          if (name === 'style') { var st = cleanStyle(v); if (st) c.setAttribute('style', st); else c.removeAttribute('style'); continue; }
          if (name === 'id' || name === 'name') { c.setAttribute(a.name, 'doc-' + v); continue; } // 한리더 화면의 id와 부딪치지 않게
          if (URL_ATTRS.indexOf(name) >= 0 || /:href$/.test(name)) {
            if (tag === 'img' && name === 'src' && isSafeImage(v)) continue;
            if (name === 'href' && tag === 'a') {
              if (!/^#/.test(v)) c.title = v; // 주소는 보여만 준다
            }
            if (tag === 'img' && name === 'src') counts.remote++;
            c.removeAttribute(a.name);
          }
        }
        if (tag === 'img' && !c.getAttribute('src')) {
          var ph = document.createElement('span');
          ph.className = 'img-missing';
          ph.textContent = '[그림' + (c.getAttribute('alt') ? ': ' + c.getAttribute('alt') : '') + ']';
          el.replaceChild(ph, c); c = next; continue;
        }
        if (tag === 'a') c.classList.add('link');
        walker.push(c);
        c = next;
      }
    }
  }

  function render(container, text) {
    var doc = new DOMParser().parseFromString(text, 'text/html');
    var root = document.createElement('div');
    root.className = 'doc-docx doc-html';
    var lang = doc.documentElement.getAttribute('lang');
    if (lang && /^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(lang)) root.lang = lang;
    var counts = { remote: 0, embed: 0 };
    var body = doc.body || doc.documentElement;
    sanitize(body, counts);
    // 문서 제목을 맨 위에(본문에 같은 제목이 없을 때만)
    var title = (doc.title || '').trim();
    var firstH = body.querySelector('h1');
    if (title && (!firstH || firstH.textContent.trim() !== title)) {
      var h = document.createElement('h1');
      h.textContent = title;
      root.appendChild(h);
    }
    while (body.firstChild) root.appendChild(document.adoptNode(body.firstChild));
    // 표는 가로로 밀어 볼 수 있게 감싼다
    Array.prototype.slice.call(root.querySelectorAll('table')).forEach(function (t) {
      if (t.parentNode.classList && t.parentNode.classList.contains('tbl-wrap')) return;
      var w = document.createElement('div');
      w.className = 'tbl-wrap';
      t.parentNode.insertBefore(w, t);
      w.appendChild(t);
    });
    container.appendChild(root);
    if (counts.remote) HanLimits.add('바깥 주소의 그림', counts.remote);
    if (counts.embed) HanLimits.add('동영상·포함 개체', counts.embed);
    return { zoomable: false, dispose: function () {} };
  }

  window.HanHtml = { render: render, sanitize: sanitize };
})();
