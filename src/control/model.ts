/** Logic of the general-purpose control card; no Lit. */

import { activeScene, sceneNames } from "../light-controller/scenes";
import type { HassEntityState, HomeAssistant } from "../types";

export type ControlKind = "toggle" | "push" | "slider" | "up_down" | "plus_minus" | "select";

/** In the order the card shows them. */
export const CONTROL_KINDS: ControlKind[] = ["slider", "plus_minus", "up_down", "push", "toggle", "select"];

export interface ServiceCall {
  domain: string;
  service: string;
  data: Record<string, unknown>;
}

/** A number a slider or − / + can set. */
export interface ValueSpec {
  value: number | null;
  min: number;
  max: number;
  step: number;
  unit: string;
  set: (value: number) => ServiceCall;
}

/** A choice a dropdown or − / + can set. */
export interface SelectSpec {
  options: string[];
  selected: string | null;
  /** The attribute holding the choice, for translated labels; none = the state. */
  attribute?: string;
  /** Own labels, by option. */
  labels?: Map<string, string>;
  set: (option: string) => ServiceCall;
}

const SWITCHABLE = new Set([
  "switch",
  "input_boolean",
  "light",
  "fan",
  "siren",
  "humidifier",
  "automation",
  "media_player",
  "climate",
  "water_heater",
  "remote",
  "group",
  "lock",
  "cover",
  "valve",
]);
const INACTIVE = new Set([
  "off",
  "unavailable",
  "unknown",
  "closed",
  "idle",
  "standby",
  "locked",
  "disarmed",
  "not_home",
  "docked",
  "paused",
  "none",
  "",
]);
/** Domains whose state is a value or a time rather than on or off. */
const VALUE_DOMAINS = new Set([
  "sensor",
  "number",
  "input_number",
  "select",
  "input_select",
  "counter",
  "text",
  "input_text",
  "button",
  "input_button",
  "scene",
  "event",
  "image",
  "date",
  "time",
  "datetime",
  "input_datetime",
  "weather",
  "todo",
]);

export const domainOf = (entityId: string): string => entityId.split(".")[0];

const call = (domain: string, service: string, entityId: string, data: Record<string, unknown> = {}): ServiceCall => ({
  domain,
  service,
  data: { entity_id: entityId, ...data },
});

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

const supports = (stateObj: HassEntityState, feature: number): boolean =>
  (Number(stateObj.attributes.supported_features ?? 0) & feature) !== 0;

export function isAvailable(stateObj: HassEntityState): boolean {
  if (stateObj.state === "unavailable") return false;
  // A button that was never pressed, a scene never used: still usable.
  return stateObj.state !== "unknown" || VALUE_DOMAINS.has(domainOf(stateObj.entity_id));
}

/** Whether the entity has an on and off at all (a sensor has not). */
export function hasActiveState(stateObj: HassEntityState): boolean {
  return !VALUE_DOMAINS.has(domainOf(stateObj.entity_id));
}

export function isActive(stateObj: HassEntityState, activeStates?: string[]): boolean {
  if (activeStates?.length) return activeStates.includes(stateObj.state);
  return hasActiveState(stateObj) && !INACTIVE.has(stateObj.state);
}

