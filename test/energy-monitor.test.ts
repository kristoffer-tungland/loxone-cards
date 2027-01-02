import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fullCardFor } from "../src/full-card/model";
import { flowEntities, stubFlow } from "../src/energy-flow/model";
import { FlowValues, buildMonitorView, isMonitor, wantedNodes, type FlowReply, type Period } from "../src/energy-flow/monitor";
import type { HassEntityState, HomeAssistant } from "../src/types";

const ID = "sensor.monitor";
const node = (uuid: string, type: string, value: number | null = null, extra: Record<string, unknown> = {}) => ({
  uuid, title: uuid, type, icon: null, control_uuid: null, show_rest: false, rest_name: null, value, nodes: [], ...extra,
});
const NODES = [
  node("sun", "Production", 3),
  node("battery", "Storage", -1),
  node("car", "Wallbox", 2, { control_uuid: "meter-car" }),
  node("heat", "Group", 1.5, { show_rest: true, nodes: [node("bath", "Load"), node("hall", "Load")] }),
];
/** As PyLoxone 0.18.0 gives the Energy Flow Monitor. */
const monitor = (attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id: ID,
  state: "2",
  attributes: {
    device_type: "EFM", grid_power: 2, production_power: 3, storage_power: -1, power_unit: "kW",
    price_import: 0.3, price_export: 0.08, show_rest: true, rest_name: null, nodes: NODES, ...attributes,
  },
  last_changed: "", last_updated: "",
});
const hass = (stateObj = monitor()): HomeAssistant => ({
  states: {
    [ID]: stateObj,
    "sensor.car_total": { entity_id: "sensor.car_total", state: "1", attributes: { device_class: "energy" }, last_changed: "", last_updated: "" },
    "sensor.car_power": { entity_id: "sensor.car_power", state: "2", attributes: { device_class: "power" }, last_changed: "", last_updated: "" },
  },
  entities: {
    [ID]: { entity_id: ID, platform: "loxone" },
    "sensor.car_total": { entity_id: "sensor.car_total", device_id: "car" },
    "sensor.car_power": { entity_id: "sensor.car_power", device_id: "car" },
  },
  devices: { car: { id: "car", identifiers: [["loxone", "meter-car"]] } },
  services: { loxone: { get_energy_flow: {} } },
});
const view = (attributes = {}, period: Period = "actual", reply?: FlowReply, showOther = true) => {
  const stateObj = monitor(attributes);
  return buildMonitorView(hass(stateObj), stateObj, { period, reply, showOther });
};
const powers = (nodes: Array<{ id: string; power: number | null }>) => nodes.map(({ id, power }) => [id, power]);

