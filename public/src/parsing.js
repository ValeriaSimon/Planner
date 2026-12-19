// Pure text rules for checklist/bullet entry parsing and folder naming.
// No DOM, no storage — everything here is data in, data out.

import { MAX_COUNT } from "./counter.js";

const FOLDER_MAXLEN = 48;
const ALLOWED_CHARS = /[^a-z0-9 _\-\/']/gi;

export const norm = (s) => (s || "").trim().toLowerCase();

// Capitalize only the first character of the first word.
export function capFirst(s) {
  s = String(s).trim();
  return s ? s[0].toLocaleUpperCase() + s.slice(1) : s;
}

// A subfolder's key is its whole path, "home>repairs".
const SEP = ">";

// Normalize a raw "#tag" -> a folder key: each ">"-separated name lowercased,
// spaces/junk -> hyphens, capped length. "" (and "unfiled") both mean Unfiled.
export function normalizeFolderPath(raw) {
  if (!raw) return "";
  return String(raw).replace(/^#+/, "").split(SEP).map(normalizeFolderName).filter(Boolean).join(SEP);
}

function normalizeFolderName(raw) {
  let s = raw.replace(ALLOWED_CHARS, " ").trim();
  s = s.replace(/\s+/g, " ").toLowerCase();
  s = s.replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^[-_]+|[-_]+$/g, "");
  if (!s || s === "unfiled") return "";
  if (s.length > FOLDER_MAXLEN) s = s.slice(0, FOLDER_MAXLEN);
  return s;
}

// Display a folder key as a title: hyphens -> spaces, each word capitalized,
// a subfolder as "Home › Repairs".
export function displayFolder(path) {
  if (!path) return "Unfiled";
  const title = (name) => name.replace(/[-_]+/g, " ").trim().split(/\s+/).map(capFirst).join(" ");
  return String(path).split(SEP).map(title).join(" › ");
}

// "home>repairs" sits in "home"; a top-level folder (and Unfiled) in "".
export const parentFolder = (key) => key.slice(0, Math.max(key.lastIndexOf(SEP), 0));
export const folderDepth = (key) => key.split(SEP).length - 1;
// Is `key` the folder `folder` itself, or somewhere inside it? Unfiled holds no subfolders.
export const inFolder = (key, folder) => key === folder || (folder !== "" && key.startsWith(folder + SEP));
// A folder and every folder above it, outermost first: "a>b" -> ["a", "a>b"].
export function folderLineage(key) {
  const names = key.split(SEP);
  return names.map((_, i) => names.slice(0, i + 1).join(SEP));
}

// Folder keys in the order they are shown: every folder followed by its
// subfolders, siblings in first-seen order, missing parents filled in.
export function orderFolders(keys) {
  const children = new Map(); // parent key -> Set of child keys
  keys.forEach((key) => folderLineage(key).forEach((k) => {
    const parent = parentFolder(k);
    if (!children.has(parent)) children.set(parent, new Set());
    children.get(parent).add(k);
  }));
  const out = [];
  const walk = (key) => { out.push(key); if (key) children.get(key)?.forEach(walk); };
  children.get("")?.forEach(walk);
  return out;
}

// Folder `from` dragged onto folder `to`: it takes the place of its sibling that
// is, or holds, `to`, bringing its subfolders. Returns { target, order }, or null
// when there is no such sibling (folders only reorder within their parent).
export function moveFolder(keys, from, to) {
  const order = orderFolders(keys);
  const target = folderLineage(to).find((k) => parentFolder(k) === parentFolder(from));
  if (target === undefined || target === from) return null;
  const a = order.indexOf(from), b = order.indexOf(target);
  if (a < 0 || b < 0) return null;
  const block = order.filter((k) => inFolder(k, from));
  const rest = order.filter((k) => !inFolder(k, from));
  // moving down: after the target and everything in it; moving up: before it
  const at = a < b ? rest.findLastIndex((k) => inFolder(k, target)) + 1 : rest.indexOf(target);
  rest.splice(at, 0, ...block);
  return { target, order: rest };
}

// The syntax, the same everywhere an item is typed (a card's input, editing an
// item, the box, quick-add):
//   @card    sends the item to that card ("@home", "@am")
//   #folder  files it in a folder of the card ("#repairs")
// e.g. "Call the plumber @home #repairs".
//
// `routes` maps each name a card answers to (normalized, no "@") to its data-key;
// the caller builds it from the page (cards.js cardAliases). Without it "@" means
// nothing. An "@word" that isn't a card name is left in the text, so "ask @dana"
// and "bob@x.com" stay as typed. Pulls the "@card" tokens out of `s`.
function takeRoutes(s, routes) {
  if (!routes || !s.includes("@")) return { rest: s, keys: [] };
  const keys = [];
  const parts = s.split(/(\s+)/).filter((tok) => {
    if (tok[0] !== "@" || tok.length < 2) return true;
    const key = routes.get(normalizeFolderPath(tok.slice(1)));
    if (!key) return true;
    if (!keys.includes(key)) keys.push(key);
    return false;
  });
  if (!keys.length) return { rest: s, keys };
  return { rest: parts.join("").replace(/\s+/g, " ").trim(), keys };
}

// An item's priority is a standalone "!" (high) or "!!" (urgent) typed anywhere in
// the entry ("Call the bank !!", "! renew passport #admin"), shown as one or two
// red icons. Only a lone token counts, so "Call mum!" or "!!!" stay as text.
// Returns the text without the token(s) and the highest level found (0 = none).
export function takePriority(s) {
  const text = String(s || "").trim();
  let level = 0;
  const parts = text.split(/(\s+)/).filter((tok) => {
    if (tok !== "!" && tok !== "!!") return true;
    level = Math.max(level, tok.length);
    return false;
  });
  return level ? { text: parts.join("").replace(/\s+/g, " ").trim(), priority: level } : { text, priority: 0 };
}

// How many times an item is to be done: a lone "x3" (or "×3") anywhere in the
// entry, "Water the plants x3", up to MAX_COUNT. "x1" means once, i.e. no counter.
// Anything else ("x64", "3x", "box3") is text. Returns the text without the token
// and the count (0 = none typed).
export function takeCount(s) {
  const text = String(s || "").trim();
  let count = 0;
  const parts = text.split(/(\s+)/).filter((tok) => {
    const m = /^[x\u00d7]([1-9]\d?)$/i.exec(tok);
    if (!m || Number(m[1]) > MAX_COUNT) return true;
    count = Number(m[1]);
    return false;
  });
  return count ? { text: parts.join("").replace(/\s+/g, " ").trim(), count } : { text, count: 0 };
}

// `items` sorted by priority (urgent first), each tier keeping its stored order:
// a stable sort, so reordering by hand only ever moves an item within its tier.
export function sortByPriority(items) {
  return items.map((it, i) => ({ it, i }))
    .sort((a, b) => (b.it.priority || 0) - (a.it.priority || 0) || a.i - b.i)
    .map((x) => x.it);
}

// Parse "Item text @card #folderA #folderB/sub" into { text, folders, routes, priority }.
// "@card" tokens can sit anywhere; of the rest, everything before the first "#"
// is the item text. Tags are deduped and normalized; "#unfiled" resolves to no tag.
// `routes` in the result holds the resolved card keys, in the order typed.
// A lone "!" / "!!" anywhere in the line is the item's `priority` (1 / 2), and a
// lone "x3" its `count`; each is in the result only when typed.
export function parseItemAndTags(line, { isTimeCard = false, routes = null } = {}) {
  const input = String(line || "").trim();
  if (!input) return { text: "", folders: [], routes: [] };
  const { rest, keys } = takeRoutes(input, routes);
  const { text: ranked, priority } = takePriority(rest);
  const { text: s, count } = takeCount(ranked);
  // A time card has no folders, so its "#" means nothing: unless the item is being
  // sent to another card, where the "#folder" is for that card.
  if (isTimeCard && !keys.length) return result({ text: s, folders: [], routes: keys }, priority, count);

  const i = s.indexOf("#");
  if (i < 0) return result({ text: s, folders: [], routes: keys }, priority, count);

  const text = s.slice(0, i).trim();

  const raw = s.slice(i)
    .replace(/\s*>\s*/g, SEP) // "#home > repairs" is one tag
    .split(/(\s+)/)
    .map(x => x.trim())
    .filter(Boolean)
    .filter(x => x.startsWith("#"))
    .map(x => x.replace(/^#+/, ""));

  const tags = raw.map(normalizeFolderPath).filter(Boolean);

  const seen = new Set();
  const folders = tags.filter(t => (seen.has(t) ? false : (seen.add(t), true)));
  return result({ text, folders, routes: keys }, priority, count);
}

// The parse result, with `priority` / `count` only when typed (so most results
// keep their plain { text, folders, routes } shape).
function result(parsed, priority, count) {
  if (priority) parsed.priority = priority;
  if (count) parsed.count = count;
  return parsed;
}

// Every (card, folder) an entry should land in: each "@card" crossed with each
// "#folder", or `here` (the card being typed in) when no card was named, and no
// folder when none was given. Time cards have no folders, so they get one
// unfiled spot however many folders were typed. Empty if there is nowhere to go.
export function expandTargets({ folders = [], routes = [] }, here = null, timeKeys = []) {
  const cards = routes.length ? routes : (here ? [here] : []);
  const out = [], seen = new Set();
  for (const cardKey of cards) {
    const fs = timeKeys.includes(cardKey) || !folders.length ? [""] : folders;
    for (const folder of fs) {
      const id = `${cardKey}\u0000${folder}`;
      if (!seen.has(id)) { seen.add(id); out.push({ cardKey, folder }); }
    }
  }
  return out;
}

// "-folderName" (or "-folder>subfolder") command => delete that folder.
export function parseFolderDelete(line) {
  const m = String(line || "").trim().match(/^-\s*([a-z0-9 _\-\/']+(?:>[a-z0-9 _\-\/']+)*)\s*$/i);
  return m ? m[1].toLowerCase() : null;
}

// Reorder `items` in place so their folders come in the order of `order` (folder
// keys, "" = Unfiled), each folder's items keeping their relative order. A folder
// missing from `order` goes last.
export function regroupByFolder(items, order) {
  const rank = new Map(order.map((f, i) => [f, i]));
  const at = (it) => (rank.has(it.folder || "") ? rank.get(it.folder || "") : order.length);
  const sorted = items.map((it, i) => ({ it, i })).sort((a, b) => at(a.it) - at(b.it) || a.i - b.i).map((x) => x.it);
  items.splice(0, items.length, ...sorted);
}

// Split a submitted newline/semicolon blob into { del, text, folders, routes, priority, count }
// entries. If only the last entry carries tags (@card and/or #folder), those tags
// apply to all the untagged entries before it.
export function parseEntries(raw, { isTimeCard = false, routes = null } = {}) {
  const parts = String(raw || "").split(/[\n;]+/).map(s => s.trim()).filter(Boolean);
  const entries = parts.map(line => {
    const del = parseFolderDelete(line);
    const { text, folders, routes: keys, priority, count } = parseItemAndTags(line, { isTimeCard, routes });
    return { del, text, folders, routes: keys, priority, count };
  });

  const tagged = (e) => (e.folders?.length || 0) + (e.routes?.length || 0) > 0;
  const nonDel = entries.filter(e => !e.del);
  if (nonDel.length > 1) {
    const last = nonDel[nonDel.length - 1];
    if (tagged(last) && nonDel.slice(0, -1).every(e => !tagged(e))) {
      nonDel.slice(0, -1).forEach(e => { e.folders = last.folders.slice(); e.routes = last.routes.slice(); });
    }
  }
  return entries;
}
