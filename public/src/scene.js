// The living backdrop behind the page: one greenhouse picture per time of day
// (crossfaded when the band changes, see input.css), and the things drifting through
// it: butterflies and falling petals by day, fireflies at night. Purely decorative,
// so it is built here instead of cluttering the page markup. They are moved (and kept
// away from the mouse) by ambient.js.

import { startAmbient, BUTTERFLY_KINDS, PETAL_KINDS, kindOf } from "./ambient.js";

const BACKDROPS = [
  ["am", "greenhouse_morning"],
  ["mid", "greenhouse_afternoon"],
  ["pm", "greenhouse_night"],
];

const rand = (min, max) => min + Math.random() * (max - min);

function make(tag, className, style) {
  const n = document.createElement(tag);
  n.className = className;
  if (style) n.setAttribute("style", style);
  return n;
}

export function wireScene() {
  if (document.querySelector(".bg")) return;

  const bg = make("div", "bg");
  bg.setAttribute("aria-hidden", "true");
  BACKDROPS.forEach(([band, file]) => {
    const img = make("img", "");
    img.src = `images/${file}.webp`;
    img.alt = "";
    img.decoding = "async";
    img.dataset.band = band;
    bg.append(img);
  });

  const ambient = make("div", "ambient");
  ambient.setAttribute("aria-hidden", "true");

  for (let i = 1; i <= 5; i++) {
    const fly = make("div", "fly");
    const img = make("img", "");
    img.src = `images/butterfly_${kindOf(BUTTERFLY_KINDS)}.png`;
    img.alt = "";
    fly.append(img);
    ambient.append(fly);
  }
  for (let i = 0; i < 18; i++) {
    const petal = make("div", "petal", `--s:${rand(1.1, 1.9).toFixed(2)}rem`);
    const img = make("img", "");
    img.src = `images/petals_${kindOf(PETAL_KINDS)}.png`;
    img.alt = "";
    petal.append(img);
    ambient.append(petal);
  }
  for (let i = 0; i < 30; i++) {
    ambient.append(make("div", "firefly", `--dur:${rand(6, 13).toFixed(1)}s;--delay:${(-rand(0, 12)).toFixed(1)}s`));
  }

  document.body.prepend(bg, ambient);
  startAmbient(ambient);
}
