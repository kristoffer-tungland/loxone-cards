import { describe, expect, it } from "vitest";

import { buildOverview, findLightGroups } from "../src/light-overview/model";
import type { HomeAssistant } from "../src/types";

function hass(secondArea: string): HomeAssistant {
  const st = (entity_id: string, state: string, attributes: Record<string, unknown>) => ({
    entity_id,
    state,
    attributes,
    last_changed: "",
    last_updated: "",
  });
  const states = [
    st("light.all", "on", {
      entity_id: ["light.kitchen", "light.lamp", "light.inner", "light.gone"],
      friendly_name: "All",
    }),
    st("light.kitchen", "on", { effect_list: ["Day", "Off"], effect: "Day", friendly_name: "Light Kitchen" }),
    st("light.lamp", "off", { friendly_name: "Light Lamp" }),
    st("light.inner", "unavailable", { entity_id: ["light.lamp"], friendly_name: "Light Inner" }),
  ];
  return {
    states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
    entities: {
      "light.kitchen": { entity_id: "light.kitchen", area_id: "k" },
      "light.lamp": { entity_id: "light.lamp", area_id: secondArea },
      "light.inner": { entity_id: "light.inner", area_id: "h" },
    },
    devices: {},
    areas: {
      k: { area_id: "k", name: "Kitchen" },
      l: { area_id: "l", name: "Living" },
      h: { area_id: "h", name: "Hall" },
    },
  };
}

describe("light overview", () => {
  it("lists a group's members as rooms when each has its own area", () => {
    const view = buildOverview(hass("l"), { entity: "light.all" })!;
    expect(view.rooms).toBe(true);
    expect(view.members.map((m) => m.name)).toEqual(["Kitchen", "Living", "Hall"]);
    expect(view.members.map((m) => m.opens)).toEqual(["controller", "more-info", "overview"]);
    expect(view.onCount).toBe(1);
    expect(view.targets).toEqual(["light.all"]);
  });

  it("names the lights when members share a room", () => {
    const view = buildOverview(hass("k"), { entity: "light.all" })!;
    expect(view.rooms).toBe(false);
    expect(view.members.map((m) => m.name)).toEqual(["Kitchen", "Lamp", "Inner"]);
  });

  it("counts room controllers as rooms, whatever their areas", () => {
    const h = hass("l");
    h.entities = {};
    expect(buildOverview(h, { entities: ["light.kitchen"] })!.rooms).toBe(true);
    expect(buildOverview(h, { entities: ["light.kitchen", "light.lamp"] })!.rooms).toBe(false);
  });

  it("takes a list of lights without a group", () => {
    const view = buildOverview(hass("l"), { entities: ["light.lamp", "light.lamp", "switch.x"] })!;
    expect(view.members).toHaveLength(1);
    expect(view.targets).toEqual(["light.lamp"]);
  });

  it("is undefined for a light that is not a group", () => {
    expect(buildOverview(hass("l"), { entity: "light.lamp" })).toBeUndefined();
    expect(buildOverview(hass("l"), {})).toBeUndefined();
  });

  it("finds the light groups", () => {
    expect(findLightGroups(hass("l"))).toEqual(["light.all", "light.inner"]);
  });
});
