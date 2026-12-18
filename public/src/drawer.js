// Today-only deferred/recurring item queue: stash an item now, land it on a
// target date. Lands via state.mutate()/mutateBullets() directly rather than
// reaching into card internals.

import { DRAWER_KEY, loadJSON, saveJSON, getPlannerDate, ymd } from "./storage.js";
import * as state from "./state.js";
import { parseItemAndTags, normalizeFolderPath, displayFolder, capFirst } from "./parsing.js";
import { el } from "./dom.js";
import { placeItem } from "./cards.js";

function readDrawer() { return loadJSON(DRAWER_KEY, []); }
function writeDrawer(items) { saveJSON(DRAWER_KEY, items); }
function drawerId() { return `drw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

// Reserved tags (#am/#mid/#pm) plus every non-time card's own key/title become
// aliases for its data-key. Time cards are only reachable via am/mid/pm, since
// a drawer item has no "current card" context to infer a folder tag from.
function buildCardAliasMap() {
  const map = new Map([["am", "morning"], ["mid", "daytime"], ["pm", "evening"]]);
  document.querySelectorAll("[data-checklist][data-key],[data-bullets][data-key]").forEach(card => {
    const key = card.dataset.key;
    if (!key || state.TIME_KEYS.includes(key)) return;
    map.set(normalizeFolderPath(key), key);
    const titleText = (card.querySelector("h3")?.firstChild?.textContent || "").trim();
    const slug = normalizeFolderPath(titleText);
    if (slug) map.set(slug, key);
  });
  return map;
}

// The first tag that resolves via the alias map becomes the destination card;
// if that card supports folders, the next tag (if any) is the sub-folder.
function resolveDrawerTarget(raw, aliasMap) {
  const { text, folders } = parseItemAndTags(raw, { isTimeCard: false });
  let cardKey = null, folder = "";
  for (const tag of folders) {
    if (!cardKey) {
      const resolved = aliasMap.get(tag);
      if (resolved) { cardKey = resolved; continue; }
    } else if (!state.TIME_KEYS.includes(cardKey) && !folder) {
      folder = tag;
    }
  }
  return { text: capFirst(text), cardKey, folder };
}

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
  return !!placeItem(item.cardKey, { text: item.text, folder: item.folder });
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
    const label = el("span", "text-neutral font-sec", item.text);
    const meta = el("span", "text-neutral/60 font-sec text-sm",
      `${item.targetDate} · ${displayFolder(item.cardKey)}${item.folder ? ` / ${displayFolder(item.folder)}` : ""}${item.repeat && item.repeat !== "none" ? ` · ${capFirst(item.repeat)}` : ""}`);
    left.append(label, meta);
    const del = el("button", "text-red-500 hover:text-red-900");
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

  const aliasMap = buildCardAliasMap();
  const form = overlay.querySelector("[data-drawer-form]");
  const textIn = overlay.querySelector("[data-drawer-text]");
  const dateIn = overlay.querySelector("[data-drawer-date]");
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
    const { text, cardKey, folder } = resolveDrawerTarget(raw, aliasMap);

    if (!targetDate || !text || !cardKey) {
      if (errorEl) {
        errorEl.textContent = !targetDate
          ? "Pick a target date."
          : (!text ? "Type something to stash." : "Add a destination tag (e.g. #am, #shopping).");
        errorEl.classList.remove("hidden");
      }
      return;
    }
    errorEl?.classList.add("hidden");

    const item = {
      id: drawerId(), rawText: raw, text, cardKey, folder,
      targetDate, anchorDay: Number(targetDate.slice(8, 10)), targetTime: null,
      repeat: repeatToggle?.checked ? (repeatSelect?.value || "daily") : "none",
      lastLandedDate: null,
      createdAt: new Date().toISOString(),
    };
    writeDrawer([...readDrawer(), item]);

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
