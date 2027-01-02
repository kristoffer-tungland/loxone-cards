import { describe, expect, it } from "vitest";

import { formatMinutes, formatUntil } from "../src/localize";
import {
  activity,
  buildRoomView,
  defaultEnd,
  findSiblings,
  heatingShare,
  humidityLevel,
  minutesToTarget,
  modeSegments,
  runningMode,
  samplesFromHistory,
  splitTemperature,
  stepLimit,
  stepTarget,
  automaticMode,
  operatingMode,
  operatingModes,
  supportsEndTime,
  temperatureTrend,
  toLocalInput,
  tomorrowAt,
  type Sample,
} from "../src/room-controller/model";
import { storedValues } from "../src/room-controller/temperatures";
import type { HassEntityState, HomeAssistant } from "../src/types";

const DEVICE = "dev-bathroom";

function st(entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntityState {
  return { entity_id, state, attributes, last_changed: "", last_updated: "" };
}

/** A room controller as PyLoxone exposes it (entity ids as in a real install). */
function hass(reason = "None", climate: Record<string, unknown> = {}): HomeAssistant {
  const states = [
    st("climate.bathroom_room_controller", "auto", {
      hvac_modes: ["auto", "off", "heat"],
      min_temp: 5,
      max_temp: 40,
      target_temp_step: 0.5,
      preset_modes: ["Comfort temperature", "Eco temperature", "Building protection"],
      current_temperature: 26.8,
      temperature: 26.5,
      current_humidity: 34.1,
      hvac_action: "idle",
      preset_mode: "Comfort temperature",
      is_overridden: false,
      demand: 0,
      ...climate,
    }),
    st("sensor.bathroom_room_controller_override_reason", reason, {
      device_class: "enum",
      options: ["None", "Presence", "Window Open", "Comfort Override", "Load shedding"],
    }),
    st("sensor.bathroom_room_controller_comfort_temperature", "26.5", { device_class: "temperature" }),
    st("sensor.bathroom_room_controller_comfort_temperature_cool", "29.0", { device_class: "temperature" }),
    st("switch.bathroom_room_controller_comfort_override", "off"),
  ];
  return {
    states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
    entities: Object.fromEntries(states.map((s) => [s.entity_id, { entity_id: s.entity_id, device_id: DEVICE }])),
    devices: { [DEVICE]: { id: DEVICE, name: "Room controller", model: "RoomControllerV2", area_id: "bathroom" } },
    areas: { bathroom: { area_id: "bathroom", name: "Bathroom" } },
    locale: { language: "nb" },
  };
}

describe("room view", () => {
  it("finds the siblings by kind", () => {
    expect(findSiblings(hass(), "climate.bathroom_room_controller")).toEqual({
      overrideReason: "sensor.bathroom_room_controller_override_reason",
      comfortTemperature: "sensor.bathroom_room_controller_comfort_temperature",
      comfortTemperatureCool: "sensor.bathroom_room_controller_comfort_temperature_cool",
      comfortOverride: "switch.bathroom_room_controller_comfort_override",
    });
  });

  it("ignores helpers on the device and an unavailable duplicate override reason", () => {
    // As in a real install: a template floor-temperature helper attached to the
    // controller's device, and an old override-reason sensor left unavailable.
    const h = hass();
    const add = (entity_id: string, state: string, attributes: Record<string, unknown>, platform = "loxone") => {
      h.states[entity_id] = st(entity_id, state, attributes);
      h.entities[entity_id] = { entity_id, device_id: DEVICE, platform };
    };
    for (const entry of Object.values(h.entities)) entry.platform = "loxone";
    add("sensor.bathroom_floor_temperature", "26.3", { device_class: "temperature" }, "template");
    const old = "sensor.bathroom_room_controller_override_reason";
    h.states[old] = { ...h.states[old], state: "unavailable" };
    add("sensor.bathroom_room_controller_override_reason_2", "Load shedding", {
      device_class: "enum",
      options: ["None", "Window Open", "Load shedding"],
    });
    const siblings = findSiblings(h, "climate.bathroom_room_controller");
    expect(siblings.comfortTemperature).toBe("sensor.bathroom_room_controller_comfort_temperature");
    expect(siblings.overrideReason).toBe("sensor.bathroom_room_controller_override_reason_2");
    expect(buildRoomView(h, "climate.bathroom_room_controller")!.loadShedding).toBe(true);
  });

  it("reads the climate state and names the room after its area", () => {
    const view = buildRoomView(hass(), "climate.bathroom_room_controller")!;
    expect(view).toMatchObject({
      name: "Bathroom",
      current: 26.8,
      target: 26.5,
      humidity: 34.1,
      presetMode: "Comfort temperature",
      comfortTemperature: 26.5,
      overridden: false,
      overrideReason: null,
      loadShedding: false,
      windowOpen: false,
    });
  });

  it("recognises load shedding and an open window", () => {
    expect(buildRoomView(hass("Load shedding"), "climate.bathroom_room_controller")!.loadShedding).toBe(true);
    const window = buildRoomView(hass("Window Open"), "climate.bathroom_room_controller")!;
    expect(window.windowOpen).toBe(true);
    expect(window.overridden).toBe(true);
  });

  it("reads the reasons of PyLoxone 0.18.0 and those after it alike", () => {
    const view = (reason: string, options: string[]) => {
      const h = hass(reason, { is_overridden: true, operating_mode: 0, active_mode: 1 });
      const sensor = h.states["sensor.bathroom_room_controller_override_reason"];
      sensor.attributes = { ...sensor.attributes, options };
      return buildRoomView(h, "climate.bathroom_room_controller")!;
    };
    const both: Array<[string, string]> = [
      ["None", "none"], ["Window Open", "window_open"], ["Load shedding", "load_shedding"], ["Eco+ Override", "eco_plus_override"],
      ["No Heating Available", "no_heating_available"], ["Heating blocked by outdoor temperature limit", "heating_outdoor_temperature_limit"],
      ["Unknown (29)", "unknown_29"],
    ];
    for (const [before, after] of both) {
      const old = view(before, ["None", "Window Open"]);
      const now = view(after, ["none", "window_open"]);
      expect(now.siblings.overrideReason).toBeDefined();
      expect(now).toEqual(old);
    }
    expect(view("window_open", ["none", "window_open"])).toMatchObject({ windowOpen: true, overridden: true });
    expect(view("load_shedding", ["none", "window_open"]).loadShedding).toBe(true);
    // It only holds the heating back: the room is still on its schedule.
    expect(view("no_heating_available", ["none", "window_open"]).onSchedule).toBe(true);
    expect(view("unknown_29", ["none", "window_open"]).overrideReason).toBe("Unknown (29)");
  });

  it("does not count presence as an override", () => {
    expect(buildRoomView(hass("Presence"), "climate.bathroom_room_controller")!.overridden).toBe(false);
  });

  it("shows heating like the Loxone app: below target in a heating mode", () => {
    const base = { hvac_modes: ["auto", "off", "heat"], hvac_action: "idle", temperature: 25 };
    expect(activity("auto", { ...base, current_temperature: 24.9 })).toBe("heating");
    expect(activity("auto", { ...base, current_temperature: 25 })).toBe("idle");
    expect(activity("off", { ...base, current_temperature: 20 })).toBe("off");
    expect(activity("auto", { ...base, hvac_action: "heating", current_temperature: 26 })).toBe("heating");
    // history rows have no hvac_modes: auto still heats
    expect(activity("auto", { temperature: 25, current_temperature: 24.9 })).toBe("heating");
    expect(activity("auto", { temperature: 25, current_temperature: 27 })).toBe("idle");
    // no cooling without a cooling mode
    expect(activity("auto", { ...base, current_temperature: 27 })).toBe("idle");
    expect(
      activity("auto", { ...base, hvac_modes: ["auto", "cool"], current_temperature: 27 }),
    ).toBe("cooling");
  });

  it("returns nothing for an unknown entity", () => {
    expect(buildRoomView(hass(), "climate.nope")).toBeUndefined();
  });

  it("clamps and rounds the target to the step", () => {
    const view = { minTemp: 5, maxTemp: 30, step: 0.5 };
    expect(stepTarget(view, 21.3)).toBe(21.5);
    expect(stepTarget(view, 31)).toBe(30);
    expect(stepTarget(view, 2)).toBe(5);
  });
});

const H = 3_600_000;
const NOW = 100 * H;

function sample(hoursAgo: number, current: number | null, heating = false, target = 22, mode: string | null = null): Sample {
  return { t: NOW - hoursAgo * H, current, target, heating, mode, hvac: mode === "off" ? "off" : "auto" };
}

describe("history analysis", () => {
  it("parses compressed history rows, carrying attributes forward", () => {
    const samples = samplesFromHistory([
      { s: "auto", a: { current_temperature: 20, temperature: 22, hvac_action: "heating", preset_mode: "Comfort" }, lu: 10 },
      { s: "off", lu: 20 },
      { s: "auto", a: { current_temperature: 21, temperature: 22, hvac_action: "idle", preset_mode: "Eco" }, lu: 30 },
    ]);
    expect(samples).toEqual([
      { t: 10_000, current: 20, target: 22, heating: true, mode: "Comfort", hvac: "auto" },
      { t: 20_000, current: 20, target: 22, heating: false, mode: "off", hvac: "off" },
      { t: 30_000, current: 21, target: 22, heating: true, mode: "Eco", hvac: "auto" }, // below target in auto
    ]);
  });

  it("skips unavailable rows, so a restart is not logged as a change", () => {
    const samples = samplesFromHistory([
      { s: "auto", a: { current_temperature: 20, temperature: 22, preset_mode: "Comfort" }, lu: 10 },
      { s: "unavailable", a: {}, lu: 20 },
      { s: "off", a: { current_temperature: null, hvac_action: "idle" }, lu: 25 }, // integration starting
      { s: "auto", a: { current_temperature: 20, temperature: 22, preset_mode: "Comfort" }, lu: 30 },
    ]);
    expect(samples).toHaveLength(2);
  });

  it("computes the heating share of the window", () => {
    const samples = [sample(4, 20, true), sample(3, 21, false), sample(1, 21, true)];
    // heating 4h->3h and 1h->now out of 4 h
    expect(heatingShare(samples, NOW - 4 * H, NOW)).toBeCloseTo(0.5);
    // a window starting before the first sample only counts the covered part
    expect(heatingShare(samples, NOW - 24 * H, NOW)).toBeCloseTo(0.5);
    expect(heatingShare([], NOW - H, NOW)).toBeNull();
  });

  it("fits the temperature trend in °C per hour", () => {
    const rising = [sample(1, 20), sample(0.75, 20.25), sample(0.5, 20.5), sample(0.25, 20.75), sample(0, 21)];
    expect(temperatureTrend(rising, NOW)).toBeCloseTo(1);
    // too few points or too short a span gives no trend
    expect(temperatureTrend([sample(0.1, 20), sample(0, 21)], NOW)).toBeNull();
    expect(temperatureTrend([sample(0.1, 20), sample(0.05, 20), sample(0, 21)], NOW)).toBeNull();
  });

  it("estimates the time to target only when moving towards it", () => {
    expect(minutesToTarget(20, 22, 1)).toBe(120);
    expect(minutesToTarget(22, 20, -2)).toBe(60);
    expect(minutesToTarget(20, 22, -1)).toBeNull(); // moving away
    expect(minutesToTarget(20, 22, 0.05)).toBeNull(); // too flat
    expect(minutesToTarget(21.9, 22, 1)).toBeNull(); // already there
    expect(minutesToTarget(null, 22, 1)).toBeNull();
  });

  it("merges the modes into day segments", () => {
    const samples = [
      sample(5, 20, false, 22, "Eco"),
      sample(4, 20, false, 22, "Comfort"),
      sample(3, 20, false, 22, "Comfort"),
      sample(1, 20, false, 22, "Eco"),
    ];
    expect(modeSegments(samples, NOW - 4.5 * H, NOW)).toEqual([
      { mode: "Eco", from: NOW - 4.5 * H, to: NOW - 4 * H },
      { mode: "Comfort", from: NOW - 4 * H, to: NOW - 1 * H },
      { mode: "Eco", from: NOW - 1 * H, to: NOW },
    ]);
  });

  it("splits a temperature like Loxone writes it", () => {
    expect(splitTemperature(26.7)).toEqual({ whole: "26", decimal: "7" });
    expect(splitTemperature(21.96)).toEqual({ whole: "22", decimal: "0" });
    expect(splitTemperature(-0.4)).toEqual({ whole: "-0", decimal: "4" });
    expect(splitTemperature(-3.5)).toEqual({ whole: "-3", decimal: "5" });
  });

  it("classifies the humidity", () => {
    expect(humidityLevel(25)).toBe("dry");
    expect(humidityLevel(45)).toBe("ok");
    expect(humidityLevel(70)).toBe("humid");
    expect(humidityLevel(null)).toBeNull();
  });

  it("formats durations", () => {
    expect(formatMinutes({ locale: { language: "nb" } }, 35)).toBe("35 min");
    expect(formatMinutes({ locale: { language: "nb" } }, 80)).toBe("1 t 20 min");
    expect(formatMinutes({ locale: { language: "en" } }, 120)).toBe("2 h");
  });
});

describe("modes with an end time", () => {
  const ID = "climate.bathroom_room_controller";
  const services = { loxone: { set_temperature_mode: {}, set_fixed_setpoint: {}, return_to_schedule: {} } };

  it("knows the running mode by its number, not its name", () => {
    expect([0, 1, 2, 3].map(runningMode)).toEqual(["eco", "comfort", "building_protection", "fixed"]);
    // 22 degrees, heating only: 220 * 256 + 16 + 32
    expect(runningMode(56368)).toBe("fixed");
    expect(runningMode(5)).toBeNull();
    expect(runningMode(null)).toBeNull();
  });

  it("reads the end of the running override and drops one that has passed", () => {
    const end = Date.now() + 3_600_000;
    const at = (ms: number) => new Date(ms).toISOString();
    expect(buildRoomView(hass("None", { override_until: at(end), operating_mode: 0, active_mode: 0 }), ID)).toMatchObject({
      until: end,
      runningMode: "eco",
      automatic: true,
      manual: false,
    });
    expect(buildRoomView(hass("None", { override_until: at(Date.now() - 1000) }), ID)!.until).toBeNull();
    expect(buildRoomView(hass("None", { override_until: null }), ID)!.until).toBeNull();
    expect(buildRoomView(hass("None", { operating_mode: 4 }), ID)).toMatchObject({ automatic: false, manual: true });
    expect(buildRoomView(hass("None", { operating_mode: -1 }), ID)).toMatchObject({ automatic: false, manual: false });
  });

  it("knows when the schedule runs", () => {
    const on = (reason: string, climate: Record<string, unknown>) => buildRoomView(hass(reason, climate), ID)!.onSchedule;
    expect(on("None", { operating_mode: 0 })).toBe(true);
    expect(on("None", { operating_mode: 0, is_overridden: true })).toBe(false);
    expect(on("Window Open", { operating_mode: 0 })).toBe(false);
    expect(on("None", { operating_mode: 0, override_until: new Date(Date.now() + 60_000).toISOString() })).toBe(false);
    expect(on("None", { operating_mode: 3 })).toBe(false);
    expect(on("None", {})).toBe(false);
  });

  it("reads the operating mode, with and without the schedule", () => {
    expect([-1, 0, 1, 2, 3, 4, 5, null].map(operatingMode)).toEqual(["off", "auto", "heating", "cooling", "auto", "heating", "cooling", null]);
    expect(operatingModes({ hvacModes: ["auto", "off", "heat", "cool"], operatingMode: "heating" })).toEqual(["auto", "cooling", "heating", "off"]);
    expect(operatingModes({ hvacModes: ["auto", "off", "heat"], operatingMode: "auto" })).toEqual(["auto", "heating", "off"]);
    expect(operatingModes({ hvacModes: ["auto", "off", "heat"], operatingMode: "off" })).toEqual(["heating", "off"]);
  });

  it("neither heats a room that may only cool nor cools one that may only heat", () => {
    const base = { hvac_modes: ["auto", "off", "heat", "cool"], hvac_action: "idle" };
    expect(activity("auto", { ...base, operating_mode: 2, current_temperature: 20, temperature: 25 })).toBe("idle");
    expect(activity("auto", { ...base, operating_mode: 1, current_temperature: 27, temperature: 25 })).toBe("idle");
    expect(activity("auto", { ...base, operating_mode: 1, current_temperature: 20, temperature: 25 })).toBe("heating");
  });

  it("keeps which mode ran, for when PyLoxone names none", () => {
    const rows = [
      { s: "auto", a: { current_temperature: 21, active_mode: 1, preset_mode: "Komforttemperatur" }, lu: 10 },
      { s: "auto", a: { current_temperature: 21, active_mode: 0, preset_mode: "Eco-temperatur" }, lu: 20 },
    ];
    expect(modeSegments(samplesFromHistory(rows), 0, 30_000).map((s) => s.running)).toEqual(["comfort", "eco"]);
  });

  it("turns a room on, or back to the schedule, without letting it do more than before", () => {
    const both = ["auto", "off", "heat", "cool"];
    expect(automaticMode({ hvacModes: ["auto", "off", "heat"], operatingMode: "off" })).toBe("heating");
    expect(automaticMode({ hvacModes: both, operatingMode: "off" })).toBe("auto");
    expect(automaticMode({ hvacModes: both, operatingMode: "heating" })).toBe("heating");
  });

  it("stays on the schedule when a reason only holds heating or cooling back", () => {
    // PyLoxone sets is_overridden for every reason.
    const on = (reason: string, climate: Record<string, unknown> = {}) =>
      buildRoomView(hass(reason, { operating_mode: 0, active_mode: 1, is_overridden: true, ...climate }), ID)!.onSchedule;
    for (const reason of ["No Heating Available", "Heating Forbidden", "Presence", "Prepare State Heat Up"]) expect(on(reason)).toBe(true);
    for (const reason of ["Comfort Override", "Eco Override", "Manual", "Window Open", "Load shedding", "unavailable"]) expect(on(reason)).toBe(false);
    expect(on("No Heating Available", { override_until: new Date(Date.now() + 60_000).toISOString() })).toBe(false);
  });

  describe("with heating and cooling", () => {
    /** As PyLoxone reports it in automatic mode: two limits, no temperature. */
    const DUAL = {
      hvac_modes: ["auto", "off", "heat", "cool", "heat_cool"],
      temperature: null,
      target_temp_low: 22,
      target_temp_high: 25,
      current_temperature: 22.8,
      operating_mode: 0,
      active_mode: 1,
      comfort_temperature: 22,
      comfort_temperature_cool: 25,
      absent_min_offset: 3,
      absent_max_offset: 2,
      frost_protect_temperature: 7,
      heat_protect_temperature: 32,
    };
    const view = (climate: Record<string, unknown> = {}, options = {}) => buildRoomView(hass("None", { ...DUAL, ...climate }), ID, options)!;

    it("shows the limit the room is at", () => {
      expect(view()).toMatchObject({ target: 22, limits: { min: 22, max: 25, side: "min" }, activity: "idle" });
      expect(view({ current_temperature: 24.4 })).toMatchObject({ target: 25, limits: { side: "max" }, activity: "idle" });
      expect(view({ current_temperature: 24.4, hvac_action: "heating" }).limits!.side).toBe("min");
      expect(view({ current_temperature: 21.5 })).toMatchObject({ target: 22, activity: "heating" });
      expect(view({ current_temperature: 25.6 })).toMatchObject({ target: 25, activity: "cooling" });
      expect(view({ current_temperature: 24.4 }, { side: "min" }).target).toBe(22);
    });

    it("keeps the single target of a fixed setpoint", () => {
      const fixed = { temperature: 23, target_temp_low: null, target_temp_high: null, active_mode: 58992 };
      expect(view(fixed)).toMatchObject({ target: 23, limits: null });
      expect(buildRoomView({ ...hass("None", DUAL), states: { [ID]: st(ID, "off", DUAL) } }, ID)!.limits).toBeNull();
    });

    it("takes the limit from the stored temperatures with a single comfort temperature", () => {
      const single = { target_temp_low: undefined, target_temp_high: undefined };
      expect(view(single)).toMatchObject({ target: 22, limits: { min: 22, max: null, side: "min" } });
      expect(view({ ...single, active_mode: 0 }).limits).toMatchObject({ min: 19, max: 27 });
    });

    it("steps the stored temperature of the running mode", () => {
      const step = (climate: Record<string, unknown>, direction: 1 | -1) => stepLimit(view(climate), storedValues({ ...DUAL, ...climate }), direction);
      const eco = { active_mode: 0, target_temp_low: 19, target_temp_high: 27 };
      expect(step({}, 1)).toEqual({ key: "comfort_heating", value: 22.5 });
      expect(step({ current_temperature: 24.5 }, -1)).toEqual({ key: "comfort_cooling", value: 24.5 });
      expect(step({ ...eco, current_temperature: 20 }, 1)).toEqual({ key: "eco_heating_offset", value: 2.5 });
      expect(step({ ...eco, current_temperature: 26 }, 1)).toEqual({ key: "eco_cooling_offset", value: 2.5 });
      expect(step({ active_mode: 2, target_temp_low: 7, target_temp_high: 32, current_temperature: 15 }, -1)).toEqual({ key: "frost_protection", value: 6.5 });
      // The limits never meet.
      expect(step({ comfort_temperature: 24.5, target_temp_low: 24.5, hvac_action: "heating" }, 1)).toBeNull();
    });

    it("shows a change before the controller reports it", () => {
      const stored = { ...storedValues(DUAL), comfort_heating: 23 };
      expect(view({}, { stored, side: "min" }).limits).toEqual({ min: 23, max: 25, side: "min" });
      // Eco follows comfort.
      expect(view({ active_mode: 0, target_temp_low: 19, target_temp_high: 27 }, { stored, side: "min" }).target).toBe(20);
    });
  });

  it("needs PyLoxone's actions, and falls back without them", () => {
    const h = hass("None", { operating_mode: 0 });
    expect(supportsEndTime(h, ID)).toBe(false);
    expect(supportsEndTime({ ...h, services }, ID)).toBe(true);
    expect(supportsEndTime({ ...hass(), services }, ID)).toBe(false);
    h.entities[ID].platform = "generic_thermostat";
    expect(supportsEndTime({ ...h, services }, ID)).toBe(false);
  });

  it("proposes the end of the day, or an hour close to midnight", () => {
    expect(toLocalInput(defaultEnd(new Date(2026, 11, 28, 18, 5)))).toBe("2026-12-28T23:59");
    expect(toLocalInput(defaultEnd(new Date(2026, 11, 28, 23, 57)))).toBe("2026-12-29T00:57");
    expect(toLocalInput(tomorrowAt(new Date(2026, 11, 31, 18, 5), 6))).toBe("2027-01-01T06:00");
  });

  it("names the day only when the end is not today", () => {
    const en = { locale: { language: "en" } };
    const now = new Date(2026, 11, 28, 18, 0);
    expect(formatUntil(en, new Date(2026, 11, 28, 22, 0), now)).toBe("22:00");
    expect(formatUntil(en, new Date(2026, 11, 29, 6, 0), now)).toBe("Tue 06:00");
    expect(formatUntil(en, new Date(2027, 0, 9, 6, 0), now)).toBe("9 Jan 06:00");
  });
});
