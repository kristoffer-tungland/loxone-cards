/**
 * A make-believe house: entities shaped as Home Assistant and PyLoxone expose
 * them, and the few services the cards call. Nothing leaves the browser.
 */

import type { MediaItem } from "../src/media-player/browse";
import type { HassEntityRegistryEntry, HassEntityState, HomeAssistant } from "../src/types";

type Attributes = Record<string, unknown>;
type Data = Record<string, unknown>;

export interface ServiceCallEvent {
  domain: string;
  service: string;
  data: Data;
}

const AREAS = {
  kitchen: "Kitchen",
  living_room: "Living room",
  bathroom: "Bathroom",
  bedroom: "Bedroom",
  hallway: "Hallway",
  garage: "Garage",
  technical: "Technical room",
};

/** Icons "of the Miniserver", drawn for the demo. */
const BLOCK_ICONS: Record<string, string> = {
  "demo/ventilation.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M6.5 9c2-2 3.5-2 5.500 0s3.500 2 5.500 0M6.500 14.500c2-2 3.500-2 5.500 0s3.500 2 5.500 0"/></svg>`,
};

const MOODS = ["Morning", "Day", "Evening", "Night", "Off"];
/** Brightness of a circuit in each mood. */
const MOOD_LEVEL: Record<string, number> = { Morning: 60, Day: 100, Evening: 40, Night: 10, Cinema: 15 };
const PRESETS = ["Comfort temperature", "Eco temperature", "Building protection"];
/** The target of a mode, from the stored temperatures. */
const presetTarget = (preset: string, a: Attributes): number => {
  const comfort = Number(a.comfort_temperature);
  if (preset === PRESETS[0]) return comfort;
  return preset === PRESETS[1] ? comfort - Number(a.absent_min_offset) : Number(a.frost_protect_temperature);
};
/** A room that also cools has two limits in place of one target while a mode runs, as in PyLoxone. */
const withLimits = (a: Attributes): Attributes => {
  if (!Array.isArray(a.hvac_modes) || !a.hvac_modes.includes("cool")) return a;
  const preset = a.preset_mode;
  if (typeof preset !== "string") return { ...a, target_temp_low: null, target_temp_high: null };
  const cool = Number(a.comfort_temperature_cool);
  const high = preset === PRESETS[0] ? cool : preset === PRESETS[1] ? cool + Number(a.absent_max_offset) : Number(a.heat_protect_temperature);
  return { ...a, temperature: null, target_temp_low: presetTarget(preset, a), target_temp_high: high };
};
/** The attribute behind each `setting` of `set_temperature_setting`. */
const TEMPERATURE_ATTRIBUTES: Record<string, string> = {
  comfort_heating: "comfort_temperature",
  comfort_cooling: "comfort_temperature_cool",
  eco_heating_offset: "absent_min_offset",
  eco_cooling_offset: "absent_max_offset",
  frost_protection: "frost_protect_temperature",
  heat_protection: "heat_protect_temperature",
};

/** Pause, seek, previous, next, turn on and off, select source, play. */
const PLAYER = 1 | 2 | 16 | 32 | 128 | 256 | 2048 | 16384;
/** Play, browse and search media. */
const LIBRARY = 512 | 131072 | 4194304;
/** Set, mute and step the volume. */
const VOLUME = 4 | 8 | 1024;
/** Title, artist, length in seconds and the colours of a drawn cover. */
const TRACKS: Array<[string, string, number, string, string]> = [
  ["Best of 90s", "Loxone Radio", 200, "#a9ff80", "#69c350"],
  ["Northern Lights", "The Fjords", 215, "#7fd8ff", "#3b4cca"],
  ["Slow Morning", "Kaffe & Co", 184, "#ffd27f", "#e0637a"],
];

const cover = (light: string, dark: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${light}"/><circle cx="30" cy="20" r="52" fill="${dark}" opacity=".45"/><circle cx="30" cy="20" r="34" fill="${light}"/><circle cx="76" cy="78" r="9" fill="${dark}"/></svg>`)}`;
const COVERS: Array<[string, string]> = [
  ["#a9ff80", "#69c350"],
  ["#ff9ecb", "#8a2be2"],
  ["#7fd8ff", "#3b4cca"],
  ["#ffd27f", "#e0637a"],
  ["#c9b6ff", "#5b2a86"],
  ["#8ff0d0", "#0f766e"],
  ["#ffb199", "#b3261e"],
];
/** The demo's library: category, what it holds, titles. */
const LIBRARY_PAGES: Array<[string, string, string[]]> = [
  ["Popular Playlists", "playlist", ["Today's Favorites", "New Music Friday", "Night Drive", "2000s Hits", "80s Hits", "Summer", "Focus", "Dinner Jazz"]],
  ["New Releases", "album", ["Crown Season", "Soft Landing", "Hello Stranger", "Clockwork", "The Meadow", "Paper Boats", "Second Sun"]],
  ["Genres and Moods", "genre", ["Pop", "Hip-Hop", "Rock", "Classical", "Mood", "Charts"]],
  ["Radio", "channel", ["Radio Fjord", "City FM", "Classic Hour", "News Now"]],
];

export const LOAD_MANAGER_DEVICE = "demo-load-manager";

/** The actions of PyLoxone that the cards use. */
const SERVICES: HomeAssistant["services"] = {
  loxone: Object.fromEntries(
    [
      "set_temperature_mode", "set_fixed_setpoint", "return_to_schedule", "set_temperature_setting", "set_operating_mode", "set_schedule", "set_schedule_modes",
      "step_cover", "quick_shade", "enable_sun_automation", "disable_sun_automation",
      "add_mood", "remove_mood", "create_mood", "save_mood", "rename_mood", "delete_mood", "move_mood",
      "set_presence_detection", "get_control_history", "activate_presence", "deactivate_presence", "set_presence_overrun_time",
      "daytimer_start_override", "daytimer_stop_override", "daytimer_activate", "daytimer_set_schedule", "event_websocket_command",
      "get_control_notes", "set_climate_controller_mode", "set_outdoor_temperature_limits",
      "gate_partially_open", "set_color", "set_color_sequence", "start_daylight", "set_daylight_config", "get_energy_flow", "get_icon",
      "alarm_clock_snooze", "alarm_clock_dismiss", "alarm_clock_set_entry", "alarm_clock_set_options",
    ].map((action) => [action, action === "set_daylight_config" ? { fields: { min_temp: {}, max_temp: {} } } : {}]),
  ),
};

/** What stands in the activity logs at the start: hours ago, what, by whom, and what it led to. */
type Past = [number, string, string, string[]?];
const PAST: Record<string, Past[]> = {
  light: [
    [0.4, "Mood changed", "Anna (app)"],
    [3.2, "Brightness changed", "Push button by the door"],
    [9, "Mood changed", "Schedule", ["All light circuits set to the mood"]],
    [26, "Switched off", "Central command: Good night"],
    [31, "Mood changed", "Erik (app)"],
    [55, "Switched on", "Presence detection"],
  ],
  climate: [
    [1.1, "Comfort temperature active", "Schedule"],
    [8.5, "Fixed setpoint 23.5° for 2 hours", "Anna (app)", ["Heating started"]],
    [25, "Eco temperature active", "Schedule"],
    [28, "Window closed", "Window contact", ["Heating started"]],
    [28.3, "Window opened", "Window contact", ["Heating stopped"]],
  ],
  cover: [
    [0.7, "Position 30 % closed", "Erik (app)", ["Sun automation paused"]],
    [5, "Shading", "Sun automation"],
    [13, "Fully open", "Schedule"],
    [27, "Fully closed", "Central command: Good night"],
  ],
  gate: [
    [0.7, "Closed", "Erik (app)"],
    [0.8, "Opened", "Wall button", ["Garage light on"]],
    [13, "Closed", "Central command: Good night"],
  ],
  presence: [
    [0.2, "Presence active", "Presence sensor", ["Lights on"]],
    [6, "Presence ended", "Anna (app)"],
    [7.5, "Presence active", "Presence sensor"],
  ],
  media_player: [
    [0.2, "Playback started", "Anna (app)"],
    [14, "Playback stopped", "Central command: Good night"],
  ],
  sensor: [
    [2, "Load released: Water heater", "Load manager"],
    [2.6, "Load locked: Water heater", "Load manager", ["Maximum power nearly reached"]],
    [30, "Maximum power changed to 9.5 kW", "Erik (app)"],
  ],
  switch: [
    [4, "Switched off", "Timer"],
    [4.5, "Switched on", "Anna (app)"],
  ],
};

/** What the electrician wrote for a control in Loxone Config. */
const NOTES: Record<string, string> = {
  "light.living_room": "The LED strip has its own power supply, behind the TV bench.",
  "sensor.hvac": "Heat pump in the technical room. Service every other year, next in 2027.",
  "cover.driveway_gate": "The key for manual release hangs in the garage.",
};

interface FlowNodeAttributes {
  uuid: string;
  title: string;
  type: string;
  icon: string | null;
  control_uuid: string | null;
  show_rest: boolean;
  rest_name: string | null;
  nodes: FlowNodeAttributes[];
}
const flowNode = (uuid: string, title: string, type = "Load", icon: string | null = null, nodes: FlowNodeAttributes[] = []): FlowNodeAttributes => ({ uuid, title, type, icon, control_uuid: nodes.length ? null : `control-${uuid}`, show_rest: false, rest_name: null, nodes });
/** As set up in Loxone Config. */
const FLOW_NODES: FlowNodeAttributes[] = [
  flowNode("solar", "Solar", "Production"),
  flowNode("battery", "Battery", "Storage"),
  flowNode("water_heater", "Water heater", "Load", "IconsFilled/boiler.svg"),
  flowNode("heating", "Heating", "Group", "IconsFilled/heating.svg", [
    flowNode("bathroom_floor", "Bathroom floor"),
    flowNode("hallway_floor", "Hallway floor"),
    flowNode("living_heater", "Living room heater"),
  ]),
  flowNode("car", "Car charger", "Wallbox"),
  flowNode("appliances", "Appliances", "Group", null, [
    flowNode("dishwasher", "Dishwasher", "Load", "IconsFilled/dishwasher.svg"),
    flowNode("tv", "TV"),
  ]),
];

/** The attributes of a presence block, active since so many minutes. */
const presence = (minutes: number | null) => ({
  active_since: minutes === null ? null : new Date(Date.now() - minutes * 60_000).toISOString(),
  locked: false,
  locked_reason: null,
  overrun_time: 900,
});

const after = (data: Data) => new Date(Date.now() + (data.duration as { seconds: number }).seconds * 1000).toISOString();

const STATE_NAMES: Record<string, string> = {
  on: "On",
  off: "Off",
  open: "Open",
  closed: "Closed",
  opening: "Opening",
  closing: "Closing",
  locked: "Locked",
  unlocked: "Unlocked",
  auto: "Auto",
  heat: "Heat",
  playing: "Playing",
  paused: "Paused",
  idle: "Idle",
  unavailable: "Unavailable",
  unknown: "Unknown",
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const domainOf = (id: string) => id.split(".")[0];

/** As PyLoxone reports it: weekdays, a longer weekend, and a holiday that goes before them. */
function demoSchedule(): Attributes {
  const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const comfort = (mode: number, from: number, to: number) => ({ mode, from: from * 60, to: to * 60, temperature_mode: "comfort" });
  return {
    active_mode: 3 + ((new Date().getDay() + 6) % 7),
    modes: [{ id: 11, name: "Cooling period" }, { id: 0, name: "Holiday" }, ...names.map((name, i) => ({ id: 3 + i, name }))],
    other_modes: [{ id: 1, name: "Day off" }, { id: 10, name: "Heating period" }, { id: -5, name: "Party" }, { id: -13, name: "Party" }, { id: -11, name: "Night" }, { id: -15, name: "Evening" }],
    default: { temperature_mode: "eco" },
    entries: [
      { mode: 0, from: 480, to: 1380, temperature_mode: "fixed", temperature: 22.5, heating: true, cooling: false },
      ...[3, 4, 5, 6, 7].map((mode) => comfort(mode, 6, 22)),
      comfort(8, 7.5, 23),
      { ...comfort(9, 7.5, 23), need_activate: true },
    ],
  };
}

/** A schedule block as PyLoxone reports it: `waits` for an entry that needs activation. */
function blockSchedule(entries: Array<[mode: number, from: number, to: number, value?: number]>, special: Array<{ id: number; name: string }>, waits = false): Attributes {
  const { active_mode, modes, other_modes } = demoSchedule() as { active_mode: number; modes: Array<{ id: number; name: string }>; other_modes: Array<{ id: number; name: string }> };
  const used = special.map((mode) => mode.id);
  const all = [...modes, ...other_modes, { id: 2, name: "Away" }];
  return {
    active_mode: used[0] ?? active_mode,
    modes: [...special, ...modes.filter(({ id }) => id >= 3 && id <= 9)],
    other_modes: all.filter(({ id }) => (id < 3 || id > 9) && !used.includes(id)),
    default: entries.some(([, , , value]) => value !== undefined) ? { value: 0 } : {},
    entries: entries.map(([mode, from, to, value]) => ({ mode, from, to, ...(value === undefined ? {} : { value }), ...(waits && used.includes(mode) ? { need_activate: true } : {}) })),
  };
}

export class House {
  states: Record<string, HassEntityState> = {};
  entities: Record<string, HassEntityRegistryEntry> = {};
  devices: HomeAssistant["devices"] = {};
  dark = false;

  private listeners = new Set<() => void>();
  private callListeners = new Set<(event: ServiceCallEvent) => void>();
  private templates = new Set<() => void>();
  private queued = false;
  /** Circuits by their controller. */
  private circuits: Record<string, string[]> = {};
  /** The light saved in a mood, by controller and mood id: the state of every circuit. */
  private saved: Record<string, Record<number, Array<[string, string, Attributes]>>> = {};
  /** Lights and brightness (0 = off) by scene. */
  private scenes: Record<string, Array<[string, number]>> = {};
  /** Which load scenario runs. */
  private scenario: "normal" | "locked" | "exceeded" = "normal";
  private tick = 0;
  /** What was done on this page, by entity, in the shape of the Miniserver's activity log. */
  private done: Record<string, Array<{ ts: number; what: string; trigger: string; impacts: string[] }>> = {};

  constructor() {
    this.build();
    window.setInterval(() => this.simulate(), 2500);
  }

  // --- For the page ------------------------------------------------------------

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  onCall(listener: (event: ServiceCallEvent) => void): void {
    this.callListeners.add(listener);
  }

  reset(): void {
    this.states = {};
    this.entities = {};
    this.devices = {};
    this.circuits = {};
    this.saved = {};
    this.done = {};
    this.scenario = "normal";
    this.build();
    this.changed();
  }

  setDark(dark: boolean): void {
    this.dark = dark;
    this.changed();
  }

  setLoadScenario(scenario: "normal" | "locked" | "exceeded"): void {
    this.scenario = scenario;
    this.updateLoads();
  }

  setRoomSituation(climate: string, reason: string): void {
    this.set(climate.replace("climate.", "sensor.") + "_override_reason", reason);
  }

  setPresence(id: string, attributes: Attributes): void {
    this.set(id, this.states[id].state, attributes);
  }

  /** The periods of the mode that applies now wait for activation, or not. */
  setWaiting(id: string, need_activate: boolean): void {
    const schedule = this.states[id].attributes.schedule as { active_mode: number; entries: Array<{ mode: number }> };
    const entries = schedule.entries.map((entry) => (entry.mode === schedule.active_mode ? { ...entry, need_activate } : entry));
    this.set(id, this.states[id].state, { schedule: { ...schedule, entries }, override_active: false, override_until: null });
    this.runBlock(id);
  }

  /** The output of a schedule block by its periods. */
  private runBlock(id: string, activated = false): void {
    const { analog, override_active, schedule } = this.states[id].attributes;
    if (override_active) return;
    type Period = { mode: number; from: number; to: number; value?: number; need_activate?: boolean };
    const { active_mode, entries } = schedule as { active_mode: number; entries: Period[] };
    const minute = new Date().getHours() * 60 + new Date().getMinutes();
    const now = entries.find((e) => e.mode === active_mode && e.from <= minute && e.to > minute);
    const waits = Boolean(now?.need_activate) && !activated;
    this.set(id, analog ? String((!waits && now?.value) || 0) : now && !waits ? "on" : "off", { needs_activation: waits });
  }

  private applyBlock(id: string, service: string, data: Data): void {
    const { state, attributes: a } = this.states[id];
    const timer = { override_active: false, override_until: null };
    if (service === "daytimer_start_override") {
      this.set(id, a.analog ? String(data.value) : data.value ? "on" : "off", { override_active: true, override_until: after(data) });
      return;
    }
    if (service === "daytimer_stop_override") this.set(id, state, timer);
    if (service === "daytimer_set_schedule") this.applyRoomMode(id, "set_schedule", data);
    this.runBlock(id, service === "daytimer_activate");
  }

  setBlind(cover: string, attributes: Attributes): void {
    this.set(cover, this.states[cover].state, attributes);
  }

  setHeating(climate: string, heating: boolean): void {
    const target = Number(this.states[climate].attributes.temperature ?? this.states[climate].attributes.target_temp_low ?? 22);
    this.set(climate, "auto", { current_temperature: heating ? target - 1.8 : target + 0.2 });
  }

  get hass(): HomeAssistant {
    return {
      states: this.states,
      entities: this.entities,
      devices: this.devices,
      areas: Object.fromEntries(Object.entries(AREAS).map(([area_id, name]) => [area_id, { area_id, name }])),
      floors: {},
      locale: LOCALE,
      language: LANGUAGE,
      themes: this.dark ? DARK : LIGHT,
      config: { unit_system: { temperature: "°C" }, currency: "NOK" },
      formatEntityState: this.formatState,
      formatEntityAttributeValue: this.formatAttribute,
      connection: this.connection,
      services: SERVICES,
      callService: this.callService,
      callWS: this.callWS as HomeAssistant["callWS"],
    };
  }

  // --- Entities ----------------------------------------------------------------

  private add(id: string, state: string, attributes: Attributes = {}, entry: Partial<HassEntityRegistryEntry> = {}): void {
    const now = new Date(Date.now() - 12 * 60_000).toISOString();
    this.states[id] = { entity_id: id, state, attributes, last_changed: now, last_updated: now };
    this.entities[id] = {
      entity_id: id,
      name: String(attributes.friendly_name ?? ""),
      platform: "loxone",
      ...entry,
    };
  }

  /** A library as a streaming service gives it: categories, playlists or albums, songs. */
  private browse(id: string): MediaItem {
    const item = (media_class: string, title: string, content: string, more: Partial<MediaItem> = {}): MediaItem => ({
      title,
      media_class,
      media_content_type: media_class,
      media_content_id: content,
      can_play: false,
      can_expand: true,
      thumbnail: null,
      ...more,
    });
    const [category, name] = id.split("/");
    if (!category) {
      return item("directory", "Library", "", {
        children: LIBRARY_PAGES.map(([title, kind]) => item("directory", title, title, { children_media_class: kind })),
      });
    }
    const [, kind, titles] = LIBRARY_PAGES.find(([title]) => title === category)!;
    if (name) {
      return item(kind, name, id, {
        can_play: true,
        children: TRACKS.map(([title]) => item("track", title, title, { can_play: true, can_expand: false })),
      });
    }
    return item("directory", category, category, {
      children: titles.map((title, index) =>
        item(kind, title, `${category}/${title}`, {
          can_play: true,
          can_expand: kind !== "channel",
          thumbnail: kind === "genre" ? null : cover(...COVERS[(index + category.length) % COVERS.length]),
        }),
      ),
    });
  }

  /** The attributes of a track, `position` seconds in. */
  private track(index: number, position = 0): Attributes {
    const [title, artist, duration, light, dark] = TRACKS[index % TRACKS.length];
    return {
      media_title: title,
      media_artist: artist,
      media_duration: duration,
      media_position: position,
      media_position_updated_at: new Date().toISOString(),
      entity_picture: cover(light, dark),
    };
  }

  /** Seconds into the track, now. */
  private position({ state, attributes: a }: HassEntityState): number {
    const since = state === "playing" ? (Date.now() - Date.parse(String(a.media_position_updated_at))) / 1000 : 0;
    return Number(a.media_position ?? 0) + since;
  }

  private skip(id: string, by: number): void {
    const { state, attributes: a } = this.states[id];
    const index = TRACKS.findIndex(([title]) => title === a.media_title);
    this.set(id, state, this.track(index + by + TRACKS.length));
  }

  /** An alarm clock, the alarms, the ventilation, a wallbox and the window contacts. */
  private addBlocks(): void {
    const loxone = (device_id: string, area_id?: string) => ({ device_id, area_id, platform: "loxone" });
    this.add("sensor.bedroom_alarm_clock", "unknown", {
      friendly_name: "Alarm clock", device_class: "timestamp", device_type: "AlarmClock", enabled: true, ringing: false, ringing_until: null, snooze_until: null,
      next_entry: null, current_entry: null, ring_duration: 300, prepare_duration: 600, snooze_duration: 480,
      wake_sound: "Birds", wake_volume: 40, wake_volume_rising: true, wake_sounds: ["Birds", "Bells", "Waves"],
      entries: [
        { id: "1", name: "Workday", active: true, time: "06:30:00", modes: [3, 4, 5, 6, 7] },
        { id: "2", name: "Weekend", active: true, time: "09:00:00", modes: [0, 8, 9] },
        { id: "3", name: "Training", active: false, time: "05:45:00", modes: [4, 6] },
      ],
    }, { area_id: "bedroom" });
    this.nextAlarm("sensor.bedroom_alarm_clock");
    this.add("alarm_control_panel.house", "disarmed", { friendly_name: "Burglar alarm", device_type: "Alarm", code_format: null, code_arm_required: false, supported_features: 39, level: 0, armed_at: 0, next_level_at: 0 }, { area_id: "hallway" });
    this.add("alarm_control_panel.workshop", "armed_away", { friendly_name: "Workshop alarm", device_type: "Alarm", code_format: "text", code_arm_required: true, supported_features: 39, level: 0, armed_at: 0, next_level_at: 0 });
    this.add("binary_sensor.fire_alarm", "off", { friendly_name: "Fire and water alarm", device_type: "smoke", device_class: "smoke", alarm_level: "none", alarm_causes: [] }, { area_id: "technical" });
    this.device("demo-ventilation", "Ventilation", "Fan", "technical");
    this.add("fan.ventilation", "on", { friendly_name: "Ventilation", device_type: "Fan", icon: "mdi:fan", supported_features: 57, percentage: 40, preset_modes: ["Exhaust", "Supply", "Heat exchanger", "Auto"], preset_mode: "Heat exchanger" }, loxone("demo-ventilation", "technical"));
    this.add("sensor.ventilation_humidity", "46.0", { friendly_name: "Ventilation - Humidity", device_class: "humidity", unit_of_measurement: "%" }, loxone("demo-ventilation"));
    this.add("sensor.ventilation_air", "720", { friendly_name: "Ventilation - Air Quality", device_class: "carbon_dioxide", unit_of_measurement: "ppm" }, loxone("demo-ventilation"));
    this.add("sensor.ventilation_outdoor", "4.5", { friendly_name: "Ventilation - Temperature", device_class: "temperature", unit_of_measurement: "°C" }, loxone("demo-ventilation"));
    this.add("binary_sensor.ventilation_presence", "on", { friendly_name: "Ventilation - Presence", device_class: "presence", device_type: "presence" }, loxone("demo-ventilation"));
    this.device("demo-wallbox", "Wallbox", "Wallbox2", "garage");
    const wallbox = loxone("demo-wallbox", "garage");
    this.add("switch.wallbox_allowed", "on", { friendly_name: "Wallbox Charging allowed", device_type: "Wallbox2" }, wallbox);
    this.add("select.wallbox_mode", "Solar", { friendly_name: "Wallbox Charging mode", device_type: "Wallbox2", options: ["Solar", "Night", "Fast", "Manual"], mode_id: 1 }, wallbox);
    this.add("number.wallbox_limit", "6", { friendly_name: "Wallbox Manual limit", device_type: "Wallbox2", device_class: "power", min: 1.4, max: 11, step: 0.1, unit_of_measurement: "kW" }, wallbox);
    this.add("binary_sensor.wallbox_connected", "on", { friendly_name: "Wallbox Vehicle connected", device_type: "Wallbox2", device_class: "plug" }, wallbox);
    this.add("binary_sensor.wallbox_charging", "on", { friendly_name: "Wallbox Charging", device_type: "Wallbox2", device_class: "battery_charging" }, wallbox);
    this.add("sensor.wallbox_power", "5.8", { friendly_name: "Wallbox power", device_class: "power", unit_of_measurement: "kW" }, { area_id: "garage" });
    const contact = (id: string, name: string, area_id: string, position: string, door = false, install_place?: string) =>
      this.add(`binary_sensor.contact_${id}`, position === "open" || position === "tilted" ? "on" : "off", { friendly_name: name, device_type: "WindowMonitor", device_class: door ? "door" : "window", monitor: "Windows and doors", position, ...(install_place ? { install_place } : {}) }, { area_id });
    contact("kitchen", "Kitchen window", "kitchen", "tilted", false, "North");
    contact("terrace", "Terrace door", "living_room", "open", true);
    contact("living", "Large window", "living_room", "closed", false, "West");
    contact("bedroom", "Bedroom window", "bedroom", "closed");
    contact("entrance", "Entrance door", "hallway", "locked", true);
    contact("garage", "Side door", "garage", "unlocked", true);
  }

  /** The next time one of the alarms rings, as the Miniserver works it out. */
  private nextAlarm(id: string): void {
    const entries = this.states[id].attributes.entries as Array<{ name: string; active: boolean; time: string; modes: number[] }>;
    const now = new Date();
    const times = entries.filter((entry) => entry.active).flatMap((entry) => {
      const [hours, minutes] = entry.time.split(":").map(Number);
      return Array.from({ length: 8 }, (_, day) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hours, minutes))
        .filter((at) => at > now && entry.modes.includes(3 + ((at.getDay() + 6) % 7)))
        .map((at) => ({ at, name: entry.name }));
    });
    const [next] = times.sort((a, b) => a.at.getTime() - b.at.getTime());
    this.set(id, next?.at.toISOString() ?? "unknown", { next_entry: next?.name ?? null });
  }

  /** Attributes of a block, as its Miniserver would report them. */
  setBlock(id: string, state: string | undefined, attributes: Attributes = {}): void {
    this.set(id, state ?? this.states[id].state, attributes);
  }

  private applyClock(id: string, service: string, data: Data): void {
    const { state, attributes: a } = this.states[id];
    const quiet = { ringing: false, ringing_until: null, snooze_until: null, current_entry: null };
    if (service === "alarm_clock_dismiss") this.set(id, state, quiet);
    else if (service === "alarm_clock_snooze") this.set(id, state, { ringing_until: null, snooze_until: new Date(Date.now() + Number(a.snooze_duration) * 1000).toISOString() });
    else if (service === "alarm_clock_set_entry") {
      const { entity_id: _, entry: changed, ...changes } = data;
      this.set(id, state, { entries: (a.entries as Array<{ id: string }>).map((entry) => (entry.id === changed ? { ...entry, ...changes } : entry)) });
      this.nextAlarm(id);
    } else {
      const { entity_id: _, ...options } = data;
      this.set(id, state, Object.fromEntries(Object.entries(options).map(([key, value]) => [key, (value as { seconds?: number })?.seconds ?? value])));
    }
  }

  private device(id: string, name: string, model: string, area: string): void {
    this.devices[id] = { id, name, model, manufacturer: "Loxone", area_id: area };
  }

  private build(): void {
    this.room("kitchen", [["Ceiling", 1], ["Counter", 1], ["Island", 0]], "Day", 21.6);
    this.room("living_room", [["Ceiling", 1], ["Wall", 1], ["LED strip", 2]], "Evening", 21.9, ["Cinema"]);
    this.room("bathroom", [["Ceiling", 1], ["Mirror", 0]], "Off", 20.4);
    this.room("bedroom", [["Ceiling", 1], ["Bedside", 1]], "Off", 18.8);
    this.room("hallway", [["Ceiling", 1]], "Night", 20.7);

    const rooms = ["kitchen", "living_room", "bathroom", "bedroom", "hallway"].map((room) => `light.${room}`);
    this.add("light.all_rooms", "on", { friendly_name: "Lights", icon: "mdi:lightbulb-group", entity_id: rooms }, { platform: "group" });
    this.updateGroup();
    // Loxone's own central block; the cellar's light is turned off in Home Assistant.
    this.add("light.central", "on", { friendly_name: "Central lighting", device_type: "CentralLightController", icon: "mdi:lightbulb-group", supported_color_modes: ["onoff"], color_mode: "onoff", members: [] });
    this.updateCentral();

    this.add("cover.garage_door", "closed", { friendly_name: "Garage door", device_type: "Gate", device_class: "garage", supported_features: 8203, current_position: 0 }, { area_id: "garage" });
    this.add("cover.driveway_gate", "open", { friendly_name: "Driveway gate", device_type: "Gate", device_class: "gate", supported_features: 8203, current_position: 100 });
    this.add("cover.barn_door", "open", { friendly_name: "Barn door", device_type: "Gate", device_class: "door", supported_features: 11, current_position: 40 });
    this.add("binary_sensor.living_room_presence", "on", { friendly_name: "Living room", device_type: "presence", device_class: "presence", state_uuid: "living", ...presence(12) }, { area_id: "living_room" });
    this.add("binary_sensor.hallway_presence", "off", { friendly_name: "Hallway", device_type: "presence", device_class: "presence", state_uuid: "hallway", ...presence(null) }, { area_id: "hallway" });
    const BLOCK = { device_type: "Daytimer", icon: "mdi:calendar-clock", override_active: false, override_until: null, reset_active: false, needs_activation: false };
    const week = [3, 4, 5, 6, 7, 8, 9];
    const water = blockSchedule([[2, 8, 908], [2, 1154, 1394], ...week.map((day): [number, number, number] => [day, 0, 1440])], [{ id: 2, name: "Away" }]);
    this.add("sensor.water_heater", "on", { ...BLOCK, friendly_name: "Water heater", room: "Technical room", analog: false, text_on: null, text_off: null, schedule: water }, { area_id: "technical" });
    this.add("sensor.garden_lights", "off", { ...BLOCK, friendly_name: "Garden lights", analog: false, schedule: blockSchedule([[0, 0, 780], [0, 960, 1410], ...week.map((day): [number, number, number] => [day, 960, 1380])], [{ id: 0, name: "Holiday" }], true) }, { area_id: "hallway" });
    this.add("sensor.pool_temperature", "26", { ...BLOCK, friendly_name: "Pool", analog: true, unit_of_measurement: "°C", schedule: blockSchedule(week.flatMap((day): Array<[number, number, number, number]> => [[day, 0, 420, 24], [day, 420, 1320, 28.5]]), []) });
    for (const id of ["sensor.water_heater", "sensor.garden_lights", "sensor.pool_temperature"]) this.runBlock(id);
    this.add("cover.living_room_blinds", "open", { friendly_name: "Blinds", device_type: "Jalousie", device_class: "blind", supported_features: 191 | 1024 | 2048, current_position: 30, current_tilt_position: 60, auto_state: "on", automatic_text: "" }, { area_id: "living_room" });
    this.add("cover.bedroom_shutter", "open", { friendly_name: "Roller blind", device_type: "Jalousie", device_class: "shutter", supported_features: 15 | 1024, current_position: 19, auto_state: "off", automatic_text: "" }, { area_id: "bedroom" });
    this.add("cover.living_room_curtain", "open", { friendly_name: "Curtain", device_type: "Jalousie", device_class: "curtain", supported_features: 15, current_position: 60 }, { area_id: "living_room" });
    this.add("cover.terrace_awning", "open", { friendly_name: "Awning", device_type: "Jalousie", device_class: "awning", supported_features: 15 | 1024, current_position: 20, auto_state: "off", automatic_text: "Wind alarm" });
    this.add("cover.all_blinds", "open", { friendly_name: "Shading", supported_features: 15, entity_id: ["cover.living_room_blinds", "cover.living_room_curtain", "cover.bedroom_shutter"] }, { platform: "group" });
    this.add("cover.kitchen_window", "open", { friendly_name: "Window", device_type: "Window", device_class: "window", supported_features: 15, current_position: 40, locked: false, locked_reason: null }, { area_id: "kitchen" });
    this.add("switch.coffee_machine", "off", { friendly_name: "Coffee machine", icon: "mdi:coffee-maker" }, { area_id: "kitchen" });
    this.add("switch.party_mode", "off", { friendly_name: "Party", icon: "mdi:glass-cocktail" }, { area_id: "living_room" });
    this.add("switch.ventilation", "on", { friendly_name: "Ventilation", loxone_icon: "demo/ventilation.svg" }, { area_id: "technical" });
    this.add("select.house_mode", "Day", { friendly_name: "House mode", options: ["Away", "Morning", "Day", "Evening", "Night"] }, { area_id: "technical" });
    this.add("select.fan_speed", "Level 2", { friendly_name: "Fan speed", options: ["Off", "Level 1", "Level 2", "Level 3"] }, { area_id: "technical" });
    this.add("fan.bathroom", "on", { friendly_name: "Bathroom fan", supported_features: 9, percentage: 67, percentage_step: 100 / 3, preset_modes: ["Auto", "Boost", "Quiet"], preset_mode: "Auto" }, { area_id: "bathroom" });
    this.add("number.doorbell_volume", "40", { friendly_name: "Doorbell volume", min: 0, max: 100, step: 5, unit_of_measurement: "%", icon: "mdi:bell-ring" }, { area_id: "hallway" });
    this.add("lock.front_door", "locked", { friendly_name: "Front door" }, { area_id: "hallway" });
    this.add("scene.movie_night", "2026-01-01T20:00:00Z", { friendly_name: "Movie night", icon: "mdi:movie-open" }, { area_id: "living_room" });
    const scene = (id: string, name: string, area: string | undefined, lights: Array<[string, number]>) => {
      this.add(`scene.${id}`, "unknown", { friendly_name: name, entity_id: lights.map(([light]) => light) }, { area_id: area, platform: "homeassistant" });
      this.scenes[`scene.${id}`] = lights;
    };
    scene("living_room_relax", "Living room relax", "living_room", [["light.living_room", 25]]);
    scene("living_room_dinner", "Living room dinner", "living_room", [["light.living_room", 55]]);
    scene("living_room_cleaning", "Living room cleaning", "living_room", [["light.living_room", 100]]);
    scene("kitchen_cooking", "Kitchen cooking", "kitchen", [["light.kitchen", 100]]);
    scene("kitchen_breakfast", "Kitchen breakfast", "kitchen", [["light.kitchen", 60]]);
    scene("bedroom_reading", "Bedroom reading", "bedroom", [["light.bedroom", 35]]);
    scene("good_night", "Good night", undefined, [["light.all_rooms", 0], ["light.hallway", 10]]);
    scene("welcome_home", "Welcome home", undefined, [["light.hallway", 80], ["light.kitchen", 70], ["light.living_room", 50]]);
    this.add("button.doorbell", "unknown", { friendly_name: "Doorbell" }, { area_id: "hallway" });
    this.addBlocks();
    this.add("media_player.living_room", "playing", { friendly_name: "Speaker", supported_features: PLAYER | VOLUME | LIBRARY, volume_level: 0.46, is_volume_muted: false, source_list: ["Streaming · Lounge", "Streaming · Family", "Radio"], source: "Streaming · Lounge", ...this.track(0, 48) }, { area_id: "living_room" });
    // A streamer without a volume of its own, and the amplifier behind it.
    this.add("media_player.kitchen_streamer", "playing", { friendly_name: "Streamer", supported_features: PLAYER, ...this.track(1, 95) }, { area_id: "kitchen" });
    this.add("media_player.kitchen_amplifier", "on", { friendly_name: "Amplifier", supported_features: VOLUME, volume_level: 0.3, is_volume_muted: false }, { area_id: "kitchen" });
    this.add("media_player.bathroom", "playing", { friendly_name: "Bathroom radio", supported_features: 4096 | 16384 | VOLUME, volume_level: 0.2, is_volume_muted: false, media_title: "Radio Fjord", media_artist: "Morning show" }, { area_id: "bathroom" });
    this.add("media_player.bedroom", "off", { friendly_name: "Bedroom speaker", supported_features: PLAYER | VOLUME }, { area_id: "bedroom" });
    this.add("sensor.outside_temperature", "8.8", { friendly_name: "Outside", device_class: "temperature", unit_of_measurement: "°C", icon: "mdi:thermometer" });
    this.add("sensor.power_price", "1.72", { friendly_name: "Power price", unit_of_measurement: "kr/kWh", icon: "mdi:flash", level: "high" });
    this.add("sensor.water_meter", "0.0", { friendly_name: "Water", unit_of_measurement: "m³/h", icon: "mdi:water", total: "542.24 m³" });
    this.add("binary_sensor.water_alarm", "off", { friendly_name: "Water alarm", device_class: "moisture" });
    this.add("sensor.bathroom_heating_power", "0.6", { friendly_name: "Heating power", device_class: "power", unit_of_measurement: "kW" });
    this.add("sensor.bathroom_heating_energy", "412.6", { friendly_name: "Heating energy", device_class: "energy", unit_of_measurement: "kWh" });
    this.add("sensor.hvac", "heating", {
      friendly_name: "Heating and cooling",
      device_type: "ClimateController",
      operating_mode: "auto",
      outdoor_temperature: 8.8,
      outdoor_temperature_mode: "average_past_48h",
      maximum_outdoor_temperature_heating: 18,
      minimum_outdoor_temperature_cooling: 12,
      protection_temperature: 10,
      threshold: 20,
      capabilities: 1 | 2 | 16,
      mode_timer_until: null,
      controlled_by_logic: [],
    }, { area_id: "technical" });
    this.updateHvac();
    this.buildLoads();
    this.buildMeters();
  }

  /** The demand of the rooms, and what the controller makes of it. */
  private updateHvac(): void {
    const { state, attributes: a } = this.states["sensor.hvac"];
    const rooms = Object.keys(AREAS).filter((room) => this.states[`climate.${room}`]);
    const demands = rooms.map((room) => {
      const { state: mode, attributes: climate } = this.states[`climate.${room}`];
      const current = Number(climate.current_temperature);
      if (mode === "off") return 0;
      if (current < Number(climate.temperature ?? climate.target_temp_low)) return 1;
      return climate.target_temp_high && current > Number(climate.target_temp_high) ? -1 : 0;
    });
    const count = (demand: number) => demands.filter((item) => item === demand).length;
    const share = (demand: number) => Math.round((count(demand) / rooms.length) * 80);
    const outdoor = Number(a.outdoor_temperature);
    const mode = String(a.operating_mode);
    const heats = ["auto", "heating"].includes(mode) && count(1) > 0 && outdoor <= Number(a.maximum_outdoor_temperature_heating);
    const cools = !heats && ["auto", "cooling"].includes(mode) && count(-1) > 0 && outdoor >= Number(a.minimum_outdoor_temperature_cooling);
    const next: Attributes = {
      room_controllers: rooms.map((room, index) => ({ uuid: `room-${room}`, name: AREAS[room as keyof typeof AREAS], demand: demands[index] })),
      heat_demand: count(1),
      cool_demand: count(-1),
      heat_demand_percent: share(1),
      cool_demand_percent: share(-1),
      current_status_flags: heats ? ["heating_stage_1"] : cools ? ["cooling_stage_1"] : [],
    };
    if (Object.keys(next).every((key) => JSON.stringify(next[key]) === JSON.stringify(a[key]))) return;
    this.set("sensor.hvac", heats ? "heating" : cools ? "cooling" : state === "off" ? "off" : "idle", next);
  }

  /** The Miniserver holds back a direction of a gate. */
  setGate(id: string, attributes: Attributes): void {
    this.set(id, this.states[id].state, attributes);
  }

  /** Winter or summer, a timer, or logic that decides. */
  setHvac(attributes: Attributes): void {
    this.set("sensor.hvac", this.states["sensor.hvac"].state, attributes);
    this.updateHvac();
  }

  /** A light controller with circuits and a room controller. Circuit kinds: 0 switch, 1 dimmer, 2 colour. */
  private room(room: keyof typeof AREAS, circuits: Array<[string, 0 | 1 | 2]>, mood: string, temperature: number, extraMoods: string[] = []): void {
    const name = AREAS[room];
    const id = `light.${room}`;
    const device = `demo-light-${room}`;
    this.device(device, "Lighting controller", "LightControllerV2", room);
    const on = mood !== "Off";
    const level = MOOD_LEVEL[mood] ?? 100;
    const moods = [...MOODS.slice(0, 4), ...extraMoods].map((name, index) => ({ id: index + 1, name, static: false }));
    moods.push({ id: 777, name: "All on", static: false }, { id: 778, name: "Off", static: true });
    this.add(
      id,
      on ? "on" : "off",
      {
        friendly_name: `${name} lights`,
        supported_color_modes: ["brightness"],
        color_mode: "brightness",
        brightness: on ? Math.round(level * 2.55) : null,
        effect_list: moods.map(({ name }) => name),
        moods,
        active_moods: moods.filter(({ name }) => name === mood).map(({ id }) => id),
        presence: 2,
        effect: on ? mood : null,
        selected_scene: mood,
        supported_features: 4,
        icon: "mdi:lightbulb",
        uuid: `light-${room}`,
        circuits: circuits.map(([label, kind], index) => ({
          key: `AI${index + 1}`,
          name: label,
          type: ["Switch", "Dimmer", "ColorPickerV2"][kind],
          picker: kind === 2 ? "Lumitech" : null,
          ...(kind === 2 ? { tw_min: 2700, tw_max: 6500, color: "hsv(268,70,40)", sequence: null } : {}),
        })),
        master_color: circuits.some(([, kind]) => kind === 2) ? { picker: "Lumitech", tw_min: 2700, tw_max: 6500, color: "hsv(268,70,40)", sequence: null } : null,
        daylight_config: { mode: 0, from: 545, until: 930, minTemp: 2700, maxTemp: 6500 },
      },
      { device_id: device, area_id: room, name: "Lighting controller" },
    );
    this.circuits[id] = circuits.map(([label, kind], index) => {
      const circuit = `${id}_${label.toLowerCase().replace(/ /g, "_")}`;
      const modes = kind === 0 ? ["onoff"] : kind === 1 ? ["brightness"] : ["hs", "color_temp"];
      this.add(
        circuit,
        on ? "on" : "off",
        {
          friendly_name: `${name} ${label}`,
          uuid: `light-${room}/AI${index + 1}`,
          supported_color_modes: modes,
          color_mode: kind === 2 ? "hs" : modes[0],
          ...(kind ? { brightness: on ? Math.round(level * 2.55) : null } : {}),
          ...(kind === 2
            ? { hs_color: [268, 70], rgb_color: hsToRgb(268, 70), min_color_temp_kelvin: 2700, max_color_temp_kelvin: 6500 }
            : {}),
          icon: kind === 2 ? "mdi:led-strip-variant" : "mdi:lightbulb",
        },
        { device_id: device, area_id: room, name: label },
      );
      return circuit;
    });

    const climate = `climate.${room}`;
    const climateDevice = `demo-climate-${room}`;
    this.device(climateDevice, "Room controller", "RoomControllerV2", room);
    const entry = { device_id: climateDevice, area_id: room };
    const target = 22;
    this.add(
      climate,
      "auto",
      withLimits({
        friendly_name: `${name} heating`,
        uuid: `room-${room}`,
        hvac_modes: room === "living_room" ? ["auto", "off", "heat", "cool", "heat_cool"] : ["auto", "off", "heat"],
        min_temp: 5,
        max_temp: 40,
        target_temp_step: 0.5,
        preset_modes: PRESETS,
        preset_mode: PRESETS[0],
        current_temperature: temperature,
        temperature: target,
        current_humidity: room === "bathroom" ? 48 : 36,
        hvac_action: temperature < target ? "heating" : "idle",
        is_overridden: false,
        operating_mode: 0,
        active_mode: 1,
        override_until: null,
        schedule: demoSchedule(),
        demand: 0,
        comfort_temperature: target,
        comfort_temperature_cool: 25,
        absent_min_offset: 3,
        absent_max_offset: 2,
        frost_protect_temperature: 7,
        heat_protect_temperature: 32,
      }),
      { ...entry, name: "Room controller" },
    );
    this.add(`sensor.${room}_override_reason`, "None", { friendly_name: "Override reason", device_class: "enum", options: ["None", "Presence", "Window Open", "Comfort Override", "Load shedding"] }, entry);
    this.add(`sensor.${room}_comfort_temperature`, String(target), { friendly_name: "Comfort temperature", device_class: "temperature", unit_of_measurement: "°C" }, entry);
    this.add(`switch.${room}_comfort_override`, "off", { friendly_name: "Comfort override" }, entry);
  }

  private buildLoads(): void {
    const device = LOAD_MANAGER_DEVICE;
    this.device(device, "Load management", "LoadManager", "technical");
    const add = (id: string, state: string, key: string, name: string, unit?: string, extra: Attributes = {}) =>
      this.add(
        id,
        state,
        { friendly_name: name, device_type: "LoadManager", state_key: key, ...(unit ? { unit_of_measurement: unit, device_class: "power", icon: "mdi:flash" } : {}), ...extra },
        { device_id: device, area_id: "technical" },
      );
    add("sensor.load_average", "6.03", "currentPower", "Average power", "kW");
    add("sensor.load_current", "5.90", "peakOverloadPower", "Current power", "kW");
    add("sensor.load_available", "3.47", "availablePower", "Available power", "kW");
    add("sensor.load_max", "9.5", "maxPower", "Maximum power", "kW");
    add("sensor.load_locked", "0", "lockedLoads", "Locked loads");
    add("binary_sensor.load_exceeded", "off", "maxPowerExceeded", "Maximum power exceeded");
    const loads: Array<[string, string, number, boolean]> = [
      ["car", "Car charger", 7.4, true],
      ["water", "Water heater", 3, false],
      ["floor", "Bathroom floor", 1.2, false],
    ];
    loads.forEach(([key, name, power, analog], index) => {
      const load = { load_id: index, load_name: `Load lock ${name}`, load_power: power, load_analog: analog };
      add(`binary_sensor.load_${key}_locked`, "off", "lockedLoads", `${name} locked`, undefined, load);
      add(`binary_sensor.load_${key}_active`, key === "water" ? "on" : "off", "statusLoads", `${name} running`, undefined, load);
      if (analog) add(`binary_sensor.load_${key}_reduced`, "off", "reducedLoads", `${name} reduced`, undefined, load);
    });
  }

  /** Loxone meters, one device each, for the energy flow. */
  private buildMeters(): void {
    const meter = (key: string, name: string, area: string, unit = "kW", extra: Attributes = {}) => {
      this.device(`meter-${key}`, `Meter ${name}`, "Meter", area);
      this.add(`sensor.meter_${key}_power`, "0", { friendly_name: `Meter ${name} Power`, uuid: `control-${key}`, device_class: "power", unit_of_measurement: unit, ...extra }, { device_id: `meter-${key}`, name: "Power" });
    };
    meter("grid", "Grid", "technical");
    meter("solar", "Solar", "technical", "W");
    meter("battery", "Battery", "technical");
    this.add("sensor.meter_battery_level", "64", { friendly_name: "Meter Battery Level", device_class: "battery", unit_of_measurement: "%" }, { device_id: "meter-battery", name: "Level" });
    meter("car", "Car charger", "garage");
    meter("water_heater", "Water heater", "technical");
    meter("bathroom_floor", "Bathroom floor", "bathroom");
    meter("hallway_floor", "Hallway floor", "hallway");
    meter("living_heater", "Living room heater", "living_room");
    meter("dishwasher", "Dishwasher", "kitchen");
    meter("tv", "TV", "living_room", "W");
    this.add("sensor.energy_flow", "0", { friendly_name: "Energy Flow Monitor", device_type: "EFM", device_class: "power", unit_of_measurement: "kW", power_unit: "kW", show_rest: true, rest_name: null, price_import: 1.72, price_export: 0.6 });
    this.updateMeters();
  }

  private updateMeters(): void {
    const wobble = Math.sin(this.tick / 4);
    const on = (id: string) => this.states[id]?.state === "on";
    const consumers: Record<string, number> = {
      car: on("binary_sensor.load_car_active") ? (on("binary_sensor.load_car_reduced") ? 3.7 : 7.4) : 0,
      water_heater: on("binary_sensor.load_water_active") ? 3 : 0,
      bathroom_floor: Number(this.states["sensor.bathroom_heating_power"]?.state ?? 0) || 0.6,
      hallway_floor: 0.4 + wobble * 0.05,
      living_heater: this.tick % 40 < 25 ? 1 : 0,
      dishwasher: this.tick % 30 < 12 ? 1.8 : 0.002,
    };
    const tv = 120 + wobble * 8;
    const home = Object.values(consumers).reduce((a, b) => a + b, 0) + tv / 1000 + 0.35;
    const solar = 2.4 + wobble * 0.3;
    const battery = -0.8;
    const set = (id: string, value: number, decimals = 2) => this.set(id, value.toFixed(decimals));
    const grid = home - solar - battery;
    this.flow = { ...consumers, tv: tv / 1000, solar, battery };
    this.set("sensor.energy_flow", grid.toFixed(3), {
      grid_power: grid,
      production_power: solar,
      storage_power: battery,
      nodes: FLOW_NODES.map((node) => ({ ...node, value: this.nodePower(node) })),
    });
    for (const [key, value] of Object.entries(consumers)) set(`sensor.meter_${key}_power`, value, 3);
    set("sensor.meter_tv_power", tv, 0);
    set("sensor.meter_solar_power", solar * 1000, 0);
    set("sensor.meter_battery_power", battery);
    set("sensor.meter_grid_power", home - solar - battery, 3);
  }

  /** Power by meter, now in kW. */
  private flow: Record<string, number> = {};

  private nodePower(node: FlowNodeAttributes): number {
    return node.nodes.length ? node.nodes.reduce((sum, inner) => sum + this.nodePower(inner), 0) : (this.flow[node.uuid] ?? 0);
  }

  /** What the Miniserver answers: more hours, more energy. */
  private energyFlow(period: string, wanted: string[] = []) {
    const hours = { day: 9, week: 90, month: 420, year: 5200 }[period] ?? 0;
    const all = FLOW_NODES.flatMap((node) => [node, ...node.nodes]);
    const nodes = Object.fromEntries(
      wanted.map((uuid) => {
        const node = all.find((item) => item.uuid === uuid);
        const power = node ? this.nodePower(node) : 0;
        if (hours) return [uuid, { total: Math.abs(power) * hours * 0.6, ...(uuid === "battery" ? { totalNeg: hours * 0.3 } : {}) }];
        return [uuid, { actual: power, ...(uuid === "battery" ? { storage: 64 } : {}) }];
      }),
    );
    const used = FLOW_NODES.slice(2).reduce((sum, node) => sum + this.nodePower(node), 0) * hours * 0.6 + hours * 0.35;
    const values = { Production: hours * 1.1, Export: hours * 0.2, Charge: hours * 0.3, Discharge: hours * 0.25, Import: Math.max(0, used - hours * 0.65), Consumption: used };
    return { period, unit: hours ? "kWh" : "kW", values: hours ? values : {}, nodes };
  }

  // --- Simulation --------------------------------------------------------------

  private simulate(): void {
    this.tick++;
    for (const id of Object.keys(this.states)) {
      if (domainOf(id) === "climate") this.simulateClimate(id);
      if (domainOf(id) === "cover") this.simulateCover(id);
      const { state, attributes: a } = this.states[id];
      if (state === "playing" && a.media_duration && this.position(this.states[id]) >= Number(a.media_duration)) this.skip(id, 1);
    }
    this.updateHvac();
    if (this.tick % 2 === 0) this.updateLoads();
    if (this.tick % 2 === 0) this.updateMeters();
  }

  private simulateClimate(id: string): void {
    const { state, attributes: a } = this.states[id];
    const current = Number(a.current_temperature);
    const target = Number(a.temperature ?? a.target_temp_low);
    const max = Number(a.target_temp_high ?? target + 0.2);
    const shedding = this.states[`${id.replace("climate.", "sensor.")}_override_reason`]?.state === "Load shedding";
    const heating = state !== "off" && !shedding && current < target - 0.05;
    // Slow enough to watch: a tenth of a degree every few seconds.
    const step = this.tick % 4 ? 0 : heating ? 0.1 : current > max ? -0.1 : 0;
    const action = state === "off" ? "off" : heating ? "heating" : "idle";
    if (step || action !== a.hvac_action) {
      this.set(id, state, { current_temperature: round1(current + step), hvac_action: action });
    }
    if (id === "climate.bathroom") this.set("sensor.bathroom_heating_power", heating ? "1.2" : "0.0");
  }

  private simulateCover(id: string): void {
    const { state, attributes: a } = this.states[id];
    if (state !== "opening" && state !== "closing") return;
    const wanted = typeof a.target === "number" ? a.target : state === "opening" ? 100 : 0;
    const position = Number(a.current_position);
    const next = position + Math.sign(wanted - position) * Math.min(25, Math.abs(wanted - position));
    const done = next === wanted;
    this.set(id, done ? (next === 0 ? "closed" : "open") : state, { current_position: next, ...(done ? { target: null } : {}) });
  }

  private updateLoads(): void {
    const wobble = Math.sin(this.tick / 3) * 0.3;
    const { scenario } = this;
    const power = scenario === "exceeded" ? 10.2 + wobble / 2 : scenario === "locked" ? 8.6 + wobble : 5.6 + wobble;
    const set = (id: string, value: string) => this.set(id, value);
    set("sensor.load_average", power.toFixed(2));
    set("sensor.load_current", (power + wobble).toFixed(2));
    set("sensor.load_available", Math.max(0, 9.5 - power).toFixed(2));
    set("sensor.load_locked", scenario === "normal" ? "0" : scenario === "locked" ? "1" : "2");
    set("binary_sensor.load_exceeded", scenario === "exceeded" ? "on" : "off");
    set("binary_sensor.load_water_locked", scenario === "normal" ? "off" : "on");
    set("binary_sensor.load_water_active", scenario === "normal" ? "on" : "off");
    set("binary_sensor.load_floor_locked", scenario === "exceeded" ? "on" : "off");
    set("binary_sensor.load_car_active", scenario === "normal" ? "off" : "on");
    set("binary_sensor.load_car_reduced", scenario === "normal" ? "off" : "on");
  }

  private set(id: string, state: string, attributes?: Attributes): void {
    const old = this.states[id];
    if (!old || (!attributes && old.state === state)) return;
    const now = new Date().toISOString();
    this.states = {
      ...this.states,
      [id]: {
        ...old,
        state,
        attributes: withLimits({ ...old.attributes, ...attributes }),
        last_changed: old.state === state ? old.last_changed : now,
        last_updated: now,
      },
    };
    this.changed();
  }

  private changed(): void {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      for (const listener of this.listeners) listener();
      for (const render of this.templates) render();
    });
  }

  // --- Services ----------------------------------------------------------------

  private callService = async (domain: string, service: string, data: Data = {}): Promise<unknown> => {
    for (const listener of this.callListeners) listener({ domain, service, data });
    const ids = ([] as string[]).concat((data.entity_id as string | string[] | undefined) ?? []);
    // A real house answers after a moment.
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    if (service === "get_icon") {
      const icon = BLOCK_ICONS[String(this.states[String(data.device)]?.attributes.loxone_icon)];
      if (!icon) throw new Error("No icon");
      return { response: { content_type: "image/svg+xml", content: btoa(icon) } };
    }
    if (service === "get_energy_flow") return { response: this.energyFlow(String(data.period), data.nodes as string[]) };
    if (service === "get_control_notes") return { response: { notes: NOTES[String(data.device)] ?? "" } };
    if (service === "get_control_history") return { response: { entries: this.activity(String(data.device)) } };
    for (const id of ids) {
      const words = service.replace(/_/g, " ");
      (this.done[id] ??= []).push({ ts: Math.floor(Date.now() / 1000), what: words.charAt(0).toUpperCase() + words.slice(1), trigger: "Demo (Home Assistant)", impacts: [] });
    }
    const block = String(data.device ?? "");
    if (service === "event_websocket_command" && String(data.value).startsWith("modeslist/")) {
      const modes = String(data.value).slice(10).split(",").map(Number).filter((mode) => mode < 3 || mode > 9);
      this.applyRoomMode(block, "set_schedule_modes", { modes });
      this.runBlock(block);
      return undefined;
    }
    for (const id of ids) if (this.states[id]) this.apply(domainOf(id), service, id, data);
    return undefined;
  };

  /** The oldest first, as the Miniserver sends it. */
  private activity(id: string) {
    const now = Math.floor(Date.now() / 1000);
    const type = this.states[id]?.attributes.device_type;
    const past = (PAST[type === "Gate" ? "gate" : type === "presence" ? "presence" : domainOf(id)] ?? []).map(([hours, what, trigger, impacts = []]) => ({ ts: now - Math.round(hours * 3600), what, trigger, impacts }));
    return [...past.reverse(), ...(this.done[id] ?? [])];
  }

  private apply(domain: string, service: string, id: string, data: Data): void {
    const { state, attributes: a } = this.states[id];
    if (service === "toggle") service = state === "on" ? "turn_off" : "turn_on";
    switch (domain) {
      case "light":
        if (service.endsWith("_mood")) this.applyMood(id, service, data);
        else if (["set_color", "set_color_sequence", "start_daylight", "set_daylight_config"].includes(service)) this.applyColor(id, service, data);
        else if (service === "set_presence_detection") this.set(id, state, { presence: data.enabled ? 2 : 0 });
        else this.applyLight(id, service, data);
        return;
      case "climate":
        if (service === "set_temperature") this.set(id, state === "off" ? "auto" : state, { temperature: data.temperature, preset_mode: null, is_overridden: true });
        if (service === "set_preset_mode")
          this.set(id, state === "off" ? "auto" : state, { preset_mode: data.preset_mode, temperature: presetTarget(String(data.preset_mode), a), is_overridden: true });
        if (service === "set_hvac_mode")
          this.set(id, String(data.hvac_mode), { operating_mode: { auto: 0, heat: 1, off: -1 }[String(data.hvac_mode)] ?? 0, override_until: null, is_overridden: false });
        this.applyRoomMode(id, service, data);
        if (service === "turn_on" || service === "turn_off") this.set(id, service === "turn_on" ? "auto" : "off", {});
        this.simulateClimate(id);
        return;
      case "sensor":
        if (service.startsWith("daytimer_")) this.applyBlock(id, service, data);
        if (service.startsWith("alarm_clock_")) this.applyClock(id, service, data);
        if (service === "set_climate_controller_mode") this.setHvac({ operating_mode: data.mode });
        if (service === "set_outdoor_temperature_limits") {
          this.setHvac({
            maximum_outdoor_temperature_heating: data.maximum_heating ?? a.maximum_outdoor_temperature_heating,
            minimum_outdoor_temperature_cooling: data.minimum_cooling ?? a.minimum_outdoor_temperature_cooling,
          });
        }
        return;
      case "binary_sensor":
        if (service === "set_presence_overrun_time") this.set(id, state, { overrun_time: (data.duration as { seconds: number }).seconds });
        else if (service === "activate_presence") this.set(id, "on", { active_since: new Date().toISOString(), active_until: after(data), locked: false, locked_until: null });
        else {
          // A second only ends the presence.
          const until = (data.duration as { seconds: number }).seconds > 1 ? after(data) : null;
          this.set(id, "off", { active_since: null, active_until: null, locked: until !== null, locked_until: until });
        }
        return;
      case "cover": {
        const now = Number(a.current_position);
        const go = (position: number) => {
          if (position !== now) this.set(id, position > now ? "opening" : "closing", { target: position });
        };
        const stop = () => this.set(id, now === 0 ? "closed" : "open", { target: null });
        if (service === "set_cover_tilt_position") this.set(id, state, { current_tilt_position: data.tilt_position });
        else if (service === "enable_sun_automation" || service === "disable_sun_automation") this.set(id, state, { auto_state: service === "enable_sun_automation" ? "on" : "off" });
        else if (service === "quick_shade") {
          if ("current_tilt_position" in a) this.set(id, state, { current_tilt_position: 100 });
          go(0);
        } else if (service === "step_cover") {
          if (data.action === "stop") stop();
          else if (data.action === "start") go(data.direction === "open" ? 100 : 0);
          else go(Math.min(100, Math.max(0, now + (data.direction === "open" ? 5 : -5))));
        } else if (service === "stop_cover") stop();
        else if (service === "gate_partially_open") go(30);
        else go(service === "set_cover_position" ? Number(data.position) : service === "open_cover" ? 100 : 0);
        return;
      }
      case "alarm_control_panel": {
        // Armed after a delay, as Loxone does it.
        if (service === "alarm_disarm") return this.set(id, "disarmed", { level: 0, armed_at: 0, next_level_at: 0 });
        this.set(id, "arming", { armed_at: Math.floor(Date.now() / 1000) + 10 });
        window.setTimeout(() => {
          if (this.states[id].state === "arming") this.set(id, service === "alarm_arm_home" ? "armed_home" : "armed_away", { armed_at: 0 });
        }, 10_000);
        return;
      }
      case "lock":
        this.set(id, service === "lock" ? "locked" : "unlocked");
        return;
      case "select":
        this.set(id, String(data.option), id === "select.wallbox_mode" ? { mode_id: data.option === "Manual" ? 99 : 1 } : {});
        return;
      case "number":
        this.set(id, String(data.value));
        return;
      case "switch":
        this.set(id, service === "turn_on" ? "on" : "off");
        if (id === "switch.wallbox_allowed") {
          const charges = service === "turn_on" && this.states["binary_sensor.wallbox_connected"].state === "on";
          this.set("binary_sensor.wallbox_charging", charges ? "on" : "off");
          this.set("sensor.wallbox_power", charges ? "5.8" : "0.0");
        }
        return;
      case "fan":
        if (service === "set_percentage") this.set(id, Number(data.percentage) ? "on" : "off", { percentage: data.percentage });
        else if (service === "set_preset_mode") this.set(id, "on", { preset_mode: data.preset_mode });
        else this.set(id, service === "turn_on" ? "on" : "off", { percentage: service === "turn_on" ? 67 : 0 });
        return;
      case "media_player":
        this.applyPlayer(id, service, data);
        return;
      case "scene":
        this.set(id, new Date().toISOString());
        for (const [light, pct] of this.scenes[id] ?? []) this.applyLight(light, pct ? "turn_on" : "turn_off", pct ? { brightness_pct: pct } : {});
        if (id === "scene.movie_night") this.applyLight("light.living_room", "turn_on", { effect: "Cinema" });
        return;
      case "button":
        this.set(id, new Date().toISOString());
        return;
      default:
        if (service === "turn_on" || service === "turn_off") this.set(id, service === "turn_on" ? "on" : "off");
    }
  }

  /** PyLoxone's own services: a mode or a fixed setpoint until a given time. */
  private applyRoomMode(id: string, service: string, data: Data): void {
    const until = data.until ?? null;
    const { state, attributes: a } = this.states[id];
    if (service === "set_schedule_modes") {
      type Mode = { id: number };
      const chosen = data.modes as number[];
      const schedule = a.schedule as { entries: Array<{ mode: number }>; modes: Mode[]; other_modes: Mode[] };
      const all = [...schedule.modes, ...schedule.other_modes];
      const weekday = ({ id }: Mode) => id >= 3 && id <= 9;
      this.set(id, state, {
        schedule: {
          ...schedule,
          modes: [...chosen.flatMap((mode) => all.find((m) => m.id === mode) ?? []), ...schedule.modes.filter(weekday)],
          other_modes: all.filter((mode) => !weekday(mode) && !chosen.includes(mode.id)),
          entries: schedule.entries.filter(({ mode }) => weekday({ id: mode }) || chosen.includes(mode)),
        },
      });
    } else if (service === "set_schedule") {
      const days = data.days as Array<{ mode: number; entries: Attributes[] }>;
      const schedule = a.schedule as { entries: Array<{ mode: number }>; modes: Array<{ id: number }>; other_modes: Array<{ id: number }> };
      const isNew = ({ id }: { id: number }) => days.some((day) => day.mode === id);
      const kept = schedule.entries.filter((e) => !days.some((day) => day.mode === e.mode));
      const added = days.flatMap(({ mode, entries }) => entries.map((e) => ({ ...e, mode })));
      this.set(id, state, {
        schedule: {
          ...schedule,
          modes: [...schedule.other_modes.filter(isNew), ...schedule.modes],
          other_modes: schedule.other_modes.filter((mode) => !isNew(mode)),
          entries: [...kept, ...added],
        },
      });
    } else if (service === "set_temperature_setting") {
      const attributes: Attributes = { ...a, [TEMPERATURE_ATTRIBUTES[String(data.setting)]]: data.value };
      const preset = a.preset_mode;
      this.set(id, state, typeof preset === "string" ? { ...attributes, temperature: presetTarget(preset, attributes) } : attributes);
      if (data.setting === "comfort_heating") this.set(id.replace("climate.", "sensor.") + "_comfort_temperature", String(data.value));
    } else if (service === "set_temperature_mode") {
      const index = ["comfort", "eco", "building_protection"].indexOf(String(data.mode));
      const preset_mode = PRESETS[index];
      this.set(id, "auto", { preset_mode, active_mode: [1, 0, 2][index], temperature: presetTarget(preset_mode, a), override_until: until });
    } else if (service === "set_fixed_setpoint") {
      const operating_mode = until ? 0 : 3;
      this.set(id, "auto", { preset_mode: null, active_mode: until ? 56432 : 3, operating_mode, temperature: data.temperature, override_until: until });
    } else if (service === "set_operating_mode") {
      const operating_mode = { auto: 0, heating: 1, cooling: 2, off: -1 }[String(data.mode)] ?? 0;
      this.set(id, operating_mode < 0 ? "off" : "auto", { operating_mode });
    } else if (service === "return_to_schedule") {
      this.set(id, "auto", { preset_mode: PRESETS[0], active_mode: 1, operating_mode: 0, temperature: presetTarget(PRESETS[0], a), override_until: null, is_overridden: false });
    }
  }

  private applyPlayer(id: string, service: string, data: Data): void {
    const { state, attributes: a } = this.states[id];
    const level = Number(a.volume_level ?? 0);
    // The position stands still from now, or runs on from now.
    const at = a.media_duration ? { media_position: this.position(this.states[id]), media_position_updated_at: new Date().toISOString() } : {};
    switch (service) {
      case "volume_set":
        return this.set(id, state, { volume_level: data.volume_level });
      case "volume_up":
      case "volume_down":
        return this.set(id, state, { volume_level: Math.min(1, Math.max(0, level + (service === "volume_up" ? 0.05 : -0.05))) });
      case "volume_mute":
        return this.set(id, state, { is_volume_muted: data.is_volume_muted });
      case "select_source":
        return this.set(id, "playing", { source: data.source });
      case "play_media": {
        const content = String(data.media_content_id);
        const index = TRACKS.findIndex(([title]) => title === content);
        if (index >= 0) return this.set(id, "playing", this.track(index));
        const [category, name] = content.split("/");
        const found = this.browse(category).children!.find((item) => item.title === name);
        return this.set(id, "playing", { ...this.track(0), media_title: name, media_artist: category, ...(found?.thumbnail ? { entity_picture: found.thumbnail } : {}) });
      }
      case "media_play":
        return this.set(id, "playing", at);
      case "media_pause":
        return this.set(id, "paused", at);
      case "media_stop":
        return this.set(id, "idle", at);
      case "media_next_track":
        return this.skip(id, 1);
      case "media_previous_track":
        return this.skip(id, -1);
      case "turn_on":
        return this.set(id, "playing", { volume_level: a.volume_level ?? 0.25, ...(a.media_title ? at : this.track(2)) });
      case "turn_off":
        return this.set(id, "off", at);
    }
  }

  /** PyLoxone's services for the colour of all circuits, and for the daylight. */
  private applyColor(id: string, service: string, data: Data): void {
    const { state, attributes: a } = this.states[id];
    if (service === "set_daylight_config") {
      const now = a.daylight_config as Data;
      const sun = data.mode ? data.mode === "sun" : now.mode === 0;
      this.set(id, state, {
        daylight_config: {
          mode: sun ? 0 : 1,
          // The times of the sun are the Miniserver's own.
          from: sun ? 545 : (data.from_minutes ?? now.from),
          until: sun ? 930 : (data.until_minutes ?? now.until),
          minTemp: data.min_temp ?? now.minTemp,
          maxTemp: data.max_temp ?? now.maxTemp,
        },
      });
      return;
    }
    const all = a.circuits as Data[];
    const chosen = all.map(({ key, picker }, index) => ({ key, picker, light: this.circuits[id][index] }))
      .filter(({ key, picker }) => picker && (data.circuit === "masterColor" || data.circuit === key));
    const daylight = ["temp(100,2700)", "temp(100,6500)", "temp(100,2700)"];
    const sequence =
      service === "set_color_sequence" ? { interval: data.interval, colors: data.colors, type: 0 }
      : service === "start_daylight" ? { interval: 3600, colors: daylight, type: 2 }
      : null;
    const white = service === "start_daylight" ? 5000 : data.color_temp_kelvin;
    const color =
      service === "set_color_sequence" ? (data.colors as string[])[0]
      : white !== undefined ? `temp(${data.brightness ?? 100},${white})`
      : `hsv(${data.hue},${data.saturation},${data.brightness ?? 100})`;
    const [first, second, third] = color.slice(color.indexOf("(") + 1, -1).split(",").map(Number);
    for (const { light } of chosen) {
      this.applyLight(light, "turn_on", color.startsWith("temp")
        ? { brightness_pct: first, color_temp_kelvin: second }
        : { brightness_pct: third, hs_color: [first, second] });
    }
    const keys = chosen.map(({ key }) => key);
    const now = this.states[id];
    this.set(id, now.state, {
      circuits: (now.attributes.circuits as Data[]).map((item) => (keys.includes(item.key) ? { ...item, color, sequence } : item)),
      ...(data.circuit === "masterColor" ? { master_color: { ...(a.master_color as Data), color, sequence } } : {}),
    });
  }

  /** PyLoxone's services for moods. */
  private applyMood(id: string, service: string, data: Data): void {
    const { state, attributes: a } = this.states[id];
    let moods = a.moods as Array<{ id: number; name: string; static: boolean }>;
    let active = a.active_moods as number[];
    let mood = moods.find((item) => item.id === data.mood_id);
    if (service === "create_mood") {
      mood = { id: Math.max(...moods.map((item) => item.id).filter((item) => item < 777)) + 1, name: String(data.name), static: false };
      moods = [...moods.slice(0, -2), mood, ...moods.slice(-2)];
    }
    if (!mood) return;
    const { id: key } = mood;
    if (service === "create_mood" || service === "save_mood") {
      (this.saved[id] ??= {})[key] = this.circuits[id].map((circuit) => [circuit, this.states[circuit].state, { ...this.states[circuit].attributes }]);
      active = [key];
    }
    if (service === "rename_mood") moods = moods.map((item) => (item.id === key ? { ...item, name: String(data.name) } : item));
    if (service === "delete_mood") {
      moods = moods.filter((item) => item.id !== key);
      active = active.filter((item) => item !== key);
    }
    if (service === "move_mood") {
      const moved = mood;
      moods = moods.filter((item) => item !== moved);
      moods.splice(Number(data.position), 0, moved);
    }
    if (service === "add_mood") active = [...active.filter((item) => item !== 778), key];
    if (service === "remove_mood") active = active.filter((item) => item !== key);
    const only = active.length === 1 ? (moods.find((item) => item.id === active[0])?.name ?? null) : null;
    this.set(id, state, { moods, active_moods: active, effect_list: moods.map(({ name }) => name), effect: only, selected_scene: only, selected_scenes: moods.filter((item) => active.includes(item.id)).map(({ name }) => name) });
  }

  private applyLight(id: string, service: string, data: Data): void {
    const { attributes: a, state } = this.states[id];
    if (id === "light.central") {
      for (const { uuid } of a.members as Array<{ uuid: string }>) {
        const room = uuid.replace("light-", "light.");
        if (this.states[room]) this.applyLight(room, service, data);
      }
      return;
    }
    if (Array.isArray(a.entity_id)) {
      for (const member of a.entity_id as string[]) this.applyLight(member, service, data);
      return;
    }
    const pct = typeof data.brightness_pct === "number" ? data.brightness_pct : null;
    const circuits = this.circuits[id];
    if (circuits) {
      // A controller: turning on starts its default mood, brightness is the master.
      const mood = service === "turn_off" ? "Off" : typeof data.effect === "string" ? data.effect : state === "on" ? String(a.effect ?? "Day") : "Day";
      const on = mood !== "Off";
      const level = pct ?? (data.effect || state !== "on" ? (MOOD_LEVEL[mood] ?? 100) : Math.round(Number(a.brightness ?? 255) / 2.55));
      const key = (a.moods as Array<{ id: number; name: string }>).find((item) => item.name === mood)?.id;
      this.set(id, on ? "on" : "off", { effect: on ? mood : null, selected_scene: mood, brightness: on ? Math.round(level * 2.55) : null, active_moods: key === undefined ? [] : [key], selected_scenes: [mood] });
      const saved = data.effect ? this.saved[id]?.[key!] : undefined;
      if (saved) {
        for (const [circuit, value, attributes] of saved) this.set(circuit, value, attributes);
        this.updateGroup();
        return;
      }
      for (const circuit of circuits) {
        this.set(circuit, on ? "on" : "off", "brightness" in this.states[circuit].attributes ? { brightness: on ? Math.round(level * 2.55) : null } : {});
      }
    } else {
      const on = service !== "turn_off";
      const change: Attributes = {};
      if ("brightness" in a) change.brightness = on ? (pct !== null ? Math.round(pct * 2.55) : (a.brightness ?? 255)) : null;
      if (Array.isArray(data.hs_color)) {
        const [h, s] = data.hs_color as number[];
        Object.assign(change, { color_mode: "hs", hs_color: [h, s], rgb_color: hsToRgb(h, s), color_temp_kelvin: null });
      }
      if (typeof data.color_temp_kelvin === "number") {
        Object.assign(change, { color_mode: "color_temp", color_temp_kelvin: data.color_temp_kelvin, hs_color: null, rgb_color: null });
      }
      this.set(id, on ? "on" : "off", change);
      const controller = Object.keys(this.circuits).find((key) => this.circuits[key].includes(id));
      if (controller) {
        const own = `AI${this.circuits[controller].indexOf(id) + 1}`;
        if (data.hs_color || data.color_temp_kelvin) {
          // A colour stops a sequence and the daylight.
          const level = pct ?? 100;
          const color = data.hs_color ? `hsv(${(data.hs_color as number[]).join(",")},${level})` : `temp(${level},${data.color_temp_kelvin})`;
          const listed = this.states[controller].attributes.circuits as Data[];
          this.set(controller, this.states[controller].state, { circuits: listed.map((item) => (item.key === own ? { ...item, color, sequence: null } : item)) });
        }
        const members = this.circuits[controller].map((key) => this.states[key]).filter((item) => item.state === "on");
        const levels = members.map((item) => Number(item.attributes.brightness ?? 255));
        // Another light than the mood's: Loxone's manual mood, which has no name.
        const mood = members.length ? null : "Off";
        this.set(controller, members.length ? "on" : "off", {
          effect: null,
          selected_scene: mood,
          active_moods: members.length ? [] : [778],
          selected_scenes: members.length ? [] : [mood],
          brightness: members.length ? Math.max(...levels) : null,
        });
      }
    }
    this.updateGroup();
  }

  private updateCentral(): void {
    if (!this.states["light.central"]) return;
    const rooms = ["kitchen", "living_room", "bathroom"] as const;
    const members = [
      ...rooms.map((room) => ({ uuid: `light-${room}`, name: `${AREAS[room]} lights`, on: this.states[`light.${room}`].state === "on" })),
      { uuid: "light-cellar", name: "Cellar lights", on: false },
    ];
    this.set("light.central", members.some(({ on }) => on) ? "on" : "off", { members });
  }

  private updateGroup(): void {
    this.updateCentral();
    const group = this.states["light.all_rooms"];
    if (!group) return;
    const on = (group.attributes.entity_id as string[]).map((id) => this.states[id]).filter((item) => item.state === "on");
    const average = on.reduce((sum, item) => sum + Number(item.attributes.brightness ?? 255), 0) / (on.length || 1);
    this.set("light.all_rooms", on.length ? "on" : "off", {
      supported_color_modes: ["brightness"],
      color_mode: "brightness",
      brightness: on.length ? Math.round(average) : null,
    });
  }

  // --- History and templates ---------------------------------------------------

  private callWS = async (message: Data): Promise<unknown> => {
    if (message.type === "history/history_during_period") {
      const [id] = message.entity_ids as string[];
      return { [id]: this.history(id, Date.parse(String(message.start_time))) };
    }
    if (message.type === "recorder/statistic_during_period" && message.calendar) return { change: 4.8 };
    if (message.type === "media_player/browse_media") {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      return this.browse(String(message.media_content_id ?? ""));
    }
    if (message.type === "media_player/search_media") {
      const query = String(message.search_query).toLowerCase();
      const all = LIBRARY_PAGES.flatMap(([title]) => this.browse(title).children ?? []);
      return { result: all.filter((item) => item.title.toLowerCase().includes(query)) };
    }
    throw new Error("Not part of the demo");
  };

  /** Eco at night, comfort from six, the room following slowly. */
  private history(id: string, from: number): Array<{ s: string; a: Attributes; lu: number }> {
    const now = this.states[id];
    if (!now) return [];
    if (!id.startsWith("climate.")) return this.plainHistory(id, now.state, from);
    const rows: Array<{ s: string; a: Attributes; lu: number }> = [];
    let current = 20;
    const end = Date.now();
    for (let t = from; t < end; t += 10 * 60_000) {
      const hour = new Date(t).getHours();
      const comfort = hour >= 6 && hour < 23;
      const target = comfort ? 22 : 19;
      current += Math.max(-0.06, Math.min(0.16, (target - current) * 0.2));
      rows.push({ s: "auto", a: { current_temperature: round1(current), temperature: target, preset_mode: PRESETS[comfort ? 0 : 1], hvac_action: current < target - 0.1 ? "heating" : "idle" }, lu: t / 1000 });
    }
    // The last hour leads up to the present temperature.
    const last = Number(now.attributes.current_temperature);
    for (const row of rows) {
      const minutes = (end / 1000 - row.lu) / 60;
      if (minutes < 90) row.a = { ...row.a, current_temperature: round1(last - (minutes / 90) * 0.9) };
    }
    return rows;
  }

  /** A wave for a number, and some changes for the rest. */
  private plainHistory(id: string, state: string, from: number): Array<{ s: string; a: Attributes; lu: number }> {
    const value = Number(state);
    const end = Date.now();
    const number = Number.isFinite(value) && state !== "";
    const other = { on: "off", off: "on", locked: "unlocked", unlocked: "locked", open: "closed", closed: "open" }[state];
    const step = (number ? 10 : 290) * 60_000;
    const rows: Array<{ s: string; a: Attributes; lu: number }> = [];
    for (let t = end - Math.floor((end - from) / step) * step, i = 0; t < end; t += step, i++) {
      const left = (end - t) / 86_400_000;
      const wave = value + (Math.abs(value) * 0.2 + 0.5) * left * Math.sin(left * 9) + Math.sin(i * 1.7) * 0.04 * left * (Math.abs(value) + 1);
      const s = number ? String(id.startsWith("sensor.") ? round1(wave) : value) : other && i % 2 ? other : state;
      rows.push({ s, a: {}, lu: t / 1000 });
    }
    return rows;
  }

  private connection = {
    subscribeMessage: async <T>(callback: (message: T) => void, message: Data): Promise<() => void> => {
      let previous: string | undefined;
      const render = () => {
        const result = this.renderTemplate(String(message.template), (message.variables ?? {}) as Data);
        if (result === previous) return;
        previous = result;
        callback({ result } as T);
      };
      render();
      this.templates.add(render);
      return () => this.templates.delete(render);
    },
  };

  /** The little bit of Jinja the examples need: states(), state_attr() and a one-line if. */
  private renderTemplate(template: string, variables: Data): string {
    const value = (text: string): string => {
      const source = text.trim();
      const choice = source.match(/^(.+?)\s+if\s+(.+?)\s*==\s*(.+?)\s+else\s+(.+)$/);
      if (choice) return value(choice[2]) === value(choice[3]) ? value(choice[1]) : value(choice[4]);
      const quoted = source.match(/^(['"])(.*)\1$/);
      if (quoted) return quoted[2];
      const argument = (arg: string) => (/^['"]/.test(arg) ? arg.slice(1, -1) : String(variables[arg] ?? ""));
      const states = source.match(/^states\(\s*([^),]+?)\s*\)$/);
      if (states) return this.states[argument(states[1])]?.state ?? "unknown";
      const attribute = source.match(/^state_attr\(\s*([^),]+?)\s*,\s*([^),]+?)\s*\)$/);
      if (attribute) return String(this.states[argument(attribute[1])]?.attributes[argument(attribute[2])] ?? "None");
      return source in variables ? String(variables[source]) : "";
    };
    return template.replace(/\{\{(.+?)\}\}/gs, (_all, inner: string) => value(inner)).replace(/\{%.*?%\}/gs, "").trim();
  }

  // --- Formatting --------------------------------------------------------------

  private formatState = (stateObj: HassEntityState, state = stateObj.state): string => {
    const unit = stateObj.attributes.unit_of_measurement;
    if (unit) return `${state} ${unit}`;
    if (stateObj.attributes.device_class === "moisture") return state === "on" ? "Wet" : "Dry";
    return STATE_NAMES[state] ?? state;
  };

  private formatAttribute = (stateObj: HassEntityState, attribute: string, value?: unknown): string => {
    const raw = value ?? stateObj.attributes[attribute];
    if (attribute === "brightness" && typeof raw === "number") return `${Math.round(raw / 2.55)} %`;
    if (attribute === "current_position" || attribute === "percentage") return `${raw} %`;
    if (attribute.endsWith("temperature")) return `${raw} °C`;
    if (attribute === "current_humidity") return `${raw} %`;
    return String(raw ?? "");
  };
}

/** English, or the language in the address, such as `?lang=de`; only the cards' own texts follow it. */
const LANGUAGE = new URLSearchParams(globalThis.location?.search).get("lang") ?? "en";
const LOCALE = { language: LANGUAGE };
const DARK = { darkMode: true };
const LIGHT = { darkMode: false };

function hsToRgb(h: number, s: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}
