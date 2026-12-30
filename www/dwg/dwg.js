// DWG 읽기·쓰기 (독립 부품). 읽기: DWG 바이트 → 같은 내용의 DXF 글자. 쓰기: DXF 글자 → 2000 판 DWG 바이트.
// DeCAD 본체와는 dwgToDXF(바이트) → { text, notes, version }, dxfToDWG(DXF 글자, opt) → { bytes, notes } 둘로만 이어진다. 본체 없이 Node에서도 돈다.
// 공개된 DWG 구조 설명 문서만 보고 새로 짠 것이다(다른 프로그램의 코드를 옮기지 않았다).
// 지금 읽는 판: R13 (AC1012), R14 (AC1014), 2000·2000i·2002 (AC1015), 2004·2005·2006 (AC1018), 2007·2008·2009 (AC1021), 2010·2011·2012 (AC1024), 2013~2017 (AC1027), 2018 판부터 지금까지(AC1032, 2018~2027 판이 모두 이 형식). 2D 객체와 도면층·블록만 읽고, 3D·종이 공간·사용자 정의 객체는 건너뛴다.
// 2004 판·2010 판부터(아래 R18)와 2007 판(아래 R21)은 구역을 풀어 객체 바이트를 얻은 뒤 같은 객체 읽기를 쓰고, 판마다 다른 항목만 갈라 읽는다:
// sect(2004 판부터): 색(CMC·ENC), 확장 사전 없음 비트, 앞뒤 고리 대신 딸린 객체 목록, 그러데이션 해치. u16(2007 판부터): 문자열 흐름(UTF-16), 재질·그림자.
// v24(2010 판부터): 객체 머리의 핸들 비트 수(MC)·객체 종류(OT), 그림 크기 BLL, 화면 스타일 깃발. v27(2013 판부터): DS 자료 깃발, 머리말 REQUIREDVERSIONS, 스플라인 깃발.
// v32(2018 판부터, 구조는 2013 판과 같음): 머리말 크기 뒤 4바이트가 늘 있음, 속성의 속성 종류와 여러 줄 속성(품은 MTEXT).
(function () {
  'use strict';
  const VERS = { AC1001: 'R2.2', AC1002: 'R2.5', AC1003: 'R2.6', AC1004: 'R9', AC1006: 'R10', AC1009: 'R11·R12', AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018' };
  const LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  // 머리 0x13의 코드 페이지 번호 (DWG 공개 구조 설명의 번호표)
  const CP = { 2: 'iso-8859-1', 3: 'iso-8859-2', 4: 'iso-8859-3', 5: 'iso-8859-4', 6: 'iso-8859-5', 7: 'iso-8859-6', 8: 'iso-8859-7', 9: 'iso-8859-8', 10: 'iso-8859-9', 22: 'shift_jis', 23: 'macintosh', 24: 'big5', 25: 'euc-kr', 27: 'ibm866', 28: 'windows-1250', 29: 'windows-1251', 30: 'windows-1252', 31: 'gbk', 32: 'windows-1253', 33: 'windows-1254', 34: 'windows-1255', 35: 'windows-1256', 36: 'windows-1257', 37: 'windows-874', 38: 'shift_jis', 39: 'gbk', 40: 'euc-kr', 41: 'big5', 44: 'windows-1258' };
  const CJK = new Set([22, 24, 25, 31, 38, 39, 40, 41]);
  const DEG = 180 / Math.PI;
  const NAMES = { 0x1C: '3DFACE', 0x1D: 'POLYLINE(면)', 0x1E: 'POLYLINE(면)', 0x21: 'SHAPE', 0x22: 'VIEWPORT', 0x25: 'REGION', 0x26: '3DSOLID', 0x27: 'BODY', 0x2E: 'TOLERANCE', 0x2F: 'MLINE', 0x4A: 'OLE2FRAME' };
  // 블록이나 모형 공간의 객체 줄에 직접 놓이는 객체 종류 (정점·끝 표시·블록 머리 같은 딸린 것은 뺀다)
  // 도형 객체 번호 (R13·R14 객체 머리에서 그림 자료가 있는지 가리는 데 쓴다): 1~0x29, 0x2C~0x2F, 0x4A, 0x4D, 0x4E
  const ENT = new Set([...Array.from({ length: 0x29 }, (v, i) => i + 1), 0x2C, 0x2D, 0x2E, 0x2F, 0x4A, 0x4D, 0x4E, 0x1F2]);   // 0x1F2: 프록시 도형(그림 자료 깃발이 있다)
  const TOP = new Set([1, 3, 7, 8, 0x0F, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x1B, 0x1F, 0x20, 0x23, 0x24, 0x2C, 0x2D, 0x4D, 0x4E]);
  const LIMIT = 2000000;   // 한 객체 안의 점·마디 수 상한 (깨진 파일에서 끝없이 도는 것을 막는다)

  // =====================================================================
  // 2007 판(AC1021) 파일 구조. 공개 명세 5장의 설명대로: 머리 블록(0x80)과 시스템 페이지는 RS(255,239) 묶음,
  // 자료 페이지는 RS(255,251) 묶음으로 바이트가 엇갈려 적혀 있고, 그 안은 LZ77 변형으로 압축되어 있다.
  // 오류 정정(패리티)은 쓰지 않고 데이터 바이트만 꺼낸다.
  const R21 = (function () {
    const i64 = (u, o) => {   // 8바이트 부호 있는 정수 (2^53 안의 값만 쓴다)
      const lo = u[o] + u[o + 1] * 256 + u[o + 2] * 65536 + u[o + 3] * 16777216, hi = u[o + 4] + u[o + 5] * 256 + u[o + 6] * 65536 + u[o + 7] * 16777216;
      return hi >= 0x80000000 ? -((0xffffffff - hi) * 4294967296 + (0xffffffff - lo) + 1) : hi * 4294967296 + lo;
    };
    const bad = () => new Error('2007 판 DWG의 구조를 읽지 못했습니다(파일이 잘렸거나 깨졌습니다).');
    const PAGE = 0x100000;
    // blocks개 묶음, 묶음마다 k바이트: 파일에는 묶음들의 j번째 바이트가 차례로 붙어 있다
    function deinterleave(src, off, blocks, k) {
      if (off + blocks * k > src.length) throw bad();
      const out = new Uint8Array(blocks * k);
      for (let i = 0; i < blocks; i++) for (let j = 0; j < k; j++) out[i * k + j] = src[off + j * blocks + i];
      return out;
    }
    // 글자 복사 순서표: 길이 n(1~32)의 덩어리를 [크기, 원본 위치]로 나눈 차례. 나눈 덩어리도 같은 표로 다시 나눈다
    const ORDER = [null, [[1, 0]], [[1, 1], [1, 0]], [[1, 2], [1, 1], [1, 0]], [[1, 0], [1, 1], [1, 2], [1, 3]], [[1, 4], [4, 0]], [[1, 5], [4, 1], [1, 0]], [[2, 5], [4, 1], [1, 0]], [[4, 0], [4, 4]],
      [[1, 8], [8, 0]], [[1, 9], [8, 1], [1, 0]], [[2, 9], [8, 1], [1, 0]], [[4, 8], [8, 0]], [[1, 12], [4, 8], [8, 0]], [[1, 13], [4, 9], [8, 1], [1, 0]], [[2, 13], [4, 9], [8, 1], [1, 0]], [[8, 8], [8, 0]],
      [[8, 9], [1, 8], [8, 0]], [[1, 17], [16, 1], [1, 0]], [[3, 16], [16, 0]], [[4, 16], [16, 0]], [[1, 20], [4, 16], [16, 0]], [[2, 20], [4, 16], [16, 0]], [[3, 20], [4, 16], [16, 0]], [[8, 16], [16, 0]],
      [[8, 17], [1, 16], [16, 0]], [[1, 25], [8, 17], [1, 16], [16, 0]], [[2, 25], [8, 17], [1, 16], [16, 0]], [[4, 24], [8, 16], [16, 0]], [[1, 28], [4, 24], [8, 16], [16, 0]], [[2, 28], [4, 24], [8, 16], [16, 0]],
      [[1, 30], [4, 26], [8, 18], [16, 2], [2, 0]], [[16, 16], [16, 0]]];
    function decompress(src, from, len, outLen) {
      const dst = new Uint8Array(outLen), end = Math.min(from + len, src.length);
      let i = from, o = 0;
      const put = (m, a) => { if (m === 1) { if (o >= outLen || a >= end) throw bad(); dst[o++] = src[a]; return; } for (const [sz, at] of ORDER[m]) put(sz, a + at); };
      const lit = n => { while (n > 0) { const m = n >= 32 ? 32 : n; put(m, i); i += m; n -= m; } };
      let op = src[i++], length = 0, off = 0;
      if ((op & 0xf0) === 0x20) { i += 2; length = src[i++] & 7; }
      const ins = () => {
        switch (op >> 4) {
          case 0: length = (op & 0xf) + 0x13; off = src[i++]; op = src[i++]; length += (op >> 3) & 0x10; off = ((op & 0x78) << 5) + 1 + off; break;
          case 1: length = (op & 0xf) + 3; off = src[i++]; op = src[i++]; off = ((op & 0xf8) << 5) + 1 + off; break;
          case 2: off = src[i] | src[i + 1] << 8; i += 2; length = op & 7;
            if (!(op & 8)) { op = src[i++]; length += op & 0xf8; }
            else { off++; length += src[i++] << 3; op = src[i++]; length += ((op & 0xf8) << 8) + 0x100; }
            break;
          default: length = op >> 4; off = op & 15; op = src[i++]; off = ((op & 0xf8) << 1) + off + 1;
        }
      };
      while (i < end) {
        if (length === 0) {
          length = op + 8;
          if (length === 0x17) { let n = src[i++]; length += n; if (n === 0xff) { do { n = src[i] | src[i + 1] << 8; i += 2; length += n; } while (n === 0xffff && i < end); } }
        }
        lit(length);
        if (i >= end) break;
        op = src[i++]; ins();
        for (;;) {
          if (off > o || o + length > outLen) throw bad();
          for (let t = 0; t < length; t++, o++) dst[o] = dst[o - off];
          length = op & 7;
          if (length || i >= end) break;
          op = src[i++];
          if (!(op >> 4)) break;
          if (op >> 4 === 15) op &= 15;
          ins();
        }
      }
      return dst;
    }
    // 시스템 페이지: 압축된 자료(8바이트로 맞춤)를 factor번 되풀어 239바이트 묶음으로 엇갈려 적은 것
    function sysPage(u, at, comp, uncomp, factor) {
      if (!(comp > 0 && uncomp > 0 && factor > 0 && factor < 64 && comp < 1e8 && uncomp < 1e8)) throw bad();
      const blocks = Math.ceil(((comp + 7) & ~7) * factor / 239), d = deinterleave(u, at, blocks, 239);
      return comp < uncomp ? decompress(d, 0, comp, uncomp) : d.subarray(0, uncomp);
    }
    function sections(u) {
      if (u.length < 0x480) throw bad();
      const hd = deinterleave(u, 0x80, 3, 239), cl = hd[0x18] | hd[0x19] << 8 | hd[0x1a] << 16 | hd[0x1b] << 24;
      const H = cl < 0 ? hd.subarray(0x20, 0x20 + 0x110) : decompress(hd, 0x20, cl, 0x110);
      const F = k => i64(H, k);
      const pm = sysPage(u, 0x480 + F(0x38), F(0x50), F(0x58), F(0x18));
      const pages = new Map(); let off = 0;
      for (let p = 0; p + 16 <= pm.length; p += 16) { const size = i64(pm, p), id = i64(pm, p + 8); if (!(size >= 0)) throw bad(); if (id > 0) pages.set(id, 0x480 + off); off += size; }
      const smAt = pages.get(F(0xC0)); if (smAt == null) throw bad();
      const sm = sysPage(u, smAt, F(0xB0), F(0xC8), F(0xD8));
      const secs = []; let p = 0;
      while (p + 64 <= sm.length) {
        const s = { size: i64(sm, p), max: i64(sm, p + 8), encoding: i64(sm, p + 48), hash: i64(sm, p + 24), comp: i64(sm, p + 16), crypt: i64(sm, p + 40), npages: i64(sm, p + 56), pages: [] }, nlen = i64(sm, p + 32);
        p += 64;
        // 페이지 하나는 많아야 PAGE바이트(실제 파일은 0xf800), 구역 크기는 페이지 수 x PAGE를 넘지 못한다: 깨진 숫자로 큰 메모리를 잡지 않게
        if (!(nlen >= 0 && nlen < 512 && s.npages >= 0 && s.npages <= pages.size && s.size >= 0 && s.size <= s.npages * PAGE)) throw bad();
        // 이름 길이는 바이트 수(끝의 0 두 바이트 포함). 명세의 '글자 수'와 달리 실제 파일은 이렇게 적는다(관찰)
        let name = ''; for (let k = 0; k + 1 < nlen; k += 2) { const c = sm[p + k] | sm[p + k + 1] << 8; if (!c) break; name += String.fromCharCode(c); }
        p += nlen; s.name = name;
        for (let k = 0; k < s.npages; k++, p += 56) { if (p + 56 > sm.length) throw bad(); s.pages.push({ off: i64(sm, p), id: i64(sm, p + 16), usize: i64(sm, p + 24), csize: i64(sm, p + 32) }); }
        secs.push(s);
      }
      return { pages, secs, broken: {} };
    }
    // 구역 하나를 이어 붙인 바이트로 (빠진 페이지 자리는 0). 깨진 페이지는 0으로 두고 info.broken에 센다
    function sectionData(u, info, name) {
      const s = info.secs.find(x => x.name === name); if (!s) return null;
      const out = new Uint8Array(s.size);
      for (const pg of s.pages) {
        try { page(u, info, s, pg, out); } catch (e) { info.broken[name] = (info.broken[name] || 0) + 1; }
      }
      return out;
    }
    function page(u, info, s, pg, out) {
      {
        const at = info.pages.get(pg.id); if (at == null || !(pg.csize > 0 && pg.usize > 0 && pg.csize <= PAGE * 2 && pg.usize <= PAGE && pg.off >= 0)) throw bad();
        const d = s.encoding === 4 ? deinterleave(u, at, Math.ceil(((pg.csize + 7) & ~7) / 251), 251) : u.subarray(at, at + pg.csize);
        if (d.length < pg.csize) throw bad();
        const plain = pg.csize < pg.usize ? decompress(d, 0, pg.csize, pg.usize) : d.subarray(0, pg.usize);
        if (pg.off < out.length) out.set(plain.subarray(0, Math.min(plain.length, out.length - pg.off)), pg.off);
      }
    }
    return { deinterleave, decompress, sections, sectionData };
  })();

  // 2004 판(AC1018) 파일 구조. 공개 명세 4장의 설명대로: 파일 머리(0x80부터 0x6C바이트)는 난수열(시작값 1)과 XOR로 가려져 있고,
  // 그 안의 페이지 목록·구역 목록은 시스템 페이지(20바이트 머리 + LZ77 압축), 구역 자료는 자료 페이지(32바이트 머리를 주소로 가리고 + 압축)다.
  // 페이지마다 머리와 자료의 검사값(명세의 Adler 비슷한 합)을 확인하고, 맞지 않는 페이지는 깨진 것으로 센다.
  const R18 = (function () {
    const bad = () => new Error('2004 판 DWG의 구조를 읽지 못했습니다(파일이 잘렸거나 깨졌습니다).');
    const le = (b, o) => { if (o < 0 || o + 4 > b.length) throw bad(); return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0; };
    const le8 = (b, o) => le(b, o) + le(b, o + 4) * 4294967296;
    const MAXPAGE = 0x10000;   // 읽는 구역(머리말·클래스·핸들·객체)의 페이지 하나를 푼 크기 상한 (실제 파일은 0x7400)
    const READ = /^AcDb:(Header|Classes|Handles|AcDbObjects)$/;   // 우리가 실제로 푸는 구역. 미리보기처럼 읽지 않는 구역은 크기가 커도 파일을 거절하지 않는다
    // 검사값: 두 합(모듈로 0xFFF1)을 0x15B0바이트마다 줄인다. seed의 아래 16비트가 첫 합, 위 16비트가 둘째 합
    function checksum(seed, b, from, n) {
      let s1 = seed & 0xffff, s2 = seed >>> 16, i = from;
      while (n > 0) { const c = Math.min(0x15b0, n); n -= c; for (let k = 0; k < c; k++) { s1 += b[i++]; s2 += s1; } s1 %= 0xfff1; s2 %= 0xfff1; }
      return ((s2 << 16) | s1) >>> 0;
    }
    // LZ77 (2004 판 변형). 명령 바이트 op:
    //  0x00~0x0F (처음, 또는 복사 뒤 덧글자 수가 0일 때): 글자 (op&0xF)+3개 (0이면 0x0F에 뒤따르는 0마다 0xFF, 끝 바이트를 더함)
    //  0x10~0x1F: 길이 (op&7)+2 (0이면 긴 길이+9), 거리 (두 바이트)+0x3FFF, op&8이면 거리에 0x4000을 더함. 0x11은 끝
    //    (명세 표는 0x12~0x1F를 (op&0xF)+2로 적지만, 실제 파일(DWG_2004 샘플의 구역 목록)은 이렇게 적혀 있다: 관찰)
    //  0x20: 길이 긴 길이+0x21, 0x21~0x3F: 길이 op-0x1E, 거리 (두 바이트)
    //  0x40~0xFF: 길이 (op>>4)-1, 거리 ((op>>2)&3) | (다음 바이트<<2), 덧글자 op&3
    //  두 바이트: 거리 (b1>>2) | (b2<<6), 덧글자 수 b1&3. 복사는 (풀린 끝 - 거리 - 1)부터
    function decompress(src, from, len, outLen) {
      const dst = new Uint8Array(outLen), end = Math.min(from + len, src.length); let i = from, o = 0;
      const next = () => { if (i >= end) throw bad(); return src[i++]; };
      const longLen = () => { let n = 0, b; while ((b = next()) === 0) n += 0xff; return n + b; };
      const litLen = op => { let n = op & 0x0f; if (n === 0) n = 0x0f + longLen(); return n + 3; };
      const lit = n => { if (o + n > outLen || i + n > end) throw bad(); dst.set(src.subarray(i, i + n), o); i += n; o += n; };
      let op = next();
      if ((op & 0xf0) === 0) { lit(litLen(op)); op = next(); }
      for (;;) {
        let n, off, add = 0;
        const two = () => { const a = next(), b = next(); add = a & 3; return (a >> 2) | (b << 6); };
        if (op === 0x11) break;
        if (op >= 0x40) { n = (op >> 4) - 1; off = ((op >> 2) & 3) | (next() << 2); add = op & 3; }
        else if (op >= 0x21) { n = op - 0x1e; off = two(); }
        else if (op === 0x20) { n = longLen() + 0x21; off = two(); }
        else if (op >= 0x10) { const L = op & 7; n = L ? L + 2 : longLen() + 9; off = two() + 0x3fff + ((op & 8) << 11); }
        else throw bad();
        if (off + 1 > o || o + n > outLen) throw bad();
        for (let k = 0; k < n; k++, o++) dst[o] = dst[o - off - 1];
        if (add) lit(add);
        op = next();
        if (!add && (op & 0xf0) === 0) { lit(litLen(op)); op = next(); }
      }
      return o === outLen ? dst : dst.subarray(0, o);
    }
    // 파일 머리: 0x80부터 0x6C바이트, 난수열 s = s*0x343FD + 0x269EC3 의 (s>>16)&0xFF 와 XOR
    function fileHeader(u) {
      if (u.length < 0x100) throw bad();
      const H = new Uint8Array(0x6c); let s = 1;
      for (let i = 0; i < 0x6c; i++) { s = (Math.imul(s, 0x343fd) + 0x269ec3) >>> 0; H[i] = u[0x80 + i] ^ ((s >>> 16) & 0xff); }
      if (String.fromCharCode(...H.subarray(0, 11)) !== 'AcFssFcAJMB') throw bad();
      return H;
    }
    // 시스템 페이지: 종류(RL), 푼 크기, 압축 크기, 압축 방식(2), 검사값 + 압축 자료. 검사값은 검사값 칸을 0으로 둔 머리 20바이트부터 자료까지
    function sysPage(u, at, type) {
      const t = le(u, at), dsize = le(u, at + 4), csize = le(u, at + 8), ck = le(u, at + 16);
      if (t !== type || !(dsize > 0 && dsize <= 0x1000000 && csize > 0 && at + 20 + csize <= u.length)) throw bad();
      const head = u.slice(at, at + 20); head.fill(0, 16, 20);
      if (checksum(checksum(0, head, 0, 20), u, at + 20, csize) !== ck) throw bad();
      const d = decompress(u, at + 20, csize, dsize); if (d.length !== dsize) throw bad();
      return d;
    }
    function sections(u) {
      const H = fileHeader(u);
      // 페이지 목록: (번호, 크기) 짝. 주소는 0x100부터 크기를 차례로 더한다. 번호가 음수인 빈 페이지는 16바이트가 더 붙는다
      const pm = sysPage(u, le8(H, 0x54) + 0x100, 0x41630e3b);
      const pages = new Map(); let addr = 0x100;
      for (let p = 0; p + 8 <= pm.length;) {
        const num = le(pm, p) | 0, size = le(pm, p + 4); p += 8;
        if (num < 0) p += 16; else pages.set(num, { at: addr, size });
        addr += size;
      }
      const sm = pages.get(le(H, 0x5c)); if (!sm) throw bad();
      const S = sysPage(u, sm.at, 0x4163003b), nd = le(S, 0);
      if (!(nd >= 0 && nd < 1000)) throw bad();
      const secs = []; let p = 20;
      for (let k = 0; k < nd; k++) {
        if (p + 96 > S.length) throw bad();
        const s = { size: le8(S, p), npages: le(S, p + 8), max: le(S, p + 12), comp: le(S, p + 20), id: le(S, p + 24), crypt: le(S, p + 28), pages: [] };
        let name = ''; for (let q = 0; q < 64 && S[p + 32 + q]; q++) name += String.fromCharCode(S[p + 32 + q]);
        s.name = name; p += 96;
        // 깨진 숫자로 큰 메모리를 잡지 않게(읽는 구역만): 페이지 수는 파일의 페이지 수를, 구역 크기는 페이지 수 x 페이지 크기와 파일 크기의 64배를 넘지 못한다
        // (구역 크기 제한: 실제 압축률은 2배 안팎이라 64배면 넉넉하다). 읽지 않는 구역은 맞지 않으면 목록에서 뺄 뿐 파일을 거절하지 않는다
        if (!(s.npages >= 0 && p + 16 * s.npages <= S.length)) throw bad();
        const ok = s.npages <= pages.size && s.max > 0 && s.max <= MAXPAGE && s.size <= s.npages * s.max && s.size <= u.length * 64 + MAXPAGE;
        if (!ok && READ.test(name)) throw bad();
        for (let q = 0; q < s.npages; q++, p += 16) s.pages.push({ num: le(S, p), csize: le(S, p + 4), off: le8(S, p + 8) });
        if (ok || name === 'AcDb:Security') secs.push(s);
      }
      return { pages, secs, broken: {} };
    }
    // 자료 페이지: 머리 32바이트를 (0x4164536B ^ 주소)로 RL마다 XOR. 종류, 구역 번호, 압축 크기, 푼 크기, 시작 위치(8), 머리 검사값, 자료 검사값.
    // 자료 검사값은 압축 자료의 합(시작값 0), 머리 검사값은 머리 검사값 칸만 0으로 둔 머리 32바이트의 합(시작값 = 자료 검사값)
    function page(u, info, s, pg, out) {
      const loc = info.pages.get(pg.num); if (!loc || loc.size < 32) throw bad();
      const at = loc.at, mask = (0x4164536b ^ at) >>> 0, h = new Uint8Array(32);
      for (let q = 0; q < 32; q += 4) { const v = (le(u, at + q) ^ mask) >>> 0; h[q] = v & 255; h[q + 1] = (v >>> 8) & 255; h[q + 2] = (v >>> 16) & 255; h[q + 3] = v >>> 24; }
      const f = k => le(h, k * 4), csize = f(2);
      // 압축 자료는 페이지 목록이 정한 그 페이지 자리 안에 있어야 한다(자리끼리는 겹치지 않으므로, 구역 하나를 푸는 일이 파일 크기에 비례하는 데서 그친다)
      if (f(0) !== 0x4163043b || f(1) !== s.id || !(csize > 0 && 32 + csize <= loc.size && at + 32 + csize <= u.length)) throw bad();
      const dck = checksum(0, u, at + 32, csize), hck = f(6), want0 = f(7); h.fill(0, 24, 28);
      if (dck !== want0 || checksum(dck, h, 0, 32) !== hck) throw bad();
      const want = Math.min(s.max, s.size - pg.off); if (!(want > 0)) throw bad();
      const plain = s.comp === 2 ? decompress(u, at + 32, csize, s.max) : u.subarray(at + 32, at + 32 + Math.min(csize, want));
      if (plain.length < want) throw bad();
      out.set(plain.subarray(0, Math.min(plain.length, out.length - pg.off)), pg.off);
    }
    // 구역 하나를 이어 붙인 바이트로. 깨진 페이지 자리는 0으로 두고 info.broken에 센다
    function sectionData(u, info, name) {
      const s = info.secs.find(x => x.name === name); if (!s) return null;
      const out = new Uint8Array(s.size);
      // 같은 페이지나 같은 자리를 되풀이해 가리키는 항목, 구역 크기로 보아 많을 수 없는 수의 페이지는 풀지 않고 깨진 것으로 센다
      // (조작된 작은 파일이 같은 페이지를 수천 번 풀게 해 오래 멈추지 않게)
      const nums = new Set(), offs = new Set(), most = Math.ceil(s.size / s.max) + 1; let n = 0;
      for (const pg of s.pages) {
        try {
          if (!(pg.off >= 0 && pg.off < s.size) || nums.has(pg.num) || offs.has(pg.off) || ++n > most) throw bad();
          nums.add(pg.num); offs.add(pg.off); page(u, info, s, pg, out);
        } catch (e) { info.broken[name] = (info.broken[name] || 0) + 1; }
      }
      return out;
    }
    return { READ, checksum, decompress, fileHeader, sections, sectionData };
  })();

  function dwgToDXF(input, opt) {
    try { return dwgRead(input, opt); }
    catch (e) {
      const m = String(e && e.message || e);
      if (/[가-힣]/.test(m)) throw e;
      throw new Error(`DWG 파일을 읽지 못했습니다. 파일이 깨졌거나 너무 큽니다(${m}).`);
    }
  }
  function dwgRead(input, opt) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const ver = String.fromCharCode(...u8.subarray(0, 6));
    if (/^(MC0\.0|AC\d\.\d)/.test(ver)) throw new Error('아주 오래된 판(R2.6 이전)의 DWG라 읽지 못합니다. 캐드에서 2000 판 DWG나 DXF로 저장한 뒤 여세요.');
    if (!/^AC10\d\d$/.test(ver)) throw new Error('DWG 파일이 아닙니다.');
    // 판 깃발: v18 2004~2006 판, v21 2007~2009 판, v24 2010 판부터(2010·2013·2018 판), v27 2013 판부터(2013·2018 판), v32 2018 판부터
    // 2018 판(AC1032)은 2013 판과 구조가 같다(공개 명세 8장). 다른 것: 머리말 크기 뒤 4바이트가 늘 있음, 속성(ATTRIB·ATTDEF)의 속성 종류(RC)와 여러 줄 속성,
    // 여러 줄 문자(MTEXT) 끝의 단 자료, 다중선 스타일의 선 종류 핸들, 프록시 객체 머리. 이 중 디캐드가 읽는 자리에 걸리는 것은 앞의 둘뿐이다
    // 파일 그릇: 2007 판만 R21(오류 정정 묶음), 2004 판과 2010 판부터는 R18. 객체 꼴: 2007 판부터 문자열 흐름(u16, UTF-16)
    const v21 = ver === 'AC1021', v18 = ver === 'AC1018', v32 = ver === 'AC1032', v24 = ver === 'AC1024' || ver === 'AC1027' || v32, v27 = ver === 'AC1027' || v32;
    const u16 = v21 || v24, sect = v18 || v21 || v24;   // 구역으로 나뉜 판(2004 판부터)
    const pre = ver === 'AC1012' || ver === 'AC1014', v13 = ver === 'AC1012';   // R13·R14: 파일 머리와 객체 목록은 2000 판과 같고, 객체 머리와 몇몇 객체의 자료 배치가 다르다(공개 명세의 R13-R14 항목)
    if (ver !== 'AC1015' && !sect && !pre) throw new Error(`이 DWG는 ${VERS[ver] ? '캐드 ' + VERS[ver] + ' 판' : ver > 'AC1032' ? '캐드 2018보다 새 판(' + ver + ')' : ver} 형식이라 아직 읽지 못합니다. 지금은 캐드 R13(AC1012), R14(AC1014), 2000~2002 판(AC1015), 2004~2006 판(AC1018), 2007~2009 판(AC1021), 2010~2012 판(AC1024), 2013~2017 판(AC1027), 2018 판부터 지금까지의 판(AC1032)을 읽습니다. 캐드에서 "다른 이름으로 저장"으로 2018 판이나 2013 판 DWG, 또는 DXF로 저장한 뒤 여세요.`);
    // 2010 판부터 머리말·클래스 구역의 크기(RL) 뒤에 크기의 위 32비트(RL)가 하나 더 있다: 유지 판 번호가 3보다 클 때(공개 명세 9장·10.2절).
    // 머리말만은 2018 판이면 늘 있다(8장. 클래스 구역은 2018 판도 유지 판 번호를 따른다)
    const hi4c = v24 && u8.length > 0x0B && u8[0x0B] > 3 ? 4 : 0, hi4 = v32 ? 4 : hi4c;
    if (u8.length < 0x40) throw new Error('DWG 파일이 잘렸습니다.');
    // 2004 판부터: 압축된 구역들을 먼저 풀어 놓는다. 객체 목록의 위치는 객체 구역(ob) 안의 바이트 위치다
    let ob = u8, sec21 = null;
    if (sect) {
      // 2010 판부터도 그릇은 2004 판(R18)과 같다. 그릇을 못 읽었다는 알림에는 그 파일의 판 이름을 쓴다
      const F = v21 ? R21 : R18, get = n => F.sectionData(u8, info, n);
      let info; try { info = F.sections(u8); } catch (e) { if (v24 && /^2004 판 DWG/.test(e.message)) e.message = e.message.replace('2004 판', `${VERS[ver]} 판`); throw e; }
      // 2004 판: 암호가 걸린 구역(암호 표시 1)은 풀 수 없다. 깨진 파일로 알리지 않고 그렇다고 알린다
      // (암호 표시: 0 아님, 1 암호, 2 모름. 암호 파일에만 있는 AcDb:Security 구역도 함께 본다)
      if ((v18 || v24) && info.secs.some(x => (x.crypt === 1 && R18.READ.test(x.name)) || (x.name === 'AcDb:Security' && x.size > 0))) throw new Error('암호가 걸린 DWG라 열지 못합니다. 캐드에서 암호를 지우고 저장한 뒤 여세요.');
      sec21 = { header: get('AcDb:Header'), classes: get('AcDb:Classes'), handles: get('AcDb:Handles') };
      ob = get('AcDb:AcDbObjects');
      if (!ob || !sec21.handles) throw new Error('DWG 파일에서 객체를 찾지 못했습니다.');
      sec21.broken = Object.keys(info.broken).map(k => `${k.replace('AcDb:', '')} ${info.broken[k]}쪽`);
    }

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
    // B: 읽을 바이트(기본은 객체가 든 바이트), sp: 2007 판부터 객체의 문자열 흐름이 시작하는 비트 자리
    const reader = (pos, B = ob, sp = -1) => {
      const R = {
        pos, sp,
        b() { const p = R.pos++, i = Math.floor(p / 8); if (i >= B.length) throw new Error('EOF'); return (B[i] >> (7 - (p % 8))) & 1; },
        bb() { return R.b() << 1 | R.b(); },
        rc() { const p = R.pos, i = Math.floor(p / 8), s = p % 8; R.pos += 8; if (i + (s ? 1 : 0) >= B.length) throw new Error('EOF'); return s ? ((B[i] << s) | (B[i + 1] >> (8 - s))) & 255 : B[i]; },
        rs() { const a = R.rc(); return a | R.rc() << 8; },
        rl() { const a = R.rs(); return a + R.rs() * 65536; },
        rd() { for (let i = 0; i < 8; i++) f64.setUint8(i, R.rc()); return f64.getFloat64(0, true); },
        bs() { const c = R.bb(); return c === 0 ? R.rs() : c === 1 ? R.rc() : c === 2 ? 0 : 256; },
        bl() { const c = R.bb(); return c === 0 ? R.rl() : c === 1 ? R.rc() : 0; },
        bd() { const c = R.bb(); return c === 0 ? R.rd() : c === 1 ? 1 : 0; },
        // 2010 판부터: BLL(바이트 수 3비트 + 그만큼의 바이트, 낮은 자리부터), OT(객체 종류: 2비트 0이면 RC, 1이면 RC+0x1F0, 2·3이면 RS)
        bll() { const n = R.b() << 2 | R.b() << 1 | R.b(); let v = 0; for (let i = 0; i < n; i++) v += R.rc() * Math.pow(2, 8 * i); return v; },
        ot() { const c = R.bb(); return c === 0 ? R.rc() : c === 1 ? R.rc() + 0x1f0 : R.rs(); },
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
        // 2007 판부터 글자(TU): 객체 끝의 문자열 흐름에 글자 수(BS)와 UTF-16 글자로 따로 모여 있다
        tu() { const S = R.S || (sp >= 0 ? (R.S = reader(sp, B)) : null); if (!S) return ''; const n = S.bs(); if (n > 100000) throw new Error('문자열'); let t = ''; for (let i = 0; i < n; i++) t += String.fromCharCode(S.rs()); return t.replace(/\0+$/, ''); },
        tv() { if (u16) return R.tu(); const n = R.bs(); if (n > 100000) throw new Error('문자열'); const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = R.rc(); let e = n; while (e > 0 && a[e - 1] === 0) e--; return decode(a.subarray(0, e)); },
        p3() { return [R.bd(), R.bd(), R.bd()]; },
        r2() { return [R.rd(), R.rd()]; },
        be() { return pre ? R.p3() : R.b() ? [0, 0, 1] : R.p3(); },   // 돌출 방향(BE)·두께(BT)의 압축은 2000 판부터. R13·R14는 3BD·BD
        bt() { return pre ? R.bd() : R.b() ? 0 : R.bd(); },
        count(max) { const n = R.bl(); if (!(n >= 0 && n <= (max || LIMIT))) throw new Error('개수'); return n; },
      };
      return R;
    };
    // 가리키는 번호(핸들): 절대 번호이거나 자기 번호 기준의 앞뒤
    const ref = (h, self) => (h.code === 6 ? self + 1 : h.code === 8 ? self - 1 : h.code === 10 ? self + h.v : h.code === 12 ? self - h.v : h.v);

    // ---- 파일 머리: 구역 위치 ----
    const le32 = o => u8[o] + u8[o + 1] * 256 + u8[o + 2] * 65536 + u8[o + 3] * 16777216;
    const secs = {};
    if (!sect) {
      const nrec = le32(0x15);
      if (!(nrec >= 3 && nrec <= 16)) throw new Error('DWG 파일 머리를 읽지 못했습니다.');
      for (let i = 0; i < nrec; i++) { const o = 0x19 + i * 9; secs[u8[o]] = { at: le32(o + 1), size: le32(o + 5) }; }
      if (!secs[2] || secs[2].at + secs[2].size > u8.length) throw new Error('DWG 파일이 잘렸습니다(객체 목록이 없음).');
    }
    // 2007 판부터: 객체(와 머리말·클래스)의 끝 비트(endbit) 바로 앞 비트가 1이면 그 앞에 문자열 흐름이 있다.
    // 그 크기(RS, 0x8000이 서 있으면 한 번 더 RS를 읽어 위 자리로 붙임)가 끝 비트 앞에 거꾸로 적혀 있다
    const strStart = (B, endbit) => {
      const r = reader(endbit - 1, B); if (!r.b()) return -1;
      let p = endbit - 1 - 16; r.pos = p; let size = r.rs();
      if (size & 0x8000) { p -= 16; r.pos = p; const hi = r.rs(); size = (size & 0x7fff) | (hi << 15); }
      return p - size >= 0 ? p - size : -1;
    };

    // ---- 클래스: 500번 이후 객체 번호의 이름 (건너뛸 때 무엇인지 알리려고) ----
    const classes = new Map(), entClass = new Set();   // entClass: 도형(entity)인 클래스 번호 (R13·R14 객체 머리를 읽을 때 쓴다)
    if (u16 && sec21.classes && sec21.classes.length > 32 + hi4c) {
      try {   // 2010 판부터는 크기 위 32비트(hi4c) 다음에 비트 수가 온다
        const C = sec21.classes, B0 = 20 + hi4c, bits = C[B0] | C[B0 + 1] << 8 | C[B0 + 2] << 16 | C[B0 + 3] << 24, end = B0 * 8 + bits /* 머리말과 같이 비트 수는 그 칸 자리부터 센다 */, sp = strStart(C, end), r = reader((B0 + 4) * 8, C, sp);
        const stop = sp >= 0 ? sp : end;   // 항목은 문자열 흐름 앞에서 끝난다
        r.bs(); r.rc(); r.rc(); r.b();   // 최대 클래스 번호(BS)·0·0·참 (BS: 2013 판 견본에서 첫 항목 500이 바로 이어 나오고, 우리 2007 판 쓰기도 BS로 쓴다)
        while (r.pos < stop - 8 && classes.size < 5000) { const num = r.bs(); r.bs(); r.tv(); r.tv(); const name = r.tv(); r.b(); r.bs(); r.bl(); r.bl(); r.bl(); r.bl(); r.bl(); if (num >= 500) classes.set(num, name); }
      } catch (e) { /* 이름을 못 얻으면 '사용자 정의 객체'로 알린다 */ }
    } else if (v18 && sec21.classes && sec21.classes.length > 24) {
      try {   // 2004 판: 머리 20바이트 뒤 최대 번호(BS)·0·0·참(B) 다음 항목들, 글자는 그 자리에 (코드 페이지). BS는 공개 명세와 2013 판 견본(같은 꼴)에서
        const C = sec21.classes, size = C[16] | C[17] << 8 | C[18] << 16 | C[19] << 24, end = Math.min(20 + size, C.length) * 8, r = reader(20 * 8, C);
        r.bs(); r.rc(); r.rc(); r.b();
        while (r.pos < end - 8 && classes.size < 5000) { const num = r.bs(); r.bs(); r.tv(); r.tv(); const name = r.tv(); r.b(); r.bs(); r.bl(); r.bl(); r.bl(); r.bl(); r.bl(); if (num >= 500) classes.set(num, name.replace(/\uE000\d+\uE001/g, '?')); }
      } catch (e) { /* 이름을 못 얻으면 '사용자 정의 객체'로 알린다 */ }
    } else if (!sect && secs[1] && secs[1].at + 24 < u8.length) {
      try {
        const size = le32(secs[1].at + 16), r = reader((secs[1].at + 20) * 8), end = (secs[1].at + 20 + size) * 8;
        while (r.pos < end - 8 && classes.size < 5000) { const num = r.bs(); r.bs(); r.tv(); r.tv(); const name = r.tv(); r.b(); const item = r.bs(); if (num >= 500) { classes.set(num, name.replace(/\uE000\d+\uE001/g, '?')); if (item === 0x1F2) entClass.add(num); } }
      } catch (e) { /* 이름을 못 얻으면 '사용자 정의 객체'로 알린다 */ }
    }

    // ---- 객체 목록: 번호 → 파일 안 위치 ----
    const where = new Map();
    {
      const M = sect ? sec21.handles : u8; let p = sect ? 0 : secs[2].at; const stop = sect ? M.length : p + secs[2].size;
      while (p + 2 <= stop) {
        const size = M[p] << 8 | M[p + 1], end = p + size; p += 2;
        if (size <= 2) break;
        let handle = 0, loc = 0;
        while (p < end) {
          let v = 0, sh = 0, c;
          do { c = M[p++]; v += (c & 0x7f) * Math.pow(2, sh); sh += 7; } while (c & 0x80);
          handle += v;
          v = 0; sh = 0;
          for (;;) { c = M[p++]; if (c & 0x80) { v += (c & 0x7f) * Math.pow(2, sh); sh += 7; } else { v += (c & 0x3f) * Math.pow(2, sh); if (c & 0x40) v = -v; break; } }
          loc += v;
          if (loc >= 0 && loc < ob.length && (loc > 0 || sect)) where.set(handle, loc);
        }
        p = end + 2;   // 검사 값 2바이트
      }
    }
    if (!where.size) throw new Error('DWG 파일에서 객체를 찾지 못했습니다.');

    // ---- 객체 하나의 머리 ----
    const cache = new Map(); let crcBad = 0;
    const open = handle => {
      if (cache.has(handle)) return cache.get(handle);
      let o = null; const at = where.get(handle);
      if (at != null) {
        try {
          let p = at, size = 0, sh = 0, w;
          do { w = ob[p] | ob[p + 1] << 8; p += 2; size += (w & 0x7fff) * Math.pow(2, sh); sh += 15; } while (w & 0x8000);
          // 2010 판부터: 크기(MS) 바로 다음 바이트 자리에 핸들 흐름의 비트 수(MC, 부호 없음)가 있고, 크기는 그 MC 다음부터 센다(견본 257,038개 객체의 검사값으로 확인).
          // 객체 종류는 OT, 본문 비트 수(RL)는 없고, 핸들 흐름은 객체 끝에서 그 비트 수만큼 앞에서 시작한다
          let hsb = 0;
          if (v24) { let c2, s2 = 0; do { if (p >= ob.length) throw new Error('EOF'); c2 = ob[p++]; hsb += (c2 & 0x7f) * Math.pow(2, s2); s2 += 7; } while ((c2 & 0x80) && s2 < 49); }
          // 객체 끝의 검사값(CRC-16, 시작값 0xC0C1, 크기 MS부터 본문 끝까지)이 맞지 않으면 깨진 객체로 보고 열지 않는다 (지금은 2004 판부터. 2000 판도 같은 규칙이지만 따로 확인한 뒤 넣는다)
          // 검사값은 MC까지 덮으므로 MC가 크기를 넘는지 보기 전에 먼저 본다 (깨진 객체로 세어 알리게)
          if (sect && (p + size + 2 > ob.length || crc16(ob, at, p + size, 0xC0C1) !== (ob[p + size] | ob[p + size + 1] << 8))) { crcBad++; throw new Error('crc'); }
          if (hsb > size * 8) throw new Error('size');
          const r = reader(p * 8), type = v24 ? r.ot() : r.bs(); let bits = pre || v24 ? 0 : r.rl(); r.h();
          if (v24) bits = size * 8 - hsb;
          // 덧붙은 응용 자료(확장 자료): 바이트만 챙겨 두고, 디캐드 것만 나중에 DXF로 되살린다
          let n, eed = null; while ((n = r.bs())) { const app = r.h().v; if (n > 100000) throw new Error('eed'); const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = r.rc(); (eed || (eed = [])).push({ app, b }); }
          // R13·R14: 비트 수(RL)가 확장 자료 뒤에 온다. 도형은 그림 자료(깃발 B, 있으면 RL 크기와 바이트) 다음이다
          if (pre) {
            if (ENT.has(type) || entClass.has(type)) { if (r.b()) { const n = r.rl(); if (n > ob.length) throw new Error('pic'); r.pos += n * 8; } }
            bits = r.rl();
          }
          if (p * 8 + bits > ob.length * 8) throw new Error('size');
          // R14: 경량 폴리선과 해치는 클래스 번호(500 이후)로 온다. 이름으로 2000 판 번호에 맞춘다
          const cls = pre && type >= 500 ? { LWPOLYLINE: 0x4D, HATCH: 0x4E }[classes.get(type)] : 0;
          o = { handle, type: cls || type, at: r.pos, hs: p * 8 + bits, sp: u16 ? strStart(ob, p * 8 + bits) : -1, eed };
        } catch (e) { o = null; }
      }
      cache.set(handle, o); return o;
    };

    // ---- 표: 도면층, 블록, 선 종류, 문자 스타일, 치수 스타일 ----
    const layers = new Map(), blocks = new Map(), ltypes = new Map(), styles = new Map(), dimstyles = new Map(), appids = new Map(), styleInfo = new Map(), ltInfo = new Map();
    const notes = [], skipped = {}; const skip = t => { skipped[t] = (skipped[t] || 0) + 1; };
    let mlAtt = 0, attOff = 0;   // 여러 줄 속성 수, 다 읽은 자리가 문자열 흐름 시작과 다른 속성 수
    // 2004 판부터의 색(CMC): 색 번호(BS), RGB(BL, 맨 위 바이트가 종류: C0 도면층대로, C1 블록대로, C2 RGB, C3 색 번호), 이름 표시(RC)
    const cmc = r => { const i = r.bs(), rgb = r.bl(), f = r.rc(); if (f & 1) r.tv(); if (f & 2) r.tv(); return color21(i, rgb); };
    const color21 = (i, rgb) => { const hi = Math.floor(rgb / 16777216); return hi === 0xC3 ? rgb & 0xff : hi === 0xC0 ? 256 : hi === 0xC1 ? 0 : hi === 0xC2 ? (trueColors++, 7) : (i || 7); };
    let trueColors = 0;
    const entry = o => {   // 표 항목의 공통 앞머리
      const r = reader(o.at, ob, o.sp), nreact = r.bl(), xdm = sect ? r.b() : 0; if (v27) r.b(); const name = r.tv();   // xdm: 2004 판부터, 1이면 확장 사전 번호가 없다. 2013 판부터 그 뒤에 DS 자료 깃발(B)
      if (u16) r.bs(); else { r.b(); r.bs(); r.b(); }   // 2007 판 실제 파일에는 64 깃발·외부 참조 의존 비트가 없고 외부 참조 번호(BS)만 있다(관찰. 명세 표와 다름)
      const h = reader(o.hs); h.h(); for (let i = 0; i < nreact; i++) h.h(); if (!xdm) h.h();
      return { r, h, name, at: x => ref(h.h(), o.handle) };
    };
    for (const handle of where.keys()) {
      const o = open(handle); if (!o) continue;
      try {
        if (o.type === 0x33) {
          if (pre) {   // R13·R14: 얼림·꺼짐·새 뷰포트 얼림·잠금 비트 넷과 색(BS, 음수면 꺼짐). 번호는 외부 참조 블록, 선 종류 (출력 스타일 없음)
            // 꺼짐: 명세는 색이 음수라고 하나, 변환 프로그램이 만든 R13·R14 파일은 두 번째 비트로 적는다(관찰). 둘 다 꺼짐으로 본다
            const t = entry(o), fz = t.r.b(), off = t.r.b(); t.r.b(); t.r.b(); const ci = t.r.bs() << 16 >> 16;
            t.h.h(); const lt = ref(t.h.h(), handle);
            layers.set(handle, { name: t.name, frozen: !!fz, off: !!off || ci < 0, color: Math.abs(ci) || 7, lw: 31, lt });
            continue;
          }
          const t = entry(o), flags = t.r.bs(), color = sect ? cmc(t.r) : t.r.bs();
          t.h.h(); t.h.h(); if (u16) t.h.h(); const lt = ref(t.h.h(), handle);   // 외부 참조 블록, 출력 스타일, (2007 판부터) 재질, 선 종류
          layers.set(handle, { name: t.name, frozen: !!(flags & 1), off: !!(flags & 2), color, lw: (flags >> 5) & 31, lt });
        } else if (o.type === 0x31) {
          const t = entry(o), r = t.r; r.b(); r.b(); const isx = r.b(), ovl = r.b(); if (!pre) r.b(); const owned = sect ? r.count() : 0;   // R13·R14는 불러옴 비트가 없다
          const base = r.p3(); r.tv(); let ins = 0; if (!pre) while (r.rc()) ins++;
          t.h.h(); const blk = ref(t.h.h(), handle); let first = 0, last = 0;
          let list = null;   // 2004 판부터는 앞뒤 고리 대신 블록이 가진 객체 번호를 모두 적는다
          if (sect) { list = []; for (let i = 0; i < owned; i++) list.push(ref(t.h.h(), handle)); }
          else if (!isx && !ovl) { first = ref(t.h.h(), handle); last = ref(t.h.h(), handle); }
          blocks.set(handle, { name: t.name, base, first, last, list, blk, xref: !!(isx || ovl), buf: [] });
        } else if (o.type === 0x39) {
          // 선 종류: 설명, 무늬 길이, 정렬, 대시 수, 대시마다 길이·모양 번호·x·y 어긋남·배율·회전·모양 깃발 (ODA 명세 LTYPE)
          const t = entry(o); ltypes.set(handle, t.name);
          try {
            const r = t.r, desc = r.tv(); r.bd(); r.rc(); const n = r.rc(), dashes = [];
            for (let i = 0; i < n; i++) { const d = r.bd(); r.bs(); r.rd(); r.rd(); r.bd(); r.bd(); r.bs(); dashes.push(d); }
            // DXF 읽기와 같게: 대시는 12개까지, 설명의 제어 문자는 뺀다
            if (dashes.every(v => Number.isFinite(v) && Math.abs(v) < 1e9) && typeof desc === 'string') ltInfo.set(handle, { name: t.name, desc: desc.replace(/[\x00-\x1f]/g, '').slice(0, 255), dashes: dashes.slice(0, 12) });
          } catch (e) { /* 이름만 쓴다 */ }
        }
        else if (o.type === 0x35) {
          // 문자 스타일: 세로 쓰기·모양 파일 비트(2010 판부터는 모양 파일 비트가 앞: 2013 판 견본의 모양 파일 항목이 [1,0]이고 캐드 DXF가 70=1. 2007 판까지는 명세 순서대로, 실제 파일 미확인), 고정 높이, 폭 비율, 기울기, 생성 깃발, 마지막 높이, 글꼴 파일, 큰 글꼴 파일 (ODA 명세 STYLE)
          const t = entry(o); styles.set(handle, t.name);
          try {
            const r = t.r, b1 = r.b(), b2 = r.b(), vert = v24 ? b2 : b1, shape = v24 ? b1 : b2, fixed = r.bd(), wf = r.bd(), obl = r.bd(), gen = r.rc(), last = r.bd(), font = r.tv(), big = r.tv();
            const okS = v => typeof v === 'string' && v.length <= 255 && !/[\x00-\x1f]/.test(v);
            if ([fixed, wf, obl, last].every(Number.isFinite) && wf > 0 && wf <= 100 && okS(font) && okS(big)) styleInfo.set(handle, { name: t.name, vert, shape, fixed, wf, obl, gen, last, font, big, eed: o.eed });
          } catch (e) { /* 이름만 쓴다 */ }
        }
        else if (o.type === 0x45) dimstyles.set(handle, entry(o).name);
        else if (o.type === 0x43) appids.set(handle, entry(o).name);
      } catch (e) { /* 깨진 표 항목은 넘긴다 */ }
    }
    for (const l of layers.values()) l.ltname = ltypes.get(l.lt) || 'CONTINUOUS';
    // 이름 없는 블록(치수 그림 등)은 파일 안에서 모두 "*D"처럼 같은 이름이다. 서로 구별되게 번호를 붙인다
    { const used = new Set(); for (const b of blocks.values()) { let n = b.name, k = 0; while (used.has(n.toUpperCase())) n = b.name + (++k); used.add(n.toUpperCase()); b.name = n; } }

    // ---- 머리말 변수: 선 종류 축척과 현재 도면층 ----
    let ltscale = null, clayer = null, tstyle = null, insunits = null, headerMiss = false; const marks = {};   // marks: 머리말 변수의 비트 자리 [시작, 끝] (저장할 때 그 자리만 바꿔 끼운다)
    // 2007 판부터 머리말 변수: 구역 머리 20바이트(2010 판부터 유지 판 번호가 3보다 크면 24바이트) 뒤 RL(비트 수) 다음부터 값이 차례로 있다. 글자는 문자열 흐름,
    // 객체 번호는 (구역 머리 + 비트 수) 자리의 번호 흐름에 따로 모여 있다. 명세의 변수 표를 2007 판 항목으로 따라가고 2010·2013 판에 더해진 것을 끼운다
    function header21() {
      const H = sec21.header, B0 = 20 + hi4; if (!H || H.length < 32 + hi4) return;   // 2010 판부터는 크기 위 32비트(hi4) 다음에 비트 수
      const bits = H[B0] | H[B0 + 1] << 8 | H[B0 + 2] << 16 | H[B0 + 3] << 24, end = B0 * 8 + bits;
      if (!(bits > 0 && end <= H.length * 8)) return;
      const r = reader((B0 + 4) * 8, H, strStart(H, end)), hs = reader(end, H); header21.ok = false;
      const n = (k, f) => { for (let i = 0; i < k; i++) f(); }, p3 = () => { r.bd(); r.bd(); r.bd(); }, cmc = () => { r.bs(); r.bl(); r.rc(); };
      if (v27) r.bll();   // 2013 판부터: REQUIREDVERSIONS
      n(4, r.bd); n(4, r.tv); n(2, r.bl); n(21, r.b); n(8, r.bs); n(3, r.bl); n(19, r.bs);
      const v = r.bd(); if (v > 0 && v < 1e9) ltscale = v;
      n(20, r.bd); n(11, r.bl); cmc(); r.h();   // ... CECOLOR, HANDSEED
      const l = layers.get(hs.h().v); if (l) clayer = l.name;   // 번호 흐름의 첫 번호가 CLAYER
      try { const ts = styles.get(hs.h().v); if (ts) tstyle = ts; } catch (e) { /* 번호가 없으면 기본 */ }   // 다음 번호가 TEXTSTYLE
      r.bd();   // PSVPSCALE
      n(2, () => { n(3, p3); r.rd(); r.rd(); r.rd(); r.rd(); r.bd(); n(3, p3); r.bs(); n(6, p3); });   // 종이·모형 공간의 INSBASE ~ UCSORGBACK
      n(9, r.bd); r.bd(); r.bd(); r.bs(); cmc();   // DIMSCALE ~ DIMTM, DIMFXL, DIMJOGANG, DIMTFILL, DIMTFILLCLR
      n(6, r.b); n(4, r.bs); n(8, r.bd);           // DIMTOL ~ DIMSE2, DIMTAD·DIMZIN·DIMAZIN·DIMARCSYM, DIMTXT ~ DIMGAP
      r.bd(); r.b(); r.bs(); n(4, r.b); n(3, cmc);  // DIMALTRND ~ DIMSOXD, DIMCLRD·E·T
      n(11, r.bs); r.b(); r.b(); n(4, r.bs); r.b(); r.bs(); r.b();   // DIMADEC ~ DIMATFIT, DIMFXLON
      if (v24) { r.b(); r.bd(); r.tv(); r.bd(); r.tv(); }   // 2010 판부터: DIMTXTDIRECTION, DIMALTMZF, DIMALTMZS, DIMMZF, DIMMZS
      n(2, r.bs); n(2, r.bs);   // DIMLWD·E, TSTACKALIGN·SIZE
      r.bl(); const u = r.bs(); if (u >= 0 && u <= 24) insunits = u;
      header21.ok = true;   // 단위까지 읽었다 (현재 도면층 객체가 깨져 이름을 못 얻은 것은 머리말을 못 읽은 것이 아니다)
    }
    // 2010 판부터: 단위까지 다 읽지 못하면 중간까지 읽은 값도 버리고 기본값으로 연다 (알림 "기본값으로 열었습니다"와 맞게. 2007 판은 예전대로 읽은 만큼 쓴다)
    if (u16) { try { header21(); } catch (e) { /* 못 읽으면 기본값 */ } if (v24 && !header21.ok) { headerMiss = true; ltscale = clayer = tstyle = insunits = null; } } else try {
      // 2004 판: 머리말 구역(머리 20바이트 뒤), 글자와 번호는 그 자리에. 2000 판과 달리 현재 뷰포트 번호가 없고, 깃발 비트 하나와 날짜 앞 BL 셋이 더해지고 색은 CMC
      const mk = v18 || pre ? {} : marks, H18 = v18 ? sec21.header : null;   // 머리말 자리(marks)는 2000 판으로 저장할 때만 쓴다
      if (v18 && !(H18 && H18.length > 32)) { headerMiss = true; throw new Error('header'); }
      const r = v18 ? reader(20 * 8, H18) : reader((secs[0].at + 20) * 8, u8);
      for (let i = 0; i < 4; i++) r.bd(); for (let i = 0; i < 4; i++) r.tv(); r.bl(); r.bl(); if (pre) r.bs(); if (!v18) r.h();   // R13·R14: 모르는 BS 하나
      if (v18) { for (let i = 0; i < 21; i++) r.b(); for (let i = 0; i < 8; i++) r.bs(); for (let i = 0; i < 3; i++) r.bl(); for (let i = 0; i < 19; i++) r.bs(); }
      else if (pre) { for (let i = 0; i < 26; i++) r.b(); for (let i = 0; i < 31; i++) r.bs(); }   // R13·R14: DIMSAV·BLIPMODE·ATTREQ·ATTDIA·WIREFRAME·DELOBJ 비트와 DRAGMODE·OSMODE·COORDS·PICKSTYLE 값이 더 있다
      else { for (let i = 0; i < 20; i++) r.b(); for (let i = 0; i < 27; i++) r.bs(); }
      let p0 = r.pos; const v = r.bd(); if (v > 0 && v < 1e9) { ltscale = v; mk.ltscale = [p0, r.pos]; }
      for (let i = 0; i < 20; i++) r.bd(); r.tv(); for (let i = 0; i < (v18 ? 11 : 8); i++) r.bl(); if (v18) { r.bs(); r.bl(); const f = r.rc(); if (f & 1) r.tv(); if (f & 2) r.tv(); } else r.bs(); p0 = r.pos; mk.seed = r.h().v; mk.handseed = [p0, r.pos];
      p0 = r.pos; const l = layers.get(r.h().v); if (ltscale != null && l) { clayer = l.name; mk.clayer = [p0, r.pos]; }
      // 단위($INSUNITS)는 한참 뒤에 있다. 중간의 표 관리 객체 번호가 맞는 종류를 가리킬 때만 믿는다
      if (clayer != null && !pre) {   // R13·R14에는 단위($INSUNITS)가 없다
        const type = () => { const v = r.h().v; if (!where.has(v)) return -1; const o = open(v); return o ? o.type : -1; };   // 목록에 없는 번호는 열어 보지 않는다(찾기가 빨라진다)
        const tsH = r.h().v, tsO = where.has(tsH) ? open(tsH) : null;   // 현재 문자 스타일(TEXTSTYLE)
        if (!tsO || tsO.type !== 0x35 || type() !== 0x39 || type() !== 0x45) throw new Error('header');  // 문자 스타일·선 종류·치수 스타일
        if (styles.has(tsH)) tstyle = styles.get(tsH);
        r.h();
        // 그 뒤 치수 변수들을 건너, 표 관리 객체 9개(블록·도면층·문자 스타일·선 종류·뷰·좌표계·뷰포트·응용·치수 스타일)의 번호가 연달아 나오는 자리를 찾는다
        const want = [0x30, 0x32, 0x34, 0x38, 0x3C, 0x3E, 0x40, 0x42, 0x44], from = r.pos; let ctl = [];
        const stop = Math.min(from + 30000, (v18 ? H18.length : u8.length) * 8);   // 머리말 바이트 끝을 넘어 찾지 않는다(넘으면 자리마다 오류가 나 느리다)
        for (let p = from; p < stop && ctl.length < 9; p++) {
          r.pos = p; ctl = [];
          try { for (let i = 0; i < 9; i++) { const t = type(); if (t !== want[i]) break; ctl.push(t); } } catch (e) { ctl = []; }
        }
        if (ctl.length === 9) {
          // 뷰포트 객체 머리 관리, 사전 3개, 문자 쌓기 2개, 하이퍼링크 기준·출력 스타일 이름, 사전 3개, 묶음 깃발 다음이 단위다
          // 2004 판은 출력 스타일 사전 뒤에 재질·색 사전 둘이 더 있다
          r.h(); r.h(); r.h(); r.h(); r.bs(); r.bs(); r.tv(); r.tv(); r.h(); r.h(); r.h(); if (v18) { r.h(); r.h(); } r.bl();
          p0 = r.pos; const u = r.bs(); if (u >= 0 && u <= 24) { insunits = u; mk.insunits = [p0, r.pos]; }
        }
      }
    } catch (e) { if (v18 && ltscale == null) headerMiss = true; /* 못 읽으면 기본값 */ }

    if (opt && opt.internals) return { u8, reader, ref, secs, where, open, marks, layers, blocks, ltypes, styles };

    // ---- 객체 ----
    const seen = new Set();
    const common = o => {
      const r = reader(o.at, ob, o.sp);
      if (!pre && r.b()) { const n = v24 ? r.bll() : r.rl(); if (n > ob.length) throw new Error('pic'); r.pos += n * 8; }   // 그림 자료 크기: 2010 판부터 BLL
      if (sect) {   // 2004 판부터: 확장 사전 없음 비트, 색(ENC)이 더해지고 앞뒤 고리는 없다. 2007 판부터 재질·그림자 깃발, 2010 판부터 화면 스타일 깃발 셋
        const c = { r, mode: r.bb(), nreact: r.count(100000), xdm: r.b(), nolinks: 1 };
        if (v27) r.b();   // 2013 판부터: DS 자료 깃발
        const enc = r.bs(); c.colh = !!(enc & 0x4000);
        if (enc & 0x8000) { const rgb = r.bl(); c.color = color21(0, rgb); } else c.color = enc & 0x1ff;
        if (enc & 0x2000) r.bl();   // 투명도
        Object.assign(c, { lts: r.bd(), ltf: r.bb(), psf: r.bb() });
        if (u16) Object.assign(c, { mtf: r.bb(), shadow: r.rc() });
        if (v24) c.vs = [r.b(), r.b(), r.b()];   // 전체·면·모서리 화면 스타일이 있는지 (있으면 핸들 흐름에 번호가 하나씩)
        Object.assign(c, { invis: r.bs(), lw: r.rc() });
        return c;
      }
      if (pre) {   // R13·R14: 그림 자료는 객체 머리에서 이미 넘겼다. 선 종류는 "도면층대로" 비트, 출력 스타일·선 가중치가 없다
        r.pos = o.at;
        const c = { r, mode: r.bb(), nreact: r.count(100000) }; const bylt = r.b();
        Object.assign(c, { nolinks: r.b(), color: r.bs(), lts: r.bd(), ltf: bylt ? 0 : 3, psf: 0, invis: r.bs(), lw: 99, pre: true });
        return c;
      }
      const c = { r, mode: r.bb(), nreact: r.count(100000), nolinks: r.b(), color: r.bs(), lts: r.bd(), ltf: r.bb(), psf: r.bb(), invis: r.bs(), lw: r.rc() };
      return c;
    };
    // 공통으로 딸린 번호들. 읽고 나면 c.h가 객체 종류별 번호의 첫 자리에 있다
    const links = (o, c) => {
      const h = reader(o.hs), at = () => ref(h.h(), o.handle);
      c.owner = c.mode === 0 ? at() : 0;
      for (let i = 0; i < c.nreact; i++) h.h();
      if (!c.xdm) h.h();
      if (c.colh) h.h();   // 2004 판부터: 색 이름 객체
      c.next = sect ? 0 : o.handle + 1;
      if (c.pre) { c.layer = at(); c.lt = c.ltf === 3 ? at() : 0; }   // R13·R14: 도면층·선 종류가 앞뒤 고리보다 먼저
      if (!c.nolinks) { at(); c.next = at(); }
      if (!c.pre) { c.layer = at(); c.lt = c.ltf === 3 ? at() : 0; }
      if (c.mtf === 3) h.h();   // 2007 판부터: 재질
      if (c.psf === 3) h.h();
      if (c.vs) for (const f of c.vs) if (f) h.h();   // 2010 판부터: 화면 스타일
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
        const o = open(h); if (!o) { skip('읽지 못한 객체'); break; } if (seen.has(h)) break;
        seen.add(h);
        const next = fn(o);
        if (h === last || !next) break;
        h = next;
      }
    };

    // 2004 판부터: 앞뒤 고리 대신 주인이 딸린 객체 번호를 모두 적어 둔다. 그 목록을 차례로 돈다
    const each = (list, fn) => { for (const h of list) { if (seen.has(h)) continue; const o = open(h); if (!o) { skip('읽지 못한 객체'); continue; } seen.add(h); fn(o); } };
    const walkB = (b, fn) => (b.list ? each(b.list, fn) : walk(b.first, b.last, fn));
    // 딸린 객체(속성·정점) 목록: 2000 판은 처음·끝 번호, 2004 판부터는 개수만큼의 번호
    const kids = (n, at) => { if (sect) { const list = []; for (let i = 0; i < n; i++) list.push(at()); return fn => each(list, fn); } const first = at(), last = at(); return fn => walk(first, last, fn); };
    // 확장 자료 바이트에서 글(1000) 항목만 뽑는다. 모르는 항목이 있으면 통째로 버린다
    function eedStrings(b) {
      const out = []; let i = 0;
      while (i < b.length) {
        const c = b[i++];
        if (c === 0 && u16) {   // 2007 판부터: RS 글자 수 + UTF-16 글자 (코드 페이지 없음)
          if (i + 2 > b.length) return null; const n = b[i] | b[i + 1] << 8; if (i + 2 + n * 2 > b.length) return null;
          let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(b[i + 2 + k * 2] | b[i + 3 + k * 2] << 8); out.push(s); i += 2 + n * 2;
        } else if (c === 0) { const n = b[i]; if (i + 3 + n > b.length) return null; out.push(String.fromCharCode(...b.subarray(i + 3, i + 3 + n))); i += 3 + n; }
        else if (c === 2) i += 1; else if (c === 3 || c === 5 || (c >= 40 && c <= 42)) i += 8; else if (c === 4) i += 1 + b[i]; else if (c >= 10 && c <= 13) i += 24; else if (c === 70) i += 2; else if (c === 71) i += 4;
        else return null;
      }
      return out.every(s => /^[\x20-\x7e]*$/.test(s)) ? out : null;
    }
    function textData(r, type) {
      if (pre) {   // R13·R14: 압축하지 않은 값들이 차례로 있다
        const elev = r.bd(), ins = r.r2(), al0 = r.r2(), e = r.p3(); r.bd();
        const d = { elev, ins, e, obl: r.bd(), rot: r.bd(), h: r.bd(), wf: r.bd(), text: r.tv(), gen: r.bs(), ha: r.bs(), va: r.bs() };
        d.al = d.ha || d.va ? al0 : null;   // 왼쪽 기준 정렬이면 정렬점을 쓰지 않는다 (2000 판의 '정렬점 없음' 깃발과 같은 뜻)
        if (type !== 1) { d.tag = r.tv(); r.bs(); d.af = r.rc(); if (type === 3) d.prompt = r.tv(); }
        return d;
      }
      const f = r.rc(), elev = f & 1 ? 0 : r.rd(), ins = r.r2();
      let al = null; if (!(f & 2)) al = [r.dd(ins[0]), r.dd(ins[1])];
      const e = r.be(); r.bt();
      const d = { elev, ins, al, e, obl: f & 4 ? 0 : r.rd(), rot: f & 8 ? 0 : r.rd(), h: r.rd(), wf: f & 16 ? 1 : r.rd(), text: r.tv(), gen: f & 32 ? 0 : r.bs(), ha: f & 64 ? 0 : r.bs(), va: f & 128 ? 0 : r.bs() };
      // 2007 판부터: 위치 잠금 비트. 2010 판부터: 태그 앞에 판 번호(RC), 속성 정의는 물음 앞에 판 번호(RC)가 하나 더 (공개 명세)
      // 2018 판부터: 판 번호 뒤에 속성 종류(RC: 1 한 줄, 2 여러 줄 속성, 4 여러 줄 속성 정의). 여러 줄이면 품은 MTEXT가 태그 앞에 오고,
      // 그 뒤 주석 자료 크기(BS)와 자료, 태그, 모름(BS), 깃발(RC), 위치 잠금(B) 차례다 (공개 명세 20.4.4. ODA가 만든 2018 판 파일의 비트로 맞춤)
      if (type !== 1) {
        if (v24) r.rc();
        const kind = v32 ? r.rc() : 1;
        if (kind === 2 || kind === 4) {
          embeddedMtext(r); mlAtt++;
          const an = r.bs(); if (an > 0) { if (an > 100000) throw new Error('주석 자료'); r.pos += an * 8; r.bs(); }   // 주석 자료: 크기(BS)·바이트·번호(핸들 흐름)·모름(BS)
          d.tag = r.tv(); r.bs(); d.af = r.rc(); r.b();
        } else { d.tag = r.tv(); r.bs(); d.af = r.rc(); if (u16) r.b(); }
        if (type === 3) { if (v24) r.rc(); d.prompt = r.tv(); }
        // 2007 판부터 속성은 자료 칸을 끝까지 읽으므로, ODA가 만든 파일에서는 다 읽은 자리가 문자열 흐름의 시작과 같다.
        // 글자(TV)는 문자열 흐름에서 따로 읽혀 자료 칸이 어긋나도 맞게 나오므로, 시험은 이 수(attOff)로 어긋남을 잡는다.
        // 오토캐드가 만든 속성 있는 파일로는 아직 확인하지 못해(사이에 남는 비트가 있을 수 있음) 열 때 알리지는 않는다
        if (u16 && r.sp >= 0 && r.pos !== r.sp) attOff++;
      }
      return d;
    }
    // 여러 줄 속성이 품은 MTEXT (2018 판부터): 공통 도형 자료를 엔티티 모드부터(그림 자료 깃발 없이) 적고, 이어서 MTEXT 칸들을 적는다.
    // 디캐드 속성은 한 줄이라 값은 공통 TEXT 자료의 값(첫 줄)을 쓰고, 여기서는 칸을 건너뛰기만 한다(여러 줄 글자도 읽고 버림. 열 때 알림).
    // 핸들 흐름은 속성 자신의 번호들(주인·도면층·스타일) 다음에 품은 MTEXT의 번호들(주인·도면층·선 종류·스타일·등록 앱)이 온다.
    // 그래서 속성의 스타일은 공통 번호 바로 다음에서 읽으면 되고, 품은 MTEXT의 번호는 셀 필요가 없다(서로 다른 스타일로 만든 ODA 파일로 확인)
    function embeddedMtext(r) {
      r.bb(); r.count(100000); r.b(); r.b();   // 엔티티 모드, 반응 객체 수, 확장 사전 없음, DS 자료 깃발
      const enc = r.bs(); if (enc & 0x8000) r.bl(); if (enc & 0x2000) r.bl();   // 색(ENC): RGB, 투명도
      r.bd(); r.bb(); r.bb(); r.bb(); r.rc(); r.b(); r.b(); r.b(); r.bs(); r.rc();   // 선 종류 축척, 선 종류·출력 스타일·재질 깃발, 그림자, 화면 스타일 셋, 보이지 않음, 선 굵기
      r.p3(); r.p3(); r.p3(); r.bd(); r.bd(); r.bd(); r.bs(); r.bs(); r.bd(); r.bd(); r.tv();   // 넣는 점, 돌출 방향, X축, 너비, 높이, 글자 높이, 맞춤, 방향, 범위 높이·너비, 글
      r.bs(); r.bd(); r.b(); const bg = r.bl(); if (bg & 0x11) { r.bd(); cmc(r); r.bl(); }   // 줄 간격 방식·비율, 모름, 배경 깃발. 배경(1)이나 테(0x10)가 있으면 크기 비율(BD. 명세 표는 BL이나 기본값 1.5이고 ODA 파일의 비트도 BD), 색(CMC), 투명도(BL)
      if (r.b()) {   // 주석 축척이 아니면: 판(BS), 기본 깃발(B), 겹쳐 적은 칸들(등록 앱은 핸들 흐름), 단 종류(BS)와 단 자료
        r.bs(); r.b(); r.bl(); r.p3(); r.p3(); r.bd(); r.bd(); r.bd(); r.bd();
        const col = r.bs(); if (col) { const n = r.count(10000); r.bd(); r.bd(); const auto = r.b(); r.b(); if (!auto && col === 2) for (let i = 0; i < n; i++) r.bd(); }
      }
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
            const ins = r.p3(), sf = pre ? -1 : r.bb(); let sx = 1, sy = 1, sz = 1;
            if (pre) { sx = r.bd(); sy = r.bd(); sz = r.bd(); }   // R13·R14: 배율 3BD
            else if (sf === 1) { sy = r.dd(1); sz = r.dd(1); } else if (sf === 2) { sx = sy = sz = r.rd(); } else if (sf === 0) { sx = r.rd(); sy = r.dd(sx); sz = r.dd(sx); }
            const rot = r.bd(), e = r.p3(), hasAtt = r.b(), natt = sect && hasAtt ? r.count() : 0;
            let grid = null; if (t === 8) grid = [r.bs(), r.bs(), r.bd(), r.bd()];
            const b = blocks.get(at());
            if (!b) { skip('INSERT(블록 없음)'); break; }
            head(rec, 'INSERT', c); rec.push(2, b.name); xyz(rec, 10, ins); rec.push(41, sx, 42, sy, 43, sz); if (rot) rec.push(50, rot * DEG);
            if (grid) rec.push(70, grid[0], 71, grid[1], 44, grid[2], 45, grid[3]);
            ext(rec, e);
            if (hasAtt) {
              kids(natt, at)(v => {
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
            const verts = kids(sect ? r.count() : 0, at);
            head(rec, 'POLYLINE', c); rec.push(66, 1, 10, 0, 20, 0, 30, elev, 70, flags); if (sw) rec.push(40, sw); if (ew) rec.push(41, ew); ext(rec, e);
            const lname = rec[3];
            verts(v => {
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
          case 0x28: case 0x29: { const p = r.p3(), v = r.p3(); head(rec, t === 0x29 ? 'XLINE' : 'RAY', c); xyz(rec, 10, p); xyz(rec, 11, v); break; }   // 광선·구성선: 기준점과 방향(3BD 둘)
          case 0x13: {
            if (pre) { const a = r.p3(), b = r.p3(); r.bt(); r.be(); head(rec, 'LINE', c); rec.push(10, a[0], 20, a[1], 30, a[2], 11, b[0], 21, b[1], 31, b[2]); break; }   // R13·R14: 3BD 두 점
            const flat = r.b(), x1 = r.rd(), x2 = r.dd(x1), y1 = r.rd(), y2 = r.dd(y1); let z1 = 0, z2 = 0; if (!flat) { z1 = r.rd(); z2 = r.dd(z1); }
            r.bt(); r.be(); head(rec, 'LINE', c); rec.push(10, x1, 20, y1, 30, z1, 11, x2, 21, y2, 31, z2); break;
          }
          case 0x14: case 0x15: case 0x16: case 0x17: case 0x18: case 0x19: case 0x1A: {
            if (v24) r.rc();   // 2010 판부터: 치수 공통 자료 앞의 판 번호 (공개 명세. 견본에 치수가 없어 실제 파일 미확인)
            const e = r.p3(), mid = r.r2(), elev = r.bd(), f1 = r.rc(), text = r.tv(); r.bd(); r.bd(); r.p3(); r.bd(); let meas = null; if (!pre) { r.bs(); r.bs(); r.bd(); meas = r.bd(); } if (u16) { r.b(); r.b(); r.b(); } r.r2();   // R13·R14: 문자 붙임·줄 간격·측정값이 없다   // 2007 판부터: 모르는 비트, 화살표 뒤집기 둘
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
            if (meas != null) rec.push(42, meas); if (ds) rec.push(3, ds); ext(rec, e);
            break;
          }
          case 0x1B: { const p = r.p3(); head(rec, 'POINT', c); xyz(rec, 10, p); break; }
          case 0x1F: case 0x20: {
            r.bt(); const elev = r.bd(), q = [r.r2(), r.r2(), r.r2(), r.r2()], e = r.be();
            head(rec, t === 0x1F ? 'SOLID' : 'TRACE', c); q.forEach((p, i) => rec.push(10 + i, p[0], 20 + i, p[1], 30 + i, elev)); ext(rec, e); break;
          }
          case 0x23: { const p = r.p3(), ax = r.p3(), e = r.p3(), ratio = r.bd(), a1 = r.bd(), a2 = r.bd(); head(rec, 'ELLIPSE', c); xyz(rec, 10, p); xyz(rec, 11, ax); ext(rec, e); rec.push(40, ratio, 41, a1, 42, a2); break; }
          case 0x24: {
            let sc = r.bl();
            // 2013 판부터: 스플라인 깃발(BL)과 매듭 매개변수(BL)가 더해지고, 맞춤점 스플라인인지는 깃발의 1 비트로 정한다(매개변수 15면 조정점)
            if (v27) { const sf = r.bl(), kp = r.bl(); sc = sf & 1 ? 2 : 1; if (kp === 15) sc = 1; }
            const deg = r.bl(); let flags = 8, knots = [], ctl = [], wts = []; const fit = [];
            if (sc === 2) { r.bd(); r.p3(); r.p3(); const n = r.count(); for (let i = 0; i < n; i++) fit.push(r.p3()); }
            else if (sc === 1) {
              const rational = r.b(), closed = r.b(), periodic = r.b(); r.bd(); r.bd();
              const nk = r.count(), nc = r.count(), w = r.b(); flags |= (closed ? 1 : 0) | (periodic ? 2 : 0) | (rational ? 4 : 0);
              for (let i = 0; i < nk; i++) knots.push(r.bd());
              for (let i = 0; i < nc; i++) { ctl.push(r.p3()); if (w) wts.push(r.bd()); }
              // 주기 스플라인: DWG에는 한 주기의 매듭 n+1개와 조정점 n개만 있다. 보통 B-스플라인으로 펼친다 —
              // 매듭은 앞뒤로 차수만큼 한 주기씩 옮겨 붙이고, 조정점은 끝의 차수 개를 앞에 둘러 붙인다 (캐드가 저장한 DXF의 곡선과 1e-9 안으로 같음을 확인)
              const n = ctl.length;
              if (periodic && deg > 0 && n > deg && knots.length === n + 1) {
                const T = knots[n] - knots[0], k2 = [];
                for (let i = deg; i >= 1; i--) k2.push(knots[n - i] - T);
                k2.push(...knots); for (let i = 1; i <= deg; i++) k2.push(knots[i] + T);
                const at2 = k => ((k - deg) % n + n) % n, idx = Array.from({ length: n + deg }, (_, k) => at2(k));
                knots = k2; ctl = idx.map(j => ctl[j]); if (wts.length) wts = idx.map(j => wts[j]);
              }
            } else throw new Error('spline');
            head(rec, 'SPLINE', c); rec.push(70, flags, 71, deg, 72, knots.length, 73, ctl.length, 74, fit.length);
            knots.forEach(k => rec.push(40, k)); ctl.forEach((p, i) => { xyz(rec, 10, p); if (wts.length) rec.push(41, wts[i]); }); fit.forEach(p => xyz(rec, 11, p));
            break;
          }
          case 0x2C: {
            const ins = r.p3(), e = r.p3(), xd = r.p3(), w = r.bd(), rh = u16 ? r.bd() : 0, ht = r.bd(), att = r.bs(), dir = r.bs(); r.bd(); r.bd(); const text = r.tv();
            head(rec, 'MTEXT', c); xyz(rec, 10, ins); rec.push(40, ht, 41, w, 71, att, 72, dir, 1, clean(text)); const st = styles.get(at()); if (st) rec.push(7, st); ext(rec, e); xyz(rec, 11, xd);
            break;
          }
          case 0x2D: {
            r.b(); r.bs(); const path = r.bs(), n = r.count(), pts = []; for (let i = 0; i < n; i++) pts.push(r.p3());
            let arrow = 1; try { r.p3(); r.p3(); r.p3(); if (!v13) r.p3(); r.p3(); if (pre) r.bd(); r.bd(); r.bd(); r.b(); arrow = r.b(); } catch (x) { arrow = 1; }   // 점들 뒤 3BD: R13 4개, R14·2000 5개. R13·R14는 이어서 DIMGAP(BD)이 하나 더 있다(독립 검수에서 비트를 맞춰 확인)
            head(rec, 'LEADER', c); rec.push(71, arrow, 72, path, 76, pts.length); pts.forEach(p => xyz(rec, 10, p));
            break;
          }
          case 0x4D: {
            const f = r.bs(), cw = f & 4 ? r.bd() : 0, elev = f & 8 ? r.bd() : 0; if (f & 2) r.bd(); const e = f & 1 ? r.p3() : [0, 0, 1];
            // 2010 판부터: 깃발 1024면 볼록 수 다음에 꼭짓점 식별자 수(BL), 볼록 값들 다음에 그만큼의 식별자(BL)가 있다 (공개 명세. DXF 그룹 91. 견본에 이 깃발이 없어 실제 파일 미확인)
            const n = r.count(), nb = f & 16 ? r.count() : 0, nid = v24 && f & 1024 ? r.count() : 0, nw = f & 32 ? r.count() : 0, pts = [], bul = [], wid = [];
            for (let i = 0; i < n; i++) pts.push(i && !pre ? [r.dd(pts[i - 1][0]), r.dd(pts[i - 1][1])] : r.r2());   // R14: 꼭짓점마다 2RD (2000 판부터 앞 점 기준 DD)
            for (let i = 0; i < nb; i++) bul.push(r.bd());
            for (let i = 0; i < nid; i++) r.bl();
            for (let i = 0; i < nw; i++) wid.push([r.bd(), r.bd()]);
            head(rec, 'LWPOLYLINE', c); rec.push(90, n, 70, (f & 512 ? 1 : 0) | (f & 256 ? 128 : 0)); if (cw) rec.push(43, cw); if (elev) rec.push(38, elev);
            pts.forEach((p, i) => { rec.push(10, p[0], 20, p[1]); if (wid[i] && (wid[i][0] || wid[i][1])) rec.push(40, wid[i][0], 41, wid[i][1]); if (bul[i]) rec.push(42, bul[i]); });
            ext(rec, e);
            break;
          }
          case 0x4E: {
            if (sect) { r.bl(); r.bl(); r.bd(); r.bd(); r.bl(); r.bd(); const ng = r.count(1000); for (let i = 0; i < ng; i++) { r.bd(); r.bs(); r.bl(); r.rc(); } r.tv(); }   // 2004 판부터: 그러데이션 채우기 자료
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
      if (rec.length && o.eed) {   // 디캐드가 붙인 확장 자료(1001 DECAD, 1000 글)를 첫 기록 끝에 되살린다
        const add = [];
        for (const x of o.eed) {
          if (String(appids.get(x.app) || '').toUpperCase() !== 'DECAD') continue;
          const s = eedStrings(x.b); if (!s) continue;
          add.push(1001, 'DECAD'); for (const v of s) add.push(1000, v);
        }
        if (add.length) { let k = 2; while (k < rec.length && rec[k] !== 0) k += 2; rec.splice(k, 0, ...add); }
      }
      for (const v of rec) buf.push(v);
      return c.next;
    }

    // ---- 블록과 모형 공간 ----
    const msp = [];
    for (const b of blocks.values()) {
      const up = b.name.toUpperCase(); b.model = up === '*MODEL_SPACE'; b.paper = up.startsWith('*PAPER_SPACE');
      if (b.xref) { skip('외부 참조 블록'); continue; }
      if (b.paper) { walkB(b, o => { let c; try { c = common(o); links(o, c); } catch (e) { return 0; } if (TOP.has(o.type)) skip('종이 공간 객체'); return c.next; }); continue; }
      walkB(b, o => entity(o, b.model ? msp : b.buf));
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
    if (tstyle != null) put(9, '$TEXTSTYLE', 7, tstyle);
    if (insunits != null) put(9, '$INSUNITS', 70, insunits);
    put(0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, ltInfo.size);
    for (const l of ltInfo.values()) { put(0, 'LTYPE', 2, l.name, 70, 0, 3, l.desc, 72, 65, 73, l.dashes.length, 40, l.dashes.reduce((a, v) => a + Math.abs(v), 0)); l.dashes.forEach(v => put(49, v, 74, 0)); }
    put(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, layers.size);
    for (const l of layers.values()) { put(0, 'LAYER', 2, l.name, 70, l.frozen ? 1 : 0, 62, l.off ? -Math.abs(l.color || 7) : l.color, 6, l.ltname); if (l.lw < LW.length) put(370, LW[l.lw]); }
    put(0, 'ENDTAB', 0, 'TABLE', 2, 'STYLE', 70, styleInfo.size);
    for (const s of styleInfo.values()) {
      put(0, 'STYLE', 2, s.name, 70, (s.shape ? 1 : 0) | (s.vert ? 4 : 0), 40, s.fixed, 41, s.wf, 50, s.obl * DEG, 71, s.gen, 42, s.last, 3, s.font, 4, s.big);
      for (const x of s.eed || []) { if (String(appids.get(x.app) || '').toUpperCase() !== 'DECAD') continue; const v = eedStrings(x.b); if (v) { put(1001, 'DECAD'); v.forEach(c => put(1000, c)); } }   // 디캐드의 스타일 높이
    }
    put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
    for (const b of blocks.values()) {
      if (b.model || b.paper || b.xref) continue;
      put(0, 'BLOCK', 8, '0', 2, b.name, 70, 0, 10, b.base[0], 20, b.base[1], 30, b.base[2], 3, b.name);
      for (const v of b.buf) out.push(String(v)); put(0, 'ENDBLK', 8, '0');
    }
    put(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'); for (const v of msp) out.push(String(v)); put(0, 'ENDSEC', 0, 'EOF');

    if (headerMiss) notes.push(`${VERS[ver]} 판 DWG의 머리말(선 종류 축척·현재 도면층·단위)을 읽지 못해 기본값으로 열었습니다.`);
    if (crcBad) notes.push(`DWG에서 검사값(CRC)이 맞지 않는 객체 ${crcBad}개를 건너뛰었습니다. 파일이 깨졌을 수 있습니다.`);
    if (sec21 && sec21.broken.length) notes.push(`${VERS[ver]} 판 DWG에서 깨진 페이지(${sec21.broken.join(', ')})를 건너뛰었습니다. 그 안의 객체는 빠졌을 수 있습니다.`);
    if (mlAtt) notes.push(`여러 줄 속성 ${mlAtt}개는 첫 줄 값만 가져왔습니다. (디캐드 속성은 한 줄이라 둘째 줄부터는 빠집니다)`);
    if (trueColors) notes.push(`DWG의 RGB 색 ${trueColors}곳은 아직 색 번호 7(흰색·검정)로 엽니다.`);
    const sk = Object.keys(skipped);
    if (sk.length) notes.push('DWG에서 건너뛴 것: ' + sk.map(k => `${k} ${skipped[k]}개`).join(', '));
    const done = settle(out.join('\n') + '\n');
    if (done.korean) notes.push(`DWG 머리의 코드 페이지 표시(${codepage}번)와 달리 글자가 한글로 읽혀 한글로 열었습니다.`);
    if (unsure) notes.push('이 DWG는 글자의 코드 페이지가 한국어로 적혀 있지 않아 적힌 대로 읽었습니다. 한글이 깨져 보이면 캐드에서 DXF로 저장해 여세요.');
    return { text: done.text, notes, version: VERS[ver], units: insunits, attOff };
  }

  // =====================================================================
  // DWG 쓰기 (2000 판, AC1015). DXF 글자를 받아 같은 내용의 DWG 바이트를 만든다.
  //   dxfToDWG(dxfText, opt) → { bytes, notes }
  //   opt.units: 'm'이면 단위 m(INSUNITS 6), 'mm'이면 mm(4). 없으면 DXF의 디캐드 설명 줄을 따르고, 그것도 없으면 mm.
  //   opt.now: 저장 시각(1970년부터의 밀리초). 시험에서 같은 바이트를 얻으려고 쓴다.
  // 틀 파일 없이 모든 구역(파일 머리, 보조 머리, 미리보기, 머리말 변수, 클래스, 객체, 객체 지도, 둘째 머리)을 직접 쓴다.
  // 구역마다 함수를 나눠 두어, 나중에 캐드가 저장한 빈 도면을 틀로 받으면 그 함수만 갈아 끼울 수 있다.
  // 형식은 공개 구조 설명(Open Design Specification)과, 변환 프로그램(ODA)이 만든 파일을 관찰한 것으로만 맞췄다.
  // 담는 것: 선·원·호·점·솔리드·문자·폴리선(LWPOLYLINE으로)·블록과 삽입, 도면층·선 종류·문자 스타일. 그 밖의 DXF 객체는 건너뛰고 알린다.
  // =====================================================================
  const SENT = {
    file: '95A04E2899821AE55E41E05F9D3A4D00', hdrS: 'CF7B1F23FDDE38A95F7C68B84E6D335F', hdrE: '3084E0DC0221C756A0839747B192CCA0',
    clsS: '8DA1C4B8C4A9F8C5C0DCF45FE7CFB68A', clsE: '725E3B473B56073A3F230BA018304975', imgS: '1F256D07D43628289D57CA3F9D44102B',
    imgE: 'E0DA92F82BC9D7D762A835C062BBEFD4', secS: 'D47B21CE28939FBF53244009123CAA01', secE: '2B84DE31D76C6040ACDBBFF6EDC355FE',
  };
  const hex = s => Uint8Array.from(s.match(/../g), v => parseInt(v, 16));
  // 보조 머리(0x7B바이트): 앞 0x3F바이트와 뒤 40바이트는 관찰한 파일들에서 늘 같았다. 사이에 만든 날·고친 날·다음 핸들 번호가 온다
  const AUX_HEAD = 'ff77011700060001000000ffffffff010000000000000017000600170006000500930805009308000001000000000000000000000000000000000000000000';
  const AUX_TAIL = '00000000000001000000000000000000000000000100000000000000000000000000000000000000';

  function crc16(u8, from, to, seed) {
    let c = seed;
    for (let i = from; i < to; i++) { c ^= u8[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xA001 : c >>> 1; }
    return c;
  }

// ==== 2007 판(AC1021) 파일 그릇 쓰기 ====
  // 공개 명세 5장(파일 머리 5.2.1, 시스템 페이지 5.3, 자료 페이지 5.4, 무작위 부호 5.11, 64비트 CRC 5.12, RS 부호 5.13)대로 쓴다.
  // 계산 방법은 오토캐드가 저장한 2007 판 샘플의 값(머리 CRC, 페이지 CRC·검사값, RS 패리티, 머리 확인 자료)과 맞는 것을 확인했다
  const W21 = (() => {
    // --- RS 부호: GF(256), 근 a^1..a^(n-k), 자료 바이트는 낮은 차수부터, 패리티는 자료 뒤에 낮은 차수부터 ---
    function rs(n, k, pp) {
      const exp = new Uint8Array(512), log = new Int16Array(256); let x = 1;
      for (let i = 0; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 0x100) x ^= pp; }
      for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
      const mul = (a, b) => (a && b ? exp[log[a] + log[b]] : 0), t = n - k;
      let g = [1];
      for (let i = 0; i < t; i++) { const r = exp[1 + i], ng = new Array(g.length + 1).fill(0); for (let j = 0; j < g.length; j++) { ng[j] ^= mul(g[j], r); ng[j + 1] ^= g[j]; } g = ng; }
      const gm = g.map(c => (c ? log[c] : -1));
      const parity = (src, off) => {   // src[off .. off+k) → t 바이트
        const bb = new Uint8Array(t);
        for (let i = k - 1; i >= 0; i--) {
          const fb = src[off + i] ^ bb[t - 1];
          for (let j = t - 1; j > 0; j--) bb[j] = bb[j - 1] ^ (fb && gm[j] >= 0 ? exp[log[fb] + gm[j]] : 0);
          bb[0] = fb && gm[0] >= 0 ? exp[log[fb] + gm[0]] : 0;
        }
        return bb;
      };
      return { n, k, parity, exp, log };
    }
    const SYS = rs(255, 239, 0x169), DATA = rs(255, 251, 0x11D);   // 다항식 계수 (1,0,0,1,0,1,1,0)와 (1,0,1,1,1,0,0,0)
    // 엇갈림: blocks개의 묶음(k바이트씩, 모자라면 pad로 채움)을 부호화해 i번째 묶음의 j번째 바이트를 j*blocks+i 자리에
    function interleave(C, data, blocks, pad) {
      const src = new Uint8Array(blocks * C.k); src.set(data.subarray(0, Math.min(data.length, src.length)));
      for (let i = data.length; i < src.length; i++) src[i] = pad();
      const out = new Uint8Array(blocks * 255);
      for (let i = 0; i < blocks; i++) {
        const p = C.parity(src, i * C.k);
        for (let j = 0; j < C.k; j++) out[j * blocks + i] = src[i * C.k + j];
        for (let j = 0; j < 255 - C.k; j++) out[(C.k + j) * blocks + i] = p[j];
      }
      return out;
    }
    // --- 64비트 CRC (위·아래 32비트로 나눠 계산) ---
    const tbl = s => { const a = s.match(/[0-9a-f]{16}/g), hi = new Uint32Array(256), lo = new Uint32Array(256); a.forEach((h, i) => { hi[i] = parseInt(h.slice(0, 8), 16); lo[i] = parseInt(h.slice(8), 16); }); return { hi, lo }; };
    let NT = null, MT = null;
    const tables = () => {
      if (NT) return;
      // 정상 CRC(ECMA-182, 다항식 0x42F0E1EBA9EA3693)와 거울 CRC(그 반대 순서) 표를 다항식에서 만든다
      const P = 0x42F0E1EBA9EA3693n, M64 = (1n << 64n) - 1n, n = [], m = [];
      for (let i = 0; i < 256; i++) { let c = BigInt(i) << 56n; for (let k = 0; k < 8; k++) c = (c & (1n << 63n)) ? ((c << 1n) ^ P) & M64 : (c << 1n) & M64; n.push(c.toString(16).padStart(16, '0')); }
      // 거울 CRC 표: 오른쪽으로 미는 방식, 다항식 0x95AC9329AC4BC9B5 (명세 표 256칸과 같은 것을 확인)
      const R = 0x95AC9329AC4BC9B5n; for (let i = 0; i < 256; i++) { let c = BigInt(i); for (let k = 0; k < 8; k++) c = (c & 1n) ? (c >> 1n) ^ R : c >> 1n; m.push(c.toString(16).padStart(16, '0')); }
      NT = tbl(n.join(' ')); MT = tbl(m.join(' '));
    };
    const ORD = [null, [[1, 0]], [[1, 0], [1, 1]], [[2, 0], [1, 2]], [[2, 2], [2, 0]], [[4, 0], [1, 4]], [[4, 0], [2, 4]], [[4, 0], [3, 4]], [[4, 4], [4, 0]]];
    const ord8 = [6, 7, 4, 5, 2, 3, 0, 1];
    const order = (n, base, out) => { if (n === 1) { out.push(base); return; } for (const [s, o] of ORD[n]) order(s, base + o, out); };
    // seed: BigInt. 결과 BigInt
    function crc64(data, seed, mirrored) {
      tables();
      let hi = Number((seed >> 32n) & 0xffffffffn) >>> 0, lo = Number(seed & 0xffffffffn) >>> 0;
      const T = mirrored ? MT : NT;
      const one = b => {
        if (mirrored) { const i = (lo ^ b) & 255; lo = (T.lo[i] ^ ((lo >>> 8) | (hi << 24))) >>> 0; hi = (T.hi[i] ^ (hi >>> 8)) >>> 0; }
        else { const i = (b ^ (hi >>> 24)) & 255; hi = (T.hi[i] ^ ((hi << 8) | (lo >>> 24))) >>> 0; lo = (T.lo[i] ^ (lo << 8)) >>> 0; }
      };
      const n = data.length; let i = 0;
      for (; i + 8 <= n; i += 8) for (const o of ord8) one(data[i + o]);
      if (n - i) { const rest = []; order(n - i, i, rest); for (const k of rest) one(data[k]); }
      let v = (BigInt(hi) << 32n) | BigInt(lo);
      if (!mirrored) v = ~v & ((1n << 64n) - 1n);
      return v;
    }
    const M64 = (1n << 64n) - 1n;
    const seed1 = (s, len) => { let x = ((s + BigInt(len)) * 0x343fdn + 0x269ec3n) & M64; x = (x | (x * (0x343fdn << 32n) + (0x269ec3n << 32n))) & M64; return ~x & M64; };
    const seed2 = (s, len) => { let x = ((s + BigInt(len)) * 0x343fdn + 0x269ec3n) & M64; x = (x * ((1n << 32n) + 0x343fdn) + (BigInt(len) + 0x269ec3n)) & M64; return ~x & M64; };
    // 자료 페이지 검사값 (5.4.1)
    function checksum(seed, d) {
      let length = d.length, p = 0;
      const s = (BigInt(seed) + BigInt(length)) * 0x343fdn + 0x269ec3n;
      let a = Number(s & 0xffffn), b = Number((s >> 16n) & 0xffffn);
      const one = k => { a += d[k]; b += a; }, two = k => { one(k); one(k + 1); };
      while (length) {
        const big = Math.min(0x15b0, length); length -= big;
        let c = big >> 3; while (c--) { two(p + 6); two(p + 4); two(p + 2); two(p); p += 8; }
        const r = big & 7;
        if (r === 1) one(p); else if (r === 2) two(p); else if (r === 3) { two(p); one(p + 2); } else if (r === 4) { two(p + 2); two(p); }
        else if (r === 5) { two(p + 2); two(p); one(p + 4); } else if (r === 6) { two(p + 2); two(p); two(p + 4); } else if (r === 7) { two(p + 2); two(p); two(p + 4); one(p + 6); }
        p += r; a %= 0xfff1; b %= 0xfff1;
      }
      return ((b << 16) | (a & 0xffff)) >>> 0;
    }
    // --- 무작위 부호 (5.11) ---
    function random(seed) {
      const T = new Uint32Array(0x270);
      T[0] = (Math.imul(Number(seed & 0xffffffffn), 0x343fd) + 0x269ec3) >>> 0;
      T[1] = (Math.imul(Number((seed >> 32n) & 0xffffffffn), 0x343fd) + 0x269ec3) >>> 0;
      let v = T[1]; for (let i = 2; i < 0x270; i++) { v = (Math.imul((v >>> 0x1e) ^ v, 0x6c078965) + i) >>> 0; T[i] = v; }
      let index = 0; const padW = new Uint32Array(0x80);
      for (let i = 0; i < 0x80; i++) { if (index >= 0x270) index = 0; padW[i] = T[index]; index++; }
      const padB = new Uint8Array(padW.buffer.slice(0)); let pi = 0;   // 채움 바이트 (작은 끝)
      const next = () => { index += 2; if (index >= 0x270) index = 0; return BigInt(T[index]) | (BigInt(T[index + 1]) << 32n); };
      const encode = value => {
        const r = next(); let lo = Number(r & 0xdf7df7dfn) >>> 0, hi = Number((r >> 32n) & 0xf7df7df7n) >>> 0;
        if (value & 0x200) lo |= 0x20; if (value & 0x100) lo |= 0x800; if (value & 0x80) lo |= 0x20000; if (value & 0x40) lo |= 0x800000; if (value & 0x20) lo |= 0x20000000;
        if (value & 0x10) hi |= 0x08; if (value & 0x8) hi |= 0x200; if (value & 0x4) hi |= 0x8000; if (value & 0x2) hi |= 0x200000; if (value & 0x1) hi |= 0x8000000;
        return BigInt(lo >>> 0) | (BigInt(hi >>> 0) << 32n);
      };
      return { next, encode, pad: () => padB[pi++ & 511] };
    }
    const rot = (v, c) => { const s = Number(c & 0x1fn); return s ? ((v << BigInt(s)) | (v >> BigInt(64 - s))) & M64 : v; };
    const put64 = (u, o, v) => { v = BigInt.asUintN(64, BigInt(v)); for (let k = 0; k < 8; k++) { u[o + k] = Number(v & 255n); v >>= 8n; } };
    const le64 = vals => { const u = new Uint8Array(vals.length * 8); vals.forEach((v, i) => put64(u, i * 8, v)); return u; };
    const align = (n, a) => Math.ceil(n / a) * a;

    // 시스템 페이지 (5.3): 압축하지 않고, 되풀어 RS(239) 엇갈림 부호화
    function sysPage(data, R) {
      const aligned = align(Math.max(data.length, 1), 8);
      let size = Math.ceil(aligned * 2 / 239) * 255; size = size < 0x400 ? 0x400 : align(size, 0x20);
      const maxBlocks = Math.floor(size / 255), factor = Math.max(1, Math.floor(maxBlocks * 239 / aligned));
      const buf = new Uint8Array(aligned * factor); for (let k = 0; k < factor; k++) buf.set(data, k * aligned);
      const blocks = Math.ceil(buf.length / 239), enc = interleave(SYS, buf, blocks, R.pad);
      const page = new Uint8Array(size); page.set(enc); for (let i = enc.length; i < size; i++) page[i] = R.pad();
      const crc = crc64(data, seed1(0n, data.length), true);
      return { page, factor, crcU: crc, crcC: crc, size: data.length };
    }
    // 자료 페이지 (5.4): 압축하지 않는다. encoding 4 = RS(251) 엇갈림, 1 = 그대로(페이지는 최대 크기 + 0x20)
    function dataPage(data, enc, max) {
      const sum = checksum(0, data), crc = crc64(data, seed1(0n, data.length), true);
      let page;
      if (enc === 4) { const padded = new Uint8Array(align(data.length, 8)); padded.set(data); const blocks = Math.ceil(padded.length / 251); const e = interleave(DATA, padded, blocks, () => 0); page = new Uint8Array(align(e.length, 0x20)); page.set(e); }
      else { page = new Uint8Array(align(max + 0x20, 0x20)); page.set(data); }
      return { page, sum, crc };
    }

    // 파일 전체. secs: [{ name, data, max, enc, hash }] (구역 목록 순서), opt.seed: 무작위 시드(BigInt), meta: 앞 0x80바이트에 적을 값
    function build(secs, opt = {}) {
      const R = random(opt.seed != null ? BigInt(opt.seed) : 0x5DECAD2007n);
      const pages = [];   // { id, bytes }
      let id = 0;
      const smEntries = [];
      // 구역 자료를 페이지로 (오토캐드처럼 요약·미리보기·응용 정보를 앞에)
      const fileOrder = opt.fileOrder || secs.map(s => s.name);
      const placed = new Map();
      for (const name of fileOrder) {
        const s = secs.find(x => x.name === name); if (!s) continue;
        const list = [];
        for (let off = 0; s.name && (off < s.data.length || (off === 0 && !list.length)); off += s.max) {
          const part = s.data.subarray(off, Math.min(off + s.max, s.data.length));
          if (!part.length && off) break;
          const p = dataPage(part, s.enc, s.max); const pid = ++id;
          pages.push({ id: pid, bytes: p.page }); list.push({ off, size: p.page.length, id: pid, usize: part.length, csize: part.length, sum: p.sum, crc: p.crc });
          if (!s.data.length) break;
        }
        placed.set(name, list);
      }
      for (const s of secs) {
        const list = placed.get(s.name) || [], nameB = new Uint8Array(s.name.length ? (s.name.length + 1) * 2 : 0);
        for (let i = 0; i < s.name.length; i++) { nameB[i * 2] = s.name.charCodeAt(i) & 255; nameB[i * 2 + 1] = s.name.charCodeAt(i) >> 8; }
        const head = new Uint8Array(64); put64(head, 0, s.data.length); put64(head, 8, s.max); put64(head, 16, s.comp || 0); put64(head, 24, s.hash); put64(head, 32, nameB.length); put64(head, 40, 0); put64(head, 48, s.enc); put64(head, 56, list.length);
        smEntries.push(head, nameB);
        for (const p of list) { const e = new Uint8Array(56); put64(e, 0, p.off); put64(e, 8, p.size); put64(e, 16, p.id); put64(e, 24, p.usize); put64(e, 32, p.csize); put64(e, 40, p.sum); put64(e, 48, p.crc); smEntries.push(e); }
      }
      const smData = concat(smEntries), sm = sysPage(smData, R), smId = ++id, sm2Id = ++id;
      pages.push({ id: smId, bytes: sm.page }, { id: sm2Id, bytes: sm.page });
      // 페이지 목록: 자기 자신(두 벌)까지 넣어야 크기가 정해진다 (크기는 자료 길이와 무관하게 페이지 수로 정해짐)
      const pmId = ++id, pm2Id = ++id, n = pages.length + 2, pmData = new Uint8Array(n * 16);
      let pmPage = sysPage(pmData, R);
      const all = pages.concat([{ id: pmId, bytes: pmPage.page }, { id: pm2Id, bytes: pmPage.page }]);
      all.forEach((p, i) => { put64(pmData, i * 16, p.bytes.length); put64(pmData, i * 16 + 8, p.id); });
      pmPage = sysPage(pmData, R); all[all.length - 2].bytes = pmPage.page; all[all.length - 1].bytes = pmPage.page;
      const offs = new Map(); let off = 0; for (const p of all) { offs.set(p.id, off); off += p.bytes.length; }
      const header2 = off, fileSize = 0x480 + off + 0x400;
      // 파일 머리 (5.2)
      const H = new Uint8Array(0x110);
      const smSeed = R.encode(0), pmSeed = R.encode(0);
      const r1 = R.next(), r2 = R.next(), encSeed = R.encode(0);
      const b = []; b[0] = rot(r1, r2); b[1] = rot(b[0], b[0]); b[2] = rot(r2, b[1]); b[3] = rot(b[2], b[2]); b[4] = rot(r1, b[3]); b[5] = rot(b[4], b[4]); b[6] = rot(b[5], b[5]); b[7] = rot(b[6], b[6]);
      const ncrc = crc64(le64(b), ~r2 & M64, false);
      const m = []; m[0] = rot(r1, r2); m[1] = rot(ncrc, m[0]); m[2] = rot(r2, m[1]); m[3] = rot(ncrc, m[2]); m[4] = rot(r1, m[3]); m[5] = rot(ncrc, m[4]); m[6] = rot(r2, m[5]); m[7] = rot(m[6], m[6]);
      const mcrc = crc64(le64(m), ~r1 & M64, true);
      const crcSeedEnc = R.encode(0);
      [[0x00, 0x70], [0x08, fileSize], [0x10, pmPage.crcC], [0x18, pmPage.factor], [0x20, pmSeed], [0x28, offs.get(pm2Id)], [0x30, pm2Id], [0x38, offs.get(pmId)], [0x40, pmId], [0x48, header2],
        [0x50, pmData.length], [0x58, pmData.length], [0x60, all.length], [0x68, id], [0x70, 0x20], [0x78, 0x40], [0x80, pmPage.crcU], [0x88, 0xf800], [0x90, 4], [0x98, 1],
        [0xA0, secs.length], [0xA8, sm.crcU], [0xB0, smData.length], [0xB8, sm2Id], [0xC0, smId], [0xC8, smData.length], [0xD0, sm.crcC], [0xD8, sm.factor], [0xE0, smSeed], [0xE8, 0x60100],
        [0xF0, 0], [0xF8, crcSeedEnc], [0x100, opt.seed != null ? BigInt(opt.seed) : 0x5DECAD2007n]].forEach(([o, v]) => put64(H, o, v));
      put64(H, 0x108, crc64(H, seed2(0n, 0x110), false));
      // 확인 순서 (5.2.1.4)와 RS 앞 묶음 (5.2.1.5)
      const q1 = R.next(), q2 = rot(q1, q1), qcrc = crc64(le64([q1, q2]), seed1(0n, 16), false);
      const compCrc = crc64(H, seed2(0n, H.length), false);
      const block = new Uint8Array(32 + 0x110); put64(block, 0, qcrc); put64(block, 8, q1); put64(block, 16, compCrc); put64(block, 24, -0x110); block.set(H, 32);
      const pre = new Uint8Array(3 * 239); let o = 0; while (o + block.length <= pre.length) { pre.set(block, o); o += block.length; } for (; o < pre.length; o++) pre[o] = R.pad();
      const hp = new Uint8Array(0x400); hp.set(interleave(SYS, pre, 3, R.pad)); for (let i = 765; i < 0x3d8; i++) hp[i] = R.pad();
      [ncrc, mcrc, r1, r2, encSeed].forEach((v, i) => put64(hp, 0x3d8 + i * 8, v));
      // 앞 0x80바이트
      const u = new Uint8Array(fileSize), dv = new DataView(u.buffer);
      'AC1021'.split('').forEach((ch, i) => { u[i] = ch.charCodeAt(0); });
      u[0x0B] = 0x32; u[0x0C] = 3; u[0x11] = 0x1f; u[0x12] = 0x51; dv.setUint16(0x13, opt.codepage || 40, true); u[0x16] = 0x1f; u[0x17] = 0x51;   /* 오토캐드 2008이 적는 값(샘플) */
      const addr = nm => { const l = placed.get(nm); return l && l.length ? 0x480 + offs.get(l[0].id) : 0; };
      dv.setUint32(0x0D, addr('AcDb:Preview'), true); dv.setUint32(0x20, addr('AcDb:SummaryInfo'), true); dv.setUint32(0x28, 0x80, true); dv.setUint32(0x2C, addr('AcDb:AppInfo'), true); dv.setUint32(0x30, addr('AcDb:AppInfoHistory'), true); dv.setUint32(0x34, 2, true);
      u.set(hp, 0x80);
      for (const p of all) u.set(p.bytes, 0x480 + offs.get(p.id));
      u.set(hp, 0x480 + header2);
      return u;
    }
    return { build, crc64, seed1, seed2, checksum, random, rot, SYS, DATA, interleave, le64 };
  })();

  // ---- 비트 단위로 쓰기 ----
  // v21: 2007 판. 글자(ts)는 따로 모았다가(W.S) 객체 끝의 문자열 흐름으로 붙인다
  function bitWriter(v21) {
    let buf = new Uint8Array(256), pos = 0;
    const f = new DataView(new ArrayBuffer(8));
    const grow = n => { const need = (pos + n + 7) >> 3; if (need > buf.length) { let len = buf.length * 2; while (len < need) len *= 2; const nb = new Uint8Array(len); nb.set(buf); buf = nb; } };
    const bytesOf = v => { f.setFloat64(0, v, true); return [0, 1, 2, 3, 4, 5, 6, 7].map(i => f.getUint8(i)); };
    const W = {
      get pos() { return pos; },
      bits(v, n) { grow(n); for (let i = n - 1; i >= 0; i--) { if ((v >>> i) & 1) buf[pos >> 3] |= 0x80 >> (pos & 7); pos++; } },
      b(v) { W.bits(v ? 1 : 0, 1); },
      bb(v) { W.bits(v, 2); },
      rc(v) { v &= 255; if (!(pos & 7)) { grow(8); buf[pos >> 3] = v; pos += 8; } else W.bits(v, 8); },
      rs(v) { W.rc(v); W.rc(v >>> 8); },
      rl(v) { v = v >>> 0; W.rs(v & 0xffff); W.rs(v >>> 16); },
      rd(v) { for (const x of bytesOf(v)) W.rc(x); },
      bs(v) { v &= 0xffff; if (v === 0) W.bb(2); else if (v === 256) W.bb(3); else if (v < 256) { W.bb(1); W.rc(v); } else { W.bb(0); W.rs(v); } },
      bl(v, long) { v = v >>> 0; if (!long && v === 0) W.bb(2); else if (!long && v < 256) { W.bb(1); W.rc(v); } else { W.bb(0); W.rl(v); } },
      bd(v) { if (v === 0) W.bb(2); else if (v === 1) W.bb(1); else { W.bb(0); W.rd(v); } },
      // 기본값이 있는 실수: 기본값과 같은 바이트는 적지 않는다
      dd(v, def) {
        const a = bytesOf(v), d = bytesOf(def);
        if (a.every((x, i) => x === d[i])) W.bb(0);
        else if (a[4] === d[4] && a[5] === d[5] && a[6] === d[6] && a[7] === d[7]) { W.bb(1); for (let i = 0; i < 4; i++) W.rc(a[i]); }
        else if (a[6] === d[6] && a[7] === d[7]) { W.bb(2); W.rc(a[4]); W.rc(a[5]); for (let i = 0; i < 4; i++) W.rc(a[i]); }
        else { W.bb(3); W.rd(v); }
      },
      h(code, v) { const a = []; for (let x = v; x > 0; x = Math.floor(x / 256)) a.unshift(x % 256); W.bits(code, 4); W.bits(a.length, 4); a.forEach(W.rc); },
      tv(a) { W.bs(a.length); for (let i = 0; i < a.length; i++) W.rc(a[i]); },
      // 글자: 2000 판은 949 바이트(TV)로 그 자리에, 2007 판은 UTF-16(TU: BS 글자 수, 글자마다 RS)으로 문자열 흐름에
      ts(s, max) {
        s = String(s);
        if (!v21) { W.tv(cutBytes(encode(s), max || 32000)); return; }
        if (!W.S) W.S = bitWriter(false);
        let u = s.slice(0, max || 32000); if (/[\uD800-\uDBFF]$/.test(u)) u = u.slice(0, -1);   // 서로게이트 짝의 가운데에서 자르지 않는다
        W.S.bs(u.length); for (let i = 0; i < u.length; i++) W.S.rs(u.charCodeAt(i));
      },
      // 다른 쓰기의 비트를 그대로 붙인다
      append(o) { const b = o.bytes(), n = o.pos; for (let i = 0; i < n >> 3; i++) W.rc(b[i]); for (let i = (n >> 3) * 8; i < n; i++) W.b((b[i >> 3] >> (7 - (i & 7))) & 1); },
      // 2007 판: 문자열 흐름을 붙이고 [크기 RS(필요하면 위 자리 RS 먼저)][있음 비트]로 닫는다. 글자가 없으면 0 비트 하나
      closeStrings() {
        if (!v21) return;
        const S = W.S; W.S = null;
        if (!S || !S.pos) { W.b(0); return; }
        W.append(S); const n = S.pos;
        if (n >= 0x8000) { W.rs(n >>> 15); W.rs((n & 0x7fff) | 0x8000); } else W.rs(n);
        W.b(1);
      },
      p3(p) { W.bd(p[0]); W.bd(p[1]); W.bd(p[2]); },
      r2(p) { W.rd(p[0]); W.rd(p[1]); },
      be(e) { if (!e || (e[0] === 0 && e[1] === 0 && e[2] === 1)) W.b(1); else { W.b(0); W.p3(e); } },
      bt(v) { if (!v) W.b(1); else { W.b(0); W.bd(v); } },
      at(p, fn) { const save = pos; pos = p; fn(); pos = save; },   // 비워 둔 자리(0)에 나중에 채운다
      bytes() { return buf.slice(0, (pos + 7) >> 3); },
    };
    return W;
  }

  // 객체 하나: [MS 크기][종류 BS · 자료 비트 수 RL · 핸들 · 확장 자료 · 내용][핸들 줄][CRC]. 비트 수는 종류부터 핸들 줄 앞까지다
  // 2007 판(packObject.v21이 참)은 글자를 문자열 흐름으로 모아 자료 끝에 붙이고, 비트 수(RL)는 그 끝(핸들 줄 앞)까지다
  function packObject(type, handle, data, hands, eed) {
    const v21 = packObject.v21, W = bitWriter(v21); W.bs(type); const at = W.pos; W.rl(0); W.h(0, handle);
    for (const x of eed || []) { W.bs(x.bytes.length); W.h(5, x.app); for (const v of x.bytes) W.rc(v); }
    W.bs(0);
    data(W); W.closeStrings(); const n = W.pos; W.at(at, () => W.rl(n)); hands(W);
    const body = W.bytes(), ms = [];
    let s = body.length; do { let w = s % 0x8000; s = Math.floor(s / 0x8000); if (s) w |= 0x8000; ms.push(w & 255, w >> 8); } while (s);
    const out = new Uint8Array(ms.length + body.length + 2); out.set(ms); out.set(body, ms.length);
    const c = crc16(out, 0, out.length - 2, 0xC0C1); out[out.length - 2] = c & 255; out[out.length - 1] = c >> 8;
    return out;
  }

  // ---- 글자: 한국어 코드 페이지(949) 바이트로. 949에 없는 글자는 \U+XXXX로 적는다(캐드가 그 글자로 보여 준다) ----
  let CP949 = null;
  const cp949 = () => {
    if (CP949) return CP949;
    CP949 = new Map();
    let dec = null; try { dec = new TextDecoder('euc-kr', { fatal: true }); } catch (e) { return CP949; }
    for (let a = 0x81; a <= 0xFE; a++) for (let b = 0x41; b <= 0xFE; b++) {
      let s; try { s = dec.decode(Uint8Array.of(a, b)); } catch (e) { continue; }
      if (s.length === 1 && s.charCodeAt(0) >= 0x80 && !CP949.has(s)) CP949.set(s, [a, b]);
    }
    return CP949;
  };
  const encode = str => {
    const out = [], map = cp949();
    for (const ch of String(str)) {
      const c = ch.codePointAt(0);
      if (c < 0x80) { if (c >= 0x20 || c === 9) out.push(c); continue; }
      const m = map.get(ch);
      if (m) out.push(m[0], m[1]);
      else if (c > 0xffff) { out.push(63); encode.astral++; }   // 이모지 등 BMP 밖 글자는 캐드의 \U+XXXX(4자리)로 적을 수 없어 ?로
      else for (const v of '\\U+' + c.toString(16).toUpperCase().padStart(4, '0')) out.push(v.charCodeAt(0));
    }
    return out;
  };
  encode.astral = 0;
  // 949 바이트 열을 최대 max 바이트로 자른다. 2바이트 글자의 가운데에서 자르지 않는다
  const cutBytes = (b, max) => { let i = 0; while (i < b.length) { const n = b[i] >= 0x81 && i + 1 < b.length ? 2 : 1; if (i + n > max) break; i += n; } return b.slice(0, i); };
  const splitBytes = (b, max) => { const out = []; let rest = b; do { const p = cutBytes(rest, max); out.push(p); rest = rest.slice(p.length); } while (rest.length); return out; };
  // 캐드의 기호 이름(도면층·블록)에 쓸 수 없는 글자를 _로 바꾸고 255자로 줄인다
  // 겹치는 이름 뒤에 _를 붙인다. 255자에 이르면 _번호로 바꿔 끝없이 같은 이름이 나오지 않게 한다
  let bumpN = 0;
  const bump = s => (s.length < 255 ? s + '_' : s.slice(0, 245) + '_' + ++bumpN);
  const symName = s => String(s).replace(/[<>\/\\":;?*|=`]/g, '_').slice(0, 255);
  const unU = s => String(s).replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));

  // ---- DXF 글자를 기록 단위로 나눈다 ----
  function readDXF(text) {
    const L = String(text).split(/\r\n|\r|\n/), P = [];
    for (let i = 0; i + 1 < L.length; i += 2) {
      const c = Number(L[i].trim());
      if (!Number.isInteger(c)) throw new Error('DXF 글자를 읽지 못했습니다(' + (i + 1) + '째 줄).');
      P.push([c, L[i + 1]]);
    }
    const meta = [], secs = {};
    for (let i = 0; i < P.length; i++) {
      const [c, v] = P[i];
      if (c === 999) { if (v.startsWith('DECAD:')) meta.push(v.slice(6)); continue; }
      if (c !== 0 || v.trim() !== 'SECTION' || !P[i + 1]) continue;
      const name = P[i + 1][1].trim(), body = [];
      for (i += 2; i < P.length && !(P[i][0] === 0 && P[i][1].trim() === 'ENDSEC'); i++) body.push(P[i]);
      secs[name] = body;
    }
    // 머리말 변수: 9 $이름 다음 값들
    const hv = {};
    let cur = null;
    for (const [c, v] of secs.HEADER || []) { if (c === 9) { cur = v.trim(); hv[cur] = []; } else if (cur) hv[cur].push([c, v]); }
    // 나머지 구역: 0으로 시작하는 기록. 폴리선은 정점들을 모은다
    const recs = body => {
      const out = [];
      for (const [c, v] of body || []) { if (c === 0) out.push({ type: v.trim(), g: [] }); else if (out.length && c !== 999) out[out.length - 1].g.push([c, v]); }
      const grouped = [];
      for (let i = 0; i < out.length; i++) {
        const r = out[i];
        if (r.type === 'POLYLINE') { r.verts = []; while (out[i + 1] && out[i + 1].type === 'VERTEX') r.verts.push(out[++i].g); if (out[i + 1] && out[i + 1].type === 'SEQEND') i++; }
        if (r.type === 'VERTEX' || r.type === 'SEQEND') continue;
        grouped.push(r);
      }
      return grouped;
    };
    let m = null;
    if (meta.length) { try { m = JSON.parse(meta.join('').replace(/~([0-9a-f]{4})/g, (x, h) => String.fromCharCode(parseInt(h, 16))), (k, v) => (k === '__proto__' ? undefined : v)); } catch (e) { m = null; } }
    return { hv, tables: recs(secs.TABLES), blocks: recs(secs.BLOCKS), ents: recs(secs.ENTITIES), meta: m && typeof m === 'object' ? m : null };
  }
  const gnum = (g, code, def) => { for (const [c, v] of g) if (c === code) { const n = Number(v.trim()); return Number.isFinite(n) ? n : NaN; } return def; };
  const gstr = (g, code, def) => { for (const [c, v] of g) if (c === code) return v; return def; };
  const gall = (g, code) => g.filter(p => p[0] === code).map(p => Number(p[1].trim()));

  // ---- 구역별로 만드는 함수들 ----
  // 파일 머리 (0x61바이트). recs: 구역 번호 0~5의 [위치, 크기]
  function fileHeader(recs, codepage) {
    const u = new Uint8Array(0x61), dv = new DataView(u.buffer);
    'AC1015'.split('').forEach((ch, i) => { u[i] = ch.charCodeAt(0); });
    u[0x0B] = 6; u[0x0C] = 1; dv.setUint32(0x0D, 0xDC, true); u[0x11] = 0x21; u[0x12] = 0x37; dv.setUint16(0x13, codepage, true); dv.setUint32(0x15, 6, true);
    recs.forEach(([at, size], i) => { const o = 0x19 + i * 9; u[o] = i; dv.setUint32(o + 1, at, true); dv.setUint32(o + 5, size, true); });
    dv.setUint16(0x4F, crc16(u, 0, 0x4F, 0) ^ 0x8461, true);
    u.set(hex(SENT.file), 0x51);
    return u;
  }
  function auxHeader(T, seed) {
    const u = new Uint8Array(0x7B), dv = new DataView(u.buffer);
    u.set(hex(AUX_HEAD), 0);
    dv.setUint32(0x3F, T.cd, true); dv.setUint32(0x43, T.cm, true); dv.setUint32(0x47, T.ud, true); dv.setUint32(0x4B, T.um, true); dv.setUint32(0x4F, seed, true);
    u.set(hex(AUX_TAIL), 0x53);
    return u;
  }
  function preview() { const u = new Uint8Array(0x25); u.set(hex(SENT.imgS), 0); u[16] = 1; u.set(hex(SENT.imgE), 21); return u; }
  // 표식 · RL 크기 · 자료 · CRC · 표식으로 둘러싼 구역 (머리말 변수와 클래스)
  function wrapped(S, E, data) {
    const u = new Uint8Array(data.length + 38), dv = new DataView(u.buffer);
    u.set(hex(S), 0); dv.setUint32(16, data.length, true); u.set(data, 20);
    dv.setUint16(20 + data.length, crc16(u, 16, 20 + data.length, 0xC0C1), true); u.set(hex(E), 22 + data.length);
    return u;
  }
  function classes() {
    const W = bitWriter(), A = s => Array.from(s, c => c.charCodeAt(0));
    [[500, 'AcDbDictionaryWithDefault', 'ACDBDICTIONARYWDFLT'], [501, 'AcDbPlaceHolder', 'ACDBPLACEHOLDER'], [502, 'AcDbLayout', 'LAYOUT']].forEach(([n, cpp, dxf]) => {
      W.bs(n); W.bs(0); W.tv(A('ObjectDBX Classes')); W.tv(A(cpp)); W.tv(A(dxf)); W.b(0); W.bs(0x1F3);
    });
    return wrapped(SENT.clsS, SENT.clsE, W.bytes());
  }
  // 객체 지도: 핸들 순서로 (핸들 차, 위치 차)를 MC로. 구역마다 0부터 다시 세고 2032바이트를 넘지 않는다. 크기와 CRC는 큰 끝(빅 엔디언)
  function objectMap(list) {
    const mc = v => { const out = [], neg = v < 0; let x = Math.abs(v); while (x >= 64) { out.push(0x80 | (x % 128)); x = Math.floor(x / 128); } out.push(x | (neg ? 0x40 : 0)); return out; };
    const parts = [];
    const close = body => { const u = new Uint8Array(body.length + 4); u[0] = (body.length + 2) >> 8; u[1] = (body.length + 2) & 255; u.set(body, 2); const c = crc16(u, 0, body.length + 2, 0xC0C1); u[body.length + 2] = c >> 8; u[body.length + 3] = c & 255; parts.push(u); };
    let body = [], ph = 0, pl = 0;
    for (const [h, loc] of list) {
      const e = mc(h - ph).concat(mc(loc - pl));
      if (body.length + e.length + 2 > 2032) { close(body); body = []; ph = 0; pl = 0; e.length = 0; e.push(...mc(h), ...mc(loc)); }
      body.push(...e); ph = h; pl = loc;
    }
    if (body.length) close(body);
    close([]);   // 끝을 알리는 빈 구역
    return concat(parts);
  }
  function freeSpace(T, count, first) {   // 구역 3 (0x35바이트)
    const u = new Uint8Array(0x35), dv = new DataView(u.buffer);
    dv.setUint32(4, count, true); dv.setUint32(8, T.ud, true); dv.setUint32(12, T.um, true); dv.setUint32(16, first, true);
    u[20] = 4; [0x32, 0x64, 0x200, 0xffffffff].forEach((v, i) => dv.setUint32(21 + i * 8, v, true));
    return u;
  }
  // 둘째 머리: 구역 위치와 핸들 기록 14개를 한 번 더 적는다. 칸 길이를 고정해 핸들 기록 앞이 바이트 경계에 오게 한다
  function secondHeader(at, recs, codepage, handles) {
    const W = bitWriter();
    W.bl(at, true); for (const ch of 'AC1015') W.rc(ch.charCodeAt(0)); for (let i = 0; i < 5; i++) W.rc(0); W.rc(6);
    W.bits(0b0000000100, 10); W.rc(0x17); W.rc(6); W.rs(codepage); W.bs(6);
    recs.forEach(([a, s], i) => {
      W.rc(i);
      if (i <= 2) { W.bl(a, true); W.bl(s, true); } else if (i === 3) { W.bl(a, true); W.bl(s); } else if (i === 4) { W.bl(0); W.bl(1); } else { W.bl(a); W.bl(s); }
    });
    W.bs(handles.length);
    handles.forEach((v, i) => { const a = []; for (let x = v; x > 0; x = Math.floor(x / 256)) a.unshift(x % 256); W.rc(a.length); W.rc(i); a.forEach(W.rc); });
    const bits = W.bytes(), n = 4 + bits.length + 2 + 8;
    const u = new Uint8Array(16 + n + 16), dv = new DataView(u.buffer);
    u.set(hex(SENT.secS), 0); dv.setUint32(16, n, true); u.set(bits, 20);
    dv.setUint16(20 + bits.length, crc16(u, 16, 20 + bits.length, 0xC0C1), true);
    u.set(hex(SENT.secE), 16 + n);
    return u;
  }
  const concat = parts => { let n = 0; for (const p of parts) n += p.length; const u = new Uint8Array(n); let o = 0; for (const p of parts) { u.set(p, o); o += p.length; } return u; };

  function dxfToDWG(dxfText, opt) {
    opt = opt || {};
    // 2007 판(AC1021): 객체·머리말·클래스의 형식이 조금씩 다르고(문자열 흐름·CMC 색·딸린 객체 목록), 파일 그릇은 W21로 만든다
    const V = opt.version === '2007';
    if (opt.version != null && opt.version !== '2007' && opt.version !== '2000') throw new Error('DWG는 2000 판과 2007 판으로만 저장할 수 있습니다.');
    packObject.v21 = V;
    try { return dxfToDWGin(dxfText, opt, V); } finally { packObject.v21 = false; }
  }
  function dxfToDWGin(dxfText, opt, V) {
    const notes = [], skipped = {}; const skip = (k, n) => { skipped[k] = (skipped[k] || 0) + (n || 1); };
    encode.astral = 0; bumpN = 0; let cutText = 0, eedDrop = 0;
    const D = readDXF(dxfText), meta = D.meta, hv = D.hv, CODEPAGE = 40;   // 코드 페이지 40 = ANSI_949 (한국어)
    const A = s => Array.from(s, c => c.charCodeAt(0));
    const fin = v => typeof v === 'number' && Number.isFinite(v);
    const hp = (name, code, def) => { const g = hv[name]; if (!g) return def; const v = gnum(g, code, NaN); return fin(v) ? v : def; };

    // 디캐드 설명 줄: 한글 도면층 이름(DXF에는 LAYER_1처럼 적힘)과 단위
    const dname = new Map(), dlw = new Map();
    if (meta && Array.isArray(meta.layers)) for (const x of meta.layers) if (x && typeof x.d === 'string' && x.l && typeof x.l.name === 'string' && x.l.name.length) { dname.set(x.d.toUpperCase(), x.l.name); if (fin(x.l.lw) && x.l.lw > 0) dlw.set(x.d.toUpperCase(), x.l.lw * 100); }
    // 선 가중치(1/100 mm) → DWG의 가중치 번호. 없거나 잘못되면 31(기본값)
    const lwIndex = v => { if (!fin(v) || v <= 0) return 31; let k = 0; LW.forEach((w, i) => { if (Math.abs(w - v) < Math.abs(LW[k] - v)) k = i; }); return k; };
    let renamed = 0;
    const units = opt.units || (meta && meta.units) || 'mm';
    const insunits = units === 'm' ? 6 : units === 'cm' ? 5 : 4;

    // ---- 핸들 나누기 ----
    let seed = 1; const nh = () => seed++;
    const C = { block: nh(), layer: nh(), style: nh(), ltype: nh(), view: nh(), ucs: nh(), vport: nh(), appid: nh(), dimstyle: nh(), vpent: nh() };
    const H = { nod: nh(), group: nh(), mldict: nh(), layouts: nh(), plotset: nh(), plotstyle: nh(), normal: nh(), mlstd: nh(), layModel: nh(), layPaper: nh() };
    const blockRec = (name, mode, layout) => ({ name, mode, layout, h: nh(), blk: nh(), end: nh(), ents: [], ins: [], base: [0, 0, 0] });
    const model = blockRec('*Model_Space', 2, H.layModel), paper = blockRec('*Paper_Space', 1, H.layPaper);
    const ltBB = nh(), ltBL = nh();
    if (V) { H.matdict = nh(); H.colordict = nh(); H.vsdict = nh(); }

    // 선 종류
    const ltypes = new Map();
    // 디캐드가 DXF에 LT_1처럼 바꿔 적은 선 종류 이름(한글 등)은 DWG에 원래 이름으로 담는다 (찾는 열쇠는 DXF의 이름 그대로)
    const ldn = new Map();
    if (meta && Array.isArray(meta.ltypes)) for (const x of meta.ltypes) if (x && typeof x.d === 'string' && x.l && typeof x.l.name === 'string' && x.l.name.length && x.l.name.length <= 255 && !/[\x00-\x1f]/.test(x.l.name)) ldn.set(x.d.toUpperCase(), x.l.name);
    const addLt = (name, desc, dashes) => { const k = name.toUpperCase(); if (!ltypes.has(k) && k !== 'BYLAYER' && k !== 'BYBLOCK') ltypes.set(k, { name: ldn.get(k) || name, desc, dashes, h: nh() }); };
    addLt('CONTINUOUS', 'Solid line', []);
    for (const r of D.tables) if (r.type === 'LTYPE') {
      const name = unU(gstr(r.g, 2, '')).trim(); if (!name) continue;
      const dashes = gall(r.g, 49).filter(fin).slice(0, 12);
      addLt(name, unU(gstr(r.g, 3, '')), dashes);
    }
    // 문자 스타일
    const styles = new Map();
    // 디캐드가 DXF에 STYLE_1처럼 바꿔 적은 한글 스타일 이름은 DWG에 원래 이름으로 담는다 (도면층 이름과 같게)
    const sdn = new Map(), dxfStyleNames = new Set(D.tables.filter(r => r.type === 'STYLE').map(r => unU(gstr(r.g, 2, '')).trim().toUpperCase()));
    if (meta && Array.isArray(meta.textStyles)) for (const x of meta.textStyles) if (x && typeof x.d === 'string' && x.s && typeof x.s.name === 'string' && x.s.name.length && symName(x.s.name) === x.s.name && !dxfStyleNames.has(x.s.name.toUpperCase())) sdn.set(x.d.toUpperCase(), x.s.name);
    const addStyle = (name, g) => { const k = name.toUpperCase(); if (styles.has(k)) return; const v = (c, d) => { const x = g ? gnum(g, c, d) : d; return fin(x) ? x : d; }; styles.set(k, { g, name: sdn.get(k) || name, h: nh(), fixed: v(40, 0), wf: v(41, 1) || 1, obl: v(50, 0), gen: v(71, 0) & 6, last: v(42, 2.5), font: g ? gstr(g, 3, 'txt') : 'txt', big: g ? gstr(g, 4, '') : '' }); };
    for (const r of D.tables) if (r.type === 'STYLE') { const n = unU(gstr(r.g, 2, '')).trim(); if (n) addStyle(n, r.g); }
    addStyle('STANDARD', null);
    // 응용 이름
    const appids = new Map();
    const addApp = name => { const k = name.toUpperCase(); if (!appids.has(k)) appids.set(k, { name, h: nh() }); };
    addApp('ACAD'); for (const r of D.tables) if (r.type === 'APPID') { const n = unU(gstr(r.g, 2, '')).trim(); if (n) addApp(n); }
    for (const s of styles.values()) s.eed = s.g ? eedOf(s.g) : [];   // 문자 스타일의 확장 자료(디캐드의 스타일 높이)
    const dimStd = nh(), vpActive = nh();
    // 도면층
    const layers = new Map();
    const addLayer = (dxf, g) => {
      const k = dxf.toUpperCase(), orig = dname.get(k) || dxf;
      if (layers.has(k)) return;
      let real = symName(orig);
      // 바꾼 이름은 원래 쓰이는 이름(예약)이나 이미 정한 이름과 겹치지 않게 뒤에 _를 붙인다
      if (real !== orig) { renamed++; while (reserved.has(real.toUpperCase()) || [...layers.values()].some(l => l.name.toUpperCase() === real.toUpperCase())) real = bump(real); }
      for (const l of layers.values()) if (l.orig.toUpperCase() === orig.toUpperCase()) { layers.set(k, l); return; }
      let c = g ? gnum(g, 62, 7) : 7; if (!fin(c)) c = 7;
      const off = c < 0; c = Math.abs(Math.round(c)); if (c < 1 || c > 255) c = 7;
      const lt = ltypes.get(String(g ? unU(gstr(g, 6, 'CONTINUOUS')) : 'CONTINUOUS').trim().toUpperCase()) || ltypes.get('CONTINUOUS');
      const flags = g ? gnum(g, 70, 0) : 0;
      layers.set(k, { name: real, orig, h: nh(), color: c, off, frozen: fin(flags) && !!(flags & 1), lt: lt.h, lw: lwIndex(dlw.has(k) ? dlw.get(k) : g ? gnum(g, 370, -1) : -1) });
    };
    const lrecs = D.tables.filter(r => r.type === 'LAYER'), lname = r => unU(gstr(r.g, 2, '')).trim(), l0 = lrecs.find(r => lname(r) === '0');
    // 바꿀 필요가 없는 원래 이름(표, 설명 줄, 객체가 쓰는 도면층)을 먼저 모두 예약한다
    const reserved = new Set(), keep = n => { if (n && symName(n) === n) reserved.add(n.toUpperCase()); };
    for (const r of lrecs) keep(dname.get(lname(r).toUpperCase()) || lname(r));
    for (const n of dname.values()) keep(n);
    for (const r of D.ents.concat(D.blocks)) { const n = unU(gstr(r.g, 8, '')).trim(); if (n) keep(dname.get(n.toUpperCase()) || n); }
    addLayer('0', l0 ? l0.g : null);
    for (const r of lrecs) if (lname(r) && lname(r) !== '0') addLayer(lname(r), r.g);
    // 사용자 블록 (이름이 *로 시작하는 모형·종이 공간 블록은 빼고)
    const blocks = new Map();
    let brenamed = 0;
    const bnames = new Set(D.blocks.filter(r => r.type === 'BLOCK').map(r => unU(gstr(r.g, 2, '')).trim()).filter(n => n && symName(n) === n).map(n => n.toUpperCase()));
    {
      let cur = null;
      for (const r of D.blocks) {
        if (r.type === 'BLOCK') {
          const name = unU(gstr(r.g, 2, '')).trim();
          cur = null;
          if (!name || name.startsWith('*') || blocks.has(name.toUpperCase())) { if (name && !name.startsWith('*')) skip('이름이 겹치는 블록'); continue; }
          let bn = symName(name);
          if (bn !== name || [...blocks.values()].some(b => b.name.toUpperCase() === bn.toUpperCase())) { brenamed++; while (bnames.has(bn.toUpperCase()) || [...blocks.values()].some(b => b.name.toUpperCase() === bn.toUpperCase())) bn = bump(bn); }
          cur = blockRec(bn, 0, 0); cur.base = [gnum(r.g, 10, 0), gnum(r.g, 20, 0), gnum(r.g, 30, 0)].map(v => (fin(v) ? v : 0)); cur.recs = [];
          blocks.set(name.toUpperCase(), cur);
        } else if (r.type === 'ENDBLK') cur = null;
        else if (cur) cur.recs.push(r);
      }
    }
    // 도면층·선 종류·스타일 찾기 (모르는 도면층은 새로 만든다)
    const layerOf = g => { const n = unU(gstr(g, 8, '0')).trim() || '0'; if (!layers.has(n.toUpperCase())) addLayer(n, null); return layers.get(n.toUpperCase()).h; };
    const ltOf = g => {
      const n = gstr(g, 6, null); if (n == null) return [0, 0];
      const k = unU(n).trim().toUpperCase();
      if (k === 'BYLAYER') return [0, 0]; if (k === 'BYBLOCK') return [1, 0]; if (k === 'CONTINUOUS') return [2, 0];
      const lt = ltypes.get(k); return lt ? [3, lt.h] : [0, 0];
    };
    const D2R = Math.PI / 180;

    // ---- DXF 객체 하나를 DWG 객체로 ----
    const entity = r => {
      const g = r.g, P = (c, d) => gnum(g, c, d);
      const e = { layer: 0, color: 256, ltf: 0, lt: 0 };
      const ok = (...v) => v.every(fin);
      let t, data, extra = null;
      switch (r.type) {
        case 'XLINE': case 'RAY': {   // 다른 캐드의 DXF에서 온 구성선·광선: 기준점과 방향
          const p = [P(10, 0), P(20, 0), P(30, 0)], v = [P(11, 0), P(21, 0), P(31, 0)];
          if (!ok(...p, ...v) || !(Math.hypot(...v) > 0)) return null;
          t = r.type === 'XLINE' ? 0x29 : 0x28; data = W => { W.p3(p); W.p3(v); };
          break;
        }
        case 'LINE': {
          const x1 = P(10, 0), y1 = P(20, 0), z1 = P(30, 0), x2 = P(11, 0), y2 = P(21, 0), z2 = P(31, 0);
          if (!ok(x1, y1, z1, x2, y2, z2)) return null;
          // 디캐드의 구성선·광선은 R12 DXF에 긴 선으로 실린다: 덧붙임 정보로 알아보고 DWG에는 제 객체(XLINE·RAY)로 적는다
          const xo = decadOf(g);
          if (xo && xo.e && (xo.e.t === 'xline' || xo.e.t === 'ray') && ok(xo.e.x1, xo.e.y1, xo.e.x2, xo.e.y2) && Math.hypot(xo.e.x2 - xo.e.x1, xo.e.y2 - xo.e.y1) > 0) {
            const q = xo.e, L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1), p = [q.x1, q.y1, 0], v = [(q.x2 - q.x1) / L, (q.y2 - q.y1) / L, 0];
            t = q.t === 'xline' ? 0x29 : 0x28; data = W => { W.p3(p); W.p3(v); };
            break;
          }
          t = 19; data = W => { const flat = z1 === 0 && z2 === 0; W.b(flat); W.rd(x1); W.dd(x2, x1); W.rd(y1); W.dd(y2, y1); if (!flat) { W.rd(z1); W.dd(z2, z1); } W.bt(0); W.be(null); };
          break;
        }
        case 'CIRCLE': case 'ARC': {
          const c = [P(10, 0), P(20, 0), P(30, 0)], rad = P(40, NaN), a1 = P(50, 0), a2 = P(51, 360);
          if (!ok(...c, rad, a1, a2) || !(rad > 0)) return null;
          t = r.type === 'ARC' ? 17 : 18; data = W => { W.p3(c); W.bd(rad); W.bt(0); W.be(null); if (t === 17) { W.bd(a1 * D2R); W.bd(a2 * D2R); } };
          break;
        }
        case 'POINT': { const p = [P(10, 0), P(20, 0), P(30, 0)]; if (!ok(...p)) return null; t = 27; data = W => { W.bd(p[0]); W.bd(p[1]); W.bd(p[2]); W.bt(0); W.be(null); W.bd(0); }; break; }
        case 'SOLID': case 'TRACE': {
          const q = [0, 1, 2, 3].map(i => [P(10 + i, NaN), P(20 + i, NaN)]); if (!fin(q[3][0])) q[3] = q[2];
          const z = P(30, 0); if (!ok(z, ...q.flat())) return null;
          t = r.type === 'SOLID' ? 31 : 32; data = W => { W.bt(0); W.bd(z); q.forEach(p => W.r2(p)); W.be(null); };
          break;
        }
        case 'ATTDEF': if (filling) return undefined;   // 블록 안의 속성 정의는 그려지지 않는다 (도면 위의 것은 태그를 보이는 문자로)
        // falls through
        case 'ATTRIB':   // 속성 값은 보통 문자로 담는다 (보이는 모습은 같다)
        // falls through
        case 'TEXT': {
          if (r.type !== 'TEXT' && (P(70, 0) & 1)) return undefined;   // 숨긴 속성
          const ins = [P(10, 0), P(20, 0)], elev = P(30, 0), h = P(40, NaN), rot = P(50, 0) * D2R, wf = P(41, 1), obl = P(51, 0) * D2R, gen = P(71, 0) & 6, ha = P(72, 0), va = P(r.type === 'TEXT' ? 73 : 74, 0);
          if (!ok(...ins, elev, h, rot, wf, obl, ha, va) || !(h > 0) || !(wf > 0)) return null;
          const al = (ha || va) ? [P(11, ins[0]), P(21, ins[1])] : null; if (al && !ok(...al)) return null;
          const txt = unU(gstr(g, r.type === 'ATTDEF' ? 2 : 1, '')), txtB = V ? null : encode(txt), text = V ? null : cutBytes(txtB, 32000), _cut = (V ? txt.length : txtB.length) > 32000 && ++cutText, st = styles.get(unU(gstr(g, 7, 'STANDARD')).trim().toUpperCase()) || styles.get('STANDARD');
          const f = (elev === 0 ? 1 : 0) | (al ? 0 : 2) | (obl === 0 ? 4 : 0) | (rot === 0 ? 8 : 0) | (wf === 1 ? 16 : 0) | (gen === 0 ? 32 : 0) | (ha === 0 ? 64 : 0) | (va === 0 ? 128 : 0);
          t = 1;
          data = W => {
            W.rc(f); if (!(f & 1)) W.rd(elev); W.r2(ins); if (!(f & 2)) { W.dd(al[0], ins[0]); W.dd(al[1], ins[1]); }
            W.be(null); W.bt(0); if (!(f & 4)) W.rd(obl); if (!(f & 8)) W.rd(rot); W.rd(h); if (!(f & 16)) W.rd(wf);
            if (V) W.ts(txt); else W.tv(text); if (!(f & 32)) W.bs(gen); if (!(f & 64)) W.bs(ha); if (!(f & 128)) W.bs(va);
          };
          extra = W => W.h(5, st.h);
          break;
        }
        case 'POLYLINE': case 'LWPOLYLINE': {
          const flags = P(70, 0), pts = [], bul = [], wid = [];
          if (r.type === 'POLYLINE' && fin(flags) && (flags & 8) && !(flags & (16 | 64))) {
            // 3D 폴리선: POLYLINE_3D 객체 뒤에 VERTEX_3D 객체들과 SEQEND. 정점과 끝 표시의 번호는 채울 때 붙인다
            const p3 = (r.verts || []).filter(v => !(gnum(v, 70, 0) & 16)).map(v => [gnum(v, 10, NaN), gnum(v, 20, NaN), gnum(v, 30, 0)]);
            if (p3.length < 2 || !ok(...p3.flat())) return null;
            t = 16; e.p3 = p3;
            data = W => { W.rc(0); W.rc(flags & 1 ? 1 : 0); if (V) W.bl(p3.length); };
            extra = W => { if (V) e.vh.forEach(x => W.h(3, x)); else { W.h(4, e.vh[0]); W.h(4, e.vh[e.vh.length - 1]); } W.h(3, e.seq); };
            break;
          }
          if (!fin(flags) || (flags & (8 | 16 | 64))) { skip('3D 폴리선·메시'); return undefined; }
          let sw = P(40, 0), ew = P(41, 0), cw = P(43, NaN), elev = r.type === 'POLYLINE' ? P(30, 0) : P(38, 0);
          if (r.type === 'POLYLINE') {
            for (const v of r.verts || []) { pts.push([gnum(v, 10, NaN), gnum(v, 20, NaN)]); bul.push(gnum(v, 42, 0)); wid.push([gnum(v, 40, sw), gnum(v, 41, ew)]); }
          } else {
            let k = -1;
            for (const [c, v] of g) {
              const n = Number(v.trim());
              if (c === 10) { pts.push([n, NaN]); bul.push(0); wid.push([fin(cw) ? cw : 0, fin(cw) ? cw : 0]); k = pts.length - 1; }
              else if (k >= 0 && c === 20) pts[k][1] = n; else if (k >= 0 && c === 42) bul[k] = n; else if (k >= 0 && c === 40) wid[k][0] = n; else if (k >= 0 && c === 41) wid[k][1] = n;
            }
            if (fin(cw)) { sw = ew = cw; }
          }
          if (pts.length < 2 || !ok(elev, ...pts.flat(), ...bul, ...wid.flat())) return null;
          const closed = !!(flags & 1), hasB = bul.some(b => b !== 0), same = wid.every(w => w[0] === wid[0][0] && w[1] === wid[0][0]);
          const constW = same ? wid[0][0] : 0, perW = !same;
          const f = (closed ? 512 : 0) | (constW ? 4 : 0) | (elev ? 8 : 0) | (hasB ? 16 : 0) | (perW ? 32 : 0);
          t = 77;
          data = W => {
            W.bs(f); if (f & 4) W.bd(constW); if (f & 8) W.bd(elev);
            W.bl(pts.length); if (f & 16) W.bl(bul.length); if (f & 32) W.bl(wid.length);
            pts.forEach((p, i) => { if (i) { W.dd(p[0], pts[i - 1][0]); W.dd(p[1], pts[i - 1][1]); } else W.r2(p); });
            if (f & 16) bul.forEach(b => W.bd(b));
            if (f & 32) wid.forEach(w => { W.bd(w[0]); W.bd(w[1]); });
          };
          break;
        }
        case 'INSERT': {
          const b = blocks.get(unU(gstr(g, 2, '')).trim().toUpperCase());
          if (!b) { skip('블록이 없는 삽입'); return undefined; }
          if (filling && reaches(b, filling)) { skip('자기 자신을 넣는 블록 삽입'); return undefined; }
          const p = [P(10, 0), P(20, 0), P(30, 0)], sx = P(41, 1), sy = P(42, 1), sz = P(43, 1), rot = P(50, 0) * D2R;
          if (!ok(...p, sx, sy, sz, rot) || !sx || !sy || !sz) return null;
          if (gnum(g, 70, 1) > 1 || gnum(g, 71, 1) > 1) skip('줄지어 넣은 블록(첫 개만 담음)');
          t = 7;
          data = W => {
            W.p3(p);
            if (sx === 1 && sy === 1 && sz === 1) W.bb(3);
            else if (sx === 1) { W.bb(1); W.dd(sy, 1); W.dd(sz, 1); }
            else if (sy === sx && sz === sx) { W.bb(2); W.rd(sx); }
            else { W.bb(0); W.rd(sx); W.dd(sy, sx); W.dd(sz, sx); }
            W.bd(rot); W.p3([0, 0, 1]); W.b(0);
          };
          extra = W => W.h(5, b.h);
          e.block = b;
          break;
        }
        default: skip(r.type); return undefined;
      }
      e.t = t; e.data = data; e.extra = extra; e.eed = eedOf(g); { const w = gnum(g, 370, -1); e.lw = fin(w) && w > 0 ? lwIndex(w) : 29; }
      e.layer = layerOf(g);
      const c = gnum(g, 62, 256); e.color = fin(c) && c >= 0 && c <= 256 ? Math.round(c) : 256;
      [e.ltf, e.lt] = ltOf(g);
      return e;
    };
    // 확장 자료(1001 응용 이름 다음 1000 글·1070 수 따위)를 DWG 바이트로. 응용 하나에 16KB를 넘으면 담지 않는다
    // 기록에 붙은 디캐드 덧붙임 정보(1001 DECAD 뒤의 1000 글들)를 푼다. 없거나 못 풀면 null
    function decadOf(g) {
      const ch = []; let on = false;
      for (const [c, v] of g) { if (c === 1001) on = String(v).toUpperCase() === 'DECAD'; else if (on && c === 1000) ch.push(v); }
      if (!ch.length) return null;
      try { const o = SC.dxfUnpack(ch); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
    }
    function eedOf(g) {
      const out = []; let cur = null;
      const num = v => Number(String(v).trim()), f8 = v => { const u = new Uint8Array(8); new DataView(u.buffer).setFloat64(0, v, true); return [...u]; };
      for (const [c, v] of g) {
        if (c === 1001) { const n = unU(v).trim(); if (!n) { cur = null; continue; } addApp(n); cur = { app: appids.get(n.toUpperCase()).h, bytes: [] }; out.push(cur); continue; }
        if (!cur || c < 1000) continue;
        const b = cur.bytes;
        if (c === 1000) {
          if (V) { let s = unU(v); if (s.length > 2000) { s = s.slice(0, 2000); if (/[\uD800-\uDBFF]$/.test(s)) s = s.slice(0, -1); cutText++; } b.push(0, s.length & 255, s.length >> 8); for (let i = 0; i < s.length; i++) b.push(s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8); }
          else for (const part of splitBytes(encode(unU(v)), 255)) b.push(0, part.length, 0, CODEPAGE, ...part);
        }
        else if (c === 1002) b.push(2, String(v).trim() === '}' ? 1 : 0);
        else if (c >= 1040 && c <= 1042 && Number.isFinite(num(v))) b.push(c - 1000, ...f8(num(v)));
        else if (c === 1070 && Number.isFinite(num(v))) b.push(70, num(v) & 255, (num(v) >> 8) & 255);
        else if (c === 1071 && Number.isFinite(num(v))) { const x = num(v) >>> 0; b.push(71, x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24); }
      }
      const keep = out.filter(x => x.bytes.length && x.bytes.length <= 16000); eedDrop += out.filter(x => x.bytes.length > 16000).length;
      return keep;
    }
    let bad = 0;
    // 블록 A가 (몇 단계를 거쳐) 블록 B를 넣는지: 자기 자신을 넣는 블록은 캐드가 받지 않는다
    const insOf = b => b.recs.filter(r => r.type === 'INSERT').map(r => blocks.get(unU(gstr(r.g, 2, '')).trim().toUpperCase())).filter(Boolean);
    const reaches = (from, to) => { const seen = new Set(), st = [from]; while (st.length) { const x = st.pop(); if (x === to) return true; if (seen.has(x)) continue; seen.add(x); st.push(...insOf(x)); } return false; };
    let filling = null;
    const fill = (owner, list) => {
      filling = owner === model ? null : owner;
      for (const r of list) {
        const e = entity(r);
        if (e === null) { bad++; continue; }
        if (!e) continue;
        e.h = nh(); owner.ents.push(e);
        if (e.p3) { e.vh = e.p3.map(() => nh()); e.seq = nh(); }
        if (e.block) e.block.ins.push(e.h);
      }
    };
    for (const b of blocks.values()) fill(b, b.recs);
    fill(model, D.ents);
    const sk = Object.keys(skipped); if (sk.length) notes.push('DWG에 담지 못해 건너뛴 것: ' + sk.map(k => `${k} ${skipped[k]}개`).join(', '));
    if (renamed) notes.push(`캐드의 이름에 쓸 수 없는 글자(< > / \\ " : ; ? * | = \`)가 든 도면층 ${renamed}개는 그 글자를 _로 바꿔 저장했습니다.`);
    if (brenamed) notes.push(`캐드의 이름에 쓸 수 없는 글자가 들었거나 이름이 겹치게 되는 블록 ${brenamed}개는 이름을 바꿔 저장했습니다.`);
    if (encode.astral) notes.push(`캐드 문자로 적을 수 없는 글자(이모지 등) ${encode.astral}개는 ?로 바꿨습니다.`);
    if (bad) notes.push(`좌표나 값이 숫자가 아니거나 잘못된 객체 ${bad}개는 저장하지 않았습니다.`);
    if (cutText) notes.push(`너무 긴 글 ${cutText}곳은 캐드가 담는 길이(${V ? '문자 32,000자, 덧붙인 글 2,000자' : '문자 32,000바이트'})에 맞춰 뒤를 잘랐습니다.`);
    if (eedDrop) notes.push(`덧붙인 자료가 16,000바이트를 넘는 ${eedDrop}곳은 그 자료를 담지 않았습니다.`);

    // ---- 시각 (율리우스 날짜: 날 RL, 밀리초 RL) ----
    const now = fin(opt.now) ? opt.now : Date.now(), jd = now / 86400000 + 2440587.5, day = Math.floor(jd), ms = Math.round((jd - day) * 86400000);
    const T = { cd: day, cm: ms, ud: day, um: ms };
    const guid = k => { let x = Math.floor(now) + k * 7919; const hx = []; for (let i = 0; i < 32; i++) { x = (x * 1103515245 + 12345) % 2147483648; hx.push((x >> 16) & 15); } const s = hx.map(v => v.toString(16).toUpperCase()).join(''); return '{' + s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20) + '}'; };

    // ---- 객체 만들기 ----
    const objs = [];   // [핸들, 바이트]
    const put = (h, bytes) => objs.push([h, bytes]);
    const lay0 = layers.get('0').h, std = styles.get('STANDARD'), cont = ltypes.get('CONTINUOUS');
    // 표 관리 객체
    // 2007 판: 확장 사전 없음 비트(1)가 더해지고 확장 사전 번호는 적지 않는다. 치수 스타일 관리 객체는 오토캐드처럼 RC 1 + 기본 스타일 번호
    const ctl = (h, type, entries, extra) => put(h, packObject(type, h, W => { W.bl(0); if (V) W.b(1); W.bl(entries.length); if (type === 68) W.rc(V ? 1 : 0); }, W => { W.h(4, 0); if (!V) W.h(3, 0); entries.forEach(x => W.h(2, x)); if (extra) extra(W); if (V && type === 68) W.h(5, dimStd); }));
    const ublocks = [...blocks.values()], uniq = m => [...new Set(m.values())];
    ctl(C.block, 48, ublocks.map(b => b.h), W => { W.h(3, model.h); W.h(3, paper.h); });
    ctl(C.layer, 50, uniq(layers).map(l => l.h));
    ctl(C.style, 52, [...styles.values()].map(s => s.h));
    ctl(C.ltype, 56, [...ltypes.values()].map(l => l.h), W => { W.h(3, ltBB); W.h(3, ltBL); });
    ctl(C.view, 60, []); ctl(C.ucs, 62, []); ctl(C.vport, 64, [vpActive]); ctl(C.appid, 66, [...appids.values()].map(a => a.h)); ctl(C.dimstyle, 68, [dimStd]); if (!V) ctl(C.vpent, 70, []);
    // 표 항목 공통: 반응자 0, 이름, 64 깃발, 외부 참조 번호, 외부 참조 의존
    // 2007 판 표 항목: 반응자 0, 확장 사전 없음 1, (이름은 문자열 흐름), 외부 참조 번호 BS 0 (샘플의 모든 항목이 이 꼴)
    const entry = (W, name) => { if (V) { W.bl(0); W.b(1); W.ts(name); W.bs(0); return; } W.bl(0); W.tv(encode(name)); W.b(1); W.bs(0); W.b(0); };
    const own = (W, owner) => { W.h(4, owner); if (!V) W.h(3, 0); };
    const cmc = (W, v) => { W.bs(0); W.bl(v >>> 0); W.rc(0); };   // 2007 판 색: 번호 칸 0, 값 칸 0xC3000000|색번호 (0xC0… 도면층별, 0xC1… 블록별)
    for (const l of uniq(layers)) put(l.h, packObject(51, l.h, W => { entry(W, l.name); W.bs(16 | (l.lw << 5) | (l.frozen ? 1 : 0) | (l.off ? 2 : 0)); if (V) cmc(W, 0xC3000000 + l.color); else W.bs(l.color); }, W => { own(W, C.layer); W.h(5, 0); W.h(5, H.normal); if (V) W.h(5, 0); W.h(5, l.lt); }));
    const ltObj = (h, name, desc, dashes) => put(h, packObject(57, h, W => {
      entry(W, name); W.ts(desc); W.bd(dashes.reduce((a, v) => a + Math.abs(v), 0)); W.rc(65); W.rc(dashes.length);
      for (const d of dashes) { W.bd(d); W.bs(0); W.rd(0); W.rd(0); W.bd(1); W.bd(0); W.bs(0); }
      if (!V) for (let i = 0; i < 256; i++) W.rc(0);   // 2007 판에는 이 256바이트 칸이 없다
    }, W => { own(W, C.ltype); W.h(5, 0); dashes.forEach(() => W.h(5, 0)); }));
    ltObj(ltBB, 'ByBlock', '', []); ltObj(ltBL, 'ByLayer', '', []);
    for (const l of ltypes.values()) ltObj(l.h, l.name, l.desc, l.dashes);
    for (const s of styles.values()) put(s.h, packObject(53, s.h, W => { entry(W, s.name); W.b(0); W.b(0); W.bd(s.fixed); W.bd(s.wf); W.bd(s.obl * D2R); W.rc(s.gen); W.bd(s.last); W.ts(s.font); W.ts(s.big); }, W => { own(W, C.style); W.h(5, 0); }, s.eed));
    for (const a of appids.values()) put(a.h, packObject(67, a.h, W => { entry(W, a.name); W.rc(0); }, W => { own(W, C.appid); W.h(5, 0); }));
    put(dimStd, packObject(69, dimStd, W => {
      entry(W, 'Standard'); W.ts(''); W.ts('');
      [1, 0.18, 0.0625, 0.38, 0.18, 0, 0, 0, 0].forEach(v => W.bd(v));
      if (V) { W.bd(1); W.bd(Math.PI / 4); W.bs(0); cmc(W, 0xC1000000); }   // DIMFXL, DIMJOGANG, DIMTFILL, DIMTFILLCLR
      [0, 0, 1, 1, 0, 0].forEach(v => W.b(v)); [0, 0, 0].forEach(v => W.bs(v)); if (V) W.bs(0);   // (2007) DIMARCSYM
      [0.18, 0.09, 0, 25.4, 1, 0, 1, 0.09, 0].forEach(v => W.bd(v)); W.b(0); W.bs(2); [0, 0, 0, 0].forEach(v => W.b(v));
      if (V) for (let i = 0; i < 3; i++) cmc(W, 0xC1000000); else [0, 0, 0].forEach(v => W.bs(v));   // DIMCLRD·E·T (블록별)
      [0, 4, 4, 2, 2, 0, 0, 2, 46, 0, 0].forEach(v => W.bs(v)); W.b(0); W.b(0); [1, 0, 0, 0].forEach(v => W.bs(v)); W.b(0); W.bs(3); if (V) W.b(0); W.bs(65534); W.bs(65534); W.b(0);
    }, W => { own(W, C.dimstyle); W.h(5, 0); W.h(5, std.h); for (let i = 0; i < (V ? 7 : 4); i++) W.h(5, 0); }));
    // 범위 (머리말 변수와 화면)
    let ext = [hp('$EXTMIN', 10, NaN), hp('$EXTMIN', 20, NaN), hp('$EXTMAX', 10, NaN), hp('$EXTMAX', 20, NaN)];
    if (!ext.every(fin) || ext[2] < ext[0] || ext[3] < ext[1]) ext = [0, 0, 1000, 1000];
    const lim = [hp('$LIMMIN', 10, ext[0]), hp('$LIMMIN', 20, ext[1]), hp('$LIMMAX', 10, ext[2]), hp('$LIMMAX', 20, ext[3])];
    {
      const w = Math.max(ext[2] - ext[0], 1e-6), h = Math.max(ext[3] - ext[1], 1e-6), vh = Math.max(h, w / 1.6) * 1.1;
      put(vpActive, packObject(65, vpActive, W => {
        entry(W, '*Active'); W.bd(vh); W.bd(1.6); W.r2([(ext[0] + ext[2]) / 2, (ext[1] + ext[3]) / 2]); W.p3([0, 0, 0]); W.p3([0, 0, 1]); W.bd(0); W.bd(50); W.bd(0); W.bd(0);
        [0, 0, 0, 1].forEach(v => W.b(v)); W.rc(0); if (V) { W.b(1); W.rc(1); W.bd(0); W.bd(0); cmc(W, 0xC2333333); } W.r2([0, 0]); W.r2([1, 1]); W.b(0); W.bs(100); [1, 1, 1, 0].forEach(W.b); W.r2([10, 10]);
        W.b(0); W.b(0); W.bs(0); W.bd(0); W.r2([0, 0]); W.r2([10, 10]); W.b(0); W.b(1); W.p3([0, 0, 0]); W.p3([1, 0, 0]); W.p3([0, 1, 0]); W.bd(0); W.bs(0); if (V) { W.bs(3); W.bs(5); }
      }, W => { own(W, C.vport); W.h(5, 0); if (V) { W.h(4, 0); W.h(5, 0); W.h(3, 0); } W.h(5, 0); W.h(5, 0); }));
    }
    // 사전들
    const dict = (h, owner, items) => put(h, packObject(42, h, W => { W.bl(0); if (V) W.b(1); W.bl(items.length); W.bs(1); W.rc(0); items.forEach(([n]) => W.ts(n)); }, W => { own(W, owner); items.forEach(([, x]) => W.h(2, x)); }));
    dict(H.nod, 0, V ? [['ACAD_COLOR', H.colordict], ['ACAD_GROUP', H.group], ['ACAD_LAYOUT', H.layouts], ['ACAD_MATERIAL', H.matdict], ['ACAD_MLINESTYLE', H.mldict], ['ACAD_PLOTSETTINGS', H.plotset], ['ACAD_PLOTSTYLENAME', H.plotstyle], ['ACAD_VISUALSTYLE', H.vsdict]]
      : [['ACAD_GROUP', H.group], ['ACAD_LAYOUT', H.layouts], ['ACAD_MLINESTYLE', H.mldict], ['ACAD_PLOTSETTINGS', H.plotset], ['ACAD_PLOTSTYLENAME', H.plotstyle]]);
    if (V) { dict(H.colordict, H.nod, []); dict(H.matdict, H.nod, []); dict(H.vsdict, H.nod, []); }
    dict(H.group, H.nod, []); dict(H.mldict, H.nod, [['Standard', H.mlstd]]); dict(H.layouts, H.nod, [['Layout1', H.layPaper], ['Model', H.layModel]]); dict(H.plotset, H.nod, []);
    put(H.plotstyle, packObject(500, H.plotstyle, W => { W.bl(0); if (V) W.b(1); W.bl(1); W.bs(1); W.rc(0); W.ts('Normal'); }, W => { own(W, H.nod); W.h(2, H.normal); W.h(5, H.normal); }));
    // 2007 판: 오토캐드는 자리표시(PLACEHOLDER)와 배치(LAYOUT)를 고정 번호 80·82로 적는다(샘플)
    put(H.normal, packObject(V ? 80 : 501, H.normal, W => { W.bl(0); if (V) W.b(1); }, W => own(W, H.plotstyle)));
    put(H.mlstd, packObject(73, H.mlstd, W => {
      const col = () => (V ? cmc(W, 0xC0000000) : W.bs(256));
      W.bl(1); if (V) W.b(1); W.ts('Standard'); W.ts(''); W.bs(0); col(); W.bd(Math.PI / 2); W.bd(Math.PI / 2); W.rc(2);
      W.bd(0.5); col(); W.bs(32767); W.bd(-0.5); col(); W.bs(32767);
    }, W => { W.h(4, H.mldict); W.h(4, H.mldict); if (!V) W.h(3, 0); }));
    const layout = (h, name, block, isModel) => put(h, packObject(V ? 82 : 502, h, W => {
      const b2 = p => { W.bd(p[0]); W.bd(p[1]); };
      W.bl(0); if (V) W.b(1);
      W.ts(''); W.ts('none_device'); W.bs(isModel ? 1712 : 688); for (let i = 0; i < 4; i++) W.bd(isModel ? 6.35 : 0); W.bd(isModel ? 420 : 0); W.bd(isModel ? 297 : 0);
      W.ts(isModel ? 'ISO_A3_(420.00_x_297.00_MM)' : ''); b2([0, 0]); W.bs(1); W.bs(0); W.bs(isModel ? 0 : 5); b2([0, 0]); b2([0, 0]); if (!V) W.tv([]); W.bd(1); W.bd(1); W.ts(''); W.bs(isModel ? 0 : 16); W.bd(1); b2([0, 0]);
      if (V) { W.bs(0); W.bs(2); W.bs(300); }   // 음영 출력 방식·해상도·DPI (2004 판부터)
      W.ts(name); W.bs(isModel ? 0 : 1); W.bs(1); W.p3([0, 0, 0]); W.r2(isModel ? [lim[0], lim[1]] : [0, 0]); W.r2(isModel ? [lim[2], lim[3]] : [420, 297]); W.p3([0, 0, 0]); W.p3([1, 0, 0]); W.p3([0, 1, 0]); W.bd(0); W.bs(0);
      W.p3(isModel ? [ext[0], ext[1], 0] : [1e20, 1e20, 1e20]); W.p3(isModel ? [ext[2], ext[3], 0] : [-1e20, -1e20, -1e20]);
      if (V) W.bl(0);   // 뷰포트 개수
    }, W => { own(W, H.layouts); if (V) { W.h(5, 0); W.h(4, 0); } W.h(4, block); W.h(4, 0); W.h(5, 0); W.h(5, 0); }));
    layout(H.layModel, 'Model', model.h, true); layout(H.layPaper, 'Layout1', paper.h, false);

    // 블록 머리, BLOCK·ENDBLK, 그 안의 객체들
    // 2007 판 객체 공통: 확장 사전 없음 비트(앞뒤 고리 비트 대신), 재질 깃발 BB와 그림자 RC가 더해지고, 확장 사전·앞뒤 번호는 적지 않는다
    const common = (W, mode, color, ltf, lw) => { W.b(0); W.bb(mode); W.bl(0); W.b(V ? 1 : 0); W.bs(color); W.bd(1); W.bb(ltf); W.bb(0); if (V) { W.bb(0); W.rc(0); } W.bs(0); W.rc(lw); };
    const entityObj = (e, owner, prev, next) => put(e.h, packObject(e.t, e.h, W => {
      common(W, owner.mode, e.color, e.ltf, e.lw);
      e.data(W);
    }, W => {
      if (owner.mode === 0) W.h(4, owner.h);
      if (!V) { W.h(3, 0); W.h(4, prev); W.h(4, next); } W.h(5, e.layer); if (e.ltf === 3) W.h(5, e.lt);
      if (e.extra) e.extra(W);
    }, e.eed));
    const marker = (h, type, owner, name) => put(h, packObject(type, h, W => {
      common(W, owner.mode, 256, 0, 29);
      if (type === 4) W.ts(name);
    }, W => { if (owner.mode === 0) W.h(4, owner.h); if (!V) { W.h(3, 0); W.h(4, 0); W.h(4, 0); } W.h(5, lay0); }));
    for (const b of [model, paper, ...ublocks]) {
      const first = b.ents.length ? b.ents[0].h : 0, last = b.ents.length ? b.ents[b.ents.length - 1].h : 0;
      put(b.h, packObject(49, b.h, W => {
        entry(W, b.name); W.b(0); W.b(0); W.b(0); W.b(0); W.b(0); if (V) W.bl(b.ents.length); W.p3(b.base); W.ts('');
        b.ins.forEach(() => W.rc(1)); W.rc(0); W.ts(''); W.bl(0);
        if (V) { W.bs(0); W.b(1); W.rc(0); }   // 블록 단위, 분해 가능, 축척 방식 (2007 판)
      }, W => {
        own(W, C.block); W.h(5, 0); W.h(3, b.blk);
        if (V) b.ents.forEach(e => W.h(3, e.h)); else { W.h(4, first); W.h(4, last); }   // 2007 판: 딸린 객체 번호를 모두
        W.h(3, b.end); b.ins.forEach(x => W.h(4, x)); W.h(5, b.layout);
      }));
      marker(b.blk, 4, b, b.name); marker(b.end, 5, b);
      b.ents.forEach((e, i) => {
        entityObj(e, b, i ? b.ents[i - 1].h : 0, i < b.ents.length - 1 ? b.ents[i + 1].h : 0);
        if (!e.p3) return;
        // 3D 폴리선의 정점(VERTEX_3D, 깃발 32)과 끝 표시(SEQEND). 주인은 폴리선이다
        const sub = { mode: 0, h: e.h }, like = x => Object.assign({ color: e.color, ltf: e.ltf, lt: e.lt, lw: e.lw, layer: e.layer, extra: null, eed: [] }, x);
        e.p3.forEach((p, k) => entityObj(like({ t: 11, h: e.vh[k], data: W => { W.rc(32); W.p3(p); } }), sub, k ? e.vh[k - 1] : 0, k < e.p3.length - 1 ? e.vh[k + 1] : 0));
        entityObj(like({ t: 6, h: e.seq, data: () => {} }), sub, 0, 0);
      });
    }

    // ---- 머리말 변수 ----
    const clayer = (() => { const n = hv.$CLAYER ? unU(gstr(hv.$CLAYER, 8, '0')).trim() : '0'; const l = layers.get(n.toUpperCase()); return l ? l.h : lay0; })();
    const tstyle = (() => { const n = hv.$TEXTSTYLE ? unU(gstr(hv.$TEXTSTYLE, 7, 'STANDARD')).trim() : 'STANDARD'; const t = styles.get(n.toUpperCase()); return t ? t.h : std.h; })();   // 현재 문자 스타일
    const header = () => {
      const W = bitWriter(), many = (fn, list) => list.forEach(v => fn(v));
      many(W.bd, [412148564080, 1, 1, 1]); many(v => W.tv(A(v)), ['m', '', '', '']); W.bl(0); W.bl(0); W.h(5, 0);
      many(W.b, [1, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0]);
      many(W.bs, [1, 3020, 2, 4, 0, 0, 1, 0, 0, 0, 0, 0, 0, 8, 6, 6, 6, 6, 6, 6, 3, 70, 0, 64, 4, 0, 50]);
      many(W.bd, [hp('$LTSCALE', 40, 1) > 0 ? hp('$LTSCALE', 40, 1) : 1, hp('$TEXTSIZE', 40, 2.5) > 0 ? hp('$TEXTSIZE', 40, 2.5) : 2.5, 0.05, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 1, 1]);
      W.tv(A('.')); many(W.bl, [T.cd, T.cm, T.ud, T.um, 0, 0, 0, 0]); W.bs(256);
      W.h(0, seed); W.h(5, clayer); W.h(5, tstyle); W.h(5, ltBL); W.h(5, dimStd); W.h(5, H.mlstd); W.bd(0);
      const zero3 = [0, 0, 0], ucs = () => { W.p3(zero3); W.p3([1, 0, 0]); W.p3([0, 1, 0]); W.h(5, 0); W.h(5, 0); W.bs(0); W.h(5, 0); for (let i = 0; i < 6; i++) W.p3(zero3); };
      W.p3(zero3); W.p3([1e20, 1e20, 1e20]); W.p3([-1e20, -1e20, -1e20]); W.r2([0, 0]); W.r2([420, 297]); W.bd(0); ucs();
      W.p3([hp('$INSBASE', 10, 0), hp('$INSBASE', 20, 0), 0]); W.p3([ext[0], ext[1], 0]); W.p3([ext[2], ext[3], 0]); W.r2([lim[0], lim[1]]); W.r2([lim[2], lim[3]]); W.bd(0); ucs();
      W.tv([]); W.tv([]);
      many(W.bd, [1, 0.18, 0.0625, 0.38, 0.18, 0, 0, 0, 0]); many(W.b, [0, 0, 1, 1, 0, 0]); many(W.bs, [0, 0, 0]);
      many(W.bd, [0.18, 0.09, 0, 25.4, 1, 0, 1, 0.09, 0]); W.b(0); W.bs(2); many(W.b, [0, 0, 0, 0]); many(W.bs, [0, 0, 0]);
      many(W.bs, [0, 4, 4, 2, 2, 0, 0, 2, 46, 2, 0]); W.b(0); W.b(0); many(W.bs, [1, 0, 0, 0]); W.b(0); W.bs(3);
      W.h(5, std.h); for (let i = 0; i < 4; i++) W.h(5, 0); W.bs(65534); W.bs(65534);
      [C.block, C.layer, C.style, C.ltype, C.view, C.ucs, C.vport, C.appid, C.dimstyle, C.vpent].forEach(x => W.h(3, x));
      W.h(5, H.group); W.h(5, H.mldict); W.h(3, H.nod);
      W.bs(1); W.bs(70); W.tv([]); W.tv([]); W.h(5, H.layouts); W.h(5, H.plotset); W.h(5, H.plotstyle);
      W.bl(10781); W.bs(insunits); W.bs(0); W.tv(A(guid(1))); W.tv(A(guid(2)));
      W.h(5, paper.h); W.h(5, model.h); W.h(5, ltBL); W.h(5, ltBB); W.h(5, cont.h);
      many(W.bs, [65535, 65535, 65535, 65535]); W.bits(0b10100000, 8);
      return wrapped(SENT.hdrS, SENT.hdrE, W.bytes());
    };

    // ---- 2007 판 머리말 변수 (공개 명세의 변수 표를 오토캐드 샘플을 풀어 맞춘 순서). D: 자료, 글자: 문자열 흐름, Hs: 번호 흐름 ----
    const header21 = () => {
      const W = bitWriter(true), Hs = bitWriter(false), many = (fn, list) => list.forEach(v => fn(v)), hh = (c, v) => Hs.h(c, v);
      const cmcW = v => { W.bs(0); W.bl(v >>> 0); W.rc(0); };
      many(W.bd, [412148564080, 1, 1, 1]); many(v => W.ts(v), ['m', '', '', '']); W.bl(0); W.bl(0);
      many(W.b, [1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0]);   // DIMASO … PELLIPSE (LIMCHECK 뒤에 2004 판의 비트 하나)
      many(W.bs, [1, 3020, 2, 4, 0, 0, 1, 0]); many(W.bl, [0, 0, 0]); many(W.bs, [0, 0, 0, 0, 0, 8, 6, 6, 6, 6, 6, 6, 3, 70, 0, 64, 4, 0, 50]);
      many(W.bd, [hp('$LTSCALE', 40, 1) > 0 ? hp('$LTSCALE', 40, 1) : 1, hp('$TEXTSIZE', 40, 2.5) > 0 ? hp('$TEXTSIZE', 40, 2.5) : 2.5, 0.05, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 1, 1]);
      W.ts('.'); many(W.bl, [T.cd, T.cm, T.ud, T.um, 0, 0, 0, 0, 0, 0, 0]); cmcW(0xC0000000);
      W.h(0, seed); hh(5, clayer); hh(5, tstyle); hh(5, ltBL); hh(5, 0); hh(5, dimStd); hh(5, H.mlstd); W.bd(0);
      const zero3 = [0, 0, 0], ucs = () => { W.p3(zero3); W.p3([1, 0, 0]); W.p3([0, 1, 0]); hh(5, 0); hh(5, 0); W.bs(0); hh(5, 0); for (let i = 0; i < 6; i++) W.p3(zero3); };
      W.p3(zero3); W.p3([1e20, 1e20, 1e20]); W.p3([-1e20, -1e20, -1e20]); W.r2([0, 0]); W.r2([420, 297]); W.bd(0); ucs();
      W.p3([hp('$INSBASE', 10, 0), hp('$INSBASE', 20, 0), 0]); W.p3([ext[0], ext[1], 0]); W.p3([ext[2], ext[3], 0]); W.r2([lim[0], lim[1]]); W.r2([lim[2], lim[3]]); W.bd(0); ucs();
      W.ts(''); W.ts('');
      many(W.bd, [1, 0.18, 0.0625, 0.38, 0.18, 0, 0, 0, 0]); W.bd(1); W.bd(Math.PI / 4); W.bs(0); cmcW(0xC1000000);
      many(W.b, [0, 0, 1, 1, 0, 0]); many(W.bs, [0, 0, 0, 0]);
      many(W.bd, [0.18, 0.09, 0, 25.4, 1, 0, 1, 0.09, 0]); W.b(0); W.bs(2); many(W.b, [0, 0, 0, 0]); for (let i = 0; i < 3; i++) cmcW(0xC1000000);
      many(W.bs, [0, 4, 4, 2, 2, 0, 0, 2, 46, 2, 0]); W.b(0); W.b(0); many(W.bs, [1, 0, 0, 0]); W.b(0); W.bs(3); W.b(0);
      hh(5, std.h); for (let i = 0; i < 7; i++) hh(5, 0); W.bs(65534); W.bs(65534);
      [C.block, C.layer, C.style, C.ltype, C.view, C.ucs, C.vport, C.appid, C.dimstyle].forEach(x => hh(3, x));
      hh(5, H.group); hh(5, H.mldict); hh(3, H.nod);
      W.bs(1); W.bs(70); W.ts(''); W.ts(''); hh(5, H.layouts); hh(5, H.plotset); hh(5, H.plotstyle); hh(5, H.matdict); hh(5, H.colordict); hh(5, H.vsdict);
      W.bl(10781); W.bs(insunits); W.bs(0); W.ts(guid(1)); W.ts(guid(2));
      many(W.rc, [127, 0, 1, 2, 2, 0]); W.bs(257); W.bs(257); W.rc(0); W.rc(0); W.ts('');   // SORTENTS … INTERSECTIONDISPLAY, PROJECTNAME
      hh(5, paper.h); hh(5, model.h); hh(5, ltBL); hh(5, ltBB); hh(5, cont.h);
      // 2007 판에 더해진 변수들: 오토캐드 새 도면의 기본값
      W.b(0); W.bl(0); W.bl(10); many(W.bd, [1, 2, 6, 2, 50, 0]); W.rc(0); W.rc(1); many(W.bd, [5, 80, Math.PI / 2, Math.PI / 2, 0, 0]); W.bs(7); W.rc(1);
      many(W.bd, [37.795, -122.394, 0]); W.bl(-8000 >>> 0); many(W.rc, [1, 1, 2, 0]); W.b(1); cmcW(0xC3000001); hh(5, 0); hh(5, 0); hh(5, 0); W.rc(0); W.bd(0);
      W.closeStrings(); W.append(Hs);
      const body = W.bytes(), data = new Uint8Array(4 + body.length);
      new DataView(data.buffer).setUint32(0, 32 + W.pos - Hs.pos, true); data.set(body, 4);   // 비트 수: 이 RL부터 번호 흐름 앞까지
      return wrapped(SENT.hdrS, SENT.hdrE, data);
    };
    // 2007 판 클래스: 클래스마다 개수·판 번호가 더해지고 글자는 문자열 흐름. 끝 표식 뒤에 0 8바이트
    const classes21 = counts => {
      const W = bitWriter(true);
      W.bs(502); W.rc(0); W.rc(0); W.b(1);
      [[500, 'AcDbDictionaryWithDefault', 'ACDBDICTIONARYWDFLT'], [501, 'AcDbPlaceHolder', 'ACDBPLACEHOLDER'], [502, 'AcDbLayout', 'LAYOUT']].forEach(([n, cpp, dxf], i) => {
        W.bs(n); W.bs(0); W.ts('ObjectDBX Classes'); W.ts(cpp); W.ts(dxf); W.b(0); W.bs(0x1F3); W.bl(counts[i]); W.bl(22); W.bl(42); W.bl(0); W.bl(0);
      });
      W.closeStrings();
      const body = W.bytes(), data = new Uint8Array(4 + body.length);
      new DataView(data.buffer).setUint32(0, 32 + W.pos, true); data.set(body, 4);
      return concat([wrapped(SENT.clsS, SENT.clsE, data), new Uint8Array(8)]);
    };

    // ---- 파일로 잇기 ----
    objs.sort((a, b) => a[0] - b[0]);
    if (V) {
      // 객체 구역: RL 0x0DCA 다음에 객체들. 객체 지도의 위치는 이 구역 안의 바이트 위치
      const where = []; let p = 4;
      for (const [h, b] of objs) { where.push([h, p]); p += b.length; }
      const ob = concat([Uint8Array.of(0xCA, 0x0D, 0, 0), ...objs.map(o => o[1])]);
      const aux = auxHeader(T, seed); { const dv = new DataView(aux.buffer); dv.setUint16(3, 27, true); dv.setUint16(5, 0, true); }   // 판 번호 27 = AC1021
      const u16s = s => { const a = [s.length + 1, 0]; for (let i = 0; i < s.length; i++) a.push(s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8); a.push(0, 0); a[1] = a[0] >> 8; a[0] &= 255; return a; };
      const le = (v, n) => { const a = []; for (let i = 0; i < n; i++) a.push((v / 2 ** (8 * i)) & 255); return a; };
      const summary = Uint8Array.from([...[].concat(...Array(8).fill([1, 0, 0, 0])), ...le(0, 4), ...le(0, 4), ...le(T.cd, 4), ...le(T.cm, 4), ...le(T.ud, 4), ...le(T.um, 4), 0, 0, ...le(0, 4), ...le(0, 4)]);
      const zero16 = Array(16).fill(0);
      const appinfo = Uint8Array.from([...le(3, 4), ...u16s('AppInfoDataList'), ...le(3, 4), ...zero16, ...u16s('1.0'), ...zero16, ...u16s(''), ...zero16,
        ...u16s('<ProductInformation name ="DeCAD" build_version="1.0" registry_version="1.0" install_id_string="DeCAD" registry_localeID="1042"/>')]);
      const S = (name, data, max, enc, hash, comp) => ({ name, data, max, enc, hash, comp: comp || 0 });
      const secs = [
        S('AcDb:FileDepList', new Uint8Array(8), 0x600, 1, 0x6c4205ca, 2), S('AcDb:AppInfo', appinfo, 0x300, 1, 0x3fa0043e), S('AcDb:Preview', preview(), 0x400, 1, 0x40aa0473),
        S('AcDb:SummaryInfo', summary, 0x80, 1, 0x717a060f), S('AcDb:RevHistory', Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]), 0x1000, 4, 0x60a205b3),
        S('AcDb:AcDbObjects', ob, 0xf800, 4, 0x674c05a9), S('AcDb:ObjFreeSpace', freeSpace(T, objs.length, 0), 0xf800, 4, 0x77e2061f),
        S('AcDb:Template', Uint8Array.of(1, 0, 0, 0, 1, 0), 0x400, 4, 0x4a1404ce), S('AcDb:Handles', objectMap(where), 0xf800, 4, 0x3f6e0450),
        S('AcDb:Classes', classes21([1, 1, 2]), 0xf800, 4, 0x3f54045f), S('AcDb:AuxHeader', aux, 0x800, 4, 0x54f0050a), S('AcDb:Header', header21(), 0x800, 4, 0x32b803d9),
        S('', new Uint8Array(0), 0xf800, 4, 0),
      ];
      const bytes = W21.build(secs, { codepage: CODEPAGE, seed: BigInt(Math.floor(now)) & 0xffffffffffffn, fileOrder: ['AcDb:SummaryInfo', 'AcDb:Preview', 'AcDb:AppInfo', 'AcDb:AcDbObjects', 'AcDb:FileDepList', 'AcDb:RevHistory', 'AcDb:ObjFreeSpace', 'AcDb:Template', 'AcDb:Handles', 'AcDb:Classes', 'AcDb:AuxHeader', 'AcDb:Header'] });
      return { bytes, notes };
    }
    const aux = auxHeader(T, seed), img = preview(), hdr = header(), cls = classes();
    const AT_AUX = 0x61, AT_IMG = AT_AUX + aux.length, AT_HDR = AT_IMG + img.length, AT_CLS = AT_HDR + hdr.length, AT_OBJ = AT_CLS + cls.length + 0x200;
    const where = []; let p = AT_OBJ;
    for (const [h, b] of objs) { where.push([h, p]); p += b.length; }
    const map = objectMap(where), AT_MAP = p, AT_FREE = AT_MAP + map.length, free = freeSpace(T, objs.length, AT_OBJ), AT_SEC = AT_FREE + free.length;
    const recs = [[AT_HDR, hdr.length], [AT_CLS, cls.length], [AT_MAP, map.length], [AT_FREE, free.length], [0, 4], [AT_AUX, aux.length]];
    const second = secondHeader(AT_SEC, recs, CODEPAGE, [seed, C.block, C.layer, C.style, C.ltype, C.view, C.ucs, C.vport, C.appid, C.dimstyle, C.vpent, H.nod, H.mldict, H.group]);
    recs[4][0] = AT_SEC + second.length;
    const measure = Uint8Array.of(0, 0, 1, 0);   // 구역 4: 측정 단위(1 = 미터법)
    const bytes = concat([fileHeader(recs, CODEPAGE), aux, img, hdr, cls, new Uint8Array(0x200), ...objs.map(o => o[1]), map, free, second, measure]);
    return { bytes, notes };
  }

  const api = { dwgToDXF, dxfToDWG, _r21: R21, _r18: R18, isDWG: u8 => !!u8 && u8.length >= 6 && /^(AC10\d\d|AC\d\.\d|MC0\.0)/.test(String.fromCharCode(...u8.subarray(0, 6))) };
  if (typeof SC !== 'undefined' && SC) { SC.dwgToDXF = dwgToDXF; SC.dxfToDWG = dxfToDWG; SC.isDWG = api.isDWG; }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
