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
  /** Brightness 0..100, or null when off or not dimmable. */
  brightness: number | null;
  dimmable: boolean;
  stateObj: HassEntityState;
}

const DIMMABLE_MODES = ["brightness", "color_temp", "hs", "xy", "rgb", "rgbw", "rgbww", "white"];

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
    stateObj: state,
  };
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
 * The light circuits of a controller: the other lights of the same
 * integration on its device that have no moods themselves, in registry order.
 */
export function findCircuits(hass: HomeAssistant, entityId: string): string[] {
  const entry = hass.entities[entityId];
  if (!entry?.device_id) return [];
  return Object.values(hass.entities)
    .filter(
      (other) =>
        other.device_id === entry.device_id &&
        other.entity_id !== entityId &&
        other.entity_id.startsWith("light.") &&
        (!entry.platform || !other.platform || other.platform === entry.platform) &&
        hass.states[other.entity_id] !== undefined &&
        !Array.isArray(hass.states[other.entity_id].attributes.effect_list),
    )
    .map((other) => other.entity_id);
}

/** Short circuit names: the shared prefix ("Light controller Kitchen …") is dropped. */
export function circuitNames(hass: HomeAssistant, ids: string[]): string[] {
  const names = ids.map(
    (id) => hass.entities[id]?.name || String(hass.states[id]?.attributes.friendly_name ?? id),
  );
  return stripCommonPrefix(names);
}
