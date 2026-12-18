// The settings gear in the bottom-right corner. It opens a small menu holding the
// Jump to today (only while the planner date trails), download, restore and
// archive-folder buttons; they keep their own ids and
// data-actions, so End Day, Restore and the download handlers find them as before.

export function wireGear() {
  const gear = document.querySelector("[data-gear]");
  const menu = document.querySelector("[data-gear-menu]");
  if (!gear || !menu) return;

  const isOpen = () => !menu.classList.contains("hidden");
  function setOpen(open) {
    menu.classList.toggle("hidden", !open);
    gear.setAttribute("aria-expanded", String(open));
  }

  gear.addEventListener("click", () => setOpen(!isOpen()));
  // Choosing something, clicking anywhere else, or Esc puts the menu away again.
  menu.addEventListener("click", (e) => { if (e.target.closest("button")) setOpen(false); });
  document.addEventListener("click", (e) => {
    if (isOpen() && !menu.contains(e.target) && !gear.contains(e.target)) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen()) { setOpen(false); gear.focus(); }
  });
}
