// The plant on each card blooms as the day goes by, not as its items get ticked off
// (growth.js has the rule): the Morning plant over the course of the Morning block,
// every other plant over the whole day. Tomorrow's plants have not started yet. The
// new picture fades in over the old one, and a plant that just got fuller gives a
// little pop. A card with no [data-plant] element is skipped.

import { timeStage, plantFile } from "./growth.js";

const REPAINT_MS = 60 * 1000;

// The stage a card's plant shows right now. `offset` is the page's day (0 today,
// 1 tomorrow).
function stageFor(card, offset, now = new Date()) {
  if (offset > 0) return 1;
  const hours = now.getHours() + now.getMinutes() / 60;
  if (card.dataset.key === "morning") {
    const start = Number(card.dataset.start), end = Number(card.dataset.end);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) return timeStage(hours, start, end);
  }
  return timeStage(hours);
}

function paint(card, offset) {
  const host = card.querySelector("[data-plant]");
  const sway = host?.querySelector(".sway");
  if (!sway) return;

  const stage = stageFor(card, offset);
  const before = Number(host.dataset.stage) || 0;
  if (stage === before) return;
  host.dataset.stage = String(stage);

  const img = new Image();
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  const reveal = () => {
    if (host.dataset.stage !== String(stage)) { img.remove(); return; } // already moved on again
    sway.querySelectorAll("img.in").forEach((old) => {
      old.classList.remove("in");
      setTimeout(() => old.remove(), 1000);
    });
    requestAnimationFrame(() => img.classList.add("in"));
  };
  img.onload = reveal;
  img.onerror = () => img.remove();
  img.src = plantFile(host.dataset.plant === "plain" ? "" : host.dataset.plant, stage);
  sway.append(img);

  if (before && stage > before) {
    host.classList.remove("grew");
    void host.offsetWidth; // restart the animation if it was still running
    host.classList.add("grew");
    setTimeout(() => host.classList.remove("grew"), 1000);
  }
}

export function wirePlants(offset) {
  const cards = [...document.querySelectorAll("[data-checklist],[data-bullets]")].filter((c) => c.querySelector("[data-plant]"));
  const paintAll = () => cards.forEach((c) => paint(c, offset));
  paintAll();
  if (offset <= 0) setInterval(paintAll, REPAINT_MS); // so a plant moves on while the page stays open
}
