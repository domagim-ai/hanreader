// 파워포인트(PPTX) 보기(보기 전용): 슬라이드 XML을 읽어 도형·글상자·그림·표를 제자리에 배치한다.
// 슬라이드 쪽은 화면 폭에 맞춰 줄인다. 애니메이션·차트·스마트아트·동영상은 표시하지 않는다.
(function () {
  var EMU_PX = 9525;            // 1px = 9525 EMU (96dpi)
  var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  // ----- XML 도우미(접두사와 상관없이 이름으로 찾는다) -----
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
  function path(el) {
    for (var i = 1; i < arguments.length && el; i++) el = kid(el, arguments[i]);
    return el || null;
  }
  function num(el, attr, def) {
    if (!el) return def;
    var v = el.getAttribute(attr);
    if (v === null || v === '') return def;
    var n = Number(v);
    return isFinite(n) ? n : def;
  }
  function rid(el, attr) {
    if (!el) return null;
    return el.getAttributeNS(NS_R, attr) || el.getAttribute('r:' + attr);
  }
  function parseXml(text) {
    var doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML 오류');
    return doc;
  }
  function dirOf(p) { return p.slice(0, p.lastIndexOf('/') + 1); }
  function resolvePath(base, target) {
    if (target.charAt(0) === '/') return target.slice(1);
    var parts = (dirOf(base) + target).split('/'), out = [];
    parts.forEach(function (s) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); });
    return out.join('/');
  }

  // ----- 색 -----
  function hexToRgb(h) {
    h = String(h || '000000').replace('#', '');
    if (h.length !== 6) h = '000000';
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), h = 0, s = 0, l = (mx + mn) / 2;
    if (mx !== mn) {
      var d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb(h, s, l) {
    function f(p, q, t) {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    if (!s) return [l * 255, l * 255, l * 255];
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
  }

  // ----- 문서 전체 정보(테마 색, 슬라이드 크기) -----
  function Deck(zip) {
    this.zip = zip;
    this.xmlCache = {};
    this.relCache = {};
    this.imgCache = {};
    this.urls = [];
  }
  Deck.prototype.xml = async function (p) {
    if (p in this.xmlCache) return this.xmlCache[p];
    var f = this.zip.file(p), doc = null;
    if (f) { try { doc = parseXml(await f.async('string')); } catch (e) { doc = null; } }
    this.xmlCache[p] = doc;
    return doc;
  };
  Deck.prototype.rels = async function (p) {
    if (p in this.relCache) return this.relCache[p];
    var relPath = dirOf(p) + '_rels/' + p.slice(p.lastIndexOf('/') + 1) + '.rels';
    var doc = await this.xml(relPath), map = {};
    if (doc) {
      kids(doc.documentElement, 'Relationship').forEach(function (r) {
        var mode = r.getAttribute('TargetMode');
        map[r.getAttribute('Id')] = {
          type: (r.getAttribute('Type') || '').split('/').pop(),
          target: mode === 'External' ? null : resolvePath(p, r.getAttribute('Target') || '')
        };
      });
    }
    this.relCache[p] = map;
    return map;
  };
  Deck.prototype.relOfType = async function (p, type) {
    var m = await this.rels(p);
    for (var k in m) if (m[k].type === type) return m[k].target;
    return null;
  };
  Deck.prototype.image = async function (p) {
    if (!p) return null;
    if (p in this.imgCache) return this.imgCache[p];
    var f = this.zip.file(p), url = null;
    if (f) {
      var ext = p.split('.').pop().toLowerCase();
      var mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' }[ext];
      if (mime) {
        url = URL.createObjectURL(new Blob([await f.async('uint8array')], { type: mime }));
        this.urls.push(url);
      }
    }
    this.imgCache[p] = url;
    return url;
  };

  // 한 슬라이드를 그릴 때 필요한 맥락: 테마 색, 색 매핑, 레이아웃·마스터
  function colorOf(el, ctx) {
    if (!el) return null;
    var base = null, c = null;
    for (var x = el.firstElementChild; x; x = x.nextElementSibling) {
      var n = x.localName;
      if (n === 'srgbClr') { c = x; base = hexToRgb(x.getAttribute('val')); break; }
      if (n === 'schemeClr') {
        c = x;
        var key = x.getAttribute('val');
        if (key === 'phClr' && ctx.phClr) { base = ctx.phClr.slice(); break; }
        key = ctx.clrMap[key] || key;
        base = hexToRgb(ctx.theme[key] || '000000');
        break;
      }
      if (n === 'sysClr') { c = x; base = hexToRgb(x.getAttribute('lastClr') || (x.getAttribute('val') === 'window' ? 'FFFFFF' : '000000')); break; }
      if (n === 'prstClr') {
        c = x;
        var named = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080' };
        base = hexToRgb(named[x.getAttribute('val')] || '000000');
        break;
      }
      if (n === 'scrgbClr') {
        c = x;
        base = [num(x, 'r', 0) / 1000 * 2.55, num(x, 'g', 0) / 1000 * 2.55, num(x, 'b', 0) / 1000 * 2.55];
        break;
      }
    }
    if (!base) return null;
    var alpha = 1, hsl = null;
    kids(c).forEach(function (m) {
      var v = num(m, 'val', 0) / 100000;
      switch (m.localName) {
        case 'alpha': alpha = v; break;
        case 'lumMod': hsl = hsl || rgbToHsl(base[0], base[1], base[2]); hsl[2] *= v; break;
        case 'lumOff': hsl = hsl || rgbToHsl(base[0], base[1], base[2]); hsl[2] += v; break;
        case 'satMod': hsl = hsl || rgbToHsl(base[0], base[1], base[2]); hsl[1] *= v; break;
        case 'tint':
          if (hsl) { base = hslToRgb(hsl[0], hsl[1], Math.min(1, Math.max(0, hsl[2]))); hsl = null; }
          base = base.map(function (ch) { return ch + (255 - ch) * (1 - v); });
          break;
        case 'shade':
          if (hsl) { base = hslToRgb(hsl[0], hsl[1], Math.min(1, Math.max(0, hsl[2]))); hsl = null; }
          base = base.map(function (ch) { return ch * v; });
          break;
      }
    });
    if (hsl) base = hslToRgb(hsl[0], Math.min(1, Math.max(0, hsl[1])), Math.min(1, Math.max(0, hsl[2])));
    var r = Math.round(base[0]), g = Math.round(base[1]), b = Math.round(base[2]);
    return alpha < 1 ? 'rgba(' + r + ',' + g + ',' + b + ',' + alpha.toFixed(3) + ')' : 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  // ----- 글상자 -----
  var ALIGN = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify' };
  var ANCHOR = { t: 'flex-start', ctr: 'center', b: 'flex-end' };

  // 단락 수준별 기본 글자 모양: 도형 자체 lstStyle → 레이아웃·마스터 자리표시자 → 마스터 txStyles
  function levelProps(list, lvl) {
    if (!list) return null;
    return kid(list, 'lvl' + (lvl + 1) + 'pPr');
  }
  function textStyle(stack, lvl, what) {
    // stack: 바깥(우선순위 낮음) → 안쪽(높음) 순서의 lstStyle 목록
    for (var i = stack.length - 1; i >= 0; i--) {
      var p = levelProps(stack[i], lvl);
      if (!p) continue;
      if (what === 'pPr') return p;
      var d = kid(p, 'defRPr');
      if (d) return d;
    }
    return null;
  }
  function pick(list, attr) {
    for (var i = list.length - 1; i >= 0; i--) {
      if (!list[i]) continue;
      var v = list[i].getAttribute(attr);
      if (v !== null && v !== '') return v;
    }
    return null;
  }
  function pickChild(list, name) {
    for (var i = list.length - 1; i >= 0; i--) {
      var c = list[i] && kid(list[i], name);
      if (c) return c;
    }
    return null;
  }

  function buildText(txBody, styles, ctx, inherited) {
    var bodyPr = kid(txBody, 'bodyPr');
    var bodyPrs = inherited.bodyPr.concat(bodyPr ? [bodyPr] : []);
    var box = document.createElement('div');
    box.className = 'tx';
    var anchor = pick(bodyPrs, 'anchor') || 't';
    box.style.justifyContent = ANCHOR[anchor] || 'flex-start';
    function inset(attr, def) { var v = pick(bodyPrs, attr); return (v === null ? def : Number(v)) / EMU_PX + 'px'; }
    box.style.paddingLeft = inset('lIns', 91440);
    box.style.paddingRight = inset('rIns', 91440);
    box.style.paddingTop = inset('tIns', 45720);
    box.style.paddingBottom = inset('bIns', 45720);
    if (pick(bodyPrs, 'wrap') === 'none') box.style.whiteSpace = 'pre';
    var vert = pick(bodyPrs, 'vert');
    if (vert === 'eaVert' || vert === 'vert' || vert === 'wordArtVert') box.style.writingMode = 'vertical-rl';
    var fontScale = 1, lnReduce = 0;
    var auto = pickChild(bodyPrs, 'normAutofit');
    if (auto) { fontScale = num(auto, 'fontScale', 100000) / 100000; lnReduce = num(auto, 'lnSpcReduction', 0) / 100000; }

    var stack = styles.concat(kid(txBody, 'lstStyle') ? [kid(txBody, 'lstStyle')] : []);
    var counters = {};
    kids(txBody, 'p').forEach(function (p) {
      var pPr = kid(p, 'pPr');
      var lvl = num(pPr, 'lvl', 0);
      var base = textStyle(stack, lvl, 'pPr');
      var pList = [base, pPr];
      var para = document.createElement('div');
      para.className = 'p';
      var algn = pick(pList, 'algn');
      if (algn) para.style.textAlign = ALIGN[algn] || 'left';
      var marL = Number(pick(pList, 'marL') || 0), indent = Number(pick(pList, 'indent') || 0);
      para.style.paddingLeft = (marL / EMU_PX) + 'px';
      para.style.textIndent = (indent / EMU_PX) + 'px';

      var defR = [textStyle(stack, lvl, 'rPr'), pPr && kid(pPr, 'defRPr')];
      var firstSize = null;
      function runStyle(span, rPr) {
        var list = defR.concat(rPr ? [rPr] : []);
        var sz = Number(pick(list, 'sz') || 1800) / 100 * fontScale;
        if (firstSize === null) firstSize = sz;
        span.style.fontSize = (sz * 96 / 72) + 'px';
        if (pick(list, 'b') === '1') span.style.fontWeight = '700';
        if (pick(list, 'i') === '1') span.style.fontStyle = 'italic';
        var u = pick(list, 'u'), strike = pick(list, 'strike');
        var deco = [];
        if (u && u !== 'none') deco.push('underline');
        if (strike && strike !== 'noStrike') deco.push('line-through');
        if (deco.length) span.style.textDecoration = deco.join(' ');
        var base = pick(list, 'baseline');
        if (base && Number(base) > 0) span.style.verticalAlign = 'super';
        else if (base && Number(base) < 0) span.style.verticalAlign = 'sub';
        var fill = pickChild(list, 'solidFill');
        var col = fill ? colorOf(fill, ctx) : null;
        span.style.color = col || ctx.textColor;
        var hl = pickChild(list, 'highlight');
        if (hl) span.style.backgroundColor = colorOf(hl, ctx);
        var cap = pick(list, 'cap');
        if (cap === 'all') span.style.textTransform = 'uppercase';
        return sz;
      }

      // 글머리표
      var bu = pickChild(pList, 'buChar'), auto2 = pickChild(pList, 'buAutoNum'), none = pickChild([pPr], 'buNone');
      var hasRuns = kids(p).some(function (c) { return c.localName === 'r' || c.localName === 'fld'; });
      if (hasRuns && !none && (bu || auto2)) {
        var b = document.createElement('span');
        b.className = 'bu';
        if (bu) b.textContent = bu.getAttribute('char') || '•';
        else {
          var key = lvl + ':' + (auto2.getAttribute('type') || '');
          counters[key] = (counters[key] || num(auto2, 'startAt', 1) - 1) + 1;
          var t = auto2.getAttribute('type') || 'arabicPeriod', n = counters[key];
          var mark = /alphaLc/.test(t) ? String.fromCharCode(96 + ((n - 1) % 26) + 1) : /alphaUc/.test(t) ? String.fromCharCode(64 + ((n - 1) % 26) + 1) : /circleNum/.test(t) ? String.fromCharCode(0x2460 + n - 1) : String(n);
          b.textContent = /ParenBoth/.test(t) ? '(' + mark + ')' : /ParenR/.test(t) ? mark + ')' : /Plain/.test(t) ? mark : mark + '.';
        }
        runStyle(b, null);
        var buClr = pickChild(pList, 'buClr');
        if (buClr) b.style.color = colorOf(buClr, ctx) || b.style.color;
        para.appendChild(b);
      } else if (!hasRuns) {
        counters = {};
      }

      kids(p).forEach(function (c) {
        if (c.localName === 'r' || c.localName === 'fld') {
          var s = document.createElement('span');
          runStyle(s, kid(c, 'rPr'));
          var t = kid(c, 't');
          s.textContent = t ? t.textContent : '';
          para.appendChild(s);
        } else if (c.localName === 'br') {
          para.appendChild(document.createElement('br'));
        }
      });
      if (!hasRuns) {
        // 빈 줄도 높이를 차지하게 한다
        var e = document.createElement('span');
        runStyle(e, kid(p, 'endParaRPr'));
        e.innerHTML = '&#8203;';
        para.appendChild(e);
      }
      // 줄 간격·단락 간격
      var lnSpc = pickChild(pList, 'lnSpc');
      var pct = lnSpc && kid(lnSpc, 'spcPct'), pts = lnSpc && kid(lnSpc, 'spcPts');
      if (pct) para.style.lineHeight = String(Math.max(0.6, num(pct, 'val', 100000) / 100000 * 1.2 - lnReduce));
      else if (pts) para.style.lineHeight = (num(pts, 'val', 0) / 100 * 96 / 72) + 'px';
      else para.style.lineHeight = String(1.2 - lnReduce);
      ['spcBef', 'spcAft'].forEach(function (k, i) {
        var el = pickChild(pList, k);
        if (!el) return;
        var v = kid(el, 'spcPts') ? num(kid(el, 'spcPts'), 'val', 0) / 100 * 96 / 72 : kid(el, 'spcPct') ? num(kid(el, 'spcPct'), 'val', 0) / 100000 * (firstSize || 18) * 96 / 72 : 0;
        if (v) para.style[i ? 'marginBottom' : 'marginTop'] = v + 'px';
      });
      box.appendChild(para);
    });
    return box;
  }

  // ----- 도형 모양 -----
  function geometry(el, spPr, w, h) {
    var g = path(spPr, 'prstGeom'), prst = g ? g.getAttribute('prst') : (path(spPr, 'custGeom') ? 'cust' : 'rect');
    if (prst === 'ellipse' || prst === 'flowChartConnector') el.style.borderRadius = '50%';
    else if (prst === 'roundRect' || prst === 'flowChartAlternateProcess') {
      var adj = 16667;
      kids(path(g, 'avLst'), 'gd').forEach(function (gd) { var m = /val\s+(-?\d+)/.exec(gd.getAttribute('fmla') || ''); if (m) adj = Number(m[1]); });
      el.style.borderRadius = (Math.min(w, h) * adj / 100000) + 'px';
    } else if (prst === 'triangle') el.style.clipPath = 'polygon(50% 0, 100% 100%, 0 100%)';
    else if (prst === 'rtTriangle') el.style.clipPath = 'polygon(0 0, 100% 100%, 0 100%)';
    else if (prst === 'diamond' || prst === 'flowChartDecision') el.style.clipPath = 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)';
    else if (prst === 'hexagon') el.style.clipPath = 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)';
    else if (prst === 'parallelogram') el.style.clipPath = 'polygon(25% 0, 100% 0, 75% 100%, 0 100%)';
    else if (prst === 'rightArrow') el.style.clipPath = 'polygon(0 25%, 60% 25%, 60% 0, 100% 50%, 60% 100%, 60% 75%, 0 75%)';
    else if (prst === 'leftArrow') el.style.clipPath = 'polygon(100% 25%, 40% 25%, 40% 0, 0 50%, 40% 100%, 40% 75%, 100% 75%)';
    else if (prst === 'upArrow') el.style.clipPath = 'polygon(25% 100%, 25% 40%, 0 40%, 50% 0, 100% 40%, 75% 40%, 75% 100%)';
    else if (prst === 'downArrow') el.style.clipPath = 'polygon(25% 0, 75% 0, 75% 60%, 100% 60%, 50% 100%, 0 60%, 25% 60%)';
    else if (prst === 'chevron') el.style.clipPath = 'polygon(0 0, 75% 0, 100% 50%, 75% 100%, 0 100%, 25% 50%)';
    else if (prst === 'homePlate') el.style.clipPath = 'polygon(0 0, 80% 0, 100% 50%, 80% 100%, 0 100%)';
    else if (prst === 'pentagon') el.style.clipPath = 'polygon(50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%)';
    return prst;
  }

  function fillOf(spPr, styleEl, ctx) {
    if (!spPr) return { kind: 'none' };
    if (kid(spPr, 'noFill')) return { kind: 'none' };
    var s = kid(spPr, 'solidFill');
    if (s) return { kind: 'color', value: colorOf(s, ctx) };
    var g = kid(spPr, 'gradFill');
    if (g) {
      var stops = kids(path(g, 'gsLst'), 'gs').map(function (gs) { return colorOf(gs, ctx) + ' ' + (num(gs, 'pos', 0) / 1000) + '%'; });
      var lin = kid(g, 'lin'), ang = lin ? num(lin, 'ang', 0) / 60000 + 90 : 180;
      if (stops.length) return { kind: 'css', value: 'linear-gradient(' + ang + 'deg,' + stops.join(',') + ')' };
    }
    var bf = kid(spPr, 'blipFill');
    if (bf) return { kind: 'image', rid: rid(path(bf, 'blip'), 'embed') };
    if (kid(spPr, 'grpFill')) return { kind: 'group' };
    // 도형 스타일(p:style)의 채우기 참조
    var ref = styleEl && kid(styleEl, 'fillRef');
    if (ref && num(ref, 'idx', 0) > 0) { var c = colorOf(ref, ctx); if (c) return { kind: 'color', value: c }; }
    return { kind: 'unset' };
  }
  function lineOf(spPr, styleEl, ctx) {
    var ln = spPr && kid(spPr, 'ln');
    if (ln && kid(ln, 'noFill')) return null;
    var w = ln ? num(ln, 'w', 9525) : 9525;
    var col = ln && kid(ln, 'solidFill') ? colorOf(kid(ln, 'solidFill'), ctx) : null;
    if (!col) {
      var ref = styleEl && kid(styleEl, 'lnRef');
      if (ref && num(ref, 'idx', 0) > 0) col = colorOf(ref, ctx);
    }
    if (!col) return null;
    var dash = ln && path(ln, 'prstDash');
    var d = dash ? dash.getAttribute('val') : 'solid';
    return { width: Math.max(0.75, w / EMU_PX), color: col, style: d === 'solid' ? 'solid' : /dot/i.test(d) && !/dash/i.test(d) ? 'dotted' : 'dashed' };
  }

  // ----- 자리표시자(제목·본문)의 위치·모양 물려받기 -----
  function phInfo(sp) {
    var nv = kid(sp, 'nvSpPr') || kid(sp, 'nvPicPr') || kid(sp, 'nvGraphicFramePr');
    var ph = nv && path(nv, 'nvPr', 'ph');
    if (!ph) return null;
    return { type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx') };
  }
  function findPh(tree, info) {
    if (!tree || !info) return null;
    var list = [];
    (function walk(t) {
      kids(t).forEach(function (c) {
        if (c.localName === 'grpSp') walk(c);
        else if (c.localName === 'sp' || c.localName === 'pic') list.push(c);
      });
    })(tree);
    var hit = null;
    if (info.idx !== null) hit = list.find(function (c) { var i = phInfo(c); return i && i.idx === info.idx; });
    if (!hit) {
      var t = info.type === 'ctrTitle' ? ['ctrTitle', 'title'] : info.type === 'subTitle' ? ['subTitle', 'body'] : [info.type];
      for (var k = 0; k < t.length && !hit; k++) hit = list.find(function (c) { var i = phInfo(c); return i && i.type === t[k]; });
    }
    return hit || null;
  }
  function masterStyleFor(master, type) {
    var tx = path(master, 'txStyles');
    if (!tx) return null;
    if (type === 'title' || type === 'ctrTitle') return kid(tx, 'titleStyle');
    if (type === 'body' || type === 'subTitle' || type === 'obj' || type === null) return kid(tx, 'bodyStyle');
    return kid(tx, 'otherStyle');
  }

  // ----- 슬라이드 그리기 -----
  async function drawTree(deck, tree, host, ctx, part, layers, xf) {
    if (!tree) return;
    var children = kids(tree);
    for (var i = 0; i < children.length; i++) {
      var c = children[i], n = c.localName;
      try {
        if (n === 'sp' || n === 'cxnSp') await drawShape(deck, c, host, ctx, part, layers, xf);
        else if (n === 'pic') await drawPic(deck, c, host, ctx, part, layers, xf);
        else if (n === 'grpSp') await drawGroup(deck, c, host, ctx, part, layers, xf);
        else if (n === 'graphicFrame') await drawFrame(deck, c, host, ctx, part, xf);
        else if (n === 'AlternateContent') {
          var fb = kid(c, 'Fallback') || kid(c, 'Choice');
          if (fb) await drawTree(deck, fb, host, ctx, part, layers, xf);
        }
      } catch (e) { HanLimits.add('도형'); console.warn('도형 하나를 그리지 못함', e); }
    }
  }

  function readXfrm(x) {
    if (!x) return null;
    var off = kid(x, 'off'), ext = kid(x, 'ext');
    if (!off || !ext) return null;
    return {
      x: num(off, 'x', 0), y: num(off, 'y', 0), w: num(ext, 'cx', 0), h: num(ext, 'cy', 0),
      rot: num(x, 'rot', 0) / 60000, flipH: x.getAttribute('flipH') === '1', flipV: x.getAttribute('flipV') === '1'
    };
  }
  // 그룹 안 좌표 → 슬라이드 좌표
  function place(el, box, xf) {
    var x = xf.x(box.x), y = xf.y(box.y), w = box.w * xf.sx, h = box.h * xf.sy;
    el.style.left = (x / EMU_PX) + 'px';
    el.style.top = (y / EMU_PX) + 'px';
    el.style.width = Math.max(0, w / EMU_PX) + 'px';
    el.style.height = Math.max(0, h / EMU_PX) + 'px';
    var tr = [];
    if (box.rot) tr.push('rotate(' + box.rot + 'deg)');
    if (box.flipH) tr.push('scaleX(-1)');
    if (box.flipV) tr.push('scaleY(-1)');
    if (tr.length) el.style.transform = tr.join(' ');
    return { w: w / EMU_PX, h: h / EMU_PX };
  }

  async function inheritFor(deck, sp, layers) {
    // 이 도형이 자리표시자이면 레이아웃·마스터의 같은 자리표시자를 찾는다.
    var info = phInfo(sp);
    var chain = [];
    if (info && layers) {
      var lay = findPh(layers.layoutTree, info), mas = findPh(layers.masterTree, info);
      if (mas) chain.push(mas);
      if (lay) chain.push(lay);
    }
    return { info: info, chain: chain };
  }

  async function drawShape(deck, sp, host, ctx, part, layers, xf) {
    var inh = await inheritFor(deck, sp, layers);
    // 레이아웃·마스터에 그려지는 자리표시자는 글자 없이 테두리만 있는 '빈 틀'이라 슬라이드에서만 그린다.
    if (inh.info && layers && layers.isTemplate) return;
    var spPr = kid(sp, 'spPr');
    var box = readXfrm(kid(spPr, 'xfrm'));
    for (var i = inh.chain.length - 1; !box && i >= 0; i--) box = readXfrm(path(inh.chain[i], 'spPr', 'xfrm'));
    if (!box) return;
    var styleEl = kid(sp, 'style');
    var el = document.createElement('div');
    el.className = 'sh';
    var size = place(el, box, xf);
    var prst = geometry(el, spPr, size.w, size.h);
    var isLine = sp.localName === 'cxnSp' || prst === 'line' || prst === 'straightConnector1' || /Connector/.test(prst);

    var spPrs = inh.chain.map(function (c) { return kid(c, 'spPr'); }).concat([spPr]);
    var fill = { kind: 'unset' };
    for (var k = spPrs.length - 1; k >= 0 && fill.kind === 'unset'; k--) fill = fillOf(spPrs[k], k === spPrs.length - 1 ? styleEl : null, ctx);
    var line = null;
    for (k = spPrs.length - 1; k >= 0 && !line; k--) { if (spPrs[k] && kid(spPrs[k], 'ln') && kid(kid(spPrs[k], 'ln'), 'noFill')) break; line = lineOf(spPrs[k], k === spPrs.length - 1 ? styleEl : null, ctx); }

    if (isLine) {
      if (!line) return;
      var svgNS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', 'ln');
      var w = Math.max(size.w, 1), h = Math.max(size.h, 1);
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.setAttribute('preserveAspectRatio', 'none');
      var l = document.createElementNS(svgNS, 'line');
      l.setAttribute('x1', 0); l.setAttribute('y1', 0); l.setAttribute('x2', size.w); l.setAttribute('y2', size.h);
      l.setAttribute('stroke', line.color); l.setAttribute('stroke-width', line.width);
      if (line.style !== 'solid') l.setAttribute('stroke-dasharray', line.style === 'dotted' ? '1 3' : '6 4');
      svg.appendChild(l);
      el.appendChild(svg);
      el.style.overflow = 'visible';
      host.appendChild(el);
      return;
    }

    if (fill.kind === 'color' && fill.value) el.style.background = fill.value;
    else if (fill.kind === 'css') el.style.background = fill.value;
    else if (fill.kind === 'image' && fill.rid) {
      var rels = await deck.rels(part);
      var url = rels[fill.rid] && await deck.image(rels[fill.rid].target);
      if (url) { el.style.backgroundImage = 'url("' + url + '")'; el.style.backgroundSize = '100% 100%'; }
    }
    if (line && !el.style.clipPath) el.style.border = line.width + 'px ' + line.style + ' ' + line.color;

    var tx = kid(sp, 'txBody');
    if (tx && kids(tx, 'p').some(function (p) { return p.textContent.length; })) {
      var styles = [];
      if (layers && layers.master) {
        var ms = masterStyleFor(layers.master, inh.info ? inh.info.type : null);
        if (ms) styles.push(ms);
        if (!inh.info && layers.masterOther) styles = [layers.masterOther];
      }
      var bodyPrs = [];
      inh.chain.forEach(function (c) {
        var t = kid(c, 'txBody');
        if (t && kid(t, 'lstStyle')) styles.push(kid(t, 'lstStyle'));
        if (t && kid(t, 'bodyPr')) bodyPrs.push(kid(t, 'bodyPr'));
      });
      var sctx = ctx;
      var fontRef = styleEl && kid(styleEl, 'fontRef');
      if (fontRef) { var fc = colorOf(fontRef, ctx); if (fc) sctx = Object.assign({}, ctx, { textColor: fc }); }
      var text = buildText(tx, styles, sctx, { bodyPr: bodyPrs });
      if (box.flipH || box.flipV) text.style.transform = (box.flipH ? 'scaleX(-1) ' : '') + (box.flipV ? 'scaleY(-1)' : '');
      el.appendChild(text);
    }
    host.appendChild(el);
  }

  async function drawPic(deck, pic, host, ctx, part, layers, xf) {
    var inh = await inheritFor(deck, pic, layers);
    var spPr = kid(pic, 'spPr');
    var box = readXfrm(kid(spPr, 'xfrm'));
    for (var i = inh.chain.length - 1; !box && i >= 0; i--) box = readXfrm(path(inh.chain[i], 'spPr', 'xfrm'));
    if (!box) return;
    var blip = path(pic, 'blipFill', 'blip');
    var r = rid(blip, 'embed');
    var rels = await deck.rels(part);
    var target = r && rels[r] && rels[r].target;
    var el = document.createElement('div');
    el.className = 'sh pic';
    var size = place(el, box, xf);
    geometry(el, spPr, size.w, size.h);
    var url = await deck.image(target);
    if (url) {
      var img = document.createElement('img');
      img.src = url; img.alt = ''; img.decoding = 'async';
      var src = path(pic, 'blipFill', 'srcRect');
      if (src) {
        // 잘라 낸 부분(srcRect)을 반영: 그림을 키운 뒤 넘치는 부분을 숨긴다.
        var l = num(src, 'l', 0) / 100000, t = num(src, 't', 0) / 100000, rr = num(src, 'r', 0) / 100000, b = num(src, 'b', 0) / 100000;
        var fw = 1 - l - rr, fh = 1 - t - b;
        if (fw > 0 && fh > 0) {
          img.style.position = 'absolute';
          img.style.width = (100 / fw) + '%'; img.style.height = (100 / fh) + '%';
          img.style.left = (-l / fw * 100) + '%'; img.style.top = (-t / fh * 100) + '%';
          img.style.maxWidth = 'none';
        }
      }
      el.appendChild(img);
    } else {
      el.classList.add('missing');
      el.textContent = target && /\.(emf|wmf)$/i.test(target) ? '그림(EMF/WMF) 표시 안 됨' : '그림';
      HanLimits.add('그림');
    }
    var line = lineOf(spPr, kid(pic, 'style'), ctx);
    if (line) el.style.border = line.width + 'px ' + line.style + ' ' + line.color;
    host.appendChild(el);
  }

  async function drawGroup(deck, grp, host, ctx, part, layers, xf) {
    var x = path(grp, 'grpSpPr', 'xfrm');
    var box = readXfrm(x);
    var chOff = kid(x, 'chOff'), chExt = kid(x, 'chExt');
    var inner = xf;
    if (box && chOff && chExt) {
      var cw = num(chExt, 'cx', 0), ch = num(chExt, 'cy', 0);
      var sx = cw ? box.w / cw : 1, sy = ch ? box.h / ch : 1;
      var cx0 = num(chOff, 'x', 0), cy0 = num(chOff, 'y', 0);
      // 그룹 회전은 그룹 상자를 하나의 판으로 돌려서 처리한다.
      if (box.rot || box.flipH || box.flipV) {
        var g = document.createElement('div');
        g.className = 'grp';
        place(g, box, xf);
        host.appendChild(g);
        inner = {
          sx: xf.sx * sx, sy: xf.sy * sy,
          x: function (v) { return (v - cx0) * sx * xf.sx; },
          y: function (v) { return (v - cy0) * sy * xf.sy; }
        };
        await drawTree(deck, grp, g, ctx, part, layers, inner);
        return;
      }
      inner = {
        sx: xf.sx * sx, sy: xf.sy * sy,
        x: function (v) { return xf.x(box.x + (v - cx0) * sx); },
        y: function (v) { return xf.y(box.y + (v - cy0) * sy); }
      };
    }
    await drawTree(deck, grp, host, ctx, part, layers, inner);
  }

  async function drawFrame(deck, gf, host, ctx, part, xf) {
    var box = readXfrm(kid(gf, 'xfrm'));
    if (!box) return;
    var data = path(gf, 'graphic', 'graphicData');
    var tbl = data && kid(data, 'tbl');
    var el = document.createElement('div');
    el.className = 'sh';
    place(el, box, xf);
    if (!tbl) {
      var uri = (data && data.getAttribute('uri')) || '';
      el.classList.add('missing');
      el.textContent = /chart/.test(uri) ? '차트(표시 안 됨)' : /diagram/.test(uri) ? '스마트아트(표시 안 됨)' : '개체(표시 안 됨)';
      HanLimits.add(/chart/.test(uri) ? '차트' : /diagram/.test(uri) ? '스마트아트' : '개체');
      host.appendChild(el);
      return;
    }
    el.style.height = 'auto';
    var table = document.createElement('table');
    table.className = 'tbl';
    var cg = document.createElement('colgroup');
    kids(kid(tbl, 'tblGrid'), 'gridCol').forEach(function (g) {
      var col = document.createElement('col');
      col.style.width = (num(g, 'w', 0) * xf.sx / EMU_PX) + 'px';
      cg.appendChild(col);
    });
    table.appendChild(cg);
    var tblPr = kid(tbl, 'tblPr');
    var firstRow = tblPr && tblPr.getAttribute('firstRow') === '1', band = tblPr && tblPr.getAttribute('bandRow') === '1';
    kids(tbl, 'tr').forEach(function (tr, ri) {
      var row = document.createElement('tr');
      row.style.height = (num(tr, 'h', 0) * xf.sy / EMU_PX) + 'px';
      kids(tr, 'tc').forEach(function (tc) {
        if (tc.getAttribute('hMerge') === '1' || tc.getAttribute('vMerge') === '1') return;
        var td = document.createElement('td');
        var gs = num(tc, 'gridSpan', 1), rs = num(tc, 'rowSpan', 1);
        if (gs > 1) td.colSpan = gs;
        if (rs > 1) td.rowSpan = rs;
        var tcPr = kid(tc, 'tcPr');
        var f = tcPr && kid(tcPr, 'solidFill');
        if (f) td.style.background = colorOf(f, ctx);
        else if (firstRow && ri === 0) { td.style.background = ctx.accent1; td.style.color = '#fff'; }
        else if (band && ri % 2 === 1) td.style.background = 'rgba(0,0,0,.05)';
        ['lnL', 'lnR', 'lnT', 'lnB'].forEach(function (k, i) {
          var ln = tcPr && kid(tcPr, k);
          var side = ['Left', 'Right', 'Top', 'Bottom'][i];
          if (ln && kid(ln, 'noFill')) td.style['border' + side] = 'none';
          else if (ln && kid(ln, 'solidFill')) td.style['border' + side] = Math.max(0.75, num(ln, 'w', 12700) / EMU_PX) + 'px solid ' + colorOf(kid(ln, 'solidFill'), ctx);
        });
        if (tcPr && tcPr.getAttribute('anchor')) td.style.verticalAlign = { t: 'top', ctr: 'middle', b: 'bottom' }[tcPr.getAttribute('anchor')] || 'top';
        var txb = kid(tc, 'txBody');
        var tctx = (firstRow && ri === 0 && !f) ? Object.assign({}, ctx, { textColor: '#fff' }) : ctx;
        if (txb) {
          var t = buildText(txb, [], tctx, { bodyPr: [] });
          t.style.padding = '3px 6px';
          td.appendChild(t);
        }
        row.appendChild(td);
      });
      table.appendChild(row);
    });
    el.appendChild(table);
    host.appendChild(el);
  }

  async function background(deck, parts, ctx) {
    // 슬라이드 → 레이아웃 → 마스터 순서로 배경을 찾는다.
    for (var i = 0; i < parts.length; i++) {
      var doc = parts[i].doc, bg = doc && path(doc.documentElement, 'cSld', 'bg');
      if (!bg) continue;
      var pr = kid(bg, 'bgPr');
      if (pr) {
        var f = fillOf(pr, null, ctx);
        if (f.kind === 'color') return { css: f.value };
        if (f.kind === 'css') return { css: f.value };
        if (f.kind === 'image') {
          var rels = await deck.rels(parts[i].path);
          var url = rels[f.rid] && await deck.image(rels[f.rid].target);
          if (url) return { image: url };
        }
      }
      var ref = kid(bg, 'bgRef');
      if (ref) { var c = colorOf(ref, ctx); if (c) return { css: c }; }
    }
    return { css: ctx.bgColor };
  }

  async function loadTheme(deck, masterPath) {
    var themePath = await deck.relOfType(masterPath, 'theme');
    var doc = themePath && await deck.xml(themePath);
    var theme = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' };
    var cs = doc && doc.getElementsByTagNameNS('*', 'clrScheme')[0];
    if (cs) kids(cs).forEach(function (c) {
      var v = kid(c, 'srgbClr'), s = kid(c, 'sysClr');
      if (v) theme[c.localName] = v.getAttribute('val');
      else if (s) theme[c.localName] = s.getAttribute('lastClr') || (c.localName === 'lt1' ? 'FFFFFF' : '000000');
    });
    return theme;
  }

  async function renderSlide(deck, slidePath, size) {
    var slideDoc = await deck.xml(slidePath);
    if (!slideDoc) throw new Error('슬라이드를 읽지 못했습니다.');
    var layoutPath = await deck.relOfType(slidePath, 'slideLayout');
    var layoutDoc = layoutPath && await deck.xml(layoutPath);
    var masterPath = layoutPath && await deck.relOfType(layoutPath, 'slideMaster');
    var masterDoc = masterPath && await deck.xml(masterPath);
    var theme = masterPath ? await loadTheme(deck, masterPath) : await loadTheme(deck, 'ppt/slideMasters/slideMaster1.xml');

    var clrMap = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
    var cm = masterDoc && kid(masterDoc.documentElement, 'clrMap');
    if (cm) for (var a = 0; a < cm.attributes.length; a++) clrMap[cm.attributes[a].name] = cm.attributes[a].value;
    var ovr = path(slideDoc.documentElement, 'clrMapOvr', 'overrideClrMapping') || (layoutDoc && path(layoutDoc.documentElement, 'clrMapOvr', 'overrideClrMapping'));
    if (ovr) for (a = 0; a < ovr.attributes.length; a++) clrMap[ovr.attributes[a].name] = ovr.attributes[a].value;
    var ctx = { theme: theme, clrMap: clrMap };
    ctx.textColor = '#' + (theme[clrMap.tx1] || '000000');
    ctx.bgColor = '#' + (theme[clrMap.bg1] || 'FFFFFF');
    ctx.accent1 = '#' + theme.accent1;

    var el = document.createElement('div');
    el.className = 'slide';
    el.style.width = size.w + 'px';
    el.style.height = size.h + 'px';
    var bg = await background(deck, [
      { doc: slideDoc, path: slidePath }, { doc: layoutDoc, path: layoutPath }, { doc: masterDoc, path: masterPath }
    ].filter(function (p) { return p.doc; }), ctx);
    if (bg.image) { el.style.backgroundImage = 'url("' + bg.image + '")'; el.style.backgroundSize = '100% 100%'; }
    else el.style.background = bg.css;

    var root = { sx: 1, sy: 1, x: function (v) { return v; }, y: function (v) { return v; } };
    var masterTree = masterDoc && path(masterDoc.documentElement, 'cSld', 'spTree');
    var layoutTree = layoutDoc && path(layoutDoc.documentElement, 'cSld', 'spTree');
    var tx = masterDoc && path(masterDoc.documentElement, 'txStyles');
    var layers = { master: masterDoc && masterDoc.documentElement, masterOther: tx && kid(tx, 'otherStyle'), masterTree: masterTree, layoutTree: layoutTree };

    // 마스터·레이아웃의 장식(로고·띠 등). 슬라이드나 레이아웃이 감추라고 하면 건너뛴다.
    var showMaster = slideDoc.documentElement.getAttribute('showMasterSp') !== '0' && (!layoutDoc || layoutDoc.documentElement.getAttribute('showMasterSp') !== '0');
    var tplLayers = Object.assign({}, layers, { isTemplate: true });
    if (showMaster && masterTree) await drawTree(deck, masterTree, el, ctx, masterPath, tplLayers, root);
    if (slideDoc.documentElement.getAttribute('showMasterSp') !== '0' && layoutTree) await drawTree(deck, layoutTree, el, ctx, layoutPath, tplLayers, root);
    await drawTree(deck, path(slideDoc.documentElement, 'cSld', 'spTree'), el, ctx, slidePath, layers, root);
    return el;
  }

  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }

  async function render(container, zip, ctx) {
    var deck = new Deck(zip);
    var pres = await deck.xml('ppt/presentation.xml');
    if (!pres) throw new Error('파워포인트 파일 구조를 읽지 못했습니다.');
    var sz = path(pres.documentElement, 'sldSz');
    var size = { w: num(sz, 'cx', 9144000) / EMU_PX, h: num(sz, 'cy', 6858000) / EMU_PX };
    var rels = await deck.rels('ppt/presentation.xml');
    var slides = kids(path(pres.documentElement, 'sldIdLst'), 'sldId').map(function (s) {
      var r = rels[rid(s, 'id')];
      return r && r.target;
    }).filter(Boolean);
    if (!slides.length) throw new Error('슬라이드가 없는 파일입니다.');

    var root = document.createElement('div');
    root.className = 'doc-pptx';
    container.appendChild(root);
    var frames = [];
    var zoom = 1;

    function fit() {
      var avail = Math.max(200, root.clientWidth - 16);
      var s = Math.min(avail / size.w, 4) * zoom;
      frames.forEach(function (f) {
        f.frame.style.width = (size.w * s) + 'px';
        f.frame.style.height = (size.h * s) + 'px';
        if (f.slide) f.slide.style.transform = 'scale(' + s + ')';
      });
    }

    for (var i = 0; i < slides.length; i++) {
      if (ctx.cancelled()) break;
      ctx.status('슬라이드 ' + (i + 1) + ' / ' + slides.length);
      var frame = document.createElement('div');
      frame.className = 'slide-frame';
      var no = document.createElement('div');
      no.className = 'slide-no';
      no.textContent = (i + 1) + ' / ' + slides.length;
      var f = { frame: frame, slide: null };
      try {
        f.slide = await renderSlide(deck, slides[i], size);
        frame.appendChild(f.slide);
      } catch (e) {
        console.error(e);
        frame.classList.add('broken');
        frame.textContent = (i + 1) + '번 슬라이드를 표시하지 못했습니다.';
        HanLimits.add('슬라이드');
      }
      root.appendChild(frame);
      root.appendChild(no);
      if (f.slide) HanTextZoom.fix(f.slide); // 휴대폰 글자 크게 설정으로 글자만 커져 틀 밖으로 넘치는 것을 막는다
      frames.push(f);
      if (i === 0) fit();
      await pause();
    }
    fit();

    var timer = null;
    function onResize() { clearTimeout(timer); timer = setTimeout(fit, 150); }
    window.addEventListener('resize', onResize);

    return {
      zoomable: true,
      setZoom: function (z) { zoom = z; fit(); },
      dispose: function () {
        window.removeEventListener('resize', onResize);
        deck.urls.forEach(function (u) { URL.revokeObjectURL(u); });
      }
    };
  }

  window.HanPptx = { render: render };
})();
