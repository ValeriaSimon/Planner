# Planner App — Functional Specification

## 1. Pages and Routing
- **index.html** = Landing / Sign-in.  
  - Shows “Sign in!” header and a Google Sign-in button.  
  - If already signed in → redirects to `today.html`.  
  - If not signed in → stays on `index.html`.

- **today.html** = Main planner for current day.  
  - `data-day-offset="0"`.  
  - Provides daily cards (Morning, Daytime, Evening, Work, Planner, Home, Shopping, Food/Menu, Notes, plus the two partner "can you please..." cards). Six sit on the page as glass panes (the three time blocks, Work, Home, Shopping); the rest are tucked away behind the light garland, the fridge, and the corner buttons (see 4.10).  
  - Includes buttons:  
    - Plan tomorrow (`tomorrow.html`).  
    - End day (archives today, sets tomorrow, triggers downloads).  
    - Jump to today: the first item of the gear menu, only shown while the planner date trails the real date (the gear then carries a small gold dot); see 4.6a.  
    - Download today (exports JSON), Restore (imports JSON) and Set archive folder: in the small menu behind the gear (a Font Awesome gear) in the bottom-right corner (above the sync dot); the archive item is a folder icon with the text "Set archive folder" (ids `download-today`, `restore`, `set-archive-folder` unchanged).

- **tomorrow.html** = Planner for next day.  
  - `data-day-offset="1"`.  
  - Similar layout to Today, with “Back to current day” link.

## 2. Authentication
- Firebase Auth + Firestore.  
- On sign-in:  
  - User is redirected to `today.html`.  
  - Firebase sync begins for Today and Tomorrow days, Notes, and Countdown.  
- On sign-out:  
  - User is redirected to `index.html`.

## 3. Data Model
Stored in **localStorage** with Firebase sync:
- `planner:YYYY-MM-DD` → day object:
  - Keys = cards (`morning`, `daytime`, etc.) with `{ type:"checklist", items:[], smoke:bool }`.  
  - `__smokes` = daily smoke count.  
  - `__ui` = UI state (collapsed folders/cards).  
  - `__carried` = carried over items meta.  
  - `__carriedFolders` = Today's folder order per card as of the last carry-over (see 4.8).  
  - `__clearedDone` = archive of cleared items.  
  - An item may also carry `bulb` (a garland bulb number, `beb` / `beba` cards only; see 4.10).  
- `planner:YYYY-MM-DD:bullets:food` → array of bullet items.  
- `planner:notes` → global notes (array).  
- `planner:countdown` → { target, label }.  
- `planner:drawer` → deferred/recurring items queue.  
- `planner:templates:v1` → saved templates `{ name: [item text, ...] }`.  
- `planner:unsynced:<key>` → fields still owed to Firestore (see 4.9).  

Export format includes `{ version, date, day, bullets, notes }`.

## 4. Core Features

### 4.1 Greeting and Header
- The header has two levels. On top, the greeting (Today only) with the "Planning for ..." date line beside it on its right, vertically centred on it. Under them, on one line, the quick-add box (left, under the greeting) and the buttons (Plan tomorrow, End day; "Back to current day" on Tomorrow) flush right. Tomorrow has no greeting: its date line sits alone on the top level. The whole header sits about 1rem higher than the board (relative offset, the board does not move) so the active time card, which grows slightly, never touches it. Tomorrow always has the morning look (`data-band="am"`, set by an inline script and by `updateGreeting()` before the first paint), whatever the time is.
- Title = `Wed 05-Oct` style.  
- Header = `Wednesday, 5th of October` style.  
- Greeting = based on time:
  - Morning: “Good morning!” (6:00 to the end of the Morning block)  
  - Afternoon: “Good afternoon!” (to the end of the Daytime block)  
  - Evening: “Good evening!” (the rest, through the night).  
- The background scene follows the same three bands and changes together with the greeting (4.10). Both are re-checked every five minutes, so a page left open moves on from morning to evening by itself. (Functions: `updateGreeting()` in `day-view.js`, `bandFor()` in `band.js`.)

