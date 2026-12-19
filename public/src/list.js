// Shared checklist + bullets wiring. Checklists have checkboxes and persisted
// empty-folder headers; bullets have neither. Everything else — folder
// filing/deletion, inline edit, drag reorder, "Clear checked" — is identical,
// so both are driven by the same wireList(root, { checkable }).

import * as state from "./state.js";
import { parseEntries, parseItemAndTags, normalizeFolderPath, capFirst, norm, regroupByFolder, inFolder, parentFolder } from "./parsing.js";
import { placeCaretEnd } from "./dom.js";
import { renderCard, holdRowOrder, releaseRowOrder } from "./render.js";
import { makeSortable, makeCardDropTarget } from "./dragdrop.js";
import { moveBetweenCards, cardAliases, placeEntry } from "./cards.js";
import { isCounter, step, setCount } from "./counter.js";
import { wireFolderComplete } from "./autocomplete.js";

export function wireList(root, { checkable }) {
  if (root.__wiredList) return;
  root.__wiredList = true;

  const cardKey = root.dataset.key;
  const form = root.querySelector(checkable ? "[data-checklist-form]" : "[data-bullets-form]");
  const input = root.querySelector(checkable ? "[data-checklist-input]" : "[data-bullets-input]");
  const list = root.querySelector(checkable ? "[data-checklist-list]" : "[data-bullets-list]");
  if (!cardKey || !form || !input || !list) return;

  const isTimeCard = state.TIME_KEYS.includes(cardKey);
  wireFolderComplete(input, { here: cardKey });
  if (checkable) state.registerChecklistCard(cardKey);
  else state.registerBulletCard(cardKey);

  function getItems() {
    return checkable ? (state.getCard(cardKey)?.items || []) : state.getBulletItems(cardKey);
  }

  // fn(items, { ensureFolder, removeFolder, setFolders }) — ensureFolder/removeFolder
  // are no-ops for bullets, which have no persisted empty-folder registry; their
  // folder order is simply the order of their items, so setFolders regroups those.
  function mutateItems(fn) {
    if (checkable) {
      state.mutate(cardKey, (card, helpers) => {
        card.items = card.items || [];
        fn(card.items, helpers);
      });
    } else {
      state.mutateBullets(cardKey, (items) => {
        fn(items, { ensureFolder() {}, removeFolder() {}, setFolders(order) { regroupByFolder(items, order); } });
      });
    }
  }

  // A checked-off item doesn't count as a duplicate: otherwise "Milk" ticked
  // earlier today silently blocks adding "Milk" again until it's cleared.
  function findDup(folder, normText) {
    return getItems().some(it => !it.done && (it.folder || "") === folder && norm(it.text) === normText);
  }

  // `count` (2 or more) makes a counter item on a checklist; a bullets card has
  // no checkboxes, so there it stays in the text ("Water x3").
  function addItem(text, folder = "", priority = 0, count = 0) {
    mutateItems((items, { ensureFolder }) => {
      const item = checkable ? { text, done: false, folder } : { text: count >= 2 ? `${text} x${count}` : text, folder };
      if (priority) item.priority = priority;
      if (checkable && count >= 2) item.count = count;
      items.push(item);
      if (!isTimeCard) ensureFolder(folder);
    });
  }

  function removeItem(itemId) {
    mutateItems((items) => {
      const idx = items.findIndex(it => it.id === itemId);
      if (idx >= 0) items.splice(idx, 1);
    });
  }

  function deleteFolderCommand(rawPath) {
    if (isTimeCard) return;
    const path = normalizeFolderPath(rawPath);

    if (path === "") {
      const hasItems = getItems().some(it => (it.folder || "") === "");
      if (hasItems) { alert('Cannot delete "Unfiled" while it has items.'); return; }
      mutateItems((items, { removeFolder }) => removeFolder(""));
      return;
    }

    // The folder goes along with its subfolders; their items move up to its parent
    // (Unfiled for a top-level folder).
    const registered = checkable ? state.getCardFolders(cardKey) : [];
    const gone = [...new Set([...registered, ...getItems().map(it => it.folder || "")])].filter(f => inFolder(f, path));
    if (!gone.length) return;

    mutateItems((items, { removeFolder }) => {
      const parent = parentFolder(path);
      const keptTexts = new Set(items.filter(it => (it.folder || "") === parent).map(it => norm(it.text)));
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (!inFolder(it.folder || "", path)) continue;
        const n = norm(it.text);
        if (keptTexts.has(n)) items.splice(i, 1);
        else { it.folder = parent; keptTexts.add(n); }
      }
      gone.forEach(removeFolder);
    });
  }

  function submitEntry({ del, text, folders, routes = [], priority = 0, count = 0 }) {
    // "@card" sends the entry to that card (any number of them); whatever names
    // this card, or no card at all, stays here and follows the rules below.
    routes.filter((k) => k !== cardKey).forEach((k) => placeEntry(k, { text, folders, priority, count }));
    if (routes.length && !routes.includes(cardKey)) return;

    if (isTimeCard) { if (text) addItem(capFirst(text), "", priority, count); return; }
    if (del) { deleteFolderCommand(del); return; }

    const haveFolders = folders && folders.length;
    if (!text) {
      if (haveFolders) mutateItems((items, { ensureFolder }) => folders.forEach(f => ensureFolder(f)));
      return;
    }

    const normText = norm(capFirst(text));
    if (haveFolders) {
      folders.forEach(f => { if (!findDup(f, normText)) addItem(capFirst(text), f, priority, count); });
    } else if (!findDup("", normText)) {
      addItem(capFirst(text), "", priority, count);
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = (input.value || "").trim();
    if (!raw) return;
    parseEntries(raw, { isTimeCard, routes: cardAliases() }).forEach(submitEntry);
    input.value = "";
  });

  input.addEventListener("blur", () => { input.value = capFirst(input.value); });

  // --- Inline edit ---

  function startInlineEdit(li, editBtn) {
    const labelEl = li.querySelector('[data-role="label"]');
    if (!labelEl || labelEl.isContentEditable) return;
    const rowLabel = checkable ? li.querySelector("label") : null;
    const cb = checkable ? li.querySelector('input[data-role="checkbox"]') : null;
    const itemId = li.dataset.itemId;
    // The row's text is split in two (render.js: the last word rides with the badge);
    // while editing, the label takes the whole text and the badge group steps aside.
    const head = labelEl.textContent;
    const original = head + (li.querySelector('[data-role="label-tail"]')?.textContent || "");
    labelEl.textContent = original;
    li.classList.add("editing");

    labelEl.contentEditable = "true";
    labelEl.classList.add("outline-none");
    if (checkable) { rowLabel?.removeAttribute("for"); if (cb) cb.disabled = true; }
    labelEl.focus();
    placeCaretEnd(labelEl);

    function cleanup() {
      labelEl.removeEventListener("keydown", onKey);
      labelEl.removeEventListener("blur", commit);
    }

    // cleanup() runs first: committing triggers a full re-render that removes
    // this li (and, if it was focused, synchronously fires blur on labelEl) —
    // without detaching the listeners first, that blur would re-enter commit().
    function commit() {
      cleanup();
      const text = (labelEl.textContent || "").trim();
      if (!text) { removeItem(itemId); return; }

      const parsed = parseItemAndTags(text, { isTimeCard, routes: cardAliases() });
      // Edited down to just "#folder" or "@card" (no text left): keep the original
      // wording and only move it, rather than saving an empty item.
      let newText = capFirst(parsed.text || "") || original;
      // A bullets card has no checkboxes to count on, so an "x3" typed there stays in the text.
      if (!checkable && parsed.count >= 2) newText = `${newText} x${parsed.count}`;
      const destFolder = (!isTimeCard && parsed.folders && parsed.folders.length) ? parsed.folders[0] : null;
      // "@card" sends the item to that card (the first one named; naming this
      // card is a no-op), taking the typed #folder along. Otherwise #folder
      // re-files it within this card.
      const destCard = parsed.routes.find((k) => k !== cardKey) || null;
      const localFolder = destCard ? null : destFolder;

      mutateItems((items, { ensureFolder }) => {
        const item = items.find(it => it.id === itemId);
        if (!item) return;
        item.text = newText;
        // A "!" / "!!" typed into the edit sets the priority; none typed leaves it.
        if (!destCard && parsed.priority) item.priority = parsed.priority;
        // An "x3" typed while editing sets the count ("x1" makes it a plain item again).
        if (!destCard && checkable && parsed.count) setCount(item, parsed.count);
        if (localFolder !== null && String(item.folder || "") !== String(localFolder)) {
          const normText = norm(newText);
          const dupIdx = items.findIndex(it => it.id !== itemId && !it.done && (it.folder || "") === localFolder && norm(it.text) === normText);
          if (dupIdx >= 0) {
            const selfIdx = items.findIndex(it => it.id === itemId);
            if (selfIdx >= 0) items.splice(selfIdx, 1);
          } else {
            item.folder = localFolder;
            ensureFolder(localFolder);
          }
        }
      });
      if (destCard) moveBetweenCards(cardKey, itemId, destCard, { ...(destFolder !== null ? { folder: destFolder } : {}), ...(parsed.priority ? { priority: parsed.priority } : {}), ...(parsed.count ? { count: parsed.count } : {}) });

      root.querySelector(`[data-role="edit"]`)?.focus();
    }
    function cancel() {
      cleanup();
      labelEl.textContent = head;
      li.classList.remove("editing");
      labelEl.contentEditable = "false";
      labelEl.classList.remove("outline-none");
      if (checkable) { rowLabel?.setAttribute("for", `cb-${itemId}`); if (cb) cb.disabled = false; }
      editBtn.focus();
    }
    function onKey(e) {
      if (e.key === "Enter") { e.preventDefault(); commit(); }
      if (e.key === "Escape") { e.preventDefault(); cancel(); }
    }
    labelEl.addEventListener("keydown", onKey);
    labelEl.addEventListener("blur", commit);
  }

  // --- Delegated clicks: folder-header collapse, edit, delete ---

  list.addEventListener("click", (e) => {
    const header = e.target.closest("li[data-folder-header]");

    // "copy" beside a folder's count: its open items, one per line.
    const copyBtn = e.target.closest('[data-role="copy-folder"]');
    if (copyBtn && header) {
      const key = header.dataset.folderHeader === "__none" ? "" : header.dataset.folderHeader;
      const lines = getItems()
        .filter((it) => inFolder(it.folder || "", key) && !it.done)
        .map((it) => (it.count >= 2 ? `${it.text} x${it.count}` : it.text));
      const label = copyBtn.textContent;
      navigator.clipboard.writeText(lines.join("\n"))
        .then(() => { copyBtn.textContent = lines.length ? "Copied!" : "Nothing open"; })
        .catch(() => { copyBtn.textContent = "Failed"; })
        .finally(() => setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = label; }, 1500));
      return;
    }

    if (header) {
      const caretIcon = e.target.closest("i.collapseFolderCaret");
      const folderKey = header.dataset.folderHeader === "__none" ? "" : header.dataset.folderHeader;
      const next = !header.hasAttribute("data-collapsed");
      if (caretIcon && (e.altKey || e.metaKey)) {
        [...list.querySelectorAll("li[data-folder-header]")].forEach(h => {
          const k = h.dataset.folderHeader === "__none" ? "" : h.dataset.folderHeader;
          state.setFolderCollapsed(cardKey, k, next);
        });
      } else {
        state.setFolderCollapsed(cardKey, folderKey, next);
      }
      renderCard(root);
      return;
    }

    // The priority icon on a row: none -> one icon -> two -> none.
    const prioBtn = e.target.closest('[data-role="priority"]');
    if (prioBtn) {
      const id = prioBtn.closest("li[data-item-id]")?.dataset.itemId;
      // Keep rows where they are until the next click elsewhere, so clicking the
      // badge again (or anything else) hits what you aimed at.
      holdRowOrder(root);
      if (!root.__holdAbort) {
        const ctl = (root.__holdAbort = new AbortController());
        document.addEventListener("click", (ev) => {
          // composedPath: the clicked badge has already been re-rendered away by now.
          const path = ev.composedPath();
          if (path.includes(root) && path.some((n) => n.dataset?.role === "priority")) return;
          ctl.abort();
          root.__holdAbort = null;
          setTimeout(() => releaseRowOrder(root), 0);
        }, { signal: ctl.signal });
      }
      mutateItems((items) => {
        const item = items.find(it => it.id === id);
        if (!item) return;
        const next = ((item.priority || 0) + 1) % 3;
        if (next) item.priority = next; else delete item.priority;
      });
      return;
    }

    const delBtn = e.target.closest('[data-role="delete"]');
    if (delBtn) {
      const li = delBtn.closest("li[data-item-id]");
      if (li) removeItem(li.dataset.itemId);
      return;
    }

    const editBtn = e.target.closest('[data-role="edit"]');
    if (editBtn) {
      const li = editBtn.closest("li[data-item-id]");
      if (li) startInlineEdit(li, editBtn);
      return;
    }
  });

  // --- Checkbox toggle (checklist only) ---

  if (checkable) {
    // A counter item takes one more tick per click (the last finishes it, a
    // finished one starts over); shift-click takes one back. The change event
    // doesn't say whether shift was held, so note it when the press starts.
    let shiftHeld = false;
    const noteShift = (e) => { shiftHeld = e.shiftKey; };
    list.addEventListener("pointerdown", noteShift, true);
    list.addEventListener("keydown", noteShift, true);

    list.addEventListener("change", (e) => {
      const cb = e.target.closest('input[data-role="checkbox"]');
      if (!cb) return;
      const li = cb.closest("li[data-item-id]");
      const itemId = li?.dataset.itemId;
      const back = shiftHeld;
      shiftHeld = false;
      state.mutate(cardKey, (card) => {
        const item = (card.items || []).find(it => it.id === itemId);
        if (!item) return;
        if (isCounter(item)) step(item, back ? -1 : 1);
        else item.done = cb.checked;
      });
    });
  }

  // --- Drag reorder: rows within a list, and whole folders by their header ---

  makeSortable(list, {
    onReorder(movedId, newFolder, orderedIds) {
      root.__holdAbort?.abort();
      root.__holdAbort = null;
      releaseRowOrder(root);
      mutateItems((items, { ensureFolder }) => {
        const byId = new Map(items.map(it => [it.id, it]));
        const moved = byId.get(movedId);
        if (moved) {
          moved.folder = isTimeCard ? "" : newFolder;
          if (!isTimeCard) ensureFolder(moved.folder);
        }
        const reordered = orderedIds.map(id => byId.get(id)).filter(Boolean);
        items.length = 0;
        items.push(...reordered);
      });
    },
    onReorderFolders(order) {
      mutateItems((items, { setFolders }) => setFolders(order));
    },
  });

  // --- Drop an item from another card onto this one ---

  makeCardDropTarget(root, cardKey, {
    onDrop(fromKey, itemId, target) { moveBetweenCards(fromKey, itemId, cardKey, target); },
  });

  // --- Clear checked (checklist cards only; button is absent on time cards) ---

  if (checkable) {
    const clearBtn = root.querySelector("[data-clear-checked]");
    clearBtn?.addEventListener("click", () => {
      const texts = getItems().filter(it => it.done).map(it => it.text).filter(Boolean);
      if (texts.length) {
        state.mutateMeta((d) => {
          const arch = d.__clearedDone || (d.__clearedDone = {});
          arch[cardKey] = [...(arch[cardKey] || []), ...texts];
        });
      }
      state.mutate(cardKey, (card) => {
        card.items = (card.items || []).filter(it => !it.done);
      });
    });
  }
}
