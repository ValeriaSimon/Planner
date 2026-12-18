import { test } from "node:test";
import assert from "node:assert/strict";

// storage.js touches localStorage at call time (not import time); give Node one.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

const storage = await import("./storage.js");
const { createLedger, WHOLE } = await import("./sync-ledger.js");
const { reconcileCarried, advanceDays, mergeFolderOrder } = await import("./rollover.js");
const { fastForwardTargetDate } = await import("./drawer.js");
const { deriveSyncState } = await import("./sync-status.js");

const TIME = ["morning", "daytime", "evening"];
const card = (...items) => ({ type: "checklist", items: items.map(([text, done = false, folder = ""]) => ({ text, done, folder })), smoke: false });

// ---------------------------------------------------------------- storage

test("saveJSON hands subscribers the PREVIOUSLY persisted value, even when the day object was mutated in place", async () => {
  const seen = [];
  storage.onSave((key, prev, next) => seen.push({ key, prev: JSON.stringify(prev), next: JSON.stringify(next) }));

  const key = "planner:2026-12-18";
  localStorage.setItem(key, JSON.stringify({ work: { items: [] } }));
  const day = storage.loadJSON(key, {});
  day.work.items.push({ text: "edit 1" });   // in-place edit, like state.mutate()
  storage.scheduleSave(key, day, 5);
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(seen.length, 1);
  assert.equal(seen[0].prev, JSON.stringify({ work: { items: [] } }));
  assert.notEqual(seen[0].prev, seen[0].next);
  const { changed } = storage.diffTopLevel(JSON.parse(seen[0].prev), JSON.parse(seen[0].next));
  assert.deepEqual(changed, ["work"]);
});

test("persistQuiet writes localStorage without notifying subscribers", () => {
  let calls = 0;
  storage.onSave(() => { calls++; });
  storage.persistQuiet("planner:2026-12-19", { a: 1 });
  assert.equal(calls, 0);
  assert.deepEqual(JSON.parse(localStorage.getItem("planner:2026-12-19")), { a: 1 });
});

test("flushAllPending saves debounced edits immediately", async () => {
  const key = "planner:2026-12-20";
  storage.scheduleSave(key, { late: true }, 10_000);
  assert.equal(localStorage.getItem(key), null);
  storage.flushAllPending();
  assert.deepEqual(JSON.parse(localStorage.getItem(key)), { late: true });
  assert.equal(storage.isSavePending(key), false);
});

test("diffTopLevel: changed, added and removed fields; key order is irrelevant", () => {
  const prev = { a: { x: 1, y: 2 }, b: [1], gone: 1 };
  const next = { b: [1], a: { y: 2, x: 1 }, c: "new" };
  assert.deepEqual(storage.diffTopLevel(prev, next), { changed: ["c"], removed: ["gone"] });
  assert.deepEqual(storage.diffTopLevel(undefined, { a: 1 }), { changed: ["a"], removed: [] });
});

test("diffTopLevel: a never-persisted field that is blank is not a change (fresh device must not blank out the server)", () => {
  // what a device with empty storage holds after load: registerChecklistCard
  // added a blank card for every card on the page, then the user edited one.
  const blank = { type: "checklist", items: [], smoke: false };
  const next = { work: blank, home: card(["Milk"]), planner: blank, __ui: {}, __folderHeaders: {}, __smokes: 0, __lastModified: 5 };
  assert.deepEqual(storage.diffTopLevel(undefined, next).changed.sort(), ["__lastModified", "home"]);
  // ...but really clearing a card that WAS persisted still counts
  const cleared = storage.diffTopLevel({ work: card(["a"]) }, { work: blank });
  assert.deepEqual(cleared.changed, ["work"]);
  // and a card with a flag or an item is not blank
  assert.equal(storage.isBlank({ type: "checklist", items: [], smoke: true }), false);
  assert.equal(storage.isBlank(card(["x"])), false);
  assert.equal(storage.isBlank({ type: "checklist", items: [{ text: "", done: false }], smoke: false }), true);
});

test("ensureEmptyDay-style save of an all-blank day owes nothing to the server", async () => {
  const seen = [];
  storage.onSave((key, prev, next) => { if (key === "planner:2031-01-02") seen.push(storage.diffTopLevel(prev, next)); });
  const blank = { type: "checklist", items: [], smoke: false };
  storage.saveJSON("planner:2031-01-02", { work: blank, home: blank, planner: blank });
  assert.deepEqual(seen, [{ changed: [], removed: [] }]);
});

