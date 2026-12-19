import { createHash } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, relative, sep } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const repo = resolve(import.meta.dirname);
const outDir = resolve(repo, "dist-tv-browser");
const release = JSON.parse(readFileSync(resolve(repo, "shared/release.json"), "utf8"));

function tvBrowserPackage(): Plugin {
  return {
    name: "mugen-tv-browser-package",
    apply: "build",
    closeBundle() {
      // Copy assets from the original PWA, but create an independent manifest and cache.
      copyFileSync(resolve(repo, "tv-browser/usb-check.html"), resolve(outDir, "usb-check.html"));
      const manifestPath = resolve(outDir, "manifest.webmanifest");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      manifest.id = "/mugen-tv-browser";
      manifest.name = "MUGEN TV";
      manifest.short_name = "MUGEN TV";
      manifest.start_url = "/";
      manifest.scope = "/";
      manifest.orientation = "landscape";
      for (const icon of manifest.icons) icon.src = icon.src.replace("/MUGEN/", "/");
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
      const swPath = resolve(outDir, "sw.js");
      const visit = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const path = resolve(directory, entry.name);
        return entry.isDirectory() ? visit(path) : [path];
      });
      const assets = visit(outDir).map(path => relative(outDir, path).split(sep).join("/"))
        .filter(path => path !== "sw.js" && path !== "index.html" && !path.startsWith(".vite/") && !path.includes("ffmpeg-core")).sort();
      const source = readFileSync(swPath, "utf8");
      if (!source.includes("const BUILD_ASSETS = [];")) throw new Error("Missing offline precache marker");
      if (!source.includes("navigation ? BASE : request")) throw new Error("Missing service worker page routing");
      const isolated = source.replaceAll("mugen-shell-", "mugen-tv-browser-shell-")
        .replace("navigation ? BASE : request", 'navigation && url.pathname !== BASE + "usb-check.html" ? BASE : request');
      const hash = createHash("sha256").update(isolated).update(readFileSync(resolve(outDir, "manifest.webmanifest")));
      for (const asset of ["index.html", ...assets]) hash.update(asset).update("\0").update(readFileSync(resolve(outDir, asset)));
      const cache = "mugen-tv-browser-shell-" + release.version + "-" + hash.digest("hex").slice(0, 12);
      writeFileSync(swPath, isolated.replace("const BUILD_ASSETS = [];", "const BUILD_ASSETS = " + JSON.stringify(assets) + ";")
        .replace("mugen-tv-browser-shell-dev", cache));
    },
  };
}
export default defineConfig({
  root: resolve(repo, "tv-browser"),
  // Deploy ONLY to a separate hostname. IndexedDB and localStorage are origin-scoped.
  base: "/",
  publicDir: resolve(repo, "public"),
  define: { __APP_VERSION__: JSON.stringify(release.version + "-tv-browser.1") },
  plugins: [react(), { name: "tv-browser-release", transformIndexHtml: html => html.replace("__MUGEN_VERSION__", release.version) }, tvBrowserPackage()],
  build: { outDir, emptyOutDir: true, manifest: true, target: "chrome69" },
  server: { port: 4175, strictPort: true },
  preview: { port: 4175, strictPort: true },
});
