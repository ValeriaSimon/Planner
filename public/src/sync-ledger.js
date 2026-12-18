// Durable "owed to the server" ledger. Every local save records which fields of
// which key still have to reach Firestore; an acknowledged write clears them.
// Without it a patch is fire-and-forget: an edit made before sign-in finished,
// while offline, or in the last moments before the tab closed was dropped for
// good, because the next save only diffs against what's already on disk.
//
// Pure (storage is injected) so it's unit-testable without a browser.

const PREFIX = "planner:unsynced:";

// Stand-in "field" for keys that are written to Firestore whole (bullets,
// notes, countdown, drawer) rather than patched field by field.
export const WHOLE = "*";

export function createLedger(store = globalThis.localStorage) {
  const k = (key) => PREFIX + key;

  function read(key) {
    try {
      const raw = store.getItem(k(key));
      return new Set(raw ? JSON.parse(raw) : []);
    } catch { return new Set(); }
  }
  function write(key, set) {
    try {
      if (set.size) store.setItem(k(key), JSON.stringify([...set]));
      else store.removeItem(k(key));
    } catch { /* storage full/unavailable: worst case a retry is skipped */ }
  }

  return {
    read,
    add(key, fields) {
      const s = read(key);
      fields.forEach(f => s.add(f));
      write(key, s);
      return s;
    },
    clear(key, fields) {
      const s = read(key);
      fields.forEach(f => s.delete(f));
      write(key, s);
    },
    keys() {
      const out = [];
      for (let i = 0; i < store.length; i++) {
        const name = store.key(i);
        if (name && name.startsWith(PREFIX)) out.push(name.slice(PREFIX.length));
      }
      return out;
    },
    size() {
      return this.keys().reduce((n, key) => n + read(key).size, 0);
    },
  };
}
