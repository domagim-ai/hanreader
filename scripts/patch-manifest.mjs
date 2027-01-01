// `npx cap add android`가 만든 안드로이드 프로젝트를 한리더에 맞게 고친다.
//  1) AndroidManifest.xml: 다른 앱(카카오톡·내 파일·메일)의 '연결 프로그램' 목록에 뜨도록 인텐트 필터 추가
//  2) app/build.gradle: 버전 이름·번호를 package.json과 빌드 번호(VERSION_CODE)에서 가져옴
//  3) 앱 아이콘·첫 화면 그림: resources/android/res를 덮어씀(만들기: py -3 scripts/make-icons.py)
import { readFileSync, writeFileSync, cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const gradlePath = join(root, 'android', 'app', 'build.gradle');
const MARK = 'hanreader:intent-filters';

const mimeTypes = [
  'text/plain',
  'application/pdf',
  'application/x-hwp',
  'application/haansofthwp',
  'application/vnd.hancom.hwp',
  'application/vnd.hancom.hwpx',
  'application/hwp+zip',
  'application/x-hwpx',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel.sheet.macroEnabled.12',
  'text/csv',
  'image/vnd.dxf',
  'image/x-dxf',
  'application/dxf',
  'application/x-dxf',
  'application/x-autocad',
  'image/vnd.dwg',
  'image/x-dwg',
  'application/acad',
  'application/dwg',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/comma-separated-values',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'text/html',
  'application/xhtml+xml',
  'application/octet-stream'
];

// 형식을 모르는 채(*/*)로 넘기는 파일 관리자를 위해 확장자로도 받는다.
// 안드로이드의 pathPattern은 '.'이 여러 개인 경로를 한 번에 못 맞춰 단계별로 적는다.
const exts = ['hwp', 'hwpx', 'HWP', 'HWPX', 'xls', 'xlsx', 'xlsm', 'XLS', 'XLSX', 'csv', 'CSV', 'dxf', 'DXF', 'dwg', 'DWG', 'pptx', 'PPTX', 'docx', 'DOCX', 'odt', 'ODT', 'ods', 'ODS', 'odp', 'ODP', 'html', 'HTML', 'htm', 'HTM'];
const dots = ['.*\\\\.', '.*\\\\..*\\\\.', '.*\\\\..*\\\\..*\\\\.', '.*\\\\..*\\\\..*\\\\..*\\\\.'];
const pathPatterns = exts.flatMap((e) => dots.map((d) => d + e));

const indent = '            ';
const filters = `
${indent}<!-- ${MARK} (scripts/patch-manifest.mjs가 넣음) -->
${indent}<intent-filter>
${indent}    <action android:name="android.intent.action.VIEW" />
${indent}    <category android:name="android.intent.category.DEFAULT" />
${indent}    <category android:name="android.intent.category.BROWSABLE" />
${indent}    <data android:scheme="content" />
${indent}    <data android:scheme="file" />
${mimeTypes.map((m) => `${indent}    <data android:mimeType="${m}" />`).join('\n')}
${indent}</intent-filter>
${indent}<intent-filter>
${indent}    <action android:name="android.intent.action.VIEW" />
${indent}    <category android:name="android.intent.category.DEFAULT" />
${indent}    <category android:name="android.intent.category.BROWSABLE" />
${indent}    <data android:scheme="content" />
${indent}    <data android:scheme="file" />
${indent}    <data android:host="*" />
${indent}    <data android:mimeType="*/*" />
${pathPatterns.map((p) => `${indent}    <data android:pathPattern="${p}" />`).join('\n')}
${indent}</intent-filter>
`;

let manifest = readFileSync(manifestPath, 'utf8');
if (manifest.includes(MARK)) {
  console.log('AndroidManifest.xml: 이미 적용됨');
} else {
  const at = manifest.indexOf('</activity>');
  if (at < 0) throw new Error('AndroidManifest.xml에서 </activity>를 찾지 못했습니다.');
  manifest = manifest.slice(0, at).trimEnd() + '\n' + filters + '\n        ' + manifest.slice(at);
  writeFileSync(manifestPath, manifest);
  console.log('AndroidManifest.xml: 인텐트 필터 추가');
}

// 버전
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const code = parseInt(process.env.VERSION_CODE || '1', 10);
const name = process.env.VERSION_NAME || pkg.version;
let gradle = readFileSync(gradlePath, 'utf8');
gradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${code}`)
  .replace(/versionName\s+"[^"]*"/, `versionName "${name}"`);
writeFileSync(gradlePath, gradle);
console.log(`build.gradle: 버전 ${name} (${code})`);

// 서명: KEYSTORE_FILE이 주어지면 릴리스 빌드를 그 키로 서명한다(키와 비밀번호는 GitHub Secrets에서 온다).
if (process.env.KEYSTORE_FILE) {
  let g = readFileSync(gradlePath, 'utf8');
  if (!g.includes('signingConfigs')) {
    const signing = `    signingConfigs {
        release {
            storeFile file(System.getenv("KEYSTORE_FILE"))
            storePassword System.getenv("KEYSTORE_PASSWORD")
            keyAlias "hanreader"
            keyPassword System.getenv("KEYSTORE_PASSWORD")
            storeType "pkcs12"
        }
    }
`;
    const at = g.indexOf('    buildTypes {');
    if (at < 0) throw new Error('build.gradle에서 buildTypes를 찾지 못했습니다.');
    g = g.slice(0, at) + signing + g.slice(at);
    g = g.replace(/(buildTypes\s*\{\s*release\s*\{)/, '$1\n            signingConfig signingConfigs.release');
    writeFileSync(gradlePath, g);
  }
  console.log('build.gradle: 릴리스 서명 설정');
}

// 3) 아이콘·스플래시
const iconRes = join(root, 'resources', 'android', 'res');
if (existsSync(iconRes)) {
  cpSync(iconRes, join(root, 'android', 'app', 'src', 'main', 'res'), { recursive: true, force: true });
  console.log('res: 한리더 아이콘·첫 화면 그림 적용');
}

// 4) 앱 안 플러그인(PDF로 저장, HanPrintPlugin)과 그것을 등록하는 MainActivity: resources/android/java를 덮어씀
const javaSrc = join(root, 'resources', 'android', 'java');
if (existsSync(javaSrc)) {
  cpSync(javaSrc, join(root, 'android', 'app', 'src', 'main', 'java'), { recursive: true, force: true });
  console.log('java: HanPrintPlugin·HanBillingPlugin·MainActivity 적용');
}

// 5) 구글 플레이 결제 라이브러리(광고 지우기, HanBillingPlugin). BILLING 권한은 라이브러리가 매니페스트에 넣는다.
{
  const BILLING = 'implementation "com.android.billingclient:billing:8.0.0"';
  let g = readFileSync(gradlePath, 'utf8');
  if (!g.includes('com.android.billingclient:billing')) {
    const m = g.match(/^dependencies\s*\{/m);
    if (!m) throw new Error('build.gradle에서 dependencies를 찾지 못했습니다.');
    const at = m.index + m[0].length;
    g = g.slice(0, at) + '\n    ' + BILLING + ' // hanreader: 광고 지우기 결제' + g.slice(at);
    writeFileSync(gradlePath, g);
  }
  console.log('build.gradle: 구글 플레이 결제 라이브러리');
}
