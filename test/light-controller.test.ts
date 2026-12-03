import { describe, expect, it } from "vitest";

import {
  brightnessPct,
  buildLightView,
  circuitNames,
  findCircuits,
  hsFromPoint,
  kelvinFromY,
  kelvinToRgb,
  pointFromHs,
  stepBrightness,
  yFromKelvin,
} from "../src/light-controller/model";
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

describe("light circuits", () => {
  // A controller and its circuits on one device, as PyLoxone registers them,
  // plus a template helper and another room's light.
  function room(): HomeAssistant {
    const states = [
      st("light.kitchen_controller", "on", { effect_list: MOODS, friendly_name: "Light controller Kitchen" }),
      st("light.kitchen_pendant", "on", { friendly_name: "Light controller Kitchen Pendant", brightness: 128 }),
      st("light.kitchen_spots", "off", { friendly_name: "Light controller Kitchen Spots" }),
      st("light.kitchen_socket", "on", { friendly_name: "Light controller Kitchen Socket" }),
      st("light.kitchen_helper", "on", { friendly_name: "Kitchen group" }),
      st("light.hall_ceiling", "on", { friendly_name: "Light controller Hall Ceiling" }),
    ];
    const entry = (entity_id: string, device_id: string, platform = "loxone") => ({ entity_id, device_id, platform });
    return {
      states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
      entities: Object.fromEntries(
        [
          entry("light.kitchen_controller", "kitchen"),
          entry("light.kitchen_pendant", "kitchen"),
          entry("light.kitchen_spots", "kitchen"),
          entry("light.kitchen_socket", "kitchen"),
          entry("light.kitchen_helper", "kitchen", "group"),
          entry("light.hall_ceiling", "hall"),
        ].map((e) => [e.entity_id, e]),
      ),
      devices: {},
    };
  }

  it("finds the controller's own circuits on its device", () => {
    expect(findCircuits(room(), "light.kitchen_controller")).toEqual([
      "light.kitchen_pendant",
      "light.kitchen_spots",
      "light.kitchen_socket",
    ]);
  });

  it("finds nothing for a light without a device", () => {
    const h = room();
    h.entities["light.kitchen_controller"] = { entity_id: "light.kitchen_controller" };
    expect(findCircuits(h, "light.kitchen_controller")).toEqual([]);
  });

  it("shortens the circuit names", () => {
    const h = room();
    expect(circuitNames(h, findCircuits(h, "light.kitchen_controller"))).toEqual(["Pendant", "Spots", "Socket"]);
  });
});

describe("colour", () => {
  it("reads the colour of an RGBW circuit (Loxone ColorPickerV2 in HA)", () => {
    const h = hass(
      st("light.led", "on", {
        supported_color_modes: ["color_temp", "hs"],
        hs_color: [30, 80],
        rgb_color: [255, 153, 51],
        color_temp_kelvin: null,
        min_color_temp_kelvin: 2700,
        max_color_temp_kelvin: 6500,
        brightness: 200,
      }),
    );
    expect(buildLightView(h, "light.led")!.color).toEqual({
      hs: true,
      temp: true,
      hsColor: [30, 80],
      rgb: [255, 153, 51],
      kelvin: null,
      minKelvin: 2700,
      maxKelvin: 6500,
      white: false,
    });
  });

  it("knows when the light shows white", () => {
    const h = hass(
      st("light.led", "on", { supported_color_modes: ["color_temp", "hs"], color_mode: "color_temp", color_temp_kelvin: 3000 }),
      st("light.cct", "on", { supported_color_modes: ["color_temp"] }),
    );
    expect(buildLightView(h, "light.led")!.color.white).toBe(true);
    expect(buildLightView(h, "light.cct")!.color.white).toBe(true);
  });

  it("maps the white circle from cold (top) to warm (bottom)", () => {
    expect(kelvinFromY(0, 200, 2700, 6500)).toBe(6500);
    expect(kelvinFromY(200, 200, 2700, 6500)).toBe(2700);
    expect(kelvinFromY(100, 200, 2700, 6500)).toBe(4600);
    expect(kelvinFromY(-20, 200, 2700, 6500)).toBe(6500); // clamped
    expect(yFromKelvin(6500, 2700, 6500)).toBe(0);
    expect(yFromKelvin(2700, 2700, 6500)).toBe(1);
    expect(yFromKelvin(4600, 2700, 6500)).toBeCloseTo(0.5);
  });

  it("has no colour for a plain dimmer", () => {
    const h = hass(st("light.dim", "on", { supported_color_modes: ["brightness"] }));
    expect(buildLightView(h, "light.dim")!.color).toMatchObject({ hs: false, temp: false });
  });

  it("maps wheel points to hue and saturation and back", () => {
    expect(hsFromPoint(100, 0, 100)).toEqual([0, 100]); // right: red
    expect(hsFromPoint(0, 100, 100)).toEqual([90, 100]); // down: clockwise
    expect(hsFromPoint(-50, 0, 100)).toEqual([180, 50]);
    expect(hsFromPoint(0, 0, 100)).toEqual([0, 0]); // centre: white
    expect(hsFromPoint(300, 0, 100)).toEqual([0, 100]); // outside: clamped
    const [x, y] = pointFromHs(180, 50, 100);
    expect(x).toBeCloseTo(-50);
    expect(y).toBeCloseTo(0);
  });

  it("turns a white temperature into a swatch colour", () => {
    const [r, , b] = kelvinToRgb(2700);
    expect(r).toBe(255);
    expect(b).toBeLessThan(200); // warm
    const cool = kelvinToRgb(6500);
    expect(cool[2]).toBeGreaterThan(240);
  });
});

describe("stepBrightness", () => {
  it("goes to the next five percent", () => {
    expect(stepBrightness(40, 1)).toBe(45);
    expect(stepBrightness(40, -1)).toBe(35);
    expect(stepBrightness(38, 1)).toBe(40);
    expect(stepBrightness(38, -1)).toBe(35);
  });
  it("stays between 1 and 100 percent", () => {
    expect(stepBrightness(100, 1)).toBe(100);
    expect(stepBrightness(5, -1)).toBe(1);
    expect(stepBrightness(1, 1)).toBe(5);
    expect(stepBrightness(0, 1)).toBe(5);
  });
});
