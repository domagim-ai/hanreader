// ODF(OpenDocument): 영국 정부가 공유·편집 문서의 표준으로 정한 형식(ODF 1.2 이상). LibreOffice 등의 기본 형식.
//   ODT(글 문서) — content.xml을 읽어 화면 폭에 맞게 문단·제목·목록·표·그림·각주를 다시 배치한다(워드와 같은 방식).
//   ODP(발표 자료) — draw:page마다 도형·글상자·그림·표를 제자리에 놓고 화면 폭에 맞춘다(파워포인트와 같은 방식).
//   ODS(스프레드시트)는 SheetJS가 읽으므로 render-xlsx.js가 맡는다.
// 원본 쪽 모양을 그대로 재현하지 않고, 그리지 못한 요소는 HanLimits로 알린다.
(function () {
  var BATCH = 200;

  // ----- 공통 도우미 -----
  function kids(el, name) {
    var out = [];
    if (!el) return out;
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c);
    return out;
  }
  function kid(el, name) {
    if (!el) return null;
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c;
    return null;
  }
  // 'text:style-name'처럼 접두사를 붙여 찾고, 접두사가 다르게 적힌 파일을 위해 이름 끝으로도 찾는다.
  function attr(el, qname) {
    if (!el) return null;
    var v = el.getAttribute(qname);
    if (v !== null) return v;
    var local = qname.split(':').pop(), prefix = qname.split(':')[0];
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (a.localName === local && (a.prefix === prefix || !a.prefix)) return a.value;
    }
    return null;
  }
  function parseXml(text) {
    var d = new DOMParser().parseFromString(text, 'application/xml');
    return d.getElementsByTagName('parsererror').length ? null : d;
  }
  async function xmlOf(zip, path) {
    var f = zip.file(path);
    if (!f) return null;
    return parseXml(await f.async('string'));
  }
  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }

  // 길이('2.5cm', '0.5in', '12pt' …)를 CSS 픽셀로 바꾼다.
  var UNIT = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 };
  function px(v, fallback) {
    var m = /^\s*(-?[\d.]+)\s*(cm|mm|in|pt|pc|px)?\s*$/.exec(v || '');
    if (!m) return fallback === undefined ? null : fallback;
    return parseFloat(m[1]) * (UNIT[m[2] || 'px'] || 1);
  }
  function mimeOf(name) {
    var ext = (name.split('.').pop() || '').toLowerCase();
    return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }[ext] || null;
  }
  function safeColor(v) { return /^#[0-9a-f]{3,8}$/i.test(v || '') ? v : null; }

  // ----- 스타일: styles.xml과 content.xml의 style:style을 이름으로 모으고 parent-style-name을 따라 합친다 -----
  function Styles() { this.map = {}; this.defaults = {}; this.lists = {}; }
  Styles.prototype.read = function (doc) {
    if (!doc) return;
    var all = doc.getElementsByTagName('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i], ln = el.localName;
      if (ln === 'style' && attr(el, 'style:name')) {
        this.map[attr(el, 'style:family') + ':' + attr(el, 'style:name')] = el;
      } else if (ln === 'default-style') {
        this.defaults[attr(el, 'style:family')] = el;
      } else if (ln === 'list-style' && attr(el, 'style:name')) {
        this.lists[attr(el, 'style:name')] = el;
      }
    }
  };
  // family의 name 스타일에서 what(text-properties 등)을 기본 → 구체 순서로 모아 하나로 합친다.
  Styles.prototype.props = function (family, name, what) {
    var chain = [], seen = {}, el = this.map[family + ':' + name];
    while (el && !seen[attr(el, 'style:name')]) {
      seen[attr(el, 'style:name')] = true;
      chain.unshift(el);
      var parent = attr(el, 'style:parent-style-name');
      el = parent ? this.map[family + ':' + parent] : null;
    }
    if (this.defaults[family]) chain.unshift(this.defaults[family]);
    var out = {};
    chain.forEach(function (s) {
      var p = kid(s, what);
      if (!p) return;
      for (var i = 0; i < p.attributes.length; i++) out[p.attributes[i].localName] = p.attributes[i].value;
    });
    return out;
  };
  Styles.prototype.displayName = function (family, name) {
    var el = this.map[family + ':' + name];
    return el ? (attr(el, 'style:display-name') || name) : '';
  };

  // 글자 모양을 span에 옮긴다. base: 문서 바탕 글자 크기(pt). 크기는 바탕에 대한 비율(em)로 적어 가−/가+와 함께 움직인다.
  function applyText(span, t, base, absolute) {
    if (t['font-weight'] && /^(bold|[6-9]00)$/.test(t['font-weight'])) span.style.fontWeight = '700';
    if (t['font-style'] === 'italic' || t['font-style'] === 'oblique') span.style.fontStyle = 'italic';
    var deco = [];
    if (t['text-underline-style'] && t['text-underline-style'] !== 'none') deco.push('underline');
    if (t['text-line-through-style'] && t['text-line-through-style'] !== 'none') deco.push('line-through');
    if (deco.length) span.style.textDecoration = deco.join(' ');
    var col = safeColor(t['color']);
    if (col && col.toLowerCase() !== '#000000') { span.style.color = col; span.classList.add('colored'); }
    var bg = safeColor(t['background-color']);
    if (bg && t['background-color'] !== 'transparent') { span.style.backgroundColor = bg; span.classList.add('shaded'); }
    if (t['text-position']) {
      if (/^(super|[1-9])/.test(t['text-position'])) span.style.verticalAlign = 'super';
      else if (/^(sub|-)/.test(t['text-position'])) span.style.verticalAlign = 'sub';
      if (span.style.verticalAlign) span.style.fontSize = '.75em';
    }
    var fs = t['font-size'];
    if (fs && !span.style.fontSize) {
      if (/%$/.test(fs)) {
        var pc = parseFloat(fs) / 100;
        if (pc > 0 && Math.abs(pc - 1) > 0.05) span.style.fontSize = Math.max(0.6, Math.min(3, pc)).toFixed(2) + 'em';
      } else {
        var pt = px(fs) / UNIT.pt;
        if (pt > 0) {
          if (absolute) span.style.fontSize = pt.toFixed(1) + 'pt';
          else if (Math.abs(pt / base - 1) > 0.05) span.style.fontSize = Math.max(0.6, Math.min(3, pt / base)).toFixed(2) + 'em';
        }
      }
    }
  }
  function applyPara(el, p) {
    var al = p['text-align'];
    if (al === 'center') el.style.textAlign = 'center';
    else if (al === 'end' || al === 'right') el.style.textAlign = 'right';
    else if (al === 'justify') el.style.textAlign = 'justify';
  }

  // ----- 그리기(글 문서·슬라이드 공용) -----
  function Writer(zip, styles, opts) {
    this.zip = zip; this.styles = styles;
    this.absolute = !!opts.absolute;     // 슬라이드: 글자 크기를 pt로 그대로
    this.base = opts.base || 12;         // 바탕 글자 크기(pt)
    this.urls = []; this.pending = [];
    this.notes = [];                     // 각주·미주
  }

  Writer.prototype.image = function (href) {
    href = (href || '').replace(/^\.\//, '');
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.indexOf('..') >= 0) return null; // 바깥 주소·상위 경로는 읽지 않는다
    var f = this.zip.file(href), type = mimeOf(href);
    if (!f || !type) return null;
    var img = document.createElement('img');
    img.alt = '';
    this.pending.push({ img: img, file: f, type: type });
    return img;
  };
  Writer.prototype.loadImages = async function () {
    for (var i = 0; i < this.pending.length; i++) {
      var it = this.pending[i];
      try {
        var url = URL.createObjectURL(new Blob([await it.file.async('arraybuffer')], { type: it.type }));
        this.urls.push(url);
        it.img.src = url;
      } catch (e) { HanLimits.add('그림'); }
    }
    this.pending = [];
  };

  // 문단 안의 글(text:span·text:s·text:tab …)을 target에 옮긴다. blocks: 문단 뒤에 붙일 글상자·표.
  Writer.prototype.inline = function (target, node, blocks) {
    for (var n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { target.appendChild(document.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      var ln = n.localName;
      if (ln === 'span') {
        var span = document.createElement('span');
        var sn = attr(n, 'text:style-name');
        if (sn) applyText(span, this.styles.props('text', sn, 'text-properties'), this.base, this.absolute);
        target.appendChild(span);
        this.inline(span, n, blocks);
      } else if (ln === 's') {
        var c = Math.min(200, parseInt(attr(n, 'text:c'), 10) || 1);
        target.appendChild(document.createTextNode(new Array(c + 1).join(' ')));
      } else if (ln === 'tab') {
        target.appendChild(document.createTextNode('\t'));
      } else if (ln === 'line-break') {
        target.appendChild(document.createElement('br'));
      } else if (ln === 'a') {
        // 링크는 누르지 않아도 주소를 볼 수 있게만 한다(문서 속 주소로 바로 나가지 않는다).
        var a = document.createElement('span');
        a.className = 'link';
        var href = attr(n, 'xlink:href');
        if (href) a.title = href;
        target.appendChild(a);
        this.inline(a, n, blocks);
      } else if (ln === 'note') {
        var cit = kid(n, 'note-citation'), body = kid(n, 'note-body');
        var mark = (cit && cit.textContent) || String(this.notes.length + 1);
        var sup = document.createElement('sup');
        sup.className = 'note-ref';
        sup.textContent = mark;
        target.appendChild(sup);
        if (body) this.notes.push({ mark: mark, body: body, end: attr(n, 'text:note-class') === 'endnote' });
      } else if (ln === 'frame') {
        this.frame(target, n, blocks);
      } else if (ln === 'annotation' || ln === 'annotation-end' || ln === 'bookmark' || ln === 'bookmark-start' || ln === 'bookmark-end' ||
                 ln === 'soft-page-break' || ln === 'reference-mark' || ln === 'reference-mark-start' || ln === 'reference-mark-end' ||
                 ln === 'change' || ln === 'change-start' || ln === 'change-end' || ln === 'toc-mark' || ln === 'alphabetical-index-mark') {
        // 메모·책갈피·쪽 나눔 표시·변경 추적 표시는 본문에 나타나지 않는다
      } else if (ln === 'custom-shape' || ln === 'rect' || ln === 'ellipse' || ln === 'g') {
        var box = document.createElement('div');
        box.className = 'txbx';
        this.flow(box, n);
        if (box.childNodes.length) blocks.push(box);
      } else if (n.textContent) {
        // 쪽 번호·날짜·상호 참조 같은 필드는 저장된 글자 그대로
        target.appendChild(document.createTextNode(n.textContent));
      }
    }
  };

  // draw:frame: 그림·글상자·표·차트(OLE) 중 하나
  Writer.prototype.frame = function (target, fr, blocks) {
    var tb = kid(fr, 'text-box');
    if (tb) {
      var box = document.createElement('div');
      box.className = 'txbx';
      this.flow(box, tb);
      if (box.childNodes.length) blocks.push(box);
      return;
    }
    var obj = kid(fr, 'object') || kid(fr, 'object-ole');
    var im = kid(fr, 'image');
    if (obj) {
      // 차트·수식 같은 포함 개체는 저장된 대체 그림이 있으면 그것을 보여 준다.
      var repl = im && this.image(attr(im, 'xlink:href'));
      if (repl) target.appendChild(repl);
      else {
        var math = obj.getElementsByTagNameNS('*', 'math')[0];
        if (math && math.textContent.trim()) {
          var m = document.createElement('span');
          m.className = 'math';
          m.textContent = ' ' + math.textContent.trim() + ' ';
          target.appendChild(m);
          HanLimits.add('수식');
        } else HanLimits.add('차트·OLE 개체');
      }
      return;
    }
    if (im) {
      var img = this.image(attr(im, 'xlink:href'));
      if (img) {
        var w = px(attr(fr, 'svg:width'));
        if (w) img.style.width = Math.round(w) + 'px';
        target.appendChild(img);
      } else HanLimits.add('그림');
      return;
    }
    var tbl = kid(fr, 'table');
    if (tbl) blocks.push(this.table(tbl));
  };

  Writer.prototype.paragraph = function (parent, p, level) {
    var el = document.createElement(level ? 'h' + Math.max(1, Math.min(6, level)) : 'p');
    var sn = attr(p, 'text:style-name');
    if (sn) {
      applyPara(el, this.styles.props('paragraph', sn, 'paragraph-properties'));
      var tp = this.styles.props('paragraph', sn, 'text-properties');
      // 제목은 h1~h6 크기를 쓰고, 보통 문단만 문단 스타일의 글자 모양을 따른다.
      if (level) { delete tp['font-size']; }
      if (Object.keys(tp).length) {
        var wrap = document.createElement('span');
        applyText(wrap, tp, this.base, this.absolute);
        if (wrap.getAttribute('style')) { el.appendChild(wrap); parent.appendChild(el); this.finish(wrap, el, p, parent); return el; }
      }
    }
    parent.appendChild(el);
    this.finish(el, el, p, parent);
    return el;
  };
  Writer.prototype.finish = function (target, el, p, parent) {
    var blocks = [];
    this.inline(target, p, blocks);
    if (!el.textContent.trim() && !el.querySelector('img,br')) el.classList.add('empty');
    for (var i = 0; i < blocks.length; i++) parent.appendChild(blocks[i]);
  };

  // text:list → ul/ol. 번호 모양은 목록 스타일(text:list-style)의 단계별 정의를 따른다.
  Writer.prototype.list = function (parent, list, styleName, depth) {
    styleName = attr(list, 'text:style-name') || styleName;
    var ls = styleName && this.styles.lists[styleName], lvl = null;
    if (ls) {
      kids(ls).forEach(function (l) { if ((parseInt(attr(l, 'text:level'), 10) || 1) === depth + 1) lvl = l; });
    }
    var numbered = !!lvl && lvl.localName === 'list-level-style-number' && (attr(lvl, 'style:num-format') || '') !== '';
    var el = document.createElement(numbered ? 'ol' : 'ul');
    el.className = 'odf-list';
    if (numbered) {
      var fmt = attr(lvl, 'style:num-format');
      var css = { 'a': 'lower-alpha', 'A': 'upper-alpha', 'i': 'lower-roman', 'I': 'upper-roman', '가': 'hangul', 'ㄱ': 'hangul-consonant', '①': 'decimal' }[fmt];
      if (css) el.style.listStyleType = css;
      var start = parseInt(attr(lvl, 'text:start-value'), 10);
      if (start > 1) el.start = start;
    } else if (lvl && lvl.localName === 'list-level-style-none') el.style.listStyleType = 'none';
    parent.appendChild(el);
    var items = kids(list).filter(function (c) { return c.localName === 'list-item' || c.localName === 'list-header'; });
    for (var i = 0; i < items.length; i++) {
      var li = document.createElement('li');
      if (items[i].localName === 'list-header') li.style.listStyleType = 'none';
      var sv = parseInt(attr(items[i], 'text:start-value'), 10);
      if (numbered && sv > 0) li.value = sv;
      el.appendChild(li);
      this.flow(li, items[i], styleName, depth + 1);
    }
  };

  // 표: 병합(number-columns/rows-spanned)과 가려진 칸(covered-table-cell), 반복(…-repeated)을 따른다.
  Writer.prototype.table = function (tbl) {
    var wrap = document.createElement('div');
    wrap.className = 'tbl-wrap';
    var table = document.createElement('table');
    wrap.appendChild(table);
    var rows = [];
    (function collect(el) {
      kids(el).forEach(function (c) {
        if (c.localName === 'table-row') rows.push(c);
        else if (c.localName === 'table-header-rows' || c.localName === 'table-rows' || c.localName === 'table-row-group') collect(c);
      });
    })(tbl);
    var made = 0;
    for (var r = 0; r < rows.length && made < 5000; r++) {
      var rep = Math.max(1, Math.min(parseInt(attr(rows[r], 'table:number-rows-repeated'), 10) || 1, 200));
      var cells = kids(rows[r]).filter(function (c) { return c.localName === 'table-cell' || c.localName === 'covered-table-cell'; });
      // 끝에 붙은 빈 반복 행(스프레드시트식 채움)은 그리지 않는다
      if (rep > 1 && !rows[r].textContent.trim()) continue;
      for (var k = 0; k < rep; k++, made++) {
        var tr = document.createElement('tr');
        for (var c = 0; c < cells.length; c++) {
          var cell = cells[c];
          if (cell.localName === 'covered-table-cell') continue;
          var crep = Math.max(1, Math.min(parseInt(attr(cell, 'table:number-columns-repeated'), 10) || 1, 64));
          if (crep > 1 && !cell.textContent.trim() && c === cells.length - 1) crep = 1;
          for (var q = 0; q < crep; q++) {
            var td = document.createElement('td');
            var cs = parseInt(attr(cell, 'table:number-columns-spanned'), 10) || 1;
            var rs = parseInt(attr(cell, 'table:number-rows-spanned'), 10) || 1;
            if (cs > 1) td.colSpan = Math.min(cs, 1000);
            if (rs > 1) td.rowSpan = Math.min(rs, 1000);
            var sn = attr(cell, 'table:style-name');
            if (sn) {
              var cp = this.styles.props('table-cell', sn, 'table-cell-properties');
              var bg = safeColor(cp['background-color']);
              if (bg && bg.toLowerCase() !== '#ffffff') { td.style.backgroundColor = bg; td.classList.add('shaded'); }
            }
            this.flow(td, cell);
            tr.appendChild(td);
          }
        }
        table.appendChild(tr);
      }
    }
    return wrap;
  };

  // 문단·제목·목록·표·구역을 차례로 그린다.
  Writer.prototype.block = function (parent, el, listStyle, depth) {
    var ln = el.localName;
    if (ln === 'p') this.paragraph(parent, el, 0);
    else if (ln === 'h') this.paragraph(parent, el, parseInt(attr(el, 'text:outline-level'), 10) || 1);
    else if (ln === 'list') this.list(parent, el, listStyle, depth || 0);
    else if (ln === 'table') parent.appendChild(this.table(el));
    else if (ln === 'section' || ln === 'index-body' || ln === 'deletion') {
      if (ln !== 'deletion') this.flow(parent, el, listStyle, depth);
    } else if (ln === 'table-of-content' || ln === 'illustration-index' || ln === 'table-index' || ln === 'object-index' ||
               ln === 'user-index' || ln === 'alphabetical-index' || ln === 'bibliography') {
      this.flow(parent, kid(el, 'index-body'));
    } else if (ln === 'frame' || ln === 'custom-shape' || ln === 'rect' || ln === 'ellipse' || ln === 'g') {
      var blocks = [], holder = document.createElement('p');
      if (ln === 'frame') this.frame(holder, el, blocks);
      else {
        var box = document.createElement('div');
        box.className = 'txbx';
        this.flow(box, el);
        if (box.childNodes.length) blocks.push(box);
      }
      if (holder.childNodes.length) parent.appendChild(holder);
      for (var i = 0; i < blocks.length; i++) parent.appendChild(blocks[i]);
    }
    // sequence-decls·tracked-changes·forms·variable-decls 같은 선언부는 그리지 않는다
  };
  Writer.prototype.flow = function (parent, node, listStyle, depth) {
    if (!node) return;
    for (var c = node.firstElementChild; c; c = c.nextElementSibling) this.block(parent, c, listStyle, depth);
  };
  // 문서 끝에 각주·미주를 모아 붙인다.
  Writer.prototype.appendNotes = function (root) {
    if (!this.notes.length) return;
    var box = document.createElement('div');
    box.className = 'odf-notes';
    var hr = document.createElement('hr'); hr.className = 'page-mark';
    box.appendChild(hr);
    for (var i = 0; i < this.notes.length; i++) {
      var n = this.notes[i], row = document.createElement('div');
      row.className = 'odf-note';
      var mark = document.createElement('sup');
      mark.textContent = n.mark;
      row.appendChild(mark);
      this.flow(row, n.body);
      box.appendChild(row);
    }
    root.appendChild(box);
    this.notes = [];
  };

  function baseSize(styles) {
    var t = styles.props('paragraph', 'Standard', 'text-properties');
    var pt = px(t['font-size']);
    return pt ? pt / UNIT.pt : 12;
  }

  // ===== ODT =====
  async function renderOdt(container, zip, ctx) {
    var styles = new Styles();
    styles.read(await xmlOf(zip, 'styles.xml'));
    var content = await xmlOf(zip, 'content.xml');
    if (!content) throw new Error('ODT 문서의 본문(content.xml)을 읽지 못했습니다.');
    styles.read(content);
    // office:body > office:text
    var body = kid(kid(content.documentElement, 'body'), 'text');
    if (!body) throw new Error('ODT 문서의 본문을 찾지 못했습니다.');

    var root = document.createElement('div');
    root.className = 'doc-docx doc-odt';
    container.appendChild(root);
    var wr = new Writer(zip, styles, { base: baseSize(styles) });

    var items = kids(body);
    for (var k = 0; k < items.length; k += BATCH) {
      if (ctx.cancelled()) break;
      var frag = document.createDocumentFragment();
      for (var j = k; j < Math.min(k + BATCH, items.length); j++) wr.block(frag, items[j]);
      root.appendChild(frag);
      await wr.loadImages();
      if (items.length > BATCH) {
        ctx.status('불러오는 중… ' + Math.round(Math.min(k + BATCH, items.length) / items.length * 100) + '%');
        await tick();
      }
    }
    wr.appendNotes(root);
    await wr.loadImages();
    ctx.status(null);
    return {
      zoomable: false,
      dispose: function () { wr.urls.forEach(function (u) { URL.revokeObjectURL(u); }); }
    };
  }

  // ===== ODP =====
  // draw:transform="rotate (0.52) translate (2cm 3cm)" → 회전(라디안, 반시계)과 위치
  function transformOf(v) {
    var out = { rot: 0, x: null, y: null };
    if (!v) return out;
    var r = /rotate\s*\(\s*(-?[\d.e-]+)\s*\)/.exec(v);
    if (r) out.rot = parseFloat(r[1]) || 0;
    var t = /translate\s*\(\s*([^\s,)]+)[\s,]+([^\s)]+)\s*\)/.exec(v);
    if (t) { out.x = px(t[1]); out.y = px(t[2]); }
    return out;
  }

  // 슬라이드 크기: 첫 슬라이드의 마스터 쪽(style:master-page) → 쪽 배치(style:page-layout)를 따라간다.
  // 첫 page-layout은 유인물·노트용일 수 있어 그대로 쓰지 않는다.
  function pageSize(stylesDoc, firstPage) {
    var size = { w: 28 * UNIT.cm, h: 15.75 * UNIT.cm };
    if (!stylesDoc) return size;
    var layouts = {}, masters = {}, all = stylesDoc.getElementsByTagName('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.localName === 'page-layout') layouts[attr(el, 'style:name')] = el;
      else if (el.localName === 'master-page') masters[attr(el, 'style:name')] = el;
    }
    var mp = masters[attr(firstPage, 'draw:master-page-name')] || masters[Object.keys(masters)[0]];
    var pl = mp && layouts[attr(mp, 'style:page-layout-name')];
    var p = kid(pl, 'page-layout-properties');
    var w = px(attr(p, 'fo:page-width')), h = px(attr(p, 'fo:page-height'));
    return w && h ? { w: w, h: h } : size;
  }

  function fillOf(styles, family, name) {
    if (!name) return null;
    var g = styles.props(family, name, family === 'drawing-page' ? 'drawing-page-properties' : 'graphic-properties');
    if (g['fill'] === 'solid') return safeColor(g['fill-color']);
    return null;
  }
  function strokeOf(styles, name) {
    if (!name) return null;
    var g = styles.props('graphic', name, 'graphic-properties');
    if (!g['stroke'] || g['stroke'] === 'none') return null;
    return { color: safeColor(g['stroke-color']) || '#000', width: Math.max(1, px(g['stroke-width'], 1)) };
  }

  async function renderOdp(container, zip, ctx) {
    var stylesDoc = await xmlOf(zip, 'styles.xml');
    var styles = new Styles();
    styles.read(stylesDoc);
    var content = await xmlOf(zip, 'content.xml');
    if (!content) throw new Error('ODP 문서의 본문(content.xml)을 읽지 못했습니다.');
    styles.read(content);
    var pres = kid(kid(content.documentElement, 'body'), 'presentation');
    var pages = kids(pres, 'page');
    if (!pages.length) throw new Error('슬라이드가 없는 파일입니다.');
    var size = pageSize(stylesDoc, pages[0]);

    var root = document.createElement('div');
    root.className = 'doc-pptx doc-odp';
    container.appendChild(root);
    var frames = [], zoom = 1, writers = [];

    function fit() {
      var avail = Math.max(200, root.clientWidth - 16);
      var s = Math.min(avail / size.w, 4) * zoom;
      frames.forEach(function (f) {
        f.frame.style.width = (size.w * s) + 'px';
        f.frame.style.height = (size.h * s) + 'px';
        if (f.slide) f.slide.style.transform = 'scale(' + s + ')';
      });
    }

    function shape(slide, wr, el) {
      var ln = el.localName;
      if (ln === 'g') { kids(el).forEach(function (c) { shape(slide, wr, c); }); return; }
      if (ln === 'notes' || ln === 'forms' || ln === 'animations' || ln === 'par' || ln === 'seq') return;
      if (ln === 'line' || ln === 'connector') {
        var x1 = px(attr(el, 'svg:x1'), 0), y1 = px(attr(el, 'svg:y1'), 0), x2 = px(attr(el, 'svg:x2'), 0), y2 = px(attr(el, 'svg:y2'), 0);
        var st = strokeOf(wr.styles, attr(el, 'draw:style-name')) || { color: '#000', width: 1 };
        var svgNS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('class', 'ln');
        svg.style.cssText = 'position:absolute;left:0;top:0;width:' + size.w + 'px;height:' + size.h + 'px;overflow:visible';
        var l = document.createElementNS(svgNS, 'line');
        l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
        l.setAttribute('stroke', st.color); l.setAttribute('stroke-width', st.width);
        svg.appendChild(l);
        slide.appendChild(svg);
        return;
      }
      if (['frame', 'custom-shape', 'rect', 'ellipse', 'polygon', 'polyline', 'path', 'caption', 'measure', 'circle'].indexOf(ln) < 0) return;
      var tf = transformOf(attr(el, 'draw:transform'));
      var x = px(attr(el, 'svg:x'), tf.x || 0), y = px(attr(el, 'svg:y'), tf.y || 0);
      var w = px(attr(el, 'svg:width'), 0), h = px(attr(el, 'svg:height'), 0);
      if (tf.x !== null && attr(el, 'svg:x') === null) { x = tf.x; y = tf.y; }
      var box = document.createElement('div');
      box.className = 'sh';
      box.style.left = x + 'px'; box.style.top = y + 'px';
      box.style.width = w + 'px'; box.style.height = h + 'px';
      if (tf.rot) { box.style.transformOrigin = '0 0'; box.style.transform = 'rotate(' + (-tf.rot) + 'rad)'; }
      var gs = attr(el, 'draw:style-name') || attr(el, 'presentation:style-name');
      var family = attr(el, 'draw:style-name') ? 'graphic' : 'presentation';
      if (ln !== 'frame') {
        var fill = fillOf(wr.styles, family, gs);
        if (fill) box.style.background = fill;
        var st2 = strokeOf(wr.styles, attr(el, 'draw:style-name'));
        if (st2) box.style.border = st2.width + 'px solid ' + st2.color;
        if (ln === 'ellipse' || ln === 'circle' || (ln === 'custom-shape' && /ellipse/.test(attr(kid(el, 'enhanced-geometry'), 'draw:type') || ''))) box.style.borderRadius = '50%';
      }
      slide.appendChild(box);

      var im = ln === 'frame' && kid(el, 'image');
      var tb = ln === 'frame' ? kid(el, 'text-box') : el;
      var tbl = ln === 'frame' && kid(el, 'table');
      var obj = ln === 'frame' && (kid(el, 'object') || kid(el, 'object-ole'));
      if (obj) {
        var repl = im && wr.image(attr(im, 'xlink:href'));
        if (repl) { box.classList.add('pic'); box.appendChild(repl); }
        else { box.classList.add('missing'); box.textContent = '차트'; HanLimits.add('차트·OLE 개체'); }
        return;
      }
      if (tbl) {
        var t = wr.table(tbl);
        t.firstChild.className = 'tbl';
        box.appendChild(t.firstChild);
        return;
      }
      if (im && !kid(el, 'text-box')) {
        var img = wr.image(attr(im, 'xlink:href'));
        if (img) { box.classList.add('pic'); box.appendChild(img); }
        else { box.classList.add('missing'); box.textContent = '그림'; HanLimits.add('그림'); }
        return;
      }
      if (tb && tb.firstElementChild) {
        var tx = document.createElement('div');
        tx.className = 'tx';
        var g = gs ? wr.styles.props(family, gs, 'graphic-properties') : {};
        var va = g['textarea-vertical-align'];
        tx.style.justifyContent = va === 'middle' ? 'center' : va === 'bottom' ? 'flex-end' : 'flex-start';
        var pad = px(g['padding-left'], 0.25 * UNIT.cm);
        tx.style.padding = Math.max(0, pad) + 'px';
        // 도형·자리표시자 스타일에 적힌 글자 모양(크기 등)을 바탕으로 깐다.
        var tp = gs ? wr.styles.props(family, gs, 'text-properties') : {};
        var inner = document.createElement('div');
        applyText(inner, tp, 18, true);
        if (!inner.style.fontSize) inner.style.fontSize = '18pt';
        tx.appendChild(inner);
        var pp = gs ? wr.styles.props(family, gs, 'paragraph-properties') : {};
        applyPara(inner, pp);
        wr.flow(inner, tb);
        if (ln !== 'frame' && !inner.style.textAlign) inner.style.textAlign = 'center';
        box.appendChild(tx);
      }
    }

    for (var i = 0; i < pages.length; i++) {
      if (ctx.cancelled()) break;
      ctx.status('슬라이드 ' + (i + 1) + ' / ' + pages.length);
      var frame = document.createElement('div');
      frame.className = 'slide-frame';
      var no = document.createElement('div');
      no.className = 'slide-no';
      no.textContent = (i + 1) + ' / ' + pages.length;
      var f = { frame: frame, slide: null };
      try {
        var slide = document.createElement('div');
        slide.className = 'slide';
        slide.style.width = size.w + 'px';
        slide.style.height = size.h + 'px';
        var bg = fillOf(styles, 'drawing-page', attr(pages[i], 'draw:style-name'));
        slide.style.background = bg || '#fff';
        var wr = new Writer(zip, styles, { absolute: true, base: 18 });
        writers.push(wr);
        kids(pages[i]).forEach(function (c) { shape(slide, wr, c); });
        await wr.loadImages();
        f.slide = slide;
        frame.appendChild(slide);
      } catch (e) {
        console.error(e);
        frame.classList.add('broken');
        frame.textContent = (i + 1) + '번 슬라이드를 표시하지 못했습니다.';
        HanLimits.add('슬라이드');
      }
      root.appendChild(frame);
      root.appendChild(no);
      if (f.slide) HanTextZoom.fix(f.slide);
      frames.push(f);
      if (i === 0) fit();
      await tick();
    }
    fit();
    ctx.status(null);

    var timer = null;
    function onResize() { clearTimeout(timer); timer = setTimeout(fit, 150); }
    window.addEventListener('resize', onResize);
    return {
      zoomable: true,
      setZoom: function (z) { zoom = z; fit(); },
      dispose: function () {
        window.removeEventListener('resize', onResize);
        writers.forEach(function (w) { w.urls.forEach(function (u) { URL.revokeObjectURL(u); }); });
      }
    };
  }

  window.HanOdt = { render: renderOdt };
  window.HanOdp = { render: renderOdp };
})();
