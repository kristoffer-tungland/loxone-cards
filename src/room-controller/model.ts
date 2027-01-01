/**
 * View model and analysis for a Loxone Intelligent Room Controller (PyLoxone
 * `IRoomControllerV2`: a `climate` entity plus, on the same device, an
 * override-reason sensor, comfort temperature sensors and a comfort override
 * switch).
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { HassEntityState, HomeAssistant } from "../types";
import { readSchedule, type Schedule } from "./schedule";
import { LIMIT_KEYS, modeRange, stepStored, storedValues, temperatureRows, type StoredValues, type TemperatureKey } from "./temperatures";

export const ROOM_CONTROLLER_MODEL = "RoomControllerV2";

/** Override reasons as PyLoxone names them (sensor.py, OVERRIDE_REASONS) after 0.18.0. */
export const OVERRIDE_REASON = {
  none: "none",
  presence: "presence",
  window: "window_open",
  comfort: "comfort_override",
  eco: "eco_override",
  ecoPlus: "eco_plus_override",
  heatUp: "prepare_heat_up",
  coolDown: "prepare_cool_down",
  source: "overridden_by_source",
  manual: "manual",
  pause: "pause_timer",
  loadShedding: "load_shedding",
  locked: "locked",
  coolingForbidden: "cooling_forbidden",
  heatingForbidden: "heating_forbidden",
  noCooling: "no_cooling_available",
  noHeating: "no_heating_available",
  lowRequest: "low_request",
  otherMode: "different_mode",
  offline: "device_offline",
  otherThanCentral: "different_mode_than_central",
  airInactive: "air_device_inactive",
  acCentral: "mode_differs_from_ac_central",
  acUnit: "mode_differs_from_ac_unit",
  tooWarm: "heating_outdoor_temperature_limit",
  tooCold: "cooling_outdoor_temperature_limit",
  heatingDisabled: "heating_mode_disabled",
  coolingDisabled: "cooling_mode_disabled",
  acSilent: "ac_silent_mode",
} as const;

/** The same up to PyLoxone 0.18.0, which has English texts as states. */
const OLD_REASONS: Record<string, string> = {
  None: OVERRIDE_REASON.none,
  Presence: OVERRIDE_REASON.presence,
  "Window Open": OVERRIDE_REASON.window,
  "Comfort Override": OVERRIDE_REASON.comfort,
  "Eco Override": OVERRIDE_REASON.eco,
  "Eco+ Override": OVERRIDE_REASON.ecoPlus,
  "Prepare State Heat Up": OVERRIDE_REASON.heatUp,
  "Prepare State Cool Down": OVERRIDE_REASON.coolDown,
  "Overridden by source": OVERRIDE_REASON.source,
  Manual: OVERRIDE_REASON.manual,
  "Pause timer": OVERRIDE_REASON.pause,
  "Load shedding": OVERRIDE_REASON.loadShedding,
  Locked: OVERRIDE_REASON.locked,
  "Cooling Forbidden": OVERRIDE_REASON.coolingForbidden,
  "Heating Forbidden": OVERRIDE_REASON.heatingForbidden,
  "No Cooling Available": OVERRIDE_REASON.noCooling,
  "No Heating Available": OVERRIDE_REASON.noHeating,
  "Low request": OVERRIDE_REASON.lowRequest,
  "Different mode": OVERRIDE_REASON.otherMode,
  "Device offline": OVERRIDE_REASON.offline,
  "Different mode than central": OVERRIDE_REASON.otherThanCentral,
  "Air device inactive": OVERRIDE_REASON.airInactive,
  "Mode differs from AC central": OVERRIDE_REASON.acCentral,
  "Mode differs from AC unit": OVERRIDE_REASON.acUnit,
  "Heating blocked by outdoor temperature limit": OVERRIDE_REASON.tooWarm,
  "Cooling blocked by outdoor temperature limit": OVERRIDE_REASON.tooCold,
  "Heating mode disabled": OVERRIDE_REASON.heatingDisabled,
  "Cooling mode disabled": OVERRIDE_REASON.coolingDisabled,
  "AC silent mode": OVERRIDE_REASON.acSilent,
};

/** The reason of either version by its new name; a number without a name as "Unknown (29)". */
export const overrideReason = (state: string): string =>
  Object.hasOwn(OLD_REASONS, state) ? OLD_REASONS[state] : state.replace(/^unknown_(\d+)$/, "Unknown ($1)");

