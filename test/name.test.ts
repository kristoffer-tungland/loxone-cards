import { describe, expect, it } from "vitest";

import { composeName, namePart } from "../src/name";
import type { HomeAssistant } from "../src/types";

const E = "climate.bad_romkontroller";

function hass(over: Partial<HomeAssistant> = {}): HomeAssistant {
  return {
    states: {},
    entities: { [E]: { entity_id: E, device_id: "dev", name: null } },
    devices: {
      dev: { id: "dev", name: "Romkontroller", area_id: "bad", via_device_id: "ms" },
      ms: { id: "ms", name: "Miniserver", name_by_user: "Rekavikgata 22" },
    },
    areas: { bad: { area_id: "bad", name: "Bad", floor_id: "f1" } },
    floors: { f1: { floor_id: "f1", name: "1. etasje" } },
    ...over,
  };
}

describe("composed names", () => {
  it("resolves every part like the built-in cards", () => {
    const h = hass();
    expect(namePart(h, E, { type: "device" })).toBe("Romkontroller");
    expect(namePart(h, E, { type: "parent_device" })).toBe("Rekavikgata 22");
    expect(namePart(h, E, { type: "area" })).toBe("Bad");
    expect(namePart(h, E, { type: "floor" })).toBe("1. etasje");
    expect(namePart(h, E, { type: "entity" })).toBe("");
    expect(namePart(h, E, { type: "text", text: "varme" })).toBe("varme");
  });

  it("joins parts with spaces and skips empty ones", () => {
    const h = hass();
    expect(
      composeName(h, E, [{ type: "floor" }, { type: "area" }, { type: "entity" }, { type: "device" }], () => "x"),
    ).toBe("1. etasje Bad Romkontroller");
    expect(composeName(h, E, [{ type: "area" }, { type: "text", text: "gulvvarme" }], () => "x")).toBe(
      "Bad gulvvarme",
    );
  });

  it("takes a plain string or a single part", () => {
    expect(composeName(hass(), E, "Baderom", () => "x")).toBe("Baderom");
    expect(composeName(hass(), E, { type: "device" }, () => "x")).toBe("Romkontroller");
  });

  it("falls back when nothing resolves", () => {
    const h = hass({ areas: {} });
    expect(composeName(h, E, { type: "area" }, () => "Romkontroller")).toBe("Romkontroller");
    expect(composeName(h, E, undefined, () => "fallback")).toBe("fallback");
  });

  it("prefers the entity's own area over the device's", () => {
    const h = hass({
      entities: { [E]: { entity_id: E, device_id: "dev", area_id: "gang" } },
      areas: { bad: { area_id: "bad", name: "Bad" }, gang: { area_id: "gang", name: "Gang" } },
    });
    expect(namePart(h, E, { type: "area" })).toBe("Gang");
  });
});
