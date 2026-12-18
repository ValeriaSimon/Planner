// Wires every card for a given day offset: checklists/bullets, templates,
// countdown, smoke, folder/card collapse UI and the current-time-block highlight.
// today.js/tomorrow.js call initDayView()
// and then wire whatever's specific to their own page (End Day, drawer, ...).

import { getPlannerDate } from "./storage.js";
import * as state from "./state.js";
import { wireList } from "./list.js";
import { renderCard, updateClearCheckedVisibility } from "./render.js";
import { wireTemplates } from "./templates.js";
import { wireCountdown } from "./countdown.js";
import { wireScene } from "./scene.js";
import { wireGarland } from "./garland.js";
import { wirePlants } from "./plants.js";
import { GREETINGS, bandFor, applyBand } from "./band.js";
import { wireSmoke, wireSmokePlusButton, reconcileSmokeCounted, refreshSmokeUI } from "./smoke.js";
import { syncFromToday } from "./carryover.js";
import { downloadDayViaHref } from "./backup.js";

function slugify(s) { return (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
function ensureCardKey(card) {
  let k = card.dataset.key;
  if (!k) {
    const title = card.querySelector("h3,[data-title]")?.textContent?.trim() || "card";
    const idx = Array.from(document.querySelectorAll("[data-checklist]")).indexOf(card);
    k = `card-${idx}-${slugify(title)}`;
    card.dataset.key = k;
  }
  return k;
}

function getCardBoundary(key, which) {
  const card = document.querySelector(`[data-checklist][data-key="${key}"]`);
  if (!card) return null;
  const v = Number(card.dataset[which]);
  return Number.isFinite(v) ? v : null;
}

function applyCollapsedUI(cardKey, collapsed) {
  const card =
    document.querySelector(`[data-checklist][data-key="${cardKey}"]`) ||
    document.querySelector(`[data-bullets][data-key="${cardKey}"]`);
  if (!card) return;
  // A card marked data-no-collapse (the Planner popup, which has no caret to undo
  // it) is never collapsed, even if a collapsed state was saved for it earlier.
  if (card.hasAttribute("data-no-collapse")) collapsed = false;

  if (collapsed) card.setAttribute("data-collapsed", "1");
  else card.removeAttribute("data-collapsed");

  const list = card.querySelector("[data-checklist-list],[data-bullets-list]");
  const form = card.querySelector("[data-checklist-form],[data-bullets-form]");
  if (list) list.classList.toggle("hidden", collapsed);
  if (form) form.classList.toggle("hidden", collapsed);

  const icon = card.querySelector("i.collapseCardCaret");
  if (icon) {
    icon.classList.toggle("fa-caret-up", !collapsed);
    icon.classList.toggle("fa-caret-down", collapsed);
  }
  updateClearCheckedVisibility(card);
}

function wireCarets() {
  document.querySelectorAll("[data-checklist],[data-bullets]").forEach((card) => {
    // Every card, the time blocks included, starts open and only closes when the user closes it
    // (that choice is remembered for the day).
    const key = ensureCardKey(card);
    applyCollapsedUI(key, state.isManualCollapsed(key));
  });

  document.addEventListener("click", (e) => {
    const icon = e.target.closest("i.collapseCardCaret");
    if (!icon) return;
    const card = icon.closest("[data-checklist],[data-bullets]");
    if (!card) return;
    const key = ensureCardKey(card);
    const next = !card.hasAttribute("data-collapsed");
    state.setManualCollapsed(key, next);
    applyCollapsedUI(key, next);
  });
}

function highlightCurrentBlock(offset) {
  if (offset !== 0) return;
  const hr = new Date().getHours();
  const cards = document.querySelectorAll("[data-checklist][data-start][data-end]");
  cards.forEach((card) => card.classList.remove("scale-105", "z-10", "shadow-xl"));
  const active = [...cards].find((card) => {
    const start = Number(card.dataset.start);
    const end = Number(card.dataset.end);
    return hr >= start && hr < end;
  });
  if (active) active.classList.add("scale-105", "z-10", "shadow-xl");
}

const ord = (n) => { const v = n % 100; if (v >= 11 && v <= 13) return "th"; switch (n % 10) { case 1: return "st"; case 2: return "nd"; case 3: return "rd"; default: return "th"; } };

// The greeting and the background scene both come from the same band, so they
// always change together (band.js). Tomorrow has no greeting and always keeps the
// morning look (its page sets it before the first paint).
function updateGreeting(offset) {
  if (offset > 0) { applyBand("am"); return; }
  const band = bandFor(
    new Date().getHours(),
    getCardBoundary("morning", "end") ?? 14,
    getCardBoundary("daytime", "end") ?? 18,
  );
  applyBand(band);
  const h1 = document.getElementById("greeting");
  if (h1) h1.textContent = GREETINGS[band];
}

function setHeaderAndTitle(offset) {
  const d = getPlannerDate(offset);

  const tParts = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "2-digit", month: "short" }).formatToParts(d);
  const w = tParts.find(p => p.type === "weekday")?.value || "";
  const dd = tParts.find(p => p.type === "day")?.value || "";
  const mon = tParts.find(p => p.type === "month")?.value || "";
  document.title = `${w} ${dd}-${mon}`;

  const hParts = new Intl.DateTimeFormat("en-US", { weekday: "long", day: "numeric", month: "long" }).formatToParts(d);
  const W = hParts.find(p => p.type === "weekday")?.value || "";
  const Dn = Number(hParts.find(p => p.type === "day")?.value || 0);
  const M = hParts.find(p => p.type === "month")?.value || "";
  const todayEl = document.getElementById("today");
  if (todayEl) todayEl.textContent = `${W}, ${Dn}${ord(Dn)} of ${M}`;
}

