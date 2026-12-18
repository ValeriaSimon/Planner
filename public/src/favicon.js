// The tab icon follows the time of day: a Font Awesome glyph (the same kit the page
// already loads) drawn onto a canvas, gold on a dark disc so it reads on light and
// dark tab strips alike. If the kit hasn't loaded (offline), images/fav.ico stays.

const GLYPHS = {
  am: { icon: "fa-sunrise", color: "#f2c14e" },
  mid: { icon: "fa-sun", color: "#f2c14e" },
  pm: { icon: "fa-moon", color: "#d9dcf2" },
};
const FAMILY = '"Font Awesome 7 Pro"';
const SIZE = 64;

const cache = new Map(); // band -> data URL

// The glyph's character, read from the stylesheet itself rather than hard-coded.
function glyphChar(icon) {
  const probe = document.createElement("i");
  probe.className = `fa-solid ${icon}`;
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  document.body.appendChild(probe);
  const content = getComputedStyle(probe, "::before").content;
  probe.remove();
  const m = /^"(.)/u.exec(content);
  return m ? m[1] : "";
}

async function draw(band) {
  const { icon, color } = GLYPHS[band];
  const ch = glyphChar(icon);
  if (!ch) return null;
  await document.fonts.load(`900 40px ${FAMILY}`, ch); // the kit loads glyphs in chunks, so name this one
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#1c2317";
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = `900 36px ${FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ch, SIZE / 2, SIZE / 2 + 2);
  return c.toDataURL("image/png");
}

export async function setFavicon(band) {
  if (!GLYPHS[band]) return;
  try {
    if (!cache.has(band)) cache.set(band, await draw(band));
    const url = cache.get(band);
    if (!url) return;
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
    link.type = "image/png";
    link.href = url;
  } catch { /* keep the static icon */ }
}
