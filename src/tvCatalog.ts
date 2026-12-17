import { buildTvCatalog, type TvCatalog, type TvSource } from "./tvModel";
import additional from "../shared/tv/additional-streams.json";
import checks from "../shared/tv/checked-signals.json";
export const tvSourceRevision = Math.max(0, ...additional.map(s => Date.parse(s.checkedAt) || 0), Date.parse(checks.checkedAt) || 0);
const API = "https://iptv-org.github.io/api/";
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mugen-tv", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("data");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function readTvData<T>(key: string): Promise<T | undefined> {
  const db = await database();
  try { return await new Promise((resolve, reject) => {
    const tx = db.transaction("data"), req = tx.objectStore("data").get(key);
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }); } finally { db.close(); }
}
export async function writeTvData(key: "catalog" | "sources", value: TvCatalog | TvSource[]) {
  const db = await database();
  try { await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("data", "readwrite");
    tx.objectStore("data").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }); } finally { db.close(); }
}
export async function fetchTvText(url: string, signal: AbortSignal, maxBytes: number) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`Server returned ${response.status}. Try another source or refresh later.`);
  if (Number(response.headers.get("content-length")) > maxBytes) throw new Error("TV source is too large.");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("This browser cannot download the TV directory.");
  const decoder = new TextDecoder(); let text = "", bytes = 0;
  try { while (true) {
    const { done, value } = await reader.read(); if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) throw new Error("TV source is too large.");
    text += decoder.decode(value, { stream: true });
  } return text + decoder.decode(); }
  finally { await reader.cancel().catch(() => {}); }
}
export async function downloadTvCatalog(signal: AbortSignal) {
  const keys = ["channels", "feeds", "streams", "countries", "languages", "categories", "blocklist"];
  const entries = await Promise.all(keys.map(async key => [key, JSON.parse(await fetchTvText(`${API}${key}.json`, signal, 12 * 1024 * 1024))]));
  const data = Object.fromEntries(entries);
  data.streams = [...data.streams, ...additional];
  data.checks = [...checks.signals, ...additional.map(s => ({ url: s.url, checkedAt: s.checkedAt, cors: s.browserCors }))];
  return buildTvCatalog(data);
}
