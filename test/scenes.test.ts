import { describe, expect, it } from "vitest";

import { sceneSpec } from "../src/control/model";
import { buildLightView } from "../src/light-controller/model";
import { activeScene, findScenes, sceneNames, withScenes } from "../src/light-controller/scenes";
import { buildOverview } from "../src/light-overview/model";
import type { HomeAssistant } from "../src/types";

const AT = "2026-12-03T18:00:00Z";
const later = (seconds: number) => new Date(Date.parse(AT) + seconds * 1000).toISOString();

function hass(lightUpdated = later(3), on = true): HomeAssistant {
  const state = (entity_id: string, value: string, attributes = {}, updated = AT) => ({
    entity_id,
    state: value,
    attributes,
    last_changed: updated,
    last_updated: updated,
  });
  const states = [
    state("light.living_room", on ? "on" : "off", { effect_list: ["Day", "Off"], effect: "Day", brightness: 128, supported_color_modes: ["brightness"] }, lightUpdated),
    state("light.hall", "on", {}, lightUpdated),
    state("scene.evening", AT, { friendly_name: "Living room evening" }),
    state("scene.cinema", "2026-12-03T17:00:00Z", { friendly_name: "Living room cinema" }),
    state("scene.hall_night", "unknown", { friendly_name: "Night" }),
    state("scene.away", "unknown", { friendly_name: "Away" }),
  ];
  const areas: Record<string, string> = {
    "light.living_room": "living",
    "scene.evening": "living",
    "scene.cinema": "living",
    "light.hall": "hall",
    "scene.hall_night": "hall",
  };
  return {
    states: Object.fromEntries(states.map((item) => [item.entity_id, item])),
    entities: Object.fromEntries(states.map(({ entity_id }) => [entity_id, { entity_id, area_id: areas[entity_id] ?? null }])),
    devices: {},
    areas: { living: { area_id: "living", name: "Living room" }, hall: { area_id: "hall", name: "Hall" } },
  };
}
const light = (h: HomeAssistant) => buildLightView(h, "light.living_room")!;

describe("scenes as moods", () => {
  it("takes the scenes of the light's area, without the area's name", () => {
    const view = withScenes(hass(), light(hass()), { mood_source: "scenes" });
    expect(view.moods).toEqual(["Cinema", "Evening"]);
    expect(view.scenes!.get("Evening")).toBe("scene.evening");
    expect(view.mood).toBe("Evening");
  });
  it("takes chosen scenes in their order", () => {
    const view = withScenes(hass(), light(hass()), { mood_source: "scenes", scenes: ["scene.away", "scene.gone", "scene.cinema"] });
    expect([...view.scenes!.values()]).toEqual(["scene.away", "scene.cinema"]);
  });
  it("leaves the light's own moods alone", () => {
    expect(withScenes(hass(), light(hass()), {}).moods).toEqual(["Day", "Off"]);
  });
  it("is in a scene until the light changes by something else", () => {
    const ids = ["scene.evening", "scene.cinema"];
    const active = (h: HomeAssistant) => activeScene(h, ids, h.states["light.living_room"]);
    expect(active(hass())).toBe("scene.evening");
    expect(active(hass(later(600)))).toBeNull();
    expect(activeScene(hass(), ["scene.away"], hass().states["light.living_room"])).toBeNull();
  });
  it("has no scene while the light is off", () => {
    const h = hass(later(3), false);
    expect(withScenes(h, light(h), { mood_source: "scenes" }).mood).toBeNull();
  });
  it("finds the scenes of the whole house", () => {
    expect(findScenes(hass(), undefined)).toEqual(["scene.away"]);
  });
  it("keeps names apart", () => {
    const h = hass();
    h.states["scene.cinema"].attributes.friendly_name = "Living room evening";
    expect(sceneNames(h, ["scene.evening", "scene.cinema"], "Living room").size).toBe(2);
  });
  it("gives every room of the overview its own scenes", () => {
    const view = buildOverview(hass(), { entities: ["light.living_room", "light.hall"], mood_source: "scenes" })!;
    expect(view.members.map((member) => member.view.moods)).toEqual([["Cinema", "Evening"], ["Night"]]);
    expect(view.members.map((member) => member.opens)).toEqual(["controller", "controller"]);
  });
  it("fills the control card's dropdown", () => {
    const h = hass();
    const spec = sceneSpec(h, ["scene.evening", "scene.away"], h.states["light.living_room"])!;
    expect(spec.selected).toBe("scene.evening");
    expect(spec.set("scene.away")).toEqual({ domain: "scene", service: "turn_on", data: { entity_id: "scene.away" } });
    expect(sceneSpec(h, ["scene.gone"], undefined)).toBeNull();
  });
});
