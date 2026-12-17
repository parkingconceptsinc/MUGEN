import type { Comic, ComicProgress, Playlist, Screen, Track } from "./types";

export const normalizeSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
export type SearchEntry = { id: string; title: string; detail: string; category: "Music" | "Videos" | "Books" | "Comics" | "Playlists"; cover?: string; search: string };
export function createSearchIndex(tracks: Track[], comics: Comic[], playlists: Playlist[]): SearchEntry[] {
  return [
    ...tracks.map(t => ({ id: t.id, title: t.title, detail: [t.artist, t.album, t.folder].filter(Boolean).join(" · ") || t.name,
      category: t.kind === "video" ? "Videos" as const : "Music" as const, cover: t.cover,
      search: normalizeSearch([t.title, t.artist, t.album, t.genre, t.name, t.path].join(" ")) })),
    ...comics.map(c => ({ id: c.id, title: c.title, detail: [c.author, c.format.toUpperCase(), c.folder].filter(Boolean).join(" · "),
      category: c.shelf === "books" ? "Books" as const : "Comics" as const, cover: c.cover,
      search: normalizeSearch([c.title, c.author, c.name, c.path].join(" ")) })),
    ...playlists.map(p => ({ id: p.id, title: p.name, detail: `${p.trackIds.length} tracks`, category: "Playlists" as const, search: normalizeSearch(p.name) })),
  ];
}
export function searchLibrary(index: SearchEntry[], query: string, category = "All", limit = 60) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return { items: [] as SearchEntry[], total: 0 };
  const hits = index.filter(entry => (category === "All" || category === entry.category) && terms.every(term => entry.search.includes(term)));
  hits.sort((a, b) => {
    const rank = (entry: SearchEntry) => normalizeSearch(entry.title) === normalizeSearch(query) ? 0 : normalizeSearch(entry.title).startsWith(terms[0]) ? 1 : 2;
    return rank(a) - rank(b) || a.title.localeCompare(b.title, undefined, { numeric: true });
  });
  return { items: hits.slice(0, limit), total: hits.length };
}
export function readingFraction(progress?: ComicProgress) {
  return progress && Number.isFinite(progress.page) && Number.isFinite(progress.pages) && progress.pages > 1
    ? Math.max(0, Math.min(1, progress.page / (progress.pages - 1))) : 0;
}
export function readingState(progress?: ComicProgress): "unread" | "reading" | "finished" {
  if (!progress || !Number.isFinite(progress.page) || !Number.isFinite(progress.pages) || progress.pages < 1 || progress.page < 0) return "unread";
  if (progress.page >= progress.pages - 1) return "finished";
  return progress.page > 0 ? "reading" : "unread";
}
export function resumableVideos(tracks: Track[], positions: Record<string, number>, lastPlayed: Record<string, number>) {
  return tracks.filter(t => t.kind === "video" && Number.isFinite(positions[t.id]) && positions[t.id] > 5
    && (!t.duration || positions[t.id] < t.duration - 5))
    .sort((a, b) => (lastPlayed[b.id] ?? 0) - (lastPlayed[a.id] ?? 0) || b.addedAt - a.addedAt).slice(0, 8);
}
export const destinations: Array<{ screen: Screen; label: string; detail: string }> = [
  { screen: "home", label: "Home", detail: "Continue and discover" },
  { screen: "library", label: "Music", detail: "Songs, artists and albums" },
  { screen: "videos", label: "Videos", detail: "Your local cinema" },
  { screen: "tv", label: "World TV", detail: "Free live channels, public broadcasters and services without sign-in" },
  { screen: "books", label: "Books", detail: "Pick up your next chapter" },
  { screen: "comics", label: "Comics", detail: "Stories in every frame" },
  { screen: "photos", label: "Photos", detail: "Albums and moments" },
  { screen: "queue", label: "Queue", detail: "Up next" },
  { screen: "studio", label: "Studio", detail: "Edit and export local video" },
  { screen: "eq", label: "Audio Lab", detail: "Equalizer, voice tuning and synth" },
  { screen: "settings", label: "Settings", detail: "Playback, storage and app" },
];