test("planner date: a device that only has its own default takes the household's date; a chosen newer one is kept", () => {
  const sync = storage.planBaseDateSync;
  const old = "2026-12-08T00:00:00.000Z", now = "2026-12-18T00:00:00.000Z";
  assert.equal(sync({ localISO: now, remoteISO: old, localIsDefault: true }), "adopt");   // new phone
  assert.equal(sync({ localISO: now, remoteISO: old, localIsDefault: false }), "push");   // we advanced; remote is stale
  assert.equal(sync({ localISO: old, remoteISO: now, localIsDefault: false }), "adopt");  // other device advanced
  assert.equal(sync({ localISO: old, remoteISO: old }), "ignore");
  assert.equal(sync({ localISO: null, remoteISO: old }), "adopt");
  assert.equal(sync({ localISO: now, remoteISO: "garbage" }), "ignore");
  assert.equal(sync({ localISO: now, remoteISO: undefined }), "ignore");
});

test("getPlannerDate marks an invented date as a default; setBaseDate clears the mark", () => {
  store.delete("planner:baseDate"); store.delete(storage.BASE_DATE_AUTO_KEY);
  storage.getPlannerDate(0);
  assert.equal(localStorage.getItem(storage.BASE_DATE_AUTO_KEY), "1");
  storage.setBaseDate(new Date(2026, 11, 20));              // End Day / Jump / adopting a remote date
  assert.equal(localStorage.getItem(storage.BASE_DATE_AUTO_KEY), null);
  storage.getPlannerDate(0);                                // a stored date is not re-marked
  assert.equal(localStorage.getItem(storage.BASE_DATE_AUTO_KEY), null);
});

test("daysBetween counts calendar days and ignores time of day", () => {
  assert.equal(storage.daysBetween(new Date(2026, 11, 8, 23, 59), new Date(2026, 11, 18, 0, 1)), 10);
  assert.equal(storage.daysBetween(new Date(2026, 11, 18), new Date(2026, 11, 18, 23)), 0);
  assert.equal(storage.daysBetween(new Date(2026, 11, 19), new Date(2026, 11, 18)), -1);
  // across a DST change (late March in Europe) it is still whole days
  assert.equal(storage.daysBetween(new Date(2026, 2, 27), new Date(2026, 2, 30)), 3);
});

// ---------------------------------------------------------------- ledger

test("ledger: owed fields persist until cleared, per key", () => {
  const l = createLedger(globalThis.localStorage);
  l.add("planner:2026-12-18", ["work", "__ui"]);
  l.add("planner:2026-12-18", ["work", "home"]);
  assert.deepEqual([...l.read("planner:2026-12-18")].sort(), ["__ui", "home", "work"]);
  assert.ok(l.keys().includes("planner:2026-12-18"));

  l.clear("planner:2026-12-18", ["work", "home"]);
  assert.deepEqual([...l.read("planner:2026-12-18")], ["__ui"]);
  l.clear("planner:2026-12-18", ["__ui"]);
  assert.equal(l.keys().includes("planner:2026-12-18"), false);

  l.add("planner:notes", [WHOLE]);
  assert.equal(l.size() >= 1, true);
  l.clear("planner:notes", [WHOLE]);
});

// ---------------------------------------------------------------- rollover

const texts = (day, key) => day[key].items.map((i) => i.text);

test("reconcileCarried: unfinished items carry, done ones and time cards don't", () => {
  const today = {
    morning: card(["Take meds"]),
    work: card(["Ship it"], ["Already done", true], ["Review PR", false, "code"]),
    __ui: { folders: {} },
  };
  const tomorrow = {};
  assert.equal(reconcileCarried(today, tomorrow, TIME), true);

  assert.equal(tomorrow.morning, undefined);
  assert.deepEqual(tomorrow.work.items.map((i) => [i.text, i.done, i.folder]), [["Ship it", false, ""], ["Review PR", false, "code"]]);
  assert.equal(tomorrow.__ui, undefined);
});