/**
 * The reasons that take the room off its schedule. The others, such as "No
 * Heating Available", only say what holds heating or cooling back.
 */
const OFF_SCHEDULE: ReadonlySet<string> = new Set([
  OVERRIDE_REASON.window,
  OVERRIDE_REASON.comfort,
  OVERRIDE_REASON.eco,
  OVERRIDE_REASON.ecoPlus,
  OVERRIDE_REASON.source,
  OVERRIDE_REASON.manual,
  OVERRIDE_REASON.pause,
  OVERRIDE_REASON.loadShedding,
  OVERRIDE_REASON.locked,
]);

/** The names of PyLoxone's action `set_operating_mode`. */
export type OperatingMode = "auto" | "cooling" | "heating" | "off";

export interface RoomSiblings {
  overrideReason?: string;
  comfortTemperature?: string;
  comfortTemperatureCool?: string;
  comfortOverride?: string;
}

export interface RoomView {
  entityId: string;
  name: string;
  available: boolean;
  current: number | null;
  /** The setpoint, or with two limits the one that counts now (`limits.side`). */
  target: number | null;
  /** Two limits in place of one setpoint: heating below `min`, cooling above `max`. */
  limits: Limits | null;
  humidity: number | null;
  co2: number | null;
  hvacMode: string | null;
  hvacAction: string | null;
  presetMode: string | null;
  presetModes: string[];
  hvacModes: string[];
  minTemp: number;
  maxTemp: number;
  step: number;
  overridden: boolean;
  overrideReason: string | null;
  comfortTemperature: number | null;
  windowOpen: boolean;
  loadShedding: boolean;
  demand: number | null;
  /** Heating or cooling as the Loxone app shows it (see `activity`). */
  activity: "heating" | "cooling" | "idle" | "off";
  siblings: RoomSiblings;
  /** End of the running override in ms since the epoch, when it has one. */
  until: number | null;
  /** The running mode, whatever the Miniserver calls it; null when PyLoxone does not say. */
  runningMode: RunningMode | null;
  /** Operating mode follows the schedule (0-2); manual modes (3-5) and off do not. */
  automatic: boolean;
  /** What the room may do at all: heat and cool, one of them, or nothing. */
  operatingMode: OperatingMode | null;
  /** Nothing overrides the schedule. */
  onSchedule: boolean;
  /** A manual operating mode: a fixed setpoint without an end. */
  manual: boolean;
  /** The schedule, when PyLoxone reports it. */
  schedule: Schedule | null;
}

export type LimitSide = "min" | "max";
export interface Limits {
  min: number | null;
  max: number | null;
  side: LimitSide;
}

/**
 * The limits of a controller that heats and cools, while a mode runs. PyLoxone
 * then reports no `temperature` but `target_temp_low` and `target_temp_high`,
 * and neither when the controller has a single comfort temperature: the lower
 * limit then comes from the stored temperatures.
 */
export function reportedLimits(a: Record<string, unknown>): { min: number | null; max: number | null } | null {
  if (num(a.temperature) !== null) return null;
  const min = num(a.target_temp_low);
  const max = num(a.target_temp_high);
  if (min !== null || max !== null) return { min, max };
  const mode = runningMode(num(a.active_mode));
  if (mode === null || mode === "fixed") return null;
  const range = modeRange(mode, temperatureRows(storedValues(a)));
  if (mode === "comfort") range.max = null;
  return range.min === null && range.max === null ? null : range;
}

/** The limit the room is at: what the controller works on, else the nearer one. */
export function limitSide(current: number | null, min: number | null, max: number | null, action: unknown): LimitSide {
  if (min === null || max === null) return max === null ? "min" : "max";
  if (action === "heating" || action === "cooling") return action === "cooling" ? "max" : "min";
  return current !== null && max - current < current - min ? "max" : "min";
}

/**
 * The stored temperature behind a limit, one step warmer or colder. Null when
 * it cannot move: the end of its range, or the other limit.
 */
