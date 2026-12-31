import { describe, expect, it } from "vitest";

import {
  clock,
  cssOf,
  daylightCall,
  daylightConfig,
  daylightKey,
  hexToHsv,
  masterCall,
  masterColor,
  masterView,
  parseColor,
  sequenceCall,
  toHex,
  toMinutes,
} from "../src/light-controller/colors";
import type { HassEntityState, HomeAssistant } from "../src/types";

const ID = "light.living";
const st = (entity_id: string, attributes: Record<string, unknown>): HassEntityState => ({
  entity_id, state: "on", attributes, last_changed: "", last_updated: "",
});
/** As PyLoxone 0.15.0 gives a lighting controller with a strip and a dimmer. */
const controller = (attributes: Record<string, unknown> = {}) =>
  st(ID, {
    uuid: "lc",
    effect_list: ["Day", "Off"],
    circuits: [
      { key: "AI1", name: "Strip", type: "ColorPickerV2", picker: "Lumitech" },
      { key: "AI2", name: "Ceiling", type: "Dimmer", picker: null },
      { key: "AI3", name: "Shelf", type: "ColorPickerV2", picker: "Rgb" },
    ],
    master_color: { picker: "Lumitech", tw_min: 2700, tw_max: 6500, color: "hsv(120,80,50)", sequence: null },
    daylight_config: { mode: 0, from: 480, until: 1200 },
    ...attributes,
  });
const hass = (stateObj = controller()): HomeAssistant => {
  const states = [stateObj, st("light.strip", { uuid: "lc/AI1" }), st("light.ceiling", { uuid: "lc/AI2" }), st("light.shelf", { uuid: "lc/AI3" })];
  return {
    states: Object.fromEntries(states.map((state) => [state.entity_id, state])),
    entities: Object.fromEntries(states.map(({ entity_id }) => [entity_id, { entity_id, device_id: "d", platform: "loxone" }])),
    devices: {},
    services: { loxone: { set_color: {}, set_color_sequence: {}, start_daylight: {}, set_daylight_config: {} } },
  };
};

describe("colors of a light controller", () => {
  it("reads the colours of the Miniserver", () => {
    expect(parseColor("hsv(268,70,40)")).toEqual({ mode: "color", hue: 268, saturation: 70, brightness: 40 });
    expect(parseColor("temp(60,3100)")).toEqual({ mode: "white", brightness: 60, kelvin: 3100 });
    for (const wrong of ["temp(60)", "hsv(1,2)", "temp(1,2,3)", "red", null]) expect(parseColor(wrong)).toBeNull();
    expect(cssOf("hsv(0,100,10)")).toBe("hsl(0 100% 50%)");
  });

  it("goes to a colour field and back", () => {
    for (const color of ["hsv(0,100,100)", "hsv(240,100,100)", "hsv(120,50,60)", "hsv(0,0,100)"]) expect(hexToHsv(toHex(color))).toBe(color);
    expect(toHex("hsv(240,100,100)")).toBe("#0000ff");
  });

  it("has a colour for all circuits only where there are several", () => {
    const master = masterColor(hass(), controller())!;
    expect(master).toEqual({ picker: "Lumitech", minKelvin: 2700, maxKelvin: 6500, color: "hsv(120,80,50)", sequence: null });
    expect(masterView(controller(), master).color).toMatchObject({ hs: true, temp: true, hsColor: [120, 80], white: false });
    expect(masterColor(hass(), controller({ circuits: [{ key: "AI1" }] }))).toBeNull();
    expect(masterColor(hass(), controller({ master_color: null }))).toBeNull();
    expect(masterColor({ ...hass(), services: { loxone: {} } }, controller())).toBeNull();
  });

  it("takes over a colour changer that runs", () => {
    const running = (sequence: unknown) =>
      masterColor(hass(), controller({ master_color: { picker: "Rgb", color: "hsv(1,1,1)", sequence } }))!.sequence;
    expect(running({ interval: 30, colors: ["hsv(0,100,100)", "temp(100,3000)"] })).toEqual({ interval: 30, colors: ["hsv(0,100,100)", "temp(100,3000)"] });
    expect(running({ interval: 30, colors: ["hsv(0,100,100)"] })).toBeNull();
  });

  it("lets only circuits with white tones follow the daylight", () => {
    expect(["light.strip", "light.ceiling", "light.shelf"].map((id) => daylightKey(hass(), ID, id))).toEqual(["AI1", null, null]);
    expect(daylightKey({ ...hass(), services: { loxone: {} } }, ID, "light.strip")).toBeNull();
    expect(daylightConfig(hass(), controller())).toEqual({ sun: true, from: 480, until: 1200 });
    expect(daylightConfig(hass(), controller({ daylight_config: null }))).toBeNull();
  });

  it("sends what PyLoxone's actions take", () => {
    expect(masterCall(ID, { mode: "color", hue: 360, saturation: 50.4, brightness: 0 }).data).toEqual({
      entity_id: ID, circuit: "masterColor", hue: 0, saturation: 50, brightness: 100,
    });
    expect(masterCall(ID, { mode: "white", kelvin: 3000, brightness: 40 }).data).toEqual({
      entity_id: ID, circuit: "masterColor", color_temp_kelvin: 3000, brightness: 40,
    });
    expect(sequenceCall(ID, { interval: 99999, colors: ["a", "b"] }).data.interval).toBe(3600);
    expect(daylightCall(ID, { sun: false, from: 60, until: 120 })?.data).toEqual({
      entity_id: ID, mode: "custom", from_minutes: 60, until_minutes: 120,
    });
    expect(daylightCall(ID, { sun: true, from: null, until: 120 })).toBeNull();
    expect([clock(485), toMinutes("08:05"), toMinutes("")]).toEqual(["08:05", 485, null]);
  });
});
