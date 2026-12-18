// localStorage keys, date/day-key builders, and a debounced save queue.
// Firebase push is not done here — storage.js only knows about localStorage;
// firebase-sync.js subscribes via onSave() to mirror writes to Firestore.

export const pad2 = (n) => String(n).padStart(2, "0");
export function ymd(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// Set while planner:baseDate is only this device's default ("today", filled in
// because nothing was stored yet) rather than a date someone chose. A device in
// that state must take the household's real planner date when it signs in, not
// push its own default over it.
export const BASE_DATE_AUTO_KEY = "planner:baseDateAuto";

// Base day anchor. End Day bumps this by one.
export function getBaseDate() {
  const s = localStorage.getItem("planner:baseDate");
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function setBaseDate(d) {
  const dd = new Date(d);
  dd.setHours(0, 0, 0, 0);
  localStorage.setItem("planner:baseDate", dd.toISOString());
  localStorage.removeItem(BASE_DATE_AUTO_KEY); // a deliberate choice, not a default
}
export function getPlannerDate(offset = 0) {
  let base = getBaseDate();
  if (!base) {
    base = new Date();
    setBaseDate(base);
    localStorage.setItem(BASE_DATE_AUTO_KEY, "1");
  }
  const d = new Date(base);
  d.setDate(d.getDate() + offset);
  return d;
}
// Whole calendar days from `from` to `to` (local dates; times of day ignored).
export function daysBetween(from, to) {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86400000);
}
// How many days the planner's "today" trails the real calendar date (<= 0 when
// it's current or ahead). End Day only advances one day at a time, so after a
// break this is the number of End Day clicks you'd otherwise need.
export function daysBehindToday(now = new Date()) {
  return daysBetween(getPlannerDate(0), now);
}
// What to do with the planner date another device published. The date only moves
// forward, so an older remote value is a stale write ("push" ours back up), except
// when ours is merely this device's default: then the household's date wins.
// Returns "adopt", "push" or "ignore".
export function planBaseDateSync({ localISO, remoteISO, localIsDefault = false }) {
  const r = new Date(remoteISO).getTime();
  if (!remoteISO || !Number.isFinite(r) || remoteISO === localISO) return "ignore";
  const l = localISO ? new Date(localISO).getTime() : NaN;
  if (!Number.isFinite(l) || localIsDefault) return "adopt";
  return r > l ? "adopt" : "push";
}
export function dayKey(offset = 0) {
  return `planner:${ymd(getPlannerDate(offset))}`;
}
export function dayKeyFromDateStr(ds) {
  return `planner:${ds}`;
}

export const GLOBAL_NOTES_KEY = "planner:notes";
export const GLOBAL_COUNTDOWN_KEY = "planner:countdown";
// (Still "drawer" under the hood: renaming the stored key or the synced doc would orphan saved data.)
export const BOX_KEY = "planner:drawer";
export const TEMPLATES_KEY = "planner:templates:v1";

export function bulletsKey(key, ds = null) {
  if (!key || key === "notes") return GLOBAL_NOTES_KEY;
  const base = ds ? dayKeyFromDateStr(ds) : dayKey();
  return `${base}:bullets:${key}`;
}

// Order-insensitive stand-in for JSON.stringify equality. Firestore's SDK does
// not preserve key insertion order when it returns doc.data(), so a plain
// JSON.stringify(a) !== JSON.stringify(b) reports "changed" for semantically
// identical objects whenever key order differs — which is every time data
// round-trips through Firestore.
export function stableStringify(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
  return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stableStringify(v[k])).join(",") + "}";
}

// key -> last known value (local or remote), so loadJSON reflects an in-flight
// save immediately instead of racing the debounce/localStorage round trip.
const cache = new Map();

export function loadJSON(key, fallback) {
  if (cache.has(key)) {
    try { return structuredClone(cache.get(key)); } catch { return cache.get(key); }
  }
  return loadLocal(key, fallback);
}

// Reads localStorage directly, bypassing the cache. Use this for "the other
// day" (not the page's own actively-managed state) — e.g. carry-over reading
// Today while the page is Tomorrow, or End Day reading both. The cache can
// hold a Firestore snapshot seeded after page load that hasn't caught up with
// a very recent local write yet; going through the cache there risks reading
// (and then persisting) stale data over a fresher local edit.
export function loadLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw != null) return JSON.parse(raw);
  } catch { }
  return fallback;
}

const subscribers = [];
// Register a callback(key, prevValue, nextValue) fired after every saveJSON.
// Used by firebase-sync.js to mirror local writes to Firestore.
export function onSave(callback) {
  subscribers.push(callback);
}

