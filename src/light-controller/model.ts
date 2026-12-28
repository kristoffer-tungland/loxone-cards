/**
 * View model of a Loxone Lighting Controller (PyLoxone `LightControllerV2`)
 * or one of its circuits, both `light` entities.
 *
 * The controller exposes its moods as effects: `effect_list` (the moods,
 * including "Off"), `effect` (the active mood while on) and `selected_scene`
 * (the active mood, also while off). Circuits have no moods.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { stripCommonPrefix } from "../load-manager/names";
import type { HassEntityState, HomeAssistant } from "../types";

export const LIGHT_CONTROLLER_MODEL = "LightControllerV2";

export interface LightView {
  entityId: string;
  available: boolean;
  on: boolean;
  /** The active mood, if the entity has moods. */
  mood: string | null;
  /** Moods to choose from (without duplicates). Empty for a circuit. */
  moods: string[];
  /** The scenes behind the moods, by name, when they are Home Assistant scenes. */
  scenes?: Map<string, string>;
  /** Brightness 0..100, or null when off or not dimmable. */
  brightness: number | null;
  dimmable: boolean;
  /** Colour support and the current colour (RGBW circuits, e.g. a Loxone LED strip). */
  color: LightColor;
  stateObj: HassEntityState;
}

export interface LightColor {
  /** Hue and saturation can be set (modes hs, rgb, rgbw, rgbww, xy). */
  hs: boolean;
  /** White colour temperature can be set (mode color_temp). */
  temp: boolean;
  /** Current colour as [hue 0..360, saturation 0..100], when known. */
  hsColor: [number, number] | null;
  /** Current colour as RGB, for the swatch, when known. */
  rgb: [number, number, number] | null;
  kelvin: number | null;
  minKelvin: number;
  maxKelvin: number;
  /** The light is showing white (colour temperature) rather than a colour. */
  white: boolean;
}

const DIMMABLE_MODES = ["brightness", "color_temp", "hs", "xy", "rgb", "rgbw", "rgbww", "white"];
const COLOR_MODES = ["hs", "xy", "rgb", "rgbw", "rgbww"];

const pair = (value: unknown): [number, number] | null =>
  Array.isArray(value) && value.length >= 2 && value.every((n) => typeof n === "number")
    ? [value[0] as number, value[1] as number]
    : null;

const triple = (value: unknown): [number, number, number] | null =>
  Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every((n) => typeof n === "number")
    ? [value[0] as number, value[1] as number, value[2] as number]
    : null;

export function buildLightView(hass: HomeAssistant, entityId: string): LightView | undefined {
  const state = hass.states[entityId];
  if (!state) return undefined;
  const a = state.attributes;
  const on = state.state === "on";
  const moods = Array.isArray(a.effect_list) ? [...new Set(a.effect_list.map(String))] : [];
  const effect = typeof a.effect === "string" && a.effect ? a.effect : null;
  const selected = typeof a.selected_scene === "string" && a.selected_scene ? a.selected_scene : null;
  const modes = Array.isArray(a.supported_color_modes) ? (a.supported_color_modes as string[]) : [];
  const dimmable = modes.some((mode) => DIMMABLE_MODES.includes(mode));
  const raw = typeof a.brightness === "number" ? a.brightness : Number.parseFloat(String(a.brightness));
  return {
    entityId,
    available: state.state !== "unavailable" && state.state !== "unknown",
    on,
    mood: moods.length ? (on ? (effect ?? selected) : (selected ?? effect)) : null,
    moods,
    brightness: on && dimmable && Number.isFinite(raw) ? Math.round((raw / 255) * 100) : null,
    dimmable,
    color: {
      hs: modes.some((mode) => COLOR_MODES.includes(mode)),
      temp: modes.includes("color_temp"),
      hsColor: pair(a.hs_color),
      rgb: triple(a.rgb_color),
      kelvin: typeof a.color_temp_kelvin === "number" ? a.color_temp_kelvin : null,
      minKelvin: typeof a.min_color_temp_kelvin === "number" ? a.min_color_temp_kelvin : 2000,
      maxKelvin: typeof a.max_color_temp_kelvin === "number" ? a.max_color_temp_kelvin : 6500,
      white: a.color_mode === "color_temp" || (!modes.some((mode) => COLOR_MODES.includes(mode)) && modes.includes("color_temp")),
    },
    stateObj: state,
  };
}

