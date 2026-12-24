// File extensions Samsung TVs list for USB playback (2019–2025 TV media
// specifications). The TV's own decoder still decides per codec; extensions
// only decide what the library shows.
export const VIDEO_EXTENSIONS = ["mp4", "m4v", "mkv", "mov", "webm", "avi", "divx", "asf", "wmv", "3gp", "3g2",
  "flv", "mpg", "mpeg", "mpe", "m2v", "vob", "vro", "ts", "tp", "trp", "m2ts", "mts", "svi", "rmvb", "ogv"];
export const AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "flac", "wav", "ogg", "oga", "opus", "wma", "ape",
  "aif", "aiff", "ac3", "eac3", "mpa", "mka", "amr", "mid", "midi"];

const VIDEO = new RegExp("\\.(" + VIDEO_EXTENSIONS.join("|") + ")$", "i");
const MEDIA = new RegExp("\\.(" + VIDEO_EXTENSIONS.concat(AUDIO_EXTENSIONS).join("|") + ")$", "i");

export function isVideo(name) {
  return VIDEO.test(String(name || ""));
}

// macOS and Windows leave hidden companions such as "._movie.mp4" on USB drives.
// They share the media extension but are not playable, so they are never listed.
export function isMedia(name) {
  const value = String(name || "");
  return !value.startsWith(".") && MEDIA.test(value);
}

// AVPlay needs a real file location. The Tizen filesystem API reports virtual
// paths such as "removable_sda1/Movies/a.mp4"; the file URI comes first and the
// stored path stays as a fallback for firmware that accepts it.
export function playbackSources(item, filesystem) {
  const sources = [];
  const add = (value) => { if (value && sources.indexOf(value) < 0) sources.push(value); };
  if (!item) return sources;
  add(item.uri);
  const path = String(item.path || "");
  if (path && !/^(file:|\/)/.test(path) && filesystem && typeof filesystem.toURI === "function") {
    try { add(filesystem.toURI(path)); } catch {}
  }
  add(path);
  return sources;
}

// AVPlay reports errors as event names; translate the common ones for viewers.
export function describePlaybackError(error) {
  const text = String(error && (error.name || error.message) || error || "");
  if (/NOT_SUPPORTED|UNSUPPORTED|CODEC/i.test(text)) return "This TV cannot play this file: its format or codec is not supported by the TV decoder.";
  if (/INVALID_URI|NOT_FOUND|NO_SUCH|INVALID_VALUES/i.test(text)) return "The file could not be found. Check that the USB drive is still connected, then scan again.";
  if (/CONNECTION|STORAGE|FAILED_TO_OPEN|IO/i.test(text)) return "The TV could not read the file from the USB drive. Reconnect it and try again.";
  return "Playback failed. Check the USB connection and this TV's supported formats." + (text ? " (" + text + ")" : "");
}
