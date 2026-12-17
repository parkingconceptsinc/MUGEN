import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Globe2, Heart, Play, Radio, RefreshCw, Upload } from "lucide-react";
import { ScreenHeader } from "../components";
import { usePlayer } from "../context";
import { usePref } from "../prefs";
import { downloadTvCatalog, fetchTvText, readTvData, tvSourceRevision, writeTvData } from "../tvCatalog";
import { filterTv, parseM3u, recentTvCheck, sortTvChannels, tvCountryFlag, tvUrl, type TvCatalog, type TvChannel, type TvSource } from "../tvModel";
import { tvServices } from "../tvServices";
import { TvPlayer } from "./TvPlayer";
import "../tv.css";

export function Television() {
  const p = usePlayer();
  const [catalog, setCatalog] = useState<TvCatalog>(), [sources, setSources] = useState<TvSource[]>([]);
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [importing, setImporting] = useState(false), [error, setError] = useState("");
  const [query, setQuery] = useState(""), [country, setCountry] = useState(""), [language, setLanguage] = useState(""), [category, setCategory] = useState("");
  const [view, setView] = useState("channels"), [onlyFavorites, setOnlyFavorites] = useState(false), [page, setPage] = useState(0);
  const [layout, setLayout] = usePref("tvLayout", "grid"), [sort, setSort] = usePref("tvSort", "featured");
  const [onlyChecked, setOnlyChecked] = useState(false);
  const [selected, setSelected] = useState<TvChannel>(), [playlistUrl, setPlaylistUrl] = useState("");
  const [selectedLanguage, setSelectedLanguage] = useState("");
  const [favorites, setFavorites] = usePref<string[]>("tvFavorites", []), [recent, setRecent] = usePref<string[]>("tvRecent", []);
  const [pins, setPins] = usePref<string[]>("tvServicePins", []);
  const request = useRef<AbortController | null>(null), importRequest = useRef<AbortController | null>(null), fileInput = useRef<HTMLInputElement>(null), playerAnchor = useRef<HTMLDivElement>(null);
  const sourceRef = useRef(sources); sourceRef.current = sources;
  async function refresh(signal: AbortSignal) {
    setBusy(true); setError("");
    try {
      const next = await downloadTvCatalog(signal); if (signal.aborted) return;
      // A failed refresh never overwrites the previous complete snapshot.
      try { await writeTvData("catalog", next); }
      catch { if (!signal.aborted) setError("Directory loaded for this session, but could not be saved. Check available browser storage."); }
      if (!signal.aborted) setCatalog(next);
    } catch (err) { if (!signal.aborted) setError(err instanceof Error ? err.message : "Could not load TV. Check your connection and retry."); }
    finally { if (!signal.aborted) setBusy(false); }
  }
  useEffect(() => {
    const controller = new AbortController(); request.current = controller;
    void (async () => {
      let saved: TvCatalog | undefined;
      try {
        const [cache, savedSources] = await Promise.all([readTvData<TvCatalog>("catalog"), readTvData<TvSource[]>("sources")]);
        if (controller.signal.aborted) return;
        saved = cache?.schema === 2 ? cache : undefined; setCatalog(saved); setSources(savedSources ?? []);
      } catch { if (!controller.signal.aborted) setError("TV storage is unavailable. Check browser storage permissions."); }
      if (!controller.signal.aborted) { setReady(true); if (navigator.onLine && (!saved || saved.updatedAt < tvSourceRevision || Date.now() - saved.updatedAt > 24 * 3600_000)) await refresh(controller.signal); }
    })();
    return () => { controller.abort(); importRequest.current?.abort(); };
  }, []);
  useEffect(() => { if (p.playing) setSelected(undefined); }, [p.playing]);
  const channels = useMemo(() => [...(catalog?.channels ?? []), ...sources.flatMap(s => s.channels)], [catalog, sources]);
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => {
    const found = filterTv(channels, deferredQuery, country, language, category, onlyFavorites ? favoriteSet : undefined, catalog).filter(c => !onlyChecked || c.streams.some(s => recentTvCheck(s.checkedAt)));
    return sortTvChannels(found, sort, favoriteSet, recent, deferredQuery, catalog?.countries);
  }, [channels, deferredQuery, country, language, category, onlyFavorites, favoriteSet, recent, sort, catalog, onlyChecked]);
  useEffect(() => setPage(0), [deferredQuery, country, language, category, onlyFavorites, sort, onlyChecked]);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(results.length / 60) - 1));
  const options = useMemo(() => ({
    countries: [...new Set(channels.map(c => c.country).filter(Boolean))].map(code => [code, catalog?.countries[code] || code]).sort((a, b) => a[1].localeCompare(b[1])),
    languages: [...new Set(channels.flatMap(c => c.languages))].map(code => [code, catalog?.languages[code] || code]).sort((a, b) => a[1].localeCompare(b[1])),
    categories: [...new Set(channels.flatMap(c => c.categories))].map(code => [code, catalog?.categories[code] || code]).sort((a, b) => a[1].localeCompare(b[1])),
  }), [channels, catalog]);
  function watch(c: TvChannel) {
    if (p.playing) p.actions.togglePlay();
    const browserLanguage = ({ en: "eng", es: "spa", fr: "fra", de: "deu", pt: "por", ar: "ara", ja: "jpn" } as Record<string, string>)[navigator.language.split("-")[0]] || "";
    setSelectedLanguage(language || browserLanguage); setSelected(c); setRecent(prev => [c.id, ...prev.filter(id => id !== c.id)].slice(0, 30));
    playerAnchor.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function importPlaylist(file?: File) {
    if (importing) return;
    if (sourceRef.current.length >= 20) { setError("You can save up to 20 playlists. Remove a playlist before adding another."); return; }
    const url = file ? undefined : tvUrl(playlistUrl.trim());
    if (!file && !url) { setError("Enter a valid HTTPS playlist URL."); return; }
    if (file && file.size > 2 * 1024 * 1024) { setError("Playlist is larger than 2 MB."); return; }
    const controller = new AbortController(); importRequest.current = controller;
    setImporting(true); setError("");
    try {
      const text = file ? await file.text() : await fetchTvText(url!, controller.signal, 2 * 1024 * 1024);
      if (controller.signal.aborted) return;
      const id = crypto.randomUUID(), imported = parseM3u(text, id, url);
      const next = [...sourceRef.current, { id, name: file?.name || new URL(url!).hostname, channels: imported }];
      await writeTvData("sources", next);
      if (!controller.signal.aborted) { setSources(next); setPlaylistUrl(""); setView("channels"); setCountry(""); setLanguage(""); setCategory(""); setQuery(""); setOnlyFavorites(false); setOnlyChecked(false); }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof TypeError ? "The playlist server does not allow browser access. Download the M3U and use Import file instead." : err instanceof Error ? err.message : "Playlist import failed.");
    } finally { if (!controller.signal.aborted) setImporting(false); }
  }
  async function removeSource(source: TvSource) {
    if (importing) return;
    setImporting(true); setError("");
    try {
      const next = sourceRef.current.filter(s => s.id !== source.id); await writeTvData("sources", next); setSources(next);
      if (selected?.source === source.id) setSelected(undefined);
      const ids = new Set(source.channels.map(c => c.id)); setFavorites(prev => prev.filter(id => !ids.has(id))); setRecent(prev => prev.filter(id => !ids.has(id)));
    } catch { setError("Could not remove the playlist. Your saved sources have been kept."); }
    finally { setImporting(false); }
  }
  const services = [...tvServices].filter(s => `${s.name} ${s.region} ${s.kind}`.toLocaleLowerCase().includes(deferredQuery.toLocaleLowerCase())).sort((a, b) => Number(pins.includes(b.name)) - Number(pins.includes(a.name)));
  return <section className="screen tvScreen" aria-label="Television">
    <ScreenHeader title="World TV" subtitle="Open signals. A world of perspectives."><Globe2 size={23} /></ScreenHeader>
    <div className="tvHero"><span className="tvLive"><Radio size={15} /> FREE / NO MUGEN ACCOUNT</span><h2>A window to the world.</h2><p>Public broadcasters, live news and free digital channels. Watch compatible signals here or visit a service’s official player.</p><div><b>{channels.length.toLocaleString()}</b> channels · <b>{options.countries.length}</b> countries · <b>{tvServices.length}</b> official services</div><small>Live TV needs an internet connection. Availability varies by region and broadcaster.</small></div>
    <div ref={playerAnchor} className="tvPlayerAnchor">{selected && <TvPlayer key={`${selected.id}/${selectedLanguage}`} channel={selected} preferredLanguage={selectedLanguage} onClose={() => setSelected(undefined)} onPlaying={() => { if (p.playing) p.actions.togglePlay(); }} />}</div>
    <div className="tvTabs" role="group" aria-label="TV sections">{[["channels", "Live channels"], ["services", "Free services"], ["sources", "My playlists"]].map(([id, label]) => <button key={id} className={view === id ? "btn primary" : "btn"} aria-pressed={view === id} onClick={() => { setView(id); setQuery(""); }}>{label}</button>)}</div>
    {error && <p className="tvMessage" role="alert">{error}</p>}
    {view !== "sources" && <label className="tvSearch"><span className="srOnly">Search TV</span><input type="search" aria-label="Search TV" value={query} onChange={e => setQuery(e.target.value)} placeholder={view === "channels" ? "Search channels, countries or categories…" : "Search free services…"} /></label>}
    {view === "channels" && <>
      <div className="tvFilters">{([["Country", country, setCountry, options.countries], ["Language", language, setLanguage, options.languages], ["Category", category, setCategory, options.categories]] as const).map(([name, value, set, choices]) => <label key={name}>{name}<select aria-label={`TV ${name.toLowerCase()}`} value={value} onChange={e => set(e.target.value)}><option value="">All {name === "Country" ? "countries" : name === "Category" ? "categories" : "languages"}</option>{choices.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>)}
        <button className={onlyFavorites ? "btn primary" : "btn"} aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites(v => !v)}><Heart size={16} /> Favorites</button>
      </div>
      <div className="tvResults"><span role="status">{!ready ? "Restoring TV…" : busy ? "Refreshing worldwide directory…" : `${results.length.toLocaleString()} channels`}</span><button className="btn" disabled={busy || !ready} onClick={() => { request.current?.abort(); const controller = new AbortController(); request.current = controller; void refresh(controller.signal); }}><RefreshCw size={15} /> Refresh directory</button></div>
      {catalog && <p className="tvAttribution">Directory updated {new Date(catalog.updatedAt).toLocaleString()} · <a href="https://github.com/iptv-org/iptv" target="_blank" rel="noopener noreferrer">iptv-org ↗</a> + checked additions from <a href="https://github.com/Free-TV/IPTV" target="_blank" rel="noopener noreferrer">Free-TV ↗</a>. Recent checks expire after 72 hours; availability can still vary by region.</p>}
      <button className={onlyChecked ? "btn primary" : "btn"} aria-pressed={onlyChecked} onClick={() => setOnlyChecked(v => !v)}>Recently checked</button>
      {!busy && ready && !results.length && <div className="emptyState">{channels.length ? "No channels match these filters." : "Refresh the directory when online, visit Free services, or import an M3U playlist."}<button className="btn" onClick={() => { setQuery(""); setCountry(""); setLanguage(""); setCategory(""); setOnlyFavorites(false); setOnlyChecked(false); }}>Clear filters</button></div>}
      <div className="tvListTools"><label>Sort<select aria-label="TV sort" value={sort} onChange={e => setSort(e.target.value)}><option value="featured">Favorites first</option><option value="name">A–Z</option><option value="country">Country</option></select></label><label>View<select aria-label="TV layout" value={layout} onChange={e => setLayout(e.target.value)}><option value="grid">Grid</option><option value="list">List</option></select></label><button className={category === "public" ? "btn primary" : "btn"} aria-pressed={category === "public"} onClick={() => setCategory(category === "public" ? "" : "public")}>Public broadcasters</button></div>
      <div className={`tvGrid${layout === "list" ? " tvCompactList" : ""}`}>{results.slice(currentPage * 60, currentPage * 60 + 60).map(c => <article className={selected?.id === c.id ? "tvCard active" : "tvCard"} key={c.id}>
        <button className="tvChannelPlay" onClick={() => watch(c)} aria-label={`Watch ${c.name}`}><span className="tvMonogram">{c.name.slice(0, 2).toUpperCase()}<Play size={16} /></span><b>{c.name}</b><small>{tvCountryFlag(c.country)} {catalog?.countries[c.country] || c.country || "My playlist"} · {c.categories.map(cat => catalog?.categories[cat] || cat).join(", ") || "General"}</small><small>{c.languages.map(l => catalog?.languages[l] || l).join(" · ") || "Language unspecified"}</small><span className="tvQualityTags">{[...new Set(c.streams.map(s => s.quality))].slice(0, 3).map(q => <em key={q}>{q}</em>)}</span></button>
        <div className="tvCardFoot"><span>{c.streams.length} {c.streams.length === 1 ? "signal" : "signals"}{c.streams.some(s => s.labels.includes("Geo-blocked")) ? " · Regional" : ""}</span>{c.website && <a href={c.website} target="_blank" rel="noopener noreferrer" aria-label={`Official site: ${c.name}`}>Site ↗</a>}<button className="iconBtn" aria-label={`Favorite ${c.name}`} aria-pressed={favoriteSet.has(c.id)} onClick={() => setFavorites(prev => favoriteSet.has(c.id) ? prev.filter(id => id !== c.id) : [...prev, c.id])}><Heart size={17} fill={favoriteSet.has(c.id) ? "currentColor" : "none"} /></button></div>
      </article>)}</div>
      {results.length > 60 && <div className="tvPagination"><button className="btn" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous page</button><span>{currentPage * 60 + 1}–{Math.min(results.length, (currentPage + 1) * 60)} of {results.length.toLocaleString()}</span><button className="btn" disabled={(currentPage + 1) * 60 >= results.length} onClick={() => setPage(currentPage + 1)}>Next 60 channels</button></div>}
    </>}
    {view === "services" && <><p className="tvAttribution">Free viewing without mandatory sign-in for the linked offering. These open the provider’s official site, where regional rules, ads and optional account features apply. Some individual programs may require age verification or have separate access conditions.</p><div className="tvServiceGrid">{services.map(s => <article className="tvService" key={s.name}><span className="tvServiceType">{s.kind}</span><button className="iconBtn tvPin" aria-label={`Pin ${s.name}`} aria-pressed={pins.includes(s.name)} onClick={() => setPins(prev => prev.includes(s.name) ? prev.filter(n => n !== s.name) : [...prev, s.name])}><Heart size={16} fill={pins.includes(s.name) ? "currentColor" : "none"} /></button><h3>{s.name}</h3><p>{s.region}</p><a className="btn" href={s.url} target="_blank" rel="noopener noreferrer">Open official player <ExternalLink size={15} /></a></article>)}</div>{!services.length && <p role="status">No services match this search.</p>}</>}
    {view === "sources" && <div className="tvSources"><h3>Your channel playlists</h3><p>Add an extended M3U file or a public HTTPS playlist. Sources stay on this device. Up to 20 playlists, 5,000 channels each, 2 MB per file.</p><div className="tvImport"><input aria-label="M3U playlist URL" type="url" placeholder="https://example.org/channels.m3u" value={playlistUrl} onChange={e => setPlaylistUrl(e.target.value)} /><button className="btn primary" disabled={importing || !ready || !playlistUrl.trim()} onClick={() => void importPlaylist()}>Add URL</button><button className="btn" disabled={importing || !ready} onClick={() => fileInput.current?.click()}><Upload size={16} /> Import file</button><input hidden ref={fileInput} type="file" accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void importPlaylist(file); }} /></div><small>Playlist URLs must allow browser access (CORS). If they do not, import the downloaded file instead. Channels requiring a login, DRM or special headers cannot play here.</small>{importing && <p role="status">Saving playlist…</p>}{sources.map(s => <div className="tvSource" key={s.id}><span><b>{s.name}</b><small>{s.channels.length} channels</small></span><button className="btn" disabled={importing} onClick={() => void removeSource(s)}>Remove playlist</button></div>)}</div>}
  </section>;
}