/**
 * A point on a colour wheel of radius `radius` (centre at 0,0, y down) to
 * [hue, saturation]: hue from the angle (0 = right, clockwise), saturation from
 * the distance to the centre, clamped to the wheel.
 */
export function hsFromPoint(x: number, y: number, radius: number): [number, number] {
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const sat = Math.min(1, Math.hypot(x, y) / radius) * 100;
  return [Math.round(hue), Math.round(sat)];
}

/** Where [hue, saturation] sits on a wheel of radius `radius` (centre at 0,0, y down). */
export function pointFromHs(hue: number, sat: number, radius: number): [number, number] {
  const angle = (hue * Math.PI) / 180;
  const r = (Math.min(100, Math.max(0, sat)) / 100) * radius;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
}

/** An approximate RGB colour for a white temperature, for swatches. */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const t = kelvin / 100;
  const clamp = (n: number) => Math.round(Math.min(255, Math.max(0, n)));
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return [clamp(r), clamp(g), clamp(b)];
}

/** The "Off" mood of a controller, whatever it is called ("Off", "Av", ...). */
export function isOffMood(view: Pick<LightView, "on" | "mood">, mood: string): boolean {
  return !view.on && view.mood === mood;
}

/** Brightness 1..100 % → Home Assistant's `brightness_pct`, clamped and rounded. */
export function brightnessPct(value: number): number {
  return Math.min(100, Math.max(1, Math.round(value)));
}

/**
 * The brightness after one press on a sun: to the next multiple of `step`.
 * Dimming ends at 1 % rather than off.
 */
export function stepBrightness(value: number, direction: 1 | -1, step = 5): number {
  const next = direction > 0 ? (Math.floor(value / step) + 1) * step : (Math.ceil(value / step) - 1) * step;
  return brightnessPct(next);
}

/**
 * The light circuits of a controller: the other lights of the same
 * integration on its device that have no moods themselves, in registry order.
 */
export function findCircuits(hass: HomeAssistant, entityId: string): string[] {
  const entry = hass.entities[entityId];
  if (!entry?.device_id) return [];
  const hasMoods = (id: string) => Array.isArray(hass.states[id]?.attributes.effect_list);
  const others = Object.values(hass.entities)
    .filter(
      (other) =>
        other.device_id === entry.device_id &&
        other.entity_id !== entityId &&
        other.entity_id.startsWith("light.") &&
        (!entry.platform || !other.platform || other.platform === entry.platform) &&
        hass.states[other.entity_id] !== undefined,
    )
    .map((other) => other.entity_id);
  // Beside a light with moods, one without them is a circuit itself.
  if (!hasMoods(entityId) && others.some(hasMoods)) return [];
  return others.filter((id) => !hasMoods(id));
}

/** The full page shows all the light has: a plain colour light has more in Home Assistant's dialog. */
export function hasFullPage(hass: HomeAssistant, entityId: string): boolean {
  if (findCircuits(hass, entityId).length) return true;
  const modes = hass.states[entityId]?.attributes.supported_color_modes;
  return !Array.isArray(modes) || modes.every((mode) => mode === "onoff" || mode === "brightness");
}

/** Short circuit names: the shared prefix ("Light controller Kitchen …") is dropped. */
export function circuitNames(hass: HomeAssistant, ids: string[]): string[] {
  const names = ids.map(
    (id) => hass.entities[id]?.name || String(hass.states[id]?.attributes.friendly_name ?? id),
  );
  return stripCommonPrefix(names);
}

/**
 * The white circle runs from cold at the top to warm at the bottom, as in the
 * Loxone app: a height `y` (0 at the top) in a circle of `height` to kelvin.
 */
export function kelvinFromY(y: number, height: number, minKelvin: number, maxKelvin: number): number {
  const t = Math.min(1, Math.max(0, y / height));
  return Math.round((maxKelvin - t * (maxKelvin - minKelvin)) / 50) * 50;
}

/** Where a white temperature sits in the white circle, 0 (top) .. 1 (bottom). */
export function yFromKelvin(kelvin: number, minKelvin: number, maxKelvin: number): number {
  if (maxKelvin <= minKelvin) return 0.5;
  return Math.min(1, Math.max(0, (maxKelvin - kelvin) / (maxKelvin - minKelvin)));
}
