// Carry-over between days. One implementation shared by everything that moves
// unfinished items forward: opening Tomorrow, End Day, and Jump to today. (End
// Day used to have its own copy that skipped the "drop what was finished since"
// step, so an item you'd ticked off after glancing at Tomorrow came back undone
// on the new day.) Pure data in, data out: no DOM, no storage, unit-testable.

import { norm } from "./parsing.js";

export const FOLDER_HEADERS_KEY = "__folderHeaders";

// Identity of an item for de-duplication: normalized text + folder.
export function carryKeyOf(item) {
  return `${norm(item?.text || "")}@${String(item?.folder || "")}`;
}
// Split on the LAST "@": the text part may itself contain one ("email bob@x.com"),
// the folder part never can.
const textOfKey = (k) => k.slice(0, k.lastIndexOf("@"));

function itemsEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ax = a[i] || {}, bx = b[i] || {};
    if ((ax.text || "").trim() !== (bx.text || "").trim()) return false;
    if (!!ax.done !== !!bx.done) return false;
    if (String(ax.folder || "") !== String(bx.folder || "")) return false;
  }
  return true;
}
function carriedMetaEqual(a = {}, b = {}) {
  const ak = Object.keys(a), bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!(k in b)) return false;
    const av = a[k] || [], bv = b[k] || [];
    if (av.length !== bv.length) return false;
    for (let i = 0; i < av.length; i++) if (av[i] !== bv[i]) return false;
  }
  return true;
}

// Folder order of one card on Tomorrow. `today` is Today's order, `own` is what
// Tomorrow has now, `lastCarried` is Today's order the last time it was carried
// (undefined if never). If Today's folders were reordered since then, Today's
// order wins, so a reorder reaches the next day. If not, Tomorrow keeps its own
// order, so a reorder made there survives, and folders new on Today are appended.
// Folders only Tomorrow has stay (after Today's, when Today's order wins).
export function mergeFolderOrder(today, own, lastCarried) {
  const inBoth = (a, b) => a.filter((f) => b.includes(f)).join("\u0000");
  const todayReordered = !lastCarried || inBoth(lastCarried, today) !== inBoth(today, lastCarried);
  return todayReordered
    ? [...today, ...own.filter((f) => !today.includes(f))]
    : [...own, ...today.filter((f) => !own.includes(f))];
}

// Make `tomorrowData` reflect `todayData`'s unfinished items, mutating it in
// place. Returns true if anything changed.
//
// Dedup is via a __carried key set (per card, "normalizedText@folder"), so
// re-running it never duplicates an already-carried item, and finishing or
// deleting an item on Today removes its carried copy from Tomorrow. If the
// user has since edited a carried item on Tomorrow (retagged its folder, ...),
// that edit is respected instead of being duplicated back in. Time-block cards
// (`timeKeys`) never carry. Registered (possibly empty) folder headers are
// carried too, so a folder you created and haven't filled yet survives, and so
// does a reordering of them (see mergeFolderOrder; the order Today had when it
// was last carried is kept in Tomorrow's __carriedFolders).
export function reconcileCarried(todayData, tomorrowData, timeKeys = []) {
  const prevCarriedMeta = tomorrowData.__carried || {};
  const newCarriedMeta = {};
  let changed = false;

  const todayHeaders = todayData[FOLDER_HEADERS_KEY] || {};
  const tomHeaders = tomorrowData[FOLDER_HEADERS_KEY] || {};
  let headersChanged = false;
  const prevFolderSnap = tomorrowData.__carriedFolders || {};
  const newFolderSnap = {};

  const keys = Object.keys(todayData).filter((k) => !timeKeys.includes(k));

  keys.forEach((key) => {
    const entry = todayData[key];
    if (!entry || entry.type !== "checklist" || !Array.isArray(entry.items)) return;

    const th = todayHeaders[key] || [];
    if (th.length) {
      const existingHeaders = tomHeaders[key] || [];
      const merged = mergeFolderOrder(th, existingHeaders, prevFolderSnap[key]);
      newFolderSnap[key] = th.slice();
      if (existingHeaders.length !== merged.length || existingHeaders.some((v, i) => v !== merged[i])) {
        tomHeaders[key] = merged;
        headersChanged = true;
      }
    }

    const carryMap = new Map();
    entry.items.forEach((it) => {
      if (!it.done) {
        const k = carryKeyOf(it);
        if (k !== "@") carryMap.set(k, { text: it.text, folder: String(it.folder || "") });
      }
    });
    newCarriedMeta[key] = Array.from(carryMap.keys());

    const existing = (tomorrowData[key] && Array.isArray(tomorrowData[key].items)) ? tomorrowData[key].items : [];
    const prevSet = new Set(prevCarriedMeta[key] || []);

    // Bootstrap fallback: no meta yet, but Tomorrow already has items matching
    // Today's (same text@folder) — treat them as previously carried so they
    // can be dropped once done, instead of being duplicated forever.
    if (prevSet.size === 0 && existing.length) {
      const todayAll = new Set(entry.items.map(carryKeyOf));
      existing.map(carryKeyOf).forEach((k) => { if (todayAll.has(k)) prevSet.add(k); });
    }

    const prevTextSet = new Set(Array.from(prevSet).map(textOfKey));
    const native = existing.filter((it) => !prevSet.has(carryKeyOf(it)));
    const nativeTextSet = new Set(native.map((it) => norm(it.text)));

    const newCarriedItems = [];
    carryMap.forEach(({ text, folder }, composite) => {
      const n = norm(text);
      const editedPrevCarriedPresent = prevTextSet.has(n) && nativeTextSet.has(n);
      const exactNative = native.some((it) => carryKeyOf(it) === composite);
      if (!editedPrevCarriedPresent && !exactNative) {
        newCarriedItems.push({ text, done: false, folder });
      }
    });

    const nextItems = [...newCarriedItems, ...native];
    if (!itemsEqual(existing, nextItems)) {
      changed = true;
      if (!tomorrowData[key]) tomorrowData[key] = { type: "checklist", items: [], smoke: false };
      tomorrowData[key].items = nextItems;
    }
  });

  if (headersChanged) tomorrowData[FOLDER_HEADERS_KEY] = tomHeaders;

  if (changed || headersChanged || !carriedMetaEqual(tomorrowData.__carried || {}, newCarriedMeta)
      || !carriedMetaEqual(prevFolderSnap, newFolderSnap)) {
    tomorrowData.__carried = newCarriedMeta;
    tomorrowData.__carriedFolders = newFolderSnap;
    tomorrowData.__lastModified = Date.now();
    return true;
  }
  return false;
}

// Run End Day over a chain of consecutive days entirely in memory: `days` is
// [current day, ..., target day]; every day after the first receives the
// previous one's unfinished items, exactly as if End Day had been clicked once
// per hop. Mutates days[1..]; the caller decides which of them to persist.
export function advanceDays(days, timeKeys = []) {
  for (let i = 1; i < days.length; i++) reconcileCarried(days[i - 1], days[i], timeKeys);
  return days[days.length - 1];
}
