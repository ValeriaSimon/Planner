// How to drop an item into any card on the page, and how to move one between
// cards. Shared by the drawer (landing a stashed item), drag-and-drop between
// cards, "@card" routing and quick-add, so none of them has to know whether a card
// is a checklist or a bullets list.

import * as state from "./state.js";
import { norm, capFirst, normalizeFolderPath, displayFolder, expandTargets } from "./parsing.js";
import { setCount, remainingCount } from "./counter.js";

export function cardKind(cardKey) {
  if (document.querySelector(`[data-bullets][data-key="${cardKey}"]`)) return "bullets";
  if (document.querySelector(`[data-checklist][data-key="${cardKey}"]`)) return "checklist";
  return null;
}

const CARD_SELECTOR = "[data-checklist][data-key],[data-bullets][data-key]";

function cardTitle(cardEl) {
  return (cardEl.querySelector("h3")?.firstChild?.textContent || "").trim();
}

// What "@card" can name, on this page: every non-time card by its data-key and by
// its heading ("@work", "@planner"), plus the time cards' short names @am / @mid /
// @pm. The one definition of "@card" for every place an item is typed. Read from
// the page each time, so a card added to the HTML is routable with no other change.
export function cardAliases() {
  const map = new Map([["am", "morning"], ["mid", "daytime"], ["pm", "evening"]]);
  document.querySelectorAll(CARD_SELECTOR).forEach((cardEl) => {
    const key = cardEl.dataset.key;
    if (!key || state.TIME_KEYS.includes(key)) return;
    map.set(normalizeFolderPath(key), key);
    const slug = normalizeFolderPath(cardTitle(cardEl));
    if (slug) map.set(slug, key);
    // Old or short names a card still answers to (data-alias="groceries").
    (cardEl.dataset.alias || "").split(/\s+/).filter(Boolean).forEach((a) => map.set(normalizeFolderPath(a), key));
  });
  return map;
}

// Every card on the page, in page order, as { key, title } (for "which card?").
export function cardChoices() {
  return [...document.querySelectorAll(CARD_SELECTOR)].map((cardEl) => ({
    key: cardEl.dataset.key,
    title: cardTitle(cardEl) || displayFolder(cardEl.dataset.key),
  }));
}

function itemsOf(cardKey, kind) {
  return kind === "bullets" ? state.getBulletItems(cardKey) : (state.getCard(cardKey)?.items || []);
}

// Insert at the end, or next to an existing item (by id) when asked to.
function insertAt(items, entry, { beforeId, afterId }) {
  let idx = items.length;
  if (beforeId) {
    const i = items.findIndex((it) => it.id === beforeId);
    if (i >= 0) idx = i;
  } else if (afterId) {
    const i = items.findIndex((it) => it.id === afterId);
    if (i >= 0) idx = i + 1;
  }
  items.splice(idx, 0, entry);
}

// Add an item to a card. Time cards have no folders, so the folder is dropped
// there. Returns "added", "duplicate" (skipDuplicate and an open item with the
// same text and folder is already there; nothing was added) or false (no such
// card on this page). `count` / `progress` make it a counter item (counter.js);
// a bullets card has no checkboxes, so what is left to do goes into its text
// instead ("Water x2"), and nothing typed is lost.
export function placeItem(cardKey, { text, folder = "", done = false, priority = 0, count = 0, progress = 0 }, { skipDuplicate = false, beforeId = null, afterId = null } = {}) {
  const kind = cardKind(cardKey);
  if (!kind) return false;
  const extra = priority ? { priority } : {};
  if (kind === "bullets") {
    const left = remainingCount({ count, progress, done });
    if (left) text = `${text} x${left}`;
  } else if (count >= 2) {
    extra.count = count;
    if (progress > 0 && !done) extra.progress = progress;
  }
  const f = state.TIME_KEYS.includes(cardKey) ? "" : (folder || "");
  const n = norm(text);
  const isDup = (it) => !it.done && (it.folder || "") === f && norm(it.text) === n;
  const pos = { beforeId, afterId };

  if (kind === "bullets") {
    if (skipDuplicate && state.getBulletItems(cardKey).some(isDup)) return "duplicate";
    state.mutateBullets(cardKey, (items) => { insertAt(items, { text, folder: f, ...extra }, pos); });
    return "added";
  }

  if (skipDuplicate && !done && itemsOf(cardKey, kind).some(isDup)) return "duplicate";
  state.mutate(cardKey, (card, { ensureFolder }) => {
    card.items = card.items || [];
    insertAt(card.items, { text, done: !!done, folder: f, ...extra }, pos);
    if (f) ensureFolder(f);
  });
  return "added";
}

// Put one typed entry ({ text, folders, priority, count }) into a card: the text once per folder
// (or once, unfiled), skipping an open duplicate (time cards allow repeats). With
// no text it just creates the folders, which only checklist cards keep when empty.
// Returns how many items were added.
export function placeEntry(cardKey, { text, folders = [], priority = 0, count = 0 }) {
  const isTime = state.TIME_KEYS.includes(cardKey);
  if (!text) {
    if (!isTime && folders.length && cardKind(cardKey) === "checklist") {
      state.mutate(cardKey, (card, { ensureFolder }) => folders.forEach((f) => ensureFolder(f)));
    }
    return 0;
  }
  let added = 0;
  for (const { folder } of expandTargets({ folders }, cardKey, state.TIME_KEYS)) {
    if (placeItem(cardKey, { text: capFirst(text), folder, priority, count }, { skipDuplicate: !isTime }) === "added") added++;
  }
  return added;
}

function removeItem(cardKey, kind, itemId) {
  const drop = (items) => {
    const i = items.findIndex((it) => it.id === itemId);
    if (i >= 0) items.splice(i, 1);
  };
  if (kind === "bullets") state.mutateBullets(cardKey, drop);
  else state.mutate(cardKey, (card) => { card.items = card.items || []; drop(card.items); });
}

// Move an item from one card to another: add it to the target first (so a failure
// can't lose it), then remove it from the source. Keeps its folder and checked
// state, priority and count (with its progress) unless `folder` / `priority` /
// `count` say otherwise; `beforeId` / `afterId` pick the position
// in the target. If the target already has the same open item the move just
// removes this copy. Returns true if the item left its card.
export function moveBetweenCards(fromKey, itemId, toKey, { folder, priority, count, beforeId, afterId } = {}) {
  if (!fromKey || !toKey || fromKey === toKey) return false;
  const fromKind = cardKind(fromKey);
  if (!fromKind || !cardKind(toKey)) return false;

  const item = itemsOf(fromKey, fromKind).find((it) => it.id === itemId);
  if (!item) return false;

  const moved = { ...item };
  if (count !== undefined) setCount(moved, count);
  const placed = placeItem(
    toKey,
    { text: item.text, done: !!moved.done, folder: folder ?? (item.folder || ""), priority: priority ?? (item.priority || 0), count: moved.count || 0, progress: moved.progress || 0 },
    { skipDuplicate: true, beforeId, afterId },
  );
  if (!placed) return false;
  removeItem(fromKey, fromKind, itemId);
  return true;
}
