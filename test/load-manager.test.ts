import { describe, expect, it } from "vitest";

import { formatKw, language, localize } from "../src/localize";
import {
  barFill,
  buildLoadManagerView,
  findLoadManagerDevices,
  isRunning,
  loadStatus,
  severity,
  smallNotice,
} from "../src/load-manager/model";
import { stripCommonPrefix } from "../src/load-manager/names";
import type { HassEntityState, HomeAssistant } from "../src/types";

const DEVICE = "device-1";

function state(entity_id: string, value: string, attributes: Record<string, unknown>): HassEntityState {
  return {
    entity_id,
    state: value,
    attributes: { device_type: "LoadManager", platform: "loxone", ...attributes },
    last_changed: "",
    last_updated: "",
  };
}

/** A Load Manager as PyLoxone exposes it, in "Peak Overload" mode. */
function hass(overrides: Partial<Record<string, string>> = {}): HomeAssistant {
  const states: HassEntityState[] = [
    state("sensor.lm_average", overrides.average ?? "6.03", { state_key: "currentPower" }),
    state("sensor.lm_current", overrides.current ?? "5.99", { state_key: "peakOverloadPower" }),
    state("sensor.lm_available", "10.17", { state_key: "availablePower" }),
    state("sensor.lm_max", "9.5", { state_key: "maxPower" }),
    state("sensor.lm_locked", overrides.locked ?? "1", { state_key: "lockedLoads" }),
    state("binary_sensor.lm_exceeded", "off", { state_key: "maxPowerExceeded" }),
    state("binary_sensor.car_locked", "off", {
      state_key: "lockedLoads", load_id: 0, load_name: "Load lock car", load_power: 5.7, load_analog: true,
    }),
    state("binary_sensor.car_active", "off", {
      state_key: "statusLoads", load_id: 0, load_name: "Load lock car", load_power: 5.7, load_analog: true,
    }),
    state("binary_sensor.car_reduced", "on", {
      state_key: "reducedLoads", load_id: 0, load_name: "Load lock car", load_power: 5.7, load_analog: true,
    }),
    state("binary_sensor.water_locked", "on", {
      state_key: "lockedLoads", load_id: 1, load_name: "Load lock water heater", load_power: 3,
    }),
    state("binary_sensor.water_active", "off", {
      state_key: "statusLoads", load_id: 1, load_name: "Load lock water heater", load_power: 3,
    }),
    state("binary_sensor.floor_locked", "off", {
      state_key: "lockedLoads", load_id: 2, load_name: "Load lock floor", load_power: 1.37,
    }),
    state("binary_sensor.floor_active", "on", {
      state_key: "statusLoads", load_id: 2, load_name: "Load lock floor", load_power: 1.37,
    }),
  ];
  const other = { ...state("sensor.other", "1", {}), attributes: { device_type: "Meter" } };
  return {
    states: Object.fromEntries([...states, other].map((s) => [s.entity_id, s])),
    entities: Object.fromEntries([
      ...states.map((s) => [s.entity_id, { entity_id: s.entity_id, device_id: DEVICE }]),
      ["sensor.other", { entity_id: "sensor.other", device_id: "device-2" }],
    ]),
    devices: { [DEVICE]: { id: DEVICE, name: "Load management" } },
    locale: { language: "nb" },
  };
}

