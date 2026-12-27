// 원본: domagim-ai/decad 저장소 js/dwg.js (커밋 74c4b9c, 2026-12-27) — 디캐드(DeCAD)의 DWG 2000 읽기 부품.
// 바른기술 유한책임회사가 공개 DWG 구조 설명 문서를 보고 새로 짠 코드이며, 한리더에서는 한리더 라이선스(MIT)로 함께 배포한다.
// 고칠 때는 디캐드 쪽 원본을 고친 뒤 이 파일을 다시 복사한다(이 파일만 따로 고치지 않는다).

// DWG 읽기 (독립 부품). DWG 파일의 바이트를 받아 같은 내용의 DXF 글자로 바꾼다.
// DeCAD 본체와는 dwgToDXF(바이트) → { text, notes, version } 하나로만 이어진다. 본체 없이 Node에서도 돈다.
// 공개된 DWG 구조 설명 문서만 보고 새로 짠 것이다(다른 프로그램의 코드를 옮기지 않았다).
// 지금 읽는 판: 2000·2000i·2002 (AC1015). 2D 객체와 도면층·블록만 읽고, 3D·종이 공간·사용자 정의 객체는 건너뛴다.
(function () {
  'use strict';
  const VERS = { AC1001: 'R2.2', AC1002: 'R2.5', AC1003: 'R2.6', AC1004: 'R9', AC1006: 'R10', AC1009: 'R11·R12', AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018' };
  const LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  // 머리 0x13의 코드 페이지 번호 (DWG 공개 구조 설명의 번호표)
  const CP = { 2: 'iso-8859-1', 3: 'iso-8859-2', 4: 'iso-8859-3', 5: 'iso-8859-4', 6: 'iso-8859-5', 7: 'iso-8859-6', 8: 'iso-8859-7', 9: 'iso-8859-8', 10: 'iso-8859-9', 22: 'shift_jis', 23: 'macintosh', 24: 'big5', 25: 'euc-kr', 27: 'ibm866', 28: 'windows-1250', 29: 'windows-1251', 30: 'windows-1252', 31: 'gbk', 32: 'windows-1253', 33: 'windows-1254', 34: 'windows-1255', 35: 'windows-1256', 36: 'windows-1257', 37: 'windows-874', 38: 'shift_jis', 39: 'gbk', 40: 'euc-kr', 41: 'big5', 44: 'windows-1258' };
  const CJK = new Set([22, 24, 25, 31, 38, 39, 40, 41]);
  const DEG = 180 / Math.PI;
  const NAMES = { 0x1C: '3DFACE', 0x1D: 'POLYLINE(면)', 0x1E: 'POLYLINE(면)', 0x21: 'SHAPE', 0x22: 'VIEWPORT', 0x25: 'REGION', 0x26: '3DSOLID', 0x27: 'BODY', 0x28: 'RAY', 0x29: 'XLINE', 0x2E: 'TOLERANCE', 0x2F: 'MLINE', 0x4A: 'OLE2FRAME' };
  // 블록이나 모형 공간의 객체 줄에 직접 놓이는 객체 종류 (정점·끝 표시·블록 머리 같은 딸린 것은 뺀다)
  const TOP = new Set([1, 3, 7, 8, 0x0F, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x1B, 0x1F, 0x20, 0x23, 0x24, 0x2C, 0x2D, 0x4D, 0x4E]);
  const LIMIT = 2000000;   // 한 객체 안의 점·마디 수 상한 (깨진 파일에서 끝없이 도는 것을 막는다)

  function dwgToDXF(input, opt) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const ver = String.fromCharCode(...u8.subarray(0, 6));
    if (/^(MC0\.0|AC\d\.\d)/.test(ver)) throw new Error('아주 오래된 판(R2.6 이전)의 DWG라 읽지 못합니다. 캐드에서 2000 판 DWG나 DXF로 저장한 뒤 여세요.');
    if (!/^AC10\d\d$/.test(ver)) throw new Error('DWG 파일이 아닙니다.');
    if (ver !== 'AC1015') throw new Error(`이 DWG는 ${VERS[ver] ? '캐드 ' + VERS[ver] + ' 판' : ver > 'AC1032' ? '캐드 2018보다 새 판(' + ver + ')' : ver} 형식이라 아직 읽지 못합니다. 지금은 캐드 2000~2002 판(AC1015)만 읽습니다. 캐드에서 "다른 이름으로 저장"으로 2000 판 DWG나 DXF로 저장한 뒤 여세요.`);
    if (u8.length < 0x40) throw new Error('DWG 파일이 잘렸습니다.');

    // 글자: 파일에 적힌 코드 페이지로 읽는다. 한국어 캐드는 949(번호 40)로 적으므로 그대로 맞다.
    // 다만 변환 프로그램을 거친 한글 도면은 서유럽(1252)이나 모르는 번호로 적혀 오는 일이 있어, 그런 파일만은
    // 영문 아닌 문자열을 모두 모아 두었다가 파일 전체를 보고 한 번에 정한다. 서유럽 글자와 한글 바이트는 겹치므로
    // 증거가 강할 때만 한글로 본다(아래 korean 판정). 판정은 바이트로 직접 한다(브라우저마다 euc-kr 해독기가 받는 범위가 달라서).
    const codepage = u8[0x13] | u8[0x14] << 8, guess = codepage === 30 || !CP[codepage];
    const mk = name => { try { return new TextDecoder(name); } catch (e) { return null; } };
    const own = mk(CP[codepage] || 'windows-1252') || mk('windows-1252'), kr = mk('euc-kr');
    const amb = [], ambKey = new Map(), MARK = /\uE000(\d+)\uE001/g;   // 자리표시: 사용자 영역 글자라 1252·영문 글자와 겹치지 않는다
    const decode = a => {
      if (!guess || !kr || a.every(v => v < 0x80)) return own.decode(a);
      const key = Array.from(a, v => v.toString(16).padStart(2, '0')).join('');
      if (!ambKey.has(key)) { ambKey.set(key, amb.length); amb.push(a.slice()); }
      return '\uE000' + ambKey.get(key) + '\uE001';
    };
    const letter = v => (v >= 0x41 && v <= 0x5A) || (v >= 0x61 && v <= 0x7A);
    // 문자열 하나의 바이트 짝: 완성형 한글 음절(앞 B0~C8, 뒤 A1~FE), 완성형 기호·한자(앞 A1~AC·CA~FD), 확장 한글(앞 81~C6).
    // 짝이 안 되면 bad. 영문 글자 사이에 낀 덩어리는 서유럽 단어("SEÇÃO")일 수도 한글 표기("L형옹벽H")일 수도 있어 증거로 세지 않는다(mid)
    const pairs = a => {
      const n = { hangul: 0, other: 0, bad: 0, kinds: [], mid: [] };
      for (let i = 0; i < a.length; ) {
        if (a[i] < 0x80) { i++; continue; }
        const start = i, run = { hangul: 0, other: 0, kinds: [] };
        while (i < a.length && a[i] >= 0x80) {
          const c = a[i], d = a[i + 1];
          if (c >= 0xB0 && c <= 0xC8 && d >= 0xA1 && d <= 0xFE) { run.hangul++; run.kinds.push(c * 256 + d); }
          else if (((c >= 0xA1 && c <= 0xAC) || (c >= 0xCA && c <= 0xFD)) && d >= 0xA1 && d <= 0xFE) run.other++;
          else if (c >= 0x81 && c <= 0xC6 && ((d >= 0x41 && d <= 0x5A) || (d >= 0x61 && d <= 0x7A) || (d >= 0x81 && d <= 0xA0) || (c <= 0xA0 && d >= 0xA1 && d <= 0xFE))) run.other++;
          else { n.bad++; return n; }
          i += 2;
        }
        if (start > 0 && letter(a[start - 1]) && i < a.length && letter(a[i])) { for (const k of run.kinds) n.mid.push(k); continue; }
        n.hangul += run.hangul; n.other += run.other; for (const k of run.kinds) n.kinds.push(k);
      }
      return n;
    };
    let unsure = false;
    const settle = text => {
      let korean = false;
      if (amb.length) {
        // 모든 문자열이 짝을 이루고, (영문 사이에 낀 것을 빼고) 서로 다른 완성형 한글 음절이 3개 이상이며 전체 짝의 절반 이상일 때만 한글
        const t = { hangul: 0, other: 0, bad: 0 }, kinds = new Set(), all = new Set();
        amb.forEach(a => { const n = pairs(a); t.hangul += n.hangul; t.other += n.other; t.bad += n.bad; n.kinds.forEach(v => { kinds.add(v); all.add(v); }); n.mid.forEach(v => all.add(v)); });
        korean = !t.bad && kinds.size >= 3 && t.hangul * 2 >= t.hangul + t.other;
        unsure = !korean && kinds.size >= 3;   // 한글 음절로 읽히는 짝이 여럿인데 다른 글자 때문에 적힌 대로 읽은 경우에만 알린다
      }
      // 끼워 넣는 글자의 줄바꿈은 DXF 줄을 깨므로 빈칸으로 (영문 문자열은 이미 clean으로 정리됨)
      const pick = amb.map(a => (korean ? kr : own).decode(a).replace(/\r\n|\r|\n/g, ' '));
      return { text: amb.length ? text.replace(MARK, (m, i) => pick[+i]) : text, korean };
    };
    const f64 = new DataView(new ArrayBuffer(8));

    // ---- 비트 단위로 읽기 ----
    const reader = pos => {
      const R = {
        pos,
        b() { const p = R.pos++, i = Math.floor(p / 8); if (i >= u8.length) throw new Error('EOF'); return (u8[i] >> (7 - (p % 8))) & 1; },
        bb() { return R.b() << 1 | R.b(); },
        rc() { const p = R.pos, i = Math.floor(p / 8), s = p % 8; R.pos += 8; if (i + (s ? 1 : 0) >= u8.length) throw new Error('EOF'); return s ? ((u8[i] << s) | (u8[i + 1] >> (8 - s))) & 255 : u8[i]; },
        rs() { const a = R.rc(); return a | R.rc() << 8; },
        rl() { const a = R.rs(); return a + R.rs() * 65536; },
        rd() { for (let i = 0; i < 8; i++) f64.setUint8(i, R.rc()); return f64.getFloat64(0, true); },
        bs() { const c = R.bb(); return c === 0 ? R.rs() : c === 1 ? R.rc() : c === 2 ? 0 : 256; },
        bl() { const c = R.bb(); return c === 0 ? R.rl() : c === 1 ? R.rc() : 0; },
        bd() { const c = R.bb(); return c === 0 ? R.rd() : c === 1 ? 1 : 0; },
        // 기본값이 있는 실수: 기본값과 같은 바이트는 적지 않는다
        dd(def) {
          const c = R.bb(); if (c === 0) return def; if (c === 3) return R.rd();
          f64.setFloat64(0, def, true); const d = []; for (let i = 0; i < 8; i++) d.push(f64.getUint8(i));
          if (c === 2) { d[4] = R.rc(); d[5] = R.rc(); }
          for (let i = 0; i < 4; i++) d[i] = R.rc();
          for (let i = 0; i < 8; i++) f64.setUint8(i, d[i]);
          return f64.getFloat64(0, true);
        },
        h() { const code = R.b() << 3 | R.b() << 2 | R.b() << 1 | R.b(), n = R.b() << 3 | R.b() << 2 | R.b() << 1 | R.b(); let v = 0; for (let i = 0; i < n; i++) v = v * 256 + R.rc(); return { code, v }; },
        tv() { const n = R.bs(); if (n > 100000) throw new Error('문자열'); const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = R.rc(); let e = n; while (e > 0 && a[e - 1] === 0) e--; return decode(a.subarray(0, e)); },
        p3() { return [R.bd(), R.bd(), R.bd()]; },
        r2() { return [R.rd(), R.rd()]; },
        be() { return R.b() ? [0, 0, 1] : R.p3(); },
        bt() { return R.b() ? 0 : R.bd(); },
        count(max) { const n = R.bl(); if (!(n >= 0 && n <= (max || LIMIT))) throw new Error('개수'); return n; },
      };
      return R;
    };
    // 가리키는 번호(핸들): 절대 번호이거나 자기 번호 기준의 앞뒤
    const ref = (h, self) => (h.code === 6 ? self + 1 : h.code === 8 ? self - 1 : h.code === 10 ? self + h.v : h.code === 12 ? self - h.v : h.v);

    // ---- 파일 머리: 구역 위치 ----
    const le32 = o => u8[o] + u8[o + 1] * 256 + u8[o + 2] * 65536 + u8[o + 3] * 16777216;
    const nrec = le32(0x15), secs = {};
    if (!(nrec >= 3 && nrec <= 16)) throw new Error('DWG 파일 머리를 읽지 못했습니다.');
    for (let i = 0; i < nrec; i++) { const o = 0x19 + i * 9; secs[u8[o]] = { at: le32(o + 1), size: le32(o + 5) }; }
    if (!secs[2] || secs[2].at + secs[2].size > u8.length) throw new Error('DWG 파일이 잘렸습니다(객체 목록이 없음).');

    // ---- 클래스: 500번 이후 객체 번호의 이름 (건너뛸 때 무엇인지 알리려고) ----
    const classes = new Map();
    if (secs[1] && secs[1].at + 24 < u8.length) {
      try {
        const size = le32(secs[1].at + 16), r = reader((secs[1].at + 20) * 8), end = (secs[1].at + 20 + size) * 8;
        while (r.pos < end - 8 && classes.size < 5000) { const num = r.bs(); r.bs(); r.tv(); r.tv(); const name = r.tv(); r.b(); r.bs(); if (num >= 500) classes.set(num, name.replace(/\uE000\d+\uE001/g, '?')); }
      } catch (e) { /* 이름을 못 얻으면 '사용자 정의 객체'로 알린다 */ }
    }

    // ---- 객체 목록: 번호 → 파일 안 위치 ----
    const where = new Map();
    {
      let p = secs[2].at; const stop = p + secs[2].size;
      while (p + 2 <= stop) {
        const size = u8[p] << 8 | u8[p + 1], end = p + size; p += 2;
        if (size <= 2) break;
        let handle = 0, loc = 0;
        while (p < end) {
          let v = 0, sh = 0, c;
          do { c = u8[p++]; v += (c & 0x7f) * Math.pow(2, sh); sh += 7; } while (c & 0x80);
          handle += v;
          v = 0; sh = 0;
          for (;;) { c = u8[p++]; if (c & 0x80) { v += (c & 0x7f) * Math.pow(2, sh); sh += 7; } else { v += (c & 0x3f) * Math.pow(2, sh); if (c & 0x40) v = -v; break; } }
          loc += v;
          if (loc > 0 && loc < u8.length) where.set(handle, loc);
        }
        p = end + 2;   // 검사 값 2바이트
      }
    }
    if (!where.size) throw new Error('DWG 파일에서 객체를 찾지 못했습니다.');

    // ---- 객체 하나의 머리 ----
    const cache = new Map();
    const open = handle => {
      if (cache.has(handle)) return cache.get(handle);
      let o = null; const at = where.get(handle);
      if (at != null) {
        try {
          let p = at, size = 0, sh = 0, w;
          do { w = u8[p] | u8[p + 1] << 8; p += 2; size += (w & 0x7fff) * Math.pow(2, sh); sh += 15; } while (w & 0x8000);
          const r = reader(p * 8), type = r.bs(), bits = r.rl(); r.h();
          let n; while ((n = r.bs())) { r.h(); r.pos += n * 8; }   // 덧붙은 응용 자료는 넘긴다
          o = { handle, type, at: r.pos, hs: p * 8 + bits };
        } catch (e) { o = null; }
      }
      cache.set(handle, o); return o;
    };

    // ---- 표: 도면층, 블록, 선 종류, 문자 스타일, 치수 스타일 ----
    const layers = new Map(), blocks = new Map(), ltypes = new Map(), styles = new Map(), dimstyles = new Map();
    const notes = [], skipped = {}; const skip = t => { skipped[t] = (skipped[t] || 0) + 1; };
    const entry = o => {   // 표 항목의 공통 앞머리
      const r = reader(o.at), nreact = r.bl(), name = r.tv(); r.b(); r.bs(); r.b();
      const h = reader(o.hs); h.h(); for (let i = 0; i < nreact; i++) h.h(); h.h();
      return { r, h, name, at: x => ref(h.h(), o.handle) };
    };
    for (const handle of where.keys()) {
      const o = open(handle); if (!o) continue;
      try {
        if (o.type === 0x33) {
          const t = entry(o), flags = t.r.bs(), color = t.r.bs();
          t.h.h(); t.h.h(); const lt = ref(t.h.h(), handle);
          layers.set(handle, { name: t.name, frozen: !!(flags & 1), off: !!(flags & 2), color, lw: (flags >> 5) & 31, lt });
        } else if (o.type === 0x31) {
          const t = entry(o), r = t.r; r.b(); r.b(); const isx = r.b(), ovl = r.b(); r.b();
          const base = r.p3(); r.tv(); let ins = 0; while (r.rc()) ins++;
          t.h.h(); const blk = ref(t.h.h(), handle); let first = 0, last = 0;
          if (!isx && !ovl) { first = ref(t.h.h(), handle); last = ref(t.h.h(), handle); }
          blocks.set(handle, { name: t.name, base, first, last, blk, xref: !!(isx || ovl), buf: [] });
        } else if (o.type === 0x39) ltypes.set(handle, entry(o).name);
        else if (o.type === 0x35) styles.set(handle, entry(o).name);
        else if (o.type === 0x45) dimstyles.set(handle, entry(o).name);
      } catch (e) { /* 깨진 표 항목은 넘긴다 */ }
    }
    for (const l of layers.values()) l.ltname = ltypes.get(l.lt) || 'CONTINUOUS';
    // 이름 없는 블록(치수 그림 등)은 파일 안에서 모두 "*D"처럼 같은 이름이다. 서로 구별되게 번호를 붙인다
    { const used = new Set(); for (const b of blocks.values()) { let n = b.name, k = 0; while (used.has(n.toUpperCase())) n = b.name + (++k); used.add(n.toUpperCase()); b.name = n; } }

    // ---- 머리말 변수: 선 종류 축척과 현재 도면층 ----
    let ltscale = null, clayer = null, insunits = null; const marks = {};   // marks: 머리말 변수의 비트 자리 [시작, 끝] (저장할 때 그 자리만 바꿔 끼운다)
    try {
      const r = reader((secs[0].at + 20) * 8);
      for (let i = 0; i < 4; i++) r.bd(); for (let i = 0; i < 4; i++) r.tv(); r.bl(); r.bl(); r.h();
      for (let i = 0; i < 20; i++) r.b(); for (let i = 0; i < 27; i++) r.bs();
      let p0 = r.pos; const v = r.bd(); if (v > 0 && v < 1e9) { ltscale = v; marks.ltscale = [p0, r.pos]; }
      for (let i = 0; i < 20; i++) r.bd(); r.tv(); for (let i = 0; i < 8; i++) r.bl(); r.bs(); p0 = r.pos; marks.seed = r.h().v; marks.handseed = [p0, r.pos];
      p0 = r.pos; const l = layers.get(r.h().v); if (ltscale != null && l) { clayer = l.name; marks.clayer = [p0, r.pos]; }
      // 단위($INSUNITS)는 한참 뒤에 있다. 중간의 표 관리 객체 번호가 맞는 종류를 가리킬 때만 믿는다
      if (clayer != null) {
        const type = () => { const o = open(r.h().v); return o ? o.type : -1; };
        if (type() !== 0x35 || type() !== 0x39 || type() !== 0x45) throw new Error('header');  // 문자 스타일·선 종류·치수 스타일
        r.h();
        // 그 뒤 치수 변수들을 건너, 표 관리 객체 9개(블록·도면층·문자 스타일·선 종류·뷰·좌표계·뷰포트·응용·치수 스타일)의 번호가 연달아 나오는 자리를 찾는다
        const want = [0x30, 0x32, 0x34, 0x38, 0x3C, 0x3E, 0x40, 0x42, 0x44], from = r.pos; let ctl = [];
        for (let p = from; p < from + 30000 && ctl.length < 9; p++) {
          r.pos = p; ctl = [];
          try { for (let i = 0; i < 9; i++) { const t = type(); if (t !== want[i]) break; ctl.push(t); } } catch (e) { ctl = []; }
        }
        if (ctl.length === 9) {
          // 뷰포트 객체 머리 관리, 사전 3개, 문자 쌓기 2개, 하이퍼링크 기준·출력 스타일 이름, 사전 3개, 묶음 깃발 다음이 단위다
          r.h(); r.h(); r.h(); r.h(); r.bs(); r.bs(); r.tv(); r.tv(); r.h(); r.h(); r.h(); r.bl();
          p0 = r.pos; const u = r.bs(); if (u >= 0 && u <= 24) { insunits = u; marks.insunits = [p0, r.pos]; }
        }
      }
    } catch (e) { /* 못 읽으면 기본값 */ }

    if (opt && opt.internals) return { u8, reader, ref, secs, where, open, marks, layers, blocks, ltypes, styles };

    // ---- 객체 ----
    const seen = new Set();
    const common = o => {
      const r = reader(o.at);
      if (r.b()) { const n = r.rl(); r.pos += n * 8; }
      const c = { r, mode: r.bb(), nreact: r.count(100000), nolinks: r.b(), color: r.bs(), lts: r.bd(), ltf: r.bb(), psf: r.bb(), invis: r.bs(), lw: r.rc() };
      return c;
    };
    // 공통으로 딸린 번호들. 읽고 나면 c.h가 객체 종류별 번호의 첫 자리에 있다
    const links = (o, c) => {
      const h = reader(o.hs), at = () => ref(h.h(), o.handle);
      c.owner = c.mode === 0 ? at() : 0;
      for (let i = 0; i < c.nreact; i++) h.h();
      h.h();
      c.next = o.handle + 1;
      if (!c.nolinks) { at(); c.next = at(); }
      c.layer = at();
      c.lt = c.ltf === 3 ? at() : 0;
      if (c.psf === 3) h.h();
      c.h = h;
    };
    const head = (buf, type, c) => {
      const l = layers.get(c.layer);
      buf.push(0, type, 8, l ? l.name : '0');
      if (c.ltf === 3 && ltypes.get(c.lt)) buf.push(6, ltypes.get(c.lt)); else if (c.ltf === 1) buf.push(6, 'BYBLOCK'); else if (c.ltf === 2) buf.push(6, 'CONTINUOUS');
      if (c.color !== 256) buf.push(62, c.color);
      if (c.lw < LW.length) buf.push(370, LW[c.lw]);
      if (c.invis & 1) buf.push(60, 1);
    };
    const xyz = (buf, code, p) => { buf.push(code, p[0], code + 10, p[1]); if (p.length > 2) buf.push(code + 20, p[2]); };
    const ext = (buf, e) => { if (Math.abs(e[0]) > 1e-12 || Math.abs(e[1]) > 1e-12 || Math.abs(e[2] - 1) > 1e-12) buf.push(210, e[0], 220, e[1], 230, e[2]); };
    const clean = s => String(s).replace(/\r\n|\r|\n/g, ' ');

    // 줄지어 이어진 객체들을 차례로 돈다
    const walk = (first, last, fn) => {
      let h = first, guard = 0;
      while (h && guard++ < 5000000) {
        const o = open(h); if (!o || seen.has(h)) break;
        seen.add(h);
        const next = fn(o);
        if (h === last || !next) break;
        h = next;
      }
    };

    function textData(r, type) {
      const f = r.rc(), elev = f & 1 ? 0 : r.rd(), ins = r.r2();
      let al = null; if (!(f & 2)) al = [r.dd(ins[0]), r.dd(ins[1])];
      const e = r.be(); r.bt();
      const d = { elev, ins, al, e, obl: f & 4 ? 0 : r.rd(), rot: f & 8 ? 0 : r.rd(), h: r.rd(), wf: f & 16 ? 1 : r.rd(), text: r.tv(), gen: f & 32 ? 0 : r.bs(), ha: f & 64 ? 0 : r.bs(), va: f & 128 ? 0 : r.bs() };
      if (type !== 1) { d.tag = r.tv(); r.bs(); d.af = r.rc(); if (type === 3) d.prompt = r.tv(); }
      return d;
    }
    function textOut(buf, name, c, d, style) {
      head(buf, name, c);
      buf.push(10, d.ins[0], 20, d.ins[1], 30, d.elev, 40, d.h, 1, clean(d.text));
      if (d.rot) buf.push(50, d.rot * DEG);
      if (d.wf !== 1) buf.push(41, d.wf);
      if (d.obl) buf.push(51, d.obl * DEG);
      if (style) buf.push(7, style);
      if (d.gen) buf.push(71, d.gen);
      if (d.ha) buf.push(72, d.ha);
      if (d.al) buf.push(11, d.al[0], 21, d.al[1], 31, d.elev);
      ext(buf, d.e);
      if (name === 'TEXT') { if (d.va) buf.push(73, d.va); }
      else { if (name === 'ATTDEF') buf.push(3, clean(d.prompt || '')); buf.push(2, clean(d.tag || ''), 70, d.af || 0); if (d.va) buf.push(74, d.va); }
    }

    // 객체 하나를 읽어 buf에 DXF 기록으로 적는다. 다음 객체의 번호를 돌려준다
    function entity(o, buf) {
      let c;
      try { c = common(o); links(o, c); } catch (e) { skip('읽지 못한 객체'); return 0; }
      const r = c.r, t = o.type, h = c.h, at = () => ref(h.h(), o.handle);
      if (c.mode === 1) { skip('종이 공간 객체'); return c.next; }
      const rec = [];
      try {
        switch (t) {
          case 1: case 3: { const d = textData(r, t); textOut(rec, t === 1 ? 'TEXT' : 'ATTDEF', c, d, styles.get(at())); break; }
          case 7: case 8: {
            const ins = r.p3(), sf = r.bb(); let sx = 1, sy = 1, sz = 1;
            if (sf === 1) { sy = r.dd(1); sz = r.dd(1); } else if (sf === 2) { sx = sy = sz = r.rd(); } else if (sf === 0) { sx = r.rd(); sy = r.dd(sx); sz = r.dd(sx); }
            const rot = r.bd(), e = r.p3(), hasAtt = r.b();
            let grid = null; if (t === 8) grid = [r.bs(), r.bs(), r.bd(), r.bd()];
            const b = blocks.get(at());
            if (!b) { skip('INSERT(블록 없음)'); break; }
            head(rec, 'INSERT', c); rec.push(2, b.name); xyz(rec, 10, ins); rec.push(41, sx, 42, sy, 43, sz); if (rot) rec.push(50, rot * DEG);
            if (grid) rec.push(70, grid[0], 71, grid[1], 44, grid[2], 45, grid[3]);
            ext(rec, e);
            if (hasAtt) {
              const first = at(), last = at();
              walk(first, last, v => {
                let vc; try { vc = common(v); links(v, vc); } catch (x) { return 0; }
                if (v.type === 2) { try { const d = textData(vc.r, 2); textOut(rec, 'ATTRIB', vc, d, styles.get(ref(vc.h.h(), v.handle))); } catch (x) { skip('ATTRIB(읽지 못함)'); } }
                return vc.next;
              });
            }
            break;
          }
          case 0x0F: case 0x10: {
            let flags, sw = 0, ew = 0, elev = 0, e = [0, 0, 1];
            if (t === 0x0F) { flags = r.bs(); r.bs(); sw = r.bd(); ew = r.bd(); r.bt(); elev = r.bd(); e = r.be(); }
            else { r.rc(); flags = 8 | (r.rc() & 1); }
            const first = at(), last = at();
            head(rec, 'POLYLINE', c); rec.push(66, 1, 10, 0, 20, 0, 30, elev, 70, flags); if (sw) rec.push(40, sw); if (ew) rec.push(41, ew); ext(rec, e);
            const lname = rec[3];
            walk(first, last, v => {
              let vc; try { vc = common(v); links(v, vc); } catch (x) { return 0; }
              try {
                if (v.type === 0x0A) {
                  const q = vc.r, vf = q.rc(), p = q.p3(); let a = q.bd(), b2; if (a < 0) { a = -a; b2 = a; } else b2 = q.bd(); const bulge = q.bd();
                  rec.push(0, 'VERTEX', 8, lname); xyz(rec, 10, p); if (a) rec.push(40, a); if (b2) rec.push(41, b2); if (bulge) rec.push(42, bulge); rec.push(70, vf);
                } else if (v.type === 0x0B) { const q = vc.r, vf = q.rc(), p = q.p3(); rec.push(0, 'VERTEX', 8, lname); xyz(rec, 10, p); rec.push(70, vf | 32); }
              } catch (x) { /* 정점 하나를 못 읽으면 그 점만 뺀다 */ }
              return vc.next;
            });
            rec.push(0, 'SEQEND', 8, lname);
            break;
          }
          case 0x11: { const p = r.p3(), rad = r.bd(); r.bt(); const e = r.be(), a1 = r.bd(), a2 = r.bd(); head(rec, 'ARC', c); xyz(rec, 10, p); rec.push(40, rad, 50, a1 * DEG, 51, a2 * DEG); ext(rec, e); break; }
          case 0x12: { const p = r.p3(), rad = r.bd(); r.bt(); const e = r.be(); head(rec, 'CIRCLE', c); xyz(rec, 10, p); rec.push(40, rad); ext(rec, e); break; }
          case 0x13: {
            const flat = r.b(), x1 = r.rd(), x2 = r.dd(x1), y1 = r.rd(), y2 = r.dd(y1); let z1 = 0, z2 = 0; if (!flat) { z1 = r.rd(); z2 = r.dd(z1); }
            r.bt(); r.be(); head(rec, 'LINE', c); rec.push(10, x1, 20, y1, 30, z1, 11, x2, 21, y2, 31, z2); break;
          }
          case 0x14: case 0x15: case 0x16: case 0x17: case 0x18: case 0x19: case 0x1A: {
            const e = r.p3(), mid = r.r2(), elev = r.bd(), f1 = r.rc(), text = r.tv(); r.bd(); r.bd(); r.p3(); r.bd(); r.bs(); r.bs(); r.bd(); const meas = r.bd(); r.r2();
            const P = {}; let rot = 0, kind = 0;
            if (t === 0x14) { P[10] = r.p3(); P[13] = r.p3(); P[14] = r.p3(); r.rc(); kind = 6; }
            else if (t === 0x15) { P[13] = r.p3(); P[14] = r.p3(); P[10] = r.p3(); r.bd(); rot = r.bd(); kind = 0; }
            else if (t === 0x16) { P[13] = r.p3(); P[14] = r.p3(); P[10] = r.p3(); r.bd(); kind = 1; }
            else if (t === 0x17) { P[10] = r.p3(); P[13] = r.p3(); P[14] = r.p3(); P[15] = r.p3(); kind = 5; }
            else if (t === 0x18) { P[16] = r.r2(); P[13] = r.p3(); P[14] = r.p3(); P[15] = r.p3(); P[10] = r.p3(); kind = 2; }
            else if (t === 0x19) { P[10] = r.p3(); P[15] = r.p3(); r.bd(); kind = 4; }
            else { P[15] = r.p3(); P[10] = r.p3(); r.bd(); kind = 3; }
            const ds = dimstyles.get(at()), b = blocks.get(at());
            head(rec, 'DIMENSION', c); if (b) rec.push(2, b.name);
            xyz(rec, 10, P[10]); rec.push(11, mid[0], 21, mid[1], 31, elev, 70, kind | 32 | (f1 & 1 ? 0 : 128), 1, clean(text));
            for (const k of [13, 14, 15, 16]) if (P[k]) xyz(rec, k, P[k]);
            if (rot) rec.push(50, rot * DEG);
            rec.push(42, meas); if (ds) rec.push(3, ds); ext(rec, e);
            break;
          }
          case 0x1B: { const p = r.p3(); head(rec, 'POINT', c); xyz(rec, 10, p); break; }
          case 0x1F: case 0x20: {
            r.bt(); const elev = r.bd(), q = [r.r2(), r.r2(), r.r2(), r.r2()], e = r.be();
            head(rec, t === 0x1F ? 'SOLID' : 'TRACE', c); q.forEach((p, i) => rec.push(10 + i, p[0], 20 + i, p[1], 30 + i, elev)); ext(rec, e); break;
          }
          case 0x23: { const p = r.p3(), ax = r.p3(), e = r.p3(), ratio = r.bd(), a1 = r.bd(), a2 = r.bd(); head(rec, 'ELLIPSE', c); xyz(rec, 10, p); xyz(rec, 11, ax); ext(rec, e); rec.push(40, ratio, 41, a1, 42, a2); break; }
          case 0x24: {
            const sc = r.bl(), deg = r.bl(); let flags = 8; const knots = [], ctl = [], fit = [], wts = [];
            if (sc === 2) { r.bd(); r.p3(); r.p3(); const n = r.count(); for (let i = 0; i < n; i++) fit.push(r.p3()); }
            else if (sc === 1) {
              const rational = r.b(), closed = r.b(), periodic = r.b(); r.bd(); r.bd();
              const nk = r.count(), nc = r.count(), w = r.b(); flags |= (closed ? 1 : 0) | (periodic ? 2 : 0) | (rational ? 4 : 0);
              for (let i = 0; i < nk; i++) knots.push(r.bd());
              for (let i = 0; i < nc; i++) { ctl.push(r.p3()); if (w) wts.push(r.bd()); }
            } else throw new Error('spline');
            head(rec, 'SPLINE', c); rec.push(70, flags, 71, deg, 72, knots.length, 73, ctl.length, 74, fit.length);
            knots.forEach(k => rec.push(40, k)); ctl.forEach((p, i) => { xyz(rec, 10, p); if (wts.length) rec.push(41, wts[i]); }); fit.forEach(p => xyz(rec, 11, p));
            break;
          }
          case 0x2C: {
            const ins = r.p3(), e = r.p3(), xd = r.p3(), w = r.bd(), ht = r.bd(), att = r.bs(), dir = r.bs(); r.bd(); r.bd(); const text = r.tv();
            head(rec, 'MTEXT', c); xyz(rec, 10, ins); rec.push(40, ht, 41, w, 71, att, 72, dir, 1, clean(text)); const st = styles.get(at()); if (st) rec.push(7, st); ext(rec, e); xyz(rec, 11, xd);
            break;
          }
          case 0x2D: {
            r.b(); r.bs(); const path = r.bs(), n = r.count(), pts = []; for (let i = 0; i < n; i++) pts.push(r.p3());
            let arrow = 1; try { r.p3(); r.p3(); r.p3(); r.p3(); r.p3(); r.bd(); r.bd(); r.b(); arrow = r.b(); } catch (x) { arrow = 1; }
            head(rec, 'LEADER', c); rec.push(71, arrow, 72, path, 76, pts.length); pts.forEach(p => xyz(rec, 10, p));
            break;
          }
          case 0x4D: {
            const f = r.bs(), cw = f & 4 ? r.bd() : 0, elev = f & 8 ? r.bd() : 0; if (f & 2) r.bd(); const e = f & 1 ? r.p3() : [0, 0, 1];
            const n = r.count(), nb = f & 16 ? r.count() : 0, nw = f & 32 ? r.count() : 0, pts = [], bul = [], wid = [];
            for (let i = 0; i < n; i++) pts.push(i ? [r.dd(pts[i - 1][0]), r.dd(pts[i - 1][1])] : r.r2());
            for (let i = 0; i < nb; i++) bul.push(r.bd());
            for (let i = 0; i < nw; i++) wid.push([r.bd(), r.bd()]);
            head(rec, 'LWPOLYLINE', c); rec.push(90, n, 70, (f & 512 ? 1 : 0) | (f & 256 ? 128 : 0)); if (cw) rec.push(43, cw); if (elev) rec.push(38, elev);
            pts.forEach((p, i) => { rec.push(10, p[0], 20, p[1]); if (wid[i] && (wid[i][0] || wid[i][1])) rec.push(40, wid[i][0], 41, wid[i][1]); if (bul[i]) rec.push(42, bul[i]); });
            ext(rec, e);
            break;
          }
          case 0x4E: {
            const elev = r.bd(), e = r.p3(), name = r.tv(), solid = r.b(), assoc = r.b(), np = r.count(100000), body = []; let pixel = false;
            for (let i = 0; i < np; i++) {
              const pf = r.bl(); if (pf & 4) pixel = true; body.push(92, pf);
              if (!(pf & 2)) {
                const ne = r.count(); body.push(93, ne);
                for (let k = 0; k < ne; k++) {
                  const et = r.rc(); body.push(72, et);
                  if (et === 1) { const a = r.r2(), b = r.r2(); body.push(10, a[0], 20, a[1], 11, b[0], 21, b[1]); }
                  else if (et === 2) { const p = r.r2(), rad = r.bd(), a1 = r.bd(), a2 = r.bd(), ccw = r.b(); body.push(10, p[0], 20, p[1], 40, rad, 50, a1 * DEG, 51, a2 * DEG, 73, ccw); }
                  else if (et === 3) { const p = r.r2(), m = r.r2(), ratio = r.bd(), a1 = r.bd(), a2 = r.bd(), ccw = r.b(); body.push(10, p[0], 20, p[1], 11, m[0], 21, m[1], 40, ratio, 50, a1 * DEG, 51, a2 * DEG, 73, ccw); }
                  else if (et === 4) {
                    const deg = r.bl(), rat = r.b(), per = r.b(), nk = r.count(), nc = r.count(); body.push(94, deg, 73, rat, 74, per, 95, nk, 96, nc);
                    for (let j = 0; j < nk; j++) body.push(40, r.bd());
                    for (let j = 0; j < nc; j++) { const p = r.r2(); body.push(10, p[0], 20, p[1]); if (rat) body.push(42, r.bd()); }
                  } else throw new Error('hatch');
                }
              } else {
                const hasB = r.b(), closed = r.b(), nv = r.count(); body.push(72, hasB, 73, closed, 93, nv);
                for (let k = 0; k < nv; k++) { const p = r.r2(); body.push(10, p[0], 20, p[1]); if (hasB) body.push(42, r.bd()); }
              }
              body.push(97, r.count(100000) * 0);   // 경계 원본 객체 번호는 옮기지 않는다
            }
            const style = r.bs(), ptype = r.bs(); let ang = 0, scale = 1, dbl = 0, nl = 0; const lines = [];
            if (!solid) {
              ang = r.bd(); scale = r.bd(); dbl = r.b(); nl = r.bs();
              for (let i = 0; i < nl; i++) { const a = r.bd(), bx = r.bd(), by = r.bd(), ox = r.bd(), oy = r.bd(), nd = r.bs(), ds = []; for (let k = 0; k < nd; k++) ds.push(r.bd()); lines.push(53, a * DEG, 43, bx, 44, by, 45, ox, 46, oy, 79, nd); ds.forEach(d => lines.push(49, d)); }
            }
            head(rec, 'HATCH', c); rec.push(10, 0, 20, 0, 30, elev); ext(rec, e); rec.push(2, name, 70, solid, 71, assoc, 91, np); for (const v of body) rec.push(v);
            rec.push(75, style, 76, ptype); if (!solid) { rec.push(52, ang * DEG, 41, scale, 77, dbl, 78, nl); for (const v of lines) rec.push(v); }
            rec.push(98, 0);
            break;
          }
          default: skip(NAMES[t] || (t >= 500 ? (classes.get(t) || '사용자 정의 객체') : '그 밖의 객체'));
        }
      } catch (e) { skip('읽지 못한 객체'); rec.length = 0; }
      for (const v of rec) buf.push(v);
      return c.next;
    }

    // ---- 블록과 모형 공간 ----
    const msp = [];
    for (const b of blocks.values()) {
      const up = b.name.toUpperCase(); b.model = up === '*MODEL_SPACE'; b.paper = up.startsWith('*PAPER_SPACE');
      if (b.xref) { skip('외부 참조 블록'); continue; }
      if (b.paper) { walk(b.first, b.last, o => { let c; try { c = common(o); links(o, c); } catch (e) { return 0; } if (TOP.has(o.type)) skip('종이 공간 객체'); return c.next; }); continue; }
      walk(b.first, b.last, o => entity(o, b.model ? msp : b.buf));
    }
    // 줄에서 빠진 객체가 있으면 주인을 보고 마저 넣는다
    for (const handle of where.keys()) {
      if (seen.has(handle)) continue;
      const o = open(handle); if (!o || !TOP.has(o.type)) continue;
      let c; try { c = common(o); links(o, c); } catch (e) { continue; }
      seen.add(handle);
      if (c.mode === 2) entity(o, msp); else if (c.mode === 0 && blocks.get(c.owner) && !blocks.get(c.owner).paper) entity(o, blocks.get(c.owner).model ? msp : blocks.get(c.owner).buf);
    }

    // ---- DXF 글자로 적기 ----
    const out = [];
    const put = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(String(a[i]), String(a[i + 1])); };
    put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015');
    if (ltscale != null) put(9, '$LTSCALE', 40, ltscale);
    if (clayer != null) put(9, '$CLAYER', 8, clayer);
    if (insunits != null) put(9, '$INSUNITS', 70, insunits);
    put(0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.size);
    for (const l of layers.values()) { put(0, 'LAYER', 2, l.name, 70, l.frozen ? 1 : 0, 62, l.off ? -Math.abs(l.color || 7) : l.color, 6, l.ltname); if (l.lw < LW.length) put(370, LW[l.lw]); }
    put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
    for (const b of blocks.values()) {
      if (b.model || b.paper || b.xref) continue;
      put(0, 'BLOCK', 8, '0', 2, b.name, 70, 0, 10, b.base[0], 20, b.base[1], 30, b.base[2], 3, b.name);
      for (const v of b.buf) out.push(String(v)); put(0, 'ENDBLK', 8, '0');
    }
    put(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'); for (const v of msp) out.push(String(v)); put(0, 'ENDSEC', 0, 'EOF');

    const sk = Object.keys(skipped);
    if (sk.length) notes.push('DWG에서 건너뛴 것: ' + sk.map(k => `${k} ${skipped[k]}개`).join(', '));
    const done = settle(out.join('\n') + '\n');
    if (done.korean) notes.push(`DWG 머리의 코드 페이지 표시(${codepage}번)와 달리 글자가 한글로 읽혀 한글로 열었습니다.`);
    if (unsure) notes.push('이 DWG는 글자의 코드 페이지가 한국어로 적혀 있지 않아 적힌 대로 읽었습니다. 한글이 깨져 보이면 캐드에서 DXF로 저장해 여세요.');
    return { text: done.text, notes, version: VERS[ver], units: insunits };
  }

  const api = { dwgToDXF, isDWG: u8 => !!u8 && u8.length >= 6 && /^(AC10\d\d|AC\d\.\d|MC0\.0)/.test(String.fromCharCode(...u8.subarray(0, 6))) };
  if (typeof SC !== 'undefined' && SC) { SC.dwgToDXF = dwgToDXF; SC.isDWG = api.isDWG; }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
