/** What the page shows: the cards, their options and the examples to start from. */

import type { LovelaceCardConfig } from "../src/types";
import { LOAD_MANAGER_DEVICE, type House } from "./house";

type Config = LovelaceCardConfig;

export interface Field {
  key: string;
  label: string;
  type: "select" | "boolean" | "text" | "checks" | "buttons";
  /** [value, label] */
  options?: Array<[string, string]>;
  /** Left out of the YAML at this value. */
  default?: unknown;
  placeholder?: string;
  wide?: boolean;
  when?: (config: Config) => boolean;
}

export interface Playground {
  id: string;
  title: string;
  text: string;
  fields: Field[];
  examples: Array<{ label: string; config: Config }>;
  /** Changes to the simulated house, offered beside the preview. */
  situations?: Array<{ label: string; run: (house: House, config: Config) => void }>;
}

const layout = (...values: Array<[string, string]>): Field => ({
  key: "layout",
  label: "Layout",
  type: "select",
  options: values,
});
const FULL: [string, string] = ["full", "Full"];
const TILE: [string, string] = ["tile", "Tile"];
const ROW: [string, string] = ["row", "Row"];
const isLayout = (...names: string[]) => (config: Config) => names.includes(String(config.layout));

const NAME: Field = { key: "name", label: "Name", type: "text", placeholder: "Default" };
/** The full card is one tap away from the small ones. */
const OPENS: Field = {
  key: "opens",
  label: "A tap opens",
  type: "select",
  options: [["full", "The full card in a dialog"], ["more-info", "Home Assistant's dialog"]],
  default: "full",
  when: isLayout("tile", "row", "wide"),
};
const ROOMS: Array<[string, string]> = [
  ["kitchen", "Kitchen"],
  ["living_room", "Living room"],
  ["bathroom", "Bathroom"],
  ["bedroom", "Bedroom"],
  ["hallway", "Hallway"],
];
const rooms = (domain: string): Array<[string, string]> => ROOMS.map(([id, label]) => [`${domain}.${id}`, label]);

export const COLORS: Array<[string, string]> = [
  ["", "Default"],
  ...["red", "pink", "purple", "indigo", "blue", "cyan", "teal", "green", "amber", "orange"].map(
    (name): [string, string] => [name, name.charAt(0).toUpperCase() + name.slice(1)],
  ),
];

export const CONTROL_ENTITIES: Array<[string, string]> = [
  ["", "None"],
  ["cover.garage_door", "Garage door"],
  ["cover.living_room_blinds", "Blinds"],
  ["switch.coffee_machine", "Coffee machine"],
  ["switch.ventilation", "Ventilation"],
  ["switch.party_mode", "Party"],
  ["select.house_mode", "House mode"],
  ["select.fan_speed", "Fan speed"],
  ["fan.bathroom", "Bathroom fan"],
  ["light.living_room", "Living room lights"],
  ["light.kitchen", "Kitchen lights"],
  ["climate.bathroom", "Bathroom heating"],
  ["media_player.living_room", "Speaker"],
  ["number.doorbell_volume", "Doorbell volume"],
  ["scene.movie_night", "Movie night"],
  ["button.doorbell", "Doorbell"],
  ["lock.front_door", "Front door"],
  ["sensor.outside_temperature", "Outside temperature"],
  ["sensor.power_price", "Power price"],
  ["sensor.water_meter", "Water meter"],
];

const CONTROL = "custom:loxone-control-card";
const LIGHT = "custom:loxone-light-controller-card";
const OVERVIEW = "custom:loxone-light-overview-card";
const ROOM = "custom:loxone-room-controller-card";
const LOADS = "custom:loxone-load-manager-card";
const FLOW = "custom:loxone-energy-flow-card";
const MEDIA = "custom:loxone-media-player-card";
const BLINDS = "custom:loxone-blinds-card";
const BLINDS_OVERVIEW = "custom:loxone-blinds-overview-card";
const GATE = "custom:loxone-gate-card";
const ALARM_CLOCK = "custom:loxone-alarm-clock-card";
const ALARM = "custom:loxone-alarm-card";
const SMOKE = "custom:loxone-smoke-alarm-card";
const VENTILATION = "custom:loxone-ventilation-card";
const WALLBOX = "custom:loxone-wallbox-card";
const WINDOWS = "custom:loxone-windows-card";
const PRESENCE = "custom:loxone-presence-card";
const SCHEDULE = "custom:loxone-schedule-card";
const HVAC = "custom:loxone-hvac-card";

