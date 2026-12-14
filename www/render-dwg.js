// DWG 도면 보기(보기 전용): LibreDWG(웹어셈블리)로 읽어 DXF와 같은 모양의 자료로 바꾼 뒤, DXF 도면 화면(render-dxf.js)에 넘긴다.
// LibreDWG는 GPL-3.0이다(libs/LICENSE-libredwg.txt). 부품(약 8MB)은 DWG를 처음 열 때만 불러온다 — 다른 문서를 여는 속도에는 영향이 없다.
// 지원 버전: 시험한 것은 AutoCAD 2000~2013 형식(AC1015~AC1027). 그리는 도형의 범위는 DXF 화면과 같다.
(function () {
  var MAX_BYTES = 20 * 1024 * 1024; // 휴대폰 메모리를 지키기 위한 파일 크기 한도(PC 시험: 9MB 16초, 31MB는 메모리 350MB)
  var DEG = 180 / Math.PI;
  var UNSUPPORTED = ['HATCH', 'LEADER', 'MULTILEADER', 'MLINE', 'IMAGE', 'WIPEOUT', 'ACAD_TABLE', 'TABLE',
    'REGION', '3DSOLID', 'TRACE', 'RAY', 'XLINE', 'TOLERANCE', 'SHAPE', 'MESH', 'OLE2FRAME', 'OLEFRAME'];

  var libPromise = null;
  function loadLib() {
    if (!libPromise) {
      libPromise = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'libs/libredwg.js';
        s.onload = resolve;
        s.onerror = function () { reject(new Error('DWG 부품을 불러오지 못했습니다.')); };
        document.head.appendChild(s);
      }).then(function () {
        return window.HanLibreDwg.LibreDwg.create('libs');
      }).catch(function (e) { libPromise = null; throw e; });
    }
    return libPromise;
  }

  // ----- LibreDWG 자료 → dxf-parser와 같은 모양 -----
  function convert(db, ACI) {
    function rgb(index) { return (index > 0 && index < 256 && ACI[index] !== undefined) ? ACI[index] : 0xFFFFFF; }

    var layers = {};
    ((db.tables.LAYER && db.tables.LAYER.entries) || []).forEach(function (l) {
      var idx = Math.abs(l.colorIndex || 7);
      layers[l.name] = { name: l.name, color: rgb(idx), visible: !l.off && !(l.colorIndex < 0), frozen: !!l.frozen };
    });

    function one(e) {
      if (!e || e.isVisible === false) return null;
      var o = { type: e.type, layer: e.layer || '0', extrusionDirection: e.extrusionDirection };
      // 색: 0 = 블록 따름, 256 = 레이어 따름, 그 밖은 색 번호. 트루컬러(color)는 번호가 없을 때만 믿는다.
      var ci = e.colorIndex;
      if (ci === 0) o.colorIndex = 0;
      else if (ci > 0 && ci < 256) { o.colorIndex = ci; o.color = rgb(ci); }
      else if (typeof e.color === 'number' && ci !== 256 && ci !== undefined) { o.colorIndex = 1; o.color = e.color & 0xFFFFFF; }
      else o.colorIndex = 256;

      switch (e.type) {
        case 'LINE':
          o.vertices = [e.startPoint, e.endPoint];
          return o;
        case 'LWPOLYLINE':
          o.vertices = e.vertices || [];
          o.shape = !!((e.flag || 0) & (512 | 1));   // LibreDWG는 닫힘을 512로 적는다(DXF의 1)
          return o;
        case 'POLYLINE2D':
        case 'POLYLINE3D':
          o.type = 'POLYLINE';
          o.vertices = e.vertices || [];
          o.shape = !!((e.flag || 0) & 1);
          o.is3dPolyline = e.type === 'POLYLINE3D';
          o.isPolyfaceMesh = !!((e.flag || 0) & 64);
          o.is3dPolygonMesh = !!((e.flag || 0) & 16);
          return o;
        case 'CIRCLE':
          o.center = e.center; o.radius = e.radius;
          return o;
        case 'ARC':
          o.center = e.center; o.radius = e.radius; o.startAngle = e.startAngle; o.endAngle = e.endAngle; // 라디안
          return o;
        case 'ELLIPSE':
          o.center = e.center; o.majorAxisEndPoint = e.majorAxisEndPoint; o.axisRatio = e.axisRatio;
          o.startAngle = e.startAngle; o.endAngle = e.endAngle;
          return o;
        case 'SPLINE':
          o.controlPoints = e.controlPoints || []; o.fitPoints = e.fitPoints || [];
          o.degreeOfSplineCurve = e.degree; o.knotValues = e.knots || []; o.closed = !!((e.flag || 0) & 1);
          return o;
        case 'POINT':
          o.position = e.position;
          return o;
        case 'SOLID':
        case '3DFACE':
          var pts = [e.corner1, e.corner2, e.corner3, e.corner4].filter(function (p) { return p && isFinite(p.x); });
          if (e.type === 'SOLID') o.points = pts; else o.vertices = pts;
          return o;
        case 'TEXT':
        case 'ATTRIB':
          o.type = 'TEXT';
          o.text = e.text; o.startPoint = e.startPoint; o.endPoint = e.endPoint; o.textHeight = e.textHeight;
          o.rotation = (e.rotation || 0) * DEG; o.halign = e.halign; o.valign = e.valign;
          return o;
        case 'MTEXT':
          o.text = e.text; o.position = e.insertionPoint; o.height = e.textHeight; o.attachmentPoint = e.attachmentPoint;
          if (e.direction && (e.direction.x || e.direction.y)) o.directionVector = e.direction;
          else o.rotation = (e.rotation || 0) * DEG;
          return o;
        case 'DIMENSION':
          o.block = e.name;
          return o;
        case 'INSERT':
          o.name = e.name; o.position = e.insertionPoint;
          o.xScale = e.xScale; o.yScale = e.yScale; o.rotation = (e.rotation || 0) * DEG;
          o.columnCount = e.columnCount; o.rowCount = e.rowCount; o.columnSpacing = e.columnSpacing; o.rowSpacing = e.rowSpacing;
          o.attribs = e.attribs;
          return o;
      }
      return null; // 그리지 않는 도형
    }

    var skipped = {};
    function many(list) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var e = list[i], o = one(e);
        if (o) {
          out.push(o);
          // 블록에 딸린 속성 글자(도면 이름표의 공사명·축척 등)는 블록 옆에 글자로 그린다
          if (o.attribs) { for (var k = 0; k < o.attribs.length; k++) { var a = one(o.attribs[k]); if (a) out.push(a); } o.attribs = null; }
        } else if (e && UNSUPPORTED.indexOf(e.type) >= 0) skipped[e.type] = (skipped[e.type] || 0) + 1;
      }
      return out;
    }

    // 블록과 공간(모형·배치)
    var blocks = {}, modelHandle = null, paper = [];
    ((db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || []).forEach(function (b) {
      var name = b.name || '', up = name.toUpperCase();
      if (up === '*MODEL_SPACE') { modelHandle = b.handle; return; }
      if (up.indexOf('*PAPER_SPACE') === 0) { paper.push(b); return; }
      blocks[name] = { name: name, position: b.basePoint, entities: many(b.entities || []) };
    });

    var model = [], all = db.entities || [];
    for (var i = 0; i < all.length; i++) {
      if (modelHandle === null || all[i].ownerBlockRecordSoftId === modelHandle) model.push(all[i]);
    }
    var entities = many(model);
    // 모형 공간이 비어 있으면(배치에만 그린 도면) 첫 배치를 보여 준다
    if (!entities.length) {
      for (var p = 0; p < paper.length && !entities.length; p++) entities = many(paper[p].entities || []);
    }

    var skippedList = Object.keys(skipped).map(function (k) { return k + ' ' + skipped[k]; });
    return { dxf: { tables: { layer: { layers: layers } }, blocks: blocks, entities: entities }, skipped: skippedList };
  }

  function pause() { return new Promise(function (r) { setTimeout(r, 30); }); }

  async function render(container, bytes, ctx) {
    if (bytes.length > MAX_BYTES) {
      throw new Error('도면이 너무 커서(' + Math.round(bytes.length / 1048576) + 'MB) 휴대폰에서 열 수 없습니다. 20MB까지 열 수 있습니다.');
    }
    ctx.status('DWG 부품 준비 중…');
    await pause();
    var lib = await loadLib();
    if (ctx.cancelled()) return null;

    ctx.status('도면 읽는 중…');
    await pause();
    var H = window.HanLibreDwg, db = null, dwg = null;
    try {
      var buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      dwg = lib.dwg_read_data(buf, H.Dwg_File_Type.DWG);
      if (!dwg) throw new Error('읽을 수 없는 형식입니다');
      db = lib.convert(dwg);
    } catch (e) {
      throw new Error('DWG 도면을 읽지 못했습니다. (' + String((e && e.message) || e) + ')');
    } finally {
      if (dwg) { try { lib.dwg_free(dwg); } catch (e2) {} }
    }
    if (ctx.cancelled()) return null;

    var got = convert(db, H.ACI);
    db = null;
    return HanDxf.renderParsed(container, got.dxf, got.skipped, ctx);
  }

  window.HanDwg = { render: render, convert: convert };
})();
