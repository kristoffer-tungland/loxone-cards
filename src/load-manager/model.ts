/**
 * Builds the view model of a Loxone Load Manager from Home Assistant state.
 *
 * The entities come from PyLoxone's `LoadManager` support. Every entity has a
 * `state_key` attribute naming the Loxone state it follows (`currentPower`,
 * `lockedLoads`, ...); the per-load binary sensors also carry `load_id`,
 * `load_name`, `load_power` and `load_analog`. Entity names follow the
 * configured mode, so the card never relies on them.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { HassEntityState, HomeAssistant } from "../types";

export const LOAD_MANAGER_TYPE = "LoadManager";

export type LoadStatus = "locked" | "reduced" | "active" | "inactive" | "unknown";

export interface LoadView {
  id: number;
  name: string;
  /** Configured maximum power of the load in kW. */
  power: number | null;
  analog: boolean;
  status: LoadStatus;
  /** Entity opened when the row is tapped. */
  entityId: string;
  locked: boolean | null;
  active: boolean | null;
  reduced: boolean | null;
}

export interface LoadManagerView {
  name: string;
  /** Power drawn now, in kW. */
  power: number | null;
  /** Which Loxone value `power` is (for its label). */
  powerKind: "average" | "current";
  /** Instant power when `power` is an average (Peak Overload mode). */
  instantPower: number | null;
  maxPower: number | null;
  availablePower: number | null;
  maxPowerExceeded: boolean | null;
  lockedCount: number | null;
  loads: LoadView[];
  /** Entity ids by Loxone state key, for more-info and history. */
  entities: Partial<Record<string, string>>;
  missing: boolean;
}

export interface LoadManagerSource {
  /** Device id of the Load Manager (from the device registry). */
  device?: string;
  /** Explicit entities by Loxone state key; override what the device has. */
  entities?: Partial<Record<string, string>>;
}

const toNumber = (state: HassEntityState | undefined): number | null => {
  if (!state) return null;
  const value = Number.parseFloat(state.state);
  return Number.isFinite(value) ? value : null;
};

const toBool = (state: HassEntityState | undefined): boolean | null => {
  if (!state) return null;
  if (state.state === "on") return true;
  if (state.state === "off") return false;
  return null;
};

const attr = <T>(state: HassEntityState, key: string): T | undefined =>
  state.attributes[key] as T | undefined;

/** All entity ids of a device, in registry order. */
export function deviceEntities(hass: HomeAssistant, deviceId: string): string[] {
  return Object.values(hass.entities)
    .filter((entry) => entry.device_id === deviceId)
    .map((entry) => entry.entity_id);
}

/** Devices that have at least one Load Manager entity with a state. */
export function findLoadManagerDevices(hass: HomeAssistant): string[] {
  const devices = new Set<string>();
  for (const entry of Object.values(hass.entities)) {
    const state = hass.states[entry.entity_id];
    if (entry.device_id && state && attr(state, "device_type") === LOAD_MANAGER_TYPE) {
      devices.add(entry.device_id);
    }
  }
  return [...devices];
}

/** Short device name: user name first, then the integration's name. */
export function deviceName(hass: HomeAssistant, deviceId: string | undefined): string {
  const device = deviceId ? hass.devices[deviceId] : undefined;
  return device?.name_by_user || device?.name || "Load Manager";
}

export function buildLoadManagerView(
  hass: HomeAssistant,
  source: LoadManagerSource,
): LoadManagerView {
  const byKey: Partial<Record<string, string>> = {};
  const loads = new Map<number, LoadView>();

  const ids = source.device ? deviceEntities(hass, source.device) : [];
  for (const entityId of ids) {
    const state = hass.states[entityId];
    if (!state || attr(state, "device_type") !== LOAD_MANAGER_TYPE) continue;
    const key = attr<string>(state, "state_key");
    if (!key) continue;
    const loadId = attr<number>(state, "load_id");
    if (typeof loadId === "number") {
      const load = loads.get(loadId) ?? {
        id: loadId,
        name: attr<string>(state, "load_name") || `Load ${loadId + 1}`,
        power: typeof attr(state, "load_power") === "number" ? attr<number>(state, "load_power")! : null,
        analog: Boolean(attr(state, "load_analog")),
        status: "unknown" as LoadStatus,
        entityId,
        locked: null,
        active: null,
        reduced: null,
      };
      const value = toBool(state);
      if (key === "lockedLoads") load.locked = value;
      else if (key === "statusLoads") {
        load.active = value;
        load.entityId = entityId; // the running state is the most useful history
      } else if (key === "reducedLoads") load.reduced = value;
      loads.set(loadId, load);
    } else {
      byKey[key] = entityId;
    }
  }
  Object.assign(byKey, source.entities ?? {});

  const get = (key: string) => {
    const id = byKey[key];
    return id ? hass.states[id] : undefined;
  };

  // In "Peak Overload" mode currentPower is an average and peakOverloadPower
  // the instant value; the Loxone app shows the average as the main value.
  const peakOverload = toNumber(get("peakOverloadPower"));
  const current = toNumber(get("currentPower"));
  const powerKind = peakOverload !== null ? "average" : "current";

  const loadList = [...loads.values()]
    .sort((a, b) => a.id - b.id)
    .map((load) => ({ ...load, status: loadStatus(load) }));

  const hasAny = Object.keys(byKey).length > 0 || loadList.length > 0;
  return {
    name: deviceName(hass, source.device),
    power: current,
    powerKind,
    instantPower: peakOverload,
    maxPower: toNumber(get("maxPower")),
    availablePower: toNumber(get("availablePower")),
    maxPowerExceeded: toBool(get("maxPowerExceeded")),
    lockedCount: toNumber(get("lockedLoads")),
    loads: loadList,
    entities: byKey,
    missing: !hasAny,
  };
}

export function loadStatus(load: Pick<LoadView, "locked" | "active" | "reduced">): LoadStatus {
  if (load.locked) return "locked";
  if (load.reduced) return "reduced";
  if (load.active === true) return "active";
  if (load.active === false || load.locked === false) return "inactive";
  return "unknown";
}

/** Whether the load runs now, if at reduced power; a locked load does not. */
export function isRunning(load: Pick<LoadView, "status">): boolean {
  return load.status === "active" || load.status === "reduced";
}

/** Fill of the bar, 0..1, and the share of the bar that is the warning zone. */
export function barFill(power: number | null, max: number | null): number {
  if (power === null || max === null || max <= 0) return 0;
  return Math.min(Math.max(power / max, 0), 1);
}

/** What the small layouts show under the power: an alert before the power still available. */
export function smallNotice(
  view: Pick<LoadManagerView, "maxPowerExceeded" | "lockedCount">,
): "exceeded" | "locked" | "available" {
  if (view.maxPowerExceeded) return "exceeded";
  return view.lockedCount ? "locked" : "available";
}

/** Severity of the current load against the maximum, as the bar colours it. */
export function severity(power: number | null, max: number | null): "ok" | "warning" | "critical" {
  const fill = barFill(power, max);
  if (power !== null && max !== null && power >= max) return "critical";
  return fill >= 0.8 ? "warning" : "ok";
}
