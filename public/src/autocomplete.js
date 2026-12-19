// "#folder" autocomplete for every box an item is typed into (a card's input, quick
// add, the box). Type "#" and the folders that already exist are offered; keep
// typing to narrow them. Tab takes the top (or the highlighted) one, the arrow keys
// move the highlight, Enter takes it only after you've arrowed to it (so Enter still
// just adds the item), Esc or clicking away closes the list.
//
// Which folders: those of the card the line is going to. That's the card named with
// "@card" in the line, else `here` (the card being typed in), else, for the boxes
// that aren't in a card (quick add, box), the folders of every card.

import * as state from "./state.js";
import { cardKind, cardAliases, cardChoices } from "./cards.js";
import { parseItemAndTags, normalizeFolderPath, displayFolder, orderFolders } from "./parsing.js";
import { el } from "./dom.js";

const MAX_SHOWN = 8;
const TOKEN = /(^|\s)#([^\s#]*)$/; // the "#word" the caret is at the end of

function foldersOf(cardKey) {
  const kind = cardKind(cardKey);
  if (!kind || state.TIME_KEYS.includes(cardKey)) return [];
  const items = kind === "bullets" ? state.getBulletItems(cardKey) : (state.getCard(cardKey)?.items || []);
  const found = new Set(kind === "checklist" ? state.getCardFolders(cardKey) : []);
  items.forEach((it) => found.add(it.folder || ""));
  found.delete("");
  return orderFolders([...found]);
}

function candidates(line, here) {
  const named = parseItemAndTags(line, { routes: cardAliases() }).routes;
  const cards = named.length ? named : here ? [here] : cardChoices().map((c) => c.key);
  return [...new Set(cards.flatMap(foldersOf))];
}

// Folders matching what's typed after the "#": those starting with it first, then
// those containing it. A lone exact match has nothing left to complete.
function matches(all, typed) {
  // a trailing ">" asks for that folder's subfolders
  const name = normalizeFolderPath(typed);
  const q = name && typed.endsWith(">") ? `${name}>` : name;
  if (!q) return all.slice(0, MAX_SHOWN);
  const starts = all.filter((f) => f.startsWith(q));
  const inside = all.filter((f) => !f.startsWith(q) && f.includes(q));
  const found = [...starts, ...inside];
  return found.length === 1 && found[0] === q ? [] : found.slice(0, MAX_SHOWN);
}

export function wireFolderComplete(input, { here = null } = {}) {
  if (!input || input.__folderComplete) return;
  input.__folderComplete = true;

  const menu = el("ul", "ac");
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  document.body.appendChild(menu);

  let shown = [];
  let active = -1;

  const isOpen = () => !menu.hidden;
  function close() { menu.hidden = true; shown = []; active = -1; }

  function highlight(i) {
    active = i;
    [...menu.children].forEach((li, n) => li.classList.toggle("on", n === i));
  }

  function place() {
    const r = input.getBoundingClientRect();
    menu.style.minWidth = `${Math.min(r.width, 280)}px`;
    menu.style.left = `${r.left}px`;
    const h = menu.offsetHeight;
    const below = window.innerHeight - r.bottom;
    menu.style.top = below >= h + 8 || r.top < h + 8 ? `${r.bottom + 4}px` : `${r.top - h - 4}px`;
  }

  function refresh() {
    const before = input.value.slice(0, input.selectionStart ?? input.value.length);
    const m = TOKEN.exec(before);
    shown = m ? matches(candidates(input.value, here), m[2]) : [];
    if (!shown.length) { close(); return; }
    menu.replaceChildren(...shown.map((f, i) => {
      const li = el("li", "", `#${f}`);
      li.title = displayFolder(f);
      li.setAttribute("role", "option");
      // mousedown, not click: the box must keep focus or its blur would close the list first.
      li.addEventListener("mousedown", (e) => { e.preventDefault(); accept(i); });
      return li;
    }));
    menu.hidden = false;
    highlight(-1);
    place();
  }

  function accept(i) {
    const folder = shown[i];
    if (folder == null) return;
    const caret = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, caret).replace(TOKEN, (_, lead) => `${lead}#${folder} `);
    input.value = before + input.value.slice(caret);
    input.setSelectionRange(before.length, before.length);
    close();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  input.addEventListener("input", refresh);
  input.addEventListener("click", refresh);
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (!isOpen()) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = shown.length;
      highlight(e.key === "ArrowDown" ? (active + 1) % n : (active - 1 + n) % n);
    } else if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      accept(active >= 0 ? active : 0);
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      accept(active);
    } else if (e.key === "Escape") {
      e.preventDefault(); // so an open popup doesn't also take this Esc
      close();
    }
  });
  window.addEventListener("resize", close);
  window.addEventListener("scroll", close, true);
}
