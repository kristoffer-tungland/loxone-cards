# Design guide

How the pyloxone-cards are built and why. The rules for working with PyLoxone are in [AGENTS.md](../AGENTS.md) and come first. Read this before adding a card: every new card should feel like the same family — a Loxone control as the Loxone app shows it, but a good citizen of Home Assistant.

## 1. Principles

1. **Look and think like Loxone.** Start from the Loxone app / web interface for that control (layout, wording, colours, what is shown first). Take screenshots of the real control before designing.
2. **Behave like Home Assistant.** Theme variables, the sections grid, the visual editor, HA's own pickers, tap for a dialog. Never hard-code a dark-only look.
3. **Add what neither has.** Each card may add insights that come from HA's history (trend, time to target, share of time, energy today …), but they go *below* the Loxone part and never change the Loxone layout.
4. **Read-only by default in tests.** Controls send commands to a real house. Tests open menus and render states; they do not press − / + or pick modes unless the user asks.

## 2. Visual language (taken from the Loxone app)

| Element | Rule | Where it is used |
|---|---|---|
| Temperature | Whole degrees large, `°` superscript, decimal small and grey after it: **26°.7** (decimal separator of the locale). Light weight (300). | `_bigTemp` + `splitTemperature`; to the left on the full room controller, under the room's name in the middle |
| Status pill | Icon + label + chevron, rounded 8 px, surface background. Opens a menu when it is a choice, or a page of the dialog when the choices need explaining. | room controller (operating mode) |
| Mode pill | Calendar icon + mode name + chevron, opens the timer modes. | room controller |
| Schedule page | The app's calendar: a column for each operating mode in Loxone's order, hours down the side, a block for each period in the mode colour with a flame or snowflake and the temperature, and a line for now. Names and hours stay in view while it scrolls; it opens at the mode that applies now (bold) and the time now. A sensor icon marks a period that waits for presence. A tap on a block shows its exact times over the lower edge, or opens the form. A held period (350 ms, a mouse at once) comes loose with a dot on each end; it moves in quarters, scrolls the calendar at the edges, and is sent with Save in the bar below, never by letting go. The three lines switch to the app's list, one operating mode at a time, with what applies outside the periods under it; its bin turns red and puts the minus of the modes page on every period, which deletes at once. It fills the dialog, which is wider for it on a large screen, and its name stands in the title. Reached from the pencil at Schedule in the mode menu and from the day bar. Building protection is sand, as in the app. | room controller |
| Schedule form | A page of the calendar, from a block (change), a gap or the plus in the header (new). Mode chips with the colours of the calendar, a stepper for a fixed temperature, chips for the days and the other operating modes (several at once), then one box with all day, start, end and presence. Save is green and Delete asks once more on the same button. A line tells when other periods are cut. The form stays open with an error until the Miniserver has confirmed; the calendar comes back where it was. | room controller |
| Schedule modes | Behind the cogwheel in the header of the calendar, as in the app: the modes in use with a red minus, their priority and a handle to drag (arrow keys too), then the other modes with a green plus, which puts one on top. Save stays at the lower edge, and a red line names the modes that lose periods. | room controller |
| Mode menu | The app's list: the schedule first, then comfort, eco, building protection and fixed setpoint, each a box with a neutral outline icon, what it does and the range it keeps ("> 21.5°", "15° – 28°"), and a green "Current" on the one that runs. A mode opens in place to its end time (chips 1 h, 3 h, tomorrow 06:00, a date and time field; today 23:59 first, as in Loxone) and one Start / Change button. One element for all layouts (`modes.ts`): a dialog of its own, or a page of the dialog when the full card is in one (`dialogPage()`). The mode pill says "Schedule" while nothing overrides it; a running end stands after the mode ("Eco until 21:30") and as a faded segment on the day bar. | room controller |
| Set temperatures | The app's page, as the second page of the mode menu: a blue and an orange half bar, comfort (green dot) and eco to the left, the protections to the right. The places are fixed, not to scale. A tap on a temperature opens its − / +, one at a time. A room that only heats has no comfort and eco for cooling, but both protections. Eco is shown as a temperature but stored and sent as an offset. The new value shows at once, is sent 1.2 s after the last tap, and is taken back with a message if Loxone has not reported it after 8 s. | room controller |
| Control box | Slightly lighter surface, − / value / + with the value's role under it (`MIN`, `MAX`, `TARGET`). | room controller |
| Day bar | 00–24 bar, coloured segments per mode, a marker and `Fri 22:16` label for now, legend "● Mode since 21:58". | room controller |
| Section titles | Small, bold, secondary colour ("Room conditions"). | room controller |
| Tiles | Label top, value, reserved hint line so values in a row line up. The whole tile is a button to the dialog of its entity. | room controller conditions |
| Lists | One rounded row per item, name + secondary line, status right. | load manager loads |
| − / + buttons | Neutral (no colour), subtle border for contrast. | all |
| Switch | As in the Loxone app: a dark rounded square (`--lx-control-bg`, Loxone's `rgba(0, 0, 0, 0.3)`, 8 % on a light theme via the `light-theme` host attribute, shared with the mood button; 40 px, 36 px in a tile; 10 px corners) holding a narrow pill (13 px wide, translucent rim). The pill is white on the left when off and slides right and turns yellow when on (no glow — the glow is only for the light's icon). Right-aligned in a tile; right of the slider in a row. | light controller |
| Mood button | Three overlapping circles (one on top at full strength, the two below at ~25 % and ~55 % opacity, as in Loxone; our own SVG) + chevron; opens the moods. In a tile it sits next to the mood, in a row at the far right. | light controller |
| Full light page | As the Loxone app since December 2026: name, power button beside the master brightness (one field: value in the middle, two suns that step it by 5 %, drag anywhere between them; pending value shown, one call after 0.4 s, never off), moods as tiles (the active one tinted yellow, `+` / `−` in the corner mixes; four, then "See all (8)", where the number is the moods not in view, with an active one from behind it in the fourth place), the light circuits in one box, presence detection. "Off" is not among the moods, as the power button does it. The overview opens this page; `page: individual` gives only the light circuits. | light controller |
| Editing moods | The app's two pages inside the card: all moods as tiles (handle, pencil, bin; the bin asks in the tile), and one mood (✕, title, ✓). Changes to the list are sent at once, shown at once, and taken back with a message if Loxone has not reported them after 8 s. A new mood is done when Loxone lists it. The app edits what a mood holds without touching the light; PyLoxone cannot read that, so our page has the live circuits and a switch "Save the light as it is now", which turns on when a circuit is changed. Icons, the default mood and hiding moods are missing in PyLoxone. | light controller |
| Circuit row | Name and brightness over a thin slider with a round knob in the text colour, as in the app; a switch instead when not dimmable. All rows share one box. The name opens the dialog of the light. | light controller |
| Colour button | For RGBW / colour lights (HA modes `hs`, `rgb*`, `xy`, `color_temp`): a pill in the light's colour before its percentage, a faint rainbow when off, stripes for a sequence, a sun for the daylight. Opens the colour page. Beside the master brightness a colour wheel opens it for all circuits. | light controller circuits |
| Colour page | A page of the full light card, as in the Loxone app: tabs White, Colors, Sequence and Daylight, each only when the light and PyLoxone can. Brightness first, then the colour now, the slider (warm to cold) or the field (hue left to right, white at the top; the arrow keys work too), Save, and tiles with ready-made and saved ones. At the top a cross and a check mark, as in the app: everything is sent at once (on release), the cross sends back what the light had when the page was opened, the check mark leaves it. The daylight starts when its tab is chosen; a sequence with the first change, or with the check mark. For all circuits the cross puts back each one, where the app does nothing. Closing the dialog around it keeps the change. Opens on what runs. **The room's daylight** is a page of its own with an arrow back: the two temperatures (sliders only when `set_daylight_config` has the fields `min_temp` and `max_temp`), a drawing that is not to scale, two times and the switch for the sun. Each change is saved at once. | light controller |
| Power bar | Thin horizontal bar (10 px, so it does not look like a slider), green / yellow / red by severity, a tick for the instant power. Icon in the same colour. The main (bold) line is the available power, as on Loxone's tile, replaced by an alert (locked loads yellow, exceeded red); the power of the maximum stands above the bar. Read-only: the whole card opens more-info. The bar and the alerts are our addition. | load manager tile, row |
| Load chips | Option instead of the load list: one chip per running load, green dot (yellow and "Reduced" when reduced), centred under the available power; "No active loads" when none. Locked loads stay in the header's chip. | load manager |
| Light overview | Title, two wide buttons (all on, all off), "On in 5 rooms", then one row per member: icon, name over "Mood X is selected", chevron button right (`--lx-control-bg`). A tap on a row selects it (lighter, bold name), one or several; the controls at the top then act on the selected rooms themselves, the mood button appears if it was not there, and the count says "2 selected" with a ✕. The selection is kept after a command and dropped when the card leaves the page. Only the chevron opens: the member's own page inside the card, with a back button; a light controller opens on its full page, with moods and light circuits, as the overview already picks the mood. Optional mood button per room (without its chevron beside a slider) and for all rooms; a group mood is only sent to rooms that have it. Optional `group_controls` (toggle, slider, both) in the place of all on / all off: the switch and slider at the same size as in the rows (40 px, the slider 36 px), the slider filling the row, the mood button last; without a slider the row is named "All lights". The slider's value (the group's brightness, else the mean of the lights that are on) goes after the count, as the slider has no number. Optional `mood_chips`: the moods for all rooms as one line of pill chips under all on / all off (in place of that button), the active one with a green border (`--lx-green`, as the ticked mood); it scrolls sideways rather than wrap, so it keeps one height and stays pinned when paged. Optional `controls` per row; a slider shortens the status to "Mood · 40 %". In a tile or row, `controls` replace all on / all off and act on the group. | light overview |
| Dimmer slider | Same form as Home Assistant's own slider, but a touch lower than the switch button beside it, because the bright fill looks bigger (`--lx-control` − 4 px: 36 px, 32 px in a tile) with 8 px corners: faint track, solid fill, white grip line just inside the end of the fill; an empty track when off. No number inside — the brightness goes into the status line ("Morgen · 55 %"). Fills the bottom of a tile left of the switch (the whole width without one). On a controller it is the Loxone master brightness. | light controller |
| Name on a tile | Without buttons, the name stands over the bold status at the bottom, with the whole width and up to two lines; the icon is alone at the top. With buttons there is no room for that: the name stands beside the icon, right-aligned, in up to two lines (`src/tile-text.ts`). | all `tile` layouts |
| General control | From Loxone's favourites and room lists: small name over a bold status; a plain switch or push button shows its name alone, in bold, with the room at a tile's top right. Several values are joined with " • ". Controls on `--lx-control-bg`: in a tile they share the width (∨ ∧, − +, one wide ○), in a row they are squares at the right, down / less first. A dropdown is the light card's mood button with another icon, in the same place (beside a tile's status, last in a row); the three circles are for lights only. − / + also steps through the options of a select, as Loxone does for operating modes. The accent colour (icon, switch pill, slider) is the card's `color`; default green, yellow for lights. Own buttons light up with a 20 % tint of their colour. | control |
| Energy flow | As Loxone's Energy Flow Monitor: a star with a small grey hub; the grid at the top, then solar, battery, the consumers and "Other" clockwise in the configured order (positions do not move with the values). Each is a circle on a thin grey line to the hub: orange ring and icon with power (Loxone's `#f5862b`), with a dot running along the line towards where the power goes, a little faster with more power (2–4.5 s along a line; none with reduced motion); grey when idle. The value (bold) and name sit above a circle in the upper half, below it in the lower half. Circles and labels shrink with the number of circles, so that neighbours never meet; a small star keeps only the values. A group has a second ring behind its circle and opens in the card as a tree: back bar with its name, the group, its members indented. Watts below 1 kW, kW above. Tile and row as Loxone's favourite: the grid's power with an arrow for import / export. With Loxone's monitor, chips for live, day, week, month and year are above the star; a period shows energy, with ↓ and ↑ where it went both ways and no dots; the home and the prices are below. | energy flow |
| Media player | Loxone's wide favourite, 12 × 3: cover, bold title over the artist, the room small at the top right; a thin white progress line (read-only, none for a stream without a length); below it one box with volume − / value / + at the left and previous, play, next as squares at the right. Volume moves 5 % per tap (a coarser or non-percent step of the entity's own wins), one call after 0.4 s. It never sets a volume it does not know the present value of. The volume may be another entity (`volume_entity`). Buttons the player does not support now are dimmed, so nothing moves. Small layouts keep volume and play, and show the new volume in the title's place while it changes. | media player |
| Media library | The `full` media player, from the Loxone app's audio player: room name, round search and settings buttons with the source pill between them, shelves of covers (title with ›, a round play button on the cover's lower left), and docked below the now-playing bar (green title with three moving bars) and mute + volume pills. Content from `media_player/browse_media` and `search_media`; a shelf is fetched when it comes into view. Categories are what can be opened but not played. Songs without covers become a list. From 700 px a sidebar replaces the search and source row. | media player |
| Blinds | Name over the status in Loxone's words and count ("30 % closed", "Closed, slats level"; a window counts the open share). A drawing of the window beside the buttons, which are the app's: words without icons, up at the left and down at the right (tap = one step, held = moves until released), fully up and fully down under them, then shade over the whole width. A window has close at the left. Stop takes the place of shade while the blind moves, as in the app's central shading; a blind without shade always has it. In the dialog all is under each other, as in the app: the window, the status centred, wide buttons. Then the position and slats sliders, and the sun automation with Loxone's text and a switch. A slider stays where it was put while the blind moves. The release of a held button is listened for on the window, and losing focus, hiding the page or removing the card also stops the blind (`hold.ts`). Small layouts: ∨ ∧ as on the control card, and one extra button of the user's choice (`extra_button`, shade by default). | blinds |
| Window icon | The app's small window (`src/blinds/icon.ts`): a frame filled as far as the blind is closed (slats, a sheet, curtains from the sides, half height for an awning), with a green arrow while it moves and a green A while the sun automation is on. An icon set on the entity wins. | blinds, blinds overview |
| Blinds overview | As the app's central shading: four wide buttons (∨, ∧, A, shade; shade becomes STOP while something moves), the line about the sun automation, then a row per blind with a chevron to its own page inside the card. A is lit when all have the automation, and then turns it off. The room follows the name only when the blinds are in several rooms. Small layouts say "2 of 3 open", which fits where the app's sentence is cut off. | blinds overview |
| Gate | The status over a drawing of the opening (`src/gate/drawing.ts`), as far open as it is: sections that roll up (garage), a slatted gate that slides aside (gate), two halves that fold (door). As in the app, the status is centred under it, then close and open side by side, and partial opening under them where the gate can. Stop has the whole width at the bottom and is always there to press, as a moving gate must be easy to stop. A blocked direction is dimmed, with a red line that says so. A card made low drops the drawing. Only a full card: the tile and row are the control card's. | gate |
| Presence | As the app: its person in a ring (`src/presence/icon.ts`), magenta when active, in a round field; the status centred, wide buttons under each other, then a row with the time of the last change. "Until" opens in place with the chips and the date field of the mode menu. An icon set on the entity wins. Small layouts are read-only, as in the app's room list. | presence |
| Blocks with one status | The common frame of the simpler blocks (`src/block/card.ts`): an icon or drawing in a round field, the status centred, wide buttons, then lines and panels; the same status with a small icon as tile and row, which are read-only. A card gives a `summary()`, its `content()` and the pages behind it. Use it for a new block of this kind. | alarm clock, alarms, ventilation, wallbox, windows |
| Alarm clock | While it rings only snooze and off, as in the app. Else a row per alarm with a large time, days and a switch; the row opens its page. | alarm clock |
| Alarms | Green when armed or all is well, grey when disarmed, red for an alarm. Disarming without a password asks for a second press, which the app does not. | burglar alarm, fire and water alarm |
| Wallbox | The app's ring round a car, with a bolt while it charges. One button, start or pause. The limit has − / + only in the manual mode. | wallbox |
| Windows | No picture: a row per contact in the app's order (no contact, open, tilted, unlocked, closed, locked), orange for what needs attention. | windows |
| Schedule block | As the app: a calendar in a round field with a badge (stopwatch for a timer, padlock for activation), the status centred, today as ticks from 00 to 24 with the periods on them (solid while it runs, else faint with a line under it, orange with a padlock where activation is needed), then wide buttons. "Periods" opens the room controller's calendar, list and form, subclassed in `src/schedule`; gaps stay empty, as the block is off there. | schedule |
| HVAC controller | As the app: a box with what it does and why; the outdoor temperature on a scale of equally high zones (orange where heating is allowed, blue for cooling, a blend for both, grey for neither), beside two columns with the demand and a line at the threshold (grey until it runs); then "Edit limits", "See all rooms" and the mode, each with a page inside the card. The rooms are the room controller's own rows. | HVAC |
| Activity log | A round clock button (`mdi:history`) at the top right of a full card (beside mute on the media player), which opens the cards' dialog (`src/dialog`): a heading per day, then time, what, who or what caused it, and "→" for what it led to. One controller for all cards (`src/activity-log`): `button()` in the header, `template()` beside the `ha-card`. In the dialog of a full card it is a page of that dialog with a back button, as Home Assistant's history (`loxone-show-log`). Small layouts have no room for it; the control card has the action `activity-log`. It holds user names, so `activity_log: false` removes it and nothing is fetched before it is opened. | all full cards of Loxone controls |
| Note | Loxone's note on a control: a quiet box with a note icon, last in a full card. One controller for all cards (`src/notes`). | all full cards of Loxone controls |
| Navigation button | Centred icon over a name, as Loxone's room tiles. | control `button` layout |

