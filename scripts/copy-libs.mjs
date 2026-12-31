// 외부 라이브러리를 node_modules에서 www/libs로 옮긴다(앱 안에 넣어 인터넷 없이도 동작하게 한다).
// www/libs는 저장소에 올리지 않고, 빌드할 때마다 이 스크립트로 만든다.
import { cpSync, mkdirSync, rmSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const out = join(root, 'www', 'libs');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// JSZip
copyFileSync(join(nm, 'jszip', 'dist', 'jszip.min.js'), join(out, 'jszip.min.js'));

// SheetJS — 엑셀(XLSX·XLS·CSV). full 묶음에는 옛 XLS의 한글(CP949) 코드표가 들어 있다.
copyFileSync(join(nm, 'xlsx', 'dist', 'xlsx.full.min.js'), join(out, 'xlsx.full.min.js'));
copyFileSync(join(nm, 'xlsx', 'LICENSE'), join(out, 'LICENSE-sheetjs.txt'));

// dxf-parser — DXF 도면
copyFileSync(join(nm, 'dxf-parser', 'dist', 'dxf-parser.js'), join(out, 'dxf-parser.js'));
copyFileSync(join(nm, 'dxf-parser', 'LICENSE'), join(out, 'LICENSE-dxf-parser.txt'));

// 암호 걸린 HWPX 풀기용: aes-js(AES-CBC 복호) + fflate(압축 해제). 작아서 항상 함께 넣는다.
const hwpxEntry = join(out, '_hwpx-entry.js');
writeFileSync(hwpxEntry, [
  "import aesjs from 'aes-js';",
  "import { inflateSync } from 'fflate';",
  "export { aesjs, inflateSync as inflate };", ''
].join('\n'));
await build({
  entryPoints: [hwpxEntry],
  bundle: true,
  format: 'iife',
  globalName: 'HanHwpxLib',
  platform: 'browser',
  minify: true,
  legalComments: 'inline',
  nodePaths: [nm],
  outfile: join(out, 'hwpx-crypto-lib.js'),
  logLevel: 'warning'
});
rmSync(hwpxEntry);
copyFileSync(join(nm, 'aes-js', 'LICENSE.txt'), join(out, 'LICENSE-aes-js.txt'));
copyFileSync(join(nm, 'fflate', 'LICENSE'), join(out, 'LICENSE-fflate.txt'));

// PDF.js — 안드로이드 웹뷰가 .mjs의 MIME 형식을 모를 수 있어 .js 이름으로 둔다.
const pdf = join(nm, 'pdfjs-dist');
copyFileSync(join(pdf, 'legacy', 'build', 'pdf.min.mjs'), join(out, 'pdf.min.js'));
copyFileSync(join(pdf, 'legacy', 'build', 'pdf.worker.min.mjs'), join(out, 'pdf.worker.min.js'));
// 글꼴이 들어 있지 않은 한글 PDF를 그리려면 CMap이 필요하다.
cpSync(join(pdf, 'cmaps'), join(out, 'cmaps'), { recursive: true });
cpSync(join(pdf, 'standard_fonts'), join(out, 'standard_fonts'), { recursive: true });

// hwp.js 보정(묶을 때 원본 코드를 고쳐 넣는다):
//  1) hwp.js 안에 통째로 들어 있는 옛 cfb(1.2.0)가 일부 HWP의 본문을 잘못 꺼내 "invalid stored block lengths"로
//     아예 열리지 않는다(시험한 HWP 40개 중 9개). 문서 그릇 읽기만 새 cfb(1.2.2)로 바꾼다.
//  2) 용지 방향(가로)을 무시하고 늘 세로 크기로 쪽을 만들어 가로 문서의 표가 쪽 밖으로 삐져나가 잘린다.
//     쪽을 나누기 전에 가로 구역의 가로·세로 크기를 맞바꾼다.
//     (HWP 5.0 문서 형식: 용지 설정 속성의 0번 비트 = 용지 방향, 1이면 가로)
function hwpLandscapeFix() {
  const target = 'this.hwpDocument = parsePage(parse(data, option));';
  const cfbCalls = [
    ['var container = cfb.read(input, options);', 'var container = __hanCfb.read(input, options);'],
    ["cfb.find(container, 'FileHeader')", "__hanCfb.find(container, 'FileHeader')"],
    ["cfb.find(container, 'DocInfo')", "__hanCfb.find(container, 'DocInfo')"],
    ['cfb.find(container, "Root Entry/BodyText/Section".concat(sectionNumber))', '__hanCfb.find(container, "Root Entry/BodyText/Section".concat(sectionNumber))']
  ];
  return {
    name: 'hwp-fixes',
    setup(b) {
      b.onLoad({ filter: /hwp\.js[\\/]build[\\/]esm\.js$/ }, async (args) => {
        let src = readFileSync(args.path, 'utf8');
        if (!src.includes(target)) throw new Error('hwp.js 구조가 바뀌어 가로 용지 보정을 넣지 못했습니다.');
        // 3) 그림(BinData)을 늘 압축된 것으로 보고 풀다가, 압축하지 않고 저장된 그림이 있으면 문서 전체가
        //    "invalid stored block lengths"로 열리지 않는다. 속성의 압축 비트(4~5번, 2 = 압축 안 함)를 보고,
        //    풀다가 실패해도 원본 그대로 쓴다. 그림 파일이 없으면 빈 그림으로 넘어간다.
        const binFrom = `      reader.readUInt16();
      var id = reader.readUInt16();
      var extension = reader.readString();
      var path = "Root Entry/BinData/BIN".concat("".concat(id.toString(16).toUpperCase()).padStart(4, '0'), ".").concat(extension);
      var payload = cfb.find(this.container, path).content;
      this.result.binData.push(new BinData(extension, pako_1.inflate(payload, {
        windowBits: -15
      })));`;
        const binTo = `      var __attr = reader.readUInt16();
      var id = reader.readUInt16();
      var extension = reader.readString();
      var path = "Root Entry/BinData/BIN".concat("".concat(id.toString(16).toUpperCase()).padStart(4, '0'), ".").concat(extension);
      var __entry = __hanCfb.find(this.container, path);
      var payload = __entry ? __entry.content : new Uint8Array(0);
      var __data = payload;
      if (__entry && ((__attr >> 4) & 3) !== 2) {
        try { __data = pako_1.inflate(payload, { windowBits: -15 }); } catch (e) { __data = payload; }
      }
      this.result.binData.push(new BinData(extension, __data));`;
        // 5) 용지 설정(HWPTAG_PAGE_DEF)은 가로·세로·왼쪽·오른쪽·위·아래·머리말·꼬리말·제본 여백·속성(UINT32 10개, 40바이트)인데
        //    hwp.js는 제본 여백을 빼먹고 그 자리(보통 0)를 속성으로 읽는다. 그래서 용지 방향이 늘 세로로 읽혀 2)의 가로 보정이
        //    걸리지 않았다(가로 문서의 흰 종이가 세로 폭으로 그려지고 표만 오른쪽으로 삐져나감). 제본 여백을 건너뛰고 속성을 읽는다.
        const pageDefFrom = `      this.result.footerPadding = reader.readUInt32();
      var property = reader.readUInt32();`;
        if (!src.includes(pageDefFrom)) throw new Error('hwp.js 구조가 바뀌어 용지 방향 보정을 넣지 못했습니다.');
        src = src.replace(pageDefFrom, `      this.result.footerPadding = reader.readUInt32();
      if (record.size >= 40) reader.readUInt32(); // 제본 여백
      var property = reader.readUInt32();`);
        if (!src.includes(binFrom)) throw new Error('hwp.js 구조가 바뀌어 그림 압축 보정을 넣지 못했습니다.');
        src = src.replace(binFrom, binTo);
        for (const [from, to] of cfbCalls) {
          if (!src.includes(from)) throw new Error('hwp.js 구조가 바뀌어 cfb 교체를 넣지 못했습니다: ' + from);
          src = src.split(from).join(to);
        }
        // 4) 글자 모양에서 크기·색·글꼴만 쓰고 장평·자간·진하게·기울임·밑줄을 버린다. 장평을 좁힌 문서(공문·계약서에 흔함)는
        //    글이 원본보다 넓어져 줄이 넘치고 쪽 밖으로 밀려난다. 글자 모양을 마저 입힌다.
        //    (HWP 5.0 문서 형식 '글자 모양': 장평 UINT8[7]·자간 INT8[7]·상대 크기 UINT8[7], 속성 0번 비트 기울임·1번 진하게·2~3번 밑줄.
        //     hwp.js는 이 셋을 fontScale·fontSpacing·fontRatio라는 이름으로 읽어 둔다.)
        const charFrom = `        span.style.fontFamily = fontFace.getFontFamily();
      }

      container.appendChild(span);`;
        if (!src.includes(charFrom)) throw new Error('hwp.js 구조가 바뀌어 글자 모양 보정을 넣지 못했습니다.');
        src = src.replace(charFrom, `        span.style.fontFamily = fontFace.getFontFamily();
        __hanCharStyle(span, charShape, text);
      }

      container.appendChild(span);`);
        src = "import * as __hanCfb from 'cfb';\n" + src.replace(target, 'this.hwpDocument = parsePage(__hanLandscape(parse(data, option)));') + `
function __hanLandscape(doc) {
  (doc.sections || []).forEach(function (s) {
    if (s && s.orientation === 1 && s.width < s.height) { var w = s.width; s.width = s.height; s.height = w; }
  });
  return doc;
}
// 장평은 CSS로 글자를 가로로 누를 방법이 마땅치 않아 글자 사이를 좁혀 줄 너비를 맞춘다.
// 한글·한자(폭 1em)는 (장평-100)%만큼, 영문·숫자(폭 약 0.5em)는 그 절반만큼 좁힌다. 자간은 그대로 더한다.
function __hanCharStyle(el, cs, text) {
  var attr = cs.attr >>> 0;
  if (attr & 2) el.style.fontWeight = '700';
  if (attr & 1) el.style.fontStyle = 'italic';
  if (((attr >> 2) & 3) === 1) el.style.textDecoration = 'underline';
  var scale = (cs.fontScale && cs.fontScale[0]) || 100, spacing = (cs.fontSpacing && cs.fontSpacing[0]) || 0;
  if (scale < 50 || scale > 200) scale = 100;
  if (spacing < -50 || spacing > 50) spacing = 0;
  var wide = (scale - 100) / 100 + spacing / 100, narrow = (scale - 100) / 200 + spacing / 100;
  if (Math.abs(wide) < 0.005 && Math.abs(narrow) < 0.005) return;
  function em(v) { return Math.max(-0.3, Math.min(v, 1)).toFixed(3) + 'em'; }
  el.style.letterSpacing = em(wide);
  if (Math.abs(wide - narrow) < 0.005 || !text) return;
  var parts = text.split(/([^\\u1100-\\u11ff\\u2e80-\\u9fff\\uac00-\\ud7a3\\uf900-\\ufaff\\uff00-\\uffef]+)/);
  if (parts.length < 2) return;
  el.textContent = '';
  for (var i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    if (i % 2) {
      var s = document.createElement('span');
      s.style.letterSpacing = em(narrow);
      s.textContent = parts[i];
      el.appendChild(s);
    } else {
      el.appendChild(document.createTextNode(parts[i]));
    }
  }
}
`;
        return { contents: src, loader: 'js' };
      });
    }
  };
}

// hwp.js — 브라우저용 묶음이 없어 직접 하나로 묶는다. 내부의 'fs' 참조는 빈 모듈로 바꾼다.
const stub = join(out, '_empty.js');
writeFileSync(stub, 'export default {};\n');
await build({
  entryPoints: [join(nm, 'hwp.js', 'build', 'esm.js')],
  bundle: true,
  format: 'iife',
  globalName: 'HWP',
  platform: 'browser',
  minify: true,
  legalComments: 'inline',
  alias: { fs: stub },
  plugins: [hwpLandscapeFix()],
  outfile: join(out, 'hwp.js'),
  logLevel: 'warning'
});
rmSync(stub);

// 라이선스 전문도 함께 넣는다.
copyFileSync(join(pdf, 'LICENSE'), join(out, 'LICENSE-pdfjs.txt'));
copyFileSync(join(nm, 'hwp.js', 'LICENSE'), join(out, 'LICENSE-hwpjs.txt'));
copyFileSync(join(nm, 'jszip', 'LICENSE.markdown'), join(out, 'LICENSE-jszip.txt'));

console.log('www/libs 준비 완료');
