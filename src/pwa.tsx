import { useSyncExternalStore } from "react";
import { CloudOff, Download, RefreshCw, ShieldCheck, Wifi } from "lucide-react";
import { usePlayer } from "./context";

type Status = { online: boolean; ready: boolean; waiting: boolean; checking: boolean; applying: boolean; error: string; supported: boolean };
let state: Status = { online: navigator.onLine, ready: false, waiting: false, checking: false, applying: false, error: "", supported: "serviceWorker" in navigator };
const listeners = new Set<() => void>();
let registration: ServiceWorkerRegistration | undefined;
let started = false;
let reloadRequested = false;
let lastCheck = 0;
const emit = (patch: Partial<Status>) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function askReady() {
  if (!navigator.serviceWorker.controller) return;
  const channel = new MessageChannel();
  const timer = window.setTimeout(() => channel.port1.close(), 5000);
  channel.port1.onmessage = event => { window.clearTimeout(timer); emit({ ready: event.data?.offlineReady === true }); channel.port1.close(); };
  navigator.serviceWorker.controller.postMessage({ type: "STATUS" }, [channel.port2]);
}
export async function checkForUpdate() {
  if (!registration || state.checking) return;
  emit({ checking: true, error: "" }); lastCheck = Date.now();
  try { await registration.update(); emit({ waiting: !!registration.waiting }); askReady(); }
  catch { emit({ error: "Couldn't check for updates. Your local library is still available." }); }
  finally { emit({ checking: false }); }
}
export function startPwa() {
  if (started) return; started = true;
  window.addEventListener("online", () => { emit({ online: true }); if (registration) void checkForUpdate(); });
  window.addEventListener("offline", () => emit({ online: false }));
  if (!state.supported || !import.meta.env.PROD) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Other windows can activate updates; only the requesting window reloads.
    if (reloadRequested) { reloadRequested = false; window.location.reload(); }
    else { emit({ waiting: false }); askReady(); }
  });
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: "none" }).then(reg => {
    registration = reg;
    emit({ waiting: !!reg.waiting }); askReady();
    reg.addEventListener("updatefound", () => {
      const worker = reg.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed") { emit({ waiting: !!reg.waiting }); askReady(); }
        if (worker.state === "redundant") emit({ error: "Update download did not complete. The previous version is still available." });
      });
    });
    void checkForUpdate();
  }).catch(() => emit({ error: "Offline setup couldn't finish. Reconnect and reload to try again." }));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastCheck > 60_000) void checkForUpdate(); });
}
function applyUpdate() {
  if (!registration?.waiting || state.applying) return;
  // Creative workspaces already guard navigation while recording, rendering
  // or holding unsaved exports. Honor those guards before activating a worker.
  if (!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))) {
    emit({ error: "Save or discard your pending Studio / Audio Lab work before updating." }); return;
  }
  window.dispatchEvent(new Event("pagehide"));
  reloadRequested = true; emit({ applying: true, error: "" });
  registration.waiting.postMessage({ type: "SKIP_WAITING" });
  window.setTimeout(() => { if (reloadRequested) { reloadRequested = false; emit({ applying: false, error: "The update is taking longer than expected. Try again in a moment." }); } }, 15_000);
}
export function usePwaStatus() { return useSyncExternalStore(subscribe, () => state); }
export function PwaStatus({ compact = false }: { compact?: boolean }) {
  const status = usePwaStatus();
  const label = !status.online ? "Offline · local library available" : !status.supported ? "Offline install unavailable in this browser" : status.error && !status.ready ? "Offline setup needs attention" : status.ready ? "Ready for offline use" : import.meta.env.DEV ? "Development preview" : "Preparing offline access";
  const Icon = !status.online ? CloudOff : status.ready ? ShieldCheck : Wifi;
  return compact ? <span className="hubOffline"><Icon size={14} />{label}</span> : <div className="pwaStatus"><Icon size={20} /><span><b>{label}</b><small>Imported files stay on this device. Uncached conversion tools need a connection once.</small></span></div>;
}
export function PwaSettings() {
  const status = usePwaStatus(); const p = usePlayer();
  const busy = p.playing || !!p.importing || !!p.readerId;
  return <><PwaStatus /><div className="buttonRow">
    <button className="btn small" disabled={status.checking || !status.online || !status.supported || import.meta.env.DEV} onClick={() => void checkForUpdate()}><RefreshCw size={16} />{status.checking ? "Checking…" : "Check for updates"}</button>
    {status.waiting && <button className="btn primary small" disabled={busy || status.applying} onClick={applyUpdate}><Download size={16} />{status.applying ? "Updating…" : "Update & reload"}</button>}
  </div>{status.waiting && <p className="hint">A new version is ready. {busy ? "Pause playback, finish importing and close the reader to update." : "Install it when you're ready. Your library and saved progress stay here."}</p>}
  {status.error && <p className="hint" role="status">{status.error}</p>}</>;
}
export function UpdateNotice() {
  const status = usePwaStatus(); const p = usePlayer();
  if (!status.waiting || p.screen === "settings" || p.readerId || p.screen === "player") return null;
  return <button className="updateNotice" onClick={() => p.actions.goTo("settings")}><Download size={16} /><span>New version ready<small>Review update</small></span></button>;
}