export function stepLimit(
  view: Pick<RoomView, "limits" | "target" | "runningMode" | "minTemp" | "maxTemp" | "step">,
  values: StoredValues,
  direction: 1 | -1,
): { key: TemperatureKey; value: number } | null {
  const { limits, runningMode: mode, target } = view;
  if (!limits || target === null || mode === null || mode === "fixed") return null;
  if (!staysApart(limits, target + direction * view.step)) return null;
  const key = LIMIT_KEYS[mode][limits.side];
  const value = stepStored(key, values, direction, view);
  return value === null || value === values[key] ? null : { key, value };
}

/** The limits may not cross. */
export function staysApart(limits: Limits, value: number): boolean {
  return limits.side === "min" ? limits.max === null || value < limits.max : limits.min === null || value > limits.min;
}

/** The modes PyLoxone's `set_temperature_mode` can start until a given time. */
export const TIMED_MODES = ["comfort", "eco", "building_protection"] as const;
export type TimedMode = (typeof TIMED_MODES)[number];
export type RunningMode = TimedMode | "fixed";

/**
 * The mode behind the climate entity's `active_mode`. The numbers are the same
 * on every Miniserver, unlike the names. A fixed setpoint carries its
 * temperature in the number.
 */
export function runningMode(active: number | null): RunningMode | null {
  if (active === null) return null;
  if (active >= 256 || active === 3 || active === 14 || active === 112) return "fixed";
  return ({ 0: "eco", 1: "comfort", 2: "building_protection" } as const)[active as 0 | 1 | 2] ?? null;
}

/** Loxone's operating modes: 0-2 follow the schedule, 3-5 are the same without it, -1 is off. */
export function operatingMode(value: number | null): OperatingMode | null {
  if (value === null) return null;
  return value < 0 ? "off" : ((["auto", "heating", "cooling"] as const)[value % 3] ?? null);
}

/** The choices of the operating mode, in the app's order. */
export function operatingModes(view: Pick<RoomView, "hvacModes" | "operatingMode">): OperatingMode[] {
  const offered: Record<OperatingMode, boolean> = {
    // With only one of the two, auto is no choice of its own.
    auto: view.hvacModes.includes("cool") && view.hvacModes.includes("heat"),
    cooling: view.hvacModes.includes("cool"),
    heating: view.hvacModes.includes("heat"),
    off: view.hvacModes.includes("off"),
  };
  return (Object.keys(offered) as OperatingMode[]).filter((mode) => offered[mode] || mode === view.operatingMode);
}

/** The operating mode with the schedule for a room that is off or in a manual mode. */
export function automaticMode(view: Pick<RoomView, "hvacModes" | "operatingMode">): OperatingMode {
  if (view.operatingMode && view.operatingMode !== "off") return view.operatingMode;
  return operatingModes(view).find((mode) => mode !== "off") ?? "auto";
}

/** PyLoxone can choose heating or cooling only and keep the schedule. */
export function supportsOperatingMode(hass: HomeAssistant, entityId: string): boolean {
  return Boolean(hass.services?.loxone?.set_operating_mode) && supportsEndTime(hass, entityId);
}

/** PyLoxone 0.15.0 and newer can start a mode with an end time. */
export function supportsEndTime(hass: HomeAssistant, entityId: string): boolean {
  const services = hass.services?.loxone;
  const platform = hass.entities[entityId]?.platform;
  return (
    Boolean(services?.set_temperature_mode && services.set_fixed_setpoint && services.return_to_schedule) &&
    (!platform || platform === "loxone") &&
    num(hass.states[entityId]?.attributes.operating_mode) !== null
  );
}

/** A local time as `<input type="datetime-local">` writes it. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The end proposed first: today 23:59 as in the Loxone app, or in an hour when that is near. */
export function defaultEnd(now: Date): Date {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
  return end.getTime() - now.getTime() > 5 * 60_000 ? end : new Date(now.getTime() + 3_600_000);
}

export function tomorrowAt(now: Date, hour: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour);
}

const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
};

const stateNum = (state: HassEntityState | undefined) => (state ? num(state.state) : null);

