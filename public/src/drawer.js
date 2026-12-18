// Today-only deferred/recurring item queue: stash an item now, land it on a
// target date. Lands via state.mutate()/mutateBullets() directly rather than
// reaching into card internals.

import { wireFolderComplete } from "./autocomplete.js";
import { DRAWER_KEY, loadJSON, saveJSON, getPlannerDate, ymd } from "./storage.js";
import * as state from "./state.js";
import { parseEntries, expandTargets, displayFolder, capFirst } from "./parsing.js";
import { el } from "./dom.js";
import { placeItem, cardAliases } from "./cards.js";

function readDrawer() { return loadJSON(DRAWER_KEY, []); }
function writeDrawer(items) { saveJSON(DRAWER_KEY, items); }
function drawerId() { return `drw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

// Month/year steps keep the ORIGINAL day-of-month, clamped to the length of the
// month they land in. Plain setMonth() overflows instead (Jan 31 + 1 month =
// Mar 3) and the drift is permanent: the item would then recur on the 3rd.
function addMonthsClamped(ds, months, anchorDay) {
  const [y, m] = ds.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12), nm = total % 12;
  const lastDay = new Date(ny, nm + 1, 0).getDate();
  return ymd(new Date(ny, nm, Math.min(anchorDay, lastDay)));
}
function advanceDateOnce(ds, repeat, anchorDay) {
  const day = anchorDay || Number(ds.slice(8, 10));
  if (repeat === "monthly") return addMonthsClamped(ds, 1, day);
  if (repeat === "yearly") return addMonthsClamped(ds, 12, day);
  const d = new Date(ds + "T00:00:00");
  if (repeat === "daily") d.setDate(d.getDate() + 1);
  else if (repeat === "weekly") d.setDate(d.getDate() + 7);
  return ymd(d);
}
// Loop until strictly past the landing date: a recurring item lands once per
// catch-up and jumps straight to its next future occurrence.
export function fastForwardTargetDate(targetDate, repeat, ds, anchorDay) {
  let next = targetDate, guard = 0;
  while (next <= ds && guard++ < 10000) next = advanceDateOnce(next, repeat, anchorDay);
  return next;
}

// Returns false if neither a checklist nor bullets card with this key exists
// (e.g. a stale cardKey from a past HTML edit) — the item is left in the
// drawer to retry on the next load.
function landItem(item) {
  return !!placeItem(item.cardKey, { text: item.text, folder: item.folder, priority: item.priority, count: item.count });
}

// On-or-before catch-up: an item lands the first time today's date reaches or
// passes its target date. Non-recurring items are dropped once landed;
// recurring items stay, fast-forwarded past today.
export function processDrawerForDate(ds) {
  const items = readDrawer();
  if (!items.length) return;
  const remaining = [];
  let changed = false;
  items.forEach(item => {
    const due = item.targetDate <= ds && item.lastLandedDate !== ds;
    if (!due) { remaining.push(item); return; }
    if (!landItem(item)) { remaining.push(item); return; }
    changed = true;
    if (item.repeat && item.repeat !== "none") {
      item.lastLandedDate = ds;
      item.targetDate = fastForwardTargetDate(item.targetDate, item.repeat, ds, item.anchorDay);
      remaining.push(item);
    }
  });
  if (changed) writeDrawer(remaining);
}

export function refreshDrawerBadge() {
  const n = readDrawer().length;
  document.querySelectorAll("[data-drawer-badge]").forEach(b => { b.textContent = String(n); });
}

// Live-sync the drawer badge/list when the partner's device changes it remotely.
export function handleDrawerRemoteChange() {
  refreshDrawerBadge();
  const overlay = document.querySelector("[data-drawer-overlay]");
  if (overlay && !overlay.classList.contains("hidden")) {
    renderDrawerList(overlay.querySelector("[data-drawer-list]"));
  }
}

function renderDrawerList(list) {
  if (!list) return;
  list.innerHTML = "";
  const items = readDrawer().slice().sort((a, b) => a.targetDate < b.targetDate ? -1 : a.targetDate > b.targetDate ? 1 : 0);
  items.forEach(item => {
    const li = el("li", "flex justify-between items-center gap-3");
    const left = el("div", "flex flex-col");
    const label = el("span", "font-sec", [item.text, item.count >= 2 ? `x${item.count}` : "", item.priority ? "!".repeat(item.priority) : ""].filter(Boolean).join(" "));
    const meta = el("span", "text-muted font-sec text-sm",
      `${item.targetDate} · ${displayFolder(item.cardKey)}${item.folder ? ` / ${displayFolder(item.folder)}` : ""}${item.repeat && item.repeat !== "none" ? ` · ${capFirst(item.repeat)}` : ""}`);
    left.append(label, meta);
    const del = el("button", "text-danger hover:opacity-70");
    del.type = "button";
    del.appendChild(el("i", "fa-solid fa-trash"));
    del.addEventListener("click", () => {
      writeDrawer(readDrawer().filter(it => it.id !== item.id));
      renderDrawerList(list);
      refreshDrawerBadge();
    });
    li.append(left, del);
    list.appendChild(li);
  });
}

export function wireDrawerModal() {
  const overlay = document.querySelector("[data-drawer-overlay]");
  if (!overlay) return;

  const form = overlay.querySelector("[data-drawer-form]");
  const textIn = overlay.querySelector("[data-drawer-text]");
  const dateIn = overlay.querySelector("[data-drawer-date]");
  wireFolderComplete(textIn);
  const errorEl = overlay.querySelector("[data-drawer-error]");
  const repeatToggle = overlay.querySelector("[data-drawer-repeat-toggle]");
  const repeatSelect = overlay.querySelector("[data-drawer-repeat-select]");
  const list = overlay.querySelector("[data-drawer-list]");

  function openOverlay() { renderDrawerList(list); overlay.classList.remove("hidden"); textIn?.focus(); }
  function closeOverlay() { overlay.classList.add("hidden"); }

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("[data-drawer-close]")) closeOverlay();
  });

  repeatToggle?.addEventListener("change", () => {
    repeatSelect?.classList.toggle("hidden", !repeatToggle.checked);
  });

  overlay.querySelectorAll("[data-open-picker]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (dateIn && typeof dateIn.showPicker === "function") dateIn.showPicker();
      else dateIn?.focus();
    });
  });

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = (textIn?.value || "").trim();
    const targetDate = dateIn?.value || "";

    // The same typing rules as everywhere: "Take meds @am; buy a gift @shopping #ideas".
    // Each item must name its card; each (card, folder) it names becomes one entry.
    const entries = parseEntries(raw, { routes: cardAliases() }).filter((en) => !en.del);
    const problem = !targetDate ? "Pick a target date."
      : (!entries.length || entries.some((en) => !en.text)) ? "Type something to stash."
      : entries.some((en) => !en.routes.length) ? "Name a card for each item, e.g. @am or @shopping."
      : "";
    if (problem) {
      if (errorEl) { errorEl.textContent = problem; errorEl.classList.remove("hidden"); }
      return;
    }
    errorEl?.classList.add("hidden");

    const createdAt = new Date().toISOString();
    const fresh = entries.flatMap((en) => expandTargets(en, null, state.TIME_KEYS).map(({ cardKey, folder }) => ({
      id: drawerId(), rawText: raw, text: capFirst(en.text), cardKey, folder,
      ...(en.priority ? { priority: en.priority } : {}),
      ...(en.count >= 2 ? { count: en.count } : {}),
      targetDate, anchorDay: Number(targetDate.slice(8, 10)), targetTime: null,
      repeat: repeatToggle?.checked ? (repeatSelect?.value || "daily") : "none",
      lastLandedDate: null,
      createdAt,
    })));
    writeDrawer([...readDrawer(), ...fresh]);

    form.reset();
    repeatSelect?.classList.add("hidden");
    processDrawerForDate(ymd(getPlannerDate(state.getOffset())));
    renderDrawerList(list);
    refreshDrawerBadge();
  });

  document.querySelectorAll("[data-drawer-open-list]").forEach(trigger => {
    trigger.addEventListener("click", openOverlay);
  });

  refreshDrawerBadge();
}
