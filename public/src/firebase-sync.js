// Mirrors local writes to Firestore (field-level patches on the day doc, so
// two devices editing different fields around the same time never clobber
// each other) and applies incoming remote changes back to local state.
//
// Local wins over stale data: an incoming day-doc snapshot is only applied if
// its __lastModified is not older than our own — a strictly older one is a
// snapshot that raced an edit we made a moment ago. Fields we still owe the
// server (see sync-ledger.js) are never overwritten by an incoming snapshot.

import {
  doc, setDoc, getDoc, onSnapshot, collection, deleteField,
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import * as state from "./state.js";
import { isDragging } from "./dragdrop.js";
import { isEndingDay } from "./endday.js";
import { handleDrawerRemoteChange } from "./drawer.js";
import {
  dayKey, GLOBAL_NOTES_KEY, GLOBAL_COUNTDOWN_KEY, DRAWER_KEY, TEMPLATES_KEY,
  getPlannerDate, ymd, BASE_DATE_AUTO_KEY, planBaseDateSync,
  onSave, seedCache, peekCache, stableStringify, debounce, loadLocal, diffTopLevel, persistQuiet,
  templatesToDoc, templatesFromDoc, mergeTemplates,
} from "./storage.js";
import { createLedger, WHOLE } from "./sync-ledger.js";
import { reportSync, deriveSyncState } from "./sync-status.js";

// --- Push: mirror every local save to Firestore ---
//
// Every save first records what it owes the server in a durable ledger, then
// tries to deliver it. The ledger entry is only cleared once Firestore
// acknowledges the write, so an edit made before sign-in finished, while
// offline, or just before the tab closed is retried (on the next save of that
// key, when the connection returns, or at the next sign-in) instead of lost.

const ledger = createLedger();
const TEMPLATES_SYNCED_FLAG = "planner:templatesSynced";
const DAY_RE = /^planner:(\d{4}-\d{2}-\d{2})(?::bullets:(.+))?$/;

function isDayDoc(key) { const m = String(key).match(DAY_RE); return !!(m && m[1] && !m[2]); }
function isPushable(key) {
  return key === GLOBAL_NOTES_KEY || key === GLOBAL_COUNTDOWN_KEY || key === DRAWER_KEY
    || key === TEMPLATES_KEY || DAY_RE.test(String(key));
}

// --- Sync status dot (see sync-status.js) ---
let inFlight = 0;
const failedListeners = new Set();
function refreshStatus() {
  reportSync(deriveSyncState({
    signedIn: !!auth.currentUser,
    online: typeof navigator === "undefined" || navigator.onLine !== false,
    inFlight,
    owed: ledger.size(),
    listenError: failedListeners.size > 0,
  }));
}

// onSnapshot that reports a failing listener (e.g. permission denied) on the
// status dot instead of failing silently, and clears it once the listener works.
function listen(label, target, onNext) {
  return onSnapshot(target, (snap) => {
    if (failedListeners.delete(label)) refreshStatus();
    onNext(snap);
  }, (err) => {
    console.error("Firestore listener failed:", label, err);
    failedListeners.add(label);
    refreshStatus();
  });
}

onSave((key, prev, next) => {
  if (!isPushable(key)) return;
  if (isDayDoc(key)) {
    const { changed, removed } = diffTopLevel(prev, next);
    ledger.add(key, [...changed, ...removed]);
  } else {
    // Written whole, so only owe it when it really changed: a no-op re-save
    // (End Day / page-hide flushes every bullet list) must not queue a stale
    // copy that would later overwrite the other device's newer notes.
    if (stableStringify(prev) === stableStringify(next)) return;
    ledger.add(key, [WHOLE]);
  }
  flushKey(key, next);
});

async function flushKey(key, value = loadLocal(key, undefined)) {
  const u = auth.currentUser;
  if (!u) { refreshStatus(); return; } // stays on the ledger; flushAllOwed() runs once sign-in completes
  const owed = [...ledger.read(key)];
  if (!owed.length) { refreshStatus(); return; }
  inFlight++;
  refreshStatus();
  try {
    await pushKey(u, key, value, owed);
    ledger.clear(key, owed);
  } catch (err) {
    console.error("Firestore push failed; will retry:", key, err);
  } finally {
    inFlight--;
    refreshStatus();
  }
}

function flushAllOwed() { ledger.keys().forEach((key) => flushKey(key)); }
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { flushAllOwed(); refreshStatus(); });
  window.addEventListener("offline", refreshStatus);
}

function pushKey(user, key, value, fields) {
  const m = String(key).match(DAY_RE);
  if (key === GLOBAL_NOTES_KEY) return setDoc(doc(db, "users", user.uid, "meta", "notes"), { items: value || [] });
  if (key === GLOBAL_COUNTDOWN_KEY) return setDoc(doc(db, "users", user.uid, "meta", "countdown"), value || {});
  if (key === DRAWER_KEY) return setDoc(doc(db, "users", user.uid, "meta", "drawer"), { items: value || [] });
  if (key === TEMPLATES_KEY) return setDoc(doc(db, "users", user.uid, "meta", "templates"), templatesToDoc(value));
  if (m && m[1] && m[2]) return setDoc(doc(db, "users", user.uid, "days", m[1], "bullets", m[2]), { items: value || [] });
  if (m && m[1]) return saveDayDocPatch(user, m[1], value, fields);
  return Promise.resolve();
}

