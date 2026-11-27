/**
 * View model and analysis for a Loxone Intelligent Room Controller (PyLoxone
 * `IRoomControllerV2`: a `climate` entity plus, on the same device, an
 * override-reason sensor, comfort temperature sensors and a comfort override
 * switch).
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { HassEntityState, HomeAssistant } from "../types";

export const ROOM_CONTROLLER_MODEL = "RoomControllerV2";

/** Override reasons as PyLoxone names them (sensor.py, OVERRIDE_REASONS). */
export const OVERRIDE_REASON = {
  none: "None",
  presence: "Presence",
  window: "Window Open",
  comfort: "Comfort Override",
  eco: "Eco Override",
  ecoPlus: "Eco+ Override",
  heatUp: "Prepare State Heat Up",
  coolDown: "Prepare State Cool Down",
  source: "Overridden by source",
  manual: "Manual",
  pause: "Pause timer",
  loadShedding: "Load shedding",
} as const;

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
  target: number | null;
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
  const siblings: RoomSiblings = {};
  for (const entry of Object.values(hass.entities)) {
    if (entry.device_id !== deviceId || entry.entity_id === entityId) continue;
    const state = hass.states[entry.entity_id];
    if (!state) continue;
    const id = entry.entity_id;
    const options = state.attributes.options;
    if (id.startsWith("sensor.") && Array.isArray(options) && options.includes(OVERRIDE_REASON.window)) {
      siblings.overrideReason = id;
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

export function buildRoomView(hass: HomeAssistant, entityId: string): RoomView | undefined {
  const state = hass.states[entityId];
  if (!state) return undefined;
  const a = state.attributes;
  const siblings = findSiblings(hass, entityId);
  const reasonState = siblings.overrideReason ? hass.states[siblings.overrideReason] : undefined;
  const reason = reasonState && reasonState.state !== OVERRIDE_REASON.none ? reasonState.state : null;
  const preset = typeof a.preset_mode === "string" ? a.preset_mode : null;
  return {
    entityId,
    name: roomName(hass, entityId),
    available: state.state !== "unavailable" && state.state !== "unknown",
    current: num(a.current_temperature),
    target: num(a.temperature),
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
    overridden: Boolean(a.is_overridden) || (reason !== null && reason !== OVERRIDE_REASON.presence),
    overrideReason: reason,
    comfortTemperature: stateNum(siblings.comfortTemperature ? hass.states[siblings.comfortTemperature] : undefined),
    windowOpen: reason === OVERRIDE_REASON.window || preset === "paused_door_window",
    loadShedding: reason === OVERRIDE_REASON.loadShedding,
    demand: num(a.demand),
    activity: activity(state.state, a),
    siblings,
  };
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
  const current = num(a.current_temperature);
  const target = num(a.temperature);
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
    else segments.push({ mode: samples[i].mode, from, to });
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

/** One entry of the activity log: what changed at a moment. */
export interface ActivityEntry {
  t: number;
  hvac?: string | null;
  mode?: string | null;
  target?: number | null;
  heating?: boolean;
}

/**
 * Changes of operating mode, timer mode, setpoint and heating, newest first,
 * like the Loxone activity log. Changes within `mergeMs` form one entry, and
 * heating that switches back within `flickerMs` is left out.
 */
export function activityLog(
  samples: Sample[],
  limit = 20,
  mergeMs = 2_000,
  flickerMs = 3 * 60_000,
): ActivityEntry[] {
  // Heating changes that last, so a value hovering at the target does not flood the log.
  const heatingChanges = new Map<number, boolean>();
  let lastHeating: { t: number; value: boolean } | null = null;
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i].heating === samples[i - 1].heating) continue;
    const change = { t: samples[i].t, value: samples[i].heating };
    if (lastHeating && change.t - lastHeating.t < flickerMs && change.value !== lastHeating.value) {
      heatingChanges.delete(lastHeating.t);
      lastHeating = null;
      continue;
    }
    heatingChanges.set(change.t, change.value);
    lastHeating = change;
  }

  const entries: ActivityEntry[] = [];
  for (let i = 1; i < samples.length; i += 1) {
    const prev = samples[i - 1];
    const cur = samples[i];
    const entry: ActivityEntry = { t: cur.t };
    if (cur.hvac !== prev.hvac && cur.hvac !== null) entry.hvac = cur.hvac;
    if (cur.mode !== prev.mode && cur.hvac !== "off" && cur.mode !== "off") entry.mode = cur.mode;
    if (cur.target !== prev.target && cur.target !== null && cur.hvac !== "off") entry.target = cur.target;
    if (heatingChanges.has(cur.t)) entry.heating = heatingChanges.get(cur.t);
    // Like Loxone: switching the controller on says whether it starts heating.
    if (entry.hvac !== undefined && cur.hvac !== "off" && cur.heating) entry.heating = true;
    if (Object.keys(entry).length === 1) continue;
    const last = entries[entries.length - 1];
    if (last && cur.t - last.t <= mergeMs) Object.assign(last, { ...entry, t: last.t });
    else entries.push(entry);
  }
  return entries.reverse().slice(0, limit);
}