describe("buildLoadManagerView", () => {
  it("reads the power values by state key", () => {
    const view = buildLoadManagerView(hass(), { device: DEVICE });
    expect(view.missing).toBe(false);
    expect(view.name).toBe("Load management");
    expect(view.power).toBe(6.03);
    expect(view.powerKind).toBe("average");
    expect(view.instantPower).toBe(5.99);
    expect(view.maxPower).toBe(9.5);
    expect(view.availablePower).toBe(10.17);
    expect(view.lockedCount).toBe(1);
    expect(view.maxPowerExceeded).toBe(false);
  });

  it("counts active and reduced loads as running, not locked ones", () => {
    const { loads } = buildLoadManagerView(hass(), { device: DEVICE });
    expect(loads.filter(isRunning).map((load) => load.status)).toEqual(["reduced", "active"]);
  });

  it("groups the per-load sensors into loads, sorted by id", () => {
    const view = buildLoadManagerView(hass(), { device: DEVICE });
    expect(view.loads.map((load) => [load.id, load.status])).toEqual([
      [0, "reduced"],
      [1, "locked"],
      [2, "active"],
    ]);
    expect(view.loads[0]).toMatchObject({ name: "Load lock car", power: 5.7, analog: true });
    // tapping a load opens its running state
    expect(view.loads[2].entityId).toBe("binary_sensor.floor_active");
  });

  it("treats a missing instant value as current power", () => {
    const h = hass();
    delete h.states["sensor.lm_current"];
    const view = buildLoadManagerView(h, { device: DEVICE });
    expect(view.powerKind).toBe("current");
    expect(view.instantPower).toBeNull();
  });

  it("keeps unavailable values empty", () => {
    const view = buildLoadManagerView(hass({ average: "unavailable", locked: "unknown" }), {
      device: DEVICE,
    });
    expect(view.power).toBeNull();
    expect(view.lockedCount).toBeNull();
  });

  it("lets explicit entities override the device", () => {
    const view = buildLoadManagerView(hass(), {
      device: DEVICE,
      entities: { currentPower: "sensor.lm_current" },
    });
    expect(view.power).toBe(5.99);
  });

  it("works with explicit entities only", () => {
    const view = buildLoadManagerView(hass(), {
      entities: { currentPower: "sensor.lm_average", maxPower: "sensor.lm_max" },
    });
    expect(view.missing).toBe(false);
    expect(view.power).toBe(6.03);
    expect(view.loads).toEqual([]);
  });

  it("reports a device without Load Manager entities as missing", () => {
    expect(buildLoadManagerView(hass(), { device: "device-2" }).missing).toBe(true);
    expect(buildLoadManagerView(hass(), {}).missing).toBe(true);
  });
});

describe("helpers", () => {
  it("finds Load Manager devices", () => {
    expect(findLoadManagerDevices(hass())).toEqual([DEVICE]);
  });

  it("derives the load status", () => {
    expect(loadStatus({ locked: true, active: true, reduced: null })).toBe("locked");
    expect(loadStatus({ locked: false, active: null, reduced: true })).toBe("reduced");
    expect(loadStatus({ locked: false, active: true, reduced: null })).toBe("active");
    expect(loadStatus({ locked: false, active: null, reduced: null })).toBe("inactive");
    expect(loadStatus({ locked: null, active: null, reduced: null })).toBe("unknown");
  });

  it("computes the bar fill and severity", () => {
    expect(barFill(4.75, 9.5)).toBe(0.5);
    expect(barFill(12, 9.5)).toBe(1);
    expect(barFill(null, 9.5)).toBe(0);
    expect(barFill(1, 0)).toBe(0);
    expect(severity(4, 9.5)).toBe("ok");
    expect(severity(8, 9.5)).toBe("warning");
    expect(severity(9.5, 9.5)).toBe("critical");
  });

  it("strips the prefix all load names share", () => {
    expect(stripCommonPrefix(["Load lock car", "Load lock floor heating bathroom"])).toEqual([
      "Car",
      "Floor heating bathroom",
    ]);
    expect(stripCommonPrefix(["Car", "Water heater"])).toEqual(["Car", "Water heater"]);
    // never strips a whole name
    expect(stripCommonPrefix(["Heater", "Heater bathroom"])).toEqual(["Heater", "Heater bathroom"]);
    expect(stripCommonPrefix(["Only one"])).toEqual(["Only one"]);
  });

  it("localizes to Norwegian and English", () => {
    expect(language({ locale: { language: "nb" } })).toBe("nb");
    expect(language({ locale: { language: "de" } })).toBe("en");
    expect(localize({ locale: { language: "nb" } }, "locked_loads", { count: 2 })).toBe("2 sperret");
    expect(localize(undefined, "available")).toBe("available");
    expect(formatKw({ locale: { language: "en" } }, 9.5)).toBe("9.50 kW");
    expect(formatKw({ locale: { language: "nb" } }, 10.17)).toBe("10,17 kW");
    expect(formatKw(undefined, null)).toBe("– kW");
  });
});

describe("small layouts", () => {
  it("shows an alert before the available power", () => {
    expect(smallNotice({ maxPowerExceeded: true, lockedCount: 2 })).toBe("exceeded");
    expect(smallNotice({ maxPowerExceeded: false, lockedCount: 2 })).toBe("locked");
    expect(smallNotice({ maxPowerExceeded: false, lockedCount: 0 })).toBe("available");
    expect(smallNotice({ maxPowerExceeded: null, lockedCount: null })).toBe("available");
  });
});
