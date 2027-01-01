/**
 * View model for Loxone's ventilation (`Ventilation`), which PyLoxone gives as
 * a fan, with sensors on the same device. A speed or a mode set from Home
 * Assistant runs as Loxone's manual timer, for an hour.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

export const isVentilation = (hass: HomeAssistant, { entity_id: id, attributes: a }: HassEntityState): boolean =>
  id.startsWith("fan.") && hass.entities[id]?.platform === "loxone" && a.device_type === "Fan";

/** PyLoxone's own preset, which ends a timer. */
const AUTO = "Auto";

export interface VentilationView {
  /** In percent; null while it is not known. */
  speed: number | null;
  mode: string | null;
  modes: string[];
  /** The preset that hands the control back to Loxone. */
  auto: string | null;
  presence: HassEntityState | null;
  /** In the order of the app, without those that have no value. */
  values: Array<{ label: StringKey; entityId: string }>;
}

const VALUES: Array<[deviceClass: string, label: StringKey]> = [
  ["humidity", "ve_humidity"],
  ["carbon_dioxide", "ve_air"],
  ["temperature", "ve_outdoor"],
];

/** The block's sensors: those of PyLoxone on the device of the fan. */
export function ventilationSensors(hass: HomeAssistant, fan: string): HassEntityState[] {
  const device = hass.entities[fan]?.device_id;
  if (!device) return [];
  return Object.values(hass.entities)
    .filter((entry) => entry.device_id === device && entry.platform === "loxone" && entry.entity_id !== fan)
    .flatMap((entry) => hass.states[entry.entity_id] ?? []);
}

export function ventilationView(hass: HomeAssistant, stateObj: HassEntityState): VentilationView {
  const a = stateObj.attributes;
  const available = isAvailable(stateObj);
  const presets = Array.isArray(a.preset_modes) ? a.preset_modes.map(String) : [];
  const sensors = ventilationSensors(hass, stateObj.entity_id);
  const of = (kind: string) => sensors.find((item) => item.attributes.device_class === kind && isAvailable(item) && item.state !== "unknown");
  return {
    speed: !available ? null : typeof a.percentage === "number" ? a.percentage : stateObj.state === "off" ? 0 : null,
    mode: available && typeof a.preset_mode === "string" ? a.preset_mode : null,
    modes: presets.filter((mode) => mode !== AUTO),
    auto: presets.includes(AUTO) ? AUTO : null,
    presence: of("presence") ?? null,
    values: VALUES.flatMap(([kind, label]) => {
      const found = of(kind);
      return found ? [{ label, entityId: found.entity_id }] : [];
    }),
  };
}

export const speedCall = (id: string, percentage: number): ServiceCall => ({
  domain: "fan",
  service: "set_percentage",
  data: { entity_id: id, percentage },
});

export const modeCall = (id: string, preset_mode: string): ServiceCall => ({
  domain: "fan",
  service: "set_preset_mode",
  data: { entity_id: id, preset_mode },
});

/** The app's words for the air, by its CO₂ in ppm. */
export const airQuality = (ppm: number): StringKey =>
  ppm <= 600 ? "ve_air_ideal" : ppm < 800 ? "ve_air_good" : ppm < 1000 ? "ve_air_ok" : ppm < 1400 ? "ve_air_moderate" : "ve_air_poor";

/** In tens, as the block is no finer than that in use. */
export const stepSpeed = (speed: number, direction: 1 | -1): number =>
  Math.min(100, Math.max(0, direction > 0 ? Math.floor(speed / 10 + 1) * 10 : Math.ceil(speed / 10 - 1) * 10));