// The day doc holds many independently-owned top-level fields (each checklist
// card, __ui, __smokes, ...). Both household members share one Firestore
// account from separate devices, so a full-document setDoc() here would race:
// whichever device's write reaches the server last would discard every field
// the other device touched. Patch only the fields we owe via mergeFields,
// leaving everything else on the server alone.
function saveDayDocPatch(user, ds, nextObj, fields) {
  const next = nextObj || {};
  if (!fields.length) return Promise.resolve();
  const patch = {};
  fields.forEach((f) => { patch[f] = f in next ? next[f] : deleteField(); });
  return setDoc(doc(db, "users", user.uid, "days", ds), patch, { mergeFields: fields });
}

// --- Pull: live refresh, guarded so it never yanks the UI from under an
// active edit, drag, or an edit still debounced and not yet saved ---

function isSafeToRerenderNow() {
  if (isDragging()) return false;
  if (isEndingDay()) return false;
  if (document.querySelector('[contenteditable="true"]')) return false;
  if (state.isSaveDayPending()) return false;
  return true;
}
let liveRefreshRetries = 0;
function attemptLiveRefresh() {
  if (!isSafeToRerenderNow()) {
    if (liveRefreshRetries++ < 10) setTimeout(attemptLiveRefresh, 1500);
    return;
  }
  liveRefreshRetries = 0;

  // Whatever triggered this (day doc, bullets, or notes change), adopt the
  // cached day-doc value unless it is OLDER than our local state: a strictly
  // older payload is a stale snapshot (e.g. our own previous write echoing
  // back) and would clobber a fresher local edit. `>=` rather than `>` because a
  // snapshot that echoes our own latest write also carries whatever the other
  // device added meanwhile, and must still be applied. Fields we still owe the
  // server are kept as they are locally.
  const key = dayKey(state.getOffset());
  const cachedDay = peekCache(key);
  const localModified = state.getDay()?.__lastModified || 0;
  const remoteModified = cachedDay?.__lastModified || 0;
  if (cachedDay && remoteModified >= localModified) {
    state.adoptRemoteDay(cachedDay, ledger.read(key));
  }
  state.reloadBulletCards();
  state.triggerFullRefresh();
}
const liveRefreshDebounced = debounce(attemptLiveRefresh, 250);

// "Today" is decided by planner:baseDate, per-device in localStorage. Mirror
// it to Firestore so whichever device ends the day pushes the new value, and
// the other device picks it up and reloads onto it.
async function syncBaseDate(user) {
  const ref = doc(db, "users", user.uid, "meta", "baseDate");

  // The planner date only ever moves forward (End Day, Jump to today). A remote
  // value that is older than ours is a stale or never-delivered write, not an
  // instruction: adopting it would silently undo the day we just advanced to, so
  // push ours up instead. The exception is a device that never had a date of its
  // own (a new phone, cleared storage): its "today" is only a default, so it takes
  // the household's date instead of dragging everyone forward to it.
  function applyRemote(remoteISO) {
    const localISO = localStorage.getItem("planner:baseDate");
    const action = planBaseDateSync({
      localISO, remoteISO, localIsDefault: localStorage.getItem(BASE_DATE_AUTO_KEY) === "1",
    });
    if (action === "push") pushBaseDateToRemote().catch(() => { });
    if (action !== "adopt") return;
    localStorage.setItem("planner:baseDate", remoteISO);
    localStorage.removeItem(BASE_DATE_AUTO_KEY);
    location.reload();
  }

  const snap = await getDoc(ref);
  if (snap.exists() && snap.data()?.value) {
    applyRemote(snap.data().value);
  } else {
    const localISO = localStorage.getItem("planner:baseDate");
    if (localISO) await setDoc(ref, { value: localISO });
  }

  listen("baseDate", ref, d => applyRemote(d.data()?.value));
}

// Called right after End Day advances the local baseDate, so the other
// device's syncBaseDate() listener picks up the new day.
export async function pushBaseDateToRemote() {
  const u = auth.currentUser;
  if (!u) return;
  const iso = localStorage.getItem("planner:baseDate");
  if (!iso) return;
  await setDoc(doc(db, "users", u.uid, "meta", "baseDate"), { value: iso });
}

