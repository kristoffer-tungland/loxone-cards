import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  clock,
  colorName,
  cssOf,
  daylightCall,
  daylightConfig,
  daylightKey,
  duration,
  hexToHsv,
  intervalAt,
  intervalIndex,
  kelvinCall,
  masterCall,
  masterColor,
  masterView,
  parseColor,
  restoreCalls,
  running,
  runningOf,
  sequenceCall,
  sequenceKey,
  setsKelvin,
  stripes,
  toHex,
  toMinutes,
  withBrightness,
  withKelvin,
} from "../src/light-controller/colors";
import { circuitCall, circuitView, lightCircuitNames, lightCircuits } from "../src/light-controller/circuits";
import { colorAt, ColorPage, daylightCurve, moved } from "../src/light-controller/color-page";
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
    expect(master).toEqual({ picker: "Lumitech", minKelvin: 2700, maxKelvin: 6500, color: "hsv(120,80,50)", running: { sequence: null, daylight: false } });
    expect(masterView(controller(), master).color).toMatchObject({ hs: true, temp: true, hsColor: [120, 80], white: false });
    expect(masterView(controller(), { ...master, picker: "Rgb" }).color).toMatchObject({ hs: true, temp: true });
    expect(masterColor(hass(), controller({ circuits: [{ key: "AI1" }] }))).toBeNull();
    expect(masterColor(hass(), controller({ master_color: null }))).toBeNull();
    expect(masterColor({ ...hass(), services: { loxone: {} } }, controller())).toBeNull();
  });

  it("takes over a colour changer that runs", () => {
    const running = (sequence: unknown) =>
      masterColor(hass(), controller({ master_color: { picker: "Rgb", color: "hsv(1,1,1)", sequence } }))!.running.sequence;
    expect(running({ interval: 30, colors: ["hsv(0,100,100)", "temp(100,3000)"] })).toEqual({ interval: 30, colors: ["hsv(0,100,100)", "temp(100,3000)"] });
    expect(running({ interval: 30, colors: ["hsv(0,100,100)"] })).toBeNull();
  });

  it("lets every colour circuit follow the daylight, also an RGB one", () => {
    expect(["light.strip", "light.ceiling", "light.shelf"].map((id) => daylightKey(hass(), ID, id))).toEqual(["AI1", null, "AI3"]);
    expect(daylightKey({ ...hass(), services: { loxone: {} } }, ID, "light.strip")).toBeNull();
    expect(daylightConfig(hass(), controller())).toEqual({ sun: true, from: 480, until: 1200, warm: null, cold: null });
    expect(daylightConfig(hass(), controller({ daylight_config: null }))).toBeNull();
    const only = (picker: string | null) => controller({ circuits: [{ key: "AI1", name: "Strip", type: "X", picker }] });
    expect(daylightConfig(hass(), only("Rgb"))).not.toBeNull();
    expect(daylightConfig(hass(), only(null))).toBeNull();
  });

  it("sends what PyLoxone's actions take", () => {
    expect(masterCall(ID, { mode: "color", hue: 360, saturation: 50.4, brightness: 0 }).data).toEqual({
      entity_id: ID, circuit: "masterColor", hue: 0, saturation: 50, brightness: 100,
    });
    expect(masterCall(ID, { mode: "white", kelvin: 3000, brightness: 40 }).data).toEqual({
      entity_id: ID, circuit: "masterColor", color_temp_kelvin: 3000, brightness: 40,
    });
    expect(sequenceCall(ID, "AI1", { interval: 99999, colors: ["a", "b"] }).data.interval).toBe(3600);
    expect(daylightCall(ID, { sun: false, from: 60, until: 120, warm: 2700, cold: 6500 })?.data).toEqual({
      entity_id: ID, mode: "custom", from_minutes: 60, until_minutes: 120,
    });
    expect(daylightCall(ID, { sun: true, from: null, until: 120, warm: null, cold: null })).toBeNull();
    expect([clock(485), toMinutes("08:05"), toMinutes("")]).toEqual(["08:05", 485, null]);
  });

  it("tells a sequence from the daylight and from a colour chosen since", () => {
    const colors = ["hsv(0,100,100)", "hsv(240,100,100)"];
    expect(runningOf({ interval: 7, colors, type: 0 }, "hsv(100,100,50)")).toEqual({ sequence: { interval: 7, colors }, daylight: false });
    expect(runningOf({ interval: 7, colors }, "temp(100,3000)")).toEqual({ sequence: null, daylight: false });
    expect(runningOf({ interval: 60, colors: ["temp(100,2700)", "temp(100,6500)"], type: 2 }, "temp(80,4000)")).toEqual({ sequence: null, daylight: true });
    for (const none of [null, undefined, {}, { colors: "x" }]) expect(runningOf(none, null)).toEqual({ sequence: null, daylight: false });
  });

  it("finds what runs on one circuit, and which can have a sequence", () => {
    const sequence = { interval: 7, colors: ["hsv(0,100,100)", "hsv(240,100,100)"] };
    const circuits = [
      { key: "AI1", picker: "Lumitech", color: "hsv(0,100,100)", sequence },
      { key: "AI2", picker: null },
      { key: "AI3", picker: "TunableWhite" },
    ];
    const h = hass(controller({ circuits }));
    expect(running(h, ID, "light.strip").sequence).toEqual(sequence);
    expect(running(h, ID, "light.shelf").sequence).toBeNull();
    expect(["light.strip", "light.ceiling", "light.shelf", "masterColor"].map((id) => sequenceKey(h, ID, id))).toEqual(["AI1", null, null, "masterColor"]);
    expect(sequenceKey({ ...h, services: { loxone: {} } }, ID, "light.strip")).toBeNull();
  });

  it("names colours and shows several", () => {
    expect(colorName(parseColor("hsv(57,100,100)")!)).toBe("lc_yellow");
    expect(colorName(parseColor("hsv(350,100,100)")!)).toBe("lc_red");
    expect(colorName(parseColor("hsv(200,3,100)")!)).toBe("lc_white");
    expect(colorName(parseColor("temp(50,4000)")!)).toBe("lc_neutral_white");
    expect(stripes(["hsv(0,100,1)", "hsv(240,100,1)"])).toBe("linear-gradient(90deg, hsl(0 100% 50%) 0% 50%, hsl(240 100% 50%) 50% 100%)");
    expect([withBrightness("hsv(1,2,3)", 40), withBrightness("temp(3,2700)", 40)]).toEqual(["hsv(1,2,40)", "temp(40,2700)"]);
  });

  it("steps the interval", () => {
    expect(intervalAt(intervalIndex(7) + 1)).toBe(8);
    expect(intervalAt(intervalIndex(62))).toBe(60);
    expect([intervalAt(-1), intervalAt(999)]).toEqual([1, 3600]);
    expect([7, 90, 120, 130, 3600].map(duration)).toEqual(["7 s", "90 s", "2 min", "130 s", "60 min"]);
  });

  it("reads the colour field and moves a colour of the sequence", () => {
    expect(colorAt(50, 90, 100, 180)).toEqual({ hue: 180, saturation: 50 });
    expect(colorAt(500, -5, 100, 180)).toEqual({ hue: 359, saturation: 0 });
    expect(moved(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moved(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  });
});

describe("circuits without a light entity", () => {
  const listed = (actions = ["set_circuit", "set_color", "start_daylight", "set_color_sequence"]): HomeAssistant => {
    const base = hass(
      controller({
        circuits: [
          { key: "AI1", name: "Strip", type: "ColorPickerV2", picker: "Lumitech", tw_min: 2700, tw_max: 6000, color: "hsv(120,80,50)" },
          { key: "AI2", name: "Ceiling", type: "Dimmer", picker: null, position: 30 },
          { key: "AI3", name: "Socket", type: "Switch", picker: null, on: true },
          { key: "AI4", name: "Other", type: "Something" },
        ],
      }),
    );
    for (const id of ["light.strip", "light.ceiling", "light.shelf"]) {
      delete base.states[id];
      delete base.entities[id];
    }
    return { ...base, services: { loxone: Object.fromEntries(actions.map((name) => [name, {}])) } };
  };
  const view = (id: string, h = listed()) => circuitView(h, ID, id)!;

  it("come from the controller, in its order and with the names of Loxone", () => {
    const h = listed();
    expect(lightCircuits(h, ID)).toEqual(["circuit:AI1", "circuit:AI2", "circuit:AI3"]);
    expect(lightCircuitNames(h, ID, lightCircuits(h, ID))).toEqual(["Strip", "Ceiling", "Socket"]);
    h.states["light.ceiling"] = st("light.ceiling", { uuid: "lc/AI2", friendly_name: "My ceiling" });
    h.entities["light.ceiling"] = { entity_id: "light.ceiling", device_id: "d", platform: "loxone" };
    expect(lightCircuits(h, ID)).toEqual(["circuit:AI1", "light.ceiling", "circuit:AI3"]);
    expect(lightCircuitNames(h, ID, lightCircuits(h, ID))).toEqual(["Strip", "My ceiling", "Socket"]);
  });

  it("leave lights with an entity as they are", () => {
    expect(lightCircuits(hass(), ID)).toEqual(["light.strip", "light.ceiling", "light.shelf"]);
    const old = hass();
    old.states["light.strip"] = st("light.strip", {});
    expect(lightCircuits(old, ID)).toEqual(["light.strip", "light.ceiling", "light.shelf"]);
  });

  it("are only there when PyLoxone can change them", () => {
    expect(lightCircuits(listed([]), ID)).toEqual([]);
    expect(lightCircuits(listed(["set_circuit"]), ID)).toEqual(["circuit:AI2", "circuit:AI3"]);
  });

  it("are read as a light", () => {
    expect(view("circuit:AI1")).toMatchObject({ on: true, brightness: 50, dimmable: true, color: { hs: true, temp: true, hsColor: [120, 80], maxKelvin: 6000 } });
    expect(view("circuit:AI2")).toMatchObject({ on: true, brightness: 30, dimmable: true });
    expect(view("circuit:AI3")).toMatchObject({ on: true, brightness: null, dimmable: false });
    expect(circuitView(listed(), ID, "circuit:AI9")).toBeUndefined();
    expect(daylightKey(listed(), ID, "circuit:AI1")).toBe("AI1");
    expect(sequenceKey(listed(), ID, "circuit:AI1")).toBe("AI1");
  });

  it("are changed with PyLoxone's own actions", () => {
    const data = (id: string, service: string, change = {}) => {
      const { domain, service: name, data: sent } = circuitCall(ID, view(id), service, change);
      expect([domain, sent.entity_id]).toEqual(["loxone", ID]);
      const { entity_id: _, ...rest } = sent;
      return [name, rest];
    };
    expect(data("circuit:AI3", "turn_off")).toEqual(["set_circuit", { circuit: "AI3", on: false }]);
    expect(data("circuit:AI2", "turn_on", { brightness_pct: 70 })).toEqual(["set_circuit", { circuit: "AI2", brightness: 70 }]);
    expect(data("circuit:AI2", "turn_off")).toEqual(["set_circuit", { circuit: "AI2", brightness: 0 }]);
    expect(data("circuit:AI1", "turn_on", { brightness_pct: 20 })).toEqual(["set_color", { circuit: "AI1", hue: 120, saturation: 80, brightness: 20 }]);
    expect(data("circuit:AI1", "turn_on", { color_temp_kelvin: 3000 })).toEqual(["set_color", { circuit: "AI1", color_temp_kelvin: 3000, brightness: 50 }]);
    expect(data("circuit:AI1", "turn_off")).toEqual(["set_color", { circuit: "AI1", hue: 120, saturation: 80, brightness: 0 }]);
  });
});

describe("the two temperatures of the daylight", () => {
  const warmth = (minTemp: unknown, maxTemp: unknown) => {
    const { warm, cold } = daylightConfig(hass(), controller({ daylight_config: { mode: 1, from: 480, until: 1200, minTemp, maxTemp } }))!;
    return [warm, cold];
  };
  it("are read only where the Miniserver tells both", () => {
    expect(warmth(2700, 6500)).toEqual([2700, 6500]);
    expect(warmth(2700, undefined)).toEqual([null, null]);
  });
  it("can be set only with a PyLoxone that has the fields, without touching the times", () => {
    expect(setsKelvin(hass())).toBe(false);
    expect(setsKelvin({ ...hass(), services: { loxone: { set_daylight_config: { fields: { min_temp: {}, max_temp: {} } } } } })).toBe(true);
    expect(kelvinCall(ID, { sun: true, from: 1, until: 2, warm: 2700, cold: 6500 })?.data).toEqual({ entity_id: ID, min_temp: 2700, max_temp: 6500 });
  });
  it("stay in their ranges and apart", () => {
    const day = { sun: true, from: 1, until: 2, warm: 2700, cold: 4000 };
    expect(withKelvin(day, { warm: 4200 })).toMatchObject({ warm: 4000, cold: 4100 });
    expect(withKelvin({ ...day, warm: 4000, cold: 6000 }, { cold: 3000 })).toMatchObject({ warm: 3900, cold: 4000 });
    expect(withKelvin(day, { warm: 2710 }).warm).toBe(2700);
  });
  it("are the ends of the curve, which is as high on both sides", () => {
    const curve = daylightCurve(2700, 6500);
    expect(curve[0][1]).toBeGreaterThan(curve[50][1]);
    expect(curve[10][1]).toBeCloseTo(curve[90][1]);
  });
});

describe("the cross and the check mark of the colour page", () => {
  beforeAll(() => void vi.stubGlobal("window", { setTimeout: () => 0, clearTimeout: () => undefined }));
  afterAll(() => void vi.unstubAllGlobals());
  const colors = ["hsv(0,100,60)", "hsv(120,100,60)"];
  const lit = (strip: Record<string, unknown>) =>
    controller({
      circuits: [
        { key: "AI1", name: "Strip", type: "ColorPickerV2", picker: "Lumitech", tw_min: 2700, tw_max: 6500, ...strip },
        { key: "AI3", name: "Shelf", type: "ColorPickerV2", picker: "Rgb", color: "hsv(0,100,0)", sequence: { interval: 5, colors, type: 0 } },
      ],
    });
  /** The page on the strip, with what it sends. */
  const open = (strip: Record<string, unknown>) => {
    const host = { addController: () => undefined, requestUpdate: () => undefined, hass: hass(lit(strip)) };
    const sent: Array<[string, Record<string, unknown>]> = [];
    let closed = 0;
    const page = new ColorPage(host as never, {
      entity: () => ID,
      view: (id) => circuitView(host.hass, ID, id),
      set: (id, data) => sent.push([id, data]),
      call: ({ service, data }) => sent.push([service, data]),
      started: () => undefined,
      close: () => closed++,
      turned: () => undefined,
    });
    page.open("circuit:AI1");
    const inner = page as unknown as { choose: (tab: string) => void };
    return { page, sent, choose: (tab: string) => inner.choose(tab), closed: () => closed };
  };

  it("puts back a white tone, a sequence and the daylight, and leaves off what was off", () => {
    const restore = (strip: Record<string, unknown>, light = "circuit:AI1") => restoreCalls(hass(lit(strip)), ID, light).map(({ service, data }) => [service, data]);
    expect(restore({ color: "temp(40,3000)" })).toEqual([["set_color", { entity_id: ID, circuit: "AI1", color_temp_kelvin: 3000, brightness: 40 }]]);
    expect(restore({ color: colors[0], sequence: { interval: 5, colors, type: 0 } })).toEqual([["set_color_sequence", { entity_id: ID, circuit: "AI1", interval: 5, colors }]]);
    const day = { color: "temp(40,3000)", sequence: { interval: 60, colors: ["temp(100,2700)", "temp(100,6500)"], type: 2 } };
    expect(restore(day)).toEqual([["start_daylight", { entity_id: ID, circuit: "AI1", brightness: 40 }]]);
    // All circuits, each to its own.
    expect(restore(day, "masterColor").map(([service]) => service)).toEqual(["start_daylight", "set_color"]);
  });
  it("starts the daylight when it is chosen, and only then the cross puts something back", () => {
    const untouched = open({ color: "temp(40,3000)" });
    untouched.page.cancel();
    expect(untouched.sent).toEqual([]);
    const { page, sent, choose, closed } = open({ color: "temp(40,3000)" });
    choose("daylight");
    expect(sent.map(([service]) => service)).toEqual(["start_daylight"]);
    page.cancel();
    expect(sent[1]).toEqual(["set_color", { entity_id: ID, circuit: "AI1", color_temp_kelvin: 3000, brightness: 40 }]);
    expect(closed()).toBe(1);
  });
  it("starts a sequence that was only looked at with the check mark, and nothing twice", () => {
    const { page, sent, choose } = open({ color: "temp(40,3000)" });
    choose("sequence");
    expect(sent).toEqual([]);
    page.apply();
    expect(sent.map(([service]) => service)).toEqual(["set_color_sequence"]);
    const day = open({ color: "temp(40,3000)" });
    day.choose("daylight");
    day.page.apply();
    expect(day.sent).toHaveLength(1);
  });
});
