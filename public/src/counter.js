// Counter items: an item to do several times ("Water the plants x3"). Pure data
// in, data out, like parsing.js.
//
// An item gets `count` (how many times, 2 to MAX_COUNT; typed as "x3") and, while it is part-way,
// `progress` (how many are done so far, below count). `done` stays the one flag
// everything else reads: it turns true when the last one is ticked. A plain item
// has no count.

// Low on purpose: it keeps a typed "x64" or "x86" as text instead of a counter.
export const MAX_COUNT = 20;

export const isCounter = (item) => (item?.count || 0) >= 2;

// How many times are done so far: all of them once the item is done.
export function progressOf(item) {
  if (!isCounter(item)) return item?.done ? 1 : 0;
  return item.done ? item.count : Math.min(item.progress || 0, item.count - 1);
}

// A tick of the checkbox, in place. On a counter: one more time done, the last
// finishing it, and a finished one starts over. `dir` -1 (shift-click) takes one
// back instead. A plain item just toggles.
export function step(item, dir = 1) {
  if (!isCounter(item)) { item.done = !item.done; return item; }
  const n = item.count, p = progressOf(item);
  const next = dir < 0 ? Math.max(p - 1, 0) : (p >= n ? 0 : p + 1);
  if (next > 0 && next < n) item.progress = next; else delete item.progress;
  item.done = next >= n;
  return item;
}

// Give an item a count (1 = a plain item again), keeping what is done: a finished
// item stays finished, and part-way progress is capped below the new total.
export function setCount(item, n) {
  const was = progressOf(item), wasDone = !!item.done;
  if (!(n >= 2)) { delete item.count; delete item.progress; return item; }
  item.count = Math.min(n, MAX_COUNT);
  if (wasDone) { item.done = true; delete item.progress; return item; }
  const p = Math.min(was, item.count - 1);
  if (p > 0) item.progress = p; else delete item.progress;
  return item;
}

// What is left to do of an unfinished item, as the count for its carried copy:
// "Water x3" with one done leaves a counter of 2; with two done it is down to a
// single plain item, so 0 (no counter). Always 0 for plain and finished items.
export function remainingCount(item) {
  if (!isCounter(item) || item.done) return 0;
  const left = item.count - progressOf(item);
  return left >= 2 ? left : 0;
}