export function startFirebaseSync(user) {
  // prevent duplicate listeners across re-inits
  window.__fbUnsubs?.forEach(fn => { try { fn(); } catch { } });
  window.__fbUnsubs = [];

  syncBaseDate(user);
  flushAllOwed();
  refreshStatus();

  const today = ymd(getPlannerDate(0));
  const tomorrow = ymd(getPlannerDate(1));
  const daysToWatch = [today, tomorrow];
  const currentDS = ymd(getPlannerDate(state.getOffset()));

  daysToWatch.forEach(async (ds) => {
    const dayKeyStr = `planner:${ds}`;
    const isCurrentPageDay = ds === currentDS;
    const ref = doc(db, "users", user.uid, "days", ds);
    const snap = await getDoc(ref);
    const remoteInit = snap.exists() ? (snap.data() || {}) : {};
    seedCache(dayKeyStr, remoteInit);
    // The first onSnapshot below sees data identical to what was just seeded, so
    // it never reports a change: without this, a device that was closed while the
    // other one edited keeps showing its stale local copy until someone edits again.
    if (isCurrentPageDay && (remoteInit.__lastModified || 0) >= (state.getDay()?.__lastModified || 0)
      && stableStringify(remoteInit) !== stableStringify(state.getDay())) {
      liveRefreshDebounced();
    }

    const unsubDay = listen(`day:${ds}`, ref, (d) => {
      const next = d.exists() ? (d.data() || {}) : {};
      const changed = stableStringify(peekCache(dayKeyStr)) !== stableStringify(next);
      seedCache(dayKeyStr, next);
      if (!changed || !isCurrentPageDay) return;

      // Only accept if it isn't older than what we already have locally —
      // otherwise this is our own write echoing back, or a snapshot that
      // raced an edit we just made.
      const localModified = state.getDay()?.__lastModified || 0;
      const remoteModified = next.__lastModified || 0;
      if (remoteModified < localModified) return;
      liveRefreshDebounced();
    });
    window.__fbUnsubs.push(unsubDay);

    const col = collection(db, "users", user.uid, "days", ds, "bullets");
    const unsubBullets = listen(`bullets:${ds}`, col, (qs) => {
      let changed = false;
      qs.forEach((docSnap) => {
        const bulletsKeyStr = `planner:${ds}:bullets:${docSnap.id}`;
        const next = docSnap.data()?.items || [];
        if (stableStringify(peekCache(bulletsKeyStr)) !== stableStringify(next)) changed = true;
        seedCache(bulletsKeyStr, next);
      });
      if (changed && isCurrentPageDay) liveRefreshDebounced();
    });
    window.__fbUnsubs.push(unsubBullets);
  });

  listen("notes", doc(db, "users", user.uid, "meta", "notes"), (d) => {
    if (!d.exists()) return; // never pushed yet: don't replace local notes with []
    const next = d.data()?.items || [];
    const changed = stableStringify(peekCache(GLOBAL_NOTES_KEY)) !== stableStringify(next);
    seedCache(GLOBAL_NOTES_KEY, next);
    if (changed) liveRefreshDebounced();
  });
  listen("countdown", doc(db, "users", user.uid, "meta", "countdown"), (d) => {
    if (!d.exists()) return;
    const next = d.data() || null;
    const changed = stableStringify(peekCache(GLOBAL_COUNTDOWN_KEY) ?? null) !== stableStringify(next);
    seedCache(GLOBAL_COUNTDOWN_KEY, next);
    if (changed) document.dispatchEvent(new CustomEvent("planner:countdown-changed"));
  });
  listen("drawer", doc(db, "users", user.uid, "meta", "drawer"), (d) => {
    if (!d.exists()) return;
    const next = d.data()?.items || [];
    const changed = stableStringify(peekCache(DRAWER_KEY)) !== stableStringify(next);
    seedCache(DRAWER_KEY, next);
    if (changed) handleDrawerRemoteChange();
  });

  // Templates: shared like everything else. The first time this device syncs it,
  // templates already saved here are merged with the server's instead of being
  // replaced by them; after that the server copy is the truth (so a deletion on
  // one device sticks instead of being resurrected by the other).
  listen("templates", doc(db, "users", user.uid, "meta", "templates"), (d) => {
    const local = loadLocal(TEMPLATES_KEY, {}) || {};
    const firstSync = localStorage.getItem(TEMPLATES_SYNCED_FLAG) !== "1";
    const pushLocal = (value) => { ledger.add(TEMPLATES_KEY, [WHOLE]); flushKey(TEMPLATES_KEY, value); };

    if (!d.exists()) {
      if (Object.keys(local).length) pushLocal(local);
    } else if (ledger.read(TEMPLATES_KEY).size) {
      return; // a change of ours is still on its way up; don't overwrite it with older server data
    } else {
      let next = templatesFromDoc(d.data());
      if (firstSync) {
        const merged = mergeTemplates(local, next);
        if (stableStringify(merged) !== stableStringify(next)) { next = merged; pushLocal(merged); }
      }
      seedCache(TEMPLATES_KEY, next);
      persistQuiet(TEMPLATES_KEY, next);
    }
    localStorage.setItem(TEMPLATES_SYNCED_FLAG, "1");
  });
}
