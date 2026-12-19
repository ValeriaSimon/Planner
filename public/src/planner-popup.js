// The Planner card (to-dos about the planner app itself) lives in a popup that a
// small corner button opens, so it doesn't take up room in the workspace. The card
// stays in the page DOM, hidden, so everything keyed off cards (rendering,
// carry-over, backups, box `@planner` routing) works exactly as for any other.

import { makeCardDropTarget } from "./dragdrop.js";
import { moveBetweenCards } from "./cards.js";
import * as state from "./state.js";
import { displayFolder, orderFolders } from "./parsing.js";

const PLANNER_KEY = "planner";

// Goes above the list in "Copy all", so the paste into a chat already says what to do with it.
const COPY_INTRO = "i have a list of things i wanna work on, estimate how big each one is so i can decide what to start w";

export function wirePlannerPopup() {
  const overlay = document.querySelector("[data-planner-overlay]");
  const openBtn = document.querySelector("[data-planner-open]");
  if (!overlay || !openBtn) return;
  const input = overlay.querySelector("[data-checklist-input]");

  const isOpen = () => !overlay.classList.contains("hidden");
  function open() { overlay.classList.remove("hidden"); input?.focus(); }
  function close() { overlay.classList.add("hidden"); openBtn.focus(); }

  openBtn.addEventListener("click", open);

  // Close from the X, or by clicking the backdrop. Only a click that both started
  // and ended on the backdrop counts, so dragging a text selection out of the
  // card and releasing outside it doesn't dismiss the popup.
  let pressedBackdrop = false;
  overlay.addEventListener("mousedown", (e) => { pressedBackdrop = e.target === overlay; });
  overlay.addEventListener("click", (e) => {
    if (e.target.closest("[data-planner-close]") || (e.target === overlay && pressedBackdrop)) close();
  });

  // Esc closes it, except when Esc was already used for something else: cancelling
  // an inline edit calls preventDefault, which is what's checked here.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen() && !e.defaultPrevented) close();
  });

  // "Copy all": the card's items as plain text, to paste into a chat when working
  // on the planner itself. Grouped by folder; "!" / "!!" for priority, "x3" for
  // counters, "[x]" for done.
  const copyBtn = overlay.querySelector("[data-copy-all]");
  copyBtn?.addEventListener("click", async () => {
    const items = state.getCard(PLANNER_KEY)?.items || [];
    const folders = orderFolders(items.map((it) => it.folder || ""));
    const lines = [];
    folders.forEach((f) => {
      // a parent with nothing of its own needs no heading: its subfolders name it
      if (f && items.some((it) => it.folder === f)) lines.push("", `${displayFolder(f)}:`);
      items.filter((it) => (it.folder || "") === f).forEach((it) => {
        const bang = "!".repeat(Math.min(it.priority || 0, 2));
        const count = it.count >= 2 ? ` x${it.count}` : "";
        lines.push(`- [${it.done ? "x" : " "}] ${it.text}${count}${bang ? ` ${bang}` : ""}`);
      });
    });
    const text = items.length ? `${COPY_INTRO}\n\n${lines.join("\n").trim()}` : "";
    const label = copyBtn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = items.length ? "Copied!" : "Nothing to copy";
    } catch {
      copyBtn.textContent = "Copy failed";
    }
    setTimeout(() => { copyBtn.textContent = label; }, 1500);
  });

  // The popup covers the page, so a card can't be dragged onto it: let the button
  // itself take a dropped item and send it to the Planner card.
  makeCardDropTarget(openBtn, PLANNER_KEY, {
    onDrop(fromKey, itemId, target) { moveBetweenCards(fromKey, itemId, PLANNER_KEY, target); },
  });
}
