import { test } from "node:test";
import assert from "node:assert/strict";
import { isCounter, progressOf, step, setCount, remainingCount, MAX_COUNT } from "./counter.js";

const counter = (count, progress = 0, done = false) => ({ text: "Water", done, count, ...(progress ? { progress } : {}) });

test("step: each tick is one more time done, the last finishes it, a finished one starts over", () => {
  const it = counter(3);
  const seen = [];
  for (let i = 0; i < 4; i++) { step(it); seen.push([progressOf(it), it.done]); }
  assert.deepEqual(seen, [[1, false], [2, false], [3, true], [0, false]]);
  assert.equal("progress" in it, false, "progress is only kept while part-way");
});

test("step: shift-click (dir -1) takes one back, from finished too, never below zero", () => {
  const it = counter(3, 2);
  step(it, -1); assert.equal(progressOf(it), 1);
  step(it, -1); step(it, -1); assert.equal(progressOf(it), 0);
  const fin = counter(3, 0, true);
  step(fin, -1); assert.deepEqual([progressOf(fin), fin.done], [2, false]);
});

test("step: a plain item just toggles done", () => {
  const it = { text: "Milk", done: false };
  step(it); assert.equal(it.done, true);
  step(it); assert.equal(it.done, false);
  step(it, -1); assert.equal(it.done, true, "dir doesn't matter without a count");
});

test("setCount: keeps what is done; 1 (or none) makes it a plain item again", () => {
  const it = counter(3, 2);
  setCount(it, 5); assert.deepEqual([it.count, progressOf(it), it.done], [5, 2, false]);
  setCount(it, 2); assert.deepEqual([it.count, progressOf(it), it.done], [2, 1, false], "progress stays below the new total");
  const fin = counter(3, 0, true);
  setCount(fin, 4); assert.deepEqual([fin.count, fin.done, progressOf(fin)], [4, true, 4]);
  const plain = { text: "Milk", done: false };
  setCount(plain, 3); assert.equal(isCounter(plain), true);
  setCount(plain, 1); assert.equal("count" in plain, false);
  assert.equal(setCount({ text: "x", done: false }, 999).count, MAX_COUNT);
});

test("remainingCount: what a carried copy still has to do", () => {
  assert.equal(remainingCount(counter(3)), 3);
  assert.equal(remainingCount(counter(3, 1)), 2);
  assert.equal(remainingCount(counter(3, 2)), 0, "one left is just a plain item");
  assert.equal(remainingCount(counter(3, 0, true)), 0, "finished carries nothing");
  assert.equal(remainingCount({ text: "Milk", done: false }), 0);
});
