/*!
 * The rules for Loxone's colour strings, the colour changer and the favourite
 * colours in this file come from PyLoxone-Ui,
 * https://github.com/JoDehli/PyLoxone-Ui, src/light-controller/constants.js and card.js,
 * by JoDehli and contributors, under the Apache License 2.0
 * (LICENSES/Apache-2.0.txt). Changed: rewritten in TypeScript, apart from the
 * card, with the calls of these cards.
 */

import type { ServiceCall } from "../control/model";
import type { HassEntityState, HomeAssistant } from "../types";
import { findCircuits, kelvinToRgb, type LightView } from "./model";

/** The key of the colour for all circuits together. */
export const MASTER = "masterColor";
export const MAX_SEQUENCE = 20;
export const MIN_SEQUENCE = 2;
const MAX_FAVOURITES = 12;

export type LoxoneColor =
  | { mode: "color"; hue: number; saturation: number; brightness: number }
  | { mode: "white"; kelvin: number; brightness: number };

/** `hsv(h,s,v)` and `temp(brightness,kelvin)`, as the Miniserver has them. */
export function parseColor(value: unknown): LoxoneColor | null {
  if (typeof value !== "string") return null;
  const numbers = /^(hsv|temp)\(([\d.]+),([\d.]+)(?:,([\d.]+))?\)$/.exec(value.replace(/\s/g, ""));
  if (!numbers) return null;
  const [first, second, third] = numbers.slice(2).map((text) => (text === undefined ? Number.NaN : Number(text)));
  if (numbers[1] === "temp") return Number.isNaN(third) ? { mode: "white", brightness: first, kelvin: second } : null;
  return Number.isNaN(third) ? null : { mode: "color", hue: first, saturation: second, brightness: third };
}

/** For a swatch: the colour itself, whatever its brightness. */
export function cssOf(value: unknown): string {
  const color = parseColor(value);
  if (!color) return "transparent";
  return color.mode === "color"
    ? `hsl(${color.hue} 100% ${100 - color.saturation / 2}%)`
    : `rgb(${kelvinToRgb(color.kelvin).join(" ")})`;
}

/** What `<input type="color">` gives, as the Miniserver wants it. */
export function hexToHsv(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const spread = max - Math.min(r, g, b);
  let sector = 0;
  if (spread) sector = max === r ? ((g - b) / spread) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  const hue = Math.round((sector * 60 + 360) % 360) % 360;
  return `hsv(${hue},${Math.round(max ? (spread / max) * 100 : 0)},${Math.round(max * 100)})`;
}

