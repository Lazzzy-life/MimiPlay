/* IndexedDB access layer. All media, subtitles and metadata stay on this device. */
(function (global) {
  'use strict';

  const DB_NAME = 'voiceshelf';
  const DB_VERSION = 1;
  const STORES = ['tracks', 'subs', 'subData', 'blobs', 'meta'];

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
    });
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        reject(new Error('当前环境不支持 IndexedDB，无法在本机保存数据。'));
        return;
      }
      const request = global.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('subs')) {
          const subs = db.createObjectStore('subs', { keyPath: 'id' });
          subs.createIndex('trackId', 'trackId', { unique: false });
        }
        if (!db.objectStoreNames.contains('subData')) db.createObjectStore('subData', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        const api = createApi(db);
        resolve(api);
      };
      request.onerror = () => reject(request.error || new Error('无法打开本机数据库'));
      request.onblocked = () => reject(new Error('另一个页面正在使用数据库，请关闭其他标签页后重试。'));
    });
  }

  function createApi(db) {
    function get(store, key) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    function getAll(store) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }

    function getAllByIndex(store, index, key) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).index(index).getAll(IDBKeyRange.only(key));
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }

    function put(store, value) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(value);
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('写入被中断'));
      });
    }

    function putMany(store, values) {
      return new Promise((resolve, reject) => {
        if (!values || !values.length) { resolve([]); return; }
        const tx = db.transaction(store, 'readwrite');
        const s = tx.objectStore(store);
        for (const value of values) s.put(value);
        tx.oncomplete = () => resolve(values);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('批量写入被中断'));
      });
    }

    function del(store, key) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('删除被中断'));
      });
    }

    function clear(store) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('清空被中断'));
      });
    }

    async function clearAll() {
      await Promise.all(STORES.map((s) => clear(s)));
    }

    return { db, get, getAll, getAllByIndex, put, putMany, del, clear, clearAll };
  }

  const api = { openDatabase, DB_NAME, DB_VERSION, STORES };
  global.VoiceShelfDB = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
