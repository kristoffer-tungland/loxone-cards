import { describe, expect, it } from "vitest";

import { buildOverview, commonMood, findLightGroups, selectMembers, sharedMoods } from "../src/light-overview/model";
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

  it("has a master brightness: the group's own, else the mean of the lights that are on", () => {
    const h = hass("l");
    const dim = (id: string, state: string, brightness?: number) =>
      (h.states[id] = { ...h.states[id], state, attributes: { ...h.states[id].attributes, supported_color_modes: ["brightness"], brightness } });
    dim("light.kitchen", "on", 255);
    dim("light.lamp", "on", 51);
    let view = buildOverview(h, { entities: ["light.kitchen", "light.lamp"] })!;
    expect(view.dimmable).toBe(true);
    expect(view.brightness).toBe(60);
    dim("light.all", "on", 128);
    view = buildOverview(h, { entity: "light.all" })!;
    expect(view.brightness).toBe(50);
    dim("light.lamp", "off");
    expect(buildOverview(h, { entities: ["light.lamp"] })!.brightness).toBeNull();
  });

  it("is undefined for a light that is not a group", () => {
    expect(buildOverview(hass("l"), { entity: "light.lamp" })).toBeUndefined();
    expect(buildOverview(hass("l"), {})).toBeUndefined();
  });

  it("offers the moods that at least two rooms have, for the rooms that have them", () => {
    const h = hass("l");
    const room = (id: string, moods: string[], effect: string | null) => {
      h.states[id] = { ...h.states["light.kitchen"], entity_id: id, state: effect ? "on" : "off", attributes: { effect_list: moods, effect } };
    };
    room("light.a", ["Day", "Night", "Party"], "Day");
    room("light.b", ["Day", "Night"], "Day");
    room("light.c", ["Day"], null);
    const entities = ["light.a", "light.b", "light.c", "light.lamp"];
    const { members } = buildOverview(h, { entities })!;
    expect([...sharedMoods(members)]).toEqual([
      ["Day", ["light.a", "light.b", "light.c"]],
      ["Night", ["light.a", "light.b"]],
    ]);
    expect(commonMood(members)).toBe("Day");
    room("light.b", ["Day", "Night"], "Night");
    expect(commonMood(buildOverview(h, { entities })!.members)).toBeNull();
    expect([...sharedMoods(buildOverview(h, { entities: ["light.a"] })!.members).keys()]).toEqual(["Day", "Night", "Party"]);
  });

  it("narrows the controls to the selected rooms", () => {
    const h = hass("l");
    const room = (id: string, moods: string[], brightness: number) => {
      h.states[id] = { ...h.states["light.kitchen"], entity_id: id, attributes: { effect_list: moods, effect: moods[0], supported_color_modes: ["brightness"], brightness } };
    };
    room("light.a", ["Day", "Night"], 255);
    room("light.b", ["Day", "Party"], 51);
    room("light.c", ["Day", "Night"], 255);
    h.states["light.all"].attributes.entity_id = ["light.a", "light.b", "light.c", "light.lamp"];
    const view = buildOverview(h, { entity: "light.all" })!;
    const two = selectMembers(view, new Set(["light.a", "light.b"]))!;
    // The lights themselves, never the group they are in.
    expect([two.targets, two.dimTargets, two.brightness, two.onCount]).toEqual([["light.a", "light.b"], ["light.a", "light.b"], 60, 2]);
    expect([...sharedMoods(two.members)]).toEqual([["Day", ["light.a", "light.b"]]]);
    const one = selectMembers(view, new Set(["light.b"]))!;
    expect([...sharedMoods(one.members).keys()]).toEqual(["Day", "Party"]);
    expect(sharedMoods(selectMembers(view, new Set(["light.lamp"]))!.members).size).toBe(0);
    // A light that is no longer in the overview does not count.
    expect(selectMembers(view, new Set(["light.gone"]))).toBeNull();
    expect(selectMembers(view, new Set())).toBeNull();
  });

  it("finds the light groups", () => {
    expect(findLightGroups(hass("l"))).toEqual(["light.all", "light.inner"]);
  });

  it("shows Loxone's central lighting as its members", () => {
    const h = hass("l");
    const st = (entity_id: string, state: string, attributes: Record<string, unknown>) => ({ entity_id, state, attributes, last_changed: "", last_updated: "" });
    const states = [
      st("light.central", "on", {
        device_type: "CentralLightController", supported_color_modes: ["onoff"],
        members: [{ uuid: "k", name: "Kitchen", on: true }, { uuid: "c", name: "Cellar", on: true }, { uuid: "b", name: "Bath", on: null }],
      }),
      st("light.k", "on", { uuid: "k", friendly_name: "Kitchen", effect_list: ["Day", "Off"], supported_color_modes: ["brightness"], brightness: 255 }),
    ];
    const central: HomeAssistant = { ...h, states: Object.fromEntries(states.map((s) => [s.entity_id, s])) };
    expect(findLightGroups(central)).toEqual(["light.central"]);
    const view = buildOverview(central, { entity: "light.central" })!;
    expect(view.members.map(({ name, opens, view: { on, available } }) => [name, opens, on, available])).toEqual([
      ["Bath", "nothing", false, false],
      ["Cellar", "nothing", true, true],
      ["Kitchen", "controller", true, true],
    ]);
    // It switches all itself, but can not dim.
    expect([view.targets, view.dimTargets, view.onCount]).toEqual([["light.central"], ["light.k"], 2]);
  });
});
