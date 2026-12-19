import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeFolderPath, displayFolder, parseItemAndTags, parseFolderDelete, parseEntries, expandTargets, regroupByFolder, capFirst, takePriority, takeCount, sortByPriority, orderFolders, moveFolder, inFolder } from "./parsing.js";

// What a page would build from its cards (cards.js cardAliases): name -> data-key.
const ROUTES = new Map([["work", "work"], ["home", "home"], ["shopping", "shopping"], ["am", "morning"], ["pm", "evening"]]);

test("normalizeFolderPath: case, spaces, char stripping, length cap", () => {
  assert.equal(normalizeFolderPath("Grocery List"), "grocery-list");
  assert.equal(normalizeFolderPath("Ideas!!"), "ideas");
  assert.equal(normalizeFolderPath(""), "");
  assert.equal(normalizeFolderPath("unfiled"), "");
  assert.equal(normalizeFolderPath("UnFiled"), "");
  assert.equal(normalizeFolderPath("a".repeat(60)).length, 48);
});

test("displayFolder: title-cases hyphenated keys, Unfiled for empty", () => {
  assert.equal(displayFolder("grocery-list"), "Grocery List");
  assert.equal(displayFolder(""), "Unfiled");
});

test("parseItemAndTags: single and multi-tag filing", () => {
  assert.deepEqual(parseItemAndTags("Buy a gift #ideas"), { text: "Buy a gift", folders: ["ideas"], routes: [] });
  assert.deepEqual(parseItemAndTags("Book flights #travel #work"), { text: "Book flights", folders: ["travel", "work"], routes: [] });
  assert.deepEqual(parseItemAndTags("Plain item"), { text: "Plain item", folders: [], routes: [] });
  assert.deepEqual(parseItemAndTags("#groceries"), { text: "", folders: ["groceries"], routes: [] });
});

test("parseItemAndTags: dedupes repeated tags", () => {
  assert.deepEqual(parseItemAndTags("Milk #shopping #shopping"), { text: "Milk", folders: ["shopping"], routes: [] });
});

test("parseItemAndTags: time cards ignore # entirely", () => {
  assert.deepEqual(parseItemAndTags("Call mom #family", { isTimeCard: true }), { text: "Call mom #family", folders: [], routes: [] });
});

test("parseItemAndTags: @card routes the item, #folder files it, wherever the @ sits", () => {
  const p = (line, opts = {}) => parseItemAndTags(line, { routes: ROUTES, ...opts });
  assert.deepEqual(p("Call the plumber @home #repairs"), { text: "Call the plumber", folders: ["repairs"], routes: ["home"] });
  assert.deepEqual(p("@home Call the plumber"), { text: "Call the plumber", folders: [], routes: ["home"] });
  assert.deepEqual(p("Call @home the plumber"), { text: "Call the plumber", folders: [], routes: ["home"] });
  assert.deepEqual(p("Call the plumber #repairs @home"), { text: "Call the plumber", folders: ["repairs"], routes: ["home"] });
  assert.deepEqual(p("Take meds @AM"), { text: "Take meds", folders: [], routes: ["morning"] });
  assert.deepEqual(p("Milk @shopping @home @shopping"), { text: "Milk", folders: [], routes: ["shopping", "home"] });
  assert.deepEqual(p("@home #repairs"), { text: "", folders: ["repairs"], routes: ["home"] });
});

test("parseItemAndTags: an @word that is not a card stays in the text", () => {
  const p = (line) => parseItemAndTags(line, { routes: ROUTES });
  assert.deepEqual(p("Ask @dana about it"), { text: "Ask @dana about it", folders: [], routes: [] });
  assert.deepEqual(p("Email bob@x.com"), { text: "Email bob@x.com", folders: [], routes: [] });
  assert.deepEqual(p("Meet at 5 @ 3pm"), { text: "Meet at 5 @ 3pm", folders: [], routes: [] });
  assert.deepEqual(p("Ask @dana #people @home"), { text: "Ask @dana", folders: ["people"], routes: ["home"] });
});

