// 마크다운(.md) 꾸며 보기: #, **, - 같은 기호를 제목·굵은 글씨·목록·표로 바꿔 보여 준다.
// 자주 쓰는 문법만 다룬다(제목, 굵게·기울임·취소선, 목록·할 일, 인용, 코드, 표, 가로줄, 링크).
// 안전: 문서 안의 HTML은 실행하지 않고 글자 그대로 보여 준다(innerHTML을 쓰지 않는다). 그림은 인터넷에서
// 불러오지 않고 설명 글만 보여 준다(문서를 여는 것만으로 바깥에 접속하지 않게).
(function () {
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ----- 줄 안의 꾸밈 -----
  var INLINE = new RegExp([
    '(`+)([\\s\\S]*?[^`])\\1(?!`)',                                   // 1,2 코드
    '!\\[([^\\]]*)\\]\\(([^)\\s]+)(?:\\s+"[^"]*")?\\)',                // 3,4 그림
    '\\[([^\\]]+)\\]\\(([^)\\s]+)(?:\\s+"[^"]*")?\\)',                 // 5,6 링크
    '\\*\\*([^\\s*](?:[\\s\\S]*?[^\\s])?)\\*\\*',                      // 7 굵게
    '__([^\\s_](?:[\\s\\S]*?[^\\s])?)__',                              // 8 굵게
    '~~([^\\s~](?:[\\s\\S]*?[^\\s])?)~~',                              // 9 취소선
    '\\*([^\\s*](?:[^*]*?[^\\s*])?)\\*',                               // 10 기울임
    '\\b_([^\\s_](?:[^_]*?[^\\s_])?)_\\b',                             // 11 기울임
    '<(https?:\\/\\/[^>\\s]+)>',                                       // 12 <주소>
    '(https?:\\/\\/[^\\s<>]*[^\\s<>.,;:!?\'")\\]」』])',                // 13 맨 주소
    '\\\\([\\\\`*_{}\\[\\]()#+\\-.!|~>])',                             // 14 \기호
    '(<br\\s*\\/?>|\\n)'                                               // 15 줄 바꿈
  ].join('|'), 'i');

  function safeUrl(u) { return /^(https?:\/\/|mailto:)/i.test(u) ? u : null; }
  function link(text, url) {
    var a = el('a', null, null);
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    if (text != null) a.textContent = text;
    return a;
  }

  function inline(parent, text, depth) {
    depth = depth || 0;
    while (text) {
      var m = depth < 8 ? INLINE.exec(text) : null;
      if (!m) { parent.appendChild(document.createTextNode(text)); return; }
      if (m.index) parent.appendChild(document.createTextNode(text.slice(0, m.index)));
      text = text.slice(m.index + m[0].length);
      var node, url;
      if (m[1] != null) parent.appendChild(el('code', null, m[2].replace(/^ (.+) $/, '$1')));
      else if (m[3] != null) parent.appendChild(el('span', 'md-img', '[그림' + (m[3] ? ': ' + m[3] : '') + ']'));
      else if (m[5] != null) {
        url = safeUrl(m[6]);
        node = url ? link(null, url) : el('span');
        inline(node, m[5], depth + 1);
        parent.appendChild(node);
      }
      else if (m[7] != null || m[8] != null) { node = el('strong'); inline(node, m[7] != null ? m[7] : m[8], depth + 1); parent.appendChild(node); }
      else if (m[9] != null) { node = el('del'); inline(node, m[9], depth + 1); parent.appendChild(node); }
      else if (m[10] != null || m[11] != null) { node = el('em'); inline(node, m[10] != null ? m[10] : m[11], depth + 1); parent.appendChild(node); }
      else if (m[12] != null) parent.appendChild(link(m[12], m[12]));
      else if (m[13] != null) parent.appendChild(link(m[13], m[13]));
      else if (m[14] != null) parent.appendChild(document.createTextNode(m[14]));
      else parent.appendChild(el('br'));
    }
  }

  // ----- 줄 묶음(문단·목록·표 등) -----
  var RE_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
  var RE_HEAD = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/;
  var RE_HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
  var RE_QUOTE = /^ {0,3}>\s?/;
  var RE_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)/;
  var RE_TSEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

  function indentOf(s) { return /^\s*/.exec(s)[0].replace(/\t/g, '    ').length; }
  function cells(line) {
    var s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return s.split(/(?<!\\)\|/).map(function (c) { return c.trim().replace(/\\\|/g, '|'); });
  }
  function startsBlock(line) {
    return RE_FENCE.test(line) || RE_HEAD.test(line) || RE_HR.test(line) || RE_QUOTE.test(line) || RE_ITEM.test(line);
  }

  function blocks(lines, out, depth) {
    var i = 0, n = lines.length, m;
    while (i < n) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }

      if ((m = RE_FENCE.exec(line))) {                       // 코드 묶음
        var mark = m[1], body = [];
        i++;
        while (i < n && !(lines[i].trim().indexOf(mark) === 0 && /^[`~]+\s*$/.test(lines[i].trim()))) body.push(lines[i++]);
        i++;
        var pre = el('pre'); pre.appendChild(el('code', null, body.join('\n')));
        out.appendChild(pre);
        continue;
      }
      if ((m = RE_HEAD.exec(line))) {                        // # 제목
        var h = el('h' + m[1].length); inline(h, m[2] || ''); out.appendChild(h);
        i++; continue;
      }
      if (RE_HR.test(line)) { out.appendChild(el('hr')); i++; continue; }

      if (RE_QUOTE.test(line) && depth < 8) {                // > 인용
        var q = [];
        while (i < n && lines[i].trim() && (RE_QUOTE.test(lines[i]) || !startsBlock(lines[i]))) q.push(lines[i++].replace(RE_QUOTE, ''));
        var bq = el('blockquote'); blocks(q, bq, depth + 1); out.appendChild(bq);
        continue;
      }

      if ((m = RE_ITEM.exec(line)) && depth < 8) {           // 목록
        var base = indentOf(line), ordered = /\d/.test(m[2]);
        var list = el(ordered ? 'ol' : 'ul');
        if (ordered && parseInt(m[2], 10) !== 1) list.start = parseInt(m[2], 10);
        while (i < n) {
          var im = RE_ITEM.exec(lines[i]);
          if (!im || indentOf(lines[i]) > base + 1 || indentOf(lines[i]) < base || /\d/.test(im[2]) !== ordered) break;
          var content = base + im[2].length + Math.min(im[3].length || 1, 4);
          var item = [lines[i].slice(im[0].length)];
          i++;
          while (i < n) {
            var l = lines[i];
            if (!l.trim()) {                                 // 빈 줄 뒤에 더 들여쓴 줄이 오면 같은 항목
              var k = i + 1;
              while (k < n && !lines[k].trim()) k++;
              if (k < n && indentOf(lines[k]) >= base + 2) { item.push(''); i++; continue; }
              break;
            }
            var ind = indentOf(l);
            if (ind <= base + 1 && startsBlock(l)) break;    // 같은 단계의 다음 항목이나 다른 묶음
            item.push(ind >= content ? l.replace(/\t/g, '    ').slice(content) : l.trim());
            i++;
          }
          var li = el('li');
          var task = /^\[([ xX])\]\s+/.exec(item[0]);
          if (task) {
            item[0] = item[0].slice(task[0].length);
            li.className = 'md-task';
            li.appendChild(el('span', 'md-box', task[1] === ' ' ? '☐' : '☑'));
          }
          var inner = document.createDocumentFragment();
          blocks(item, inner, depth + 1);
          // 문단 하나뿐인 항목은 문단 껍데기를 벗겨 줄 간격을 좁힌다
          if (inner.childNodes.length && inner.firstChild.tagName === 'P') {
            var p = inner.firstChild;
            while (p.firstChild) li.appendChild(p.firstChild);
            inner.removeChild(p);
          }
          li.appendChild(inner);
          list.appendChild(li);
          while (i < n && !lines[i].trim()) i++;
        }
        out.appendChild(list);
        continue;
      }

      if (line.indexOf('|') >= 0 && i + 1 < n && RE_TSEP.test(lines[i + 1]) && lines[i + 1].indexOf('-') >= 0) {   // 표
        var head = cells(line), aligns = cells(lines[i + 1]).map(function (c) {
          return /^:.*:$/.test(c) ? 'center' : /:$/.test(c) ? 'right' : '';
        });
        var wrap = el('div', 'tbl-wrap'), table = el('table'), tr = el('tr');
        head.forEach(function (c, ci) { var th = el('th'); if (aligns[ci]) th.style.textAlign = aligns[ci]; inline(th, c); tr.appendChild(th); });
        table.appendChild(tr);
        i += 2;
        while (i < n && lines[i].trim() && lines[i].indexOf('|') >= 0) {
          tr = el('tr');
          var row = cells(lines[i++]);
          for (var ci = 0; ci < head.length; ci++) {
            var td = el('td'); if (aligns[ci]) td.style.textAlign = aligns[ci];
            inline(td, row[ci] || ''); tr.appendChild(td);
          }
          table.appendChild(tr);
        }
        wrap.appendChild(table); out.appendChild(wrap);
        continue;
      }

      var para = [];                                         // 문단
      while (i < n && lines[i].trim()) {
        if (para.length) {
          if (/^ {0,3}=+\s*$/.test(lines[i])) { para.level = 1; i++; break; }          // 밑줄식 제목
          if (/^ {0,3}-{2,}\s*$/.test(lines[i])) { para.level = 2; i++; break; }
          if (startsBlock(lines[i])) break;
        }
        para.push(lines[i++].trim());
      }
      var pe = el(para.level ? 'h' + para.level : 'p');
      inline(pe, para.join('\n'));
      out.appendChild(pe);
    }
  }

  function render(container, text) {
    var root = el('div', 'doc-md');
    var body = el('div', 'md-body');
    var raw = el('pre', 'doc-txt md-raw', text);
    raw.hidden = true;
    // 맨 앞의 YAML 머리말(--- … ---)은 본문이 아니라서 뺀다('기호 그대로 보기'에는 남는다)
    var src = text.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
    var fm = /^---\n[\s\S]*?\n(?:---|\.\.\.)\n/.exec(src);
    if (fm) src = src.slice(fm[0].length);
    blocks(src.split('\n'), body, 0);

    // 꾸며 보기가 어색한 글(기호가 문법이 아니라 그냥 글자인 경우)을 위해 원문으로 돌아갈 길을 둔다
    var bar = el('div', 'md-switch');
    var btn = el('button', 'link', '기호 그대로 보기');
    btn.type = 'button';
    btn.addEventListener('click', function () {
      var showRaw = raw.hidden;
      raw.hidden = !showRaw; body.hidden = showRaw;
      btn.textContent = showRaw ? '꾸며 보기' : '기호 그대로 보기';
    });
    bar.appendChild(btn);
    root.appendChild(bar);
    root.appendChild(body);
    root.appendChild(raw);
    container.appendChild(root);
    return { zoomable: false };
  }

  window.HanMd = { render: render };
})();
