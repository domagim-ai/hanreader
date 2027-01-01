// 암호가 걸린 HWPX 풀기(보기 전용). 요즘 한글이 쓰는 공개 표준(ODF) 방식이다.
//   암호 → 시작키 SHA-256 → PBKDF2(SHA-1)로 키 유도 → AES-CBC 복호(패딩 없음) → raw deflate 풀기
// 쓰는 라이브러리: WebCrypto(해시·PBKDF2), aes-js(AES-CBC), fflate(압축 해제) — libs/hwpx-crypto-lib.js
// 옛 HWP(.hwp)의 암호는 공개 표준이 아니어서 다루지 않는다(detect.js에서 안내).
(function () {
  function b64ToBytes(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function utf8(s) { return new TextEncoder().encode(s); }

  // 속성은 접두사(manifest: 등)가 붙어 있어도 이름 끝으로 찾는다(LibreOffice는 manifest:full-path처럼 적는다).
  function at(el, name) {
    var v = el.getAttribute(name);
    if (v !== null) return v;
    for (var i = 0; i < el.attributes.length; i++) if (el.attributes[i].localName === name) return el.attributes[i].value;
    return null;
  }
  // manifest.xml에서 암호화된 파일마다 (경로·알고리즘·IV·반복·소금·키 길이)를 뽑는다.
  function parseManifest(xmlText) {
    var doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    var all = doc.getElementsByTagName('*'), entries = [];
    for (var i = 0; i < all.length; i++) {
      var fe = all[i];
      if (fe.localName !== 'file-entry') continue;
      var path = at(fe, 'full-path');
      var enc = null, alg = null, kd = null;
      var c = fe.getElementsByTagName('*');
      for (var j = 0; j < c.length; j++) {
        if (c[j].localName === 'encryption-data') enc = c[j];
        else if (c[j].localName === 'algorithm') alg = c[j];
        else if (c[j].localName === 'key-derivation') kd = c[j];
      }
      if (!enc || !alg || !kd) continue;
      entries.push({
        path: path,
        iv: at(alg,'initialisation-vector'),
        algo: (at(alg,'algorithm-name') || '').toLowerCase(),
        iter: parseInt(at(kd,'iteration-count'), 10) || 1024,
        salt: at(kd,'salt'),
        keySize: parseInt(at(kd,'key-size'), 10) || 32
      });
    }
    return entries;
  }

  async function deriveKey(startKeyBuf, saltBytes, iter, keySize) {
    var base = await crypto.subtle.importKey('raw', startKeyBuf, 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: iter, hash: 'SHA-1' }, base, keySize * 8);
    return new Uint8Array(bits);
  }

  function decryptEntry(lib, key, ivBytes, data) {
    // AES-CBC, 패딩 없음(ODF는 압축 스트림을 그대로 암호화한다). 길이는 16의 배수.
    var usable = data.length - (data.length % 16);
    var cbc = new lib.aesjs.ModeOfOperation.cbc(key, ivBytes);
    return cbc.decrypt(usable === data.length ? data : data.subarray(0, usable));
  }

  // 암호 걸린 zip → 푼 내용으로 새 zip을 만든다. 암호가 틀리면 Error('WRONG_PASSWORD').
  async function decrypt(zip, password) {
    var lib = window.HanHwpxLib;
    if (!lib) throw new Error('암호 풀기 부품을 불러오지 못했습니다.');
    var manFile = zip.file('META-INF/manifest.xml');
    if (!manFile) throw new Error('암호 정보를 찾지 못했습니다.');
    var entries = parseManifest(await manFile.async('string'));
    if (!entries.length) throw new Error('암호 정보를 찾지 못했습니다.');

    var startKey = await crypto.subtle.digest('SHA-256', utf8(password));
    var byPath = {};
    for (var i = 0; i < entries.length; i++) byPath[entries[i].path] = entries[i];

    // 먼저 첫 암호화 파일로 암호가 맞는지 확인한다(틀리면 압축 풀기가 깨진다).
    var probe = entries[0];
    var pk = await deriveKey(startKey, b64ToBytes(probe.salt), probe.iter, probe.keySize);
    var pdata = await zip.file(probe.path).async('uint8array');
    try { lib.inflate(decryptEntry(lib, pk, b64ToBytes(probe.iv), pdata)); }
    catch (e) { throw new Error('WRONG_PASSWORD'); }

    var out = new window.JSZip();
    var names = Object.keys(zip.files);
    for (var n = 0; n < names.length; n++) {
      var name = names[n], f = zip.files[name];
      if (f.dir) continue;
      var raw = await f.async('uint8array');
      var e = byPath[name];
      if (!e) { out.file(name, raw); continue; } // 암호화 안 된 파일(mimetype 등)은 그대로
      var key = await deriveKey(startKey, b64ToBytes(e.salt), e.iter, e.keySize);
      try {
        out.file(name, lib.inflate(decryptEntry(lib, key, b64ToBytes(e.iv), raw)));
      } catch (err) {
        // 암호는 맞는데 특정 파일만 깨진 경우: 그 파일만 건너뛰고 본문은 최대한 보여 준다.
        if (/\.(xml|hpf)$/i.test(name)) out.file(name, '');
      }
    }
    return out;
  }

  window.HanHwpxCrypto = { decrypt: decrypt };
})();
