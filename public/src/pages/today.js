import { wireAuth } from "../auth.js";
import { initDayView } from "../day-view.js";
import { wireEndDay, wireJumpToToday, wireRestore, ensureEmptyDay } from "../endday.js";
import { processDrawerForDate, wireDrawerModal, refreshDrawerBadge } from "../drawer.js";
import { getPlannerDate, ymd } from "../storage.js";
import { wirePlannerPopup } from "../planner-popup.js";
import { wireQuickAdd } from "../quickadd.js";
import { wirePopups } from "../popups.js";
import { wireGear } from "../gear.js";

wireAuth();
initDayView(0);

wireEndDay();
wireJumpToToday();
wireRestore();
ensureEmptyDay(1);

wireDrawerModal();
wirePlannerPopup();
wirePopups();
wireGear();
wireQuickAdd();
processDrawerForDate(ymd(getPlannerDate(0)));
refreshDrawerBadge();
