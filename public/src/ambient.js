// Moves the things that drift through the page: butterflies, falling petals and fireflies
// (built by scene.js). Each one has its own speed and path, they float in front of the
// cards, and they get out of the way of the mouse so they are never in the way of a click
// (the layer itself never catches the pointer either).

const TAU = Math.PI * 2;
// how many different butterfly / petal pictures there are (images/butterfly_N.png, petals_N.png);
// the number on screen stays the same, each one just swaps to another picture when it comes round again
export const BUTTERFLY_KINDS = 13;
export const PETAL_KINDS = 13;
export const kindOf = (n) => 1 + Math.floor(Math.random() * n);
const rand = (min, max) => min + Math.random() * (max - min);

// Where a critter has to be pushed so that it ends up `radius` away from the pointer, when
// it is closer than that. (dx, dy) = from the pointer to the critter. Pure, so it is tested.
export function repulsion(dx, dy, radius) {
  const d = Math.hypot(dx, dy);
  if (d >= radius) return { x: 0, y: 0 };
  if (d < 0.001) return { x: 0, y: -radius }; // exactly under the pointer: shove it up
  const k = (radius - d) / d;
  return { x: dx * k, y: dy * k };
}

export function startAmbient(root) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  let W = innerWidth, H = innerHeight, radius = remPx() * 6;
  const pointer = { x: -1e5, y: -1e5 };
  const away = () => { pointer.x = -1e5; pointer.y = -1e5; };

  addEventListener("pointermove", (e) => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
  // a finger that was lifted, or a mouse that left the window, no longer scares anything
  addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") away(); }, { passive: true });
  addEventListener("pointercancel", away, { passive: true });
  document.documentElement.addEventListener("mouseleave", away);
  addEventListener("blur", away);
  addEventListener("resize", () => { W = innerWidth; H = innerHeight; radius = remPx() * 6; });

  // eased push away from the pointer, added on top of the critter's own path
  function flee(c, dt) {
    const p = repulsion(c.x + c.w / 2 - pointer.x, c.y + c.h / 2 - pointer.y, radius);
    const a = 1 - Math.exp(-dt * 7);
    c.ox += (p.x - c.ox) * a;
    c.oy += (p.y - c.oy) * a;
  }
  const draw = (c, deg) => {
    c.el.style.transform = `translate(${(c.x + c.ox).toFixed(1)}px, ${(c.y + c.oy).toFixed(1)}px)` + (deg === undefined ? "" : ` rotate(${deg.toFixed(1)}deg)`);
  };

  // A wanderer follows a smoothly curving path (two slow sine waves steer it) at its own speed.
  // Butterflies leave the screen and come back in from another edge; fireflies turn back at the edges.
  function wanderer(el, { speed, turn, rotate, bounded }) {
    const c = {
      el, w: el.offsetWidth || 40, h: el.offsetHeight || el.offsetWidth || 40, ox: 0, oy: 0,
      speed: rand(...speed), turn: rand(...turn), heading: rand(0, TAU),
      f1: rand(0.12, 0.4), f2: rand(0.3, 0.8), p1: rand(0, TAU), p2: rand(0, TAU),
    };
    c.x = rand(0, W) - c.w / 2;
    c.y = rand(bounded ? H * 0.3 : H * 0.05, bounded ? H * 0.95 : H * 0.85);
    const reenter = () => {
      const edge = Math.floor(rand(0, 4));
      if (edge === 0) { c.x = -c.w * 1.4; c.y = rand(0, H); }
      else if (edge === 1) { c.x = W + c.w * 0.4; c.y = rand(0, H); }
      else if (edge === 2) { c.y = -c.h * 1.4; c.x = rand(0, W); }
      else { c.y = H + c.h * 0.4; c.x = rand(0, W); }
      c.heading = Math.atan2(H / 2 - c.y, W / 2 - c.x) + rand(-0.9, 0.9);
      if (rotate) el.firstChild.src = `images/butterfly_${kindOf(BUTTERFLY_KINDS)}.png`;
    };
    c.step = (dt, t) => {
      c.heading += (Math.sin(t * c.f1 + c.p1) * 0.65 + Math.sin(t * c.f2 + c.p2) * 0.35) * c.turn * dt;
      const sp = c.speed * (0.75 + 0.25 * Math.sin(t * 0.6 + c.p2));
      c.x += Math.cos(c.heading) * sp * dt;
      c.y += Math.sin(c.heading) * sp * dt;
      if (bounded) {
        // gently steer back towards the middle when near an edge
        const m = 24, top = H * 0.2;
        if (c.x < m || c.x > W - m || c.y < top || c.y > H - m) c.heading = Math.atan2(H * 0.6 - c.y, W / 2 - c.x);
      } else if (c.x < -c.w * 1.5 || c.x > W + c.w * 1.5 || c.y < -c.h * 1.5 || c.y > H + c.h * 1.5) {
        reenter();
      }
      flee(c, dt);
      // the butterfly artwork points up, so its heading (0 = right) needs a quarter turn
      draw(c, rotate ? (c.heading * 180) / Math.PI + 90 : undefined);
    };
    return c;
  }

  // A petal falls at its own speed, swaying from side to side, and drifts a little sideways.
  function petal(el) {
    const c = {
      el, w: el.offsetWidth || 24, h: el.offsetHeight || el.offsetWidth || 24, ox: 0, oy: 0,
      speed: rand(26, 58), sway: rand(14, 48), f: rand(0.25, 0.7), p: rand(0, TAU), drift: rand(-14, 14), x0: rand(0, W),
    };
    c.y = rand(-H * 0.1, H);
    c.x = c.x0;
    c.step = (dt, t) => {
      c.y += c.speed * dt;
      c.x0 += c.drift * dt;
      c.x = c.x0 + c.sway * Math.sin(t * c.f + c.p);
      if (c.y > H + c.h) { c.y = -c.h * 2; c.x0 = rand(0, W); el.firstChild.src = `images/petals_${kindOf(PETAL_KINDS)}.png`; }
      flee(c, dt);
      draw(c);
    };
    return c;
  }

  const critters = [
    ...[...root.querySelectorAll(".fly")].map((el) => wanderer(el, { speed: [28, 78], turn: [0.35, 0.9], rotate: true, bounded: false })),
    ...[...root.querySelectorAll(".petal")].map(petal),
    ...[...root.querySelectorAll(".firefly")].map((el) => wanderer(el, { speed: [8, 20], turn: [0.7, 1.6], rotate: false, bounded: true })),
  ];

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    for (const c of critters) c.step(dt, t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