export function valueSpec(stateObj: HassEntityState): ValueSpec | null {
  const { entity_id: id, attributes: a, state } = stateObj;
  const domain = domainOf(id);
  const percent = (value: number | null, service: string, key: string, step = 1): ValueSpec => ({
    value,
    min: 0,
    max: 100,
    step,
    unit: "%",
    set: (v) => call(domain, service, id, { [key]: v }),
  });
  switch (domain) {
    case "number":
    case "input_number":
    case "counter": {
      const open = domain === "counter";
      return {
        value: num(state),
        min: num(a.min ?? a.minimum) ?? (open ? -Infinity : 0),
        max: num(a.max ?? a.maximum) ?? (open ? Infinity : 100),
        step: num(a.step) || 1,
        unit: String(a.unit_of_measurement ?? ""),
        set: (v) => call(domain, "set_value", id, { value: v }),
      };
    }
    case "light": {
      if (!strings(a.supported_color_modes).some((mode) => mode !== "onoff" && mode !== "unknown")) return null;
      const brightness = num(a.brightness);
      const value = state !== "on" ? 0 : brightness === null ? 100 : Math.max(1, Math.round((brightness / 255) * 100));
      return {
        ...percent(value, "turn_on", "brightness_pct"),
        set: (v) => (v > 0 ? call("light", "turn_on", id, { brightness_pct: v }) : call("light", "turn_off", id)),
      };
    }
    case "cover":
      return supports(stateObj, 4) ? percent(num(a.current_position), "set_cover_position", "position") : null;
    case "valve":
      return supports(stateObj, 4) ? percent(num(a.current_position), "set_valve_position", "position") : null;
    case "fan":
      return supports(stateObj, 1)
        ? percent(state === "off" ? 0 : num(a.percentage), "set_percentage", "percentage", num(a.percentage_step) || 1)
        : null;
    case "media_player": {
      if (!supports(stateObj, 4)) return null;
      const volume = num(a.volume_level);
      return {
        ...percent(volume === null ? null : Math.round(volume * 100), "volume_set", "volume_level"),
        set: (v) => call("media_player", "volume_set", id, { volume_level: v / 100 }),
      };
    }
    case "humidifier":
      return {
        ...percent(num(a.humidity), "set_humidity", "humidity"),
        min: num(a.min_humidity) ?? 0,
        max: num(a.max_humidity) ?? 100,
      };
    case "climate":
    case "water_heater":
      return num(a.temperature) === null
        ? null
        : {
            value: num(a.temperature),
            min: num(a.min_temp) ?? 5,
            max: num(a.max_temp) ?? 35,
            step: num(a.target_temp_step) || 0.5,
            unit: "°",
            set: (v) => call(domain, "set_temperature", id, { temperature: v }),
          };
    default:
      return null;
  }
}

/** Per domain, what can be chosen: the list, the attribute with the choice (none = the state), the service and its key. */
const CHOICES: Record<string, Array<{ list: string; attribute?: string; service: string }>> = {
  select: [{ list: "options", service: "select_option" }],
  input_select: [{ list: "options", service: "select_option" }],
  light: [{ list: "effect_list", attribute: "effect", service: "turn_on" }],
  climate: [
    { list: "hvac_modes", service: "set_hvac_mode" },
    { list: "preset_modes", attribute: "preset_mode", service: "set_preset_mode" },
    { list: "fan_modes", attribute: "fan_mode", service: "set_fan_mode" },
    { list: "swing_modes", attribute: "swing_mode", service: "set_swing_mode" },
  ],
  fan: [{ list: "preset_modes", attribute: "preset_mode", service: "set_preset_mode" }],
  humidifier: [{ list: "available_modes", attribute: "mode", service: "set_mode" }],
  media_player: [
    { list: "source_list", attribute: "source", service: "select_source" },
    { list: "sound_mode_list", attribute: "sound_mode", service: "select_sound_mode" },
  ],
  water_heater: [{ list: "operation_list", attribute: "operation_mode", service: "set_operation_mode" }],
};
/** The service's key where it is not the attribute's name. */
const STATE_KEYS: Record<string, string> = { select: "option", input_select: "option", climate: "hvac_mode" };

/** A fan with a few speeds, as a list: "0" is off. */
function fanSpeeds(stateObj: HassEntityState): SelectSpec | null {
  const { entity_id: id, attributes: a, state } = stateObj;
  const step = num(a.percentage_step);
  if (domainOf(id) !== "fan" || !supports(stateObj, 1) || !step || step < 10) return null;
  const options = ["0"];
  for (let n = 1; n <= Math.round(100 / step); n++) options.push(String(Math.round(n * step)));
  const now = state === "off" ? 0 : num(a.percentage);
  return {
    options,
    selected: now === null ? null : String(now),
    attribute: "percentage",
    set: (option) => call("fan", "set_percentage", id, { percentage: Number(option) }),
  };
}

/** What can be chosen on the entity: "state" or attribute names. */
export function selectAttributes(stateObj: HassEntityState): string[] {
  const list = (CHOICES[domainOf(stateObj.entity_id)] ?? [])
    .filter((choice) => strings(stateObj.attributes[choice.list]).length)
    .map((choice) => choice.attribute ?? "state");
  return fanSpeeds(stateObj) ? [...list, "percentage"] : list;
}

