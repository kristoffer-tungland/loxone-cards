/** What the dialog of any other entity shows; no Lit. */

import { domainOf, isActive, toggleCall, type ServiceCall } from "../control/model";
import type { HassEntityState } from "../types";

export const EN_CARD_TAG = "loxone-entity-dialog";

/** Kinds that Home Assistant's own dialog has more for (a map, a picture, a list, a text to write) are not here. */
const SHOWN = new Set([
  "automation", "binary_sensor", "button", "climate", "counter", "cover", "event", "fan", "group", "humidifier", "input_boolean",
  "input_button", "input_number", "input_select", "light", "lock", "number", "scene", "script", "select", "sensor", "siren", "switch",
  "valve", "water_heater",
]);

export const hasEntityDialog = (entityId: string): boolean => SHOWN.has(domainOf(entityId));

/** On or off, for what is no more than that; the others have buttons or modes of their own. */
export function switchCall(stateObj: HassEntityState, on: boolean): ServiceCall | null {
  const domain = domainOf(stateObj.entity_id);
  if (["lock", "cover", "valve", "climate", "water_heater"].includes(domain)) return null;
  const call = toggleCall(stateObj);
  return call && { ...call, service: on ? "turn_on" : "turn_off" };
}

export const isOn = (stateObj: HassEntityState): boolean => isActive(stateObj);

/** Up, down or stop, each with a button of its own. */
export function coverCall(stateObj: HassEntityState, verb: "open" | "close" | "stop"): ServiceCall {
  const domain = domainOf(stateObj.entity_id);
  return { domain, service: `${verb}_${domain}`, data: { entity_id: stateObj.entity_id } };
}

/** The verbs the cover or valve has. */
export function coverVerbs(stateObj: HassEntityState): Array<"open" | "stop" | "close"> {
  const features = Number(stateObj.attributes.supported_features ?? 0);
  return ([["open", 1], ["stop", 8], ["close", 2]] as const).filter(([, bit]) => features & bit).map(([verb]) => verb);
}

// --- History -------------------------------------------------------------------------

export interface Sample {
  /** Milliseconds. */
  time: number;
  state: string;
}

/** A number over time is a line, everything else a list of changes. */
export function isNumeric(stateObj: HassEntityState): boolean {
  const { attributes: a, state } = stateObj;
  const domain = domainOf(stateObj.entity_id);
  if (["number", "input_number", "counter"].includes(domain)) return true;
  if (domain !== "sensor") return false;
  return Boolean(a.unit_of_measurement || a.state_class) && (state === "unavailable" || state === "unknown" || Number.isFinite(Number(state)));
}

/** Rows of `history/history_during_period`, without the times Home Assistant had no value. */
export function parseSamples(rows: Array<{ s?: string; lu?: number; lc?: number }>): Sample[] {
  const samples: Sample[] = [];
  for (const { s: state, lu, lc } of rows) {
    const time = (lc ?? lu ?? NaN) * 1000;
    if (state === undefined || !Number.isFinite(time) || state === "unavailable" || state === "unknown") continue;
    if (samples.at(-1)?.state !== state) samples.push({ time, state });
  }
  return samples;
}

/** With what the entity says now. */
export function withNow(samples: Sample[], stateObj: HassEntityState): Sample[] {
  const last = samples.at(-1);
  const time = Date.parse(stateObj.last_changed);
  if (["unavailable", "unknown"].includes(stateObj.state) || last?.state === stateObj.state) return samples;
  return !Number.isFinite(time) || (last && time < last.time) ? samples : [...samples, { time, state: stateObj.state }];
}

/** The latest first; what it was when the period began is no change. */
export function changes(samples: Sample[], from: number, most: number): Sample[] {
  return samples.filter(({ time }) => time > from).reverse().slice(0, most);
}

export interface Point {
  time: number;
  value: number;
}

export interface Chart {
  points: Point[];
  low: number;
  high: number;
}

/** For a line: no more points than can be seen, but every peak. */
export function chart(samples: Sample[], from: number, to: number, buckets = 150): Chart | null {
  const all = samples
    .map(({ time, state }) => ({ time: Math.max(from, time), value: Number(state) }))
    .filter(({ value }) => Number.isFinite(value));
  if (!all.length) return null;
  // The last value holds until now.
  all.push({ time: to, value: all[all.length - 1].value });
  let points = all;
  if (all.length > buckets * 2) {
    const found = new Map<number, { low: Point; high: Point }>();
    for (const point of all) {
      const key = Math.floor(((point.time - from) / (to - from || 1)) * buckets);
      const bucket = found.get(key) ?? { low: point, high: point };
      if (point.value < bucket.low.value) bucket.low = point;
      if (point.value >= bucket.high.value) bucket.high = point;
      found.set(key, bucket);
    }
    points = [...found.values()].flatMap(({ low, high }) => (low === high ? [low] : [low, high].sort((a, b) => a.time - b.time)));
  }
  const values = all.map(({ value }) => value);
  return { points, low: values.reduce((a, b) => Math.min(a, b)), high: values.reduce((a, b) => Math.max(a, b)) };
}
