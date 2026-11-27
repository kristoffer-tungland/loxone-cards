import { describe, expect, it } from "vitest";

import { brightnessPct, buildLightView } from "../src/light-controller/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

function st(entity_id: string, state: string, attributes: Record<string, unknown>): HassEntityState {
  return { entity_id, state, attributes, last_changed: "", last_updated: "" };
}

function hass(...states: HassEntityState[]): HomeAssistant {
  return {
    states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
    entities: {},
    devices: {},
  };
}

// Shapes copied from PyLoxone LightControllerV2 entities.
const MOODS = ["Morning", "Day", "Evening", "Off", "Night", "Cleaning", "Day"];

describe("light controller view", () => {
  it("reads the active mood of a controller that is on", () => {
    const h = hass(
      st("light.living", "on", {
        effect: "Evening",
        selected_scene: "Evening",
        effect_list: MOODS,
        brightness: 45.9,
        supported_color_modes: ["brightness"],
      }),
    );
    const view = buildLightView(h, "light.living")!;
    expect(view).toMatchObject({ on: true, mood: "Evening", dimmable: true, brightness: 18 });
    // duplicates in the mood list are dropped
    expect(view.moods).toEqual(["Morning", "Day", "Evening", "Off", "Night", "Cleaning"]);
  });

  it("shows the off mood of a controller that is off (effect is empty then)", () => {
    const h = hass(
      st("light.bath", "off", {
        effect: null,
        selected_scene: "Off",
        effect_list: MOODS,
        brightness: null,
        supported_color_modes: ["brightness"],
      }),
    );
    expect(buildLightView(h, "light.bath")).toMatchObject({ on: false, mood: "Off", brightness: null });
  });

  it("treats a circuit without moods as a plain light", () => {
    const h = hass(
      st("light.socket", "on", { effect_list: null, supported_color_modes: ["onoff"], icon: "mdi:power-socket-eu" }),
    );
    expect(buildLightView(h, "light.socket")).toMatchObject({
      on: true,
      mood: null,
      moods: [],
      dimmable: false,
      brightness: null,
    });
  });

  it("is unavailable and unknown-safe", () => {
    const h = hass(st("light.gone", "unavailable", {}));
    expect(buildLightView(h, "light.gone")).toMatchObject({ available: false, on: false, moods: [] });
    expect(buildLightView(h, "light.none")).toBeUndefined();
  });

  it("clamps the slider value to a brightness_pct", () => {
    expect(brightnessPct(0)).toBe(1);
    expect(brightnessPct(54.6)).toBe(55);
    expect(brightnessPct(140)).toBe(100);
  });
});
