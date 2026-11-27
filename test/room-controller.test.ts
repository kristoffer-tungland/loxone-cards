import { describe, expect, it } from "vitest";

import { formatMinutes } from "../src/localize";
import {
  activity,
  activityLog,
  buildRoomView,
  findSiblings,
  heatingShare,
  humidityLevel,
  minutesToTarget,
  modeSegments,
  samplesFromHistory,
  splitTemperature,
  stepTarget,
  temperatureTrend,
  type Sample,
} from "../src/room-controller/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

const DEVICE = "dev-bad";

function st(entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntityState {
  return { entity_id, state, attributes, last_changed: "", last_updated: "" };
}

/** A room controller as PyLoxone exposes it (entity ids as in a real install). */
function hass(reason = "None", climate: Record<string, unknown> = {}): HomeAssistant {
  const states = [
    st("climate.bad_romkontroller", "auto", {
      hvac_modes: ["auto", "off", "heat"],
      min_temp: 5,
      max_temp: 40,
      target_temp_step: 0.5,
      preset_modes: ["Komforttemperatur", "Eco-temperatur", "Bygningsbeskyttelse"],
      current_temperature: 26.8,
      temperature: 26.5,
      current_humidity: 34.1,
      hvac_action: "idle",
      preset_mode: "Komforttemperatur",
      is_overridden: false,
      demand: 0,
      ...climate,
    }),
    st("sensor.bad_romkontroller_override_reason", reason, {
      device_class: "enum",
      options: ["None", "Presence", "Window Open", "Comfort Override", "Load shedding"],
    }),
    st("sensor.bad_romkontroller_comfort_temperature", "26.5", { device_class: "temperature" }),
    st("sensor.bad_romkontroller_comfort_temperature_cool", "29.0", { device_class: "temperature" }),
    st("switch.bad_romkontroller_comfort_override", "off"),
  ];
  return {
    states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
    entities: Object.fromEntries(states.map((s) => [s.entity_id, { entity_id: s.entity_id, device_id: DEVICE }])),
    devices: { [DEVICE]: { id: DEVICE, name: "Romkontroller", model: "RoomControllerV2", area_id: "bad" } },
    areas: { bad: { area_id: "bad", name: "Bad" } },
    locale: { language: "nb" },
  };
}

describe("room view", () => {
  it("finds the siblings by kind", () => {
    expect(findSiblings(hass(), "climate.bad_romkontroller")).toEqual({
      overrideReason: "sensor.bad_romkontroller_override_reason",
      comfortTemperature: "sensor.bad_romkontroller_comfort_temperature",
      comfortTemperatureCool: "sensor.bad_romkontroller_comfort_temperature_cool",
      comfortOverride: "switch.bad_romkontroller_comfort_override",
    });
  });

  it("reads the climate state and names the room after its area", () => {
    const view = buildRoomView(hass(), "climate.bad_romkontroller")!;
    expect(view).toMatchObject({
      name: "Bad",
      current: 26.8,
      target: 26.5,
      humidity: 34.1,
      presetMode: "Komforttemperatur",
      comfortTemperature: 26.5,
      overridden: false,
      overrideReason: null,
      loadShedding: false,
      windowOpen: false,
    });
  });

  it("recognises load shedding and an open window", () => {
    expect(buildRoomView(hass("Load shedding"), "climate.bad_romkontroller")!.loadShedding).toBe(true);
    const window = buildRoomView(hass("Window Open"), "climate.bad_romkontroller")!;
    expect(window.windowOpen).toBe(true);
    expect(window.overridden).toBe(true);
  });

  it("does not count presence as an override", () => {
    expect(buildRoomView(hass("Presence"), "climate.bad_romkontroller")!.overridden).toBe(false);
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
    expect(activityLog(samples)).toEqual([]);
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

  it("builds an activity log like Loxone, newest first", () => {
    const M = 60_000;
    const at = (minutesAgo: number, over: Partial<Sample>): Sample => ({
      t: NOW - minutesAgo * M, current: 24, target: 25, heating: false, mode: "Comfort", hvac: "auto", ...over,
    });
    const samples = [
      at(60, {}),
      at(50, { hvac: "off", mode: "off" }), // switched off
      at(49.98, { hvac: "auto", mode: "Comfort", heating: true }), // back on 1 s later: one entry
      at(40, { target: 26, heating: true }), // new setpoint
      at(30, { target: 26, heating: false }),
      at(29, { target: 26, heating: true }), // flicker, dropped together with the one before
      at(10, { mode: null, target: 25, heating: true }), // fixed setpoint
    ];
    const log = activityLog(samples);
    expect(log.map((e) => ({ ...e, t: (NOW - e.t) / M }))).toEqual([
      { t: 10, mode: null, target: 25 },
      { t: 40, target: 26 },
      { t: 50, hvac: "auto", mode: "Comfort", heating: true },
    ]);
  });

  it("limits the activity log", () => {
    const samples = Array.from({ length: 30 }, (_, i) => sample(30 - i, 20, false, 20 + i));
    expect(activityLog(samples, 5)).toHaveLength(5);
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
