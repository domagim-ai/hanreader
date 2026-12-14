// 문서 안 찾기: 화면에 그려진 글자에서 낱말을 찾아 칠하고 ▲▼로 옮겨 다닌다.
// 렌더러가 search(q)/goto(i)를 주면(PDF·DXF처럼 그림으로 그리는 문서) 그것을 쓰고,
// 아니면 화면의 글자(DOM)에서 직접 찾는다.
(function () {
  var MAX_HITS = 2000;
  var SKIP = '.sheet-tabs, .dxf-tools, .dxf-note, .limits-bar, .md-switch, [hidden], dialog, .slide-no, .num, script, style, #findbar';

  function Finder(viewerEl) {
    this.viewer = viewerEl;
    this.handle = null;
    this.marks = [];
    this.count = 0;
    this.index = -1;
    this.query = '';
    this.runId = 0;
  }

  Finder.prototype.reset = function (handle) {
    this.clearMarks();
    this.handle = handle || null;
    this.count = 0; this.index = -1; this.query = '';
    if (this.handle && this.handle.clearSearch) this.handle.clearSearch();
  };

  Finder.prototype.clearMarks = function () {
    var parents = [];
    this.marks.forEach(function (m) {
      var p = m.parentNode;
      if (!p) return;
      p.replaceChild(document.createTextNode(m.textContent), m);
      parents.push(p);
    });
    parents.forEach(function (p) { try { p.normalize(); } catch (e) {} });
    this.marks = [];
  };

  // 반환: 찾은 개수
  Finder.prototype.run = async function (query) {
    var id = ++this.runId;
    this.clearMarks();
    if (this.handle && this.handle.clearSearch) this.handle.clearSearch();
    this.query = query;
    this.count = 0; this.index = -1;
    if (!query) return 0;
    var h = this.handle;
    if (h && h.search) {
      var n = await h.search(query);
      if (id !== this.runId) return 0;
      this.count = n || 0;
      return this.count;
    }
    if (h && h.prepareSearch) await h.prepareSearch();
    if (id !== this.runId) return 0;

    var q = query.toLowerCase(), qlen = query.length;
    var walker = document.createTreeWalker(this.viewer, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || n.nodeValue.length < qlen) return NodeFilter.FILTER_REJECT;
        var p = n.parentElement;
        if (!p || p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [];
    for (var t = walker.nextNode(); t; t = walker.nextNode()) nodes.push(t);
    var marks = [];
    for (var i = 0; i < nodes.length && marks.length < MAX_HITS; i++) {
      var node = nodes[i], text = node.nodeValue, low = text.toLowerCase();
      var at = low.indexOf(q);
      if (at < 0) continue;
      var frag = document.createDocumentFragment(), pos = 0;
      while (at >= 0 && marks.length < MAX_HITS) {
        if (at > pos) frag.appendChild(document.createTextNode(text.slice(pos, at)));
        var m = document.createElement('mark');
        m.className = 'hit';
        m.textContent = text.slice(at, at + qlen);
        frag.appendChild(m);
        marks.push(m);
        pos = at + qlen;
        at = low.indexOf(q, pos);
      }
      if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
      node.parentNode.replaceChild(frag, node);
    }
    this.marks = marks;
    this.count = marks.length;
    return this.count;
  };

  // 반환: 화면에 함께 보여 줄 설명(예: "3쪽"), 없으면 빈 글자
  Finder.prototype.go = async function (delta) {
    if (!this.count) return '';
    var prev = this.index;
    this.index = prev < 0 ? (delta < 0 ? this.count - 1 : 0) : (prev + delta + this.count) % this.count;
    if (this.handle && this.handle.search) {
      return (await this.handle.goto(this.index)) || '';
    }
    if (prev >= 0 && this.marks[prev]) this.marks[prev].classList.remove('cur');
    var m = this.marks[this.index];
    if (m) {
      m.classList.add('cur');
      try { m.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' }); } catch (e) { m.scrollIntoView(); }
    }
    return '';
  };

  window.HanSearch = { Finder: Finder };
})();
