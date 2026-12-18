// The decorative plants beside the Work column. One plant is 700px tall, but the
// column of cards next to it grows with its items, so more plants are added below
// the first as the column gets taller, each only when it fits whole, taking the
// images in PLANTS in turn. The extra ones are placed absolutely, so they never
// add to the column's height (which would call for yet another plant).

const PLANTS = ["images/hanging.png", "images/trellis_roses.png"];
const TOP = 32; // the first plant's top margin (mt-8)
const GAP = 32; // space between plants

export function wirePlants() {
  const col = document.querySelector("[data-plants]");
  const first = col?.querySelector("img");
  if (!col || !first) return;

  function fit() {
    const plantH = first.offsetHeight;
    if (!plantH) return;
    const slot = plantH + GAP;
    const want = Math.max(1, Math.floor((col.clientHeight - TOP - plantH) / slot) + 1);

    const extras = [...col.querySelectorAll("img[data-extra-plant]")];
    extras.slice(want - 1).forEach((img) => img.remove());
    for (let i = extras.length + 1; i < want; i++) {
      const img = document.createElement("img");
      img.src = PLANTS[i % PLANTS.length];
      img.alt = "";
      img.loading = "lazy";
      img.draggable = false;
      img.setAttribute("data-extra-plant", "");
      img.className = "absolute left-0 h-[700px] pointer-events-none select-none";
      img.style.top = `${TOP + i * slot}px`;
      col.append(img);
    }
  }

  let queued = false;
  new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fit(); });
  }).observe(col);
  fit();
}
