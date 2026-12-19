// Rebuilds one card's <ul> from state on every change (no diffing). list.js
// wires all behavior via delegated listeners on the card root, so a full
// rebuild here never has to reattach per-item handlers.

import { TIME_KEYS, getCard, getCardFolders, getBulletItems, getFolderCollapsed, ensureIds } from "./state.js";
import { displayFolder, sortByPriority, orderFolders, inFolder, folderDepth, folderLineage } from "./parsing.js";
import { el, svgCheck } from "./dom.js";
import { isCounter, progressOf } from "./counter.js";

// Things that live off a card's items but are drawn elsewhere (the Beba/Bebul light
// garland) subscribe here, and hear about every redraw: fn(cardKey, items).
const afterRender = [];
export function onCardRendered(fn) { afterRender.push(fn); }

export function renderCard(root) {
  if (!root) return;
  const drawn = drawCard(root);
  if (!drawn) return;
  afterRender.forEach((fn) => fn(drawn.cardKey, drawn.items));
}

// Changing a priority would re-sort the row away from under the pointer, so a second
// click lands on whatever moved into its place. While a card's order is held, it is
// drawn in the order it already had; list.js releases it on the next click elsewhere.
const heldOrder = new Map(); // cardKey -> item ids in their on-screen order

export function holdRowOrder(root) {
  const ids = [...root.querySelectorAll("li[data-item-id]")].map((li) => li.dataset.itemId);
  heldOrder.set(root.dataset.key, ids);
}

export function releaseRowOrder(root) {
  if (!heldOrder.delete(root.dataset.key)) return;
  renderCard(root);
}

