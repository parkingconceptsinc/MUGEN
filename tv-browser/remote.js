import { nextFocus } from "../tizen/src/focus.js";

const KEY_NAMES = { ArrowLeft: "LEFT", Left: "LEFT", ArrowRight: "RIGHT", Right: "RIGHT", ArrowUp: "UP", Up: "UP", ArrowDown: "DOWN", Down: "DOWN" };
const KEY_CODES = { 37: "LEFT", 38: "UP", 39: "RIGHT", 40: "DOWN" };
export function directionForKey(event) {
  return KEY_NAMES[event.key] || KEY_CODES[event.keyCode] || null;
}

const CONTROLS = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex], [role="button"], [role="switch"]';
function visible(el) {
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  if (el.disabled || el.getAttribute("aria-disabled") === "true" || el.tabIndex < 0) return false;
  const rect = el.getBoundingClientRect();
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
}
function controlScope(doc) {
  const dialogs = Array.from(doc.querySelectorAll('[aria-modal="true"]')).filter(el => {
    const r = el.getBoundingClientRect();
    return !el.closest("[hidden], [aria-hidden=true]") && r.width > 0 && r.height > 0;
  });
  return dialogs.length ? dialogs[dialogs.length - 1] : doc;
}
function focusControl(el) {
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch { el.focus(); }
  try { el.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch { el.scrollIntoView(false); }
}
export function installTvRemote(doc) {
  const listener = event => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
    const direction = directionForKey(event);
    if (!direction) return; // Enter/OK keeps the browser's native activation.
    const active = doc.activeElement;
    // Preserve editing and native media controls. Range inputs can move to another
    // control with up/down while left/right changes their value.
    if (active && active.closest) {
      if (active.closest("textarea, select, [contenteditable=true], video, audio")) return;
      if (active.tagName === "INPUT") {
        const type = active.type;
        if (type === "range" && (direction === "LEFT" || direction === "RIGHT")) return;
        if (!["range", "checkbox", "radio", "button", "file", "submit"].includes(type)) return;
      }
    }
    const controls = Array.from(controlScope(doc).querySelectorAll(CONTROLS)).filter(visible);
    if (!controls.length) return;
    const index = controls.indexOf(active);
    event.preventDefault();
    event.stopPropagation(); // Arrow keys are navigation, not the desktop player's seek/volume shortcuts.
    if (index < 0) {
      focusControl(controls.find(el => el.matches('[aria-current=page]')) || controls[0]);
      return;
    }
    const next = nextFocus(controls.map(el => el.getBoundingClientRect()), index, direction);
    if (next !== index) focusControl(controls[next]);
  };
  doc.addEventListener("keydown", listener, true);
  return () => doc.removeEventListener("keydown", listener, true);
}
