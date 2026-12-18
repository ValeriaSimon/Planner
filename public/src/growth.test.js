import { test } from "node:test";
import assert from "node:assert/strict";
import { timeStage, bulbSlots, plantFile, STAGES, DAY_START, DAY_END } from "./growth.js";

const item = (text, extra = {}) => ({ text, done: false, ...extra });
const names = (lit) => lit.map((it) => it?.text ?? null);

test("timeStage: a block's plant starts at stage 1 and blooms fully before the block ends", () => {
  // Morning, 10:00 to 14:00: five equal parts of 48 minutes
  const at = (h) => timeStage(h, 10, 14);
  assert.deepEqual([10, 10.5, 10.79].map(at), [1, 1, 1]);
  assert.deepEqual([10.81, 11.59].map(at), [2, 2]);
  assert.deepEqual([11.61, 12.39].map(at), [3, 3]);
  assert.deepEqual([12.41, 13.19].map(at), [4, 4]);
  assert.equal(at(13.21), STAGES, "in full bloom with the last fifth still to go");
  assert.equal(at(13.99), STAGES);
  assert.equal(at(15), STAGES, "and stays that way for the rest of the day");
});

test("timeStage: before its block starts the plant is at stage 1", () => {
  assert.equal(timeStage(DAY_START, 10, 14), 1);
  assert.equal(timeStage(8, 10, 14), 1);
});

test("timeStage: the other plants grow through the whole day, in full bloom from 21:00", () => {
  assert.equal(timeStage(6.5), 1);
  assert.equal(timeStage(9.7), 1);
  assert.equal(timeStage(9.8), 2);
  assert.equal(timeStage(13.4), 2);
  assert.equal(timeStage(13.6), 3);
  assert.equal(timeStage(17.2), 3);
  assert.equal(timeStage(17.3), 4);
  assert.equal(timeStage(20.9), 4);
  assert.equal(timeStage(21), STAGES);
  assert.equal(timeStage(23.5), STAGES);
  assert.equal(timeStage(DAY_END), STAGES);
});

test("timeStage: the small hours still belong to the day just gone", () => {
  assert.equal(timeStage(0.5), STAGES);
  assert.equal(timeStage(5.9), STAGES);
  assert.equal(timeStage(5.9, 10, 14), STAGES);
  assert.equal(timeStage(6, 10, 14), 1, "and at six the new day's plants start over");
});

test("plantFile: names the picture for a species and stage, clamped to the five that exist", () => {
  assert.equal(plantFile("roses", 4), "images/plant_roses_stage4.png");
  assert.equal(plantFile("", 1), "images/plant_stage1.png");
  assert.equal(plantFile("tulips", 9), "images/plant_tulips_stage5.png");
  assert.equal(plantFile("tulips", 0), "images/plant_tulips_stage1.png");
});

test("bulbSlots: an item stays on the bulb it was lit on, urgent or not", () => {
  const items = [item("a", { bulb: 4 }), item("b", { bulb: 1, priority: 2 }), item("c", { bulb: 3 })];
  const { lit, more } = bulbSlots(items, 6);
  assert.deepEqual(names(lit), [null, "b", null, "c", "a", null]);
  assert.equal(more, 0);
});

test("bulbSlots: items with no bulb yet take the first free ones, urgent first, without moving the lit ones", () => {
  const items = [item("lit", { bulb: 2 }), item("late"), item("rush", { priority: 2 }), item("soon", { priority: 1 })];
  const { lit } = bulbSlots(items, 6);
  assert.deepEqual(names(lit), ["rush", "soon", "lit", "late", null, null]);
});

test("bulbSlots: checked items hang on no bulb, and free theirs", () => {
  const items = [item("done", { bulb: 0, done: true }), item("open", { bulb: 1 }), item("new")];
  const { lit } = bulbSlots(items, 3);
  assert.deepEqual(names(lit), ["new", "open", null]);
});

test("bulbSlots: a checked item un-checked onto a taken bulb moves to a free one", () => {
  const items = [item("first", { bulb: 0 }), item("back", { bulb: 0 })];
  const { lit } = bulbSlots(items, 3);
  assert.deepEqual(names(lit), ["first", "back", null]);
});

test("bulbSlots: out-of-range or junk bulb numbers count as none", () => {
  const items = [item("a", { bulb: 99 }), item("b", { bulb: -1 }), item("c", { bulb: "2" })];
  assert.deepEqual(names(bulbSlots(items, 3).lit), ["a", "b", "c"]);
});

test("bulbSlots: more open items than bulbs leaves the rest to the overflow count", () => {
  const items = Array.from({ length: 9 }, (_, i) => item(`t${i}`));
  const { lit, more } = bulbSlots(items, 6);
  assert.equal(lit.filter(Boolean).length, 6);
  assert.equal(more, 3);
});
