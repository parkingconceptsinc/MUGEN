import React from "react";
import { createRoot } from "react-dom/client";
import { Player } from "./Player";
import "./styles.css";
import "./next.css";
import { startPwa } from "./pwa";
import { AppRecovery } from "./AppRecovery";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppRecovery><Player /></AppRecovery>
  </React.StrictMode>
);

startPwa();