function rank(cardKey, items) {
  const held = heldOrder.get(cardKey);
  if (!held) return sortByPriority(items);
  const pos = new Map(held.map((id, i) => [id, i]));
  return items
    .map((it, i) => ({ it, at: pos.has(it.id) ? pos.get(it.id) : held.length + i }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.it);
}

function drawCard(root) {
  const checkable = root.matches("[data-checklist]");
  const cardKey = root.dataset.key;
  const list = root.querySelector(checkable ? "[data-checklist-list]" : "[data-bullets-list]");
  if (!cardKey || !list) return null;

  const isTimeCard = TIME_KEYS.includes(cardKey);
  const items = checkable ? (getCard(cardKey)?.items || []) : getBulletItems(cardKey);
  ensureIds(items);

  list.innerHTML = "";

  if (isTimeCard) {
    rank(cardKey, items).forEach(item => list.appendChild(buildRow(item, { checkable, cardKey, folder: "" })));
    updateClearCheckedVisibility(root);
    return { cardKey, items };
  }

  // Folder order: persisted registry first (checklist cards only — bullets have
  // no persisted empty-folder registry, matching the pre-rewrite app), then any
  // folder discovered in items that isn't registered yet, in first-seen order.
  // Subfolders follow their parent's own items.
  const known = checkable ? getCardFolders(cardKey).slice() : [];
  items.forEach(it => known.push(it.folder || ""));
  known.push("");

  orderFolders(known).forEach(folderKey => {
    const own = items.filter(it => (it.folder || "") === folderKey);
    // a folder's count includes what is in its subfolders
    const total = items.filter(it => inFolder(it.folder || "", folderKey)).length;
    const header = buildFolderHeader(cardKey, folderKey, total);
    if (folderKey === "" && total === 0) header.classList.add("hidden");
    // collapsing a folder hides everything inside it, subfolders included
    const lineage = folderLineage(folderKey);
    if (lineage.slice(0, -1).some(f => getFolderCollapsed(cardKey, f))) header.classList.add("hidden");
    list.appendChild(header);

    const collapsed = lineage.some(f => getFolderCollapsed(cardKey, f));
    // Non-time checklist cards sink checked items to the bottom of their own
    // folder group; bullets have no checked state; time cards never reach here.
    // Within a folder the urgent items come first, then high, then the rest; each
    // tier keeps its own order, so dragging only reorders within a tier.
    const ranked = rank(cardKey, own);
    const ordered = checkable
      ? [...ranked.filter(it => !it.done), ...ranked.filter(it => it.done)]
      : ranked;
    ordered.forEach(item => {
      const row = buildRow(item, { checkable, cardKey, folder: folderKey });
      if (collapsed) row.classList.add("hidden");
      indent(row, folderKey);
      list.appendChild(row);
    });
  });

  updateClearCheckedVisibility(root);
  return { cardKey, items };
}

// Each level of subfolder sits a step further in.
function indent(li, folderKey) {
  const depth = folderDepth(folderKey);
  if (depth) li.style.marginLeft = `${depth}rem`;
}

// Shown only when the card is expanded and has at least one checked item.
// Called from renderCard (item list changed) and from the card-collapse
// toggle in day-view.js (collapse state changed, item list didn't).
export function updateClearCheckedVisibility(root) {
  const btn = root.querySelector("[data-clear-checked]");
  if (!btn) return;
  const list = root.querySelector("[data-checklist-list]");
  const collapsed = root.hasAttribute("data-collapsed");
  const anyChecked = !collapsed && !!list?.querySelector('input[data-role="checkbox"]:checked');
  btn.classList.toggle("hidden", !anyChecked);
}

function buildFolderHeader(cardKey, folderKey, count) {
  // Draggable: drag a folder by its header to reorder folders (dragdrop.js).
  const header = el("li", "folder-head");
  header.setAttribute("data-folder-header", folderKey || "__none");
  header.draggable = true;
  indent(header, folderKey);

  const left = el("div", "flex items-center gap-2");
  const caret = el("i", "fa-solid fa-caret-up collapseFolderCaret");
  const name = el("span", "folder-name", displayFolder(folderKey.split(">").pop()));
  left.append(caret, name);

  const countEl = el("span", "folder-count", String(count));
  countEl.setAttribute("data-count", "1");

  // Shopping folders get a "copy" link beside the count: the folder's open items as a
  // plain list, to paste into a message (list.js handles the click).
  const right = el("div", "flex items-center gap-3");
  if (cardKey === "shopping" && count > 0) {
    const copy = el("button", "folder-copy", "Copy");
    copy.type = "button";
    copy.title = "Copy this folder's open items";
    copy.setAttribute("data-role", "copy-folder");
    right.append(copy);
  }
  right.append(countEl);
  header.append(left, right);

  if (getFolderCollapsed(cardKey, folderKey)) {
    caret.classList.remove("fa-caret-up");
    caret.classList.add("fa-caret-down");
    header.setAttribute("data-collapsed", "1");
  }
  return header;
}

// The priority icon at the end of every row, right of the text and before the edit
// and remove buttons: a greyed-out "!" for none, one red "!" for high, two for
// urgent. Clicking it cycles them (list.js). Fixed width, so the buttons line up
// whichever a row has.
const PRIORITY_TITLE = ["No priority: click to set", "High priority: click to change", "Urgent: click to change"];

// The text's last word, its tally and the priority badge go in one no-wrap group, so
// the badge can never wrap onto a row of its own: it always travels with the last word.
// (A last "word" too long to keep whole, a URL say, is left to wrap like the rest.)
// The label holds everything before it; list.js joins the two back up while editing.
function buildRowText(item, labelEl, extras) {
  const m = /^([\s\S]*?)(\S+)$/.exec(item.text);
  const keep = m && m[2].length <= 24;
  labelEl.textContent = keep ? m[1] : item.text;
  const end = el("span", "row-end");
  if (keep) {
    const tail = el("span", `row-label${item.done ? " line-through" : ""}`, m[2]);
    tail.setAttribute("data-role", "label-tail");
    end.append(tail);
  }
  end.append(...extras, buildPriorityMarker(item));
  const text = el("span", "row-text");
  text.append(labelEl, end);
  return text;
}

function buildPriorityMarker(item) {
  const level = Math.min(item.priority || 0, 2);
  const mark = el("button", `row-prio${level ? "" : " none"}`);
  mark.type = "button";
  mark.title = PRIORITY_TITLE[level];
  mark.setAttribute("data-role", "priority");
  for (let i = 0; i < Math.max(level, 1); i++) mark.append(el("i", "fa-solid fa-exclamation"));
  return mark;
}

function buildRow(item, { checkable, cardKey, folder }) {
  // Everything lines up with the FIRST line of the label (the row-* classes in
  // input.css share one line height), so a wrapped item keeps its handle, checkbox
  // and buttons beside its first line instead of floating next to the middle of the text.
  const li = el("li", "row");
  li.dataset.folder = folder;
  li.dataset.itemId = item.id;
  li.draggable = true;

  const handle = el("span", "row-handle", "⋮⋮");
  handle.setAttribute("data-handle", "1");

  // (.row-label nudges the text down a touch: Borel's letters sit high in their line box.)
  const labelEl = el("span", "row-label", item.text);
  labelEl.setAttribute("data-role", "label");

  const edit = el("button", "row-act", "✎");
  edit.type = "button"; edit.title = "Edit"; edit.setAttribute("data-role", "edit");

  const del = el("button", "row-act del", "✕");
  del.type = "button"; del.title = `Remove "${item.text}"`; del.setAttribute("data-role", "delete");

  if (checkable) {
    const row = el("label", "row-check");
    const inputId = `cb-${item.id}`;
    row.setAttribute("for", inputId);

    const cb = el("input", "sr-only");
    cb.type = "checkbox";
    cb.id = inputId;
    cb.checked = !!item.done;
    cb.setAttribute("data-role", "checkbox");

    const boxWrap = el("span", "cbx-wrap");
    const box = el("span", "cbx");
    box.setAttribute("aria-hidden", "true");
    box.classList.toggle("is-done", !!item.done);

    const icon = svgCheck();
    icon.setAttribute("aria-hidden", item.done ? "false" : "true");
    icon.classList.add("cbx-tick", "pointer-events-none");
    icon.classList.toggle("opacity-0", !item.done);
    icon.classList.toggle("opacity-100", !!item.done);
    boxWrap.append(box, icon);

    // A counter item ("Water x3") shows how far along it is: the box fills from
    // the bottom as times are done, and "1/3" sits after the text.
    let tally = null;
    if (isCounter(item)) {
      const done = progressOf(item);
      if (done > 0 && !item.done) {
        const fill = el("span", "cbx-fill");
        fill.style.height = `calc((1.3rem - 4px) * ${(done / item.count).toFixed(3)})`;
        boxWrap.append(fill);
      }
      row.title = `${done}/${item.count} done: click to tick one, shift-click to undo one`;
      tally = el("span", "row-tally", `${done}/${item.count}`);
      tally.setAttribute("data-role", "tally");
    }

    labelEl.classList.toggle("line-through", !!item.done);

    // The text, its tally and the priority badge share one inline flow, so on a
    // wrapped item the badge sits right after the last word.
    const text = buildRowText(item, labelEl, tally ? [tally] : []);
    row.append(cb, boxWrap, text);
    li.append(handle, row, edit, del);

    if (!TIME_KEYS.includes(cardKey) && item.done) li.classList.add("row-done");
  } else {
    li.append(handle, buildRowText(item, labelEl, []), edit, del);
  }

  return li;
}
