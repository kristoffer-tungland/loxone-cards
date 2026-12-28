import { describe, expect, it } from "vitest";

import { allFull, allShade, allStop, allSun, buildBlinds, openStatus } from "../src/blinds-overview/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

const cover = (id: string, state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id: `cover.${id}`,
  state,
  attributes: { friendly_name: id, device_type: "Jalousie", device_class: "shutter", supported_features: 15, ...attributes },
  last_changed: "",
  last_updated: "",
});
const house = (...covers: HassEntityState[]): HomeAssistant => ({
  states: Object.fromEntries(covers.map((item) => [item.entity_id, item])),
  entities: Object.fromEntries(
    covers.map(({ entity_id, attributes }) => [entity_id, { entity_id, area_id: attributes.area as string }]),
  ),
  devices: {},
  areas: { a: { area_id: "a", name: "Stue" }, b: { area_id: "b", name: "Bad" } },
  services: { loxone: { quick_shade: {}, enable_sun_automation: {}, disable_sun_automation: {} } },
});
const all = (...covers: HassEntityState[]) =>
  buildBlinds(house(...covers), { entities: covers.map((item) => item.entity_id) })!;

describe("members", () => {
  it("come from a cover group or a list", () => {
    const group = cover("all", "open", { entity_id: ["cover.x", "cover.gone"] });
    const hass = house(cover("x", "open", { current_position: 100 }), group);
    expect(buildBlinds(hass, { entity: "cover.all" })?.members.map((member) => member.entityId)).toEqual(["cover.x"]);
    expect(buildBlinds(hass, { entities: ["cover.gone"] })).toBeUndefined();
  });
  it("name the room only when there are several and the name does not say it", () => {
    const names = (...covers: HassEntityState[]) => all(...covers).members.map((member) => member.name);
    expect(names(cover("Shade 1", "open", { area: "a" }), cover("Shade 2", "open", { area: "a" }))).toEqual(["Shade 1", "Shade 2"]);
    expect(names(cover("Shade 1", "open", { area: "a" }), cover("Bad blind", "open", { area: "b" }))).toEqual(["Shade 1 | Stue", "Bad blind"]);
  });
});

describe("status", () => {
  const key = (...positions: number[]) =>
    openStatus(all(...positions.map((current_position, n) => cover(`c${n}`, "open", { current_position }))));
  it("counts the open ones", () => {
    expect(key(100, 100)?.key).toBe("bo_all_open");
    expect(key(0, 0)?.key).toBe("bo_all_closed");
    expect(key(30, 19)?.key).toBe("bo_none_open");
    expect(key(100, 19)).toEqual({ key: "bo_some_open", count: 1, total: 2 });
  });
  it("is unknown without positions", () => {
    expect(openStatus(all(cover("x", "unknown")))).toBeNull();
  });
});

describe("commands for all", () => {
  const view = all(
    cover("moving", "opening", { current_position: 40, auto_state: "on" }),
    cover("still", "open", { current_position: 100, auto_state: "off" }),
    cover("other", "open", { device_type: undefined, current_position: 100 }),
    cover("lost", "unavailable"),
  );
  it("leave out what is unavailable, or cannot do it", () => {
    expect(allFull(view, "close")).toMatchObject({
      service: "close_cover",
      data: { entity_id: ["cover.moving", "cover.still", "cover.other"] },
    });
    expect(allShade(view).data?.entity_id).toEqual(["cover.moving", "cover.still"]);
  });
  it("stop only what moves", () => {
    expect(allStop(view).data?.entity_id).toEqual(["cover.moving"]);
  });
  it("turn the automation on where it is off, and off when all have it", () => {
    expect(allSun(view)).toMatchObject({ service: "enable_sun_automation", data: { entity_id: ["cover.still"] } });
    const on = all(cover("x", "open", { auto_state: "on" }), cover("y", "open", { auto_state: "on" }));
    expect(allSun(on)).toMatchObject({ service: "disable_sun_automation", data: { entity_id: ["cover.x", "cover.y"] } });
  });
});