test("parseItemAndTags: without a routes map, @ means nothing", () => {
  assert.deepEqual(parseItemAndTags("Call @home"), { text: "Call @home", folders: [], routes: [] });
});

test("parseItemAndTags: in a time card's input # means nothing, unless the item is routed to another card", () => {
  assert.deepEqual(parseItemAndTags("Pay rent #bills", { isTimeCard: true, routes: ROUTES }), { text: "Pay rent #bills", folders: [], routes: [] });
  assert.deepEqual(parseItemAndTags("Pay rent @work #bills", { isTimeCard: true, routes: ROUTES }), { text: "Pay rent", folders: ["bills"], routes: ["work"] });
});

test("expandTargets: every card crossed with every folder; here is the fallback", () => {
  assert.deepEqual(expandTargets({ folders: ["a", "b"], routes: ["home", "work"] }), [
    { cardKey: "home", folder: "a" }, { cardKey: "home", folder: "b" },
    { cardKey: "work", folder: "a" }, { cardKey: "work", folder: "b" },
  ]);
  assert.deepEqual(expandTargets({ folders: ["a"], routes: [] }, "work"), [{ cardKey: "work", folder: "a" }]);
  assert.deepEqual(expandTargets({ folders: [], routes: ["home"] }), [{ cardKey: "home", folder: "" }]);
  assert.deepEqual(expandTargets({ folders: ["a"], routes: [] }), [], "nowhere to go without a card");
});

test("expandTargets: time cards have no folders, so they get one spot", () => {
  assert.deepEqual(expandTargets({ folders: ["a", "b"], routes: ["morning"] }, null, ["morning", "daytime"]), [{ cardKey: "morning", folder: "" }]);
});

test("parseFolderDelete: recognizes -folderName, rejects everything else", () => {
  assert.equal(parseFolderDelete("-groceries"), "groceries");
  assert.equal(parseFolderDelete("- Grocery List"), "grocery list");
  assert.equal(parseFolderDelete("groceries"), null);
  assert.equal(parseFolderDelete("Buy milk #groceries"), null);
});

test("parseEntries: newline/semicolon separated, no comma splitting", () => {
  const entries = parseEntries("Milk, Eggs, Bread");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].text, "Milk, Eggs, Bread");

  const bySemicolon = parseEntries("Milk;Eggs;Bread");
  assert.equal(bySemicolon.length, 3);
  assert.deepEqual(bySemicolon.map(e => e.text), ["Milk", "Eggs", "Bread"]);
});

test("parseEntries: trailing tag applies to whole batch when others are untagged", () => {
  const r = parseEntries("Pasta\nTacos\nSalad #dinner");
  assert.deepEqual(r.map(e => e.folders), [["dinner"], ["dinner"], ["dinner"]]);
});

test("parseEntries: trailing tag does NOT apply if an earlier entry already has its own tag", () => {
  const r = parseEntries("Pasta #lunch\nTacos\nSalad #dinner");
  assert.deepEqual(r.map(e => e.folders), [["lunch"], [], ["dinner"]]);
});

test("parseEntries: a trailing @card / #folder applies to the whole batch too", () => {
  const r = parseEntries("Milk; Eggs @shopping #dairy", { routes: ROUTES });
  assert.deepEqual(r.map(e => [e.text, e.routes, e.folders]), [["Milk", ["shopping"], ["dairy"]], ["Eggs", ["shopping"], ["dairy"]]]);
  const mixed = parseEntries("Milk @work; Eggs @shopping", { routes: ROUTES });
  assert.deepEqual(mixed.map(e => e.routes), [["work"], ["shopping"]], "an earlier tagged entry keeps its own");
  const routeOnly = parseEntries("Pasta; Tacos @home", { routes: ROUTES });
  assert.deepEqual(routeOnly.map(e => e.routes), [["home"], ["home"]]);
});

