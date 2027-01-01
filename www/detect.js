// 파일 앞부분(매직 넘버)으로 형식을 판별한다.
// 카카오톡 등은 확장자 없는 content:// 주소나 application/octet-stream으로 넘기므로 이름을 믿지 않는다.
(function () {
  function startsWith(bytes, sig) {
    if (bytes.length < sig.length) return false;
    for (var i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false;
    return true;
  }

  // 반환: { kind: 'pdf' | 'hwp' | 'hwpx' | 'odt' | 'odp' | 'xlsx'(XLS·ODS 포함) | 'dxf' | 'dwg' | 'pptx' | 'docx' | 'txt' | 'unsupported', zip?, reason? }
  async function detectFormat(bytes) {
    // PDF는 앞에 약간의 쓰레기 바이트가 붙는 경우가 있어 처음 1KB 안에서 찾는다.
    var head = bytes.subarray(0, Math.min(bytes.length, 1024));
    for (var i = 0; i + 4 <= head.length; i++) {
      if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46) {
        return { kind: 'pdf', offset: i };
      }
    }
    if (startsWith(bytes, [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])) {
      // HWP와 옛 엑셀(XLS)은 같은 그릇(OLE2 복합 파일)을 쓴다. 안에 든 스트림 이름으로 가른다.
      try {
        var cfb = XLSX.CFB.read(bytes, { type: 'array' });
        var names = cfb.FullPaths.map(function (p) {
          return p.replace(/\/$/, '').split('/').pop().toLowerCase();
        });
        var has = function (n) { return names.indexOf(n) >= 0; };
        if (has('fileheader')) {
          // FileHeader의 속성 플래그(36바이트째) bit1 = 암호, bit2 = 배포용 문서. 둘 다 못 연다.
          var fh = null;
          for (var k = 0; k < cfb.FileIndex.length; k++) {
            if ((cfb.FileIndex[k].name || '').toLowerCase() === 'fileheader') { fh = cfb.FileIndex[k].content; break; }
          }
          if (fh && fh.length >= 40) {
            var flags = fh[36] | (fh[37] << 8) | (fh[38] << 16) | (fh[39] << 24);
            if (flags & 0x02) return { kind: 'unsupported', reason: '암호가 걸린 옛 한글(HWP) 문서는 지원하지 않습니다. 한글에서 암호를 푼 뒤 저장하거나, HWPX 형식으로 저장하면 암호를 넣고 볼 수 있습니다.' };
            if (flags & 0x04) return { kind: 'unsupported', reason: '배포용으로 저장된 한글(HWP) 문서는 지원하지 않습니다.' };
          }
          return { kind: 'hwp' };
        }
        if (has('workbook') || has('book')) return { kind: 'xlsx' };
        if (has('encryptedpackage')) return { kind: 'unsupported', reason: '암호가 걸린 오피스 문서는 열 수 없습니다.' };
        if (has('worddocument')) return { kind: 'unsupported', reason: '옛 워드(DOC) 파일은 아직 지원하지 않습니다. 워드에서 DOCX로 저장하면 열 수 있습니다.' };
        if (has('powerpoint document')) return { kind: 'unsupported', reason: '옛 파워포인트(PPT) 파일은 아직 지원하지 않습니다. 파워포인트에서 PPTX로 저장하면 열 수 있습니다.' };
      } catch (e) { /* 그릇을 못 읽으면 HWP로 보고 시도한다 */ }
      return { kind: 'hwp' };
    }
    if (startsWith(bytes, [0x50, 0x4B, 0x03, 0x04])) {
      try {
        var zip = await JSZip.loadAsync(bytes);
        var hasSection = Object.keys(zip.files).some(function (n) {
          return /^Contents\/section\d+\.xml$/i.test(n);
        });
        if (hasSection) {
          // 암호 걸린 HWPX는 파일 목록은 그대로지만 내용이 암호화돼 있다. manifest.xml로 가려낸다.
          var enc = false, man = zip.file('META-INF/manifest.xml');
          if (man) { try { enc = /encryption-data/.test(await man.async('string')); } catch (e) {} }
          return { kind: 'hwpx', zip: zip, encrypted: enc };
        }
        // ODF(영국 정부 등의 공유·편집 표준): 맨 앞 'mimetype' 항목으로 종류를 가른다.
        var mt = zip.file('mimetype');
        var odf = mt ? (await mt.async('string')).trim() : '';
        if (/^application\/vnd\.oasis\.opendocument\./.test(odf)) {
          var oenc = false, oman = zip.file('META-INF/manifest.xml');
          if (oman) { try { oenc = /encryption-data/.test(await oman.async('string')); } catch (e) {} }
          if (/\.(text|text-template|text-master)$/.test(odf)) return { kind: 'odt', zip: zip, encrypted: oenc };
          if (/\.(presentation|presentation-template)$/.test(odf)) return { kind: 'odp', zip: zip, encrypted: oenc };
          if (/\.(spreadsheet|spreadsheet-template)$/.test(odf)) {
            if (oenc) return { kind: 'unsupported', reason: '암호가 걸린 ODS 스프레드시트는 아직 열 수 없습니다. 암호를 푼 뒤 저장해 주세요.' };
            return { kind: 'xlsx', zip: zip, ods: true };
          }
          return { kind: 'unsupported', reason: '이 ODF 문서 종류(' + odf.split('.').pop() + ')는 아직 지원하지 않습니다.' };
        }
        if (zip.files['xl/workbook.xml'] || zip.files['xl/workbook.bin']) return { kind: 'xlsx', zip: zip };
        if (zip.files['word/document.xml']) return { kind: 'docx', zip: zip };
        if (zip.files['ppt/presentation.xml']) return { kind: 'pptx', zip: zip };
        return { kind: 'unsupported', reason: '지원하지 않는 압축 파일입니다.' };
      } catch (e) {
        return { kind: 'unsupported', reason: '압축 파일을 열 수 없습니다.' };
      }
    }
    // 구형 HWP 3.0 ("HWP Document File V3.00")
    if (startsWith(bytes, [0x48, 0x57, 0x50, 0x20, 0x44, 0x6F, 0x63])) {
      return { kind: 'unsupported', reason: 'HWP 3.0(1990년대 형식) 문서는 아직 지원하지 않습니다.' };
    }
    // 오토캐드: DWG("AC10xx")는 render-dwg.js가 R13~2013 판(AC1012~AC1027)을 읽고, 다른 판은 그쪽에서 안내한다.
    // 이진 DXF는 못 읽고, 글자로 된 DXF("0 / SECTION"으로 시작)는 읽는다.
    var top = '';
    for (var j = 0; j < Math.min(bytes.length, 2048); j++) top += String.fromCharCode(bytes[j]);
    if (/^(AC10\d\d|AC\d\.\d|MC0\.0)/.test(top)) return { kind: 'dwg' };
    if (top.indexOf('AutoCAD Binary DXF') === 0) {
      return { kind: 'unsupported', reason: '이진(Binary) DXF는 아직 지원하지 않습니다. 캐드에서 일반(ASCII) DXF로 저장해 주세요.' };
    }
    if (/^(?:\xEF\xBB\xBF)?\s*(?:999\r?\n[^\n]*\n\s*)*0\r?\n\s*SECTION\s*\r?\n/.test(top)) return { kind: 'dxf' };
    // HTML(영국 정부 등의 보기 표준 HTML5). 이름이 없어도 앞부분 표시로 알아본다.
    if (/^(?:\xEF\xBB\xBF)?\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\s+html|html[\s>])/i.test(top)) return { kind: 'html' };
    return { kind: 'txt' };
  }

  window.HanDetect = { detectFormat: detectFormat };
})();