export function initDayView(offset) {
  state.loadDay(offset);

  const cardRoots = new Map();
  document.querySelectorAll("[data-checklist],[data-bullets]").forEach((root) => {
    const key = ensureCardKey(root);
    cardRoots.set(key, root);
  });
  state.setRenderer((cardKey) => renderCard(cardRoots.get(cardKey)));
  // Also used when the other device's changes are adopted, so besides the item
  // lists, re-apply the day-level UI state (card collapse, smoke breaks) too.
  state.setFullRefresh(() => {
    cardRoots.forEach((root) => renderCard(root));
    cardRoots.forEach((root, key) => applyCollapsedUI(key, state.isManualCollapsed(key)));
    refreshSmokeUI();
  });

  wireScene();
  setHeaderAndTitle(offset);
  updateGreeting(offset);
  if (offset <= 0) setInterval(() => updateGreeting(offset), 5 * 60 * 1000); // so the scene moves on from morning to evening by itself
  state.migrateUIState();

  if (offset === 1) syncFromToday();

  cardRoots.forEach((root) => {
    const checkable = root.matches("[data-checklist]");
    wireList(root, { checkable });
    if (checkable) {
      wireTemplates(root);
      const smoke = root.querySelector("[data-smoke]");
      if (smoke) wireSmoke(smoke);
    }
  });
  reconcileSmokeCounted();

  document.querySelectorAll("[data-countdown]").forEach(wireCountdown);
  wireGarland(); // before the first paint below, so its bulbs light from the Beba/Bebul cards
  wirePlants(offset);

  wireCarets();

  // Initial paint of every card's item list from the just-loaded state.
  cardRoots.forEach((root) => renderCard(root));

  highlightCurrentBlock(offset);
  if (offset === 0) setInterval(() => highlightCurrentBlock(offset), 5 * 60 * 1000);

  wireSmokePlusButton();

  document.addEventListener("click", (e) => {
    const btn = e.target.closest('[data-action="download"]');
    if (!btn) return;
    e.preventDefault();
    state.saveNow();
    downloadDayViaHref(offset);
  });
}
