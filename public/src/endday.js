// End Day: archives today, carries incomplete non-time-card items into
// Tomorrow (see rollover.js), downloads/archives both days, advances the base
// date, and redirects to a refreshed Today. Jump to today does the same carry
// across however many days the planner has fallen behind in one step. Restore
// imports a backup file.

import {
  dayKey, setBaseDate, getPlannerDate, loadLocal, saveJSON, daysBehindToday,
} from "./storage.js";
import * as state from "./state.js";
import { reconcileCarried, advanceDays } from "./rollover.js";
import { getArchiveRootHandle, archiveDay, downloadDayViaHref, setArchiveRootHandle, restoreFromFile } from "./backup.js";
import { pushBaseDateToRemote } from "./firebase-sync.js";

const NAV_DELAY_MS = 350;
let endingDay = false;

export function isEndingDay() { return endingDay; }

export function ensureEmptyDay(offset = 1) {
  const key = dayKey(offset);
  if (localStorage.getItem(key)) return;
  const empty = {};
  document.querySelectorAll("[data-checklist][data-key]").forEach((card) => {
    empty[card.dataset.key] = { type: "checklist", items: [], smoke: false };
  });
  saveJSON(key, empty);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Save the given days (offsets from the current planner date): into the archive
// folder if one is set, otherwise as sequential downloads (the browser needs a
// moment to dispatch each).
async function backupDays(offsets) {
  const archiveRoot = await getArchiveRootHandle();
  if (archiveRoot) {
    for (const offset of offsets) await archiveDay(archiveRoot, offset);
    return;
  }
  for (let i = 0; i < offsets.length; i++) {
    downloadDayViaHref(offsets[i]);
    await sleep(i < offsets.length - 1 ? 200 : 250);
  }
}

// Mirror the new planner date to Firestore, but never let it block navigation:
// offline, setDoc() doesn't reject, it just never resolves, which used to leave
// End Day hanging forever. If the push doesn't land in time, syncBaseDate()
// re-pushes it on the next load (our date is ahead of the server's).
async function settleRemoteBaseDate() {
  await Promise.race([pushBaseDateToRemote().catch(() => { }), sleep(3000)]);
}

async function onEndDay() {
  if (endingDay) return;
  endingDay = true;

  try {
    state.saveNow(); // flush any pending edits before archiving

    const todayKey = dayKey(0);
    const tomorrowKey = dayKey(1);

    ensureEmptyDay(1);
    const todayData = loadLocal(todayKey, {}) || {};
    const tomorrowData = loadLocal(tomorrowKey, {}) || {};

    reconcileCarried(todayData, tomorrowData, state.TIME_KEYS);
    saveJSON(tomorrowKey, tomorrowData);

    await backupDays([0, 1]);

    setBaseDate(getPlannerDate(1));
    await settleRemoteBaseDate();
    setTimeout(() => { location.href = "./today.html"; }, NAV_DELAY_MS);
  } catch (err) {
    console.error("End Day failed:", err);
    endingDay = false;
    alert("End Day didn't finish. Check the console, then try again.");
  }
}

// Jump the planner straight to the real current date. End Day only advances one
// day at a time, so after a long break that meant one click (and two backup
// downloads) per missed day. Here every unfinished item from the days in between
// lands on the real today in one step; Morning/Daytime/Evening lists don't carry,
// same as End Day. The day you're leaving (and the one after it) are backed up
// first; the in-between days stay in localStorage untouched.
async function onJumpToToday() {
  if (endingDay) return;
  const behind = daysBehindToday();
  if (behind <= 0) return;

  const fmt = (d) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const from = getPlannerDate(0), to = getPlannerDate(behind);
  if (!confirm(
    `Jump from ${fmt(from)} to ${fmt(to)}?\n\n` +
    `Unfinished items from the ${behind} day${behind === 1 ? "" : "s"} in between carry over to today ` +
    `(Morning/Daytime/Evening lists don't). ${fmt(from)} is saved as a backup first.`
  )) return;

  endingDay = true;
  try {
    state.saveNow();
    await backupDays([0, 1]);

    // The stored days from the current one up to the real today (missing ones
    // are empty), advanced hop by hop in memory; only the final day is written.
    const chain = [];
    for (let i = 0; i <= behind; i++) chain.push(loadLocal(dayKey(i), {}) || {});
    const target = advanceDays(chain, state.TIME_KEYS);
    target.__lastModified = Date.now();
    saveJSON(dayKey(behind), target);

    setBaseDate(to);
    await settleRemoteBaseDate();
    setTimeout(() => { location.href = "./today.html"; }, NAV_DELAY_MS);
  } catch (err) {
    console.error("Jump to today failed:", err);
    endingDay = false;
    alert("Jump to today didn't finish. Check the console, then try again.");
  }
}

// Shows the "Jump to today" button only while the planner trails the real date.
export function wireJumpToToday() {
  const btn = document.getElementById("jump-to-today");
  if (!btn) return;
  const label = btn.querySelector("[data-jump-label]");

  function refresh() {
    const behind = daysBehindToday();
    btn.classList.toggle("hidden", behind <= 0);
    if (behind > 0 && label) label.textContent = `${behind} day${behind === 1 ? "" : "s"} behind`;
  }
  refresh();
  setInterval(refresh, 60 * 1000); // also catches the planner falling behind at midnight
  document.addEventListener("visibilitychange", refresh);

  btn.addEventListener("click", (e) => {
    e.preventDefault();
    onJumpToToday();
  });
}

export function wireEndDay() {
  document.getElementById("endday")?.addEventListener("click", (e) => {
    e.preventDefault();
    onEndDay();
  });
  document.getElementById("set-archive-folder")?.addEventListener("click", (e) => {
    e.preventDefault();
    setArchiveRootHandle();
  });
}

export function wireRestore() {
  document.getElementById("restore")?.addEventListener("click", async (e) => {
    e.preventDefault();
    try {
      const { ds, isCurrentPage } = await restoreFromFile();
      if (isCurrentPage) location.reload();
      else alert(`Restored ${ds}. Switch to that day to view it.`);
    } catch {
      alert("Restore failed. Pick a valid planner JSON.");
    }
  });
}