/** Siblings of the climate entity on its device, recognised by their kind, not their id. */
export function findSiblings(hass: HomeAssistant, entityId: string): RoomSiblings {
  const deviceId = hass.entities[entityId]?.device_id;
  if (!deviceId) return {};
  const platform = hass.entities[entityId]?.platform;
  const siblings: RoomSiblings = {};
  const live = (id: string | undefined) => {
    const s = id ? hass.states[id]?.state : undefined;
    return s !== undefined && s !== "unavailable" && s !== "unknown";
  };
  for (const entry of Object.values(hass.entities)) {
    if (entry.device_id !== deviceId || entry.entity_id === entityId) continue;
    // Only the controller's own entities: users attach template helpers (e.g. a
    // floor temperature) to the same device, and those must not be taken for them.
    if (platform && entry.platform && entry.platform !== platform) continue;
    const state = hass.states[entry.entity_id];
    if (!state) continue;
    const id = entry.entity_id;
    const options = state.attributes.options;
    if (id.startsWith("sensor.") && Array.isArray(options) && options.some((option) => overrideReason(String(option)) === OVERRIDE_REASON.window)) {
      // A device can keep an old, unavailable copy of this sensor: prefer the live one.
      if (!siblings.overrideReason || (!live(siblings.overrideReason) && live(id))) siblings.overrideReason = id;
    } else if (id.startsWith("sensor.") && state.attributes.device_class === "temperature") {
      if (/cool$/i.test(id) || /cool$/i.test(String(state.attributes.friendly_name ?? ""))) {
        siblings.comfortTemperatureCool = id;
      } else {
        siblings.comfortTemperature = id;
      }
    } else if (id.startsWith("switch.")) {
      siblings.comfortOverride = id;
    }
  }
  return siblings;
}

/** Name of the room: the area of the entity or its device, else the device name. */
export function roomName(hass: HomeAssistant, entityId: string): string {
  const entry = hass.entities[entityId];
  const device = entry?.device_id ? hass.devices[entry.device_id] : undefined;
  const areaId = entry?.area_id || device?.area_id;
  const area = areaId ? hass.areas?.[areaId]?.name : undefined;
  return (
    area ||
    device?.name_by_user ||
    String(hass.states[entityId]?.attributes.friendly_name ?? "") ||
    device?.name ||
    entityId
  );
}

/**
 * `stored`: the stored temperatures with changes the controller has yet to
 * report. `side`: the limit being changed, which stays in view meanwhile.
 */
export function buildRoomView(
  hass: HomeAssistant,
  entityId: string,
  { stored, side }: { stored?: StoredValues; side?: LimitSide } = {},
): RoomView | undefined {
  const state = hass.states[entityId];
  if (!state) return undefined;
  const a = state.attributes;
  const siblings = findSiblings(hass, entityId);
  const reasonState = siblings.overrideReason ? hass.states[siblings.overrideReason] : undefined;
  const told = reasonState ? overrideReason(reasonState.state) : OVERRIDE_REASON.none;
  const reason = told !== OVERRIDE_REASON.none ? told : null;
  const operating = num(a.operating_mode);
  const until = typeof a.override_until === "string" ? Date.parse(a.override_until) : NaN;
  const preset = typeof a.preset_mode === "string" ? a.preset_mode : null;
  const limits = state.state === "off" ? null : buildLimits(a, stored, side);
  const automatic = operating !== null && operating >= 0 && operating < 3;
  // PyLoxone's `is_overridden` is true for every reason, so it only counts without one.
  const known = reason !== null && reason !== "unknown" && reason !== "unavailable";
  const overridden = known ? OFF_SCHEDULE.has(reason) : Boolean(a.is_overridden);
  return {
    entityId,
    name: roomName(hass, entityId),
    available: state.state !== "unavailable" && state.state !== "unknown",
    current: num(a.current_temperature),
    target: limits ? limits[limits.side] : num(a.temperature),
    limits,
    humidity: num(a.current_humidity),
    co2: num(a.co2),
    hvacMode: state.state,
    hvacAction: typeof a.hvac_action === "string" ? a.hvac_action : null,
    presetMode: preset,
    presetModes: Array.isArray(a.preset_modes) ? (a.preset_modes as string[]) : [],
    hvacModes: Array.isArray(a.hvac_modes) ? (a.hvac_modes as string[]) : [],
    minTemp: num(a.min_temp) ?? 5,
    maxTemp: num(a.max_temp) ?? 35,
    step: num(a.target_temp_step) ?? 0.5,
    overridden,
    overrideReason: reason,
    comfortTemperature: stateNum(siblings.comfortTemperature ? hass.states[siblings.comfortTemperature] : undefined),
    windowOpen: reason === OVERRIDE_REASON.window || preset === "paused_door_window",
    loadShedding: reason === OVERRIDE_REASON.loadShedding,
    demand: num(a.demand),
    activity: activity(state.state, a),
    siblings,
    until: until > Date.now() ? until : null,
    runningMode: state.state === "off" ? null : runningMode(num(a.active_mode)),
    automatic,
    operatingMode: operatingMode(operating),
    onSchedule: state.state !== "off" && automatic && !overridden && !(until > Date.now()),
    manual: operating !== null && operating >= 3,
    schedule: readSchedule(a),
  };
}