/** The choice of the entity, or of one of its attributes. */
export function selectSpec(stateObj: HassEntityState, attribute = selectAttributes(stateObj)[0]): SelectSpec | null {
  const { entity_id: id, attributes: a, state } = stateObj;
  const domain = domainOf(id);
  if (attribute === "percentage") return fanSpeeds(stateObj);
  const choice = (CHOICES[domain] ?? []).find((item) => (item.attribute ?? "state") === attribute);
  const options = choice ? strings(a[choice.list]) : [];
  if (!choice || !options.length) return null;
  const selected = choice.attribute ? a[choice.attribute] : state;
  const key = choice.attribute ?? STATE_KEYS[domain];
  return {
    options,
    selected: typeof selected === "string" ? selected : null,
    attribute: choice.attribute,
    set: (option) => call(domain, choice.service, id, { [key]: option }),
  };
}

/** Scenes to choose from; the active one is only known for a light. */
export function sceneSpec(hass: HomeAssistant, scenes: string[], stateObj: HassEntityState | undefined): SelectSpec | null {
  const ids = scenes.filter((id) => hass.states[id]);
  if (!ids.length) return null;
  const light = stateObj && domainOf(stateObj.entity_id) === "light" && stateObj.state === "on" ? stateObj : undefined;
  return {
    options: ids,
    selected: light ? activeScene(hass, ids, light) : null,
    attribute: "scene",
    labels: new Map([...sceneNames(hass, ids)].map(([name, id]) => [id, name])),
    set: (id) => call("scene", "turn_on", id),
  };
}

/** Switch on or off. Null for entities without on and off. */
export function toggleCall(stateObj: HassEntityState): ServiceCall | null {
  const id = stateObj.entity_id;
  const domain = domainOf(id);
  if (!SWITCHABLE.has(domain)) return null;
  switch (domain) {
    case "lock":
      return call("lock", stateObj.state === "locked" ? "unlock" : "lock", id);
    case "cover":
      return call("cover", stateObj.state === "closed" ? "open_cover" : "close_cover", id);
    case "valve":
      return call("valve", stateObj.state === "closed" ? "open_valve" : "close_valve", id);
    case "group":
      return call("homeassistant", "toggle", id);
    default:
      // The opposite of what the switch on the card shows.
      return call(domain, isActive(stateObj) ? "turn_off" : "turn_on", id);
  }
}

/** One press: press, run or trigger what can be, else switch. */
export function pressCall(stateObj: HassEntityState): ServiceCall | null {
  const id = stateObj.entity_id;
  const domain = domainOf(id);
  switch (domain) {
    case "button":
    case "input_button":
      return call(domain, "press", id);
    case "scene":
    case "script":
      return call(domain, "turn_on", id);
    case "automation":
      return call("automation", "trigger", id);
    default:
      return toggleCall(stateObj);
  }
}

/** Up / down, as Loxone's shading: while it moves, either button stops it. */
export function moveCall(stateObj: HassEntityState, direction: "up" | "down"): ServiceCall | null {
  const domain = domainOf(stateObj.entity_id);
  if (domain !== "cover" && domain !== "valve") return null;
  const moving = stateObj.state === "opening" || stateObj.state === "closing";
  const verb = moving && supports(stateObj, 8) ? "stop" : direction === "up" ? "open" : "close";
  return call(domain, `${verb}_${domain}`, stateObj.entity_id);
}

/** The value after one − or +, within the limits. */
export function stepValue(spec: ValueSpec, from: number | null, direction: 1 | -1): number {
  const base = from ?? (Number.isFinite(spec.min) ? spec.min : 0);
  // Percentages move in tens, like a dimmer; a coarser step of its own wins.
  const step = spec.unit === "%" && spec.step < 10 && spec.max - spec.min >= 100 ? 10 : spec.step;
  const next = Math.min(spec.max, Math.max(spec.min, base + direction * step));
  return Number(next.toFixed(6));
}

/** The option after one − or +; stops at the ends. */
export function stepOption(spec: SelectSpec, from: string | null, direction: 1 | -1): string {
  const index = from === null ? -1 : spec.options.indexOf(from);
  if (index < 0) return spec.options[0];
  return spec.options[Math.min(spec.options.length - 1, Math.max(0, index + direction))];
}

/** The controls that make sense for the entity. */
export function supportedControls(stateObj: HassEntityState): ControlKind[] {
  const domain = domainOf(stateObj.entity_id);
  const value = valueSpec(stateObj);
  const select = selectSpec(stateObj);
  return CONTROL_KINDS.filter((kind) => {
    switch (kind) {
      case "slider":
        return value !== null && Number.isFinite(value.max - value.min);
      case "plus_minus":
        return value !== null || select !== null;
      case "up_down":
        return domain === "cover" || domain === "valve";
      case "select":
        return select !== null;
      case "push":
        return pressCall(stateObj) !== null;
      case "toggle":
        return toggleCall(stateObj) !== null;
    }
  });
}