export function saveJSON(key, value) {
  // `prev` is what this key held the last time it was persisted, read straight
  // from localStorage. It must NOT come from `cache`: state.js mutates its day
  // object in place and scheduleSave() puts that very object in the cache, so a
  // cache-derived prev is always identical to `value` and every Firestore patch
  // computed from it comes out empty (edits silently never sync).
  const prev = loadLocal(key, undefined);
  cache.set(key, value);
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { }
  subscribers.forEach(fn => { try { fn(key, prev, value); } catch (err) { console.error(err); } });
}

// Write to localStorage only: no cache change, no onSave notification. For
// state that came FROM the server (an adopted remote snapshot) and so must not
// be pushed back, but should become the baseline the next saveJSON diffs against.
export function persistQuiet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { }
}

// Templates are { name: [item text, ...] }. User-typed names can't safely be
// Firestore field names (dots, slashes, leading/trailing "__"), so they travel as
// a list of { name, items } entries instead.
export function templatesToDoc(templates) {
  return { list: Object.entries(templates || {}).map(([name, items]) => ({ name, items: Array.isArray(items) ? items : [] })) };
}
export function templatesFromDoc(data) {
  const out = {};
  (Array.isArray(data?.list) ? data.list : []).forEach((t) => {
    if (t && typeof t.name === "string" && t.name) out[t.name] = Array.isArray(t.items) ? t.items : [];
  });
  return out;
}
// First sync from a device that already has templates of its own: keep both
// sets (remote wins when the same name exists on both).
export function mergeTemplates(local, remote) {
  return { ...(local || {}), ...(remote || {}) };
}

// Top-level field diff between two day objects: which fields to write and which
// to delete. Pure, so the sync layer's patch logic is testable without Firestore.
// A value that says nothing: empty, or a card with no items and no flags set,
// like the blank card registerChecklistCard puts on the day for every card on the
// page at load. When a field was never persisted locally, a blank one is not a
// change worth sending: the server may hold real data for that field that this
// device just hasn't received yet, and a blank would overwrite it.
export function isBlank(v) {
  if (v == null || v === "" || v === false || v === 0) return true;
  if (Array.isArray(v)) return v.every(isBlank);
  if (typeof v === "object") return Object.entries(v).every(([k, x]) => k === "type" || isBlank(x));
  return false;
}

export function diffTopLevel(prev, next) {
  const p = prev || {}, n = next || {};
  const changed = Object.keys(n).filter(k => {
    if (p[k] === undefined && isBlank(n[k])) return false;
    return stableStringify(p[k]) !== stableStringify(n[k]);
  });
  const removed = Object.keys(p).filter(k => !(k in n));
  return { changed, removed };
}

// Seed the cache from a remote source (e.g. a Firestore snapshot) without
// treating it as a local write — no localStorage write, no onSave notify.
export function seedCache(key, value) {
  cache.set(key, value);
}
export function peekCache(key) {
  return cache.has(key) ? cache.get(key) : undefined;
}

export function debounce(fn, ms = 300) {
  let t;
  const wrapped = (...a) => {
    clearTimeout(t);
    wrapped.pending = true;
    t = setTimeout(() => { wrapped.pending = false; fn(...a); }, ms);
  };
  wrapped.pending = false;
  wrapped.flush = (...a) => { clearTimeout(t); wrapped.pending = false; fn(...a); };
  return wrapped;
}

// Per-key debounced save queue: any module can call scheduleSave(key, value)
// without owning its own timer. isSavePending(key) lets callers (the Firebase
// live-refresh guard) avoid clobbering an edit that hasn't flushed yet.
const timers = new Map();
const pendingKeys = new Set();
const pendingValues = new Map();

export function scheduleSave(key, value, ms = 300) {
  cache.set(key, value);
  clearTimeout(timers.get(key));
  pendingKeys.add(key);
  pendingValues.set(key, value);
  const t = setTimeout(() => {
    timers.delete(key);
    pendingKeys.delete(key);
    pendingValues.delete(key);
    saveJSON(key, value);
  }, ms);
  timers.set(key, t);
}
export function saveNow(key, value) {
  clearTimeout(timers.get(key));
  timers.delete(key);
  pendingKeys.delete(key);
  pendingValues.delete(key);
  saveJSON(key, value);
}
export function isSavePending(key) {
  return pendingKeys.has(key);
}

// Flush every debounced save right now. Hooked to pagehide / tab-hidden below so
// an edit made in the last 300ms before closing the tab isn't lost.
export function flushAllPending() {
  [...pendingValues].forEach(([key, value]) => saveNow(key, value));
}
if (typeof window !== "undefined" && typeof document !== "undefined") {
  window.addEventListener("pagehide", flushAllPending);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAllPending();
  });
}