### Colours

Defined as CSS variables on `:host`, falling back to HA theme variables:

| Meaning | Variable | Value |
|---|---|---|
| Comfort / OK / active | `--lx-green` | `#69c350` (Loxone green); as text on a light theme mixed half with black, to be readable |
| Fixed setpoint (manual temperature) | `--lx-fixed` | `#f2c500` (Loxone yellow) |
| Eco | `--lx-eco` | `#8fa3b8` (chosen; not verified in Loxone) |
| Building protection | `--lx-protect` | `#4a90e2` (chosen) |
| Activation required, timer | `--lx-orange` | `#f5862b` (Loxone orange) |
| Presence active | `--lx-presence` | `#ec68d6` (Loxone magenta; darker on a light theme) |
| Light on | `--lx-light` | `#f7d21e` (Loxone yellow) — icon (with a soft glow), switch track and slider fill (flat) |
| Heating | `--lx-heat` | `--state-climate-heat-color` |
| Cooling | `--lx-cool` | `--state-climate-cool-color` |
| Error / locked | `--lx-critical` | `--error-color` |
| Warning (window open, dry air) | `--lx-warning` | `--warning-color` |
| Surfaces | `--lx-surface`, `--lx-surface-2` | from `--secondary-background-color` / text colour mix |

**Icon sizes** are the same on all cards and live in `src/icon-size.ts`: 30 px for a card's own icon beside or over a name (24 px in the narrowest row), and in the round field of a full card (`.picture.round`, 104 px, 136 px in the dialog) 60 px, 78 px in the dialog. A card gives its icon the class `icon` and sets no size itself; own drawings use `--lx-icon`. Icons in buttons and badges are smaller.