function buildLimits(a: Record<string, unknown>, stored?: StoredValues, side?: LimitSide): Limits | null {
  const limits = reportedLimits(a);
  if (!limits) return null;
  const { min, max } = limits;
  const held = side && limits[side] !== null ? side : limitSide(num(a.current_temperature), min, max, a.hvac_action);
  const mode = runningMode(num(a.active_mode));
  if (!stored || mode === null || mode === "fixed") return { min, max, side: held };
  // Move each limit as far as its stored temperature has been moved.
  const before = modeRange(mode, temperatureRows(storedValues(a)));
  const after = modeRange(mode, temperatureRows(stored));
  const moved = (end: LimitSide) => {
    const [value, from, to] = [limits[end], before[end], after[end]];
    return value === null || from === null || to === null ? value : Number((value + to - from).toFixed(2));
  };
  return { min: moved("min"), max: moved("max"), side: held };
}

/**
 * The Loxone app shows "Heating" while the room is below its target in a
 * heating mode, also when the integration reports the controller as idle.
 */
export function activity(
  hvacMode: string,
  a: Record<string, unknown>,
): "heating" | "cooling" | "idle" | "off" {
  if (hvacMode === "off") return "off";
  if (a.hvac_action === "heating") return "heating";
  if (a.hvac_action === "cooling") return "cooling";
  // An automatic room says "auto" also when it may only heat or only cool.
  const only = operatingMode(num(a.operating_mode));
  if (only === "heating") hvacMode = "heat";
  else if (only === "cooling") hvacMode = "cool";
  const current = num(a.current_temperature);
  const target = num(a.temperature);
  const limits = reportedLimits(a);
  if (limits && current !== null) {
    if (hvacMode !== "cool" && limits.min !== null && current < limits.min - 0.05) return "heating";
    if (hvacMode !== "heat" && limits.max !== null && current > limits.max + 0.05) return "cooling";
    return "idle";
  }
  // Home Assistant does not record `hvac_modes` in the history; without the
  // list, "auto" is taken to heat (the Loxone room controllers heat by default).
  const modes = Array.isArray(a.hvac_modes) ? (a.hvac_modes as string[]) : null;
  if (current === null || target === null) return "idle";
  if (current < target - 0.05 && (hvacMode === "heat" || (hvacMode === "auto" && (modes === null || modes.includes("heat"))))) {
    return "heating";
  }
  if (current > target + 0.05 && (hvacMode === "cool" || (hvacMode === "auto" && modes !== null && modes.includes("cool")))) {
    return "cooling";
  }
  return "idle";
}

/** Clamp and round a requested target to the controller's range and step. */
export function stepTarget(view: Pick<RoomView, "minTemp" | "maxTemp" | "step">, value: number): number {
  const stepped = Math.round(value / view.step) * view.step;
  return Math.min(Math.max(Number(stepped.toFixed(2)), view.minTemp), view.maxTemp);
}

// --- History analysis --------------------------------------------------------

/** One recorded state of the climate entity. */
export interface Sample {
  /** Which mode it was, whatever its name. */
  running?: RunningMode;
  /** Milliseconds since the epoch. */
  t: number;
  current: number | null;
  target: number | null;
  heating: boolean;
  /** Active timer mode (preset) or "off". */
  mode: string | null;
  /** HVAC mode of the climate entity (auto, heat, off, ...). */
  hvac: string | null;
}

