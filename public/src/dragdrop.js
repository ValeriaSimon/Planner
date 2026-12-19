// Drag-to-reorder within a list, drag a folder header to reorder the folders
// (the header takes its rows with it), drag-onto-another-item to re-file into that
// item's folder, and drag an item onto a different card to move it there.
// One delegated listener set per list / card (attached once, since render.js
// fully rebuilds the list's children on every change).
// Dropping only works onto another item row or a folder header, not directly
// onto an empty folder's header inside the same list (there's nothing there to
// drop on); dropping anywhere else on a different card appends to that card.

import { inFolder, moveFolder } from "./parsing.js";

let dragSrc = null;
let dragFromKey = "";
let dragFolder = null; // while a folder header is dragged: that folder's key ("" = Unfiled)
let dragGroup = [];    // ...and its header plus rows, dimmed while they travel
let hotCard = null; // the element currently highlighted as a drop target

// Added to the hovered drop target; what it looks like (a slight grow) is defined
// in input.css, so a card and the Planner corner button can each look right.
const HOT = "drop-hot";

export function isDragging() { return !!dragSrc; }

// Reset all drag state. Called from the drop handlers as well as dragend: after
// a drop the source row has usually been removed by the re-render, and dragend on
// a detached row never reaches our listeners, which would leave isDragging() stuck
// on (and live sync refreshes blocked) until the next drag.
function endDrag() {
  dragSrc?.classList.remove("opacity-50");
  dragGroup.forEach((n) => n.classList.remove("opacity-50"));
  dragSrc = null;
  dragFromKey = "";
  dragFolder = null;
  dragGroup = [];
  clearHot();
}

const headerKey = (h) => (h.dataset.folderHeader === "__none" ? "" : h.dataset.folderHeader);

// The folder whatever is under the pointer belongs to: a header's own, or the
// folder of a row. null for anything else (the list's padding, say).
function folderAt(target) {
  const h = target.closest("li[data-folder-header]");
  if (h) return { key: headerKey(h), header: h };
  const row = target.closest("li[data-item-id]");
  return row ? { key: row.dataset.folder || "", header: null } : null;
}

function clearHot() {
  hotCard?.classList.remove(HOT);
  hotCard = null;
}

