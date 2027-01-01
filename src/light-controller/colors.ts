/*!
 * The rules for Loxone's colour strings, the colour changer and the favourite
 * colours in this file come from PyLoxone-Ui,
 * https://github.com/JoDehli/PyLoxone-Ui, src/light-controller/constants.js and card.js,
 * by JoDehli and contributors, under the Apache License 2.0
 * (LICENSES/Apache-2.0.txt). Changed: rewritten in TypeScript, apart from the
 * card, with the calls of these cards.
 */

import type { ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import { kelvinToRgb, type LightView } from "./model";

/** The key of the colour for all circuits together. */
export const MASTER = "masterColor";
/** In place of an entity id, before the key of a circuit without one (`circuits.ts`). */
export const LISTED = "circuit:";
/** It has no entity, so Home Assistant has no dialog for it. */
export const isListed = (id: string): boolean => id.startsWith(LISTED);
/** More than Loxone's own six are shown, but not added. */
export const MAX_SEQUENCE = 6;
export const MIN_SEQUENCE = 2;
const MAX_SHOWN = 20;
const MAX_FAVOURITES = 24;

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

/** As the Miniserver has it, for PyLoxone's actions. */
export const colorText = (color: LoxoneColor): string =>
  color.mode === "color"
    ? `hsv(${Math.round(color.hue) % 360},${Math.round(color.saturation)},${Math.round(color.brightness)})`
    : `temp(${Math.round(color.brightness)},${Math.round(color.kelvin)})`;

/** The same colour at another brightness. */
export function withBrightness(value: string, brightness: number): string {
  const color = parseColor(value);
  return color ? colorText({ ...color, brightness }) : value;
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

/** Several colours side by side, with sharp edges. */
export function stripes(colors: string[]): string {
  const part = 100 / colors.length;
  return `linear-gradient(90deg, ${colors.map((value, i) => `${cssOf(value)} ${i * part}% ${(i + 1) * part}%`).join(", ")})`;
}

/** The type the Miniserver gives the daylight, which it runs as a sequence too. */
const DAYLIGHT_TYPE = 2;

/** What changes the colour by itself: a sequence, the daylight or nothing. */
export interface Running {
  sequence: Sequence | null;
  daylight: boolean;
}

/** From the `sequence` PyLoxone passes on, and the colour the light has now. */
export function runningOf(raw: unknown, color: unknown): Running {
  const { interval, colors, type } = (raw ?? {}) as { interval?: unknown; colors?: unknown; type?: unknown };
  const all = Array.isArray(colors) ? colors.filter((value): value is string => parseColor(value) !== null) : [];
  const mode = parseColor(color)?.mode;
  // A colour of another kind was chosen since.
  const stale = mode !== undefined && !all.some((value) => parseColor(value)!.mode === mode);
  if (all.length < MIN_SEQUENCE || stale) return { sequence: null, daylight: false };
  if (type === DAYLIGHT_TYPE) return { sequence: null, daylight: true };
  return { sequence: { interval: clampInterval(number(interval, 60)), colors: all.slice(0, MAX_SHOWN) }, daylight: false };
}

export interface MasterColor {
  picker: string;
  minKelvin: number;
  maxKelvin: number;
  color: string | null;
  running: Running;
}

const number = (value: unknown, otherwise: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : otherwise;

export interface Circuit {
  key: string;
  name: string;
  type: string;
  picker?: string | null;
  tw_min?: number | null;
  tw_max?: number | null;
  on?: unknown;
  /** Of a dimmer, in percent. */
  position?: unknown;
  color?: unknown;
  sequence?: unknown;
}

/** The circuits as the controller itself lists them (PyLoxone 0.15.0). */
export function circuitsOf(stateObj: HassEntityState | undefined): Circuit[] {
  const { circuits } = stateObj?.attributes ?? {};
  return Array.isArray(circuits) ? circuits.filter((item): item is Circuit => typeof item?.key === "string") : [];
}

/** The colour for all circuits; as in Loxone only where there are several. */
export function masterColor(hass: HomeAssistant, stateObj: HassEntityState): MasterColor | null {
  const raw = stateObj.attributes.master_color as Record<string, unknown> | null | undefined;
  if (!raw || circuitsOf(stateObj).length < 2 || !hass.services?.loxone?.set_color) return null;
  return {
    picker: String(raw.picker ?? ""),
    minKelvin: number(raw.tw_min, 2700),
    maxKelvin: number(raw.tw_max, 6500),
    color: parseColor(raw.color) ? String(raw.color) : null,
    running: runningOf(raw.sequence, raw.color),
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
    active: [],
    manual: false,
    moods: [],
    brightness: brightness || null,
    dimmable: true,
    color: {
      hs,
      // Also with the picker "Rgb": such a light mixes its white tones from the colours.
      temp: true,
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
  if (isListed(light)) return circuits.find((circuit) => LISTED + circuit.key === light)?.key ?? null;
  const uuid = hass.states[light]?.attributes.uuid;
  if (typeof uuid === "string" && uuid.includes("/")) {
    const key = uuid.slice(uuid.lastIndexOf("/") + 1);
    return circuits.some((circuit) => circuit.key === key) ? key : null;
  }
  return null;
}

/** What runs on a circuit, or on all of them, as far as PyLoxone tells. */
export function running(hass: HomeAssistant, controller: string, light: string): Running {
  const stateObj = hass.states[controller];
  const none: Running = { sequence: null, daylight: false };
  if (light === MASTER) return (stateObj && masterColor(hass, stateObj)?.running) || none;
  const key = circuitKey(hass, controller, light);
  const circuit = key ? circuitsOf(stateObj).find((item) => item.key === key) : undefined;
  return circuit ? runningOf(circuit.sequence, circuit.color) : none;
}

/** The key for a sequence on this circuit, or on all; null when it has no colours or PyLoxone no action for it. */
export function sequenceKey(hass: HomeAssistant, controller: string, light: string): string | null {
  if (!hass.services?.loxone?.set_color_sequence) return null;
  if (light === MASTER) {
    const stateObj = hass.states[controller];
    const master = stateObj && masterColor(hass, stateObj);
    return master && master.picker !== "TunableWhite" ? MASTER : null;
  }
  const key = circuitKey(hass, controller, light);
  const circuit = circuitsOf(hass.states[controller]).find((item) => item.key === key);
  return circuit?.picker && circuit.picker !== "TunableWhite" ? key : null;
}

/** The white tone of this circuit can follow the daylight: every colour circuit, as in the Loxone app. */
export function daylightKey(hass: HomeAssistant, controller: string, light: string): string | null {
  if (!hass.services?.loxone?.start_daylight) return null;
  const key = circuitKey(hass, controller, light);
  const circuit = circuitsOf(hass.states[controller]).find((item) => item.key === key);
  return circuit?.picker ? key : null;
}

export interface Daylight {
  /** From sunrise to sunset, for which the Miniserver calculates the times. */
  sun: boolean;
  /** Minutes from midnight; null until the Miniserver has told. */
  from: number | null;
  until: number | null;
  /** In kelvin, at sunrise and sunset and in the middle of the day; null on a Miniserver that does not tell them. */
  warm: number | null;
  cold: number | null;
}

/** What the Miniserver takes for the two, in kelvin. */
export const WARM = { min: 1000, max: 4000 };
export const COLD = { min: 4000, max: 12000 };
export const KELVIN_STEP = 50;
const KELVIN_APART = 100;

/** One of the two is set; the other one moves away where they come too close. */
export function withKelvin(daylight: Daylight, part: { warm: number } | { cold: number }): Daylight {
  const clamp = (value: number, { min, max }: typeof WARM) => Math.min(max, Math.max(min, Math.round(value / KELVIN_STEP) * KELVIN_STEP));
  if ("warm" in part) {
    const warm = clamp(part.warm, WARM);
    return { ...daylight, warm, cold: Math.max(daylight.cold ?? COLD.min, warm + KELVIN_APART) };
  }
  const cold = clamp(part.cold, COLD);
  return { ...daylight, cold, warm: Math.min(daylight.warm ?? WARM.max, cold - KELVIN_APART) };
}

/** The installed PyLoxone can set the two temperatures. */
export function setsKelvin(hass: HomeAssistant): boolean {
  const action = hass.services?.loxone?.set_daylight_config as { fields?: Record<string, unknown> } | undefined;
  return !!action?.fields?.min_temp && !!action.fields.max_temp;
}

/** When the daylight of the controller runs; null when there is no colour circuit. */
export function daylightConfig(hass: HomeAssistant, stateObj: HassEntityState): Daylight | null {
  const raw = stateObj.attributes.daylight_config as Record<string, unknown> | null | undefined;
  if (!raw || !hass.services?.loxone?.set_daylight_config) return null;
  if (!hass.services.loxone.start_daylight || !circuitsOf(stateObj).some(({ picker }) => picker)) return null;
  const minutes = (value: unknown) => {
    const found = number(value, -1);
    return found < 0 ? null : Math.round(found) % 1440;
  };
  const [warm, cold] = [number(raw.minTemp, 0), number(raw.maxTemp, 0)];
  const told = warm > 0 && cold > warm;
  return {
    sun: raw.mode !== 1,
    from: minutes(raw.from),
    until: minutes(raw.until),
    warm: told ? Math.round(warm) : null,
    cold: told ? Math.round(cold) : null,
  };
}

export const clampInterval = (seconds: number): number => Math.min(3600, Math.max(1, Math.round(seconds) || 1));

/** The steps of the interval, in seconds: fine where it is short. */
const INTERVALS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 60, 90, 120, 180, 240, 300, 600, 900, 1200, 1800, 2700, 3600];
export const LAST_INTERVAL = INTERVALS.length - 1;
export const intervalAt = (index: number): number => INTERVALS[Math.min(LAST_INTERVAL, Math.max(0, index))];
/** The step nearest to a number of seconds. */
export const intervalIndex = (seconds: number): number =>
  INTERVALS.reduce((best, value, i) => (Math.abs(value - seconds) < Math.abs(INTERVALS[best] - seconds) ? i : best), 0);
export const duration = (seconds: number): string => (seconds < 120 || seconds % 60 ? `${seconds} s` : `${seconds / 60} min`);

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
export const masterCall = (id: string, color: LoxoneColor): ServiceCall =>
  colorCall(id, MASTER, { ...color, brightness: Math.round(color.brightness) || 100 });

export const colorCall = (id: string, circuit: string, color: LoxoneColor): ServiceCall =>
  call("set_color", id, {
    circuit,
    ...(color.mode === "color"
      ? { hue: Math.round(color.hue) % 360, saturation: Math.round(color.saturation) }
      : { color_temp_kelvin: Math.round(color.kelvin) }),
    brightness: Math.round(color.brightness),
  });

export const sequenceCall = (id: string, circuit: string, { interval, colors }: Sequence): ServiceCall =>
  call("set_color_sequence", id, { circuit, interval: clampInterval(interval), colors });

export const startDaylightCall = (id: string, circuit: string, brightness: number | null): ServiceCall =>
  call("start_daylight", id, { circuit, brightness: brightness || 100 });

/** Null without both times: PyLoxone needs them for either mode. */
export function daylightCall(id: string, { sun, from, until }: Daylight): ServiceCall | null {
  if (from === null || until === null) return null;
  return call("set_daylight_config", id, { mode: sun ? "sun" : "custom", from_minutes: from, until_minutes: until });
}

/** Only the two temperatures, see `setsKelvin`: the times stay as they are. */
export function kelvinCall(id: string, { warm, cold }: Daylight): ServiceCall | null {
  return warm === null || cold === null ? null : call("set_daylight_config", id, { min_temp: warm, max_temp: cold });
}

/**
 * What puts the colour of a circuit, or of all of them, back to how it is now.
 * None for a light that PyLoxone does not list with its colour.
 */
export function restoreCalls(hass: HomeAssistant, controller: string, light: string): ServiceCall[] {
  const actions = hass.services?.loxone ?? {};
  const key = light === MASTER ? null : circuitKey(hass, controller, light);
  if (!actions.set_color || (light !== MASTER && !key)) return [];
  return circuitsOf(hass.states[controller])
    .filter((circuit) => circuit.picker && (light === MASTER || circuit.key === key))
    .flatMap((circuit) => {
      const color = parseColor(circuit.color);
      if (!color) return [];
      const { sequence, daylight } = runningOf(circuit.sequence, circuit.color);
      // What is off stays off.
      if (color.brightness > 0 && daylight && actions.start_daylight) return [startDaylightCall(controller, circuit.key, color.brightness)];
      if (color.brightness > 0 && sequence && actions.set_color_sequence) return [sequenceCall(controller, circuit.key, sequence)];
      return [colorCall(controller, circuit.key, color)];
    });
}

// --- Favourites --------------------------------------------------------------------------

/** The Miniserver does not let its own be read, so they are kept in this browser, where PyLoxone-Ui had them too. */
const colorKey = (id: string) => `loxone-light-favourites:${id}`;
const sequencesKey = (id: string) => `loxone-light-sequences:${id}`;

function read<T>(key: string, valid: (value: unknown) => value is T): T[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(stored) ? stored.filter(valid) : [];
  } catch {
    return [];
  }
}

function write(key: string, values: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(values.slice(-MAX_FAVOURITES)));
  } catch {
    // A private window keeps none.
  }
}

const isColor = (value: unknown): value is string => parseColor(value) !== null;

export const favourites = (id: string): string[] => read(colorKey(id), isColor);
export const storeFavourites = (id: string, colors: string[]): void => write(colorKey(id), [...new Set(colors)]);

export const savedSequences = (id: string): Sequence[] =>
  read(sequencesKey(id), (value): value is Sequence => {
    const { interval, colors } = (value ?? {}) as Partial<Sequence>;
    return typeof interval === "number" && Array.isArray(colors) && colors.length >= MIN_SEQUENCE && colors.every(isColor);
  });
export const storeSequences = (id: string, sequences: Sequence[]): void => write(sequencesKey(id), sequences);

// --- Names and ready-made colours ------------------------------------------------------------

/** What to call a colour: by its hue, and by its temperature when it is white. */
export function colorName(color: LoxoneColor): StringKey {
  if (color.mode === "white") {
    if (color.kelvin < 3000) return "lc_candle";
    return color.kelvin < 3800 ? "lc_warm_white" : color.kelvin < 4400 ? "lc_neutral_white" : color.kelvin < 5500 ? "lc_cold_white" : "lc_energize";
  }
  if (color.saturation < 8) return "lc_white";
  const names: Array<[number, StringKey]> = [
    [15, "lc_red"], [42, "lc_orange"], [76, "lc_yellow"], [165, "lc_green"], [200, "lc_turquoise"],
    [255, "lc_blue"], [290, "lc_violet"], [345, "lc_pink"], [361, "lc_red"],
  ];
  return names.find(([until]) => color.hue < until)?.[1] ?? "lc_red";
}

export const WHITES: Array<[StringKey, number]> = [
  ["lc_candle", 2700],
  ["lc_warm_white", 3500],
  ["lc_cold_white", 4500],
  ["lc_energize", 6000],
];
export const COLORS: Array<[StringKey, string]> = [
  ["lc_sunset", "hsv(24,90,100)"],
  ["lc_night_red", "hsv(0,100,100)"],
  ["lc_green", "hsv(96,65,100)"],
  ["lc_blue", "hsv(222,90,100)"],
];
export const SEQUENCES: Array<[StringKey, Sequence]> = [
  ["lc_rainbow", { interval: 10, colors: [0, 45, 110, 180, 230, 290].map((hue) => `hsv(${hue},100,100)`) }],
  ["lc_sunset", { interval: 30, colors: ["hsv(45,80,100)", "hsv(24,90,100)", "hsv(340,75,100)", "hsv(280,70,100)"] }],
];