### 4.1a Quick add
- A rounded input under the date line on Today and Tomorrow files an item into any card of that day: `Call the plumber @home #repairs`. It follows the same typing rules as every other input (see section 6), including `;`/newline batches.
- A line that names no card asks "Which card?" with a button per card. Esc, Cancel or typing again abandons the question. Nothing is added until every line has a card, and the typed text stays in the box until then. An `@word` that isn't a card is kept in the text (and mentioned in the question).
- Afterwards it says what happened: "Added 1 item to Home › Repairs", "Already there, nothing added." for a duplicate, "Created Home › Garden" for a folder-only line. `-folder` commands only work inside a card.
- (Functions: `wireQuickAdd()` in `quickadd.js`.)

### 4.2 Cards
- **Time-block cards (Morning, Daytime, Evening):**
  - Hours displayed (`data-start`, `data-end`).  
  - Highlight current block (scale up) in Today view. (Functions: `highlightCurrentBlock()`)  
  - Never collapse by themselves: they start open and stay open until the user closes one with its caret (remembered for the day, like every other card). (Functions: `wireCarets()`, `applyCollapsedUI()`, `setManualCollapsed()`, `isManualCollapsed()`)  
  - No carryover: undone tasks stay on their own block and are never moved to the next block, to tomorrow, or archived by End Day.
- **Other cards (Work, Planner, Home, Shopping, Food/Menu, Notes):**
  - Not time-bound.  
  - Manual collapse remembered in UI state. (Functions: `wireCarets()`, `applyCollapsedUI()`, `setManualCollapsed()`, `isManualCollapsed()`)  
