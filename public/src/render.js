// Rebuilds one card's <ul> from state on every change (no diffing). list.js
// wires all behavior via delegated listeners on the card root, so a full
// rebuild here never has to reattach per-item handlers.

import { TIME_KEYS, getCard, getCardFolders, getBulletItems, getFolderCollapsed, ensureIds } from "./state.js";
import { displayFolder, sortByPriority } from "./parsing.js";
import { el, svgCheck } from "./dom.js";
import { isCounter, progressOf } from "./counter.js";

export function renderCard(root) {
  if (!root) return;
  const checkable = root.matches("[data-checklist]");
  const cardKey = root.dataset.key;
  const list = root.querySelector(checkable ? "[data-checklist-list]" : "[data-bullets-list]");
  if (!cardKey || !list) return;

  const isTimeCard = TIME_KEYS.includes(cardKey);
  const items = checkable ? (getCard(cardKey)?.items || []) : getBulletItems(cardKey);
  ensureIds(items);

  list.innerHTML = "";

  if (isTimeCard) {
    sortByPriority(items).forEach(item => list.appendChild(buildRow(item, { checkable, cardKey, folder: "" })));
    updateClearCheckedVisibility(root);
    return;
  }

  // Folder order: persisted registry first (checklist cards only — bullets have
  // no persisted empty-folder registry, matching the pre-rewrite app), then any
  // folder discovered in items that isn't registered yet, in first-seen order.
  const order = checkable ? getCardFolders(cardKey).slice() : [];
  items.forEach(it => {
    const f = it.folder || "";
    if (!order.includes(f)) order.push(f);
  });
  if (!order.includes("")) order.push("");

  order.forEach(folderKey => {
    const inFolder = items.filter(it => (it.folder || "") === folderKey);
    const header = buildFolderHeader(cardKey, folderKey, inFolder.length);
    if (folderKey === "" && inFolder.length === 0) header.classList.add("hidden");
    list.appendChild(header);

    const collapsed = getFolderCollapsed(cardKey, folderKey);
    // Non-time checklist cards sink checked items to the bottom of their own
    // folder group; bullets have no checked state; time cards never reach here.
    // Within a folder the urgent items come first, then high, then the rest; each
    // tier keeps its own order, so dragging only reorders within a tier.
    const ranked = sortByPriority(inFolder);
    const ordered = checkable
      ? [...ranked.filter(it => !it.done), ...ranked.filter(it => it.done)]
      : ranked;
    ordered.forEach(item => {
      const row = buildRow(item, { checkable, cardKey, folder: folderKey });
      if (collapsed) row.classList.add("hidden");
      list.appendChild(row);
    });
  });

  updateClearCheckedVisibility(root);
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
  const header = el("li", "mt-4 px-3 py-1 flex items-center justify-between bg-white/70 cursor-grab");
  header.setAttribute("data-folder-header", folderKey || "__none");
  header.draggable = true;

  const left = el("div", "flex items-center gap-2");
  const caret = el("i", "fa-solid fa-caret-up collapseFolderCaret text-neutral hover:cursor-pointer");
  const name = el("span", "font-sec font-bold text-accents", folderKey ? displayFolder(folderKey) : "Unfiled");
  left.append(caret, name);

  const countEl = el("span", "text-sm text-accents/60", String(count));
  countEl.setAttribute("data-count", "1");
  header.append(left, countEl);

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

function buildPriorityMarker(item) {
  const level = Math.min(item.priority || 0, 2);
  const mark = el("button", `-mt-0.5 h-8 w-7 shrink-0 rounded-md flex items-center justify-center transition-colors ${level ? "text-red-500" : "text-neutral/25 hover:text-neutral/60"}`);
  mark.type = "button";
  mark.title = PRIORITY_TITLE[level];
  mark.setAttribute("data-role", "priority");
  for (let i = 0; i < Math.max(level, 1); i++) mark.append(el("i", "fa-solid fa-exclamation"));
  return mark;
}

function buildRow(item, { checkable, cardKey, folder }) {
  // Everything lines up with the FIRST line of the label (text-xl = a 28px line),
  // so a wrapped item keeps its handle, checkbox and buttons beside its first
  // line instead of floating next to the middle of the text.
  const li = el("li", "mt-3 flex items-start gap-2 px-3");
  li.dataset.folder = folder;
  li.dataset.itemId = item.id;
  li.draggable = true;

  const handle = el("span", "ml-1 cursor-grab select-none text-accents/60 leading-7", "⋮⋮");
  handle.setAttribute("data-handle", "1");

  // top-1: Borel's letters sit about 4px high in their line box, so without the nudge
  // the text reads higher than the checkbox and buttons, which are centred on it.
  const labelEl = el("span", "relative top-1 flex-1 text-accents font-bold tracking-wide text-xl font-sec", item.text);
  labelEl.setAttribute("data-role", "label");

  const edit = el("button", "-mt-0.5 px-2 py-1 rounded-md text-accents/80 hover:text-white hover:bg-neutral transition-colors", "✎");
  edit.type = "button"; edit.title = "Edit"; edit.setAttribute("data-role", "edit");

  const del = el("button", "-mt-0.5 px-2 py-1 rounded-md text-red-400 hover:text-white hover:bg-neutral transition-colors", "✕");
  del.type = "button"; del.title = `Remove "${item.text}"`; del.setAttribute("data-role", "delete");

  if (checkable) {
    const row = el("label", "flex items-start gap-3 flex-1");
    const inputId = `cb-${item.id}`;
    row.setAttribute("for", inputId);

    const cb = el("input", "sr-only");
    cb.type = "checkbox";
    cb.id = inputId;
    cb.checked = !!item.done;
    cb.setAttribute("data-role", "checkbox");

    const boxWrap = el("span", "relative inline-flex items-center justify-center w-5 h-5 mt-1");
    const box = el("span", "w-5 h-5 rounded bg-white border-2 border-neutral pointer-events-none");
    box.setAttribute("aria-hidden", "true");
    box.classList.toggle("border-main", !item.done);
    box.classList.toggle("border-accents", !!item.done);

    const icon = svgCheck();
    icon.setAttribute("aria-hidden", item.done ? "false" : "true");
    icon.classList.add("absolute", "pointer-events-none");
    icon.classList.toggle("opacity-0", !item.done);
    icon.classList.toggle("opacity-100", !!item.done);
    boxWrap.append(box, icon);

    // A counter item ("Water x3") shows how far along it is: the box fills from
    // the bottom as times are done, and "1/3" sits after the text.
    let tally = null;
    if (isCounter(item)) {
      const done = progressOf(item);
      if (done > 0 && !item.done) {
        const fill = el("span", "absolute bottom-0.5 left-0.5 right-0.5 rounded-b-sm bg-main/40 pointer-events-none");
        fill.style.height = `${Math.round((done / item.count) * 16)}px`;
        boxWrap.append(fill);
      }
      row.title = `${done}/${item.count} done: click to tick one, shift-click to undo one`;
      tally = el("span", "shrink-0 leading-7 text-sm font-bold text-main tabular-nums", `${done}/${item.count}`);
      tally.setAttribute("data-role", "tally");
    }

    labelEl.classList.toggle("line-through", !!item.done);

    row.append(cb, boxWrap, labelEl);
    li.append(handle, row, ...(tally ? [tally] : []), buildPriorityMarker(item), edit, del);

    if (!TIME_KEYS.includes(cardKey) && item.done) li.classList.add("opacity-30");
  } else {
    li.append(handle, labelEl, buildPriorityMarker(item), edit, del);
  }

  return li;
}