/** For the colour field; a white tone as the nearest colour. */
export function toHex(value: string): string {
  const color = parseColor(value);
  const hex = (channels: number[]) => `#${channels.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
  if (!color) return "#ffffff";
  if (color.mode === "white") return hex(kelvinToRgb(color.kelvin));
  const channel = (n: number) => {
    const k = (n + color.hue / 60) % 6;
    return 255 * (color.brightness / 100) * (1 - (color.saturation / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return hex([channel(5), channel(3), channel(1)]);
}

export interface Sequence {
  /** Seconds until the next colour. */
  interval: number;
  colors: string[];
}

export interface MasterColor {
  picker: string;
  minKelvin: number;
  maxKelvin: number;
  color: string | null;
  sequence: Sequence | null;
}

const number = (value: unknown, otherwise: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : otherwise;

interface Circuit {
  key: string;
  name: string;
  type: string;
  picker?: string | null;
}

/** The circuits as the controller itself lists them (PyLoxone 0.15.0). */
function circuitsOf(stateObj: HassEntityState | undefined): Circuit[] {
  const { circuits } = stateObj?.attributes ?? {};
  return Array.isArray(circuits) ? circuits.filter((item): item is Circuit => typeof item?.key === "string") : [];
}

/** The colour for all circuits; as in Loxone only where there are several. */
export function masterColor(hass: HomeAssistant, stateObj: HassEntityState): MasterColor | null {
  const raw = stateObj.attributes.master_color as Record<string, unknown> | null | undefined;
  if (!raw || circuitsOf(stateObj).length < 2 || !hass.services?.loxone?.set_color) return null;
  const sequence = raw.sequence as { interval?: unknown; colors?: unknown } | null | undefined;
  const colors = Array.isArray(sequence?.colors) ? sequence.colors.filter((value): value is string => parseColor(value) !== null) : [];
  return {
    picker: String(raw.picker ?? ""),
    minKelvin: number(raw.tw_min, 2700),
    maxKelvin: number(raw.tw_max, 6500),
    color: parseColor(raw.color) ? String(raw.color) : null,
    sequence: colors.length < MIN_SEQUENCE ? null : { interval: clampInterval(number(sequence?.interval, 60)), colors: colors.slice(0, MAX_SEQUENCE) },
  };
}

/** As a light of its own, for the colour picker that the circuits have too. */
export function masterView(stateObj: HassEntityState, master: MasterColor): LightView {
  const color = parseColor(master.color);
  const white = color?.mode === "white";
  const brightness = color?.brightness ?? 0;
  const hs = master.picker !== "TunableWhite";
  return {
    entityId: MASTER,
    available: stateObj.state !== "unavailable" && stateObj.state !== "unknown",
    on: brightness > 0,
    mood: null,
    moods: [],
    brightness: brightness || null,
    dimmable: true,
    color: {
      hs,
      temp: master.picker !== "Rgb",
      hsColor: color?.mode === "color" ? [color.hue, color.saturation] : null,
      rgb: null,
      kelvin: color?.mode === "white" ? color.kelvin : null,
      minKelvin: master.minKelvin,
      maxKelvin: master.maxKelvin,
      white: white || !hs,
    },
    stateObj,
  };
}

/** The key PyLoxone's actions want for the circuit behind a light entity, or null. */
export function circuitKey(hass: HomeAssistant, controller: string, light: string): string | null {
  const circuits = circuitsOf(hass.states[controller]);
  const uuid = hass.states[light]?.attributes.uuid;
  if (typeof uuid === "string" && uuid.includes("/")) {
    const key = uuid.slice(uuid.lastIndexOf("/") + 1);
    return circuits.some((circuit) => circuit.key === key) ? key : null;
  }
  return null;
}

/** The white tone of this circuit can follow the daylight. */
export function daylightKey(hass: HomeAssistant, controller: string, light: string): string | null {
  if (!hass.services?.loxone?.start_daylight) return null;
  const key = circuitKey(hass, controller, light);
  const circuit = circuitsOf(hass.states[controller]).find((item) => item.key === key);
  return circuit?.picker && circuit.picker !== "Rgb" ? key : null;
}

export interface Daylight {
  /** From sunrise to sunset, for which the Miniserver calculates the times. */
  sun: boolean;
  /** Minutes from midnight; null until the Miniserver has told. */
  from: number | null;
  until: number | null;
}

/** When the daylight of the controller runs; null when no circuit has white tones. */
export function daylightConfig(hass: HomeAssistant, stateObj: HassEntityState): Daylight | null {
  const raw = stateObj.attributes.daylight_config as Record<string, unknown> | null | undefined;
  if (!raw || !hass.services?.loxone?.set_daylight_config) return null;
  if (!findCircuits(hass, stateObj.entity_id).some((id) => daylightKey(hass, stateObj.entity_id, id))) return null;
  const minutes = (value: unknown) => {
    const found = number(value, -1);
    return found < 0 ? null : Math.round(found) % 1440;
  };
  return { sun: raw.mode !== 1, from: minutes(raw.from), until: minutes(raw.until) };
}

export const clampInterval = (seconds: number): number => Math.min(3600, Math.max(1, Math.round(seconds) || 1));

/** "HH:MM", for a time field. */
export const clock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function toMinutes(text: string): number | null {
  const found = /^(\d{1,2}):(\d{2})/.exec(text);
  return found ? Number(found[1]) * 60 + Number(found[2]) : null;
}

// --- Calls -----------------------------------------------------------------------------

const call = (service: string, entity_id: string, data: Record<string, unknown>): ServiceCall => ({
  domain: "loxone",
  service,
  data: { entity_id, ...data },
});

/** All circuits in one colour; a dark master lights up. */
export function masterCall(id: string, color: LoxoneColor): ServiceCall {
  const brightness = Math.round(color.brightness) || 100;
  return call("set_color", id, {
    circuit: MASTER,
    ...(color.mode === "color"
      ? { hue: Math.round(color.hue) % 360, saturation: Math.round(color.saturation) }
      : { color_temp_kelvin: Math.round(color.kelvin) }),
    brightness,
  });
}

export const sequenceCall = (id: string, { interval, colors }: Sequence): ServiceCall =>
  call("set_color_sequence", id, { circuit: MASTER, interval: clampInterval(interval), colors });

export const startDaylightCall = (id: string, circuit: string, brightness: number | null): ServiceCall =>
  call("start_daylight", id, { circuit, brightness: brightness || 100 });

/** Null without both times: PyLoxone needs them for either mode. */
export function daylightCall(id: string, { sun, from, until }: Daylight): ServiceCall | null {
  if (from === null || until === null) return null;
  return call("set_daylight_config", id, { mode: sun ? "sun" : "custom", from_minutes: from, until_minutes: until });
}

// --- Favourites --------------------------------------------------------------------------

/** The Miniserver does not let its own be read, so they are kept in this browser, where PyLoxone-Ui had them too. */
const storageKey = (id: string) => `loxone-light-favourites:${id}`;

export function favourites(id: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey(id)) ?? "[]");
    return Array.isArray(stored) ? stored.filter((value): value is string => parseColor(value) !== null) : [];
  } catch {
    return [];
  }
}

export function storeFavourites(id: string, colors: string[]): void {
  try {
    localStorage.setItem(storageKey(id), JSON.stringify([...new Set(colors)].slice(-MAX_FAVOURITES)));
  } catch {
    // A private window keeps none.
  }
}