/** Turn a `history/history_during_period` row list into samples. */
export function samplesFromHistory(
  rows: Array<{ s?: string; a?: Record<string, unknown>; lu?: number; lc?: number }>,
): Sample[] {
  const samples: Sample[] = [];
  let attributes: Record<string, unknown> = {};
  let hvac: string | null = null;
  for (const row of rows) {
    // A restart or lost connection is not a change of the room.
    if (row.s === "unavailable" || row.s === "unknown") continue;
    // While the integration starts, the entity is briefly "off" without any
    // values; a real change always carries the room temperature.
    if (row.a && num(row.a.current_temperature) === null) continue;
    if (row.a) attributes = row.a;
    if (row.s !== undefined) hvac = row.s;
    const seconds = row.lu ?? row.lc;
    if (seconds === undefined) continue;
    samples.push({
      t: seconds * 1000,
      current: num(attributes.current_temperature),
      target: num(attributes.temperature),
      heating: activity(hvac ?? "auto", attributes) === "heating",
      mode: hvac === "off" ? "off" : typeof attributes.preset_mode === "string" ? attributes.preset_mode : null,
      running: runningMode(num(attributes.active_mode)) ?? undefined,
      hvac,
    });
  }
  return samples;
}

/**
 * Share of the window in which the room was heating, 0..1. Each sample holds
 * until the next one; the last holds until `now`.
 */
export function heatingShare(samples: Sample[], start: number, now: number): number | null {
  if (!samples.length || now <= start) return null;
  let heating = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const from = Math.max(samples[i].t, start);
    const to = Math.min(i + 1 < samples.length ? samples[i + 1].t : now, now);
    if (to > from && samples[i].heating) heating += to - from;
  }
  const covered = now - Math.max(samples[0].t, start);
  return covered > 0 ? heating / covered : null;
}

/**
 * Rate of change of the room temperature in °C per hour, by least squares
 * over the samples of the last `windowMs`. Needs a spread of at least 15 min.
 */
export function temperatureTrend(samples: Sample[], now: number, windowMs = 60 * 60 * 1000): number | null {
  const points = samples.filter((s) => s.current !== null && s.t >= now - windowMs && s.t <= now);
  if (points.length < 3) return null;
  const span = points[points.length - 1].t - points[0].t;
  if (span < 15 * 60 * 1000) return null;
  const xs = points.map((p) => (p.t - points[0].t) / 3_600_000);
  const ys = points.map((p) => p.current as number);
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i += 1) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  return sxx > 0 ? sxy / sxx : null;
}

/**
 * Minutes until the room reaches its target at the current trend, or null if
 * it is already there, moving away from it, or the trend is too flat.
 */
export function minutesToTarget(current: number | null, target: number | null, trend: number | null): number | null {
  if (current === null || target === null || trend === null) return null;
  const gap = target - current;
  if (Math.abs(gap) < 0.25) return null;
  if (Math.abs(trend) < 0.1 || Math.sign(gap) !== Math.sign(trend)) return null;
  const minutes = (gap / trend) * 60;
  return minutes > 0 && minutes < 24 * 60 ? Math.round(minutes) : null;
}

export type HumidityLevel = "dry" | "ok" | "humid";

/** Indoor comfort band of 30-60 % relative humidity. */
export function humidityLevel(humidity: number | null): HumidityLevel | null {
  if (humidity === null) return null;
  if (humidity < 30) return "dry";
  if (humidity > 60) return "humid";
  return "ok";
}

export interface ModeSegment {
  /** Which mode it was, whatever its name. */
  running?: RunningMode;
  mode: string | null;
  from: number;
  to: number;
}

/** Consecutive spans of the same mode between `start` and `now`. */
export function modeSegments(samples: Sample[], start: number, now: number): ModeSegment[] {
  const segments: ModeSegment[] = [];
  for (let i = 0; i < samples.length; i += 1) {
    const from = Math.max(samples[i].t, start);
    const to = Math.min(i + 1 < samples.length ? samples[i + 1].t : now, now);
    if (to <= from) continue;
    const last = segments[segments.length - 1];
    if (last && last.mode === samples[i].mode && last.to >= from) last.to = to;
    else segments.push({ mode: samples[i].mode, running: samples[i].running, from, to });
  }
  return segments;
}

/** Split a temperature into the whole degrees and the first decimal, as Loxone shows it. */
export function splitTemperature(value: number): { whole: string; decimal: string } {
  const rounded = Math.round(value * 10) / 10;
  const whole = Math.trunc(rounded);
  const decimal = Math.round(Math.abs(rounded - whole) * 10);
  const sign = rounded < 0 && whole === 0 ? "-" : "";
  return { whole: `${sign}${whole}`, decimal: String(decimal) };
}