test("parseEntries: folder-delete commands are flagged, not treated as items", () => {
  const r = parseEntries("-groceries\nMilk");
  assert.equal(r[0].del, "groceries");
  assert.equal(r[1].del, null);
  assert.equal(r[1].text, "Milk");
});

test("regroupByFolder: folders come in the given order, items keep their order within each", () => {
  const items = [{ text: "1", folder: "a" }, { text: "2", folder: "" }, { text: "3", folder: "b" }, { text: "4", folder: "a" }, { text: "5", folder: "b" }];
  regroupByFolder(items, ["b", "", "a"]);
  assert.deepEqual(items.map((i) => i.text), ["3", "5", "2", "1", "4"]);
  const extra = [{ text: "x", folder: "z" }, { text: "y", folder: "a" }];
  regroupByFolder(extra, ["a"]);
  assert.deepEqual(extra.map((i) => i.text), ["y", "x"], "an unlisted folder goes last");
});

test("takePriority: a lone ! or !! anywhere, the highest wins, anything else is text", () => {
  assert.deepEqual(takePriority("Call the bank !!"), { text: "Call the bank", priority: 2 });
  assert.deepEqual(takePriority("! renew passport"), { text: "renew passport", priority: 1 });
  assert.deepEqual(takePriority("Pay ! rent !!"), { text: "Pay rent", priority: 2 });
  for (const s of ["Call mum!", "Wow!!", "Really !!!", "a!!b", "Plain note"]) {
    assert.deepEqual(takePriority(s), { text: s, priority: 0 }, s);
  }
});

test("sortByPriority: urgent first, each tier keeps its order, input untouched", () => {
  const items = [{ t: "a" }, { t: "b", priority: 2 }, { t: "c", priority: 1 }, { t: "d" }, { t: "e", priority: 2 }];
  assert.deepEqual(sortByPriority(items).map((i) => i.t), ["b", "e", "c", "a", "d"]);
  assert.deepEqual(items.map((i) => i.t), ["a", "b", "c", "d", "e"]);
});

test("parseItemAndTags: ! / !! is the priority, wherever the item is typed or sent", () => {
  const p = (line, o) => parseItemAndTags(line, { routes: ROUTES, ...o });
  assert.deepEqual(p("Call bank !!"), { text: "Call bank", folders: [], routes: [], priority: 2 });
  assert.deepEqual(p("! Call bank"), { text: "Call bank", folders: [], routes: [], priority: 1 });
  assert.deepEqual(p("Call bank !! @work"), { text: "Call bank", folders: [], routes: ["work"], priority: 2 });
  // after the tags, which the folder parse would otherwise swallow
  assert.deepEqual(p("Call bank #money !!"), { text: "Call bank", folders: ["money"], routes: [], priority: 2 });
  assert.deepEqual(p("Pay @work #bills !"), { text: "Pay", folders: ["bills"], routes: ["work"], priority: 1 });
  // a time card takes it too
  assert.deepEqual(p("Take meds !!", { isTimeCard: true }), { text: "Take meds", folders: [], routes: [], priority: 2 });
  // not a priority: no result field, text untouched
  assert.deepEqual(p("Ring mum!"), { text: "Ring mum!", folders: [], routes: [] });
  assert.deepEqual(p("Really !!!"), { text: "Really !!!", folders: [], routes: [] });
});

