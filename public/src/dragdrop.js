// Drag-to-reorder within a list, drag-onto-another-item to re-file into that
// item's folder, and drag an item onto a different card to move it there.
// One delegated listener set per list / card (attached once, since render.js
// fully rebuilds the list's children on every change).
// Dropping only works onto another item row or a folder header, not directly
// onto an empty folder's header inside the same list (there's nothing there to
// drop on); dropping anywhere else on a different card appends to that card.

let dragSrc = null;
let dragFromKey = "";
let hotCard = null; // the element currently highlighted as a drop target
let hotClasses = [];

const HOT = ["ring-8", "ring-main"]; // 8px: cards already have a 4px outline that would hide a 4px ring

export function isDragging() { return !!dragSrc; }

// Reset all drag state. Called from the drop handlers as well as dragend: after
// a drop the source row has usually been removed by the re-render, and dragend on
// a detached row never reaches our listeners, which would leave isDragging() stuck
// on (and live sync refreshes blocked) until the next drag.
function endDrag() {
  dragSrc?.classList.remove("opacity-50");
  dragSrc = null;
  dragFromKey = "";
  clearHot();
}

function clearHot() {
  if (hotCard) hotCard.classList.remove(...hotClasses);
  hotCard = null;
}

export function makeSortable(listEl, { onReorder }) {
  const mine = () => !!dragSrc && listEl.contains(dragSrc);

  listEl.addEventListener("dragstart", (e) => {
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
    const li = e.target.closest("li[data-item-id]");
    if (!li) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  });

  listEl.addEventListener("drop", (e) => {
    if (!mine()) return;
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

// Make a whole card (or any element, such as a button standing in for a hidden
// card) accept items dragged from a different card. `hot` overrides the classes
// used to highlight it while an item hovers.
// onDrop(fromCardKey, itemId, target) where target is {} (dropped on empty card
// space: keep the item's own folder, append) or { folder, beforeId | afterId }
// (dropped on a row: take that row's folder and sit next to it) or { folder }
// (dropped on a folder header).
export function makeCardDropTarget(rootEl, cardKey, { onDrop, hot = HOT }) {
  const foreign = () => !!dragSrc && !!dragFromKey && dragFromKey !== cardKey;

  rootEl.addEventListener("dragover", (e) => {
    if (!foreign()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (hotCard !== rootEl) {
      clearHot();
      rootEl.classList.add(...hot);
      hotCard = rootEl;
      hotClasses = hot;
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