test("reconcileCarried: running it twice changes nothing the second time", () => {
  const today = { work: card(["Ship it"]) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  assert.equal(reconcileCarried(today, tomorrow, TIME), false);
  assert.deepEqual(texts(tomorrow, "work"), ["Ship it"]);
});

test("reconcileCarried: an item finished on Today after it was carried is dropped from Tomorrow (End Day regression)", () => {
  const today = { work: card(["Ship it"], ["Write docs"]) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);              // you glance at Tomorrow...
  today.work.items[0].done = true;                      // ...then tick "Ship it" off on Today
  reconcileCarried(today, tomorrow, TIME);              // End Day
  assert.deepEqual(texts(tomorrow, "work"), ["Write docs"]);
});

test("reconcileCarried: Tomorrow's own planned items survive and sit after the carried ones", () => {
  const tomorrow = { work: card(["Planned for tomorrow"]) };
  reconcileCarried({ work: card(["Old thing"]) }, tomorrow, TIME);
  assert.deepEqual(texts(tomorrow, "work"), ["Old thing", "Planned for tomorrow"]);
});

test("reconcileCarried: doesn't duplicate an item Tomorrow already has", () => {
  const tomorrow = { work: card(["ship it"]) };
  reconcileCarried({ work: card(["Ship it"]) }, tomorrow, TIME);
  assert.equal(tomorrow.work.items.length, 1);
});

test("reconcileCarried: a carried item whose text contains '@' keeps its folder retag instead of duplicating", () => {
  const today = { work: card(["Email bob@x.com"]) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  tomorrow.work.items[0].folder = "later";   // retag the carried copy on Tomorrow
  reconcileCarried(today, tomorrow, TIME);
  assert.equal(tomorrow.work.items.length, 1);
  assert.equal(tomorrow.work.items[0].folder, "later");
});

test("reconcileCarried: empty folder headers carry, merged without duplicates", () => {
  const src = { work: card(["x"]), __folderHeaders: { work: ["ideas", "later"] } };
  const target = { __folderHeaders: { work: ["ideas"] } };
  reconcileCarried(src, target, TIME);
  assert.deepEqual(target.__folderHeaders.work, ["ideas", "later"]);
});

test("folder order: a reorder on Today reaches Tomorrow", () => {
  const today = { work: card(["x"]), __folderHeaders: { work: ["a", "b", "c"] } };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(tomorrow.__folderHeaders.work, ["a", "b", "c"]);
  today.__folderHeaders.work = ["c", "a", "b"];
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(tomorrow.__folderHeaders.work, ["c", "a", "b"]);
});

test("folder order: a reorder made on Tomorrow survives while Today's order is unchanged", () => {
  const today = { work: card(["x"]), __folderHeaders: { work: ["a", "b", "c"] } };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  tomorrow.__folderHeaders.work = ["b", "c", "a"];            // reordered while planning Tomorrow
  assert.equal(reconcileCarried(today, tomorrow, TIME), false, "nothing to do, and nothing overwritten");
  assert.deepEqual(tomorrow.__folderHeaders.work, ["b", "c", "a"]);

  today.__folderHeaders.work = ["a", "b", "c", "d"];          // a NEW folder on Today is not a reorder
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(tomorrow.__folderHeaders.work, ["b", "c", "a", "d"]);
});

const prio = (day, key) => day[key].items.map((i) => [i.text, i.priority || 0]);
const withPrio = (c, ...levels) => { c.items.forEach((it, i) => { if (levels[i]) it.priority = levels[i]; }); return c; };

test("priority: carries to Tomorrow with the item, and only when set", () => {
  const today = { work: withPrio(card(["Ship it"], ["Write docs"], ["Plain"]), 2, 1, 0) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(prio(tomorrow, "work"), [["Ship it", 2], ["Write docs", 1], ["Plain", 0]]);
  assert.equal("priority" in tomorrow.work.items[2], false, "no empty priority field is written");
  assert.equal(reconcileCarried(today, tomorrow, TIME), false, "stable on a second run");
});

test("priority: a change made on Today after the carry reaches Tomorrow", () => {
  const today = { work: withPrio(card(["Ship it"], ["Write docs"]), 1, 0) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  today.work.items[0].priority = 2;                // raised on Today
  today.work.items[1].priority = 1;                // and one set
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(prio(tomorrow, "work"), [["Ship it", 2], ["Write docs", 1]]);
  delete today.work.items[0].priority;             // and cleared
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(prio(tomorrow, "work"), [["Ship it", 0], ["Write docs", 1]]);
});

test("priority: one set on Tomorrow's carried copy survives while Today's is unchanged", () => {
  const today = { work: withPrio(card(["Ship it"], ["Write docs"]), 0, 1) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  tomorrow.work.items[0].priority = 2;             // raised while planning Tomorrow
  delete tomorrow.work.items[1].priority;          // another one cleared there
  assert.equal(reconcileCarried(today, tomorrow, TIME), false, "nothing overwritten");
  assert.deepEqual(prio(tomorrow, "work"), [["Ship it", 2], ["Write docs", 0]]);
  today.work.items[0].priority = 1;                // but if Today changes it, Today wins
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(prio(tomorrow, "work"), [["Ship it", 1], ["Write docs", 0]]);
});

test("priority: carries through Jump to today (advanceDays) as well", () => {
  const days = [{ work: withPrio(card(["Ship it"]), 2) }, {}, {}];
  advanceDays(days, TIME);
  assert.deepEqual(prio(days[2], "work"), [["Ship it", 2]]);
});

const bulbs = (day, key) => day[key].items.map((i) => [i.text, i.bulb]);

test("garland bulb: the bulb an item hangs on follows it to Tomorrow, and only when it has one", () => {
  const today = { beb: card(["Call mum"], ["Buy milk"], ["Water plants"]) };
  today.beb.items[0].bulb = 4;
  today.beb.items[1].bulb = 0; // the first bulb counts too
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(bulbs(tomorrow, "beb"), [["Call mum", 4], ["Buy milk", 0], ["Water plants", undefined]]);
  assert.equal("bulb" in tomorrow.beb.items[2], false, "no empty bulb field is written");
  assert.equal(reconcileCarried(today, tomorrow, TIME), false, "stable on a second run");
});

test("garland bulb: a bulb chosen on Tomorrow's copy is kept when the list is carried again", () => {
  const today = { beb: card(["Call mum"], ["Buy milk"]) };
  today.beb.items[0].bulb = 2;
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  tomorrow.beb.items[0].bulb = 5;       // moved while planning Tomorrow
  today.beb.items.push({ text: "Pay rent", done: false, folder: "" }); // the list changes, so it is rebuilt
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(bulbs(tomorrow, "beb").slice(0, 2), [["Call mum", 5], ["Buy milk", undefined]]);
});

const counts = (day, key) => day[key].items.map((i) => [i.text, i.count || 0, i.progress || 0, i.done]);
const counterCard = (...specs) => ({ type: "checklist", smoke: false, items: specs.map(([text, count, progress = 0, done = false]) => ({ text, done, folder: "", ...(count ? { count } : {}), ...(progress ? { progress } : {}) })) });

test("counter: Tomorrow gets what is LEFT, and a single one left is a plain item", () => {
  const today = { work: counterCard(["Water", 3, 1], ["Pills", 3, 2], ["Run", 3], ["Done one", 3, 0, true], ["Milk"]) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  assert.deepEqual(counts(tomorrow, "work"), [["Water", 2, 0, false], ["Pills", 0, 0, false], ["Run", 3, 0, false], ["Milk", 0, 0, false]]);
  assert.equal(reconcileCarried(today, tomorrow, TIME), false, "stable on a second run");
});

test("counter: more ticks on Today lower Tomorrow's count; Tomorrow's own count survives while Today is unchanged", () => {
  const today = { work: counterCard(["Water", 5, 1]) };
  const tomorrow = {};
  reconcileCarried(today, tomorrow, TIME);
  assert.equal(tomorrow.work.items[0].count, 4);
  today.work.items[0].progress = 3;                       // two more ticked on Today
  reconcileCarried(today, tomorrow, TIME);
  assert.equal(tomorrow.work.items[0].count, 2);
  tomorrow.work.items[0].count = 6;                       // raised while planning Tomorrow
  assert.equal(reconcileCarried(today, tomorrow, TIME), false, "nothing overwritten");
  assert.equal(tomorrow.work.items[0].count, 6);
  today.work.items[0].progress = 4;                       // but a new tick on Today wins: one left
  reconcileCarried(today, tomorrow, TIME);
  assert.equal(tomorrow.work.items[0].count, undefined, "one left carries as a plain item");
});

test("counter: priority and count carry together; Jump to today chains the remainder", () => {
  const today = { work: withPrio(counterCard(["Water", 4, 1]), 2) };
  const days = [today, {}, {}];
  advanceDays(days, TIME);
  assert.deepEqual(days[2].work.items.map((i) => [i.count, i.priority]), [[3, 2]]);
});

test("mergeFolderOrder: Today's order wins when it changed (or was never carried); Tomorrow-only folders stay after", () => {
  assert.deepEqual(mergeFolderOrder(["a", "b"], ["x", "b"], undefined), ["a", "b", "x"]);
  assert.deepEqual(mergeFolderOrder(["b", "a"], ["a", "x", "b"], ["a", "b"]), ["b", "a", "x"]);
  assert.deepEqual(mergeFolderOrder(["a", "b"], ["b", "x", "a"], ["a", "b"]), ["b", "x", "a"]);
});

test("reconcileCarried: the Planner card carries like any other non-time card", () => {
  const target = {};
  reconcileCarried({ planner: card(["Fix sync"]) }, target, TIME);
  assert.deepEqual(texts(target, "planner"), ["Fix sync"]);
});

test("reconcileCarried: blank text and non-checklist entries are ignored", () => {
  const target = {};
  reconcileCarried({ work: card(["   "]), odd: { type: "other", items: [{ text: "x" }] } }, target, TIME);
  assert.deepEqual(target.work, undefined);
  assert.equal(target.odd, undefined);
});

test("advanceDays (Jump to today): same result as clicking End Day once per day", () => {
  const day0 = { work: card(["A"], ["Done already", true]), morning: card(["Meds"]), planner: card(["Fix sync"]) };
  const day1 = { work: card(["Planned for day 1"]) };                   // planned via "Plan tomorrow"
  const chain = [day0, day1, {}, {}, {}];                              // 4 days behind
  const target = advanceDays(chain, TIME);

  assert.equal(target, chain[4]);
  assert.deepEqual(texts(target, "work"), ["A", "Planned for day 1"]);
  assert.deepEqual(texts(target, "planner"), ["Fix sync"]);
  assert.equal(target.morning, undefined);                             // time cards never carry
});

test("advanceDays: an item finished partway through the gap doesn't reach the target", () => {
  const day0 = { work: card(["A"], ["B"]) };
  const day1 = {};
  advanceDays([day0, day1], TIME);       // day 1 now holds carried copies of A and B...
  day1.work.items.find((i) => i.text === "A").done = true; // ...and A got ticked off on day 1
  const target = advanceDays([day1, {}], TIME);
  assert.deepEqual(texts(target, "work"), ["B"]);
});

// ---------------------------------------------------------------- drawer recurrence

test("monthly recurrence keeps its day-of-month instead of drifting (Jan 31 -> Feb 28 -> Mar 31)", () => {
  assert.equal(fastForwardTargetDate("2027-01-31", "monthly", "2027-01-31", 31), "2027-02-28");
  assert.equal(fastForwardTargetDate("2027-02-28", "monthly", "2027-02-28", 31), "2027-03-31");
  // catching up after a long gap lands on the next future occurrence with the original day
  assert.equal(fastForwardTargetDate("2027-01-31", "monthly", "2027-05-01", 31), "2027-05-31");
});

test("yearly recurrence from Feb 29 clamps in non-leap years and returns in leap years", () => {
  assert.equal(fastForwardTargetDate("2028-02-29", "yearly", "2028-02-29", 29), "2029-02-28");
  assert.equal(fastForwardTargetDate("2031-02-28", "yearly", "2031-02-28", 29), "2032-02-29");
});

test("daily and weekly recurrence jump straight past the landing date", () => {
  assert.equal(fastForwardTargetDate("2026-12-01", "daily", "2026-12-18"), "2026-12-19");
  assert.equal(fastForwardTargetDate("2026-12-01", "weekly", "2026-12-18"), "2026-12-22");
});

// ---------------------------------------------------------------- sync status dot

test("deriveSyncState: connecting, synced, syncing, and the failure cases", () => {
  const base = { signedIn: true, online: true, inFlight: 0, owed: 0, listenError: false };
  assert.equal(deriveSyncState({ ...base, signedIn: false }), "connecting");
  assert.equal(deriveSyncState(base), "synced");
  assert.equal(deriveSyncState({ ...base, inFlight: 1, owed: 1 }), "syncing");
  assert.equal(deriveSyncState({ ...base, owed: 2 }), "error");                      // owed and nothing in flight: a push failed
  assert.equal(deriveSyncState({ ...base, online: false, inFlight: 1, owed: 1 }), "error"); // offline writes never resolve
  assert.equal(deriveSyncState({ ...base, online: false }), "synced");               // offline but nothing to send
  assert.equal(deriveSyncState({ ...base, listenError: true }), "error");            // e.g. permission denied
});

// ---------------------------------------------------------------- templates sync

test("templates round-trip through the Firestore doc shape, including awkward names", () => {
  const t = { "Morning routine": ["Meds", "Coffee"], "a.b/c": ["x"], "__odd__": [] };
  const doc = storage.templatesToDoc(t);
  assert.ok(Array.isArray(doc.list));
  assert.deepEqual(storage.templatesFromDoc(doc), t);
  assert.deepEqual(storage.templatesFromDoc(undefined), {});
  assert.deepEqual(storage.templatesFromDoc({ list: [{ name: "", items: ["x"] }, { name: "ok", items: "nope" }] }), { ok: [] });
});

test("mergeTemplates keeps both sides' templates; remote wins on a name clash", () => {
  const merged = storage.mergeTemplates({ mine: ["a"], both: ["local"] }, { theirs: ["b"], both: ["remote"] });
  assert.deepEqual(merged, { mine: ["a"], theirs: ["b"], both: ["remote"] });
});