const HEATING = {
  name: "Heating",
  icon: "mdi:radiator",
  nodes: ["sensor.meter_bathroom_floor_power", "sensor.meter_hallway_floor_power", "sensor.meter_living_heater_power"],
};
const CONSUMERS = [
  "sensor.meter_water_heater_power",
  HEATING,
  "sensor.meter_car_power",
  { name: "Appliances", icon: "mdi:washing-machine", nodes: ["sensor.meter_dishwasher_power", "sensor.meter_tv_power"] },
];
const FLOW_FULL = {
  type: FLOW,
  grid: "sensor.meter_grid_power",
  production: "sensor.meter_solar_power",
  storage: "sensor.meter_battery_power",
  storage_soc: "sensor.meter_battery_level",
  nodes: CONSUMERS,
};

export const PLAYGROUNDS: Playground[] = [
  {
    id: "control",
    title: "Control",
    text: "The general-purpose card. Any entity, or none: an icon, a title, a status and the buttons you choose. Start from an example and change it.",
    fields: [
      { key: "entity", label: "Entity", type: "select", options: CONTROL_ENTITIES, default: "" },
      layout(TILE, ROW, ["button", "Button"]),
      NAME,
      { key: "icon", label: "Icon", type: "text", placeholder: "mdi:…" },
      { key: "color", label: "Color when active", type: "select", options: COLORS, default: "" },
      { key: "label", label: "Label, top right", type: "text", when: isLayout("tile") },
      {
        key: "controls",
        label: "Controls",
        type: "checks",
        options: [
          ["toggle", "Switch"],
          ["push", "Push button"],
          ["slider", "Slider"],
          ["plus_minus", "− / +"],
          ["up_down", "Up / down"],
          ["select", "Dropdown"],
        ],
        when: (config) => Boolean(config.entity) && config.layout !== "button",
      },
      {
        key: "dropdown_entity",
        label: "Dropdown for another entity",
        type: "select",
        options: [
          ["", "None"],
          ["select.fan_speed", "Fan speed"],
          ["select.house_mode", "House mode"],
          ["fan.bathroom", "Bathroom fan"],
          ["light.living_room", "Living room moods"],
          ["climate.bathroom", "Bathroom heating"],
        ],
        default: "",
        when: isLayout("tile", "row"),
      },
      { key: "buttons", label: "Own buttons", type: "buttons", when: isLayout("tile", "row") },
      { key: "status", label: "Status text or template", type: "text", placeholder: "{{ states(entity) }}" },
    ],
    examples: [
      { label: "Garage door", config: { type: CONTROL, entity: "cover.garage_door", layout: "tile" } },
      { label: "Hold for the activity log", config: { type: CONTROL, entity: "switch.coffee_machine", layout: "tile", color: "orange", hold_action: { action: "activity-log" } } },
      { label: "House mode", config: { type: CONTROL, entity: "select.house_mode", layout: "tile", icon: "mdi:home", color: "green" } },
      {
        label: "Switch + fan speed",
        config: { type: CONTROL, entity: "switch.ventilation", layout: "tile", color: "purple", dropdown_entity: "select.fan_speed", dropdown_icon: "mdi:fan" },
      },
      { label: "Dimmer and moods", config: { type: CONTROL, entity: "light.living_room", layout: "tile", controls: ["slider", "toggle", "select"] } },
      {
        label: "Thermostat",
        config: { type: CONTROL, entity: "climate.bathroom", layout: "tile", name: "Heating", controls: ["plus_minus"], dropdown_entity: "climate.bathroom", dropdown_attribute: "preset_mode", dropdown_icon: "mdi:home-thermometer" },
      },
      {
        label: "Own buttons",
        config: {
          type: CONTROL,
          layout: "tile",
          name: "Scenes",
          icon: "mdi:party-popper",
          color: "pink",
          buttons: [
            { entity: "scene.movie_night", color: "indigo" },
            { entity: "switch.party_mode", color: "pink" },
            { name: "Doorbell", icon: "mdi:bell", tap_action: { action: "perform-action", perform_action: "button.press", target: { entity_id: "button.doorbell" } } },
          ],
        },
      },
      {
        label: "Mode buttons",
        config: {
          type: CONTROL,
          entity: "select.house_mode",
          layout: "tile",
          controls: [],
          icon: "mdi:home",
          buttons: ["Day", "Night"].map((option) => ({
            name: option,
            active_states: option,
            tap_action: { action: "perform-action", perform_action: "select.select_option", target: { entity_id: "select.house_mode" }, data: { option } },
          })),
        },
      },
      {
        label: "Sensor",
        config: { type: CONTROL, entity: "sensor.water_meter", layout: "row", color: "blue", state_content: ["state", "total"] },
      },
      {
        label: "Template",
        config: { type: CONTROL, entity: "sensor.power_price", layout: "row", color: "{{ 'red' if state_attr(entity, 'level') == 'high' else 'green' }}", status: "{{ states(entity) }} kr • {{ states('sensor.outside_temperature') }}°" },
      },
      { label: "Navigation", config: { type: CONTROL, layout: "button", name: "Living room", icon: "mdi:sofa", tap_action: { action: "navigate", navigation_path: "/lovelace/living-room" } } },
    ],
  },
  {
    id: "lights",
    title: "Light Controller",
    text: "A Loxone lighting controller with its moods and circuits. Edit saves the light as a mood, and renames, moves, hides or deletes the moods. The living room has an LED strip with a color picker.",
    fields: [
      { key: "entity", label: "Room", type: "select", options: rooms("light") },
      layout(TILE, ROW, FULL),
      OPENS,
      {
        key: "controls",
        label: "Controls",
        type: "select",
        options: [["toggle", "Switch"], ["slider", "Slider"], ["both", "Both"]],
        default: "toggle",
        when: isLayout("tile", "row"),
      },
      NAME,
      { key: "mood_source", label: "Moods", type: "select", options: [["effects", "The light's own"], ["scenes", "Home Assistant scenes"]], default: "effects" },
      { key: "show_moods", label: "Show the mood button", type: "boolean", default: true, when: isLayout("tile", "row") },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: LIGHT, entity: "light.living_room", layout: "full" } },
      { label: "With scenes", config: { type: LIGHT, entity: "light.living_room", layout: "full", mood_source: "scenes" } },
      { label: "Tile", config: { type: LIGHT, entity: "light.living_room", layout: "tile", controls: "both" } },
      { label: "Row", config: { type: LIGHT, entity: "light.kitchen", layout: "row", controls: "slider" } },
    ],
  },
  {
    id: "overview",
    title: "Light Overview",
    text: "A light group, room by room: all on, all off, and the mood of every room. Tap one or more rooms to choose a mood for them; the chevron opens a room inside the card.",
    fields: [
      layout(FULL, TILE, ROW),
      OPENS,
      {
        key: "controls",
        label: "Controls",
        type: "select",
        options: [["none", "None"], ["toggle", "Switch"], ["slider", "Slider"], ["both", "Both"]],
        default: "none",
      },
      NAME,
      { key: "mood_source", label: "Moods", type: "select", options: [["effects", "The light's own"], ["scenes", "Home Assistant scenes"]], default: "effects" },
      { key: "show_moods", label: "Show the mood buttons", type: "boolean", default: false },
      {
        key: "group_controls",
        label: "Controls for all lights",
        type: "select",
        options: [["buttons", "All on / all off"], ["toggle", "Switch"], ["slider", "Slider"], ["both", "Both"]],
        default: "buttons",
        when: isLayout("full"),
      },
      { key: "mood_chips", label: "Moods for all rooms as chips", type: "boolean", default: false, when: isLayout("full") },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Rooms", config: { type: OVERVIEW, entity: "light.all_rooms", layout: "full" } },
      { label: "Loxone's central block", config: { type: OVERVIEW, entity: "light.central", layout: "full" } },
      { label: "With moods", config: { type: OVERVIEW, entity: "light.all_rooms", layout: "full", show_moods: true } },
      { label: "With scenes", config: { type: OVERVIEW, entity: "light.all_rooms", layout: "full", show_moods: true, mood_source: "scenes" } },
      { label: "Group slider", config: { type: OVERVIEW, entity: "light.all_rooms", layout: "full", group_controls: "both", show_moods: true } },
      { label: "Mood chips", config: { type: OVERVIEW, entity: "light.all_rooms", layout: "full", mood_chips: true } },
      { label: "With sliders", config: { type: OVERVIEW, entity: "light.all_rooms", layout: "full", controls: "slider" } },
      { label: "Tile", config: { type: OVERVIEW, entity: "light.all_rooms", layout: "tile", show_moods: true } },
    ],
  },
  {
    id: "room",
    title: "Room Controller",
    text: "The intelligent room controller: temperature, operating and timer modes, and insights from history such as the time to target. The rooms warm up while you watch.",
    fields: [
      { key: "entity", label: "Room", type: "select", options: rooms("climate") },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "show_insights", label: "Show insights", type: "boolean", default: true, when: isLayout("full") },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      {
        label: "Full",
        config: { type: ROOM, entity: "climate.bathroom", layout: "full", heating_power: "sensor.bathroom_heating_power", heating_energy: "sensor.bathroom_heating_energy" },
      },
      { label: "Tile", config: { type: ROOM, entity: "climate.bathroom", layout: "tile" } },
      { label: "Row", config: { type: ROOM, entity: "climate.bathroom", layout: "row" } },
    ],
    situations: [
      { label: "Heating", run: (house, config) => { house.setRoomSituation(String(config.entity), "None"); house.setHeating(String(config.entity), true); } },
      { label: "At target", run: (house, config) => { house.setRoomSituation(String(config.entity), "None"); house.setHeating(String(config.entity), false); } },
      { label: "Window open", run: (house, config) => house.setRoomSituation(String(config.entity), "Window Open") },
      { label: "Locked by load management", run: (house, config) => house.setRoomSituation(String(config.entity), "Load shedding") },
    ],
  },
  {
    id: "loads",
    title: "Load Manager",
    text: "The power drawn against the limit, what is still available, and the state of every load.",
    fields: [
      layout(FULL, TILE, ROW),
      OPENS,
      { key: "title", label: "Title", type: "text", placeholder: "Default" },
      {
        key: "loads",
        label: "Loads as",
        type: "select",
        options: [["list", "List of all loads"], ["chips", "Chips, only active"]],
        default: "list",
        when: (config) => config.layout === "full" && config.show_loads !== false,
      },
      { key: "show_loads", label: "Show loads", type: "boolean", default: true, when: isLayout("full") },
      { key: "shorten_names", label: "Shorten load names", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: LOADS, device: LOAD_MANAGER_DEVICE, layout: "full" } },
      { label: "Chips", config: { type: LOADS, device: LOAD_MANAGER_DEVICE, layout: "full", loads: "chips" } },
      { label: "Tile", config: { type: LOADS, device: LOAD_MANAGER_DEVICE, layout: "tile" } },
      { label: "Row", config: { type: LOADS, device: LOAD_MANAGER_DEVICE, layout: "row" } },
    ],
    situations: [
      { label: "Normal", run: (house) => house.setLoadScenario("normal") },
      { label: "A load locked", run: (house) => house.setLoadScenario("locked") },
      { label: "Over the limit", run: (house) => house.setLoadScenario("exceeded") },
    ],
  },
  {
    id: "energy",
    title: "Energy Flow",
    text: "Grid, solar and battery to the home, and the home split into consumers and groups of them, from Loxone's Energy Flow Monitor, with the energy per day, week, month and year, or from power sensors of your choice.",
    fields: [
      layout(FULL, TILE, ROW),
      OPENS,
      { key: "title", label: "Title", type: "text", placeholder: "Default" },
      { key: "show_other", label: "Show the rest as Other", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Loxone's monitor", config: { type: FLOW, entity: "sensor.energy_flow", layout: "full" } },
      { label: "Own power sensors", config: { ...FLOW_FULL, layout: "full" } },
      { label: "Tile", config: { ...FLOW_FULL, layout: "tile" } },
      { label: "Row", config: { ...FLOW_FULL, layout: "row" } },
    ],
    situations: [
      { label: "Car not charging", run: (house) => house.setLoadScenario("normal") },
      { label: "Car charging", run: (house) => house.setLoadScenario("locked") },
    ],
  },
  {
    id: "media",
    title: "Media Player",
    text: "Cover, title and progress, with the volume and the playback buttons. The full layout adds the player's library: browse, search and choose the source. The kitchen's streamer has no volume of its own: there the buttons act on the amplifier.",
    fields: [
      {
        key: "entity",
        label: "Media player",
        type: "select",
        options: [
          ["media_player.living_room", "Living room speaker"],
          ["media_player.kitchen_streamer", "Kitchen streamer (no volume)"],
          ["media_player.bathroom", "Bathroom radio"],
          ["media_player.bedroom", "Bedroom speaker (off)"],
        ],
      },
      {
        key: "volume_entity",
        label: "Volume entity",
        type: "select",
        options: [
          ["", "The media player's own"],
          ["media_player.kitchen_amplifier", "Kitchen amplifier"],
          ["number.doorbell_volume", "Doorbell volume (a number)"],
        ],
        default: "",
      },
      layout(["wide", "Wide"], FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Wide", config: { type: MEDIA, entity: "media_player.living_room", layout: "wide" } },
      { label: "Full", config: { type: MEDIA, entity: "media_player.living_room", layout: "full" } },
      { label: "Volume on an amplifier", config: { type: MEDIA, entity: "media_player.kitchen_streamer", volume_entity: "media_player.kitchen_amplifier", layout: "wide" } },
      { label: "Tile", config: { type: MEDIA, entity: "media_player.living_room", layout: "tile" } },
      { label: "Row", config: { type: MEDIA, entity: "media_player.living_room", layout: "row" } },
    ],
  },
  {
    id: "blinds",
    title: "Blinds",
    text: "A blind, shutter, curtain, awning or window. Tap down or up for a step, or hold to move until you let go. Position, slats, shade and the sun automation show where the control has them.",
    fields: [
      {
        key: "entity",
        label: "Entity",
        type: "select",
        options: [
          ["cover.living_room_blinds", "Blinds with slats and sun automation"],
          ["cover.bedroom_shutter", "Roller blind"],
          ["cover.living_room_curtain", "Curtain"],
          ["cover.terrace_awning", "Awning"],
          ["cover.kitchen_window", "Window"],
        ],
      },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      {
        key: "extra_button",
        label: "Extra button",
        type: "select",
        options: [["shade", "Shade"], ["sun", "Sun automation"], ["stop", "Stop"], ["slats", "Slats: level / closed"], ["position", "Position (50 %)"], ["none", "None"]],
        default: "shade",
        when: isLayout("tile", "row"),
      },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: BLINDS, entity: "cover.living_room_blinds", layout: "full" } },
      { label: "Awning", config: { type: BLINDS, entity: "cover.terrace_awning", layout: "full" } },
      { label: "Window", config: { type: BLINDS, entity: "cover.kitchen_window", layout: "full" } },
      { label: "Tile", config: { type: BLINDS, entity: "cover.living_room_blinds", layout: "tile" } },
      { label: "Row", config: { type: BLINDS, entity: "cover.living_room_blinds", layout: "row" } },
    ],
    situations: [
      { label: "Locked", run: (house, config) => house.setBlind(String(config.entity), { locked: true, locked_reason: "Rain sensor" }) },
      { label: "Not locked", run: (house, config) => house.setBlind(String(config.entity), { locked: false, locked_reason: null }) },
    ],
  },
  {
    id: "blinds-overview",
    title: "Blinds Overview",
    text: "All the blinds together, as Loxone's central shading: down, up, sun automation and shade, with stop in its place while something moves. The chevron opens a blind inside the card.",
    fields: [
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Down and up on every row", type: "boolean", default: false, when: isLayout("full") },
      {
        key: "extra_button",
        label: "Extra button",
        type: "select",
        options: [["shade", "Shade"], ["sun", "Sun automation"], ["stop", "Stop"], ["none", "None"]],
        default: "shade",
        when: isLayout("tile", "row"),
      },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: BLINDS_OVERVIEW, entity: "cover.all_blinds", layout: "full" } },
      { label: "Down and up on every row", config: { type: BLINDS_OVERVIEW, entity: "cover.all_blinds", layout: "full", controls: true } },
      { label: "Tile", config: { type: BLINDS_OVERVIEW, entity: "cover.all_blinds", layout: "tile" } },
      { label: "Row", config: { type: BLINDS_OVERVIEW, entity: "cover.all_blinds", layout: "row", extra_button: "sun" } },
    ],
  },
  {
    id: "gate",
    title: "Gate",
    text: "A garage door or gate: how far it is open, with open, stop and close. A tap on the control card of a gate opens this card.",
    fields: [
      {
        key: "entity",
        label: "Entity",
        type: "select",
        options: [["cover.garage_door", "Garage door"], ["cover.driveway_gate", "Gate"], ["cover.barn_door", "Folding door"]],
      },
      NAME,
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true },
    ],
    examples: [
      { label: "Garage door", config: { type: GATE, entity: "cover.garage_door" } },
      { label: "Gate", config: { type: GATE, entity: "cover.driveway_gate" } },
      { label: "Folding door", config: { type: GATE, entity: "cover.barn_door" } },
    ],
    situations: [
      { label: "Closing blocked", run: (house, config) => house.setGate(String(config.entity), { prevent_close: true }) },
      { label: "Not blocked", run: (house, config) => house.setGate(String(config.entity), { prevent_close: false }) },
    ],
  },
  {
    id: "presence",
    title: "Presence",
    text: "Whether someone is in the room and since when. End presence, or keep it off until a time of your choice.",
    fields: [
      {
        key: "entity",
        label: "Entity",
        type: "select",
        options: [["binary_sensor.living_room_presence", "Living room"], ["binary_sensor.hallway_presence", "Hallway"]],
      },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Buttons to activate, deactivate and end", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: PRESENCE, entity: "binary_sensor.living_room_presence", layout: "full" } },
      { label: "No presence", config: { type: PRESENCE, entity: "binary_sensor.hallway_presence", layout: "full" } },
      { label: "Tile", config: { type: PRESENCE, entity: "binary_sensor.living_room_presence", layout: "tile" } },
      { label: "Row", config: { type: PRESENCE, entity: "binary_sensor.living_room_presence", layout: "row" } },
    ],
    situations: [
      { label: "Locked", run: (house, config) => house.setPresence(String(config.entity), { locked: true, locked_reason: "Alarm" }) },
      { label: "Not locked", run: (house, config) => house.setPresence(String(config.entity), { locked: false, locked_reason: null }) },
    ],
  },
  {
    id: "schedule",
    title: "Schedule",
    text: "What a schedule block does today. Start a timer, activate a period that waits for it, and open the periods as a calendar or a list to change them.",
    fields: [
      {
        key: "entity",
        label: "Entity",
        type: "select",
        options: [["sensor.water_heater", "Water heater"], ["sensor.garden_lights", "Garden lights"], ["sensor.pool_temperature", "Pool (with values)"]],
      },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Buttons for activation and the timer", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: SCHEDULE, entity: "sensor.water_heater", layout: "full" } },
      { label: "Activation required", config: { type: SCHEDULE, entity: "sensor.garden_lights", layout: "full" } },
      { label: "With values", config: { type: SCHEDULE, entity: "sensor.pool_temperature", layout: "full" } },
      { label: "Tile", config: { type: SCHEDULE, entity: "sensor.water_heater", layout: "tile" } },
      { label: "Row", config: { type: SCHEDULE, entity: "sensor.water_heater", layout: "row" } },
    ],
    situations: [
      { label: "Activation required", run: (house, config) => house.setWaiting(String(config.entity), true) },
      { label: "Not required", run: (house, config) => house.setWaiting(String(config.entity), false) },
    ],
  },
  {
    id: "alarm-clock",
    title: "Alarm clock",
    text: "The next alarm and all the others. Snooze or turn off the alarm while it rings, turn alarms on and off, and change their time and days.",
    fields: [
      { key: "entity", label: "Entity", type: "select", options: [["sensor.bedroom_alarm_clock","Alarm clock"]] },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Change the alarms and settings", type: "boolean", default: true, when: isLayout("full") },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: ALARM_CLOCK, entity: "sensor.bedroom_alarm_clock", layout: "full" } },
      { label: "Tile", config: { type: ALARM_CLOCK, entity: "sensor.bedroom_alarm_clock", layout: "tile" } },
      { label: "Row", config: { type: ALARM_CLOCK, entity: "sensor.bedroom_alarm_clock", layout: "row" } },
    ],
    situations: [
      { label: "Ringing", run: (house, config) => house.setBlock(String(config.entity), undefined, { ringing: true, snooze_until: null, current_entry: "Workday" }) },
      { label: "Snoozing", run: (house, config) => house.setBlock(String(config.entity), undefined, { ringing: true, snooze_until: new Date(Date.now() + 480_000).toISOString(), current_entry: "Workday" }) },
      { label: "Quiet", run: (house, config) => house.setBlock(String(config.entity), undefined, { ringing: false, snooze_until: null, current_entry: null }) },
    ],
  },
  {
    id: "alarm",
    title: "Burglar alarm",
    text: "Armed or not, with or without motion detection. Arming has the delay that is set in Loxone. An alarm that is secured in Loxone asks for the password; in the demo any will do.",
    fields: [
      { key: "entity", label: "Entity", type: "select", options: [["alarm_control_panel.house","Burglar alarm"],["alarm_control_panel.workshop","With a password"]] },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Buttons to arm and disarm", type: "boolean", default: true, when: isLayout("full") },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: ALARM, entity: "alarm_control_panel.house", layout: "full" } },
      { label: "With a password", config: { type: ALARM, entity: "alarm_control_panel.workshop", layout: "full" } },
      { label: "Tile", config: { type: ALARM, entity: "alarm_control_panel.house", layout: "tile" } },
      { label: "Row", config: { type: ALARM, entity: "alarm_control_panel.house", layout: "row" } },
    ],
    situations: [
      { label: "Alarm", run: (house, config) => house.setBlock(String(config.entity), "triggered", { level: 2, next_level_at: Math.floor(Date.now() / 1000) + 90 }) },
      { label: "Disarmed", run: (house, config) => house.setBlock(String(config.entity), "disarmed", { level: 0, next_level_at: 0, armed_at: 0 }) },
    ],
  },
  {
    id: "smoke-alarm",
    title: "Fire and water alarm",
    text: "Whether there is an alarm, how serious it is and what set it off.",
    fields: [
      { key: "entity", label: "Entity", type: "select", options: [["binary_sensor.fire_alarm","Fire and water alarm"]] },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: SMOKE, entity: "binary_sensor.fire_alarm", layout: "full" } },
      { label: "Tile", config: { type: SMOKE, entity: "binary_sensor.fire_alarm", layout: "tile" } },
      { label: "Row", config: { type: SMOKE, entity: "binary_sensor.fire_alarm", layout: "row" } },
    ],
    situations: [
      { label: "Smoke, pre-alarm", run: (house, config) => house.setBlock(String(config.entity), "on", { alarm_level: "pre_alarm", alarm_causes: ["smoke"] }) },
      { label: "Water, main alarm", run: (house, config) => house.setBlock(String(config.entity), "on", { alarm_level: "main_alarm", alarm_causes: ["water"] }) },
      { label: "No alarm", run: (house, config) => house.setBlock(String(config.entity), "off", { alarm_level: "none", alarm_causes: [] }) },
    ],
  },
  {
    id: "ventilation",
    title: "Ventilation",
    text: "Mode and intensity of a ventilation block, with its humidity, air quality, outdoor temperature and presence.",
    fields: [
      { key: "entity", label: "Entity", type: "select", options: [["fan.ventilation","Ventilation"]] },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Buttons for mode and intensity", type: "boolean", default: true, when: isLayout("full") },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: VENTILATION, entity: "fan.ventilation", layout: "full" } },
      { label: "Tile", config: { type: VENTILATION, entity: "fan.ventilation", layout: "tile" } },
      { label: "Row", config: { type: VENTILATION, entity: "fan.ventilation", layout: "row" } },
    ],
  },
  {
    id: "wallbox",
    title: "Wallbox",
    text: "Whether the car charges, with the charging mode and the limit of the manual mode.",
    fields: [
      { key: "entity", label: "Entity", type: "select", options: [["switch.wallbox_allowed","Wallbox"]] },
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Buttons for charging, mode and limit", type: "boolean", default: true, when: isLayout("full") },
      { key: "power", label: "Power sensor", type: "select", options: [["sensor.wallbox_power", "Wallbox power"]] },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: WALLBOX, entity: "switch.wallbox_allowed", power: "sensor.wallbox_power", layout: "full" } },
      { label: "Tile", config: { type: WALLBOX, entity: "switch.wallbox_allowed", power: "sensor.wallbox_power", layout: "tile" } },
      { label: "Row", config: { type: WALLBOX, entity: "switch.wallbox_allowed", power: "sensor.wallbox_power", layout: "row" } },
    ],
    situations: [
      { label: "No vehicle", run: (house) => { house.setBlock("binary_sensor.wallbox_connected", "off"); house.setBlock("binary_sensor.wallbox_charging", "off"); house.setBlock("sensor.wallbox_power", "0.0"); } },
      { label: "Charging", run: (house) => { house.setBlock("binary_sensor.wallbox_connected", "on"); house.setBlock("binary_sensor.wallbox_charging", "on"); house.setBlock("sensor.wallbox_power", "5.8"); } },
    ],
  },
  {
    id: "windows",
    title: "Windows and doors",
    text: "What is open, tilted or unlocked, and the rest under it, from the window and door monitor of Loxone.",
    fields: [
      layout(FULL, TILE, ROW),
      NAME,
      { key: "show_closed", label: "Show the closed ones too", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: WINDOWS, layout: "full" } },
      { label: "Tile", config: { type: WINDOWS, layout: "tile" } },
      { label: "Row", config: { type: WINDOWS, layout: "row" } },
    ],
    situations: [
      { label: "All closed", run: (house) => { for (const id of ["kitchen", "terrace", "garage"]) house.setBlock(`binary_sensor.contact_${id}`, "off", { position: id === "garage" ? "locked" : "closed" }); } },
      { label: "Some open", run: (house) => { house.setBlock("binary_sensor.contact_terrace", "on", { position: "open" }); house.setBlock("binary_sensor.contact_garage", "off", { position: "unlocked" }); } },
    ],
  },
  {
    id: "hvac",
    title: "HVAC Controller",
    text: "Heating and cooling for the whole house: what the rooms ask for, what the outdoor temperature allows, and the operating mode. The limits, the rooms and the modes have pages of their own.",
    fields: [
      layout(FULL, TILE, ROW),
      OPENS,
      NAME,
      { key: "controls", label: "Can be operated", type: "boolean", default: true, when: isLayout("full") },
      { key: "rooms", label: "The rooms, on a page of their own", type: "boolean", default: true, when: isLayout("full") },
      { key: "activity_log", label: "Show the activity log", type: "boolean", default: true, when: isLayout("full") },
    ],
    examples: [
      { label: "Full", config: { type: HVAC, entity: "sensor.hvac", layout: "full" } },
      { label: "Tile", config: { type: HVAC, entity: "sensor.hvac", layout: "tile" } },
      { label: "Row", config: { type: HVAC, entity: "sensor.hvac", layout: "row" } },
    ],
    situations: [
      { label: "Winter", run: (house) => house.setHvac({ outdoor_temperature: 1.4 }) },
      { label: "Too warm to heat", run: (house) => house.setHvac({ outdoor_temperature: 19.5 }) },
      { label: "Timer mode", run: (house) => house.setHvac({ mode_timer_until: new Date(Date.now() + 7_200_000).toISOString() }) },
      { label: "No timer", run: (house) => house.setHvac({ mode_timer_until: null }) },
      { label: "Fan and emergency heating", run: (house) => house.setHvac({ fan: true, fan_timer_until: new Date(Date.now() + 3_600_000).toISOString(), emergency_heating: true, emergency_heating_timer_until: "unlimited" }) },
      { label: "Service mode", run: (house) => house.setHvac({ service_mode: "standby" }) },
      { label: "All automatic", run: (house) => house.setHvac({ fan: false, fan_timer_until: null, emergency_heating: false, emergency_heating_timer_until: null, service_mode: "off" }) },
    ],
  },
];

