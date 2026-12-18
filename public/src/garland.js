// The Edison-bulb garland across the top of the page: one strand, the left half gold
// hardware for Beba, the right half black for Bebul (the "beb" card), with a
// "Beba ♥ Bebul" plate between. It is a *view* of the two real "beba" and "beb"
// cards, which stay in the page (in the popup the plate opens), so folders,
// priorities, edit, delete, counters, "@beb" routing, carry-over and backups all
// work exactly as they do for every other card.
//
//   - a lit bulb is one open item of that person's card, and it stays on the bulb it
//     was lit on (item.bulb): you choose the bulb, priority does not move it
//   - click an empty bulb, type, Enter: the text goes through the card's own input
//     (so "#folder", "!", "x3" and "@card" all work) and THAT bulb lights up
//   - click a lit bulb: the item is done (a counter takes one more tick, shift-click
//     takes one back), the light fades out and its text goes
//   - drag a lit bulb onto another card, or another card's item onto the garland
//   - more open items than bulbs: a "+N" chip, which opens the popup

import * as state from "./state.js";
import { onCardRendered } from "./render.js";
import { bulbSlots } from "./growth.js";
import { isCounter, progressOf, step } from "./counter.js";
import { makeCardDropTarget, makeItemDragSource } from "./dragdrop.js";
import { moveBetweenCards } from "./cards.js";
import { el } from "./dom.js";

const BULBS = 6;
// `key` is the card the half shows, `tone` its hardware colour, `side` where it hangs.
const PEOPLE = [
  { key: "beba", name: "Beba", tone: "gold", side: "left" },
  { key: "beb", name: "Bebul", tone: "black", side: "right" },
];
// Where the bulbs hang, in percent of their half of the screen. The middle of the
// strand is left clear for the plate, and the outer bulbs keep a bulb's caption
// (about 7% of the screen wide) on screen.
const XS = { left: [8, 23, 38, 53, 68, 83], right: [17, 32, 47, 62, 77, 92] };
const FADE_MS = 450;
const EDGE_GAP = 8; // px a typing box keeps from the edge of the screen
const SVG_NS = "http://www.w3.org/2000/svg";

function buildWire() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "wire");
  svg.setAttribute("viewBox", "0 0 100 10");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  PEOPLE.forEach(({ side, tone }) => {
    const xs = XS[side].map((x) => (side === "left" ? x / 2 : 50 + x / 2));
    const pts = side === "left"
      ? [[0, 1], ...xs.map((x) => [x, 2.3]), [50, 2.3]]
      : [[50, 2.3], ...xs.map((x) => [x, 2.3]), [100, 1]];
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [xa, ya] = pts[i - 1], [xb, yb] = pts[i];
      d += ` Q ${(xa + xb) / 2} ${Math.max(ya, yb) + 2.2} ${xb} ${yb}`;
    }
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", tone);
    svg.append(path);
  });
  return svg;
}

function buildBulb(person, i) {
  const wrap = el("div", `bulb ${person.tone}`);
  wrap.style.left = `${XS[person.side][i]}%`;
  wrap.style.setProperty("--sw", `${(-(i * 0.9 + (person.side === "right" ? 0.4 : 0))).toFixed(1)}s`);

  const btn = el("button", "bulb-btn");
  btn.type = "button";
  const off = el("img", "glass-off"); off.src = "images/edison_glass_off.png";
  const on = el("img", "glass-on"); on.src = "images/edison_glass_on.png";
  [off, on].forEach((img) => { img.alt = ""; img.draggable = false; });
  const socket = el("span", "socket");
  const sock = el("img"); sock.src = "images/edison_socket.png"; sock.alt = ""; sock.draggable = false;
  socket.append(sock);
  btn.append(off, on, socket);

  const tag = el("div", "tag empty", "add…");
  wrap.append(el("span", "post"), btn, tag);
  return { wrap, btn, tag, slot: i, composer: null };
}

