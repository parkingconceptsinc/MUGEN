import { isMedia, isVideo } from "./media.js";
import { matchSubtitles, SUBTITLE_EXTENSIONS } from "./tracks.js";

const SUBTITLE = new RegExp("\\.(" + SUBTITLE_EXTENSIONS.join("|") + ")$", "i");

function fileLocation(entry) {
  try { return (entry.toURI && entry.toURI()) || entry.fullPath || entry.path || ""; }
  catch { return entry.fullPath || entry.path || ""; }
}

// Continue past an unreadable child, but never report a truncated scan as complete.
export async function collectUsbMedia(root, storageLabel, {
  maxFiles = 15000, maxDepth = 64, shouldContinue = () => true, onProgress = () => {},
} = {}) {
  const stack = [{ entry: root, depth: 0 }];
  const visited = new Set();
  const items = [];
  // Subtitle files found beside each video while its folder was listed.
  const sidecars = new Map();
  let unreadable = 0, limited = false, checked = 0;
  while (stack.length && shouldContinue()) {
    if (items.length >= maxFiles) { limited = true; break; }
    const { entry, depth } = stack.pop();
    let path;
    try { path = entry.fullPath || (entry.toURI && entry.toURI()) || entry.path; }
    catch { unreadable++; continue; }
    if (!path || visited.has(path)) continue;
    visited.add(path);
    if (entry.isDirectory) {
      if (depth > maxDepth) { limited = true; continue; }
      if (depth && String(entry.name).startsWith(".")) continue;
      try {
        const children = await new Promise((resolve, reject) => entry.listFiles(resolve, reject));
        const subtitles = children.filter((child) => child && !child.isDirectory && SUBTITLE.test(child.name))
          .map((child) => ({ name: child.name, path: fileLocation(child) }));
        if (subtitles.length) {
          children.forEach((child) => {
            if (!child || child.isDirectory || !isVideo(child.name)) return;
            const matched = matchSubtitles(child.name, subtitles);
            if (matched.length) sidecars.set(child, matched);
          });
        }
        for (let i = children.length - 1; i >= 0; i--) stack.push({ entry: children[i], depth: depth + 1 });
      } catch { unreadable++; }
    } else if (isMedia(entry.name)) {
      const item = { id: storageLabel + ":" + path, path, name: entry.name, storageLabel, video: isVideo(entry.name) };
      try {
        const uri = entry.toURI && entry.toURI();
        if (uri && uri !== path) item.uri = uri;
      } catch {}
      if (sidecars.has(entry)) item.subtitles = sidecars.get(entry);
      items.push(item);
    }
    if (++checked % 50 === 0) {
      onProgress(items.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  onProgress(items.length);
  return { items, unreadable, limited, cancelled: !shouldContinue() };
}
