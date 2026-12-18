// The page has three looks, one per part of the day, and the greeting follows the
// same three: "Good morning!" 6 to the end of the Morning block, "Good afternoon!"
// to the end of the Daytime block, "Good evening!" for the rest. The greeting and
// the background are both read from this one function, so they always change together.
//   am  = morning, mid = afternoon, pm = evening and night

import { setFavicon } from "./favicon.js";

export const GREETINGS = { am: "Good morning!", mid: "Good afternoon!", pm: "Good evening!" };

export function bandFor(hour, morningEnd = 14, daytimeEnd = 18) {
  if (hour >= 6 && hour < morningEnd) return "am";
  if (hour >= morningEnd && hour < daytimeEnd) return "mid";
  return "pm";
}

// What the stylesheet themes on (input.css: html[data-band="..."]).
export function applyBand(band) {
  document.documentElement.dataset.band = band;
  setFavicon(band); // browser-only; the tests call bandFor, not this
}
