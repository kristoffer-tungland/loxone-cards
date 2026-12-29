/**
 * The temperatures stored in the room controller: comfort, eco, and frost and
 * heat protection. Unlike a mode or a setpoint they apply from now on.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { HomeAssistant } from "../types";

export type TemperatureKey =
  | "comfort_heating"
  | "eco_heating_offset"
  | "frost_protection"
  | "comfort_cooling"
  | "eco_cooling_offset"
  | "heat_protection";

interface Setting {
  /** The name PyLoxone's `set_temperature_setting` uses. */
  key: TemperatureKey;
  /** Where the climate entity reports the value. */
  attribute: string;
  group: "heating" | "cooling";
  /** Eco is stored as the distance to this comfort temperature, below (-1) or above (1) it. */
  comfort?: { key: TemperatureKey; sign: 1 | -1 };
}

const SETTINGS: Setting[] = [
  { key: "comfort_heating", attribute: "comfort_temperature", group: "heating" },
  { key: "eco_heating_offset", attribute: "absent_min_offset", group: "heating", comfort: { key: "comfort_heating", sign: -1 } },
  { key: "frost_protection", attribute: "frost_protect_temperature", group: "heating" },
  { key: "comfort_cooling", attribute: "comfort_temperature_cool", group: "cooling" },
  { key: "eco_cooling_offset", attribute: "absent_max_offset", group: "cooling", comfort: { key: "comfort_cooling", sign: 1 } },
  { key: "heat_protection", attribute: "heat_protect_temperature", group: "cooling" },
];

/** The Miniserver refuses eco closer than this to the comfort temperature. */
const MIN_ECO_OFFSET = 0.5;

/** Stored values by setting: temperatures, and offsets for eco. */
export type StoredValues = Partial<Record<TemperatureKey, number>>;

export interface TemperatureRow {
  key: TemperatureKey;
  group: "heating" | "cooling";
  /** The temperature to show, also for eco. */
  temperature: number;
}

/** What the controller reports; older Miniservers leave some out. */
export function storedValues(attributes: Record<string, unknown>): StoredValues {
  const values: StoredValues = {};
  for (const { key, attribute } of SETTINGS) {
    const value = attributes[attribute];
    if (typeof value === "number" && Number.isFinite(value)) values[key] = value;
  }
  return values;
}

function temperatureOf(setting: Setting, values: StoredValues): number | null {
  const value = values[setting.key];
  if (value === undefined) return null;
  if (!setting.comfort) return value;
  const comfort = values[setting.comfort.key];
  return comfort === undefined ? null : comfort + setting.comfort.sign * value;
}

/**
 * As the app: a room that only heats has no comfort and eco temperature for
 * cooling (and the other way round), but always both protections.
 */
export function temperatureRows(values: StoredValues, hvacModes: string[] = []): TemperatureRow[] {
  const heats = hvacModes.includes("heat");
  const cools = hvacModes.includes("cool");
  const used = (setting: Setting) =>
    setting.key.endsWith("_protection") || heats === cools || (setting.group === "heating" ? heats : cools);
  return SETTINGS.filter(used).flatMap((setting) => {
    const temperature = temperatureOf(setting, values);
    return temperature === null ? [] : [{ key: setting.key, group: setting.group, temperature }];
  });
}

/** The settings behind the lower and the upper limit of a mode. */
export const LIMIT_KEYS = {
  comfort: { min: "comfort_heating", max: "comfort_cooling" },
  eco: { min: "eco_heating_offset", max: "eco_cooling_offset" },
  building_protection: { min: "frost_protection", max: "heat_protection" },
} as const;

/** The range a mode keeps the room in; an end the room does not have is null. */
export function modeRange(
  mode: "comfort" | "eco" | "building_protection",
  rows: TemperatureRow[],
): { min: number | null; max: number | null } {
  const keys = LIMIT_KEYS[mode];
  const find = (key: TemperatureKey) => rows.find((row) => row.key === key)?.temperature ?? null;
  return { min: find(keys.min), max: find(keys.max) };
}

