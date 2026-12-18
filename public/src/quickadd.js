// The quick-add input at the top of Today/Tomorrow: one box that files an item
// into any card. Same typing rules as every other input ("Call the plumber @home
// #repairs"; see parsing.js). A line that names no card asks which one, with the
// card buttons below the box; nothing is added until every line has a card, and
// the typed text stays in the box until then.

import { parseEntries, expandTargets, displayFolder } from "./parsing.js";
import { cardAliases, cardChoices, placeEntry } from "./cards.js";
import { TIME_KEYS } from "./state.js";
import { el } from "./dom.js";
import { wireFolderComplete } from "./autocomplete.js";

export function wireQuickAdd() {
  const form = document.querySelector("[data-quickadd]");
  const input = form?.querySelector("[data-quickadd-input]");
  const msg = form?.querySelector("[data-quickadd-msg]");
  if (!form || !input || !msg) return;

  wireFolderComplete(input);

  let clearTimer = null;

  function reset() {
    clearTimeout(clearTimer);
    msg.replaceChildren();
    msg.classList.remove("text-danger");
  }
  function say(text, { error = false, keep = false } = {}) {
    reset();
    msg.textContent = text;
    msg.classList.toggle("text-danger", error);
    if (!keep) clearTimer = setTimeout(reset, 6000);
  }

  const titleOf = (key) => cardChoices().find((c) => c.key === key)?.title || displayFolder(key);
  const label = (key, folder) => (folder ? `${titleOf(key)} › ${displayFolder(folder)}` : titleOf(key));

  // Place every entry; each must have its card by now.
  function place(entries) {
    let added = 0, folders = 0, dup = 0;
    const where = [];
    entries.forEach((en) => {
      expandTargets(en, null, TIME_KEYS).forEach(({ cardKey, folder }) => {
        const n = placeEntry(cardKey, { text: en.text, folders: folder ? [folder] : [], priority: en.priority, count: en.count });
        if (!en.text) { folders++; where.push(label(cardKey, folder)); }
        else if (n) { added += n; where.push(label(cardKey, folder)); }
        else dup++;
      });
    });
    input.value = "";
    reset();
    const dest = [...new Set(where)].join(", ");
    if (added) say(`Added ${added === 1 ? "1 item" : `${added} items`} to ${dest}`);
    else if (folders) say(`Created ${dest}`);
    else if (dup) say("Already there, nothing added.");
  }

  // Ask which card the card-less entries belong to; the buttons finish the job.
  function askCard(entries, needCard) {
    reset();
    const stray = [...new Set(needCard.flatMap((en) => (en.text.match(/(?:^|\s)@\S+/g) || []).map((t) => t.trim())))];
    const box = el("div", "flex flex-wrap items-center justify-end gap-2");
    box.append(el("span", "mr-1", stray.length
      ? `Which card? (${stray.map((t) => `“${t}”`).join(", ")} isn't a card, so it stays in the text.)`
      : "Which card?"));
    cardChoices().forEach(({ key, title }) => {
      const b = el("button", "gold-btn rounded-full px-3 py-1 text-sm", title);
      b.type = "button";
      b.addEventListener("click", () => {
        needCard.forEach((en) => { en.routes = [key]; });
        place(entries);
        input.focus();
      });
      box.append(b);
    });
    const cancel = el("button", "px-2 text-sm underline underline-offset-2 hover:text-title", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => { reset(); input.focus(); });
    box.append(cancel);
    msg.append(box);
    box.querySelector("button")?.focus();
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = input.value.trim();
    if (!raw) return;
    const entries = parseEntries(raw, { routes: cardAliases() });

    if (entries.some((en) => en.del)) {
      say("Folder commands like -name only work inside a card.", { error: true });
      return;
    }
    const needCard = entries.filter((en) => !en.routes.length);
    if (needCard.length) askCard(entries, needCard);
    else place(entries);
  });

  // Typing again (or Esc) abandons a question that's still open.
  input.addEventListener("input", () => { if (msg.querySelector("button")) reset(); });
  form.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && msg.querySelector("button")) { e.preventDefault(); reset(); input.focus(); }
  });
}