/** The house at the top of the page: three sections of a dashboard. */
export const HOUSE: Config[][] = [
  [
    { type: OVERVIEW, entity: "light.all_rooms", layout: "full", show_moods: true },
    { type: LIGHT, entity: "light.living_room", layout: "row", controls: "slider" },
    { type: BLINDS_OVERVIEW, entity: "cover.all_blinds", layout: "full" },
  ],
  [
    { type: ROOM, entity: "climate.bathroom", layout: "full", heating_power: "sensor.bathroom_heating_power" },
    { type: MEDIA, entity: "media_player.living_room", layout: "wide" },
  ],
  [
    { type: CONTROL, entity: "cover.garage_door", layout: "tile" },
    { type: CONTROL, entity: "select.house_mode", layout: "tile", icon: "mdi:home", color: "green" },
    { type: CONTROL, entity: "switch.ventilation", layout: "tile", color: "purple", dropdown_entity: "select.fan_speed", dropdown_icon: "mdi:fan" },
    { type: LOADS, device: LOAD_MANAGER_DEVICE, layout: "tile" },
    { type: ROOM, entity: "climate.bedroom", layout: "tile" },
    { type: LIGHT, entity: "light.kitchen", layout: "tile", controls: "both" },
    { type: CONTROL, entity: "sensor.water_meter", layout: "row", color: "blue", state_content: ["state", "total"] },
    { type: CONTROL, entity: "switch.coffee_machine", layout: "row", color: "orange" },
    { type: BLINDS, entity: "cover.living_room_blinds", layout: "row" },
    { type: PRESENCE, entity: "binary_sensor.living_room_presence", layout: "row" },
    { type: SCHEDULE, entity: "sensor.water_heater", layout: "row" },
    { type: GATE, entity: "cover.driveway_gate" },
  ],
];
