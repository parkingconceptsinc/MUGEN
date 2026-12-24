// AVPlay preparation is asynchronous. Every callback belongs to one opening;
// leaving the player must invalidate it before releasing the native decoder.
import { describePlaybackError } from "./media.js";
import { readTracks, cleanSubtitleText } from "./tracks.js";

// `source` may be one location or a list tried in order: a file that fails to
// open or prepare from one location is retried from the next before reporting.
// hooks.onReady() runs once per opening after AVPlay has prepared and started;
// hooks.onSubtitle(text, durationMs) delivers subtitle lines the page must draw.
export function createPlaybackController(avplay, onChange, hooks = {}) {
  let generation = 0;
  let status = "idle";
  let tracks = { audio: [], text: [] };
  let subtitleOn = false;
  let intendedPlaying = true;
  const publish = (next, message) => {
    status = next;
    onChange({ status, message });
  };
  function release() {
    generation++;
    tracks = { audio: [], text: [] };
    if (subtitleOn && hooks.onSubtitle) hooks.onSubtitle("", 0);
    subtitleOn = false;
    if (avplay) {
      try { avplay.stop(); } catch {}
      try { avplay.close(); } catch {}
    }
    status = "idle";
  }
  function open(source, rect, resumeAtMs = 0) {
    const sources = (Array.isArray(source) ? source : [source]).filter(Boolean);
    attempt(sources, 0, rect, resumeAtMs);
  }
  function attempt(sources, index, rect, resumeAtMs) {
    release();
    intendedPlaying = index ? intendedPlaying : true;
    const path = sources[index];
    const opening = generation;
    const current = () => opening === generation;
    let started = false;
    const fail = (error) => {
      if (!current()) return;
      if (!started && index + 1 < sources.length) { attempt(sources, index + 1, rect, resumeAtMs); return; }
      release();
      publish("error", describePlaybackError(error));
    };
    if (!avplay) {
      publish("unavailable", "USB playback is available on Samsung TV. Browser preview has no AVPlay decoder.");
      return;
    }
    publish("loading", "Opening media…");
    try {
      avplay.open(path);
      avplay.setListener({
        onstreamcompleted() {
          if (!current()) return;
          release();
          publish("ended", "Playback complete. Choose Play to replay, or Back to library.");
        },
        onerror: fail,
        onsubtitlechange(duration, text, type) {
          if (!current() || !subtitleOn || !hooks.onSubtitle) return;
          // Type "1" is a bitmap subtitle (DVB/PGS); only text can be drawn here.
          if (String(type) === "1") return;
          hooks.onSubtitle(cleanSubtitleText(text), Number(duration) || 0);
        },
      });
      avplay.setDisplayRect(rect.x, rect.y, rect.width, rect.height);
      avplay.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX");
      avplay.prepareAsync(() => {
        if (!current()) return;
        try {
          // A pause key during preparation records intent without calling AVPlay
          // in an invalid state. READY can be played later by an explicit action.
          if (intendedPlaying) avplay.play();
          started = true;
          try { tracks = readTracks(typeof avplay.getTotalTrackInfo === "function" ? avplay.getTotalTrackInfo() : []); }
          catch { tracks = { audio: [], text: [] }; }
          try {
            const playing = typeof avplay.getCurrentStreamInfo === "function" ? avplay.getCurrentStreamInfo() : [];
            const audio = (playing || []).find((track) => track && track.type === "AUDIO");
            tracks.currentAudio = audio ? Number(audio.index) : (tracks.audio[0] ? tracks.audio[0].index : -1);
          } catch { tracks.currentAudio = tracks.audio[0] ? tracks.audio[0].index : -1; }
          publish(intendedPlaying ? "playing" : "ready", intendedPlaying ? "Playback started." : "Ready. Choose Play to start.");
          if (hooks.onReady && current()) hooks.onReady();
          // Resume only after AVPlay preparation, and never seek blindly into the final seconds.
          // A delayed callback from a previous opening has no effect.
          if (Number.isFinite(resumeAtMs) && resumeAtMs >= 1000 && typeof avplay.seekTo === "function") {
            const duration = Number(typeof avplay.getDuration === "function" ? avplay.getDuration() : 0);
            const resume = Math.floor(resumeAtMs);
            if (Number.isFinite(duration) && duration > 0 && resume >= 1000 && resume < duration - 3000) {
              avplay.seekTo(resume,
                () => { if (current()) onChange({ status, message: "Resumed previous position." }); },
                () => { if (current()) publish(status, "Playback started. Automatic resume is unavailable for this file."); });
            }
          }
        } catch (error) { fail(error); }
      }, fail);
    } catch (error) { fail(error); }
  }
  function setPlaying(value) {
    intendedPlaying = value;
    if (status === "loading") return;
    if (!avplay) return;
    try {
      if (value && (status === "paused" || status === "ready")) {
        avplay.play();
        publish("playing", "Playback resumed.");
      } else if (!value && status === "playing") {
        avplay.pause();
        publish("paused", "Playback paused.");
      }
    } catch (error) {
      publish(status, "Playback control failed: " + String(error && error.message || error));
    }
  }
  // AVPlay supports seeking only after the decoder has reached READY.
  // A stale async seek callback must never mutate a subsequent playback session.
  function getTimeline() {
    if (!avplay || !["ready", "playing", "paused"].includes(status)) return { position: 0, duration: 0 };
    try {
      const duration = Number(avplay.getDuration());
      const position = Number(avplay.getCurrentTime());
      return { position: Number.isFinite(position) ? Math.max(0, position) : 0,
        duration: Number.isFinite(duration) ? Math.max(0, duration) : 0 };
    } catch { return { position: 0, duration: 0 }; }
  }
  function seekBy(deltaMs) {
    if (!avplay || !["ready", "playing", "paused"].includes(status) || !Number.isFinite(deltaMs)) return false;
    const opening = generation;
    const timeline = getTimeline();
    const next = Math.max(0, Math.min(timeline.duration || Number.MAX_SAFE_INTEGER, timeline.position + deltaMs));
    try {
      avplay.seekTo(Math.round(next), () => { if (opening === generation) onChange({ status, message: "Seek complete." }); },
        error => { if (opening === generation) publish(status, "Seek failed: " + String(error && error.message || error)); });
      return true;
    } catch (error) {
      if (opening === generation) publish(status, "Seek failed: " + String(error && error.message || error));
      return false;
    }
  }
  // AVPlay switches audio only while playing; subtitles while playing or paused.
  function selectAudio(track) {
    if (!avplay || !track || typeof avplay.setSelectTrack !== "function") return "Audio tracks cannot be changed on this TV.";
    if (status !== "playing") return "Resume playback to change the audio language.";
    try { avplay.setSelectTrack("AUDIO", track.index); tracks.currentAudio = track.index; return ""; }
    catch (error) { return "This TV could not switch the audio track: " + String(error && error.message || error); }
  }
  function selectSubtitle(option) {
    if (!avplay) return "Subtitles are available on Samsung TV.";
    if (["playing", "paused"].indexOf(status) < 0) return "Start playback to change subtitles.";
    try {
      if (!option || option.kind === "off") {
        subtitleOn = false;
        if (typeof avplay.setSilentSubtitle === "function") avplay.setSilentSubtitle(true);
        if (hooks.onSubtitle) hooks.onSubtitle("", 0);
        return "";
      }
      if (option.kind === "external") {
        if (!option.path || typeof avplay.setExternalSubtitlePath !== "function") return "This TV cannot open external subtitle files.";
        avplay.setExternalSubtitlePath(option.path);
      } else {
        avplay.setSelectTrack("TEXT", option.index);
      }
      if (typeof avplay.setSilentSubtitle === "function") avplay.setSilentSubtitle(false);
      if (hooks.onSubtitle) hooks.onSubtitle("", 0);
      subtitleOn = true;
      return "";
    } catch (error) {
      return "This TV could not show these subtitles: " + String(error && error.message || error);
    }
  }
  return { open, close: release, getTracks: () => tracks, selectAudio, selectSubtitle, setPlaying, seekBy, getTimeline, getStatus: () => status,
    toggle: () => setPlaying(status === "loading" ? !intendedPlaying : status !== "playing") };
}
