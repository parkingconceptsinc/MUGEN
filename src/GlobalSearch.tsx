import { useDeferredValue, useMemo, useState } from "react";
import { ArrowUpRight, BookOpen, Clapperboard, Headphones, ListMusic, Search, X } from "lucide-react";
import { Art } from "./components";
import { usePlayer } from "./context";
import { createSearchIndex, destinations, normalizeSearch, searchLibrary, type SearchEntry } from "./discovery";
import { useDialogFocus } from "./dialog";

export function GlobalSearch({ onClose }: { onClose: () => void }) {
  const p = usePlayer();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const deferred = useDeferredValue(query);
  const panel = useDialogFocus(onClose);
  const index = useMemo(() => createSearchIndex(p.tracks, p.comics, p.playlists), [p.tracks, p.comics, p.playlists]);
  const result = useMemo(() => searchLibrary(index, deferred, category), [index, deferred, category]);
  const sections = destinations.filter(d => category === "All" && (!query.trim() || normalizeSearch(`${d.label} ${d.detail}`).includes(normalizeSearch(query))));
  function open(entry: SearchEntry) {
    onClose();
    if (entry.category === "Books" || entry.category === "Comics") p.actions.openComic(entry.id);
    else if (entry.category === "Playlists") p.actions.navigate({ view: "playlist", id: entry.id });
    else p.actions.resumeTrack(entry.id);
  }
  return <div className="commandBackdrop" onClick={onClose}>
    <div ref={panel} className="commandPanel" role="dialog" aria-modal="true" aria-labelledby="command-title" tabIndex={-1} onClick={e => e.stopPropagation()}>
      <div className="commandHeading"><span id="command-title">Find your next favorite</span><button className="iconBtn" onClick={onClose} aria-label="Close search"><X size={20} /></button></div>
      <label className="commandInput"><Search size={22} /><input data-autofocus aria-label="Search your entire library" placeholder="Songs, films, authors, playlists…" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === "ArrowDown") { e.preventDefault(); panel.current?.querySelector<HTMLButtonElement>(".commandResult")?.focus(); } }} />
        {query && <button className="iconBtn" aria-label="Clear search" onClick={() => setQuery("")}><X size={17} /></button>}</label>
      <div className="commandFilters" aria-label="Search categories">{["All", "Music", "Videos", "Books", "Comics", "Playlists"].map(c => <button className={"chip" + (category === c ? " on" : "")} aria-pressed={category === c} key={c} onClick={() => setCategory(c)}>{c}</button>)}</div>
      <div className="commandResults" aria-busy={deferred !== query} onKeyDown={e => {
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
        const rows = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>(".commandResult") ?? []);
        if (!rows.length) return;
        const at = rows.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
        e.preventDefault(); rows[next].focus(); rows[next].scrollIntoView({ block: "nearest" });
      }}>
        {!!sections.length && <p className="commandLabel">{query.trim() ? "Places" : "Jump to"}</p>}
        {sections.map(d => <button className="commandResult commandPlace" key={d.screen} onClick={() => { onClose(); p.actions.goTo(d.screen); }}><Search size={17} /><span><b>{d.label}</b><small>{d.detail}</small></span><ArrowUpRight size={17} /></button>)}
        {!!result.total && <p className="commandLabel">{result.total} {result.total === 1 ? "match" : "matches"}{result.total > result.items.length ? ` · showing the first ${result.items.length}` : ""}</p>}
        {result.items.map(entry => <button className="commandResult" key={`${entry.category}-${entry.id}`} onClick={() => open(entry)}>
          <Art src={entry.cover} seed={entry.title} icon={entry.category === "Music" ? Headphones : entry.category === "Videos" ? Clapperboard : entry.category === "Playlists" ? ListMusic : BookOpen} />
          <span><b>{entry.title}</b><small>{entry.category} · {entry.detail}</small></span><ArrowUpRight size={17} />
        </button>)}
        {query.trim() && !result.total && !sections.length && <div className="commandEmpty"><Search size={28} /><h3>No matches yet</h3><p>Try a title, artist, author, folder or another category.</p></div>}
        {!query.trim() && <p className="commandHint">Search across {index.length.toLocaleString()} items on this device. Your files stay local.</p>}
      </div>
      <footer className="commandFooter"><span>↑ ↓ to explore · Enter to open</span><span>Esc to close</span></footer>
    </div>
  </div>;
}