export function wireGarland() {
  const root = document.querySelector("[data-garland]");
  if (!root || root.__wiredGarland) return;
  root.__wiredGarland = true;

  const view = new Map(); // person key -> { zone, bulbs: [...], more }
  root.prepend(buildWire());

  PEOPLE.forEach((person) => {
    const zone = el("div", `zone ${person.side}`);
    zone.setAttribute("data-garland-zone", person.key);
    const bulbs = Array.from({ length: BULBS }, (_, i) => buildBulb(person, i));
    bulbs.forEach((b) => {
      zone.append(b.wrap);
      makeItemDragSource(b.wrap, person.key);
      b.btn.addEventListener("click", (e) => onBulbClick(person, b, e));
    });
    const more = el("button", "more hidden");
    more.type = "button";
    more.setAttribute("data-popup-open", "people");
    more.style.left = person.side === "left" ? "93%" : "7%";
    more.style.transform = "translateX(-50%)";
    zone.append(more);
    root.append(zone);

    makeCardDropTarget(zone, person.key, {
      onDrop(fromKey, itemId, target) { moveBetweenCards(fromKey, itemId, person.key, target); },
    });
    view.set(person.key, { zone, bulbs, more });
  });

  let composing = null; // { person, bulb } while a message is being typed
  let stale = new Map(); // person key -> items to draw once typing is over

  function paint(person, items) {
    const { bulbs, more } = view.get(person.key);
    const { lit, more: extra } = bulbSlots(items, BULBS);
    bulbs.forEach((b, i) => {
      if (composing && composing.bulb === b) return; // leave a half-typed message alone
      const item = lit[i];
      b.wrap.classList.remove("dying");
      b.wrap.classList.toggle("on", !!item);
      b.wrap.dataset.itemId = item?.id || "";
      b.wrap.draggable = !!item;
      b.tag.replaceChildren();
      b.tag.classList.toggle("empty", !item);
      if (item) {
        if (item.priority) b.tag.append(el("b", "", "!".repeat(Math.min(item.priority, 2))));
        b.tag.append(item.text);
        if (isCounter(item)) b.tag.append(el("i", "", `${progressOf(item)}/${item.count}`));
        b.tag.title = item.text;
        b.btn.setAttribute("aria-label", `${person.name}: ${item.text}. Click to mark it done.`);
      } else {
        b.tag.textContent = "add…";
        b.tag.removeAttribute("title");
        b.btn.setAttribute("aria-label", `Add something for ${person.name}`);
      }
    });
    more.classList.toggle("hidden", extra === 0);
    more.textContent = `+${extra}`;
    more.title = `${extra} more for ${person.name}`;
  }

  onCardRendered((cardKey, items) => {
    const person = PEOPLE.find((p) => p.key === cardKey);
    if (!person) return;
    if (composing && composing.person === person) stale.set(cardKey, items);
    paint(person, items);
  });

  // Write down where every lit item hangs right now (inside a mutate of the card), so
  // ticking one off or lighting a new one never moves the others.
  function pinSlots(card, except = null) {
    bulbSlots((card.items || []).filter((it) => it !== except), BULBS).lit.forEach((it, i) => { if (it && it.bulb !== i) it.bulb = i; });
  }

  function onBulbClick(person, bulb, e) {
    const itemId = bulb.wrap.dataset.itemId;
    if (!itemId) { openComposer(person, bulb); return; }
    tick(person, bulb, itemId, e.shiftKey);
  }

  // Same as ticking the item's checkbox in its card.
  function tick(person, bulb, itemId, back) {
    const item = (state.getCard(person.key)?.items || []).find((it) => it.id === itemId);
    if (!item) return;
    const finishing = !back && (isCounter(item) ? progressOf(item) + 1 >= item.count : true);
    const apply = () => {
      state.mutate(person.key, (card) => {
        const it = (card.items || []).find((x) => x.id === itemId);
        if (!it) return;
        pinSlots(card); // before it leaves, so the others stay where they are
        if (isCounter(it)) step(it, back ? -1 : 1);
        else if (!back) it.done = true;
      });
      bulb.wrap.classList.remove("dying");
    };
    if (finishing) { bulb.wrap.classList.add("dying"); setTimeout(apply, FADE_MS); }
    else apply();
  }

  function openComposer(person, bulb) {
    if (composing) closeComposer(false);
    const input = el("input", "composer");
    input.type = "text";
    input.autocomplete = "off";
    input.maxLength = 120;
    input.setAttribute("aria-label", `Something for ${person.name}`);
    bulb.composer = input;
    composing = { person, bulb };
    bulb.tag.classList.add("hidden");
    bulb.wrap.append(input);
    keepOnScreen(input);
    input.focus();

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); closeComposer(true); }
      else if (e.key === "Escape") { e.preventDefault(); closeComposer(false); }
    });
    input.addEventListener("blur", () => { if (composing && composing.bulb === bulb) closeComposer(false); });
  }

  // The typing box is wider than a bulb, so on the outermost bulbs it would hang off
  // the screen: slide it back in.
  function keepOnScreen(input) {
    input.style.left = "0px";
    const r = input.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const dx = r.left < EDGE_GAP ? EDGE_GAP - r.left : r.right > width - EDGE_GAP ? width - EDGE_GAP - r.right : 0;
    input.style.left = `${Math.round(dx)}px`;
  }

  function closeComposer(submit) {
    if (!composing) return;
    const { person, bulb } = composing;
    const text = (bulb.composer?.value || "").trim();
    composing = null;
    bulb.composer?.remove();
    bulb.composer = null;
    bulb.tag.classList.remove("hidden");

    if (submit && text) {
      // Through the card's own form, so the line is understood exactly as if it were
      // typed into that card ("Pick up parcel #errands !", "Water x3", "@work ...").
      const form = document.querySelector(`[data-checklist][data-key="${person.key}"] [data-checklist-form]`);
      const input = form?.querySelector("[data-checklist-input]");
      if (form && input) {
        const before = new Set((state.getCard(person.key)?.items || []).map((it) => it.id));
        input.value = text;
        form.requestSubmit();
        // Whatever the line added to this card hangs on the bulb that was clicked.
        const added = (state.getCard(person.key)?.items || []).find((it) => !before.has(it.id) && !it.done);
        if (added) {
          state.mutate(person.key, (card) => {
            const it = (card.items || []).find((x) => x.id === added.id);
            if (!it) return;
            pinSlots(card, it); // the others stay where they were, the new one takes the clicked bulb
            it.bulb = bulb.slot;
          });
        }
      }
    }
    // Anything that arrived while typing is drawn now.
    stale.forEach((items, key) => paint(PEOPLE.find((p) => p.key === key), items));
    stale = new Map();
  }
}
