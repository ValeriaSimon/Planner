// The popups that tuck the less-used cards away: Beb ♥ Beba (their full lists),
// Menu (the fridge) and Notes (the sticky notes on its door). Like the Planner popup,
// each card stays in the page DOM, only hidden, so everything keyed off cards
// (rendering, carry-over, backups, "@card" routing) works exactly as for any other.
//
//   [data-popup="name"]          the overlay (hidden until opened)
//   [data-popup-open="name"]     anything that opens it (also ones added later)
//   [data-popup-close]           closes it, as does the backdrop or Esc
//   [data-drop-card="cardKey"]   an element that takes an item dragged onto it, since
//                                 an open popup covers the cards themselves

import { makeCardDropTarget } from "./dragdrop.js";
import { moveBetweenCards } from "./cards.js";

export function wirePopups() {
  const overlays = [...document.querySelectorAll("[data-popup]")];
  if (!overlays.length) return;
  let openOverlay = null;
  let opener = null;

  function open(name, from) {
    const overlay = overlays.find((o) => o.dataset.popup === name);
    if (!overlay) return;
    if (openOverlay) close(false);
    openOverlay = overlay;
    opener = from || null;
    overlay.classList.remove("hidden");
    (overlay.querySelector("[data-popup-focus]") || overlay.querySelector('input[type="text"]'))?.focus();
  }
  function close(restoreFocus = true) {
    if (!openOverlay) return;
    openOverlay.classList.add("hidden");
    openOverlay = null;
    if (restoreFocus && opener?.isConnected) opener.focus();
    opener = null;
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-popup-open]");
    if (btn) open(btn.dataset.popupOpen, btn);
  });

  // Close from the X, or by clicking the backdrop. Only a click that both started
  // and ended on the backdrop counts, so dragging a text selection out of a card
  // and releasing outside it doesn't dismiss the popup.
  let pressedBackdrop = false;
  overlays.forEach((overlay) => {
    overlay.addEventListener("mousedown", (e) => { pressedBackdrop = e.target === overlay; });
    overlay.addEventListener("click", (e) => {
      if (e.target.closest("[data-popup-close]") || (e.target === overlay && pressedBackdrop)) close();
    });
  });

  // Esc closes it, except when Esc was already used for something else (cancelling
  // an inline edit calls preventDefault, which is what's checked here).
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openOverlay && !e.defaultPrevented) close();
  });

  document.querySelectorAll("[data-drop-card]").forEach((node) => {
    const key = node.dataset.dropCard;
    makeCardDropTarget(node, key, {
      onDrop(fromKey, itemId, target) { moveBetweenCards(fromKey, itemId, key, target); },
    });
  });
}