// onReorder(movedId, newFolder, orderedIds) after a row is dropped;
// onReorderFolders(order) after a folder is, with every folder key in its new order.
export function makeSortable(listEl, { onReorder, onReorderFolders }) {
  const mine = () => !!dragSrc && listEl.contains(dragSrc);
  const headers = () => [...listEl.querySelectorAll("li[data-folder-header]")];

  listEl.addEventListener("dragstart", (e) => {
    const header = e.target.closest("li[data-folder-header]");
    if (header) {
      if (e.target.closest("button,input,[contenteditable='true']")) { e.preventDefault(); return; }
      const key = headerKey(header);
      dragSrc = header;
      dragFolder = key;
      dragFromKey = header.closest("[data-key]")?.dataset.key || "";
      // its rows, and its subfolders with theirs
      dragGroup = [
        ...headers().filter((h) => inFolder(headerKey(h), key)),
        ...[...listEl.querySelectorAll("li[data-item-id]")].filter((r) => inFolder(r.dataset.folder || "", key)),
      ];
      dragGroup.forEach((n) => n.classList.add("opacity-50"));
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", `folder:${key}`);
      return;
    }

    const li = e.target.closest("li[data-item-id]");
    if (!li) { e.preventDefault(); return; }
    const label = li.querySelector('[data-role="label"]');
    if (label?.isContentEditable || e.target.closest("button,input,[contenteditable='true']")) {
      e.preventDefault();
      return;
    }
    dragSrc = li;
    dragFromKey = li.closest("[data-key]")?.dataset.key || "";
    li.classList.add("opacity-50");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", li.dataset.itemId);
  });

  listEl.addEventListener("dragover", (e) => {
    if (!mine()) return; // another card's item: the card-level handler takes it
    if (dragFolder !== null) {
      const over = folderAt(e.target);
      const move = over && moveFolder(headers().map(headerKey), dragFolder, over.key);
      if (!move) { clearHot(); return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const target = headers().find((h) => headerKey(h) === move.target);
      if (target && hotCard !== target) { clearHot(); target.classList.add(HOT); hotCard = target; }
      return;
    }
    const li = e.target.closest("li[data-item-id]");
    if (!li) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  });

  listEl.addEventListener("dragleave", (e) => {
    if (dragFolder !== null && !listEl.contains(e.relatedTarget)) clearHot();
  });

  listEl.addEventListener("drop", (e) => {
    if (!mine()) return;
    if (dragFolder !== null) {
      // Dropped on another folder (its header or one of its rows): the dragged
      // folder takes that folder's place, after it when moving down, before it
      // when moving up. A subfolder only moves among its siblings.
      const over = folderAt(e.target);
      const move = over && moveFolder(headers().map(headerKey), dragFolder, over.key);
      if (!move) return;
      e.preventDefault();
      endDrag();
      onReorderFolders?.(move.order);
      return;
    }
    const li = e.target.closest("li[data-item-id]");
    if (!li || dragSrc === li) return;
    e.preventDefault();

    const src = dragSrc;
    const items = [...listEl.children];
    const from = items.indexOf(src);
    const to = items.indexOf(li);
    if (from < to) listEl.insertBefore(src, li.nextSibling); else listEl.insertBefore(src, li);

    // New folder = whichever header this row now sits under (empty for time
    // cards, which never have folder headers at all).
    let p = src.previousElementSibling;
    let newFolder = "";
    while (p) {
      if (p.hasAttribute("data-folder-header")) {
        newFolder = p.dataset.folderHeader === "__none" ? "" : p.dataset.folderHeader;
        break;
      }
      p = p.previousElementSibling;
    }

    const orderedIds = [...listEl.querySelectorAll("li[data-item-id]")].map(n => n.dataset.itemId);
    const movedId = src.dataset.itemId;
    endDrag();
    onReorder(movedId, newFolder, orderedIds);
  });

  listEl.addEventListener("dragend", endDrag);
}

// Let an element that stands in for an item (a bulb of the light garland) be dragged
// onto another card like a row can be. It carries the item named in its
// data-item-id; with none (an empty bulb) there is nothing to drag.
export function makeItemDragSource(node, fromKey) {
  node.addEventListener("dragstart", (e) => {
    if (!node.dataset.itemId) { e.preventDefault(); return; }
    dragSrc = node;
    dragFromKey = fromKey;
    dragFolder = null;
    dragGroup = [];
    node.classList.add("opacity-50");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", node.dataset.itemId);
  });
  node.addEventListener("dragend", endDrag);
}

// Make a whole card (or any element, such as a button standing in for a hidden
// card) accept items dragged from a different card.
// onDrop(fromCardKey, itemId, target) where target is {} (dropped on empty card
// space: keep the item's own folder, append) or { folder, beforeId | afterId }
// (dropped on a row: take that row's folder and sit next to it) or { folder }
// (dropped on a folder header).
export function makeCardDropTarget(rootEl, cardKey, { onDrop }) {
  const foreign = () => !!dragSrc && dragFolder === null && !!dragFromKey && dragFromKey !== cardKey;

  rootEl.addEventListener("dragover", (e) => {
    if (!foreign()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (hotCard !== rootEl) {
      clearHot();
      rootEl.classList.add(HOT);
      hotCard = rootEl;
    }
  });

  rootEl.addEventListener("dragleave", (e) => {
    if (hotCard === rootEl && !rootEl.contains(e.relatedTarget)) clearHot();
  });

  rootEl.addEventListener("drop", (e) => {
    if (!foreign()) return;
    e.preventDefault();

    const target = {};
    const row = e.target.closest("li[data-item-id]");
    const header = e.target.closest("li[data-folder-header]");
    if (row && rootEl.contains(row)) {
      const r = row.getBoundingClientRect();
      target.folder = row.dataset.folder || "";
      if (e.clientY > r.top + r.height / 2) target.afterId = row.dataset.itemId;
      else target.beforeId = row.dataset.itemId;
    } else if (header && rootEl.contains(header)) {
      target.folder = header.dataset.folderHeader === "__none" ? "" : header.dataset.folderHeader;
    }

    const fromKey = dragFromKey;
    const itemId = dragSrc.dataset.itemId;
    endDrag();
    onDrop(fromKey, itemId, target);
  });
}

// ---- Dragging out of a popup, and the mouse wheel while dragging ----

// A popup's backdrop covers the cards behind it. While an item is dragged out of a
// popup, the backdrop lets the pointer through (the popup's own sheet still takes
// drops, so items can be reordered and re-filed inside it as usual). Once the pointer
// is off the sheet the popup fades so the cards show; back over it, it returns.
// Applied a tick after dragstart: changing the layout inside dragstart can cancel the drag.
const THROUGH = "dragging-out";

document.addEventListener("dragstart", (e) => {
  const popup = e.target.closest?.(".popup");
  if (!popup) return;
  setTimeout(() => { if (dragSrc) popup.classList.add(THROUGH); }, 0);
});

document.addEventListener("dragover", (e) => {
  const popup = document.querySelector(`.${THROUGH}`);
  if (popup) popup.classList.toggle("away", !e.target.closest?.(".sheet"));
}, true);

function restorePopups() {
  document.querySelectorAll(`.${THROUGH}`).forEach((p) => p.classList.remove(THROUGH, "away"));
}
document.addEventListener("dragend", restorePopups);
document.addEventListener("drop", () => setTimeout(restorePopups, 0));

// The mouse wheel scrolls whatever scrollable thing is under the pointer while an
// item is being dragged (the browser only edge-scrolls during a drag). Wheel events
// are not delivered during a native drag in every browser; where they are, this makes
// them work, and the edge-scrolling still does either way.
let lastOver = null;
document.addEventListener("dragover", (e) => { lastOver = e.target; }, true);
document.addEventListener("wheel", (e) => {
  if (!dragSrc) return;
  let n = lastOver instanceof Element ? lastOver : null;
  while (n && n !== document.body) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) break;
    n = n.parentElement;
  }
  e.preventDefault();
  (n && n !== document.body ? n : document.scrollingElement).scrollBy({ top: e.deltaY });
}, { passive: false });
