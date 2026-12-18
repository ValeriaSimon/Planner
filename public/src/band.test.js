import { test } from "node:test";
import assert from "node:assert/strict";
import { bandFor, GREETINGS } from "./band.js";

test("bandFor: the same three parts of the day the greeting always had", () => {
  const at = (h) => bandFor(h, 14, 18);
  assert.deepEqual([6, 10, 13].map(at), ["am", "am", "am"]);
  assert.deepEqual([14, 15, 17].map(at), ["mid", "mid", "mid"]);
  assert.deepEqual([18, 21, 23, 0, 3, 5].map(at), ["pm", "pm", "pm", "pm", "pm", "pm"]);
});

test("bandFor: follows the Morning and Daytime blocks' end hours", () => {
  assert.equal(bandFor(12, 12, 17), "mid");
  assert.equal(bandFor(11, 12, 17), "am");
  assert.equal(bandFor(17, 12, 17), "pm");
});

test("every band has a greeting", () => {
  assert.deepEqual(Object.keys(GREETINGS).sort(), ["am", "mid", "pm"]);
});
