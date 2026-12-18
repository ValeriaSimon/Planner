import { test } from "node:test";
import assert from "node:assert/strict";
import { repulsion } from "./ambient.js";

test("a critter outside the radius is not pushed", () => {
  assert.deepEqual(repulsion(100, 0, 80), { x: 0, y: 0 });
  assert.deepEqual(repulsion(0, -80, 80), { x: 0, y: 0 });
});

test("a critter inside the radius ends up exactly one radius from the pointer, on the same side", () => {
  const p = repulsion(30, 40, 100); // 50 px away, to the lower right
  const x = 30 + p.x, y = 40 + p.y;
  assert.ok(Math.abs(Math.hypot(x, y) - 100) < 1e-9);
  assert.ok(p.x > 0 && p.y > 0);
});

test("a critter right under the pointer is shoved up by a full radius", () => {
  assert.deepEqual(repulsion(0, 0, 90), { x: 0, y: -90 });
});

test("the push grows as the pointer gets closer", () => {
  const far = Math.hypot(...Object.values(repulsion(70, 0, 100)));
  const near = Math.hypot(...Object.values(repulsion(20, 0, 100)));
  assert.ok(near > far);
});