describe("Loxone's Energy Flow Monitor", () => {
  it("is what a new card starts with", () => {
    expect(isMonitor(monitor())).toBe(true);
    expect(isMonitor(monitor({ device_type: "Meter" }))).toBe(false);
    expect(stubFlow(hass())).toEqual({ entity: ID });
    expect(flowEntities({ entity: ID, grid: "sensor.other" })).toEqual([ID]);
    expect(fullCardFor(hass(), ID)?.type).toBe("custom:loxone-energy-flow-card");
  });

  it("shows the sources, the consumers and what they leave", () => {
    const found = view();
    expect([found.grid, found.production, found.storage, found.home]).toEqual([2, 3, -1, 4]);
    expect(powers(found.nodes)).toEqual([["2", 2], ["3", 1.5], ["other", 0.5]]);
    expect(powers(view({}, "actual", undefined, false).nodes)).toEqual([["2", 2], ["3", 1.5]]);
  });

  it("reads watts", () => {
    const found = view({ power_unit: "W", grid_power: 2000, production_power: 500, storage_power: 0, nodes: [node("a", "Load", 250)] });
    expect([found.grid, found.nodes[0].power, found.home]).toEqual([2, 0.25, 2.5]);
  });

  it("knows the grid's meter, and the battery's level from its own sensor before the answer", () => {
    const h = hass(monitor({ nodes: [node("net", "Grid", 2, { control_uuid: "meter-car" }), node("battery", "Storage", -1, { control_uuid: "meter-battery" })] }));
    h.devices.battery = { id: "battery", identifiers: [["loxone", "meter-battery"]] };
    for (const [id, state, device_class] of [["sensor.battery_power", "-1", "power"], ["sensor.battery_level", "15", "battery"]]) {
      h.states[id] = { entity_id: id, state, attributes: { device_class }, last_changed: "", last_updated: "" };
      h.entities[id] = { entity_id: id, device_id: "battery" };
    }
    const reply = { nodes: { battery: { storage: 60 } } };
    const found = () => buildMonitorView(h, h.states[ID], { period: "actual", reply });
    expect(found()).toMatchObject({ gridMeter: "sensor.car_power", soc: 15, levelEntities: ["sensor.battery_level"] });
    h.states["sensor.battery_level"].state = "unavailable";
    expect(found().soc).toBe(60);
  });

  it("does not take a missing value for nothing", () => {
    const found = view({ production_power: null });
    expect([found.home, found.nodes.at(-1)!.power]).toEqual([null, null]);
  });

  it("has no solar or battery without a node or a value for it", () => {
    const found = view({ nodes: [node("a", "Load", 1)], production_power: 0, storage_power: null });
    expect([found.hasProduction, found.hasStorage, found.home]).toEqual([false, false, 2]);
  });

  it("finds the power sensor of a meter by its device", () => {
    expect(view().nodes[0].entityId).toBe("sensor.car_power");
  });

  it("has what is inside a group, and the level, from the answer", () => {
    const reply = { nodes: { battery: { actual: -1, storage: 64 }, heat: { actual: 1.5 }, bath: { actual: 1 }, hall: { actual: 0.25 } } };
    const found = view({}, "actual", reply);
    expect(found.soc).toBe(64);
    expect(powers(found.nodes[1].children)).toEqual([["3.0", 1], ["3.1", 0.25], ["3.other", 0.25]]);
    expect(powers(view().nodes[1].children).map(([, power]) => power)).toEqual([null, null, null]);
  });

  it("has the energy of a period", () => {
    const reply = {
      unit: "Wh",
      values: { Import: 5000, Export: 1000, Production: 8000, Charge: 2000, Discharge: 1500, Consumption: 11500 },
      nodes: { car: { total: 7000, totalNeg: 500 }, heat: { total: 3000 } },
    };
    const found = view({}, "day", reply);
    expect(found.totals).toEqual({ grid: { into: 5, out: 1 }, production: { into: 8, out: null }, storage: { into: 1.5, out: 2 } });
    expect(found.home).toBe(11.5);
    expect(powers(found.nodes)).toEqual([["2", 7], ["3", 3], ["other", 2]]);
    expect(found.nodes[0].back).toBe(0.5);
    // The import is reported as "Discharge" too where there is no battery.
    expect(view({ nodes: [node("a", "Load", 1)] }, "day", reply).hasStorage).toBe(false);
  });

  it("asks only for what the sensor does not have", () => {
    const live = view();
    expect(wantedNodes(live, undefined)).toEqual(["battery"]);
    expect(wantedNodes(live, live.nodes[1])).toEqual(["heat", "bath", "hall"]);
    expect(wantedNodes(view({}, "week"), undefined)).toEqual(["car", "heat"]);
  });
});

describe("asking for the values", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", { hidden: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const setup = (answer: () => Promise<unknown>) => {
    const callService = vi.fn(answer);
    const host = { hass: { ...hass(), callService }, addController: () => undefined, requestUpdate: () => undefined };
    return { callService, values: new FlowValues(host as never) };
  };
  const question = (period: Period, nodes: string[] = []) => ({ entity: ID, period, nodes });

  it("starts once for a question, and repeats it calmly", async () => {
    const { callService, values } = setup(async () => ({ response: { unit: "kWh", nodes: {} } }));
    values.want(question("actual"));
    expect(callService).not.toHaveBeenCalled();
    values.want(question("day"));
    values.want(question("day"));
    await vi.advanceTimersByTimeAsync(0);
    expect(callService).toHaveBeenCalledTimes(1);
    expect(callService).toHaveBeenCalledWith("loxone", "get_energy_flow", { device: ID, period: "day", nodes: [] }, undefined, false, true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(callService).toHaveBeenCalledTimes(2);
    values.want(null);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(callService).toHaveBeenCalledTimes(2);
  });

  it("leaves it to the user to ask again after an error", async () => {
    const { callService, values } = setup(async () => Promise.reject(new Error("locked")));
    values.want(question("day"));
    await vi.advanceTimersByTimeAsync(600_000);
    values.want(question("day"));
    await vi.advanceTimersByTimeAsync(600_000);
    expect([callService.mock.calls.length, values.failed]).toEqual([1, true]);
    values.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(callService).toHaveBeenCalledTimes(2);
  });
});