/** PyLoxone 0.15.0 and newer can change the stored temperatures. */
export function supportsTemperatures(hass: HomeAssistant, entityId: string): boolean {
  const platform = hass.entities[entityId]?.platform;
  return (
    Boolean(hass.services?.loxone?.set_temperature_setting) &&
    (!platform || platform === "loxone") &&
    temperatureRows(storedValues(hass.states[entityId]?.attributes ?? {})).length > 0
  );
}

/** The stored value one step warmer or colder; the same value at the end of the range. */
export function stepStored(
  key: TemperatureKey,
  values: StoredValues,
  direction: 1 | -1,
  range: { minTemp: number; maxTemp: number; step: number },
): number | null {
  const setting = SETTINGS.find((s) => s.key === key)!;
  const temperature = temperatureOf(setting, values);
  const stored = values[key];
  if (temperature === null || stored === undefined) return null;
  const next = temperature + direction * range.step;
  if (direction > 0 ? next > range.maxTemp : next < range.minTemp) return stored;
  const value = Number((stored + (setting.comfort?.sign ?? 1) * direction * range.step).toFixed(2));
  // Towards the comfort temperature eco stops at the smallest distance.
  if (setting.comfort && value < stored && value < MIN_ECO_OFFSET) return Math.min(stored, MIN_ECO_OFFSET);
  return value;
}

const SEND_DELAY_MS = 1200;
/** How long the controller has to report a new value. */
const CONFIRM_MS = 8000;

interface Change {
  entity: string;
  key: TemperatureKey;
  value: number;
  sent: boolean;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Values changed on the card: shown at once, sent after a short pause, and
 * dropped when the controller reports them, or has not done so in time.
 */
export class TemperatureChanges {
  private _changes = new Map<string, Change>();
  private _failed?: string;

  constructor(
    private _send: (entity: string, setting: TemperatureKey, value: number) => Promise<unknown> | undefined,
    private _changed: () => void,
  ) {}

  /** The reported values with the changes on top. */
  values(entity: string, reported: StoredValues): StoredValues {
    const values = { ...reported };
    for (const change of this._changes.values()) {
      if (change.entity === entity && reported[change.key] !== undefined) values[change.key] = change.value;
    }
    return values;
  }

  /** The controller did not take the last change of this room. */
  failed(entity: string): boolean {
    return this._failed === entity;
  }

  /** The message has been seen. */
  clearFailed(): void {
    this._failed = undefined;
  }

  set(entity: string, key: TemperatureKey, value: number): void {
    const id = `${entity}/${key}`;
    this._failed = undefined;
    clearTimeout(this._changes.get(id)?.timer);
    const change: Change = { entity, key, value, sent: false, timer: setTimeout(() => this._submit(id, change), SEND_DELAY_MS) };
    this._changes.set(id, change);
    this._changed();
  }

  /** Call with every new state of the controller. */
  confirm(entity: string, reported: StoredValues): void {
    for (const [id, change] of this._changes) {
      const value = reported[change.key];
      if (change.entity !== entity || !change.sent || value === undefined || Math.abs(value - change.value) > 0.01) continue;
      clearTimeout(change.timer);
      this._changes.delete(id);
    }
  }

  /** Send what still waits, as the card goes away. */
  flush(): void {
    for (const [id, change] of this._changes) {
      if (!change.sent) this._submit(id, change);
    }
  }

  private _submit(id: string, change: Change): void {
    clearTimeout(change.timer);
    change.sent = true;
    const drop = () => {
      clearTimeout(change.timer);
      // A newer change may have taken its place.
      if (this._changes.get(id) !== change) return;
      this._changes.delete(id);
      this._failed = change.entity;
      this._changed();
    };
    change.timer = setTimeout(drop, CONFIRM_MS);
    this._send(change.entity, change.key, change.value)?.catch(drop);
    // Tapped back to what the controller has: no new state will come to confirm it.
    this._changed();
  }
}
