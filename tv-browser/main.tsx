import React from "react";
import { createRoot } from "react-dom/client";
import { Player } from "../src/Player";
import { AppRecovery } from "../src/AppRecovery";
import "../src/styles.css";
import "../src/next.css";
import "./tv-browser.css";
import { startPwa } from "../src/pwa";
import { installTvRemote } from "./remote.js";

document.documentElement.dataset.tvBrowser = "on";
installTvRemote(document);
const fullscreen = document.getElementById("tv-fullscreen");
const target = document.documentElement;
if (fullscreen && target.requestFullscreen) {
  fullscreen.hidden = false;
  fullscreen.addEventListener("click", () => {
    const operation = document.fullscreenElement ? document.exitFullscreen() : target.requestFullscreen();
    void operation.catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement ? "Exit fullscreen" : "Fullscreen";
  });
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode><AppRecovery><Player /></AppRecovery></React.StrictMode>
);
startPwa();
