// Runs once when tomorrow.html loads: pulls incomplete non-time-card items
// from Today into Tomorrow. The rules (dedup via __carried, dropping what was
// finished/deleted on Today, respecting edits made on Tomorrow) live in
// rollover.js, shared with End Day and Jump to today.

import { dayKey, loadLocal } from "./storage.js";
import * as state from "./state.js";
import { reconcileCarried } from "./rollover.js";

export function syncFromToday() {
  const todayData = loadLocal(dayKey(0), {}) || {};
  // state.getDay() is Tomorrow's live object; reconcileCarried mutates it in place.
  if (reconcileCarried(todayData, state.getDay(), state.TIME_KEYS)) state.saveNow();
}
