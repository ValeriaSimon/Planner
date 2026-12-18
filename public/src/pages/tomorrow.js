import { wireAuth } from "../auth.js";
import { initDayView } from "../day-view.js";
import { wirePlannerPopup } from "../planner-popup.js";

wireAuth();
initDayView(1);
wirePlannerPopup();
