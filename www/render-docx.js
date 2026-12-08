// 워드(DOCX): word/document.xml을 읽어 화면 폭에 맞게 문단·표·그림을 다시 배치한다(HWPX와 같은 방식).
// 원본 쪽 모양 그대로가 아니라 휴대폰에서 읽기 좋게 흘려 넣는다. 글자 크기는 문서 기본 크기에 대한
// 비율(em)로 적어 가−/가+ 단추로 함께 커지고 작아진다.
(function () {
  var BATCH = 300;
  var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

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
  // w:val 같은 속성: 접두사가 붙어 있어도 이름 끝으로 찾는다.
  function val(el, name) {
    if (!el) return null;
    name = name || 'val';
    var v = el.getAttribute('w:' + name);
    if (v !== null) return v;
    for (var i = 0; i < el.attributes.length; i++) if (el.attributes[i].localName === name) return el.attributes[i].value;
    return null;
  }
  function onOff(el) {
    if (!el) return null;
    var v = val(el);
    return !(v === '0' || v === 'false' || v === 'off');
  }
  function parseXml(text) {
    var d = new DOMParser().parseFromString(text, 'application/xml');
    return d.getElementsByTagName('parsererror').length ? null : d;
  }
  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }

  var HIGHLIGHT = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000',
    darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
    darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000' };

  // ----- 스타일(styles.xml): 문단 스타일의 글자·문단 모양을 basedOn을 따라 모은다 -----
  function Styles(doc) {
    this.map = {};
    this.defR = null; this.defP = null; this.defaultPara = null;
    if (!doc) return;
    var root = doc.documentElement;
    var dd = kid(root, 'docDefaults');
    this.defR = dd && kid(kid(dd, 'rPrDefault'), 'rPr');
    this.defP = dd && kid(kid(dd, 'pPrDefault'), 'pPr');
    var self = this;
    kids(root, 'style').forEach(function (s) {
      var id = val(s, 'styleId');
      var nameEl = kid(s, 'name');
      self.map[id] = { type: val(s, 'type'), based: val(kid(s, 'basedOn')), pPr: kid(s, 'pPr'), rPr: kid(s, 'rPr'), name: nameEl ? val(nameEl) : '' };
      if (val(s, 'type') === 'paragraph' && (val(s, 'default') === '1' || val(s, 'default') === 'true')) self.defaultPara = id;
    });
  }
  // 바깥(기본) → 안쪽(구체) 순서의 목록
  Styles.prototype.chain = function (id, what) {
    var out = [], seen = {};
    while (id && this.map[id] && !seen[id]) {
      seen[id] = true;
      var s = this.map[id];
      if (s[what]) out.unshift(s[what]);
      id = s.based;
    }
    return out;
  };
  Styles.prototype.name = function (id) { return (this.map[id] && this.map[id].name) || ''; };

  function last(list, name) {
    for (var i = list.length - 1; i >= 0; i--) {
      var c = kid(list[i], name);
      if (c) return c;
    }
    return null;
  }

  // ----- 번호 매기기(numbering.xml) -----
  function Numbering(doc) {
    this.nums = {}; this.abs = {}; this.counters = {};
    if (!doc) return;
    var self = this;
    kids(doc.documentElement, 'abstractNum').forEach(function (a) {
      var lv = {};
      kids(a, 'lvl').forEach(function (l) {
        lv[val(l, 'ilvl')] = { fmt: val(kid(l, 'numFmt')) || 'decimal', text: val(kid(l, 'lvlText')) || '', start: Number(val(kid(l, 'start')) || 1) };
      });
      self.abs[val(a, 'abstractNumId')] = lv;
    });
    kids(doc.documentElement, 'num').forEach(function (n) {
      self.nums[val(n, 'numId')] = val(kid(n, 'abstractNumId'));
    });
  }
  function fmtNum(n, fmt) {
    if (fmt === 'lowerLetter') return String.fromCharCode(96 + ((n - 1) % 26) + 1);
    if (fmt === 'upperLetter') return String.fromCharCode(64 + ((n - 1) % 26) + 1);
    if (fmt === 'lowerRoman' || fmt === 'upperRoman') {
      var r = '', v = n, t = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
      t.forEach(function (p) { while (v >= p[0]) { r += p[1]; v -= p[0]; } });
      return fmt === 'upperRoman' ? r.toUpperCase() : r;
    }
    if (fmt === 'decimalEnclosedCircle' || fmt === 'decimalEnclosedCircleChinese') return n <= 20 ? String.fromCharCode(0x2460 + n - 1) : String(n);
    if (fmt === 'ganada') return '가나다라마바사아자차카타파하'.charAt((n - 1) % 14);
    if (fmt === 'chosung') return 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'.charAt((n - 1) % 14);
    return String(n);
  }
  Numbering.prototype.label = function (numId, ilvl) {
    var absId = this.nums[numId], lv = absId !== undefined && this.abs[absId];
    if (!lv || !lv[ilvl]) return null;
    var L = lv[ilvl];
    if (L.fmt === 'none') return '';
    if (L.fmt === 'bullet') {
      var ch = L.text || '•';
      // 기호 글꼴(Symbol·Wingdings)의 사설 영역 글자는 보통 글머리표로 바꾼다
      return /[-]/.test(ch) || !ch.trim() ? '•' : ch;
    }
    var key = numId, cnt = this.counters[key] || (this.counters[key] = {});
    cnt[ilvl] = (cnt[ilvl] === undefined ? L.start - 1 : cnt[ilvl]) + 1;
    for (var k in cnt) if (Number(k) > Number(ilvl)) delete cnt[k];
    return L.text.replace(/%(\d)/g, function (m, d) {
      var li = String(Number(d) - 1), l = lv[li];
      var v = cnt[li] === undefined ? (l ? l.start : 1) : cnt[li];
      return fmtNum(v, l ? l.fmt : 'decimal');
    });
  };

  // ----- 그리기 -----
  function Renderer(zip, rels, styles, numbering, urls) {
    this.zip = zip; this.rels = rels; this.styles = styles; this.numbering = numbering; this.urls = urls;
    this.pendingImages = [];
    var sz = this.styles.defR && kid(this.styles.defR, 'sz');
    this.baseHalfPt = sz ? Number(val(sz)) || 20 : 20; // 문서 기본 글자 크기(반 포인트)
  }

  Renderer.prototype.runStyle = function (span, rPrs) {
    var sz = last(rPrs, 'sz');
    if (sz) {
      var r = Number(val(sz)) / this.baseHalfPt;
      if (isFinite(r) && r > 0 && Math.abs(r - 1) > 0.01) span.style.fontSize = Math.max(0.5, Math.min(r, 4)).toFixed(3) + 'em';
    }
    if (onOff(last(rPrs, 'b'))) span.style.fontWeight = '700';
    if (onOff(last(rPrs, 'i'))) span.style.fontStyle = 'italic';
    var deco = [];
    var u = last(rPrs, 'u');
    if (u && val(u) && val(u) !== 'none') deco.push('underline');
    if (onOff(last(rPrs, 'strike')) || onOff(last(rPrs, 'dstrike'))) deco.push('line-through');
    if (deco.length) span.style.textDecoration = deco.join(' ');
    var va = last(rPrs, 'vertAlign');
    if (va && val(va) === 'superscript') { span.style.verticalAlign = 'super'; span.style.fontSize = '.75em'; }
    if (va && val(va) === 'subscript') { span.style.verticalAlign = 'sub'; span.style.fontSize = '.75em'; }
    var col = last(rPrs, 'color');
    // 검정·자동 색은 그대로 두어 다크 모드에서 글자가 보이게 한다
    if (col && val(col) && val(col) !== 'auto' && !/^0{6}$|^1{6}$|^2{6}$/i.test(val(col))) span.classList.add('colored'), span.style.color = '#' + val(col);
    var hl = last(rPrs, 'highlight');
    if (hl && HIGHLIGHT[val(hl)]) { span.style.backgroundColor = HIGHLIGHT[val(hl)]; span.style.color = '#000'; }
    var shd = last(rPrs, 'shd');
    var fill = shd && val(shd, 'fill');
    if (fill && fill !== 'auto' && !/^f{6}$/i.test(fill)) { span.style.backgroundColor = '#' + fill; span.style.color = span.style.color || '#000'; }
    if (onOff(last(rPrs, 'caps'))) span.style.textTransform = 'uppercase';
    if (onOff(last(rPrs, 'vanish'))) span.style.display = 'none';
  };

  Renderer.prototype.renderRun = function (parent, r, pStyleRPrs) {
    var rPr = kid(r, 'rPr');
    var rStyle = rPr && kid(rPr, 'rStyle');
    var rPrs = [this.styles.defR].filter(Boolean).concat(pStyleRPrs, rStyle ? this.styles.chain(val(rStyle), 'rPr') : [], rPr ? [rPr] : []);
    var span = null, self = this;
    function ensure() {
      if (!span) { span = document.createElement('span'); self.runStyle(span, rPrs); parent.appendChild(span); }
      return span;
    }
    for (var c = r.firstElementChild; c; c = c.nextElementSibling) {
      switch (c.localName) {
        case 't': case 'delText': if (c.localName === 't') ensure().appendChild(document.createTextNode(c.textContent)); break;
        case 'tab': case 'ptab': ensure().appendChild(document.createTextNode('\t')); break;
        case 'br': case 'cr':
          if (val(c, 'type') === 'page') { parent.appendChild(Object.assign(document.createElement('span'), { className: 'page-mark' })); }
          else ensure().appendChild(document.createElement('br'));
          break;
        case 'noBreakHyphen': ensure().appendChild(document.createTextNode('-')); break;
        case 'sym': {
          var ch = val(c, 'char');
          ensure().appendChild(document.createTextNode(ch && /^F0/i.test(ch) ? '•' : ch ? String.fromCharCode(parseInt(ch, 16)) : ''));
          break;
        }
        case 'drawing': case 'pict': case 'object': this.renderImages(parent, c); break;
        case 'AlternateContent': {
          var alt = kid(c, 'Choice') || kid(c, 'Fallback');
          if (alt) for (var d = alt.firstElementChild; d; d = d.nextElementSibling) if (d.localName === 'drawing' || d.localName === 'pict') this.renderImages(parent, d);
          break;
        }
      }
    }
  };

  // 그림(DrawingML의 a:blip, 옛 VML의 v:imagedata)과 글상자 안 글자
  Renderer.prototype.renderImages = function (parent, el) {
    var all = el.getElementsByTagName('*'), self = this, seenTxbx = false;
    for (var i = 0; i < all.length; i++) {
      var n = all[i], id = null;
      if (n.localName === 'blip') id = n.getAttributeNS(NS_R, 'embed') || n.getAttribute('r:embed');
      else if (n.localName === 'imagedata') id = n.getAttributeNS(NS_R, 'id') || n.getAttribute('r:id');
      else if (n.localName === 'txbxContent' && !seenTxbx) {
        seenTxbx = true;
        var box = document.createElement('div');
        box.className = 'txbx';
        kids(n).forEach(function (b) { self.renderBlock(box, b); });
        parent.appendChild(box);
        continue;
      }
      if (!id || !this.rels[id]) continue;
      var img = document.createElement('img');
      img.alt = '';
      var ext = kid(kid(el, 'inline') || kid(el, 'anchor'), 'extent');
      if (ext) {
        var w = Number(val(ext, 'cx') || ext.getAttribute('cx')) / 9525;
        if (w > 0) img.style.width = Math.round(w) + 'px';
      }
      this.pendingImages.push({ img: img, path: this.rels[id] });
      parent.appendChild(img);
      return; // 한 그림 개체에 한 장
    }
    if (seenTxbx) return;
    // 그림도 글상자도 없는 개체: 차트·스마트아트·OLE는 그리지 못하므로 표시 한계로 센다(선·도형 같은 장식은 세지 않음).
    for (var j = 0; j < all.length; j++) {
      var ln = all[j].localName;
      if (ln === 'chart') { HanLimits.add('차트'); return; }
      if (ln === 'relIds') { HanLimits.add('스마트아트'); return; }
      if (ln === 'OLEObject') { HanLimits.add('OLE 개체'); return; }
    }
  };

  Renderer.prototype.renderInline = function (parent, el, pStyleRPrs) {
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
      var n = c.localName;
      if (n === 'r') this.renderRun(parent, c, pStyleRPrs);
      else if (n === 'hyperlink' || n === 'ins' || n === 'smartTag' || n === 'fldSimple' || n === 'customXml' || n === 'bdo' || n === 'dir') this.renderInline(parent, c, pStyleRPrs);
      else if (n === 'sdt') this.renderInline(parent, kid(c, 'sdtContent') || c, pStyleRPrs);
      else if (n === 'oMath' || n === 'oMathPara') {
        var m = document.createElement('span');
        m.className = 'math';
        m.textContent = c.textContent;
        parent.appendChild(m);
        HanLimits.add('수식'); // 수식은 기호 배치 없이 글자만 이어 보여 준다
      }
    }
  };

  var JC = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' };

  Renderer.prototype.renderParagraph = function (parent, p) {
    var pPr = kid(p, 'pPr');
    var styleEl = pPr && kid(pPr, 'pStyle');
    var styleId = styleEl ? val(styleEl) : this.styles.defaultPara;
    var pPrs = [this.styles.defP].filter(Boolean).concat(this.styles.chain(styleId, 'pPr'), pPr ? [pPr] : []);
    var styleRPrs = this.styles.chain(styleId, 'rPr');
    var name = this.styles.name(styleId).toLowerCase();
    var head = /^heading (\d)/.exec(name) || (name === 'title' ? [0, '1'] : null);
    var el = document.createElement(head ? 'h' + Math.min(6, Number(head[1]) + 1) : 'p');
    var jc = last(pPrs, 'jc');
    if (jc && JC[val(jc)]) el.style.textAlign = JC[val(jc)];
    var ind = last(pPrs, 'ind');
    if (ind) {
      var left = Number(val(ind, 'left') || val(ind, 'start') || 0), hang = Number(val(ind, 'hanging') || 0), first = Number(val(ind, 'firstLine') || 0);
      // 1440 twip = 1인치. 화면이 좁으니 들여쓰기는 절반으로 줄여 em으로 옮긴다(1em ≈ 240 twip).
      if (left > 0) el.style.paddingLeft = Math.min(8, left / 480).toFixed(2) + 'em';
      if (hang) el.style.textIndent = (-Math.min(4, hang / 480)).toFixed(2) + 'em';
      else if (first) el.style.textIndent = Math.min(4, first / 480).toFixed(2) + 'em';
    }
    var shd = last(pPrs, 'shd');
    var fill = shd && val(shd, 'fill');
    if (fill && fill !== 'auto' && !/^f{6}$/i.test(fill)) { el.style.backgroundColor = '#' + fill; el.classList.add('shaded'); }

    // 번호·글머리표
    var numPr = last(pPrs, 'numPr');
    if (numPr) {
      var numId = val(kid(numPr, 'numId')), ilvl = val(kid(numPr, 'ilvl')) || '0';
      if (numId && numId !== '0') {
        var label = this.numbering.label(numId, ilvl);
        if (label) {
          var b = document.createElement('span');
          b.className = 'bu';
          b.textContent = label;
          el.appendChild(b);
          if (!ind) el.style.paddingLeft = (1.2 * (Number(ilvl) + 1)).toFixed(1) + 'em';
        }
      }
    }
    this.renderInline(el, p, styleRPrs);
    if (!el.textContent && !el.querySelector('img,.txbx')) el.classList.add('empty');
    parent.appendChild(el);
  };

  Renderer.prototype.renderTable = function (parent, tbl) {
    var wrap = document.createElement('div');
    wrap.className = 'tbl-wrap';
    var table = document.createElement('table');
    var rows = kids(tbl, 'tr');
    // 세로 병합(vMerge): 이어지는 칸을 위 칸의 rowSpan으로 합친다.
    var openCells = {}, self = this;
    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      var col = 0;
      var trPr = kid(row, 'trPr');
      var before = trPr && kid(trPr, 'gridBefore');
      if (before) col += Number(val(before)) || 0;
      kids(row, 'tc').concat([]).forEach(function (tc) {
        var tcPr = kid(tc, 'tcPr');
        var span = Number(val(kid(tcPr, 'gridSpan')) || 1);
        var vm = kid(tcPr, 'vMerge');
        if (vm && val(vm) !== 'restart') {
          var up = openCells[col];
          if (up) up.rowSpan += 1;
          col += span;
          return;
        }
        var td = document.createElement('td');
        if (span > 1) td.colSpan = span;
        var shd = kid(tcPr, 'shd');
        var fill = shd && val(shd, 'fill');
        if (fill && fill !== 'auto' && !/^f{6}$/i.test(fill)) { td.style.backgroundColor = '#' + fill; td.classList.add('shaded'); }
        var va = kid(tcPr, 'vAlign');
        if (va) td.style.verticalAlign = { center: 'middle', bottom: 'bottom' }[val(va)] || 'top';
        kids(tc).forEach(function (b) { self.renderBlock(td, b); });
        tr.appendChild(td);
        for (var k = 0; k < span; k++) delete openCells[col + k];
        if (vm) openCells[col] = td;
        col += span;
      });
      table.appendChild(tr);
    });
    wrap.appendChild(table);
    parent.appendChild(wrap);
  };

  Renderer.prototype.renderBlock = function (parent, el) {
    var n = el.localName;
    if (n === 'p') this.renderParagraph(parent, el);
    else if (n === 'tbl') this.renderTable(parent, el);
    else if (n === 'sdt') { var c = kid(el, 'sdtContent'); if (c) for (var x = c.firstElementChild; x; x = x.nextElementSibling) this.renderBlock(parent, x); }
    else if (n === 'customXml' || n === 'ins') for (var y = el.firstElementChild; y; y = y.nextElementSibling) this.renderBlock(parent, y);
    else if (n === 'AlternateContent') { var a = kid(el, 'Choice') || kid(el, 'Fallback'); if (a) for (var z = a.firstElementChild; z; z = z.nextElementSibling) this.renderBlock(parent, z); }
  };

  Renderer.prototype.loadImages = async function () {
    var list = this.pendingImages;
    this.pendingImages = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i], f = this.zip.file(item.path);
      if (!f) { HanLimits.add('그림'); continue; }
      var ext = item.path.split('.').pop().toLowerCase();
      var mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }[ext];
      if (!mime) { HanLimits.add('그림'); item.img.replaceWith(Object.assign(document.createElement('span'), { className: 'img-missing', textContent: '[그림]' })); continue; }
      var url = URL.createObjectURL(new Blob([await f.async('uint8array')], { type: mime }));
      this.urls.push(url);
      item.img.src = url;
    }
  };

  async function readRels(zip, path) {
    var f = zip.file(path), map = {};
    if (!f) return map;
    var d = parseXml(await f.async('string'));
    if (!d) return map;
    kids(d.documentElement, 'Relationship').forEach(function (r) {
      if (r.getAttribute('TargetMode') === 'External') return;
      var t = r.getAttribute('Target') || '';
      map[r.getAttribute('Id')] = t.charAt(0) === '/' ? t.slice(1) : 'word/' + t.replace(/^\.\//, '');
    });
    return map;
  }

  async function render(container, zip, ctx) {
    async function xml(p) { var f = zip.file(p); return f ? parseXml(await f.async('string')) : null; }
    // 본문 파일 위치는 _rels/.rels가 알려 준다(보통 word/document.xml)
    var mainPath = 'word/document.xml';
    var top = await xml('_rels/.rels');
    if (top) kids(top.documentElement, 'Relationship').forEach(function (r) {
      if (/officeDocument$/.test(r.getAttribute('Type') || '')) mainPath = (r.getAttribute('Target') || mainPath).replace(/^\//, '');
    });
    var doc = await xml(mainPath);
    if (!doc) throw new Error('워드 문서 본문을 읽지 못했습니다.');
    var body = kid(doc.documentElement, 'body');
    if (!body) throw new Error('워드 문서 본문이 비어 있습니다.');

    var rd = new Renderer(zip, await readRels(zip, mainPath.replace(/[^/]+$/, '_rels/$&.rels')),
      new Styles(await xml('word/styles.xml')), new Numbering(await xml('word/numbering.xml')), []);

    var root = document.createElement('div');
    root.className = 'doc-docx';
    container.appendChild(root);

    var blocks = kids(body).filter(function (b) { return b.localName !== 'sectPr'; });
    for (var k = 0; k < blocks.length; k += BATCH) {
      if (ctx.cancelled()) break;
      var frag = document.createDocumentFragment();
      for (var j = k; j < Math.min(k + BATCH, blocks.length); j++) {
        try { rd.renderBlock(frag, blocks[j]); } catch (e) { HanLimits.add('문단·표'); console.warn('문단 하나를 그리지 못함', e); }
      }
      root.appendChild(frag);
      await rd.loadImages();
      if (blocks.length > BATCH) {
        ctx.status('불러오는 중… ' + Math.round(Math.min(k + BATCH, blocks.length) / blocks.length * 100) + '%');
        await tick();
      }
    }
    ctx.status(null);
    return {
      zoomable: false,
      dispose: function () { rd.urls.forEach(function (u) { URL.revokeObjectURL(u); }); }
    };
  }

  window.HanDocx = { render: render };
})();