test("takeCount: a lone x3 / ×3 anywhere, 1 to 20; anything else is text", () => {
  assert.deepEqual(takeCount("Water the plants x3"), { text: "Water the plants", count: 3 });
  assert.deepEqual(takeCount("x2 Take a pill"), { text: "Take a pill", count: 2 });
  assert.deepEqual(takeCount("Stretch \u00d74"), { text: "Stretch", count: 4 });
  assert.deepEqual(takeCount("Walk X20"), { text: "Walk", count: 20 });
  assert.deepEqual(takeCount("Mix x1"), { text: "Mix", count: 1 }, "x1 is consumed: it means once, i.e. no counter");
  for (const s of ["Install x64 build", "Win x86", "Buy 3x milk", "box3", "x0 nothing", "x3a", "Plain"]) {
    assert.deepEqual(takeCount(s), { text: s, count: 0 }, s);
  }
});

test("parseItemAndTags: count and priority together, with routing and folders, in any order", () => {
  const p = (line, o) => parseItemAndTags(line, { routes: ROUTES, ...o });
  assert.deepEqual(p("Water plants x3 !! @home #garden"), { text: "Water plants", folders: ["garden"], routes: ["home"], priority: 2, count: 3 });
  assert.deepEqual(p("Water plants #garden x3"), { text: "Water plants", folders: ["garden"], routes: [], count: 3 });
  assert.deepEqual(p("Take meds x2", { isTimeCard: true }), { text: "Take meds", folders: [], routes: [], count: 2 });
  assert.equal(p("Install x64").count, undefined);
  const r = parseEntries("Water x3; Feed cat", { routes: ROUTES });
  assert.deepEqual(r.map((e) => e.count || 0), [3, 0]);
});

test("parseEntries: each entry carries its own priority", () => {
  const r = parseEntries("Pay rent !!; Water plants; Call mum ! #family", { routes: ROUTES });
  assert.deepEqual(r.map((e) => e.priority || 0), [2, 0, 1]);
  assert.deepEqual(r.map((e) => e.text), ["Pay rent", "Water plants", "Call mum"]);
});

test("capFirst: only first character of first word", () => {
  assert.equal(capFirst("buy milk"), "Buy milk");
  assert.equal(capFirst(""), "");
  assert.equal(capFirst("  already Capped"), "Already Capped");
});

test("subfolders: #folder>subfolder is one tag holding the whole path", () => {
  assert.deepEqual(parseItemAndTags("Fix tap #Home>Repairs"), { text: "Fix tap", folders: ["home>repairs"], routes: [] });
  assert.deepEqual(parseItemAndTags("Fix tap #home > big jobs").folders, ["home>big"], "a name with spaces is typed with hyphens");
  assert.equal(normalizeFolderPath("Home > Big Jobs"), "home>big-jobs");
  assert.equal(normalizeFolderPath("home>>x>"), "home>x");
  assert.equal(displayFolder("home>big-jobs"), "Home › Big Jobs");
});

test("subfolders: -folder>subfolder deletes, an arrow in text does not", () => {
  assert.equal(parseFolderDelete("-home>repairs"), "home>repairs");
  assert.equal(parseFolderDelete("-> call the bank"), null);
});

test("orderFolders: subfolders follow their parent, missing parents are filled in", () => {
  assert.deepEqual(orderFolders(["a", "b", "a>x", "c>y>z", ""]), ["a", "a>x", "b", "c", "c>y", "c>y>z", ""]);
  assert.equal(inFolder("ab", "a"), false);
  assert.equal(inFolder("a>x", ""), false);
});

test("moveFolder: folders move with their subfolders, among siblings only", () => {
  const keys = ["a", "a>x", "a>y", "b", "b>z", ""];
  assert.deepEqual(moveFolder(keys, "a", "b>z").order, ["b", "b>z", "a", "a>x", "a>y", ""]);
  assert.deepEqual(moveFolder(keys, "b", "a").order, ["b", "b>z", "a", "a>x", "a>y", ""]);
  assert.deepEqual(moveFolder(keys, "a>y", "a>x").order, ["a", "a>y", "a>x", "b", "b>z", ""]);
  assert.equal(moveFolder(keys, "a>x", "b"), null);
  assert.equal(moveFolder(keys, "a", "a>x"), null);
});
