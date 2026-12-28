import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  TemperatureChanges,
  modeRange,
  stepStored,
  storedValues,
  supportsTemperatures,
  temperatureRows,
} from "../src/room-controller/temperatures";
import type { HomeAssistant } from "../src/types";

const ENTITY = "climate.bathroom";
/** As PyLoxone 0.15.0 reports them. */
const ATTRIBUTES = {
  comfort_temperature: 22,
  comfort_temperature_cool: 25,
  absent_min_offset: 3,
  absent_max_offset: 2,
  frost_protect_temperature: 7,
  heat_protect_temperature: 32,
};
const RANGE = { minTemp: 5, maxTemp: 40, step: 0.5 };

const hass = (attributes: Record<string, unknown>, service = true, platform = "loxone") =>
  ({
    states: { [ENTITY]: { entity_id: ENTITY, state: "auto", attributes } },
    entities: { [ENTITY]: { entity_id: ENTITY, platform } },
    services: { loxone: service ? { set_temperature_setting: {} } : {} },
  }) as unknown as HomeAssistant;

describe("stored temperatures", () => {
  it("shows eco as a temperature", () => {
    const rows = temperatureRows(storedValues(ATTRIBUTES));
    expect(rows.map((r) => [r.key, r.temperature])).toEqual([
      ["comfort_heating", 22],
      ["eco_heating_offset", 19],
      ["frost_protection", 7],
      ["comfort_cooling", 25],
      ["eco_cooling_offset", 27],
      ["heat_protection", 32],
    ]);
  });

  it("leaves out what the Miniserver does not report", () => {
    const { comfort_temperature_cool: _, heat_protect_temperature: __, ...older } = ATTRIBUTES;
    expect(temperatureRows(storedValues(older)).map((r) => r.key)).toEqual(["comfort_heating", "eco_heating_offset", "frost_protection"]);
  });

  it("leaves out comfort and eco for what the room cannot do, as the app", () => {
    const heating = temperatureRows(storedValues(ATTRIBUTES), ["auto", "off", "heat"]);
    expect(heating.map((r) => r.key)).toEqual(["comfort_heating", "eco_heating_offset", "frost_protection", "heat_protection"]);
    expect(modeRange("comfort", heating)).toEqual({ min: 22, max: null });
    expect(modeRange("building_protection", heating)).toEqual({ min: 7, max: 32 });
    const both = temperatureRows(storedValues(ATTRIBUTES), ["auto", "off", "heat", "cool", "heat_cool"]);
    expect(both).toHaveLength(6);
    expect(modeRange("eco", both)).toEqual({ min: 19, max: 27 });
  });

  it("needs the action, a Loxone entity and the values", () => {
    expect(supportsTemperatures(hass(ATTRIBUTES), ENTITY)).toBe(true);
    expect(supportsTemperatures(hass(ATTRIBUTES, false), ENTITY)).toBe(false);
    expect(supportsTemperatures(hass(ATTRIBUTES, true, "template"), ENTITY)).toBe(false);
    expect(supportsTemperatures(hass({}), ENTITY)).toBe(false);
  });

  it("steps the temperature, and for eco the offset the right way", () => {
    const values = storedValues(ATTRIBUTES);
    expect(stepStored("comfort_heating", values, 1, RANGE)).toBe(22.5);
    expect(stepStored("eco_heating_offset", values, 1, RANGE)).toBe(2.5);
    expect(stepStored("eco_heating_offset", values, -1, RANGE)).toBe(3.5);
    expect(stepStored("eco_cooling_offset", values, 1, RANGE)).toBe(2.5);
    expect(stepStored("eco_cooling_offset", values, -1, RANGE)).toBe(1.5);
  });

  it("stops at the ends of the range and 0.5 from comfort", () => {
    const values = { comfort_heating: 22, eco_heating_offset: 0.5, frost_protection: 5 };
    expect(stepStored("eco_heating_offset", values, 1, RANGE)).toBe(0.5);
    expect(stepStored("eco_heating_offset", { ...values, eco_heating_offset: 0.8 }, 1, RANGE)).toBe(0.5);
    expect(stepStored("frost_protection", values, -1, RANGE)).toBe(5);
    expect(stepStored("heat_protection", values, 1, RANGE)).toBeNull();
  });
});

describe("temperature changes", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const reported = storedValues(ATTRIBUTES);
  const setup = (send = vi.fn(async () => undefined as unknown)) => ({ send, changes: new TemperatureChanges(send, () => undefined) });

  it("sends several taps as one change and keeps it until it is reported", () => {
    const { send, changes } = setup();
    changes.set(ENTITY, "comfort_heating", 22.5);
    vi.advanceTimersByTime(1000);
    changes.set(ENTITY, "comfort_heating", 23);
    vi.advanceTimersByTime(1000);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(send.mock.calls).toEqual([[ENTITY, "comfort_heating", 23]]);
    changes.confirm(ENTITY, reported);
    expect(changes.values(ENTITY, reported).comfort_heating).toBe(23);
    expect(changes.values("climate.hallway", reported).comfort_heating).toBe(22);
    changes.confirm(ENTITY, { ...reported, comfort_heating: 23 });
    vi.advanceTimersByTime(10_000);
    expect(changes.failed(ENTITY)).toBe(false);
    expect(changes.values(ENTITY, reported).comfort_heating).toBe(22);
  });

  it("takes a change back when the controller never reports it", () => {
    const { changes } = setup();
    changes.set(ENTITY, "frost_protection", 8);
    vi.advanceTimersByTime(1200 + 8000);
    expect(changes.values(ENTITY, reported).frost_protection).toBe(7);
    expect(changes.failed(ENTITY)).toBe(true);
    changes.set(ENTITY, "frost_protection", 8);
    expect(changes.failed(ENTITY)).toBe(false);
  });

  it("takes a refused change back at once", async () => {
    const { changes } = setup(vi.fn(async () => Promise.reject(new Error("refused"))));
    changes.set(ENTITY, "frost_protection", 8);
    await vi.advanceTimersByTimeAsync(1200);
    expect(changes.failed(ENTITY)).toBe(true);
  });

  it("sends what waits when the card goes away, once", () => {
    const { send, changes } = setup();
    changes.set(ENTITY, "comfort_heating", 23);
    changes.flush();
    vi.advanceTimersByTime(1200);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
