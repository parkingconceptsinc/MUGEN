import { useEffect, useRef, useState } from "react";
import { Maximize, PictureInPicture2, Radio, RefreshCw, X } from "lucide-react";
import type Hls from "hls.js";
import { nextTvSignal, preferredTvSignal, recentTvCheck, type TvChannel } from "../tvModel";

export function TvPlayer({ channel, preferredLanguage, onClose, onPlaying }: { channel: TvChannel; preferredLanguage: string; onClose: () => void; onPlaying: () => void }) {
  const video = useRef<HTMLVideoElement>(null), hlsRef = useRef<Hls | null>(null), frame = useRef<HTMLDivElement>(null);
  const [stream, setStream] = useState(() => preferredTvSignal(channel, preferredLanguage)), [retry, setRetry] = useState(0), [status, setStatus] = useState("Connecting…");
  const [error, setError] = useState(""), [playing, setPlaying] = useState(false), [muted, setMuted] = useState(true);
  const [levels, setLevels] = useState<Array<{ index: number; name: string }>>([]), [quality, setQuality] = useState(-1);
  const [toolError, setToolError] = useState("");
  const [theatre, setTheatre] = useState(false), [expanded, setExpanded] = useState(false);
  const [automatic, setAutomatic] = useState(true), [notice, setNotice] = useState("");
  const automaticRef = useRef(automatic); automaticRef.current = automatic;
  const attempted = useRef(new Set<number>());
  const playingCallback = useRef(onPlaying); playingCallback.current = onPlaying;
  const url = channel.streams[stream]?.url;
  useEffect(() => {
    const el = video.current; if (!el || !url) return;
    let cancelled = false, engine: Hls | undefined, recovery = 0;
    attempted.current.add(stream);
    setError(""); setToolError(""); setStatus("Connecting…"); setLevels([]); setQuality(-1); setPlaying(false);
    const fail = () => { if (!cancelled) {
      if (automaticRef.current && attempted.current.size < 3) {
        const next = nextTvSignal(channel, stream, attempted.current, preferredLanguage);
        if (next >= 0) { cancelled = true; engine?.stopLoad(); setNotice(`Signal ${stream + 1} did not respond. Trying signal ${next + 1} in the same language…`); setStream(next); return; }
      }
      setError("This signal is unavailable here. Try another signal, Retry, or the broadcaster’s official site. Region limits, CORS or an offline source may prevent playback."); setStatus("Unavailable"); setPlaying(false);
    } };
    const play = () => el.play().catch(err => { if (!cancelled) { if (err?.name === "NotAllowedError") setStatus("Press Play in the video controls to start."); else fail(); } });
    const timeout = window.setTimeout(fail, 30_000);
    const ready = () => { clearTimeout(timeout); if (!cancelled) { setError(""); setNotice(""); setStatus("Live"); setPlaying(true); playingCallback.current(); } };
    const pause = () => { if (!cancelled) { setPlaying(false); setStatus("Paused"); } };
    const wait = () => { if (!cancelled) setStatus("Buffering…"); };
    el.addEventListener("playing", ready); el.addEventListener("pause", pause); el.addEventListener("waiting", wait); el.addEventListener("error", fail);
    async function connect() {
      if (el!.canPlayType("application/vnd.apple.mpegurl") || /\.(mp4|webm|ogv)(?:$|\?)/i.test(url!)) { el!.src = url!; await play(); return; }
      const { default: HlsEngine } = await import("hls.js");
      if (cancelled) return;
      if (!HlsEngine.isSupported()) { setError("This browser cannot play this HLS stream. Open the broadcaster’s site or try another browser."); return; }
      engine = new HlsEngine({ maxBufferLength: 25, backBufferLength: 20, capLevelToPlayerSize: true }); hlsRef.current = engine;
      engine.on(HlsEngine.Events.MANIFEST_PARSED, (_, data) => {
        if (cancelled) return;
        setLevels(data.levels.map((l, index) => ({ index, name: l.height ? `${l.height}p` : `${Math.round(l.bitrate / 1000)} kbps` }))); void play();
      });
      engine.on(HlsEngine.Events.ERROR, (_, data) => {
        if (cancelled || !data.fatal) return;
        if (String(data.details).startsWith("manifest")) { engine?.stopLoad(); fail(); return; }
        if (recovery++ < 2) {
          if (data.type === HlsEngine.ErrorTypes.NETWORK_ERROR) { setStatus("Reconnecting…"); engine?.startLoad(); return; }
          if (data.type === HlsEngine.ErrorTypes.MEDIA_ERROR) { engine?.recoverMediaError(); return; }
        }
        engine?.stopLoad(); fail();
      });
      engine.loadSource(url!); engine.attachMedia(el!);
    }
    void connect().catch(fail);
    return () => {
      cancelled = true; clearTimeout(timeout);
      el.removeEventListener("playing", ready); el.removeEventListener("pause", pause); el.removeEventListener("waiting", wait); el.removeEventListener("error", fail);
      engine?.destroy(); hlsRef.current = null; el.pause(); el.removeAttribute("src"); el.load();
    };
  }, [url, retry]);
  useEffect(() => {
    if (!playing) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [playing]);
  useEffect(() => {
    const changed = () => setExpanded(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  useEffect(() => {
    if (!theatre) return;
    const previous = document.activeElement as HTMLElement | null;
    video.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setTheatre(false); }
      if (event.key === "Tab") {
        const nodes = Array.from(frame.current?.querySelectorAll<HTMLElement>("video, button") ?? []);
        if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes[nodes.length - 1]?.focus(); }
        else if (!event.shiftKey && document.activeElement === nodes[nodes.length - 1]) { event.preventDefault(); nodes[0]?.focus(); }
      }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); if (previous?.isConnected) previous.focus(); };
  }, [theatre]);
  async function fullscreen() {
    if (theatre) { setTheatre(false); return; }
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (frame.current?.requestFullscreen) await frame.current.requestFullscreen();
      else if ((video.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen) (video.current as HTMLVideoElement & { webkitEnterFullscreen: () => void }).webkitEnterFullscreen();
      else setTheatre(true);
    } catch { setTheatre(true); }
  }
  async function pip() { try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.current?.requestPictureInPicture(); } catch { setToolError("Picture in picture is unavailable for this signal or browser."); } }
  return <div className="tvPlayer" aria-label={`Watching ${channel.name}`}>
    <div className="tvNow"><div><span className="tvLive"><Radio size={14} /> LIVE TV</span><h2>{channel.name}</h2></div><button className="iconBtn" onClick={onClose} aria-label="Close TV player"><X /></button></div>
    <div className={`tvVideo${theatre ? " tvTheatre" : ""}`} ref={frame}><video ref={video} tabIndex={0} controls playsInline muted={muted} onVolumeChange={() => setMuted(video.current?.muted ?? true)} aria-label={`${channel.name} live stream`} />{(theatre || expanded) && <button className="iconBtn tvExitFullscreen" aria-label="Exit TV fullscreen" onClick={() => void fullscreen()}><X size={20} /></button>}</div>
    <div className="tvPlaybackTools">
      <span role="status">{status}</span>
      <button className="btn" onClick={() => { const el = video.current; const time = hlsRef.current?.liveSyncPosition ?? (el?.seekable.length ? el.seekable.end(el.seekable.length - 1) - 1 : undefined); if (el && time != null && Number.isFinite(time)) el.currentTime = time; }}>Go live</button>
      <button className="btn" onClick={() => { attempted.current.clear(); setNotice(""); setRetry(n => n + 1); }}><RefreshCw size={14} /> Retry</button>
      <button className="iconBtn" onClick={fullscreen} aria-label="TV fullscreen"><Maximize size={19} /></button>
      {document.pictureInPictureEnabled && <button className="iconBtn" onClick={pip} aria-label="TV picture in picture"><PictureInPicture2 size={19} /></button>}
    </div>
    <div className="tvSignalControls">
      <label>Signal<select aria-label="TV signal" value={stream} onChange={e => { attempted.current.clear(); setNotice(""); setStream(Number(e.target.value)); }}>{channel.streams.map((s, i) => <option value={i} key={s.url}>{i + 1} · {s.name || channel.name} · {s.quality}{recentTvCheck(s.checkedAt) ? " · Sample checked" : ""}{s.labels.length ? ` · ${s.labels.join(", ")}` : ""}</option>)}</select></label>
      {!!levels.length && <label>Quality<select aria-label="TV quality" value={quality} onChange={e => { const value = Number(e.target.value); setQuality(value); if (hlsRef.current) { hlsRef.current.autoLevelCapping = -1; hlsRef.current.currentLevel = value; } }}><option value={-1}>Auto</option>{levels.map(l => <option key={l.index} value={l.index}>{l.name}</option>)}</select></label>}
      {channel.website && <a className="btn" href={channel.website} target="_blank" rel="noopener noreferrer">Official site ↗</a>}
    </div>
    <label className="tvAutoFallback"><input type="checkbox" checked={automatic} onChange={e => setAutomatic(e.target.checked)} /> Automatically try up to 3 signals in the same language</label>
    {notice && <p className="tvAttribution" role="status">{notice}</p>}
    {muted && <button className="btn" onClick={() => { if (video.current) video.current.muted = false; setMuted(false); }}>Turn sound on</button>}
    {(error || toolError) && <p className="tvMessage" role="alert">{error || toolError}</p>}
  </div>;
}
