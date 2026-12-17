import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { indexedDB, IDBObjectStore } from 'fake-indexeddb';
import { createServer } from 'vite';
let server, storage;
before(async () => {
  globalThis.indexedDB=indexedDB;
  server=await createServer({configFile:false,server:{middlewareMode:true}});
  storage=await server.ssrLoadModule('/src/tvCatalog.ts');
});
after(async () => { await server?.close(); });
test('TV storage keeps catalog and playlists separate and preserves the old snapshot after a failed transaction', async () => {
  const catalog={schema:2,channels:[{id:'original'}],updatedAt:123};
  await storage.writeTvData('catalog',catalog); await storage.writeTvData('sources',[{id:'playlist'}]);
  assert.deepEqual(await storage.readTvData('catalog'),catalog);
  const original=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function () { this.transaction.abort(); throw new DOMException('Quota exceeded','QuotaExceededError'); };
  try { await assert.rejects(storage.writeTvData('catalog',{...catalog,updatedAt:456})); }
  finally { IDBObjectStore.prototype.put=original; }
  assert.equal((await storage.readTvData('catalog')).updatedAt,123);
  assert.deepEqual(await storage.readTvData('sources'),[{id:'playlist'}]);
});
test('TV downloads omit credentials, respect cancellation and reject oversized responses even without a length header', async () => {
  const original=globalThis.fetch;
  try {
    globalThis.fetch=async (url, options) => { assert.equal(options.credentials,'omit'); assert.equal(options.referrerPolicy,'no-referrer'); return new Response('a'.repeat(100)); };
    await assert.rejects(storage.fetchTvText('https://tv.example/list',new AbortController().signal,20),/too large/);
    const controller=new AbortController(); controller.abort();
    globalThis.fetch=async (url, options) => { options.signal.throwIfAborted(); return new Response(''); };
    await assert.rejects(storage.fetchTvText('https://tv.example/list',controller.signal,100),{name:'AbortError'});
    globalThis.fetch=async () => new Response('error',{status:503});
    await assert.rejects(storage.fetchTvText('https://tv.example/list',new AbortController().signal,100),/503/);
  } finally { globalThis.fetch=original; }
});