/** What the Loxone app would show. Locks and alarms get nothing unasked. */
export function defaultControls(stateObj: HassEntityState): ControlKind[] {
  switch (domainOf(stateObj.entity_id)) {
    case "switch":
    case "input_boolean":
    case "light":
    case "siren":
    case "humidifier":
    case "media_player":
    case "automation":
    case "group":
      return ["toggle"];
    case "fan":
      return valueSpec(stateObj) ? ["plus_minus"] : ["toggle"];
    case "cover":
    case "valve":
      return ["up_down"];
    case "button":
    case "input_button":
    case "scene":
    case "script":
      return ["push"];
    case "number":
    case "input_number":
    case "counter":
    case "select":
    case "input_select":
      return ["plus_minus"];
    case "climate":
    case "water_heater":
      return valueSpec(stateObj) ? ["plus_minus"] : [];
    default:
      return [];
  }
}

/** The configured controls the entity supports, in the card's fixed order. */
export function resolveControls(stateObj: HassEntityState | undefined, wanted?: ControlKind[]): ControlKind[] {
  if (!stateObj) return [];
  const list = wanted ?? defaultControls(stateObj);
  return supportedControls(stateObj).filter((kind) => list.includes(kind));
}

/** Loxone shows a plain switch or push button by its name only. */
export function defaultShowStatus(stateObj: HassEntityState | undefined, controls: ControlKind[]): boolean {
  if (!stateObj) return false;
  const domain = domainOf(stateObj.entity_id);
  if (["button", "input_button", "scene", "script"].includes(domain)) return false;
  const plainSwitch = ["switch", "input_boolean", "group", "automation"].includes(domain);
  return !(plainSwitch && controls.length === 1 && controls[0] === "toggle");
}

/** A theme colour name ("red", "deep-purple") or any CSS colour. */
export function cssColor(color: string | undefined): string | undefined {
  const value = color?.trim();
  if (!value || value === "state" || value === "none") return undefined;
  // Nothing that could leave the custom property it is put in.
  if (/[;{}<>]/.test(value)) return undefined;
  return /^[a-z-]+$/.test(value) ? `var(--${value}-color, ${value})` : value;
}

export const isTemplate = (value: unknown): value is string =>
  typeof value === "string" && (value.includes("{{") || value.includes("{%"));

export function formatState(hass: HomeAssistant, stateObj: HassEntityState, state?: string): string {
  if (hass.formatEntityState) return hass.formatEntityState(stateObj, state);
  const unit = stateObj.attributes.unit_of_measurement;
  return `${state ?? stateObj.state}${unit ? ` ${unit}` : ""}`;
}

/** The status text: the state, or the chosen contents joined as Loxone does. */
export function statusText(
  hass: HomeAssistant,
  stateObj: HassEntityState,
  content: string | string[] | undefined,
  relative: (iso: string) => string,
): string {
  const parts = content === undefined ? [] : Array.isArray(content) ? content : [content];
  const timeState = ["button", "input_button", "scene", "event"].includes(domainOf(stateObj.entity_id));
  return (parts.length ? parts : ["state"])
    .map((part) => {
      switch (part) {
        case "state":
          if (timeState && !Number.isNaN(Date.parse(stateObj.state))) return relative(stateObj.state);
          return formatState(hass, stateObj);
        case "last_changed":
        case "last-changed":
          return relative(stateObj.last_changed);
        case "last_updated":
        case "last-updated":
          return relative(stateObj.last_updated);
        default: {
          const value = stateObj.attributes[part];
          if (value === undefined || value === null) return "";
          return hass.formatEntityAttributeValue?.(stateObj, part) ?? String(value);
        }
      }
    })
    .filter(Boolean)
    .join(" • ");
}

/** "5 minutes ago" in the user's language. */
export function relativeTime(iso: string, language: string, now = Date.now()): string {
  const seconds = (Date.parse(iso) - now) / 1000;
  if (!Number.isFinite(seconds)) return "";
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return format.format(Math.round(seconds), "second");
  if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return format.format(Math.round(seconds / 3600), "hour");
  return format.format(Math.round(seconds / 86400), "day");
}
