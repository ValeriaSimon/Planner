// How to drop an item into any card on the page, and how to move one between
// cards. Shared by the drawer (landing a stashed item) and drag-and-drop between
// cards, so neither has to know whether a card is a checklist or a bullets list.

import * as state from "./state.js";
import { norm } from "./parsing.js";

export function cardKind(cardKey) {
  if (document.querySelector(`[data-bullets][data-key="${cardKey}"]`)) return "bullets";
  if (document.querySelector(`[data-checklist][data-key="${cardKey}"]`)) return "checklist";
  return null;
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
// card on this page).
export function placeItem(cardKey, { text, folder = "", done = false }, { skipDuplicate = false, beforeId = null, afterId = null } = {}) {
  const kind = cardKind(cardKey);
  if (!kind) return false;
  const f = state.TIME_KEYS.includes(cardKey) ? "" : (folder || "");
  const n = norm(text);
  const isDup = (it) => !it.done && (it.folder || "") === f && norm(it.text) === n;
  const pos = { beforeId, afterId };

  if (kind === "bullets") {
    if (skipDuplicate && state.getBulletItems(cardKey).some(isDup)) return "duplicate";
    state.mutateBullets(cardKey, (items) => { insertAt(items, { text, folder: f }, pos); });
    return "added";
  }

  if (skipDuplicate && !done && itemsOf(cardKey, kind).some(isDup)) return "duplicate";
  state.mutate(cardKey, (card, { ensureFolder }) => {
    card.items = card.items || [];
    insertAt(card.items, { text, done: !!done, folder: f }, pos);
    if (f) ensureFolder(f);
  });
  return "added";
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
// state unless `folder` says otherwise; `beforeId` / `afterId` pick the position
// in the target. If the target already has the same open item the move just
// removes this copy. Returns true if the item left its card.
export function moveBetweenCards(fromKey, itemId, toKey, { folder, beforeId, afterId } = {}) {
  if (!fromKey || !toKey || fromKey === toKey) return false;
  const fromKind = cardKind(fromKey);
  if (!fromKind || !cardKind(toKey)) return false;

  const item = itemsOf(fromKey, fromKind).find((it) => it.id === itemId);
  if (!item) return false;

  const placed = placeItem(
    toKey,
    { text: item.text, done: !!item.done, folder: folder ?? (item.folder || "") },
    { skipDuplicate: true, beforeId, afterId },
  );
  if (!placed) return false;
  removeItem(fromKey, fromKind, itemId);
  return true;
}
