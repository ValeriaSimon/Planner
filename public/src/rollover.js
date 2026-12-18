// Carry-over between days. One implementation shared by everything that moves
// unfinished items forward: opening Tomorrow, End Day, and Jump to today. (End
// Day used to have its own copy that skipped the "drop what was finished since"
// step, so an item you'd ticked off after glancing at Tomorrow came back undone
// on the new day.) Pure data in, data out: no DOM, no storage, unit-testable.

import { norm } from "./parsing.js";
import { remainingCount } from "./counter.js";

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
    if ((ax.priority || 0) !== (bx.priority || 0)) return false;
    if ((ax.count || 0) !== (bx.count || 0) || (ax.progress || 0) !== (bx.progress || 0)) return false;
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

// What a carried copy takes from its Today item besides its text and folder. For
// each, `today` reads the value (0 = none) and `meta` is where Tomorrow remembers
// what Today had at the last carry, per card as "carryKey|value" strings, to tell
// a change made on Today from one made on Tomorrow's copy.
//   priority  the item's priority
//   count     what is left of a counter item ("Water x3" with one done carries
//             as a counter of 2; with two done, as a plain item)
const CARRIED_PROPS = [
  { prop: "priority", meta: "__carriedPriority", today: (it) => it.priority || 0 },
  { prop: "count", meta: "__carriedCount", today: (it) => remainingCount(it) },
];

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
// was last carried is kept in Tomorrow's __carriedFolders). An item's priority and
// the remaining count of a counter item carry too (CARRIED_PROPS): Today's wins
// when it changed since the last carry, otherwise a value set on Tomorrow's copy is
// kept.
export function reconcileCarried(todayData, tomorrowData, timeKeys = []) {
  const prevCarriedMeta = tomorrowData.__carried || {};
  const newCarriedMeta = {};
  let changed = false;

  const todayHeaders = todayData[FOLDER_HEADERS_KEY] || {};
  const tomHeaders = tomorrowData[FOLDER_HEADERS_KEY] || {};
  let headersChanged = false;
  const prevFolderSnap = tomorrowData.__carriedFolders || {};
  const newFolderSnap = {};
  const prevSnaps = CARRIED_PROPS.map((p) => tomorrowData[p.meta] || {});
  const newSnaps = CARRIED_PROPS.map(() => ({}));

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
        if (k !== "@") carryMap.set(k, { text: it.text, folder: String(it.folder || ""), bulb: it.bulb, values: CARRIED_PROPS.map((p) => p.today(it)) });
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

    // What Today had at the last carry, and Tomorrow's current copies, per property.
    const prevVals = prevSnaps.map((snap) => new Map((snap[key] || []).map((s) => [s.slice(0, s.lastIndexOf("|")), Number(s.slice(s.lastIndexOf("|") + 1))])));
    const mine = new Map(existing.filter((it) => prevSet.has(carryKeyOf(it))).map((it) => [carryKeyOf(it), it]));
    const snaps = CARRIED_PROPS.map(() => []);

    const newCarriedItems = [];
    carryMap.forEach(({ text, folder, bulb, values }, composite) => {
      const n = norm(text);
      values.forEach((v, i) => { if (v) snaps[i].push(`${composite}|${v}`); });
      const editedPrevCarriedPresent = prevTextSet.has(n) && nativeTextSet.has(n);
      const exactNative = native.some((it) => carryKeyOf(it) === composite);
      if (!editedPrevCarriedPresent && !exactNative) {
        const copy = mine.get(composite);
        const item = { text, done: false, folder };
        values.forEach((v, i) => {
          const { prop } = CARRIED_PROPS[i];
          const value = copy && (prevVals[i].get(composite) || 0) === v ? (copy[prop] || 0) : v;
          if (value) item[prop] = value;
        });
        // The garland bulb it hangs on follows it to the new day (the copy's own, if
        // it has one, else Today's).
        const slot = Number.isInteger(copy?.bulb) ? copy.bulb : bulb;
        if (Number.isInteger(slot)) item.bulb = slot;
        newCarriedItems.push(item);
      }
    });
    snaps.forEach((s, i) => { if (s.length) newSnaps[i][key] = s; });

    const nextItems = [...newCarriedItems, ...native];
    if (!itemsEqual(existing, nextItems)) {
      changed = true;
      if (!tomorrowData[key]) tomorrowData[key] = { type: "checklist", items: [], smoke: false };
      tomorrowData[key].items = nextItems;
    }
  });

  if (headersChanged) tomorrowData[FOLDER_HEADERS_KEY] = tomHeaders;

  if (changed || headersChanged || !carriedMetaEqual(tomorrowData.__carried || {}, newCarriedMeta)
      || !carriedMetaEqual(prevFolderSnap, newFolderSnap) || CARRIED_PROPS.some((p, i) => !carriedMetaEqual(prevSnaps[i], newSnaps[i]))) {
    tomorrowData.__carried = newCarriedMeta;
    tomorrowData.__carriedFolders = newFolderSnap;
    CARRIED_PROPS.forEach((p, i) => { tomorrowData[p.meta] = newSnaps[i]; });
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