**Icons come from Home Assistant** (`ha-state-icon` with the state object), so an icon set by the user or the integration is kept; the card only colours it (yellow + glow when a light is on).

**Activity colours the hero, not the controls.** While heating, the large temperature turns orange and the card gets a soft orange glow from the left (`radial-gradient`); the status pill is tinted. Small layouts (tile, row) keep the temperature white, as the Loxone tiles do.

### Status wording

- Loxone shows a heating controller as **Heating** or **Off** — not "idle/holding". The status pill names the selected *operating mode* (Auto / Cooling / Heating / Off, from `operating_mode`: Home Assistant says `auto` for the first three) and shows a flame + orange tint while heating.
- "Heating" follows Loxone, not the integration: below target in a heating mode counts as heating even when PyLoxone reports `idle` (`activity()` in the model).
- Short mode names on small layouts: drop the `temperature` suffix ("Comfort temperature" → "Comfort", "Eco temperature" → "Eco"; also works for the Norwegian `temperatur`).
- Alerts that matter (locked by load management, window open) get their own red/yellow banner or replace the mode line — they never hide the mode pill.

## 3. Layouts and the sections grid

HA's sections grid: 12 columns per section, rows of `--row-height` (56 px) with `--row-gap` (8 px). A card is 56, 120, 184 … px high. Our cards must take the same cells as built-in cards:

