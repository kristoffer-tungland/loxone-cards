# PyLoxone Cards for Home Assistant

## [▶ Try the live demo](https://kristoffer-tungland.github.io/pyloxone-cards/)

All the cards in your browser, with a simulated house: press the buttons, change the options and the size, and copy the YAML. Nothing to install.

## About

Dashboard cards for [Home Assistant](https://www.home-assistant.io/) that show Loxone controls the way the Loxone app does, adapted to Home Assistant: theme colours, the visual card editor, the sections layout and tap-for-history.

The cards read the entities of the [PyLoxone](https://github.com/JoDehli/PyLoxone) integration.

> This is a community project. It is not made, endorsed or supported by Loxone Electronics GmbH. "Loxone" is a trademark of Loxone Electronics GmbH.

## Cards

| | Card | For | Demo |
|---|---|---|---|
| **Light** | [Light Controller](#light-controller-loxone-light-controller-card) | A light or a whole room: moods, dimming, colours and every light circuit | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#lights) |
|  | [Light Overview](#light-overview-loxone-light-overview-card) | A light group or Loxone's central lighting: all on, all off and a row per room | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#overview) |
| **Heating** | [Room Controller](#room-controller-loxone-room-controller-card) | Room temperature, target, operating mode and schedule | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#room) |
|  | [HVAC Controller](#hvac-controller-loxone-hvac-card) | Heating and cooling of the whole house | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#hvac) |
| **Shading** | [Blinds](#blinds-loxone-blinds-card) | Blinds, shutters, curtains, awnings and windows | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#blinds) |
|  | [Blinds Overview](#blinds-overview-loxone-blinds-overview-card) | All the blinds together | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#blinds-overview) |
| **Gates** | [Gate](#gate-loxone-gate-card) | Garage doors and gates | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#gate) |
| **Presence** | [Presence](#presence-loxone-presence-card) | Whether someone is in the room, and since when | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#presence) |
| **Alarms** | [Burglar Alarm](#burglar-alarm-loxone-alarm-card) | Armed or not, and the level of an alarm | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#alarm) |
|  | [Fire and Water Alarm](#fire-and-water-alarm-loxone-smoke-alarm-card) | Whether there is an alarm, and what set it off | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#smoke-alarm) |
|  | [Windows and Doors](#windows-and-doors-loxone-windows-card) | What is open, tilted or unlocked | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#windows) |
| **Ventilation** | [Ventilation](#ventilation-loxone-ventilation-card) | Mode, intensity and air quality | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#ventilation) |
| **Schedules** | [Schedule](#schedule-loxone-schedule-card) | What a schedule block does today, a timer and its periods | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#schedule) |
|  | [Alarm Clock](#alarm-clock-loxone-alarm-clock-card) | The next alarm, snooze, and the time and days of every alarm | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#alarm-clock) |
| **Media** | [Media Player](#media-player-loxone-media-player-card) | What plays, the volume and the music library | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#media) |
| **Energy** | [Energy Flow](#energy-flow-loxone-energy-flow-card) | Grid, solar, battery and consumers, live | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#energy) |
|  | [Load Manager](#load-manager-loxone-load-manager-card) | Power used against the maximum, and which loads are locked | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#loads) |
|  | [Wallbox](#wallbox-loxone-wallbox-card) | Whether the car charges, charging mode and limit | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#wallbox) |
| **Everything else** | [Control](#control-loxone-control-card) | Any other entity: switches, buttons, scenes, dropdowns | [Try it](https://kristoffer-tungland.github.io/pyloxone-cards/#control) |

For all cards: [icons](#icons) · [the full card in a dialog](#tapping-a-small-card) · [activity log](#activity-log) · [notes](#notes-from-loxone) · [language](#language) · [sizes](#sizes-in-the-sections-grid)

## Installation

### Marketplace

The [Marketplace](https://www.home-assistant.io/integrations/marketplace/) is part of Home Assistant 2026.11 and newer. It was called HACS before, and brings along what you installed with HACS.

1. **Settings → Marketplace → Add from link**: enter `https://github.com/kristoffer-tungland/pyloxone-cards` and select **Add**. If it asks for a type, choose the one for dashboards. Home Assistant asks you to connect to GitHub the first time.
2. Install **PyLoxone Cards** and reload the browser.

**Home Assistant before 2026.11, with HACS:** HACS → ⋮ → **Custom repositories** → add the same address with type **Dashboard**, then install as above.

### Manual

1. Download `pyloxone-cards.js` from the [latest release](https://github.com/kristoffer-tungland/pyloxone-cards/releases/latest) into `config/www/`.
2. **Settings → Dashboards → ⋮ → Resources → Add resource**: URL `/local/pyloxone-cards.js`, type **JavaScript module**.

Then add a card from the card picker. Every card has a visual editor; the YAML options are listed under each card below.

### Trying the next version

New cards and features come out as a beta first, such as `0.21.0-beta.1`. A beta has been tested less, and may change before the version is released. Its news is in the [releases](https://github.com/kristoffer-tungland/pyloxone-cards/releases), marked **Pre-release**.

- **One beta:** **Settings → Marketplace → PyLoxone Cards → ⋮ → Install another version**, and choose the beta. To go back, choose the latest version without `beta` in the same place.
- **Every beta as an update:** choose **Include pre-releases** in the same menu.
- **With HACS** (Home Assistant before 2026.11): PyLoxone Cards → ⋮ → **Redownload**, and choose the beta among the versions.
- **By hand:** download `pyloxone-cards.js` from the beta's release.

Reload the browser afterwards. Please report faults in an [issue](https://github.com/kristoffer-tungland/pyloxone-cards/issues), with the version.

### If you used Loxone Cards

The project was called Loxone Cards until version 0.19.0. Your dashboards stay as they are: the card types keep their names.

1. Update in the Marketplace (or HACS), or download the new file.
2. **Settings → Dashboards → ⋮ → Resources**: delete the old resource, whose address ends in `loxone-cards/loxone-cards.js` or `/local/loxone-cards.js`, and check that one with `pyloxone-cards.js` is there. With both, the old version may be the one that loads.
3. Reload the browser.

## Light

### Light Controller (`loxone-light-controller-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#lights)

![Light Controller tiles with a switch, a slider or both, and rows, dark theme](docs/images/light-controller-dark.png)

For the Loxone Lighting Controller (PyLoxone `LightControllerV2`) and its circuits, as the Loxone favourites and room lists show them:

- Home Assistant's own icon for the light, so an icon you set yourself shows up; it lights up yellow with a glow while the light is on.
- The active mood in bold (or the brightness / on / off for a single circuit).
- A switch, a **dimmer slider**, or both (`controls: toggle | slider | both`). The slider needs a dimmable light; on a controller it sets the Loxone master brightness. In a tile the slider fills the bottom left of the switch, in a row the switch sits right of the slider.
- The mood button (three circles) opens the controller's moods.
- `tile` (6 × 2) or `row` (12 × 1) layout; `name` like the built-in cards (default: the area).

**Full layout** (`layout: full`), the controller's page as in the new Loxone app:

| The light | Edit moods | Edit mood |
|---|---|---|
| ![Light Controller full layout](docs/images/light-controller-full.png) | ![All moods with their tools](docs/images/light-controller-edit-moods.png) | ![One mood with its name and the light circuits](docs/images/light-controller-edit-mood.png) |

- The switch, and the **master brightness** beside it: drag in the field, or press the small or big sun for steps of 5 %.
- The **moods** as tiles, the active one lit. **+** mixes a mood into the active ones, **−** takes it out. With several on at once, their names stand together ("Evening + Dinner"), and "Manual" when the lights were set by hand and are in no mood. With more than four, the first four are in view and **See all** shows the rest; an active mood from behind it takes the fourth place.
- Every **light circuit** of the controller: name, brightness and slider, or a switch. RGBW circuits (such as an LED strip) have a colour button; it opens one circle that is either a colour wheel or a white circle (cold to warm), with a button to switch between them. The circuits are the controller's other Loxone lights on the same device. PyLoxone leaves those lights disabled unless you choose to enable them; with PyLoxone 0.15.0 or newer the card shows and controls the disabled ones too.
- **Presence detection** on or off, when the controller has it.
- **Edit** opens all moods: drag to change the order (or arrow keys on the handle), edit, delete, and **New mood**, which saves the light as it is now. Editing a mood gives it another name and, if you want, the light as it is now. The sliders there control the light in the room, because PyLoxone does not tell what a mood holds.

- **Colors**, laid out as in the Loxone app: a press on the colour of a light circuit, or on the colour wheel beside the brightness for all circuits, opens a page. The light follows at once; the check mark keeps it, and the cross puts back what it had. The page has
  - **White** and **Colors**, with ready-made ones and your own, saved in the browser
  - **Sequence**: two to six colours that follow each other, with the time per colour. It starts with your first change, or with the check mark. A circuit with a sequence shows its colours as stripes.
  - **Daylight**: the white tone follows the day. It starts when you choose it on a colour circuit, also an RGB or RGBW one. **Edit the room's daylight** opens a page with the times, from sunrise to sunset or your own, and the warmest and coldest white. What you change there is for the whole room and saved at once; the cross does not undo it.

  Sequences and daylight need PyLoxone 0.15.0 or newer and a Loxone lighting controller. The warmest and coldest white are shown when the Miniserver tells them. Changing them needs a version of PyLoxone that is not released yet; until then it is done in the Loxone app.

<img src="docs/images/light-controller-colors.png" alt="The page for a colour with its cross and check mark: colors, sequence, daylight, and the page for the daylight of the room" width="860">

The favourite colours are kept in the browser, not in Loxone, so another device has its own. They are the same ones as in PyLoxone-Ui.

Mixing, editing, colours for all circuits and presence detection need PyLoxone 0.15.0 or newer; with an older version the card shows all moods to choose from. The changes are made in Loxone, so they apply in the Loxone app too. `edit_moods: false` turns editing off, for example on a wall tablet.

```yaml
type: custom:loxone-light-controller-card
entity: light.living_room_lighting_controller
layout: tile        # optional: tile, row or full
controls: toggle    # optional: toggle, slider or both
show_moods: true    # optional
page: moods         # optional, full layout: moods (everything), or individual for only the individual lights
edit_moods: true    # optional, full layout: save, edit and delete moods
mood_source: effects   # optional: effects (the light's own moods) or scenes
scenes: [scene.evening, scene.cinema]   # optional, with mood_source: scenes; default: the scenes in the light's area
```

**Home Assistant scenes instead of the light's moods:** `mood_source: scenes` (also on the Light Overview). The menu then lists the scenes in the light's area, or those in `scenes`, and the card works with any light. A scene is shown as the active mood until the light changes by something else, because Home Assistant only knows when a scene was last activated.

### Light Overview (`loxone-light-overview-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#overview)

| Overview, tile and row | A room opened from its row |
|---|---|
| ![Light Overview: full, tile and row, dark theme](docs/images/light-overview-dark.png) | ![Light Overview with a room opened](docs/images/light-overview-detail.png) |

A Home Assistant **light group** in the style of the Loxone app's central light overview. It works with any light group, not only Loxone lights, and with **Loxone's own central lighting** (`CentralLightController`, PyLoxone 0.17.0 or newer), which brings its rooms along:

- **All on** and **all off**, and how many rooms or lights are on ("On in 5 rooms").
- A row per member with its icon, name (its room when every member has its own) and mood, brightness or on/off.
- **Tap rooms to select them**, one or several, as in the Loxone app. The mood button then appears at the top, and it, all on and all off (or the group's controls) act on the selected rooms only. With several rooms it lists the moods at least two of them have. Tap a room again, or the ✕, to let go.
- Only the chevron opens the light: a Loxone light controller opens its full card, with brightness, moods and light circuits, inside the card, a nested group its own overview, any other light a dialog with its brightness and colours.
- `controls: toggle | slider | both` adds a switch, a dimmer slider or both to every row.
- `show_moods: true` adds the mood button (three circles) to every Loxone room, and one for all rooms beside all on / all off. That menu lists the moods at least two rooms have, and a mood is only sent to the rooms that have it.
- `group_controls: toggle | slider | both` (full layout) replaces all on / all off with a switch, a **dimmer slider** or both for the whole group, as on the other cards. The slider dims the group (every light in `entities` without a group); its brightness is shown after the count ("On in 3 rooms · 40 %"): the group's own, or the mean of the lights that are on.
- `mood_chips: true` (full layout) shows those moods for all rooms as a row of chips under all on / all off instead, with the active one marked; with `mood_source: scenes`, the scenes. The row scrolls sideways when the chips don't fit.
- `tile` (6 × 2) and `row` (12 × 1) layouts with all on / all off, or with `controls` for the whole group.

```yaml
type: custom:loxone-light-overview-card
entity: light.all_rooms   # a light group, or Loxone's central lighting
# entities: [light.kitchen, light.hall]   # or a list of lights, without a group
layout: full              # optional: full, tile or row
controls: none            # optional: none, toggle, slider or both
show_moods: false         # optional
mood_chips: false         # optional, full layout: the moods for all rooms as chips
group_controls: buttons   # optional, full layout: buttons, toggle, slider or both
edit_moods: true          # optional, full layout: "Save as mood" in an opened room
mood_source: effects      # optional: effects or scenes (every room the scenes of its area)
scenes: [scene.good_night]   # optional, with mood_source: scenes: for all rooms; default: the scenes without an area
name: Lights              # optional, default: the group's name
```

## Heating

### Room Controller (`loxone-room-controller-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#room)

![Room Controller cards: two full cards, tiles and rows, dark theme](docs/images/room-controller-view-dark.png)

For the Intelligent Room Controller (`IRoomControllerV2`), laid out like the Loxone app:

- The room temperature in large type (26°,7), orange with a warm glow while heating (as in Loxone: heating while the room is below its target in a heating mode).
- A pill for what the room may do (Auto / Cooling / Heating / Off, with a flame while heating) and one for the mode ("Schedule" while the schedule runs, else comfort, eco, building protection, …), each opening a page as in the app. Heating or cooling only keeps the schedule. The tile and the row have the first choice as **Heating and cooling** in the mode menu. With PyLoxone before 0.15.0 the first pill has Home Assistant's own modes. **Locked by load management** and window open show as a banner below.
- The target with − / + (changes are sent after a short pause, so several taps make one change) and a 00–24 bar with today's modes in the Loxone colours (comfort green, fixed setpoint yellow) and the time now. The legend tells how long the mode has run ("Comfort since 06:00").
- **The schedule**: the bar goes on with the rest of today's plan, the legend tells what comes next ("Eco from 22:00"), and a tap opens a calendar as in the Loxone app, with a column for every weekday and for modes such as a holiday, and the temperature of each period. The pencil at **Schedule** in the mode menu opens it too, also from the tile and the row. Needs PyLoxone 0.17.0 or newer; without it the bar shows today's modes so far.
- **Change the schedule**: tap a period to change or delete it, a gap or the **+** in the header for a new one. The form is that of the app: comfort, eco, building protection or a fixed temperature, one or more days and modes (also those of the Miniserver the room does not use yet), all day or a start and an end, and whether it waits for presence. A new period goes before the ones it runs over. Hold a period to drag it to another time or day, or drag one of its ends, and press **Save**. The three lines in the header show the schedule as a list, one day or mode at a time, with a bin that puts a red minus on every period, to delete them one by one or all at once. The cogwheel sets which modes the room uses besides the weekdays, and which goes first when several are active. It is saved in the Miniserver, for everyone. Needs PyLoxone 0.17.0 or newer and a Loxone user who may change operating times.
- **Rooms with both heating and cooling** have two limits while a mode runs: heating below the minimum, cooling above the maximum. The card shows both, and − / + change the one in large type: the one being heated or cooled to, else the nearer one. As in the app, this changes the stored temperature of the running mode, not just the target until the next mode.
- **Modes until a time you choose**: comfort, eco, building protection or a fixed setpoint, with quick picks (1 h, 3 h, tomorrow 06:00) or any date and time. The card shows when the mode ends ("Eco until 21:30"), lets you change the end, and **Schedule** goes back to the schedule. Each mode tells what it does and the temperatures it keeps, as in the app. A fixed setpoint can also be unlimited. Works in all three layouts and needs PyLoxone 0.15.0 or newer; with an older version the menu lists the modes without an end.
- **Set temperatures**, at the bottom of the same menu, with the scale of the Loxone app: tap comfort, eco, frost protection or overheating protection and change it with − / +. The change applies from now on, not just until the next change of mode. Eco is stored as a distance to the comfort temperature, so it follows when you change comfort. A room that only heats has no comfort and eco temperature for cooling. Needs PyLoxone 0.15.0 or newer.
- "Room conditions" tiles; tap one for Home Assistant's own graph and logbook of that value.

| Schedule | As a list | New period | Operating modes |
| --- | --- | --- | --- |
| ![The schedule as a calendar with a column for each operating mode](docs/images/room-controller-schedule-calendar.png) | ![The schedule as a list, one day at a time, with the bin on](docs/images/room-controller-schedule-list.png) | ![The form for a new period](docs/images/room-controller-schedule-form.png) | ![The operating modes of the room by priority](docs/images/room-controller-schedule-modes.png) |

Things neither the Loxone app nor Home Assistant's thermostat card shows:

- **Time to target**: "reaches 22.0° in ~35 min", from the temperature trend of the last hour.
- **Trend** in °C per hour.
- **Heating share**: how much of the last 24 h the room was heating.
- **Heating power now and energy today**, from a power and an energy sensor you link to the room (for example the meter of the floor heating).
- **Deviation from the comfort temperature** and a hint for dry or humid air.
- Two small layouts besides the full card: a **tile** like the Loxone favourites (temperature, room, the mode with its icon such as "Comfort", "Eco" or "Fixed setpoint" – tap it to pick another mode – and − / + buttons) and a **row** like a Loxone room list (temperature, room and mode, square − / +).

```yaml
type: custom:loxone-room-controller-card
entity: climate.bathroom_room_controller
heating_power: sensor.floor_heating_bathroom_power    # optional, kW or W
heating_energy: sensor.floor_heating_bathroom_energy  # optional, kWh (long-term statistics)
name: Bathroom        # optional, default: the area name (see below)
show_insights: true   # optional
hours: 24             # optional, history window
layout: full          # optional: full, tile or row
```

The card finds the override reason and comfort temperature sensors on the controller's device by themselves.

`name` works like in the built-in cards ([card naming](https://www.home-assistant.io/dashboards/naming/)): a plain string, or parts composed with spaces, picked in the editor with Home Assistant's own name picker (**Composed** / **Custom**). Parts: `entity`, `device`, `parent_device`, `area`, `floor` and `text`; parts without a value are skipped.

```yaml
name:
  - type: area
  - type: text
    text: floor heating   # "Bathroom floor heating"
```

### HVAC Controller (`loxone-hvac-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#hvac)

<img src="docs/images/hvac-dark.png" alt="HVAC Controller: heating is active and cooling is blocked, with the outdoor temperature, the demand of the rooms and the mode" width="418">

For the Loxone HVAC Controller (`ClimateController` and `ClimateControllerUS`), which gives the rooms heating or cooling:

- **What it does and why:** heating or cooling active, or what stops it, such as "Too cold outside for cooling", what a switch between heating and cooling waits for, and the service mode.
- The **fan** and the **emergency heating** while they run, and until when. They can only be started and ended in the Loxone app.
- The **outdoor temperature** beside the zone it is in: heating, cooling, both or neither allowed. **Edit limits** opens the zones, where a limit can be changed.
- The **demand** of the rooms for cooling and heating, with a mark where the system starts.
- **See all rooms** lists the rooms by what they need, each with its temperature, mode and − / +. Tap one for its room controller.
- The **mode:** automatic, heating, cooling or off, as far as the system can. While a timer or logic in Loxone decides, the card says so.
- `tile` and `row` layouts with what it does and the outdoor temperature.

A mode timer is shown, but can only be started and ended in the Loxone app, as PyLoxone has no action for it.

Needs PyLoxone 0.17.0 or newer. With an older version it shows what that one has.

```yaml
type: custom:loxone-hvac-card
entity: sensor.hvac_controller
name: Heating and cooling   # optional, default: the entity's name
layout: full        # optional: full, tile or row
controls: true      # optional, false leaves out what changes the mode, the limits and the rooms
rooms: true         # optional, false leaves out the page with the rooms
activity_log: true  # optional, false removes the button
```

## Shading

### Blinds (`loxone-blinds-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#blinds)

| Full cards | The overview, a roller blind, tiles and rows |
|---|---|
| ![Blinds cards: blind, awning and a locked window, dark theme](docs/images/blinds-dark.png) | ![Blinds overview, full card, tiles and rows with different extra buttons, dark theme](docs/images/blinds-overview-dark.png) |

For Loxone blinds, shutters, curtains and awnings (`Jalousie`) and windows (`Window`), with a drawing that follows the position and the slats.

- **Up and down**: a tap is one step, held it moves until you let go. **Fully up** and **fully down** go all the way. **Stop** takes the place of shade while the blind moves. If the connection is lost while you hold, the blind runs on to its end position.
- **Position and slats** as sliders. They count as Loxone does: the closed (or extended) share, for a window the open one. Home Assistant counts the open share everywhere.
- **Shade** moves the blind to Loxone's shading position.
- **Sun automation** on and off, with Loxone's own text for what it is doing.
- **Locked**, with the reason. PyLoxone reports this for windows only.
- Layouts: `full`, `tile` (6 × 2) and `row` (12 × 1). In the small ones ∨ ∧ go all the way, and either one stops a moving blind. Their icon is the app's window, filled as far as the blind is closed, with an arrow while it moves and an A while the sun automation is on. An icon you set on the entity is kept.
- **The extra button** of a tile or row, which the app does not have, is yours to choose: `shade`, `sun` (automation on / off), `stop`, `slats` (level / closed), `position` (your own, `favorite_position`) or `none`.
- What the control or your PyLoxone lacks is left out. Steps and hold need PyLoxone 0.16.0 or newer. Covers of other integrations work too, without the Loxone parts.

```yaml
type: custom:loxone-blinds-card
entity: cover.living_room_blinds
name: Living room   # optional, default: the entity's name
layout: full        # optional: full, tile or row
extra_button: shade      # optional, tile and row: shade, sun, stop, slats, position or none
favorite_position: 50    # optional, for extra_button: position; percent as Loxone counts it
```

### Blinds Overview (`loxone-blinds-overview-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#blinds-overview)

All the blinds together, as Loxone's central shading. PyLoxone does not expose the central block itself, so the card works on a Home Assistant **cover group** or a list of covers, and sends each command to the members.

- **All down, all up, sun automation (A) and shade**, with **stop** in the place of shade while something moves.
- How many have the sun automation on, and a row per blind. The chevron opens the blind inside the card; `controls: true` gives every row down and up instead (tap the row to open it).
- `tile` and `row` with down, up and an extra button: `shade`, `sun`, `stop` or `none`.

```yaml
type: custom:loxone-blinds-overview-card
entity: cover.all_blinds   # a cover group
# entities: [cover.blind_1, cover.blind_2]   # or a list, without a group
name: Shading              # optional, default: the group's name
layout: full               # optional: full, tile or row
controls: false            # optional, full layout: down and up on every row
extra_button: shade        # optional, tile and row: shade, sun, stop or none
```

## Gates

### Gate (`loxone-gate-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#gate)

![Gate cards: a closed garage door, an open gate and a folding door that is partly open, dark theme](docs/images/gate-dark.png)

For Loxone garage doors and gates (`Gate`), with a drawing that follows the position: a garage door rolls up, a gate slides aside and a door folds to both sides.

- **Open, stop and close.** The direction it moves is lit, and the one it cannot go further is dimmed.
- How far it is open. PyLoxone cannot send a gate to a position, so it is only shown.
- **Open partially:** to the position set for it in Loxone Config. Shown when the gate can, with PyLoxone 0.17.0 and Miniserver 14.2.6.12 or newer.
- **Blocked:** when the Miniserver holds back a direction, the card says so and dims that button. Needs PyLoxone 0.17.0 or newer.
- For a tile or row, use the control card. A tap on it opens this card.
- Garage doors and gates of other integrations work too, without the activity log.

```yaml
type: custom:loxone-gate-card
entity: cover.garage_door
name: Garage        # optional, default: the entity's name
activity_log: true  # optional, false removes the button
```

## Presence

### Presence (`loxone-presence-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#presence)

![Presence cards: active and not active, as a full card, tile and row, dark theme](docs/images/presence-dark.png)

For Loxone's presence block (`PresenceDetector`), as in the Loxone app: whether someone is in the room, and since when.

- **Deactivate until** keeps presence off until a time of your choice, and **Activate until** keeps it on.
- **End presence** ends it now. The next movement starts it again. While presence is deactivated, **End deactivation** ends that early.
- **Stays on after movement** shows Loxone's overrun time; a tap offers other times. This, whether the block is locked and why, and the exact start of the presence need PyLoxone 0.18.0 or newer. Without them the time is that of the last change Home Assistant has seen, which starts again when Home Assistant restarts.
- **Deactivated until** and **Active until** show when it ends, also with PyLoxone 0.18.0 or newer.
- The buttons need PyLoxone 0.18.0 or newer. With an older one the card only shows the presence.
- Presence, occupancy and motion sensors of other integrations work too, without the buttons.

```yaml
type: custom:loxone-presence-card
entity: binary_sensor.living_room
layout: full        # full | tile | row
name: Living room   # optional, default: the entity's name
controls: true      # optional, full layout: false removes the buttons
opens: full         # optional, tile and row: full | more-info
```

## Alarms

### Burglar Alarm (`loxone-alarm-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#alarm)

![Burglar alarm cards: disarmed, armed with a password, and an alarm, dark theme](docs/images/alarm-dark.png)

For Loxone's burglar alarm (`Alarm`): armed or not, with or without motion detection, and the level of an alarm.

- **Arm with delay** and **Arm with delay, without motion** use the delay set in Loxone. PyLoxone has no action for arming at once.
- **Disarm** asks for the password where the block is secured in Loxone. Without one it asks for a second press.
- `controls: false` only shows the state, for example on a wall tablet. It hides the buttons on that card only; it is no access control.

Do not rely on a dashboard as your only notice of an alarm.

Needs PyLoxone 0.18.0 or newer. The card is new. It has been tried on a test block on a real Miniserver, but not on a block with a password. If you have one, please [tell how it works](https://github.com/kristoffer-tungland/pyloxone-cards/issues).

```yaml
type: custom:loxone-alarm-card
entity: alarm_control_panel.house
layout: full        # full | tile | row
name: Burglar alarm # optional, default: the entity's name
controls: true      # optional, full layout: false removes the buttons
opens: full         # optional, tile and row: full | more-info
```

### Fire and Water Alarm (`loxone-smoke-alarm-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#smoke-alarm)

![Fire and water alarm cards: everything OK and a pre-alarm for smoke, dark theme](docs/images/smoke-alarm-dark.png)

For Loxone's fire and water alarm (`SmokeAlarm`): whether there is an alarm, pre-alarm or main alarm, and what set it off. It cannot be acknowledged here: PyLoxone has no action for that.

Do not rely on a dashboard as your only notice of an alarm.

Needs PyLoxone 0.18.0 or newer. The card is new and has only been tried on a test block on a real Miniserver. If you have one, please [tell how it works](https://github.com/kristoffer-tungland/pyloxone-cards/issues).

```yaml
type: custom:loxone-smoke-alarm-card
entity: binary_sensor.fire_alarm
layout: full        # full | tile | row
name: Fire alarm    # optional, default: the entity's name
opens: full         # optional, tile and row: full | more-info
```

### Windows and Doors (`loxone-windows-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#windows)

![Windows and doors cards: some open, and all closed, dark theme](docs/images/windows-dark.png)

For Loxone's window and door monitor (`WindowMonitor`): what is open, tilted, unlocked or without contact first, then the rest. It finds the contacts by itself; a tap on one opens its history.

- With several monitors, `monitor` picks one.
- `entities` picks the contacts yourself, also those of other integrations.

Needs PyLoxone 0.18.0 or newer. The card is new and has only been tried on a test block on a real Miniserver. If you have one, please [tell how it works](https://github.com/kristoffer-tungland/pyloxone-cards/issues).

```yaml
type: custom:loxone-windows-card
layout: full          # full | tile | row
name: Windows         # optional
monitor: Ground floor # optional, the name of one monitor
# entities: [binary_sensor.kitchen_window, binary_sensor.front_door]   # or a list
show_closed: true     # optional, full layout: false lists only what needs attention
opens: full           # optional, tile and row: full | more-info
```

## Ventilation

### Ventilation (`loxone-ventilation-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#ventilation)

![Ventilation cards: full, row and tile, dark theme](docs/images/ventilation-dark.png)

For Loxone's ventilation block (`Ventilation`): mode and intensity, and the block's humidity, air quality, outdoor temperature and presence.

A change lasts for an hour, which PyLoxone sets; then Loxone takes over again. **Stop timer** ends it at once.

Needs PyLoxone 0.18.0 or newer. The card is new and has only been tried on a test block on a real Miniserver. If you have one, please [tell how it works](https://github.com/kristoffer-tungland/pyloxone-cards/issues).

```yaml
type: custom:loxone-ventilation-card
entity: fan.ventilation
layout: full        # full | tile | row
name: Ventilation   # optional, default: the entity's name
controls: true      # optional, full layout: false removes the buttons
opens: full         # optional, tile and row: full | more-info
```

## Schedules

### Schedule (`loxone-schedule-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#schedule)

![Schedule cards: activated, activation required, the calendar and the list, dark theme](docs/images/schedule-dark.png)

For Loxone's schedule block (`Daytimer`), as in the Loxone app: what it does now, and today from 00 to 24. The schedule of a room is in the [room controller](#room-controller-loxone-room-controller-card).

- **Start timer** switches the output on or off (or to a value) until a time of your choice, and **Stop override** ends it.
- A period that needs activation is orange with a padlock. **Activate period** starts it.
- **Periods** opens a calendar with a column for every operating mode and weekday. The three lines in the header show the same as a list, one day or mode at a time, with a bin that puts a red minus on every period, to delete them one by one or all at once. A tap on the day bar opens the calendar too.
- Tap a period to change or delete it, a gap or the **+** for a new one. Hold a period in the calendar to drag it to another time or day, or drag one of its ends, and press **Save**. The cogwheel has the operating modes in use and their priority.

Needs PyLoxone 0.18.0 or newer, which has the schedule block. To change periods, the Loxone user may need the right to change operating times.

```yaml
type: custom:loxone-schedule-card
entity: sensor.water_heater
layout: full        # full | tile | row
name: Water heater  # optional, default: the entity's name
controls: true      # optional, full layout: false removes the buttons for activation and the timer
opens: full         # optional, tile and row: full | more-info
```

### Alarm Clock (`loxone-alarm-clock-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#alarm-clock)

![Alarm clock cards: the next alarm, ringing, and the page of one alarm, dark theme](docs/images/alarm-clock-dark.png)

For Loxone's alarm clock (`AlarmClock`), as in the Loxone app: when it rings next, and all its alarms.

- While it rings: **Snooze** and **Turn off alarm**.
- The switch turns an alarm on and off. Tap the alarm to change its time, name and days. Saving it also turns it on, as in the app.
- **Settings** has the snooze time, how long it rings, the preparation before the alarm, and the sound where Loxone has one.
- New alarms, and deleting one, are done in the Loxone app: PyLoxone has no action for that.

Needs PyLoxone 0.18.0 or newer. The card is new and has only been tried on a test block on a real Miniserver. If you have one, please [tell how it works](https://github.com/kristoffer-tungland/pyloxone-cards/issues).

```yaml
type: custom:loxone-alarm-clock-card
entity: sensor.bedroom_alarm_clock
layout: full        # full | tile | row
name: Alarm clock   # optional, default: the entity's name
controls: true      # optional, full layout: false removes the buttons and settings
opens: full         # optional, tile and row: full | more-info
```

## Media

### Media Player (`loxone-media-player-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#media)

| Wide, tile and row | Full, with the library |
|---|---|
| ![Media Player: wide, tile and row, dark theme](docs/images/media-player-dark.png) | ![Media Player: full layout with the library, dark theme](docs/images/media-player-full-dark.png) |

- The cover, the title and the artist, the room at the top right, and a line for how far the track has played, as in the Loxone app's favourites.
- **Volume** − / + with the value between them. Several taps make one change. A tap on the value opens its entity; when muted, a tap on the crossed-out speaker turns the sound back on.
- **Volume on another entity:** when the player and the volume are not the same entity, for example a streamer behind an amplifier, choose the other one as `volume_entity`. It can be a media player, a `number` or an `input_number`.
- Previous, play / pause (stop for a radio that cannot pause, turn on when off) and next. What the player cannot do now is dimmed.
- **The full layout** adds the player's library, as in the Loxone app: a shelf for each category, whose title opens all of it. A tap on a cover opens the album or playlist, its round button plays it at once. Above are search and the source, below what plays now, mute and the volume. From 700 px wide the categories and sources stand in a sidebar.
- The library is the one Home Assistant's own media browser shows for the player, so its content depends on the integration. Search shows for players that support it. A player without a library gets a large cover instead.
- Layouts: `wide` (12 × 3), `full` (12 × 9), `tile` (6 × 2) and `row` (12 × 1). The small ones have volume and play; a tile without a volume has previous, play and next.
- Works with any Home Assistant media player.

```yaml
type: custom:loxone-media-player-card
entity: media_player.living_room
volume_entity: media_player.amplifier   # optional, default: the media player's own volume
name: Living room                       # optional, default: the area
layout: wide                            # optional: wide, full, tile or row
```

## Energy

### Energy Flow (`loxone-energy-flow-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#energy)

| Dark theme | Light theme, a group opened |
|---|---|
| ![Energy Flow card, dark theme](docs/images/energy-flow-card-dark.png) | ![Energy Flow card, light theme, the Heating group opened](docs/images/energy-flow-card-light-group.png) |

As Loxone's Energy Flow Monitor draws it, from that monitor or from your own power sensors:

- A star: the grid at the top, then solar, battery and the consumers clockwise, each a circle on a line to the hub. A circle with power is orange, and a dot runs along its line the way the power goes; an idle one is grey. Watts below 1 kW, as in Loxone.
- A group of consumers ("Heating") has a second circle behind it. It opens inside the card as a tree: the group, and its members indented under it. A group without a sensor of its own is the sum of its members.
- Whatever the consumers don't account for is shown as **Other** (Loxone's "Others").
- Tile and row layouts as Loxone's favourite: the grid's power with an arrow for import or export, then the home, solar and battery.
- Tap a circle for Home Assistant's history dialog.

**With Loxone's Energy Flow Monitor** (PyLoxone 0.18.0 or newer), choose its sensor and you are done: the meters, groups and names come from Loxone. The card then also has **Live, Day, Week, Month and Year**, and the prices for import and export.

<img src="docs/images/energy-flow-monitor-dark.png" alt="Energy Flow card with Loxone's monitor: live power, the periods and the prices" width="418">

```yaml
type: custom:loxone-energy-flow-card
entity: sensor.energy_flow_monitor
```

`title`, `layout` and `show_other` work here too; the options for sensors below are not used.

**With your own power sensors:** Loxone meters, or any other sensor in W or kW. Consumers are named after their device ("Meter TV" → "TV", without the prefix they share).

```yaml
type: custom:loxone-energy-flow-card
title: Energy flow                  # optional
layout: full                        # optional: full, tile or row
grid:                               # + import, − export; several are added up
  - sensor.meter_grid_1st_floor_power
  - sensor.meter_grid_2nd_floor_power
production: sensor.solar_power      # optional
storage: sensor.battery_power       # optional: + discharging, − charging
storage_soc: sensor.battery_level   # optional
home: sensor.home_power             # optional; default: grid + solar + battery
show_other: true                    # optional
nodes:                              # clockwise after the grid, solar and battery
  - sensor.meter_car_charger_power
  - sensor.meter_water_heater_power
  - name: Heating                   # a group: the sum of its consumers,
    icon: mdi:radiator              # or give it a sensor of its own with entity:
    nodes:
      - sensor.meter_bathroom_floor_power
      - sensor.meter_hallway_floor_power
```

The visual editor edits the consumers as a tree: add consumers and groups, give them a name and an icon, move them up and down, and into or out of a group.

### Load Manager (`loxone-load-manager-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#loads)

| Wide card, dark theme | Narrow card, light theme |
|---|---|
| ![Load Manager card, wide, dark theme](docs/images/load-manager-card-dark-wide.png) | ![Load Manager card, narrow, light theme](docs/images/load-manager-card-light-en.png) |

- A bar with the power drawn against the maximum power, coloured green to yellow and red as the limit gets close. A tick marks the instant power when the main value is an average ("Peak Overload" mode).
- The power still available.
- Every load with its maximum power and state: on, off, reduced or locked. Common prefixes in the load names ("Load lock …") are dropped.
- `loads: chips` shows only the loads that run now, as chips (yellow dot: reduced), instead of the list.
- Chips for locked loads and "max power exceeded".
- Two small layouts besides the full card (`layout: full | tile | row`): a **tile** (6 × 2) and a **row** (12 × 1) leading with the power still available, as in the Loxone app, plus the power of the maximum and a thin bar. When loads are locked or the maximum is exceeded, that replaces the available power.
- Tap any value or load for Home Assistant's history dialog.

Requires PyLoxone 0.13.0 or newer, and the Load Manager block in Loxone.

![Load Manager tiles and rows, dark theme: normal, with a load locked, and over the limit](docs/images/load-manager-small-dark.png)

Add the card from the card picker and pick the Load Manager device. In YAML:

```yaml
type: custom:loxone-load-manager-card
device: 0123456789abcdef0123456789abcdef   # the Load Manager device
title: Load management                      # optional, default: device name
show_loads: true                            # optional
loads: list                                 # optional: list, or chips for only the active loads
shorten_names: true                         # optional, drop the common prefix of load names
```

The card finds the entities of the device by their `state_key` attribute, so it keeps working when the entity names change. Single values can be overridden, or given without a device (for example from MQTT sensors):

```yaml
type: custom:loxone-load-manager-card
title: Load management
entities:
  currentPower: sensor.house_power          # kW
  maxPower: sensor.house_power_limit        # kW
  availablePower: sensor.house_power_free   # kW
```

Keys: `currentPower`, `peakOverloadPower`, `availablePower`, `maxPower`, `lockedLoads`, `maxPowerExceeded`.

### Wallbox (`loxone-wallbox-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#wallbox)

![Wallbox cards: charging and no vehicle, dark theme](docs/images/wallbox-dark.png)

For Loxone's wallbox (`Wallbox2`): whether a vehicle is connected and charging, **Start** or **Pause charging**, the charging mode, and the limit, which can be changed in the manual mode.

PyLoxone does not give the wallbox's own power. If you have a meter for it, choose its sensor as `power`.

Needs PyLoxone 0.18.0 or newer. The card is new and has only been tried on a test block on a real Miniserver. If you have one, please [tell how it works](https://github.com/kristoffer-tungland/pyloxone-cards/issues).

```yaml
type: custom:loxone-wallbox-card
entity: switch.wallbox
power: sensor.wallbox_power   # optional, a power sensor to show
layout: full        # full | tile | row
name: Wallbox       # optional, default: the entity's name
controls: true      # optional, full layout: false removes the buttons
opens: full         # optional, tile and row: full | more-info
```

## Everything else

### Control (`loxone-control-card`)

[Try it in the demo](https://kristoffer-tungland.github.io/pyloxone-cards/#control)

| Tiles and buttons | Rows |
|---|---|
| ![Control card: tiles and the button layout, dark theme](docs/images/control-tiles-dark.png) | ![Control card: rows, dark theme](docs/images/control-rows-dark.png) |

The general-purpose card, for everything that needs no card of its own. It shows **any entity** (or none) as the Loxone app shows its controls: an icon, a small name over a bold status, and buttons.

- **Title, status, icon and colour** are yours to set. All of them accept a template, which can use the variable `entity`.
- **Controls** that fit the entity are there from the start; `controls` picks others. Several can be combined:

  | `controls` | Shows | For |
  |---|---|---|
  | `toggle` | the sliding switch | switches, lights, fans, locks, … |
  | `push` | a push button ○ | buttons, scenes, scripts, automations, anything that switches |
  | `up_down` | ∨ ∧ (either stops it while it moves) | covers, valves |
  | `plus_minus` | − + | numbers, target temperature, fan speed, brightness, volume; steps through a select's options |
  | `slider` | a slider | brightness, position, fan speed, volume, humidity, numbers, target temperature |
  | `select` | a dropdown where the light card has its mood button | selects, light effects, thermostat, fan and humidifier modes, fan speeds, sources |

- **Dropdown for something else:** `dropdown_entity` puts another entity's choice on the card, for example a switch with the fan speed beside it. `dropdown_attribute` picks what it sets (`state`, `preset_mode`, `fan_mode`, `swing_mode`, `percentage`, `source` …) and `dropdown_icon` its icon. The choice joins the status ("Level 2 • On").
- **Own buttons** (`buttons`) with an icon or a name, a colour, and any Home Assistant action. A button with an `entity` presses or switches it and lights up while it is active; with `active_states` it lights up in those states.
- **Layouts:** `tile` (6 × 2), `row` (12 × 1) and `button` (3 × 2): a centred icon and name where the whole card is the button, for example to open a room's page.
- A plain switch, button, scene or script shows only its name, as in the Loxone app. `show_status: true` adds the status.
- `state_content` takes `state`, `last_changed`, `last_updated` and attribute names; several are joined with "•".
- Locks get no control unless you ask for one, and a tap in the button layout never moves a lock, cover or valve by itself.

```yaml
type: custom:loxone-control-card
entity: select.house_mode      # optional
name: House mode               # optional: text, template or composed parts
icon: mdi:home                 # optional, default: the entity's icon
color: green                   # optional: theme colour, CSS colour or template
layout: tile                   # optional: tile, row or button
status: "{{ states(entity) }}" # optional, default: the state
state_content: [state, last_changed]   # optional
show_status: true              # optional
active_states: Party           # optional, default: what counts as on
label: Central                 # optional, top right of a tile
controls: [plus_minus]         # optional; [] for none
dropdown_entity: select.fan_speed      # optional
dropdown_attribute: state      # optional
dropdown_icon: mdi:fan         # optional
dropdown_scenes: [scene.movie, scene.dinner]   # optional: scenes in the dropdown instead
buttons:                       # optional
  - name: Day
    active_states: Day         # lit while the card's entity is in this state
    tap_action:
      action: perform-action
      perform_action: select.select_option
      target: { entity_id: select.house_mode }
      data: { option: Day }
  - entity: scene.movie
    icon: mdi:movie
    color: purple
tap_action: { action: more-info }   # optional
hold_action: { action: none }       # optional
```

## Icons

Every card shows the icon of its entity, in this order:

1. The icon you set on the entity in Home Assistant (or, for the Control card, with `icon` in the card).
2. The icon the block was given in Loxone Config. Loxone's icons and other SVG files take the colour of the card, and an uploaded PNG or JPEG keeps its own colours. An icon you change there shows up shortly after you save, as PyLoxone reloads itself.
3. The card's own drawing, or Home Assistant's standard icon.

The second needs a PyLoxone newer than 0.18.0, with the attribute `loxone_icon` and the action `loxone.get_icon`. With an older one, the cards go straight to the third. The icon of the room or the category is not used.

## Tapping a small card

A tap on a tile, a row or the wide media player opens the **full card** in a dialog, in place of Home Assistant's own. It looks and works as Home Assistant's: on a phone it comes up from the bottom, and a swipe down closes it. The ⓘ button at its top right goes on to Home Assistant's dialog, with the history and settings. In [the demo](https://kristoffer-tungland.github.io/pyloxone-cards/) every card has a button that opens it this way.

![The full light controller in a dialog, with the buttons for the activity log and Home Assistant's own dialog at the top right, dark theme](docs/images/full-card-dialog.png)

- To go straight to Home Assistant's dialog, choose it under **A tap opens** in the editor, or set `opens: more-info`.
- The control card does the same, unless it has a `tap_action`. A Loxone block with a card of its own opens that card. Any other entity, also from other integrations, opens a dialog with its state, all its usual controls (switch, slider, − / +, colours, modes) and its last 24 hours. Unlocking a lock there takes a second press. `tap_action: { action: more-info }` gives Home Assistant's dialog.
- The values and entities inside a full card, such as a window contact or a load, open the same kind of dialog.
- What only Home Assistant's dialog can show opens there: cameras, people, weather, to-do lists, texts and dates to fill in, and alarm panels that are not Loxone's.

## Activity log

| The button at the top right | The log |
|---|---|
| ![Blinds card with the activity log button](docs/images/activity-log-button.png) | ![Activity log of a room controller: what changed, when and by whom](docs/images/activity-log.png) |

What changed, when and by whom, as in the Loxone app. The clock button is on the **full** layout of the light controller, room controller, HVAC controller, blinds, gate, media player, alarm clock, alarm, ventilation and wallbox cards, and on a light or blind opened in an overview.

- The Miniserver keeps the log and writes its texts, so they are in the Miniserver's language. It is fetched each time you open it.
- Needs PyLoxone 0.15.0 or newer and a Loxone entity; otherwise the button is left out.
- The cards for presence, schedules and the load manager have no button: the Miniserver keeps no such log for schedules and the load manager, and PyLoxone cannot read that of a presence detector yet.
- **The log contains user names.** `activity_log: false` removes the button, for example on a wall tablet. It hides the log on that card only; it is no access control.
- The control card opens the log with a tap, a hold or a button of your own, set in YAML:

```yaml
type: custom:loxone-control-card
entity: switch.coffee_machine
hold_action:
  action: activity-log
```

## Notes from Loxone

A note written on a control in Loxone Config is shown at the bottom of its **full** card. It needs PyLoxone 0.16.0 or newer; without a note, nothing is shown.

## Language

All cards, their editors and the card picker are in **English, Norwegian** (bokmål), **German, Czech, Swedish and Danish**. They follow the language of your Home Assistant user profile; there is nothing to set on a card. Any other language shows English. Names that come from Loxone or Home Assistant, such as moods, rooms and entries in the activity log, are shown as they are there.

The texts are in [`src/translations`](src/translations), one file per language and one line per text. To correct one, change it there. The demo page shows the cards in a language with `?lang=de` after the address (`nb`, `de`, `cs`, `sv` or `da`).

The Swedish and Danish texts have not been read by someone who speaks the language yet, and Loxone has no app in them to take the terms from. Corrections are very welcome.

## Sizes in the sections grid

The cards take the same cells as the built-in cards: the room controller **tile** is 6 columns × 2 rows (120 px, like a tile card with a feature), the **row** 12 columns × 1 row (56 px, like a full-width tile card). The full room controller and the Load Manager card are 12 columns wide; their height follows the content and is rounded up to whole grid rows, so they end on a grid line like the built-in cards. All sizes can be changed in the card's layout settings.

**Low full cards:** a full card made lower than its content (from 4 rows) shows pages instead of a scrollbar. Use the arrows and dots at the bottom, or swipe. The title, all on / all off, the master brightness and the like stay on every page while there is room.

**Narrow rows:** every row can be made as narrow as 3 columns. It first tightens, then leaves out its less important controls, and at a third of the width or less it becomes a small icon button: a tap switches a light or a switch (hold for the full card), anything else opens the full card.

## Development

See [docs/DESIGN.md](docs/DESIGN.md) for the design rules every card follows (Loxone look, Home Assistant behaviour, grid sizes, data from PyLoxone, testing), and [AGENTS.md](AGENTS.md) for the rules on working with PyLoxone, for people and AI agents alike. New features go to the branch `develop`, fixes for the released version to `main`: see [docs/RELEASES.md](docs/RELEASES.md).

```bash
npm install
npm run check   # typecheck, unit tests and build
npm run watch   # rebuild dist/pyloxone-cards.js on change
npm run demo    # the demo page (demo/), with a simulated house
```

The **Demo page** workflow publishes the demo on GitHub Pages for every release except betas, or when you run it by hand. It needs **Settings → Pages → Source: GitHub Actions** once. `npm run demo:build` writes the same static files to `site/`.

Copy `dist/pyloxone-cards.js` to `config/www/` of a test instance and add it as a resource (with `?v=<n>` to bypass the browser cache).

## License

MIT. The German and Czech texts, and parts of the HVAC, energy flow and light colour code, build on [PyLoxone-Ui](https://github.com/JoDehli/PyLoxone-Ui) by JoDehli and contributors, under the [Apache License 2.0](LICENSES/Apache-2.0.txt).
