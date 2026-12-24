// Audio-language and subtitle tracks for AVPlay.
// AVPlay reports tracks through getTotalTrackInfo() with JSON in `extra_info`,
// switches them with setSelectTrack(), and delivers subtitle text through the
// onsubtitlechange listener: the application has to draw subtitles itself.

const LANGUAGES = {
  spa: "Español", es: "Español", esl: "Español", eng: "English", en: "English", fra: "Français", fre: "Français", fr: "Français",
  deu: "Deutsch", ger: "Deutsch", de: "Deutsch", ita: "Italiano", it: "Italiano", por: "Português", pt: "Português",
  jpn: "日本語", ja: "日本語", kor: "한국어", ko: "한국어", zho: "中文", chi: "中文", zh: "中文", rus: "Русский", ru: "Русский",
  cat: "Català", ca: "Català", eus: "Euskara", baq: "Euskara", glg: "Galego", gl: "Galego", nld: "Nederlands", dut: "Nederlands",
  ara: "العربية", ar: "العربية", hin: "हिन्दी", pol: "Polski", tur: "Türkçe", swe: "Svenska", nor: "Norsk", dan: "Dansk", fin: "Suomi",
};

export const SUBTITLE_EXTENSIONS = ["srt", "smi", "sami", "sub", "ass", "ssa", "vtt", "ttml", "txt"];
const SUBTITLE = new RegExp("\\.(" + SUBTITLE_EXTENSIONS.join("|") + ")$", "i");

function parseExtra(value) {
  if (!value) return {};
  if (typeof value === "object") return value;
  try { return JSON.parse(value) || {}; } catch { return {}; }
}

export function languageName(code) {
  const value = String(code || "").trim();
  if (!value || /^(und|unknown|none|null|n\/a)$/i.test(value)) return "";
  return LANGUAGES[value.toLowerCase()] || value.toUpperCase();
}

function channelLabel(channels) {
  const count = Number(channels);
  if (count === 6) return "5.1";
  if (count === 8) return "7.1";
  if (count === 2) return "Stereo";
  if (count === 1) return "Mono";
  return "";
}

// Turn getTotalTrackInfo() into labelled audio and embedded subtitle choices.
export function readTracks(list) {
  const audio = [], text = [];
  (Array.isArray(list) ? list : []).forEach((track) => {
    if (!track) return;
    const info = parseExtra(track.extra_info);
    const index = Number(track.index);
    if (!Number.isFinite(index)) return;
    if (track.type === "AUDIO") {
      const language = info.language || info.lang || "";
      const name = languageName(language) || "Audio " + (audio.length + 1);
      const details = [channelLabel(info.channels), String(info.fourCC || "").trim().toUpperCase()].filter(Boolean).join(" ");
      audio.push({ kind: "audio", index, language: String(language).toLowerCase(), label: details ? name + " (" + details + ")" : name });
    } else if (track.type === "TEXT") {
      const language = info.track_lang || info.language || "";
      text.push({ kind: "embedded", index, language: String(language).toLowerCase(), label: languageName(language) || "Subtitles " + (text.length + 1) });
    }
  });
  return { audio, text };
}

// Sidecar subtitles: "Movie.srt", "Movie.es.srt" or "Movie.spa.forced.srt" next to "Movie.mkv".
export function matchSubtitles(videoName, files) {
  const base = String(videoName || "").replace(/\.[^.]+$/, "").toLowerCase();
  if (!base) return [];
  return (files || []).filter((file) => file && !String(file.name).startsWith(".") && SUBTITLE.test(file.name)).filter((file) => {
    const stem = String(file.name).replace(/\.[^.]+$/, "").toLowerCase();
    return stem === base || stem.indexOf(base + ".") === 0;
  }).map((file) => {
    const stem = String(file.name).replace(/\.[^.]+$/, "");
    const tags = stem.slice(base.length).split(".").filter(Boolean);
    const language = tags.find((tag) => languageName(tag) && LANGUAGES[tag.toLowerCase()]) || "";
    return { name: file.name, path: file.path, language: language.toLowerCase(), forced: tags.some((tag) => /^forced$/i.test(tag)) };
  });
}

// setExternalSubtitlePath accepts only absolute local paths, not file:// URIs or virtual paths.
export function localSubtitlePath(subtitle, filesystem) {
  if (!subtitle || !subtitle.path) return "";
  let path = String(subtitle.path);
  if (!/^(file:|\/)/.test(path) && filesystem && typeof filesystem.toURI === "function") {
    try { path = filesystem.toURI(path); } catch {}
  }
  if (/^file:\/\//i.test(path)) {
    path = path.replace(/^file:\/\//i, "");
    try { path = decodeURI(path); } catch {}
  }
  return path.charAt(0) === "/" ? path : "";
}

// Subtitle text can carry SRT/SAMI markup; show it as plain lines.
export function cleanSubtitleText(text) {
  return String(text || "").replace(/<br\s*\/?>/gi, "\n").replace(/\{\\[^}]*\}/g, "").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\\N/g, "\n").trim();
}

// Remember the viewer's languages so the next file opens with the same choice.
export function createTrackPreferences(storage, key = "mugen.tv.tracks.v1") {
  let value = {};
  try { value = JSON.parse(storage.getItem(key) || "{}") || {}; } catch { value = {}; }
  const save = () => { try { storage.setItem(key, JSON.stringify(value)); } catch {} };
  return {
    get audioLanguage() { return typeof value.audio === "string" ? value.audio : ""; },
    get subtitles() { return value.subtitles && typeof value.subtitles === "object" ? value.subtitles : null; },
    setAudio(language) { value.audio = language || ""; save(); },
    setSubtitles(choice) { value.subtitles = choice ? { on: !!choice.on, language: choice.language || "" } : null; save(); },
  };
}

// Pick the starting subtitle option: the saved language when present, an
// external subtitle file next to the video, otherwise off.
export function initialSubtitle(options, preference) {
  const choices = options.filter((option) => option.kind !== "off");
  if (preference && preference.on === false) return options[0];
  if (preference && preference.on && preference.language) {
    const match = choices.find((option) => option.language === preference.language);
    if (match) return match;
  }
  const external = choices.find((option) => option.kind === "external" && !option.forced) || choices.find((option) => option.kind === "external");
  if (external) return external;
  if (preference && preference.on && choices.length) return choices[0];
  return options[0];
}
