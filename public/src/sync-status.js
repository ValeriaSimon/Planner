// A small corner dot showing whether this device's edits have reached the
// server. Sync used to fail silently (offline, permission errors, the empty
// patch bug), so there was no way to tell a working sync from a dead one.
//
// Green and quiet when everything is delivered; amber while a write is in
// flight; red, with a short label, when changes are saved only on this device.

// Pure: what the dot should show, given the facts. Unit-tested.
export function deriveSyncState({ signedIn, online, inFlight, owed, listenError }) {
  if (!signedIn) return "connecting";
  if (!online && (owed > 0 || inFlight > 0)) return "error";
  if (listenError) return "error";
  if (inFlight > 0) return "syncing";
  if (owed > 0) return "error"; // owed, nothing in flight: the last attempt failed
  return "synced";
}

const LOOK = {
  connecting: { dot: "#9ca3af", label: "", title: "Connecting…" },
  synced: { dot: "#22c55e", label: "", title: "All changes synced" },
  syncing: { dot: "#f59e0b", label: "", title: "Syncing…" },
  error: { dot: "#ef4444", label: "Not synced — will retry", title: "Changes are saved on this device and will sync when possible" },
};

let pill = null;

function ensure() {
  if (pill || typeof document === "undefined" || !document.body) return pill;
  if (document.getElementById("household-signin-form")) return null; // sign-in page: nothing to sync
  pill = document.createElement("div");
  pill.setAttribute("role", "status");
  pill.setAttribute("aria-live", "polite");
  pill.style.cssText =
    "position:fixed;bottom:8px;right:8px;z-index:9999;display:flex;align-items:center;gap:6px;" +
    "padding:3px 6px;border-radius:9999px;font:12px/1.4 system-ui,sans-serif;" +
    "background:rgba(28,35,23,.85);color:#D9CBB3;pointer-events:none";
  pill.innerHTML =
    '<span data-dot style="width:10px;height:10px;border-radius:9999px;display:inline-block"></span>' +
    '<span data-label style="display:none;padding-right:4px"></span>';
  document.body.appendChild(pill);
  return pill;
}

export function reportSync(state) {
  const look = LOOK[state];
  const p = look && ensure();
  if (!p) return;
  p.title = look.title;
  p.querySelector("[data-dot]").style.background = look.dot;
  const label = p.querySelector("[data-label]");
  label.textContent = look.label || look.title;
  label.style.display = look.label ? "" : "none";
  // keep screen readers informed even when the label is hidden
  p.setAttribute("aria-label", look.title);
}
