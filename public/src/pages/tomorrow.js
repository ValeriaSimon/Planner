import { wireAuth } from "../auth.js";
import { initDayView } from "../day-view.js";
import { wirePlannerPopup } from "../planner-popup.js";
import { wireQuickAdd } from "../quickadd.js";
import { wirePopups } from "../popups.js";
import { wireGear } from "../gear.js";

wireAuth();
initDayView(1);
wirePlannerPopup();
wirePopups();
wireGear();
wireQuickAdd();