| Layout | Grid options | Built-in equivalent |
|---|---|---|
| `full` | `columns: 12, rows: "auto"`, height rounded up to whole rows | thermostat card |
| `tile` | `columns: 6, rows: 2` (120 px) | tile card with one feature |
| `row` | `columns: 12, rows: 1` (56 px) | full-width tile card |

- **A full card made lower** than its content (`min_rows: 4`) shows pages, never a scrollbar inside the dashboard (`src/pager.ts`): ‹ dots › at the bottom, or a swipe. The card renders everything and only names its parts: `items` are spread over the pages, `pinned` parts stay on every page while they leave room (least important first), a `heading` stays with what follows. Before it makes pages the card gets tighter (`:host([paged])`, with `--pager-room` for the height of a page), which may be enough. A title never has a page of its own: it stays pinned, or the part under it shrinks to fit beside it (the load manager's gauge and "available" are one part; on a wide card the loads go beside them). A room opened inside the light overview pages itself.
- **The media library scrolls** inside its card, the one exception to the rule above: its length has no end to page through. Its height is fixed (9 rows).
- **A row made narrower** in the layout menu (`min_columns: 3`) steps down by its own width (`src/row-size.ts`, `row-size` on the host; shared styles for icon + text + controls):
  - `m` (< 300 px): 36 px controls, the mood button without its chevron; the load manager's bar moves to the bottom edge.
  - `s` (≤ 200 px, half): the text keeps its room. One control with the icon, or two buttons without it; a slider gives way to its switch, the mood button to both, the room controller's − / + to the mode.
  - `xs` (≤ 142 px, a third or less): an icon over one line and no controls. What is only a switch or push button becomes the button itself (hold for more-info); everything else opens the full card. Locks, covers and valves never move by that tap.
- **A tile made narrower** than 6 columns gets a `tile-size` on the host (same file; shared styles in `src/tile-text.ts`):
  - `s` (≤ 118 px, 4 columns on a phone): the name takes the icon's place, at most two buttons, no mood button, and a switch rather than a slider. The room controller drops − / +.
  - `xs` (≤ 96 px, 3 columns on a phone): the icon, the name and the status, without buttons.
- **A full-width row on a phone** (300–379 px) has `phone-row`: a slider beside a mood button is shorter, so the name keeps its room.
- Every control card offers `layout: full | tile | row` (old `compact: true` = tile).
- Cards whose height follows content use `GridSnapper` (`src/grid.ts`): HA sets `layout = "grid"` on cards in a sections view; the card measures its content wrapper (`.full-body`, `.lm-body`) and sets `min-height` to the next whole row. Outside sections nothing is rounded.
- `:host { display: block; height: 100% }` and `ha-card { height: 100%; box-sizing: border-box }` so a card fills the cell when the user resizes it.
- Border radius, card background and border come from the theme — no own radius on `ha-card`.
- Verify sizes with `grid_compare.py`-style measuring next to `tile` / `thermostat` cards (see §8).

## 4. Interaction

- **No zoom on quick taps**: every card and page ends its styles with `noTapZoom` (`src/no-tap-zoom.ts`), or Safari on iOS zooms in when − or + is tapped fast. A rule with `all: unset` sets `touch-action: manipulation` again, as `all` clears it.
- **Tap a small card → the full card in a dialog** (`src/full-card`), with a button on to Home Assistant's own dialog. It looks and behaves as that one (`ha-adaptive-dialog`): the name beside the close button, a sheet from the bottom up to 870 px, closed with a swipe down (`src/dialog`). Its `touchmove` listener is on the dialog from the start: Safari on iOS otherwise refreshes the page. A card's own pages (a room opened in an overview, editing moods, the room controller's modes) are pages of the dialog: the card tells which it shows with `dialogPage()` and `dialogPageChanged()`, and the header gets its name, back button and buttons. The dialog has the name and the log button, so the card hides its own (`in-dialog` on the host). `opens: more-info` goes straight there. The host updates with every `hass` while it is open (`active`), and the closed card stays for a moment to send a debounced change. The control card does the same for its entity, unless it has a `tap_action`.
- **Tap an entity inside a full card → its own dialog**, over the one the card is in (`FullCard.openEntity`). `dialogCardFor` chooses what it shows: the full card, else `src/entity` (state, all usual controls, the last 24 hours as a line or a list of changes), else Home Assistant's own dialog for the kinds that only it can show (camera, person, text …). Unlocking takes a second press there.
- **The name and ⓘ of a full card → HA more-info** (`hass-more-info` event). Inside the dialog that closes it first. The short history is only in `src/entity`; do not rebuild graphs or logbooks inside the cards ("Room history" was removed for this reason).
- **Menus** for choices (operating mode, timer mode). Inside a full card an absolutely positioned `.menu` is fine for a few short choices; a longer one is a page of the dialog, with its back button in the header (`src/dialog`); in small layouts use a **popover** (`popover="auto"`, positioned from the button's rect, opens upwards near the bottom) so card clipping and the grid cannot cut it off. Open popovers with `showFrom` and check `closedByButton` first (`src/popover.ts`), so the button that opened one also closes it. Buttons inside a clickable card call `stopPropagation()`.
- **− / + are debounced**: each tap moves a pending value (shown with "…"/"→ 25.5°"), one service call after 1.2 s.
- **Scenes as moods** (`src/light-controller/scenes.ts`): the same buttons and lists, but `scene.turn_on`. Default: the scenes of the light's area (for all rooms: those without an area). A scene has no "active", so the last one activated counts as the mood until the light is updated more than 15 s later; picking it again sends it again.
- Order in HVAC menus follows HA: Auto, Heat, Cool, Heat/cool, Off.

## 5. Configuration and editor

- Visual editor with HA's `ha-form` and HA's own selectors. Prefer the built-in pickers over our own fields:
  - entity / device pickers filtered by `integration: loxone` and the PyLoxone model (`RoomControllerV2`, `LoadManager`),
  - `entity_name` for `name` with `context: { entity: "entity" }` (Composed / Custom),
  - `select` (dropdown) for `layout`.
- `name` follows HA card naming (`src/name.ts`): a string, one part or a list of `entity | device | parent_device | area | floor | text`, joined with spaces, empty parts skipped. Default for room-bound controls: the **area** ("Bathroom"), because the device name ("Room controller") says little.
- `getStubConfig` picks the first matching device/entity so the card works straight from the card picker.
- Remove config keys that are empty in the editor's `value-changed`.
- A list of nested items (the energy flow's consumers and groups) gets its own editor under the `ha-form`, made of `ha-selector`s: one row per item with ↑ ↓, into the group above / out of the group, remove; a group is a framed block with its members indented. The tree edits are pure functions with tests (`src/energy-flow/tree-edit.ts`).

## 6. Data from PyLoxone

- Find entities **by device and by attributes, never by entity id or name** (names change with mode and language).
  - Energy flow: `entity` is Loxone's Energy Flow Monitor, a `sensor` with `device_type: "EFM"` (PyLoxone 0.18.0). Its attributes have the live values of the top level; `loxone.get_energy_flow` answers for the members of a group, the battery's level and the periods. The card asks every 15 s live and more seldom for periods, and not again by itself after an error. Without `entity` it takes power sensors from the config (Loxone meters or any other), in W, kW or MW. A consumer's default name is its device's, without the prefix its siblings share.
  - Load manager: every entity has `device_type: "LoadManager"` and `state_key` (`currentPower`, `lockedLoads` …); per-load entities also `load_id`, `load_name`, `load_power`, `load_analog`. `state_key` was added to PyLoxone for this (JoDehli/PyLoxone#580).
  - Blinds: `device_type` (`Jalousie`, `Window`) and `device_class` give the kind; `auto_state` exists only with the sun automation, and `automatic_text` is its text; `locked` and `locked_reason` exist for windows only. Steps use `loxone.step_cover` (PyLoxone 0.16.0); the card checks `hass.services.loxone` for every action.
  - Gate: `device_type: "Gate"`, and `device_class` from Loxone's animation (garage, gate, door). The card uses open, close and stop only, and `current_position` is the open share. `prevent_open` and `prevent_close` (PyLoxone 0.17.0) are the blocked directions. Partial opening is `loxone.gate_partially_open` (PyLoxone 0.17.0), for gates with PyLoxone's bit 8192 in `supported_features`; either blocked direction disables it, as in the app.
  - Presence: `device_type: "presence"` with a `state_uuid` is the block; the presence of a ventilation unit has the same type without it, and takes no commands. Attributes `active_since`, `active_until`, `locked`, `locked_until`, `locked_reason` and `overrun_time` (seconds), and the actions `activate_presence`, `deactivate_presence` and `set_presence_overrun_time`, come with PyLoxone 0.18.0; with an older one the card has no buttons.
  - Schedule block: a `sensor` with `device_type: "Daytimer"` (JoDehli/PyLoxone#561), `on` / `off` or a number, with `schedule` in the shape of the room controller's but a `value` (analog only) for the temperature. There is no action for the operating modes, so the card sends Loxone's documented `modeslist/{ids},3,…,9` with `loxone.event_websocket_command` and waits until the attribute shows it (works on a Miniserver; a mode that goes takes its periods along). While a timer runs, `active_mode` is one that does not apply. `daytimer_set_schedule` refuses a mode the block does not use, so a new one is added first.
  - Alarm clock: a `sensor` with `device_type: "AlarmClock"` (PyLoxone 0.18.0) whose state is the next alarm, with `entries` and the settings as attributes, and the actions `alarm_clock_snooze`, `_dismiss`, `_set_entry` and `_set_options`. The names of operating modes come from the schedules, as the clock has only their ids.
  - Burglar alarm: an `alarm_control_panel` with `level`, `armed_at` and `next_level_at`. `code_format` tells that a password is needed.
  - Fire and water alarm: a `binary_sensor` with `device_type: "smoke"`, `alarm_level` and `alarm_causes` (PyLoxone 0.18.0).
  - Ventilation: a `fan` with `device_type: "Fan"`; its sensors are on the same device, recognised by device class. The preset `Auto` ends the timer, and every change lasts an hour.
  - Wallbox: a `switch` with `device_type: "Wallbox2"` and a `select`, a `number` and binary sensors on the same device. Load shedding and phase switching have no device class, so they are left out rather than told apart by name.
  - Windows: a `binary_sensor` per contact with `device_type: "WindowMonitor"`, `monitor`, `position` and `install_place`; the monitor has no entity of its own.
  - Blinds overview: PyLoxone has no entity for `CentralJalousie`, so it takes a cover group or a list, and the Loxone actions go to the members (a group is not a Loxone entity).
  - Light overview: `CentralLightController` is a `light` that lists its `members` (`uuid`, `name`, `on`; PyLoxone 0.17.0). The card finds their own lights by `uuid`; one without a light here is shown, but does not open.
  - White and daylight do not depend on the picker type: the app offers them for "Rgb" too, and an RGBW strip reports that type.
  - Colors: `circuits`, `master_color` and `daylight_config` of the light controller, with `set_color`, `set_color_sequence`, `start_daylight` and `set_daylight_config` (PyLoxone 0.15.0). Favourites are in the browser's storage, under the key PyLoxone-Ui uses. Sequences are beside them, in `loxone-light-sequences:<entity>`. Whether a sequence still runs is not told (`sequenceColorIdx`), so a colour of another kind than the sequence's counts as its end.
  - Notes: `loxone.get_control_notes` (PyLoxone 0.16.0).
  - Light controller: `moods` (`id`, `name`, `static`), `active_moods` and `favorite_moods` hold ids; 778 (and 0) is "Off". The app's eye, which hides a mood, is not `favorite_moods` (what "next mood" steps through): a room with 5 favourites showed 8 moods in the app. PyLoxone does not tell which moods are hidden, so the card shows all. `move_mood` counts in Loxone's own list, with "Off" (`listPosition`). `save_mood` sends the name PyLoxone knows, so it goes before a rename. With several moods on, `effect` is null and `selected_scenes` names them; `active_moods` is empty while the lights are set by hand.
  - Room controller: the `climate` entity plus siblings on the same device, recognised by kind (enum sensor whose options include "Window Open", or "window_open" after PyLoxone 0.18.0, = override reason; `overrideReason()` turns the old states into the new names, which the code uses; temperature sensors = comfort temperatures; the switch = comfort override). The running mode comes from `active_mode` (0 eco, 1 comfort, 2 building protection, 256 and up a fixed setpoint), never from the preset's name; `override_until` is its end. Modes with an end use `loxone.set_temperature_mode`, `set_fixed_setpoint` and `return_to_schedule` (PyLoxone 0.15.0), which need an automatic operating mode, so the card switches to it first when the controller is off or manual.
  - HVAC controller: a `sensor` with `device_type: "ClimateController"` (or `…US`), with everything as attributes, and the actions `set_climate_controller_mode` and `set_outdoor_temperature_limits` (PyLoxone 0.17.0). `room_controllers` has the `uuid` that the `climate` entities have as an attribute.
  - Heating and cooling in one controller: in the operating modes for both, PyLoxone has no `temperature` while a mode runs but `target_temp_low` / `target_temp_high`, and with a single comfort temperature not even those (`reportedLimits`). `climate.set_temperature` with `temperature` does nothing then, so − / + use `set_temperature_setting` for the limit in view, or both `target_temp_*` with an older PyLoxone. The limit just changed stays in view for a minute.
  - Stored temperatures: the climate attributes `comfort_temperature(_cool)`, `absent_min_offset` / `absent_max_offset` (eco, relative to comfort) and `frost_` / `heat_protect_temperature`; changed with `loxone.set_temperature_setting` (PyLoxone 0.15.0), which refuses an eco offset under 0.5.
  - Activity log: `loxone.get_control_history` (PyLoxone 0.15.0) with `device`, answering `entries` of `ts` (Unix seconds), `what`, `trigger` and `impacts`, the oldest first. For an entity with several aspects, PyLoxone gives the log of the whole control. Schedule blocks and the load manager have no log, and a presence detector has one of another kind, in a `Tracker` sub-control that PyLoxone does not read yet (`WITHOUT_LOG` in `src/activity-log/model.ts`).
- Only take siblings from the same platform as the main entity (`loxone`): users attach template helpers to Loxone devices (e.g. a floor temperature), and a device can keep an old `unavailable` copy of a sensor — prefer the live one.
- When a needed value is missing in PyLoxone, do not guess in the card and do not send raw commands: open an issue in PyLoxone first, asking for an attribute (a value, like `state_key`) or an action (a function).
- Allow explicit entity overrides in config (e.g. `entities:` on the load manager) so cards also work with MQTT/template sensors.

## 7. History-based insights

- Fetch with `history/history_during_period` (attributes included), refresh every 5 min, and append the live state as the last sample.
- Clean the history first: skip `unavailable` / `unknown` rows and rows without the main value (PyLoxone briefly reports `off` without values while starting). HA does not record attributes like `hvac_modes`; code must cope with their absence.
- Always say which span a figure covers ("Heated, last 3 h"), using the span actually covered by data, not the configured window.
- Energy "today" comes from long-term statistics (`recorder/statistic_during_period`, calendar day).
- Hide an insight when it would be meaningless (too little data, trend too flat).

## 8. Code, tests and workflow

```
src/
  index.ts            registers all cards (customElements + window.customCards)
  localize.ts         picks the language, and number/time formatters
  translations/       the texts of all cards, one file per language: en, nb, de, cs, sv, da
  pager.ts            pages for a full card of limited height
  activity-log/       the Miniserver's activity log, for any card
  dialog/             the dialog of all cards, as Home Assistant's own; swipe down to close
  full-card/          the full card in a dialog, opened by the small layouts
  popover.ts          a button that opens and closes its popover
  row-size.ts         the row layout at reduced widths; tap and hold
  grid.ts             sections-grid sizes and GridSnapper
  name.ts             HA card naming
  types.ts            the small part of `hass` the cards use
  block/              the frame and editor shared by the blocks with one status
  alarm-clock/ alarm/ smoke-alarm/ ventilation/ wallbox/ windows/
  gate/               garage doors and gates, full card only
  hvac/               the HVAC controller
  notes/              Loxone's note on a control, for any card
  presence/           the presence block
  schedule/           the schedule block; its pages build on those of room-controller/
  control/            the general-purpose card; templates.ts renders Jinja texts
  <card>/model.ts     pure logic: view model, parsing, analysis — no Lit, unit tested
  <card>/card.ts      Lit element: render + styles
  <card>/editor.ts    ha-form schema
demo/                 the demo page: house.ts (entities and services), examples.ts (cards and options)
test/<card>.test.ts   vitest on the model, with entities shaped like the real PyLoxone ones
```

- Lit without decorators (`static properties`), TypeScript strict, one bundled ES module (`dist/pyloxone-cards.js`) built by Vite.
- `npm run check` = typecheck + tests + build; CI also runs the validation of the Marketplace (formerly HACS), `hacs/action`. Releases and betas: [RELEASES.md](RELEASES.md).
- **English is the base language** of code, comments, docs, tests and default strings. Translations live only in `src/translations`, one file per language: Norwegian bokmål (`nb`), German (`de`), Czech (`cs`), Swedish (`sv`) and Danish (`da`). Every text is in all of them, in the same order; the type check and `test/language.test.ts` see to it. Numbers, times and units of time follow the language through the functions in `localize.ts`, so a card never asks which language it is.
- **Check in the real thing:** install the build in the WSL test HA (`/root/ha-dev`, connected to the Miniserver), put the card on the `loxone-cards` dashboard, and screenshot it with Playwright in dark and light (English; check `nb` and `de` too, as German has the longest words), plus next to the built-in cards for size. Compare with the Loxone web interface side by side.
- The test HA talks to the real Miniserver: do not trigger commands from scripts unless asked.

## 9. Control card or a card of its own?

Use the general control card (`src/control`) when a control is an icon, a name, a status and a few buttons. Write a card only when it needs a page of its own, several entities working together, or insights from history. A new kind of button belongs in `src/control/model.ts` (`ControlKind`), so that every entity can use it.

Never give a lock, an alarm or a moving part a control or a tap that nobody configured.

## 10. Checklist for a new card

- [ ] Screenshots of the control in the Loxone app (full view, tile/favourite, room list row).
- [ ] PyLoxone exposes everything needed, found by device + attributes (if not, an issue in PyLoxone first, see [AGENTS.md](../AGENTS.md)).
- [ ] `model.ts` with tests, using entity shapes copied from the test HA.
- [ ] `full`, `tile` and `row` layouts where they make sense, sized as in §3 and measured.
- [ ] Theme colours, Loxone colour meanings (§2), dark and light checked.
- [ ] Taps open our dialogs, ⓘ and the name Home Assistant's; choices open menus/popovers; − / + debounced.
- [ ] Editor with HA pickers, `name` via `entity_name`, `getStubConfig`.
- [ ] In the demo page (`demo/examples.ts`), with its entities in `demo/house.ts`.
- [ ] en + nb strings, README section with a screenshot, release.
