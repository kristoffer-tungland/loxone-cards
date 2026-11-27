import { describe, expect, it } from "vitest";

import { composeName, namePart } from "../src/name";
import type { HomeAssistant } from "../src/types";

const E = "climate.bathroom_room_controller";

function hass(over: Partial<HomeAssistant> = {}): HomeAssistant {
  return {
    states: {},
    entities: { [E]: { entity_id: E, device_id: "dev", name: null } },
    devices: {
      dev: { id: "dev", name: "Room controller", area_id: "bathroom", via_device_id: "ms" },
      ms: { id: "ms", name: "Miniserver", name_by_user: "House" },
    },
    areas: { bathroom: { area_id: "bathroom", name: "Bathroom", floor_id: "f1" } },
    floors: { f1: { floor_id: "f1", name: "Ground floor" } },
    ...over,
  };
}

describe("composed names", () => {
  it("resolves every part like the built-in cards", () => {
    const h = hass();
    expect(namePart(h, E, { type: "device" })).toBe("Room controller");
    expect(namePart(h, E, { type: "parent_device" })).toBe("House");
    expect(namePart(h, E, { type: "area" })).toBe("Bathroom");
    expect(namePart(h, E, { type: "floor" })).toBe("Ground floor");
    expect(namePart(h, E, { type: "entity" })).toBe("");
    expect(namePart(h, E, { type: "text", text: "heating" })).toBe("heating");
  });

  it("joins parts with spaces and skips empty ones", () => {
    const h = hass();
    expect(
      composeName(h, E, [{ type: "floor" }, { type: "area" }, { type: "entity" }, { type: "device" }], () => "x"),
    ).toBe("Ground floor Bathroom Room controller");
    expect(composeName(h, E, [{ type: "area" }, { type: "text", text: "floor heating" }], () => "x")).toBe(
      "Bathroom floor heating",
    );
  });

  it("takes a plain string or a single part", () => {
    expect(composeName(hass(), E, "Bath", () => "x")).toBe("Bath");
    expect(composeName(hass(), E, { type: "device" }, () => "x")).toBe("Room controller");
  });

  it("falls back when nothing resolves", () => {
    const h = hass({ areas: {} });
    expect(composeName(h, E, { type: "area" }, () => "Room controller")).toBe("Room controller");
    expect(composeName(h, E, undefined, () => "fallback")).toBe("fallback");
  });

  it("prefers the entity's own area over the device's", () => {
    const h = hass({
      entities: { [E]: { entity_id: E, device_id: "dev", area_id: "hall" } },
      areas: { bathroom: { area_id: "bathroom", name: "Bathroom" }, hall: { area_id: "hall", name: "Hall" } },
    });
    expect(namePart(h, E, { type: "area" })).toBe("Hall");
  });
});
