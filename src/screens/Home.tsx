import { useMemo } from "react";
import { ArrowUpRight, BookOpen, Clapperboard, FilePlus, FolderOpen, Headphones, Images, ListMusic, Play, Search, Shuffle, SlidersHorizontal, Tv } from "lucide-react";
import { Art, ScreenHeader } from "../components";
import { usePlayer } from "../context";
import { readingFraction, resumableVideos } from "../discovery";
import { formatTime } from "../util";
import { PwaStatus } from "../pwa";

export function Home() {
  const p = usePlayer();
  const { actions, tracks, comics, comicProgress, lastPlayed, videoProgress } = p;
  const audio = useMemo(() => tracks.filter(t => t.kind === "audio"), [tracks]);
  const videos = useMemo(() => tracks.filter(t => t.kind === "video"), [tracks]);
  const reading = useMemo(() => comics.filter(c => readingFraction(comicProgress[c.id]) > 0 && readingFraction(comicProgress[c.id]) < .99)
    .sort((a, b) => comicProgress[b.id].at - comicProgress[a.id].at).slice(0, 8), [comics, comicProgress]);
  const watching = useMemo(() => resumableVideos(tracks, videoProgress, lastPlayed), [tracks, videoProgress, lastPlayed]);
  const recent = useMemo(() => [...tracks].filter(t => t.kind === "audio" && lastPlayed[t.id])
    .sort((a, b) => lastPlayed[b.id] - lastPlayed[a.id]).slice(0, 6), [tracks, lastPlayed]);
  const added = useMemo(() => [...tracks.map(t => ({ ...t, media: true })), ...comics.map(c => ({ ...c, media: false }))]
    .sort((a, b) => b.addedAt - a.addedAt).slice(0, 8), [tracks, comics]);
  const hasMedia = tracks.length + comics.length > 0;
  return <section className="screen hubScreen" aria-label="Home">
    <ScreenHeader title="Home" subtitle="Your library. Your pace.">
      <button className="iconBtn" aria-label="Add files" onClick={actions.importFiles}><FilePlus size={20} /></button>
    </ScreenHeader>
    <div className="hubHero">
      <div className="hubHeroCopy">
        <span className="hubEyebrow">MUGEN / PERSONAL MEDIA</span>
        <h2>Everything you love.<br /><em>Right where you left it.</em></h2>
        <p>One space for the records on repeat, the films waiting for you, and the stories you can't put down.</p>
        <div className="hubHeroActions">
          <button className="btn primary" onClick={() => p.current ? actions.resumeTrack(p.current.id) : audio.length ? actions.playTracks(audio.map(t => t.id), undefined, { shuffle: true, source: "Your music" }) : actions.importFolder()}>
            {p.current ? <Play size={17} /> : audio.length ? <Shuffle size={17} /> : <FolderOpen size={17} />}
            {p.current ? "Continue playing" : audio.length ? "Shuffle your music" : "Add your first folder"}
          </button>
          <button className="btn" onClick={actions.openSearch}><Search size={17} /> Find something</button>
        </div>
        <PwaStatus compact />
      </div>
      <div className="hubComposition" aria-hidden="true">
        <div className="hubDisc"><div /></div>
        <div className="hubSleeve"><span>MUGEN</span><i /><small>PRESS PLAY. STAY A WHILE.</small></div>
        <span className="hubOrbit">SOUND · VISION · STORIES</span>
      </div>
    </div>
    <div className="hubCollections" aria-label="Your collections">
      {([
        ["library", "Music", audio.length, Headphones, "Listen"], ["videos", "Videos", videos.length, Clapperboard, "Watch"],
        ["books", "Books", comics.filter(c => c.shelf === "books").length, BookOpen, "Read"],
        ["comics", "Comics", comics.filter(c => c.shelf === "comics").length, BookOpen, "Explore"],
      ] as const).map(([screen, name, count, Icon, verb]) => <button key={screen} className="hubCollection" onClick={() => actions.goTo(screen)}>
        <Icon size={22} /><span><b>{name}</b><small>{count.toLocaleString()} {count === 1 ? "item" : "items"}</small></span><span className="hubCollectionVerb">{verb} <ArrowUpRight size={15} /></span>
      </button>)}
    </div>
    {!p.loaded ? <div className="emptyState" role="status">Restoring your library…</div> : !hasMedia ? <div className="hubWelcome">
      <div><h3>Your collection starts here.</h3><p>Add a folder once. MUGEN stores supported files on this device for your next visit.</p><small>Music, videos, EPUB, PDF, text books and comic archives.</small></div>
      <button className="btn" onClick={actions.importFiles}><FilePlus size={17} /> Choose files</button>
    </div> : null}
    {!!watching.length && <><HubTitle title="Continue watching" detail="Your next scene is waiting" onMore={() => actions.goTo("videos")} />
      <div className="hubMediaRow">{watching.map(t => <button className="hubMediaCard" key={t.id} onClick={() => actions.resumeTrack(t.id)}>
        <div className="hubLandscape"><Art src={t.cover} seed={t.title} icon={Clapperboard} /><span className="hubPlay"><Play size={22} fill="currentColor" /></span>
          <progress max={t.duration || Math.max(videoProgress[t.id] * 2, 1)} value={videoProgress[t.id]} aria-label={`${t.title} progress`} /></div>
        <b>{t.title}</b><small>Resume at {formatTime(videoProgress[t.id])}{t.duration ? ` · ${formatTime(Math.max(0, t.duration - videoProgress[t.id]))} left` : ""}</small>
      </button>)}</div></>}
    {!!reading.length && <><HubTitle title="Your next chapter" detail="Pick up where you stopped" onMore={() => actions.goTo("books")} />
      <div className="hubReadingRow">{reading.map(c => <button className="hubReadingCard" key={c.id} onClick={() => actions.openComic(c.id)}>
        <Art src={c.cover} seed={c.title} icon={BookOpen} /><span><small>{c.shelf === "books" ? "BOOK" : "COMIC"} / {Math.round(readingFraction(comicProgress[c.id]) * 100)}%</small><b>{c.title}</b><em>{c.author || "Continue reading"}</em><progress max={1} value={readingFraction(comicProgress[c.id])} aria-label={`${c.title} progress`} /></span>
      </button>)}</div></>}
    {!!recent.length && <><HubTitle title="Back in rotation" detail="The music you return to" onMore={() => actions.navigate({ view: "history" })} />
      <div className="hubRotation">{recent.map(t => <button key={t.id} onClick={() => { actions.playTracks(recent.map(r => r.id), t.id, { shuffle: false, source: "Back in rotation" }); actions.goTo("player"); }}>
        <Art src={t.cover} seed={t.album || t.title} /><span><b>{t.title}</b><small>{t.artist || t.album || "Your music"}</small></span><Play size={16} />
      </button>)}</div></>}
    {!!added.length && <><HubTitle title="Fresh on your shelves" detail="Recently added to your collection" />
      <div className="hubAdded">{added.map(item => <button key={`${item.media}-${item.id}`} onClick={() => item.media ? actions.resumeTrack(item.id) : actions.openComic(item.id)}>
        <Art src={item.cover} seed={item.title} icon={item.media ? Headphones : BookOpen} /><b>{item.title}</b><small>{item.media ? ("kind" in item && item.kind === "video" ? "Video" : "Music") : "format" in item ? item.format.toUpperCase() : "Book"}</small>
      </button>)}</div></>}
    <div className="hubQuickLinks">
      <button onClick={() => actions.goTo("tv")}><Tv size={20} /><span>World TV<small>Free live channels & public services</small></span><ArrowUpRight size={17} /></button>
      <button onClick={() => actions.goTo("photos")}><Images size={20} /><span>Photos<small>Your moments, together</small></span><ArrowUpRight size={17} /></button>
      <button onClick={() => actions.goTo("queue")}><ListMusic size={20} /><span>Up next<small>{p.queue.length} tracks in your queue</small></span><ArrowUpRight size={17} /></button>
      <button onClick={() => actions.goTo("studio")}><Clapperboard size={20} /><span>Studio<small>Edit your next film</small></span><ArrowUpRight size={17} /></button>
      <button onClick={() => actions.goTo("eq")}><SlidersHorizontal size={20} /><span>Audio Lab<small>EQ, voice tuning & synth</small></span><ArrowUpRight size={17} /></button>
    </div>
  </section>;
}
function HubTitle({ title, detail, onMore }: { title: string; detail: string; onMore?: () => void }) {
  return <div className="hubSectionTitle"><div><h3>{title}</h3><p>{detail}</p></div>{onMore && <button className="iconBtn" aria-label={`See all: ${title}`} onClick={onMore}><ArrowUpRight size={20} /></button>}</div>;
}
