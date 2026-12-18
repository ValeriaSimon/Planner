// Pure rules for the two "living" parts of the page: how far along each card's plant
// is, and which bulb of the light garland each open item hangs on. Data in, data out,
// like parsing.js.

import { sortByPriority } from "./parsing.js";

// plant_*_stage1.png ... stage5.png: five fullnesses of the same plant. Stage 1 is
// already a complete little plant (never a bare sprout), each stage only adds
// leaves and blooms.
export const STAGES = 5;

// The plants bloom with the clock, not with the checkboxes. The day starts at 6:00
// (when "Good morning!" does); the small hours before that still belong to the day
// just gone, so its plants stay in full bloom until then.
export const DAY_START = 6;
// The day's plants reach full bloom at 21:00, and full bloom is the last fifth of the
// span (see timeStage), so the span runs 6:00 to 24:45.
export const DAY_END = 24.75;

// Which stage a plant shows at `hours` (13.5 = 13:30) while it grows from `start`
// to `end`: the span is cut into five equal parts, so the last stage is reached
// with a fifth of it still to go, i.e. it is in full bloom BEFORE the end.
export function timeStage(hours, start = DAY_START, end = DAY_END) {
  if (hours < DAY_START) return STAGES;
  if (hours <= start) return 1;
  if (hours >= end) return STAGES;
  return Math.min(STAGES, 1 + Math.floor(((hours - start) / (end - start)) * STAGES));
}

// The picture for one species at one stage: images/plant_roses_stage4.png. The plain
// plant (no species named) is images/plant_stage4.png.
export function plantFile(species, stage) {
  const s = Math.min(STAGES, Math.max(1, Math.round(stage) || 1));
  return `images/plant_${species ? `${species}_` : ""}stage${s}.png`;
}

// The garland has a fixed row of bulbs per person, and an item stays on the bulb it
// was lit on (item.bulb, a slot number from 0), whatever its priority. Open items
// that have no bulb yet (added from the card, quick-add or by drag) take the first
// free ones, urgent first; two items claiming one bulb (a checked item un-checked
// again) settle in the same order, the loser moving to a free bulb. Checked items
// hang on no bulb. Returns the bulbs as an array of `slots` entries (an item, or
// null for a dark bulb), and `more`, how many open items found no bulb at all.
export function bulbSlots(items = [], slots) {
  const lit = Array(slots).fill(null);
  const waiting = [];
  sortByPriority(items.filter((it) => !it.done)).forEach((it) => {
    const b = it.bulb;
    if (Number.isInteger(b) && b >= 0 && b < slots && !lit[b]) lit[b] = it;
    else waiting.push(it);
  });
  let more = 0;
  waiting.forEach((it) => {
    const free = lit.indexOf(null);
    if (free < 0) more += 1;
    else lit[free] = it;
  });
  return { lit, more };
}
