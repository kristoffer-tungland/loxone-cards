import { describe, expect, it } from "vitest";

import { buildEnergyFlowView, findNode, flowEntities, powerKw, stubFlow } from "../src/energy-flow/model";
import type { HomeAssistant } from "../src/types";

/** Shaped like the Loxone meters in PyLoxone: one device per meter, "Effekt" in kW. */
function hass(): HomeAssistant {
  const meters: Array<[string, string, string, string?]> = [
    ["nett_1_etg", "Strømmåler Nett 1. etg", "0.49"],
    ["nett_2_etg", "Strømmåler Nett 2. etg", "1.17"],
    ["tv", "Strømmåler TV", "0.000332"],
    ["varmekabel_bad", "Strømmåler Varmekabel Bad", "0.6"],
    ["varmekabel_gang", "Strømmåler Varmekabel Gang", "0.0"],
    ["vaskemaskin", "Strømmåler Vaskemaskin", "303", "W"],
  ];
  const states: HomeAssistant["states"] = {};
  const entities: HomeAssistant["entities"] = {};
  const devices: HomeAssistant["devices"] = {};
  for (const [key, device, value, unit] of meters) {
    const id = `sensor.strommaler_${key}_effekt`;
    states[id] = {
      entity_id: id,
      state: value,
      attributes: { friendly_name: `${device} Effekt`, device_class: "power", unit_of_measurement: unit ?? "kW" },
      last_changed: "",
      last_updated: "",
    };
    entities[id] = { entity_id: id, device_id: key, platform: "loxone" };
    devices[key] = { id: key, name: device };
  }
  return { states, entities, devices };
}

const GRID = ["sensor.strommaler_nett_1_etg_effekt", "sensor.strommaler_nett_2_etg_effekt"];

describe("energy flow", () => {
  it("reads power in any unit as kW", () => {
    const h = hass();
    expect(powerKw(h.states["sensor.strommaler_vaskemaskin_effekt"])).toBeCloseTo(0.303);
    expect(powerKw(h.states["sensor.strommaler_tv_effekt"])).toBeCloseTo(0.000332);
    expect(powerKw(undefined)).toBeNull();
    expect(powerKw({ ...h.states["sensor.strommaler_tv_effekt"], state: "unavailable" })).toBeNull();
  });

  it("adds up several grid meters, and the home is what they bring", () => {
    const view = buildEnergyFlowView(hass(), { grid: GRID });
    expect(view.grid).toBeCloseTo(1.66);
    expect(view.home).toBeCloseTo(1.66);
    expect(view.missing).toBe(false);
  });

  it("counts solar and a discharging battery into the home", () => {
    const h = hass();
    h.states["sensor.solar"] = { ...h.states["sensor.strommaler_tv_effekt"], entity_id: "sensor.solar", state: "2000", attributes: { unit_of_measurement: "W" } };
    h.states["sensor.battery"] = { ...h.states["sensor.strommaler_tv_effekt"], entity_id: "sensor.battery", state: "-0.5" };
    const view = buildEnergyFlowView(h, { grid: "sensor.strommaler_nett_1_etg_effekt", production: "sensor.solar", storage: "sensor.battery" });
    // 0.49 from the grid + 2 from the sun − 0.5 into the battery
    expect(view.home).toBeCloseTo(1.99);
  });

  it("names consumers by their device, without the prefix they share, highest first, with the rest as Other", () => {
    const view = buildEnergyFlowView(hass(), {
      grid: GRID,
      nodes: ["sensor.strommaler_tv_effekt", "sensor.strommaler_vaskemaskin_effekt", "sensor.strommaler_varmekabel_bad_effekt"],
    });
    expect(view.nodes.map((node) => node.name)).toEqual(["Varmekabel Bad", "Vaskemaskin", "TV", ""]);
    const other = view.nodes[3];
    expect(other.other).toBe(true);
    expect(other.power).toBeCloseTo(1.66 - 0.6 - 0.303 - 0.000332);
    expect(view.nodes[0].share).toBeCloseTo(0.6 / 1.66);
  });

  it("keeps the configured order and leaves Other out when asked", () => {
    const view = buildEnergyFlowView(hass(), {
      grid: GRID,
      sort: "config",
      show_other: false,
      nodes: ["sensor.strommaler_tv_effekt", "sensor.strommaler_varmekabel_bad_effekt"],
    });
    expect(view.nodes.map((node) => node.name)).toEqual(["TV", "Varmekabel Bad"]);
  });

  it("makes a group the sum of its consumers, with shares of the group", () => {
    const config = {
      grid: GRID,
      nodes: [
        "sensor.strommaler_tv_effekt",
        {
          name: "Heating",
          icon: "mdi:radiator",
          nodes: ["sensor.strommaler_varmekabel_bad_effekt", "sensor.strommaler_varmekabel_gang_effekt"],
        },
      ],
    };
    const view = buildEnergyFlowView(hass(), config);
    const heating = view.nodes.find((node) => node.name === "Heating")!;
    expect(heating.power).toBeCloseTo(0.6);
    expect(heating.children.map((child) => [child.name, child.share])).toEqual([
      ["Bad", 1],
      ["Gang", 0],
    ]);
    expect(findNode(view.nodes, heating.id)).toBe(heating);
    expect(flowEntities(config)).toContain("sensor.strommaler_varmekabel_gang_effekt");
  });

  it("shows the unexplained part of a group with a meter of its own as Other", () => {
    const view = buildEnergyFlowView(hass(), {
      grid: GRID,
      nodes: [{ entity: "sensor.strommaler_nett_2_etg_effekt", name: "2nd floor", nodes: ["sensor.strommaler_varmekabel_bad_effekt"] }],
    });
    const floor = view.nodes[0];
    expect(floor.power).toBeCloseTo(1.17);
    expect(floor.children.map((child) => child.other ?? false)).toEqual([false, true]);
    expect(floor.children[1].power).toBeCloseTo(0.57);
  });

  it("is missing when nothing configured exists", () => {
    expect(buildEnergyFlowView(hass(), { grid: "sensor.nope" }).missing).toBe(true);
  });

  it("picks a grid meter and a few consumers for a new card", () => {
    const stub = stubFlow(hass());
    expect(stub.grid).toBe("sensor.strommaler_nett_1_etg_effekt");
    expect(stub.nodes).not.toContain("sensor.strommaler_nett_2_etg_effekt");
    expect(stub.nodes?.length).toBe(4);
  });
});