- **Planner card:** a regular folder checklist (key `planner`) for to-dos about the planner app itself, so they don't crowd the workspace. It is not shown on the page: a round button in the right column, under the countdown (Today and Tomorrow), opens it in a popup. The popup closes with ×, Esc (not while an inline edit is being cancelled with Esc) or a click on the dimmed backdrop. The card is still in the page, just hidden, so it carries over, backs up and is reachable from the drawer and by `@planner` routing exactly like Work. It never collapses (`data-no-collapse`; it has no caret). The button turns gold and enlarges on hover (and while an item is dragged over it); drag an item from any card onto it to send it to the Planner card. (Functions: `wirePlannerPopup()` in `planner-popup.js`.)
- **Beb and Beba** are two ordinary checklist cards (keys `beb`, `beba`: "Beb can you please...", "Beba can you please...") for things the two of you ask each other to do. They are not on the page as cards: the Edison-bulb garland across the top is a view of them, and clicking the "Beba ♥ Bebul" plate (or the `+N` chip when there are more open items than bulbs) opens both full cards in a popup, where folders, priorities, edit, delete, counters, Clear checked, drag and `@beb` / `@beba` routing all work as on any card. See 4.10 for how the garland works.
- **Food/Menu and Notes** are bullets cards (keys `food`, `notes`), each in its own popup: the fridge opens Menu, the sticky notes on its door open Notes (the same sheet as Menu). Both take a dragged item (append, keeping the item's folder), and `@menu` / `@notes` routing is unchanged.
- **Checklists:**
  - Each item: checkbox, inline edit, drag-and-drop reorder.  
  - Supports `#tags` → folder grouping with headers. If multiple tags are present, a new item should be created within each folder. (Functions: `parseItemAndTags()`, `normalizeFolderPath()`, `ensureFolderHeader()`, `updateFolderCounts()`, `findDupInFolder()`, submit handler in `wireChecklist()`)  
  - Supports `-folderName` → delete folder command. (Functions: `parseFolderDelete()`, `deleteFolderCommand()`)  
  - While editing, typing `#folder` reroutes the item to that folder. (Functions: edit commit handler in `wireChecklist()`, `moveItemToFolder()`) 
  - **Drag an item onto another card to move it there.** Grab the row (or its `⋮⋮` handle) and drop it on any other card; the card you hover grows slightly (4%, `.drop-hot` in `input.css`; it stacks with a time card's own current-block scale) instead of getting a border. Dropping on a row puts it next to that row (top half = before, bottom half = after) in that row's folder; dropping on a folder header files it in that folder; dropping on empty card space appends it and keeps the item's own folder. Checked state carries over; time cards have no folders, so items land unfiled there. If the target already has an unchecked item with the same text and folder, the move just removes the dragged copy. Works on Today and Tomorrow between any cards, including the Notes/Food bullets cards. Cards in a popup (Planner, Menu, Notes, Beb, Beba) can't be dropped on while the popup is closed, so their stand-ins take the drop instead: the Planner button, the fridge door (Menu), the sticky notes (Notes) and each half of the garland (Beba / Beb), all appending and keeping the item's folder. A lit bulb can be dragged onto any other card like a row. Items can't be dragged out of an open popup onto other cards. HTML5 drag-and-drop doesn't work on touch screens, so this is mouse-only (as is reordering). (Functions: `makeCardDropTarget()` in `dragdrop.js`, `moveBetweenCards()` / `placeItem()` in `cards.js`.) The keyboard equivalent is `@card` (section 6).
  - **Drag a folder header to reorder the folders.** The folder moves with its items and takes the place of the folder it is dropped on (below it when moving down, above it when moving up); the hovered folder's header grows like a drop target. The order is saved per card per day and carried to Tomorrow (4.8). Works on every folder card, bullets included (their folder order is the order of their items). Mouse-only, like all dragging. (Functions: `makeSortable()` in `dragdrop.js`, `regroupByFolder()` in `parsing.js`, `setFolders` in `state.mutate`.)  
  - “Clear checked” button removes checked tasks and archives them in `__clearedDone`. (Functions: `wireClearButtons()`, `wireClearButton()`; persistence via `snapshotDay()` / `snapshotDayImmediate()`)  
- **Bullets (Food, Notes):**
  - Plain text entries with `#tags` folder support. If multiple tags are present, a new item should be created within each folder. (Functions: `wireBullets()` submit flow, `parseItemAndTags()`, `ensureFolderHeader()`)   
  - Supports `-folderName` → delete folder command. (Functions: `parseFolderDelete()`, `deleteFolderCommand()`)  
  - While editing, typing `#folder` reroutes the item to that folder. (Functions: edit commit handler inside `wireBullets()`, `moveItemToFolder()`) 
  - No checkboxes.
- **Priorities (every card).** Each item has a priority: **none**, **high** or **urgent**, shown by an icon (Font Awesome `fa-exclamation`) at the end of the row, right of the text and before the edit and remove buttons: a greyed-out `!` for none, one red `!` for high, two red `!!` for urgent. Clicking the icon cycles none → high → urgent → none. Within each card (and within each folder, where a card has them) urgent items are listed first, then high, then the rest; each tier keeps its own order, so dragging an item only reorders it within its tier (dropped across a tier boundary it settles at the edge of its own tier). On checklist cards checked items still sink below the unchecked ones, each group sorted the same way. Changing a priority moves the item at once. Stored as `priority: 1 | 2` on the item (absent = none). It travels with the item: to another card by `@card` or dragging, through the drawer, quick-add and templates (saved as a trailing `!` / `!!`), and to Tomorrow with carry-over (4.8). Typing it: section 6. (Functions: `sortByPriority()` / `takePriority()` in `parsing.js`, `buildPriorityMarker()` in `render.js`, the `data-role="priority"` click in `list.js`.)
- **Counter items (checklist cards, time cards included).** An item can be something to do several times, typed `Water the plants x3`. It shows `0/3` after its text (brown, before the priority icon), and its checkbox fills from the bottom as times are done. Each click on the checkbox or the text ticks one more; the last one checks the item off like any other; clicking a finished counter starts it over at 0/3; **shift-click takes one back**. Stored as `count` (2 to 20) and, while part-way, `progress` on the item; `done` stays the single flag everything else reads, so sinking checked items, Clear checked and the rest are unchanged. Bullets cards (Notes, Food) have no checkboxes, so there `x3` stays in the text (`Feed the cat x2`). It travels with the item: `@card` routing, quick-add, the drawer, templates (saved as a trailing `x3`), moving between cards (progress comes too; into a bullets card what is left goes into the text), and carry-over (4.8). (Functions: `takeCount()` in `parsing.js`; `step()`, `setCount()`, `remainingCount()`, `progressOf()` in `counter.js`; the `change` handler in `list.js`; `buildRow()` in `render.js`.)

### 4.3 Templates
- Time cards only.  
- “Save template” button stores current list under a name.  
- Folder button shows dropdown of saved templates.  
  - Apply = insert missing tasks.  
  - Delete = remove template.
- Templates sync across devices (Firestore `users/{uid}/meta/templates`, stored as a list of `{ name, items }` because template names can't safely be field names). The first time a device syncs, templates already on it are merged with the server's (server wins on a name clash); after that the server copy is the truth, so deleting a template on one device sticks. A missing server doc never wipes local templates.

### 4.4 Smoke Breaks
- Each time card has a “Smoke break?” toggle, shown as just a gold joint icon (no checkbox circle, no text; the real checkbox is hidden inside the label and keeps the name “Smoke break?”): Font Awesome Pro `fa-sharp fa-regular fa-joint` while off, `fa-sharp-duotone fa-regular fa-joint` with a gold glow once ticked (`--joint` colour). `smoke.js` only toggles `is-on` on `[data-smoke]`; the swap is CSS.  
- Checked = increments global smoke counter once.  
- Unchecking reduces count if previously counted.  
- Counter is shown in the right column in Today view, next to the Planner and Drawer buttons, with the outline joint icon in front of the number. Manual “+” button increments too.

### 4.5 Countdown
- Global countdown card.  
- Two modes:
  - Form: pick datetime + label.  
  - View: live ticking display.  
- Saved in `planner:countdown` (local + Firebase).  
- Reset clears it.

### 4.6 End Day
- Archives today’s tasks.  
- Carries incomplete items to tomorrow, except time-block cards (Morning/Daytime/Evening), which never carry over. Uses the same carry-over rules as the Tomorrow view (`rollover.js`): an item you finished today is not carried, and registered empty folders carry too.  
- Downloads two JSON files sequentially: today and tomorrow.  
- Advances base date in localStorage.  
- Redirects to refreshed Today view.
- The planner date only ever moves forward. If the new date can't be pushed to Firestore (offline), End Day still completes and the date is re-pushed on the next load.

### 4.6a Jump to today
- Shown only while the planner date is behind the real calendar date ("N days behind"), as the first item of the gear menu (4.10) with a gold dot on the gear while it is.  
- One click replaces N End Day clicks: runs End Day's carry-over hop by hop in memory from the planner date to the real today, writes only the real today, backs up the day being left (and the one after it), and sets the planner date to the real today.  
- Morning/Daytime/Evening items never carry (same as End Day). The days in between are left as they were in localStorage.  
- Drawer items due on or before the new date land on the next Today load (the drawer catches up on-or-before).  

### 4.7 Restore
- Imports JSON backup.  
- Writes day/bullet/notes data into localStorage + Firebase.  
- If restored date = current view → reloads page.  
- Otherwise alerts user to switch days.

### 4.8 Tomorrow Sync
- Tomorrow view auto-syncs carried tasks from Today, for all cards **except** the time-block cards (Morning/Daytime/Evening), which never carry over.
- Runs when the Tomorrow view loads (the carry-over is recomputed from Today every time), and again as part of End Day.
- Prevents duplicates by tracking `__carried` keys.
- Folder order carries too, as a three-way merge (`mergeFolderOrder()` in `rollover.js`): if Today's folders were reordered since the last carry-over, Today's order wins; otherwise Tomorrow keeps its own order (so a reorder made while planning Tomorrow survives a reload) and folders new on Today are appended. Today's order at the last carry is remembered in `__carriedFolders`.
- The garland bulb of a Beba / Bebul item carries too (`bulb`, 0 is a valid bulb): the carried copy hangs on the same bulb, or on the one picked on Tomorrow's copy if it was moved there; two items claiming one bulb settle as in 4.10.
- Priority and counters carry too (`CARRIED_PROPS` in `rollover.js`), with the same idea: the carried copy takes Today's value if Today's changed since the last carry-over, otherwise a value set on Tomorrow's copy is kept (so raising an item while planning Tomorrow isn't undone on reload). What Today had at the last carry is remembered in `__carriedPriority` and `__carriedCount` (`"text@folder|value"` per card). A counter carries what is LEFT, not a reset: `Water x3` with one done arrives as `0/2`; with two done it is down to one, so it arrives as a plain item; finished ones don't carry. Templates for the time cards keep priority and count as trailing `!` / `!!` and `x3`.

## 4.9 Sync
- Every local save diffs against what was previously persisted and records the changed fields in a durable ledger (`planner:unsynced:<key>` in localStorage, `sync-ledger.js`); a field is removed from the ledger only when Firestore acknowledges the write. Edits made before sign-in finished, while offline, or just before the tab closed are retried on the next save, when the connection returns, or at the next sign-in.
- Incoming day snapshots are adopted unless they are older than the local copy (`__lastModified`); fields still owed to the server are kept locally. A device that was closed while the other one edited adopts the newer snapshot on load.
- Pending debounced saves are flushed when the tab is hidden or closed.
- A new device (empty storage) must never overwrite the server with blanks. The blank card every page registers at load, and the empty Tomorrow that `ensureEmptyDay` writes, are not "changes" for a field that was never stored locally (`isBlank()` in `diffTopLevel`), so nothing is owed until the user really edits something. Likewise a device whose planner date is only its own default (`planner:baseDateAuto`, set when the date was invented rather than chosen) adopts the household's planner date instead of pushing its own over it (`planBaseDateSync()`).
- Sync status dot (bottom-right corner, `sync-status.js`): grey = connecting, green = everything delivered, amber = a write is in flight, red with “Not synced — will retry” = changes are saved on this device only (offline, a failed push, or a listener error such as permission denied). Hidden on the sign-in page.
- Synced documents: day docs, bullets, notes, countdown, drawer, templates, planner date.
- Run the unit tests with `npm test`.

## 4.10 The look (scene, bands, plants, garland)
Only presentation; every behaviour above is unchanged.
- **Scene and bands.** A full-page greenhouse picture sits behind everything, one per band (`am` = `greenhouse_morning.webp`, `mid` = `greenhouse_afternoon.webp`, `pm` = `greenhouse_night.webp`), crossfaded when the band changes. `data-band` on `<html>` (set from the greeting's hours, `band.js`, and once by an inline script in the page head before first paint) also switches the theme: `input.css` has one complete block of the same 46 variables per band (`:root, html[data-band="mid"]`, `html[data-band="am"]`, `html[data-band="pm"]`: text colours, glass, gold, garland, ambient), and every colour or effect on the page reads them, so text, glass, gold, lights and popups follow the time of day. The blocks are what the **Planner themes** artifact edits and writes (it holds the same values; its Copy CSS output replaces those three blocks). Icons come from the Font Awesome Pro kit `6d1adeb4f1` (stylesheet link in `today.html` and `tomorrow.html`). Petals fall in the morning band, butterflies wander in the daytime band and fireflies drift at night (one set per band, switched by `--petal-on` / `--fly-on` / `--firefly-on`; `scene.js` builds them, `ambient.js` moves them; off for `prefers-reduced-motion`). Each one has its own speed and path (butterflies wander on curving routes and leave and re-enter the screen, petals fall and sway at different speeds, fireflies hover), they float in front of the cards (`.ambient`, z-index 30, below the gear and popups, `pointer-events: none`; butterflies are 2.4rem wide), and any of them within about 6rem of the mouse is eased out of the way, so nothing is ever in the way of a click.
- **Glass cards.** Six frosted panes (`.card.glass`: blur, thin light edge, diagonal glare) over the scene. The current time block gets a gold edge and a sun (a moon at night): the same `scale-105 z-10 shadow-xl` toggle as before, restyled. Rows, folder headers, checkboxes and the priority / edit / delete buttons are built by `render.js` with the `row*`, `cbx*`, `folder-*` classes. The page is sized in `rem` with a root size from the window (`clamp(12px, min(.7vw, 1.4vh), 19px)`), so it scales and fits one screen without scrolling on desktop (item lists scroll inside their card); under 900px the cards stack and the garland scrolls sideways.
- **Plants.** Each of the six cards has a plant (`data-plant`: sunflowers = Morning, tulips = Daytime, lavender = Evening, roses = Work, hydrangea = Home, the plain plant = Shopping) that blooms **with the clock, not with the checkboxes**: five pictures per plant (`images/plant_<name>_stage1..5.png`; stage 1 is already a complete small plant, never a bare sprout), so a card with nothing on it grows just the same. The Morning plant grows through the Morning block (10:00 to 14:00, from the card's `data-start` / `data-end`): stage 1 until 10:00, then one stage per fifth of the block, so it is in full bloom (stage 5) from 13:12, before 14:00. Every other plant grows through the whole day, 6:00 to 24:45 (the same rule, in fifths of the span, so stage 2 from 9:45, 3 from 13:30, 4 from 17:15 and stage 5 from 21:00). Before 6:00 the day just gone is still in full bloom; on Tomorrow's page nothing has started, so every plant is at stage 1. The new picture fades in over the old and the plant pops when it grows; the page repaints once a minute. (`timeStage()` / `plantFile()` in `growth.js`, `wirePlants()` in `plants.js`, called from `initDayView()`.)
- **Garland.** One strand across the top: the left half gold hardware for Beba, the right half black for Bebul (the `beb` card), as the plate between them reads, "Beba ♥ Bebul" (the socket picture is white and is tinted in CSS), six bulbs each. It is a view of the `beba` and `beb` cards (kept in their popup, their data keys and titles unchanged), redrawn after every render of those cards (`onCardRendered()` in `render.js`):
  - a lit bulb = one open item of that card, and **it stays on the bulb it was lit on**, whatever its priority: the bulb number is stored on the item as `bulb` (0 to 5, left to right in the half; absent until the item has been lit from the garland). Items with no bulb yet (added from the card, by `@card`, quick-add or a drag) take the first free bulbs, urgent first; ticking one off or lighting another writes down where the lit ones hang, so nothing slides along. Its text is under the bulb (`!` / `!!` for priority, `1/3` for a counter, two lines at most, full text on hover); checked items are not shown. The bulb number travels to Tomorrow with carry-over (4.8). (`bulbSlots()` in `growth.js`);
  - **click an empty bulb**, type, Enter: the text goes through the card's own input, so `#folder`, `!`, `x3`, `@card` and the duplicate rule all work exactly as typed into the card, and **that bulb lights**; Esc or clicking away cancels. The typing box slides back on screen on the outermost bulbs;
  - **click a lit bulb**: same as ticking the item's checkbox (so a counter takes one tick, shift-click takes one back, a plain item is checked off); the light fades out and its text goes. The item stays checked in the popup until "Clear checked", like on any card;
  - more open items than bulbs: a `+N` chip by the plate opens the popup, and a waiting item takes a bulb as soon as one frees up;
  - each half takes an item dragged onto it, and a lit bulb can be dragged onto another card.
  (`garland.js`; the stand-in drag source is `makeItemDragSource()` in `dragdrop.js`.)
- **Right column.** Its left margin to the cards equals its right margin to the page edge (1.6rem). Countdown (same two modes), then the smoke counter (Today only; its number has a fixed two-digit width so the buttons beside it never shift as it grows) with the Planner and Drawer buttons (the Drawer, with its count badge, is on Today only), then the fridge.
- **Popups** (`popups.js`, plus `planner-popup.js` and the drawer's own wiring): `data-popup="people|food|notes"` overlays opened by any `[data-popup-open="name"]`, closed by `[data-popup-close]`, the backdrop or Esc (not while an inline edit is being cancelled with Esc); `[data-drop-card="key"]` marks elements that take a dragged item for a card in a popup. The Planner and Drawer overlays are restyled the same way.
- **Gear menu** (`gear.js`): bottom-right, above the sync dot, opening upwards; holds Jump to today (Today only, while the planner trails), Download today (Today and Tomorrow), Restore and Set archive folder (Today only). Closes after a choice, on an outside click or Esc.
- **Gold and text.** Titles, buttons and highlights use the gold of the bulb sockets instead of yellow or orange: `--gold` / `--gold-hi` (button surfaces, with a darker edge), `--gold-text` (the big titles, as clipped gradient text, darker with a pale halo by day and lighter at night) and `--title` (one flat gold for borders, icons and small figures), all in `input.css`. Anything written on a gold surface is `--navy` (white in the current themes) and gets a thin (0.3px) border in `--gold-ink-edge` (`#614109`, through the derived `--on-gold-fx` text-shadow) so it stays readable; Plan tomorrow, End day, Back to current day, Add, Clear checked and the popup buttons are all `.pill.gold` / `.gold-btn`-style gold buttons. Every button, the name plate and the Plan tomorrow / End day pills included, is written in the Add button's font (`--font-sec`, Borel); Pacifico is for titles, times and the countdown only. Cards are lightly frosted (`--pane` about 20 to 34% opaque, 8px blur) so the scene shows through; raise `--pane` or the blur on `.glass` if text ever gets hard to read.
- **Text centring.** The two fonts (Pacifico, Borel) have odd built-in line metrics, so text sat high or low in buttons, inputs and pills. `input.css` therefore declares both fonts itself (Google's own files and subsets) with `ascent-override` / `descent-override` / `line-gap-override` that re-centre every line box on the middle of the letters. Give controls **symmetric padding** and they are centred; never add a bigger top or bottom padding to compensate. (The `<link>` to Google Fonts is gone from `today.html` / `tomorrow.html` because of this; the sign-in page still uses it.)
- Art lives in `public/images/` (backgrounds 3200x1640, plants 480x680, bulb parts 100x184, fridge 440x880, sticky notes 220x190, butterflies 96x96, petals 48x48; `garland.png` and `fav.ico` are used by the sign-in page and the tab icon, nothing else is kept).

## 5. UI Behavior
- All carets toggle collapse state with persistence.  
- Folder headers show counts and can collapse all with Alt/Meta click.  
- “Unfiled” folder is hidden unless items exist.  
- Drag-and-drop works within and across folders (deduping duplicates), across cards, and on folder headers to reorder folders.  
- Inline edit with Enter=save, Escape=cancel.  
- “Plan tomorrow” and “Back to current day” links switch offset.  
- Download buttons always snapshot before saving.
- The plants, background and garland are described in 4.10; they are decoration and never change what a card holds.

## 6. Card Input Commands (typed syntax)
Typed into a card's "Add" field before submitting, inline while editing an existing item, in the drawer's stash field, or in the quick-add box (4.1a). All of them use the same parser. (Functions in `parsing.js`: `parseEntries()`, `parseItemAndTags()`, `expandTargets()`, `parseFolderDelete()`, `normalizeFolderPath()`; in `cards.js`: `cardAliases()`, `placeEntry()`.)

### Folder cards — Work, Planner, Home, Shopping, Food/Menu, Notes
Time cards (Morning/Daytime/Evening) don't support any of this — see below.

- **Add a plain item** — type text, press Add (or Enter). No `#`/`-` syntax needed.
- **Add multiple items at once** — separate with a semicolon or newline: `Milk; Eggs; Bread` adds three separate items in one submit. (Commas are NOT separators, so `Milk, Eggs, Bread` is one item.)
- **File an item into a folder** — append `#folderName`: `Buy a gift #ideas` creates/uses an "Ideas" folder and files the item there.
- **File an item into multiple folders at once** — append more than one tag: `Book flights #travel #work` creates the same item once inside each folder.
- **Share one tag across a batch** — if only the *last* item in a semicolon/newline batch carries a tag, it's applied to all the untagged ones before it: `Pasta, Tacos, Salad #dinner` files all three under "Dinner". Doesn't trigger if any earlier item already has its own tag.
- **Send an item to another card** — `@card`: `Call the plumber @home #repairs` puts it in Home's "Repairs" folder, from any card's field (see "Card routing" below).
- **Re-adding a checked-off item** works: only unchecked items count as duplicates.
- **Create an empty folder** — type just the tag with no item text: `#groceries` creates the "Groceries" header with nothing in it yet.
- **Delete a folder** — `-folderName`: removes the folder header and moves any items inside it to Unfiled. `-unfiled` is blocked while Unfiled still has items.
- **Move an existing item to a different folder** — click ✎ to edit, add/change the `#folder` tag in the text, then Enter (or click away) to commit — Escape cancels. Only the first tag found is used to reroute; editing without a `#tag` just updates the text and keeps the current folder. If you edit an item down to just a `#tag` the original text is kept and the item is only moved. Adding `@card` while editing moves the item to that card instead (with the `#folder`, if one was typed).
- **Reorder or re-file by dragging** — drag an item's `⋮⋮` handle to reorder within a folder, or drop it under a different folder's header to re-file it. Drag a folder's header to reorder the folders themselves (see 4.2).

### Priorities (`!` / `!!`)
- A lone `!` (high, one icon) or `!!` (urgent, two icons) anywhere in an item sets its priority, on any card: `Call the bank !!`, `! renew passport #admin`, `Book dentist #health !`. Only a standalone token counts: `Call mum!`, `!!!` and `a!!b` stay as text.
- It works everywhere an item is typed: a card's Add field (time cards too), inline edit (a `!` typed while editing sets the priority; editing without one keeps it), the drawer (`Renew insurance !! @home` stashes the priority and lands urgent), quick-add (and the "Which card?" answer applies it), and with `@card`: `Pay invoice @work @notes !!` is urgent in both cards. Moving an item to another card keeps it.
- Re-typing an item that already exists (same text and folder) is still skipped as a duplicate; change its priority with the icon.

### Counters (`x3`)
- A lone `x3` (or `×3`) anywhere in an item makes it a counter of 3, on any checklist or time card: `Water the plants x3`, `Take a pill x2 @am`, `x4 stretch #health`. The number is 2 to 20; `x1` means once, i.e. no counter. Anything else (`x64`, `3x`, `box3`) is plain text.
- Works wherever an item is typed, like `!`: a card's Add field, inline edit (an `x5` typed while editing sets the count, keeping what is done; `x1` makes it a plain item again), the drawer, quick-add, and with `@card`. In a card without checkboxes (Notes, Food) the `x3` stays in the text.
- Re-typing an item that exists (same text and folder) is still skipped as a duplicate; that is what a counter is for.

### Folder name rules
- Case-insensitive; normalized to lowercase with spaces turned into hyphens (`#Grocery List` → `grocery-list`, displayed as "Grocery List").
- Allowed characters: letters, digits, spaces, `_`, `-`, `/`. Anything else is stripped.
- Max 48 characters.
- The name "unfiled" is reserved — tagging `#unfiled` is the same as leaving an item untagged.

### Card routing (`@card`) — the same everywhere
- `@card` names the card an item goes to; `#folder` names the folder inside it. It works in a card's Add field, in inline edit, in the drawer and in the quick-add box.
- A card answers to its key and to its heading, ignoring case: `@work`, `@home`, `@planner`, `@groceries` (or `@shopping`), `@menu` (or `@food`), `@notes`, and so on. The time cards answer to `@am`, `@mid` and `@pm`.
- `@card` can sit anywhere in the line. Naming several cards (`@home @work`) or several folders puts the item in each combination. Naming the card you are typing in changes nothing. An `@word` that isn't a card name is just text (`ask @dana`, `bob@x.com`), so it can't swallow part of an item by accident.
- Just `@card #folder` with no item text creates that folder in that card.
- In the drawer every item must name its card: `Take meds @am; buy a gift @shopping #ideas` stashes one entry per card and folder. The old `#am` style no longer routes.
- Duplicates are skipped as usual (an open item with the same text and folder), except on time cards, which allow repeats.

### Time cards — Morning, Daytime, Evening
- Plain text. `#` and `-` have no special meaning here and folders are disabled entirely on these three cards, with one exception: `@card` still works in their Add field, and then `#folder` is that other card's folder (`Pay bills @work #money`).

### Collapsing (not typed, but related)
- Click a folder header's caret to collapse/expand just that folder.
- Alt-click (or Cmd/Meta-click) any folder caret to collapse/expand *every* folder on that card at once.
- Click a card's own caret (top-right) to collapse/expand the whole card; every card, the time blocks included, remembers this per day and nothing collapses automatically.

## 7. Local development
- `npm run dev:live` — one process, live reload, two servers:
  - `http://localhost:3000` the real app (sign in as usual; talks to the real Firestore).
  - `http://localhost:3100` a sandbox: sign-in and Firestore sync are replaced by stubs, the first visit seeds sample items and puts the planner date 3 days behind (so "Jump to today" shows), and its "reset" link starts over. It has its own port, therefore its own localStorage, so it never sees or changes the real app's cached data.
- Pages reload when anything in `public/` changes; a CSS-only change swaps the stylesheet in place. The Tailwind watcher runs alongside, so new classes compile as you save. (A long watch session can keep classes you've since removed in `output.css`; rebuild once with `npx tailwindcss -i ./input.css -o ./public/output.css` before committing.)
- `npm run dev:sandbox` — sandbox only. `npm run dev` is the plain static server (no reload). `npm test` runs the unit tests.
