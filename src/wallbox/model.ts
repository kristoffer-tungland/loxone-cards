/**
 * View model for Loxone's Wallbox Gen. 2 (`Wallbox2`). PyLoxone gives one
 * entity per part on one device: a switch that allows charging, a select with
 * the charging modes, a number with the manual limit and binary sensors.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable, valueSpec, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

/** The card's entity is the switch, which every wallbox has. */
export const isWallbox = (hass: HomeAssistant, { entity_id: id, attributes: a }: HassEntityState): boolean =>
  id.startsWith("switch.") && hass.entities[id]?.platform === "loxone" && a.device_type === "Wallbox2";

/** Loxone's id of the manual mode, whose limit is the number. */
const MANUAL = 99;

export interface WallboxParts {
  mode?: HassEntityState;
  limit?: HassEntityState;
  connected?: HassEntityState;
  charging?: HassEntityState;
}

/** By kind, never by name; load shedding and phase switching have no kind, so they are left out. */
export function wallboxParts(hass: HomeAssistant, id: string): WallboxParts {
  const device = hass.entities[id]?.device_id;
  const all = device
    ? Object.values(hass.entities)
        .filter((entry) => entry.device_id === device && entry.platform === "loxone")
        .flatMap((entry) => hass.states[entry.entity_id] ?? [])
        .filter((item) => item.attributes.device_type === "Wallbox2")
    : [];
  const find = (domain: string, kind?: string) =>
    all.find((item) => item.entity_id.startsWith(`${domain}.`) && (!kind || item.attributes.device_class === kind));
  return {
    mode: find("select"),
    limit: find("number"),
    connected: find("binary_sensor", "plug"),
    charging: find("binary_sensor", "battery_charging"),
  };
}

export interface WallboxView {
  allowed: boolean;
  status: StringKey;
  charging: boolean;
  /** Null without a sensor for it. */
  connected: boolean | null;
  modes: string[];
  mode: string | null;
  manual: boolean;
  limit: { value: number | null; min: number; max: number; unit: string } | null;
}

const isOn = (stateObj: HassEntityState | undefined): boolean | null =>
  stateObj?.state === "on" ? true : stateObj?.state === "off" ? false : null;

export function wallboxView(stateObj: HassEntityState, parts: WallboxParts): WallboxView {
  const allowed = stateObj.state === "on";
  const charging = isOn(parts.charging) === true;
  const connected = isOn(parts.connected);
  const { mode, limit } = parts;
  const spec = limit && isAvailable(limit) ? valueSpec(limit) : null;
  const usable = mode && isAvailable(mode) ? mode : undefined;
  return {
    allowed,
    charging,
    connected,
    status: charging
      ? "wb_charging"
      : connected
        ? "wb_connected"
        : connected === false
          ? "wb_not_connected"
          : allowed
            ? "wb_allowed"
            : "wb_not_allowed",
    modes: usable && Array.isArray(usable.attributes.options) ? usable.attributes.options.map(String) : [],
    mode: usable && usable.state !== "unknown" ? usable.state : null,
    manual: usable?.attributes.mode_id === MANUAL,
    limit: spec ? { value: spec.value, min: spec.min, max: spec.max, unit: spec.unit } : null,
  };
}

export const allowCall = (id: string, on: boolean): ServiceCall => ({
  domain: "switch",
  service: on ? "turn_on" : "turn_off",
  data: { entity_id: id },
});

export const modeCall = (id: string, option: string): ServiceCall => ({
  domain: "select",
  service: "select_option",
  data: { entity_id: id, option },
});

/** Loxone goes to the manual mode with it. */
/** PyLoxone names the switch after the block and what it does: "Garage Charging allowed". */
export const blockName = (name: string): string => name.replace(/ Charging allowed$/i, "");

export const limitCall = (id: string, value: number): ServiceCall => ({
  domain: "number",
  service: "set_value",
  data: { entity_id: id, value },
});

/** Half a kilowatt at a time. */
export function stepLimit({ value, min, max }: { value: number | null; min: number; max: number }, direction: 1 | -1): number {
  const from = value ?? min;
  // Loxone can report 0 while no limit was set: less than that is not more.
  if (direction < 0 && from <= min) return from;
  const next = direction > 0 ? Math.floor(from * 2 + 1.001) / 2 : Math.ceil(from * 2 - 1.001) / 2;
  return Math.min(max, Math.max(min, next));
}
