export type TvStream = { url: string; quality: string; labels: string[]; name?: string; languages?: string[]; checkedAt?: number };
export type TvChannel = { id: string; name: string; country: string; languages: string[]; categories: string[]; website: string; streams: TvStream[]; source?: string };
export type TvCatalog = { schema: 2; channels: TvChannel[]; countries: Record<string, string>; languages: Record<string, string>; categories: Record<string, string>; updatedAt: number };
export type TvSource = { id: string; name: string; channels: TvChannel[] };
type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] => {
  if (!Array.isArray(value) || value.length > 100_000) throw new Error("Invalid TV directory response. Try refreshing later.");
  return value.filter((v): v is Row => !!v && typeof v === "object" && !Array.isArray(v));
};
const str = (v: unknown) => typeof v === "string" ? v.slice(0, 2048) : "";
const strings = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 80) : [];
export function tvUrl(value: unknown, base?: string) {
  if (typeof value !== "string" || value.length > 8192) return "";
  try {
    const url = new URL(value, base);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && local))) return "";
    return url.href;
  } catch { return ""; }
}
export function buildTvCatalog(data: Record<string, unknown>, now = Date.now()): TvCatalog {
  const blocked = new Set(rows(data.blocklist).map(r => str(r.channel)));
  const channels = new Map<string, TvChannel>();
  for (const r of rows(data.channels)) {
    const id = str(r.id), name = str(r.name);
    if (!id || !name || r.is_nsfw !== false || r.closed || blocked.has(id)) continue;
    channels.set(id, { id, name, country: str(r.country), categories: strings(r.categories), languages: [], website: tvUrl(r.website), streams: [] });
  }
  const feeds = new Map<string, { name: string; languages: string[] }>();
  for (const r of rows(data.feeds)) {
    const c = channels.get(str(r.channel));
    if (c) c.languages = [...new Set([...c.languages, ...strings(r.languages)])];
    feeds.set(`${str(r.channel)}/${str(r.id)}`, { name: str(r.name), languages: strings(r.languages) });
  }
  const checked = new Map<string, number>();
  for (const r of (data.checks ? rows(data.checks) : [])) {
    const at = Date.parse(str(r.checkedAt));
    if (r.cors !== false && Number.isFinite(at) && at <= now + 300_000 && now - at < 72 * 3600_000) checked.set(str(r.url), at);
  }
  for (const r of rows(data.streams)) {
    const c = channels.get(str(r.channel)), url = tvUrl(r.url);
    // Requests requiring custom credentials/headers cannot play in a normal browser.
    if (!c || !url || r.referrer || r.user_agent || c.streams.some(s => s.url === url) || c.streams.length >= 128) continue;
    const feed = feeds.get(`${c.id}/${str(r.feed)}`);
    c.streams.push({ url, quality: str(r.quality) || "Auto", labels: strings(r.labels), name: str(r.title) || feed?.name || c.name, languages: feed?.languages || c.languages, ...(checked.has(url) ? { checkedAt: checked.get(url) } : {}) });
  }
  const names = (key: string, id: string) => Object.fromEntries(rows(data[key]).map(r => [str(r[id]), str(r.name)]).filter(([a, b]) => a && b));
  const playable = [...channels.values()].filter(c => c.streams.length).sort((a, b) => a.name.localeCompare(b.name));
  for (const c of playable) c.languages = [...new Set(c.streams.flatMap(s => s.languages ?? []))];
  if (!playable.length) throw new Error("The directory returned no compatible channels. Your previous directory has been kept.");
  return { schema: 2, channels: playable, countries: names("countries", "code"), languages: names("languages", "code"), categories: names("categories", "id"), updatedAt: now };
}
export function preferredTvSignal(channel: TvChannel, language: string) {
  const matches = channel.streams.map((s, index) => ({ s, index })).filter(({ s }) => s.languages?.includes(language));
  const candidates = matches.length ? matches : channel.streams.map((s, index) => ({ s, index }));
  return candidates.find(({ s }) => recentTvCheck(s.checkedAt))?.index ?? candidates[0]?.index ?? 0;
}
export const recentTvCheck = (at?: number, now = Date.now()) => !!at && Number.isFinite(at) && at <= now + 300_000 && now - at < 72 * 3600_000;
export function nextTvSignal(channel: TvChannel, current: number, tried: Set<number>, language: string) {
  if (tried.size >= 3) return -1;
  // A fallback must not silently change the language the viewer selected.
  const selectedLanguages = channel.streams[current]?.languages ?? [];
  const wanted = language && selectedLanguages.includes(language) ? [language] : selectedLanguages;
  if (!wanted.length) return -1;
  const candidates = channel.streams.map((s, index) => ({ s, index })).filter(({ s, index }) => index !== current && !tried.has(index) && (!wanted.length || s.languages?.some(l => wanted.includes(l))));
  return candidates.find(({ s }) => recentTvCheck(s.checkedAt))?.index ?? candidates[0]?.index ?? -1;
}
export function parseM3u(text: string, sourceId: string, base?: string): TvChannel[] {
  if (new TextEncoder().encode(text).length > 2 * 1024 * 1024) throw new Error("Playlist is larger than 2 MB.");
  if (!text.trimStart().replace(/^\uFEFF/, "").startsWith("#EXTM3U")) throw new Error("Choose an extended M3U channel playlist.");
  if (/#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/.test(text)) throw new Error("This is a video stream, not a channel list. Add its URL inside an M3U playlist.");
  let info = "", restricted = false;
  const channels: TvChannel[] = [], seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) { info = line; restricted = false; continue; }
    if (line.startsWith("#EXTVLCOPT:") || line.startsWith("#KODIPROP:")) { restricted = true; continue; }
    if (!line || line.startsWith("#")) continue;
    const url = tvUrl(line, base);
    if (!info || !url || restricted || seen.has(url)) { info = ""; continue; }
    const attrs = Object.fromEntries([...info.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    // Ignore commas inside quoted attributes when finding the display name.
    let quoted = false, comma = -1;
    for (let i = 0; i < info.length; i++) { if (info[i] === '"') quoted = !quoted; if (info[i] === "," && !quoted) { comma = i; break; } }
    const name = (comma >= 0 ? info.slice(comma + 1).trim() : attrs["tvg-name"]) || `Channel ${channels.length + 1}`;
    channels.push({ id: `${sourceId}:${channels.length}`, name: name.slice(0, 200), country: (attrs["tvg-country"] || "").toUpperCase(), languages: [], categories: attrs["group-title"] ? [attrs["group-title"].slice(0, 100)] : [], website: "", source: sourceId, streams: [{ url, quality: "Auto", labels: [] }] });
    seen.add(url); info = "";
    if (channels.length >= 5000) break;
  }
  if (!channels.length) throw new Error("No compatible HTTPS channels found. Login-dependent links and custom request headers are unsupported.");
  return channels;
}
export function filterTv(channels: TvChannel[], query: string, country: string, language: string, category: string, favorites?: Set<string>, names?: Pick<TvCatalog, "countries" | "languages" | "categories">) {
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return channels.filter(c => (!country || c.country === country) && (!language || c.languages.includes(language)) && (!category || c.categories.includes(category))
    && (!favorites || favorites.has(c.id)) && terms.every(t => normalize(`${c.name} ${c.country} ${names?.countries[c.country] || ""} ${c.languages.map(l => names?.languages[l] || l).join(" ")} ${c.categories.map(cat => names?.categories[cat] || cat).join(" ")}`).includes(t)));
}
export function tvCountryFlag(code: string) {
  return /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map(c => c.charCodeAt(0) + 127397)) : "◎";
}
export function sortTvChannels(channels: TvChannel[], sort: string, favorites: Set<string>, recent: string[], query: string, countries: Record<string, string> = {}) {
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
  const text = normalize(query), order = new Map(recent.map((id, i) => [id, i]));
  const rank = (c: TvChannel) => !text ? 0 : normalize(c.name) === text ? 0 : normalize(c.name).startsWith(text) ? 1 : 2;
  return [...channels].sort((a, b) => rank(a) - rank(b)
    || (sort === "featured" ? Number(favorites.has(b.id)) - Number(favorites.has(a.id)) || (order.get(a.id) ?? 100) - (order.get(b.id) ?? 100) : 0)
    || (sort === "country" ? (countries[a.country] || a.country).localeCompare(countries[b.country] || b.country) : 0)
    || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
