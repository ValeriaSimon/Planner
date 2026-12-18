// The Planner card (to-dos about the planner app itself) lives in a popup that a
// small corner button opens, so it doesn't take up room in the workspace. The card
// stays in the page DOM, hidden, so everything keyed off cards (rendering,
// carry-over, backups, drawer `#planner` routing) works exactly as for any other.

import { makeCardDropTarget } from "./dragdrop.js";
import { moveBetweenCards } from "./cards.js";

const PLANNER_KEY = "planner";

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

  // The popup covers the page, so a card can't be dragged onto it: let the button
  // itself take a dropped item and send it to the Planner card.
  makeCardDropTarget(openBtn, PLANNER_KEY, {
    hot: ["ring-4", "ring-white", "scale-125"],
    onDrop(fromKey, itemId, target) { moveBetweenCards(fromKey, itemId, PLANNER_KEY, target); },
  });
}
