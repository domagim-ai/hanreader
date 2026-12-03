// 최근 연 문서: 연 파일의 사본을 이 기기의 IndexedDB에 넣어 두고 목록에서 다시 연다.
// 카카오톡이 넘겨 준 임시 주소는 나중에 다시 읽을 수 없으므로 내용 자체를 보관한다.
// 어디로도 전송하지 않으며, 앱을 지우거나 '목록 지우기'를 누르면 사라진다.
(function () {
  var DB_NAME = 'hanreader', STORE = 'recent';
  var MAX_ITEMS = 12;                    // 목록에 남길 개수
  var MAX_BYTES = 150 * 1024 * 1024;     // 사본 전체 크기 한도
  var MAX_ONE = 80 * 1024 * 1024;        // 이보다 큰 파일은 사본을 두지 않는다

  var dbPromise = null;
  function db() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var s = req.result.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('at', 'at');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    dbPromise.catch(function () { dbPromise = null; });
    return dbPromise;
  }

  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction(STORE, mode), store = t.objectStore(STORE), out;
        out = fn(store);
        t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error); };
      });
    });
  }

  function idOf(name, size) { return (name || '문서') + '|' + size; }

  // 목록(내용 빼고), 최근 것부터
  function list() {
    return tx('readonly', function (s) { return s.getAll(); }).then(function (all) {
      return (all || []).map(function (r) {
        return { id: r.id, name: r.name, size: r.size, kind: r.kind, at: r.at };
      }).sort(function (a, b) { return b.at - a.at; });
    }).catch(function () { return []; });
  }

  // 오래된 것부터 지워 개수·크기 한도를 맞춘다.
  function trim() {
    return tx('readwrite', function (s) {
      var req = s.getAll();
      req.onsuccess = function () {
        var all = (req.result || []).sort(function (a, b) { return b.at - a.at; });
        var total = 0;
        all.forEach(function (r, i) {
          total += r.size || 0;
          if (i >= MAX_ITEMS || total > MAX_BYTES) s.delete(r.id);
        });
      };
    });
  }

  // blob: 문서 내용(Blob). PDF.js가 원본 버퍼를 가져가 버리므로 렌더링 전에 떠 둔 사본을 받는다.
  function add(blob, name, kind) {
    if (!blob || !blob.size || blob.size > MAX_ONE) return Promise.resolve(false);
    var rec = {
      id: idOf(name, blob.size), name: name || '문서', size: blob.size, kind: kind || '',
      at: Date.now(), blob: blob
    };
    return tx('readwrite', function (s) { s.put(rec); })
      .then(trim).then(function () { return true; })
      .catch(function (e) { console.warn('최근 문서 저장 실패', e); return false; });
  }

  // 다시 열 때: 내용을 돌려주고 시각을 새로 고친다.
  function get(id) {
    return tx('readwrite', function (s) {
      var req = s.get(id);
      req.onsuccess = function () {
        if (req.result) { req.result.at = Date.now(); s.put(req.result); }
      };
      return req;
    }).then(function (r) {
      if (!r || !r.blob) return null;
      return r.blob.arrayBuffer().then(function (buf) { return { name: r.name, bytes: new Uint8Array(buf) }; });
    });
  }

  function remove(id) { return tx('readwrite', function (s) { s.delete(id); }).catch(function () {}); }
  function clear() { return tx('readwrite', function (s) { s.clear(); }).catch(function () {}); }

  window.HanRecent = { list: list, add: add, get: get, remove: remove, clear: clear };
})();
