import { describe, expect, it } from "vitest";

import { dropOpens, opensSchema } from "../src/full-card/editor";
import { dialogCardFor, fullCardFor } from "../src/full-card/model";
import { closes } from "../src/dialog/swipe";
import type { HassEntityRegistryEntry, HassEntityState, HomeAssistant } from "../src/types";

type Item = [entity: string, attributes?: Record<string, unknown>, registry?: Partial<HassEntityRegistryEntry>];

function hass(...items: Item[]): HomeAssistant {
  const states: Record<string, HassEntityState> = {};
  const entities: Record<string, HassEntityRegistryEntry> = {};
  for (const [entity_id, attributes = {}, registry = {}] of items) {
    states[entity_id] = { entity_id, state: "on", attributes, last_changed: "", last_updated: "" };
    entities[entity_id] = { entity_id, platform: "loxone", ...registry };
  }
  return { states, entities, devices: { rc: { id: "rc", model: "RoomControllerV2" }, other: { id: "other", model: "Other" } } };
}

describe("the dialog of an entity", () => {
  const type = (...item: Item) => dialogCardFor(hass(item), item[0])?.type.replace(/^custom:loxone-/, "");

  it("is the full card where there is one", () => {
    expect(type("media_player.kitchen")).toBe("media-player-card");
    expect(type("cover.blind", { device_type: "Jalousie" })).toBe("blinds-card");
  });

  it("is our own for what has none, also outside Loxone", () => {
    const other = { platform: "other" };
    for (const id of ["switch.fan", "sensor.power", "lock.door", "light.strip", "climate.ac", "scene.cosy", "select.mode", "cover.blind"])
      expect(type(id, { supported_color_modes: ["hs"] }, other), id).toBe("entity-dialog");
    expect(type("media_player.tv", {}, other)).toBe("media-player-card");
    expect(type("cover.garage", { device_class: "garage" }, other)).toBe("gate-card");
  });

  it("leaves to Home Assistant what it cannot show", () => {
    for (const id of ["camera.door", "person.someone", "weather.home", "text.note", "alarm_control_panel.other"])
      expect(type(id, {}, { platform: "other" }), id).toBeUndefined();
    expect(dialogCardFor(hass(), "switch.gone")).toBeUndefined();
  });
});

describe("the full card of an entity", () => {
  it("is the light controller for a controller and a dimmer", () => {
    const h = hass(["light.bath", { effect_list: ["Off"], supported_color_modes: ["brightness"] }]);
    expect(fullCardFor(h, "light.bath")).toEqual({ type: "custom:loxone-light-controller-card", entity: "light.bath" });
  });

  it("is none for a single colour light, but not a controller with colour circuits", () => {
    const colour = { supported_color_modes: ["hs", "color_temp"] };
    expect(fullCardFor(hass(["light.strip", colour]), "light.strip")).toBeUndefined();
    const h = hass(
      ["light.living", { ...colour, effect_list: ["Off"] }, { device_id: "lc" }],
      ["light.living_strip", colour, { device_id: "lc" }],
    );
    expect(fullCardFor(h, "light.living")?.type).toBe("custom:loxone-light-controller-card");
    // The circuit is no controller of its neighbours.
    expect(fullCardFor(h, "light.living_strip")).toBeUndefined();
  });

  it("is the room controller only for a Loxone room controller", () => {
    const h = hass(["climate.bath", {}, { device_id: "rc" }], ["climate.ac", {}, { device_id: "other" }]);
    expect(fullCardFor(h, "climate.bath")?.type).toBe("custom:loxone-room-controller-card");
    expect(fullCardFor(h, "climate.ac")).toBeUndefined();
  });

  it("is the blinds card for blinds and windows, and the gate card for a gate", () => {
    const h = hass(["cover.blind", { device_type: "Jalousie" }], ["cover.window", { device_type: "Window" }], ["cover.gate", { device_type: "Gate" }]);
    expect(fullCardFor(h, "cover.blind")?.type).toBe("custom:loxone-blinds-card");
    expect(fullCardFor(h, "cover.window")?.type).toBe("custom:loxone-blinds-card");
    expect(fullCardFor(h, "cover.gate")?.type).toBe("custom:loxone-gate-card");
  });

  it("is the presence card for a presence block, not for the value of a ventilation unit", () => {
    const h = hass(
      ["binary_sensor.living", { device_type: "presence", state_uuid: "u" }],
      ["binary_sensor.fan_presence", { device_type: "presence" }],
    );
    expect(fullCardFor(h, "binary_sensor.living")?.type).toBe("custom:loxone-presence-card");
    expect(fullCardFor(h, "binary_sensor.fan_presence")).toBeUndefined();
  });

  it("is the schedule card for a schedule block, not for other sensors", () => {
    const h = hass(["sensor.boiler", { device_type: "Daytimer" }], ["sensor.power", { device_type: "Meter" }]);
    expect(fullCardFor(h, "sensor.boiler")?.type).toBe("custom:loxone-schedule-card");
    expect(fullCardFor(h, "sensor.power")).toBeUndefined();
  });

  it("is only for Loxone entities that exist and have a full card", () => {
    const h = hass(["media_player.kitchen"], ["media_player.tv", {}, { platform: "cast" }], ["switch.fan"]);
    expect(fullCardFor(h, "media_player.kitchen")?.type).toBe("custom:loxone-media-player-card");
    expect(fullCardFor(h, "media_player.tv")).toBeUndefined();
    expect(fullCardFor(h, "switch.fan")).toBeUndefined();
    expect(fullCardFor(h, "light.gone")).toBeUndefined();
  });
});

describe("the editor's choice of what a tap opens", () => {
  it("is there for the small layouts, and only a difference is kept", () => {
    expect(opensSchema(undefined, false)).toEqual([]);
    expect(opensSchema(undefined, true)).toHaveLength(1);
    const full = { opens: "full" };
    const own = { opens: "more-info" };
    dropOpens(full);
    dropOpens(own);
    expect([full, own]).toEqual([{}, { opens: "more-info" }]);
  });
});

describe("a swipe down on the sheet", () => {
  it("closes when quick, or past half the height", () => {
    expect(closes(120, 150, 10, 800)).toBe(true);
    expect(closes(450, 2000, 10, 800)).toBe(true);
  });

  it("goes back when slow and short, or when the finger rested first", () => {
    expect(closes(120, 1000, 10, 800)).toBe(false);
    expect(closes(120, 150, 300, 800)).toBe(false);
  });
});
