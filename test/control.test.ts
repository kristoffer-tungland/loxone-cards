import { describe, expect, it } from "vitest";

import {
  cssColor,
  defaultControls,
  defaultShowStatus,
  isActive,
  moveCall,
  pressCall,
  relativeTime,
  resolveControls,
  selectAttributes,
  selectSpec,
  statusText,
  stepOption,
  stepValue,
  supportedControls,
  toggleCall,
  valueSpec,
} from "../src/control/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

const entity = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id,
  state,
  attributes,
  last_changed: "2026-12-03T12:00:00Z",
  last_updated: "2026-12-03T12:00:00Z",
});
const hass = { states: {}, entities: {}, devices: {} } as HomeAssistant;

describe("controls", () => {
  it("defaults to what the Loxone app shows", () => {
    expect(defaultControls(entity("switch.a", "off"))).toEqual(["toggle"]);
    expect(defaultControls(entity("cover.a", "closed"))).toEqual(["up_down"]);
    expect(defaultControls(entity("button.a", "unknown"))).toEqual(["push"]);
    expect(defaultControls(entity("select.a", "Day", { options: ["Day"] }))).toEqual(["plus_minus"]);
    expect(defaultControls(entity("sensor.a", "1"))).toEqual([]);
  });
  it("never offers a lock or an alarm a control unasked", () => {
    expect(defaultControls(entity("lock.a", "locked"))).toEqual([]);
    expect(defaultControls(entity("alarm_control_panel.a", "disarmed"))).toEqual([]);
  });
  it("drops controls the entity does not support", () => {
    expect(resolveControls(entity("switch.a", "on"), ["slider", "toggle"])).toEqual(["toggle"]);
    expect(resolveControls(entity("switch.a", "on"), [])).toEqual([]);
    expect(resolveControls(undefined, ["toggle"])).toEqual([]);
    expect(supportedControls(entity("sensor.a", "1"))).toEqual([]);
  });
  it("has no slider for an unlimited counter", () => {
    expect(supportedControls(entity("counter.a", "1", { step: 1 }))).toEqual(["plus_minus"]);
  });
  it("shows a plain switch by its name only", () => {
    expect(defaultShowStatus(entity("switch.a", "on"), ["toggle"])).toBe(false);
    expect(defaultShowStatus(entity("switch.a", "on"), [])).toBe(true);
    expect(defaultShowStatus(entity("light.a", "on"), ["toggle"])).toBe(true);
  });
});

describe("calls", () => {
  it("presses, runs and triggers", () => {
    expect(pressCall(entity("button.a", "unknown"))).toEqual({
      domain: "button",
      service: "press",
      data: { entity_id: "button.a" },
    });
    expect(pressCall(entity("script.a", "off"))?.service).toBe("turn_on");
    expect(pressCall(entity("automation.a", "on"))?.service).toBe("trigger");
    expect(pressCall(entity("switch.a", "on"))?.service).toBe("turn_off");
    expect(pressCall(entity("sensor.a", "1"))).toBeNull();
  });
  it("toggles by domain", () => {
    expect(toggleCall(entity("lock.a", "locked"))?.service).toBe("unlock");
    expect(toggleCall(entity("lock.a", "unlocked"))?.service).toBe("lock");
    expect(toggleCall(entity("cover.a", "closed"))?.service).toBe("open_cover");
    expect(toggleCall(entity("media_player.a", "idle"))?.service).toBe("turn_on");
  });
  it("stops a moving cover that can stop", () => {
    expect(moveCall(entity("cover.a", "opening", { supported_features: 11 }), "up")?.service).toBe("stop_cover");
    expect(moveCall(entity("cover.a", "opening", { supported_features: 3 }), "down")?.service).toBe("close_cover");
    expect(moveCall(entity("cover.a", "closed", { supported_features: 11 }), "up")?.service).toBe("open_cover");
  });
});

describe("values and options", () => {
  it("steps numbers within the limits", () => {
    const spec = valueSpec(entity("number.a", "0.2", { min: 0, max: 0.3, step: 0.1 }))!;
    expect(stepValue(spec, 0.2, 1)).toBe(0.3);
    expect(stepValue(spec, 0.3, 1)).toBe(0.3);
    expect(spec.set(0.3).data).toEqual({ entity_id: "number.a", value: 0.3 });
  });
  it("dims in tens and turns off at zero", () => {
    const spec = valueSpec(entity("light.a", "on", { brightness: 128, supported_color_modes: ["brightness"] }))!;
    expect(spec.value).toBe(50);
    expect(stepValue(spec, 50, -1)).toBe(40);
    expect(spec.set(0).service).toBe("turn_off");
    expect(valueSpec(entity("light.a", "on", { supported_color_modes: ["onoff"] }))).toBeNull();
  });
  it("keeps a fan's own steps and needs a cover's position feature", () => {
    const fan = valueSpec(entity("fan.a", "on", { supported_features: 1, percentage: 25, percentage_step: 25 }))!;
    expect(stepValue(fan, 25, 1)).toBe(50);
    expect(valueSpec(entity("cover.a", "open", { supported_features: 3 }))).toBeNull();
  });
  it("steps options and stops at the ends", () => {
    const spec = selectSpec(entity("select.a", "Day", { options: ["Away", "Day", "Night"] }))!;
    expect(stepOption(spec, "Day", 1)).toBe("Night");
    expect(stepOption(spec, "Night", 1)).toBe("Night");
    expect(stepOption(spec, null, -1)).toBe("Away");
    expect(spec.set("Night").data).toEqual({ entity_id: "select.a", option: "Night" });
  });
});

describe("dropdown", () => {
  const climate = entity("climate.a", "heat", {
    hvac_modes: ["off", "heat"],
    preset_modes: ["Comfort", "Eco"],
    preset_mode: "Eco",
    fan_modes: ["low", "high"],
    fan_mode: "low",
  });
  it("offers every choice of the entity, the state first", () => {
    expect(selectAttributes(climate)).toEqual(["state", "preset_mode", "fan_mode"]);
    expect(selectSpec(climate)!.selected).toBe("heat");
    expect(selectSpec(climate)!.set("off").data).toEqual({ entity_id: "climate.a", hvac_mode: "off" });
    expect(selectAttributes(entity("sensor.a", "1"))).toEqual([]);
  });
  it("sets the chosen attribute", () => {
    const spec = selectSpec(climate, "fan_mode")!;
    expect(spec.selected).toBe("low");
    expect(spec.set("high")).toEqual({
      domain: "climate",
      service: "set_fan_mode",
      data: { entity_id: "climate.a", fan_mode: "high" },
    });
    expect(selectSpec(climate, "swing_mode")).toBeNull();
  });
  it("lists a fan's few speeds", () => {
    const fan = entity("fan.a", "on", { supported_features: 1, percentage: 67, percentage_step: 100 / 3 });
    const spec = selectSpec(fan)!;
    expect(spec.options).toEqual(["0", "33", "67", "100"]);
    expect(spec.selected).toBe("67");
    expect(spec.set("33").data).toEqual({ entity_id: "fan.a", percentage: 33 });
    expect(selectSpec(entity("fan.a", "on", { supported_features: 1, percentage_step: 1 }))).toBeNull();
  });
});

describe("status, state and colour", () => {
  it("joins several values as Loxone does", () => {
    const meter = entity("sensor.a", "3.1", { unit_of_measurement: "kW", total: "222 MWh" });
    expect(statusText(hass, meter, ["state", "total", "missing"], () => "")).toBe("3.1 kW • 222 MWh");
    expect(statusText(hass, meter, undefined, () => "")).toBe("3.1 kW");
    expect(statusText(hass, meter, "last_changed", () => "now")).toBe("now");
  });
  it("counts states as active", () => {
    expect(isActive(entity("switch.a", "on"))).toBe(true);
    expect(isActive(entity("lock.a", "locked"))).toBe(false);
    expect(isActive(entity("sensor.a", "5"))).toBe(false);
    expect(isActive(entity("select.a", "Party"), ["Party"])).toBe(true);
  });
  it("accepts theme and CSS colours only", () => {
    expect(cssColor("deep-purple")).toBe("var(--deep-purple-color, deep-purple)");
    expect(cssColor("#a56cff")).toBe("#a56cff");
    expect(cssColor("red; background: url(x)")).toBeUndefined();
    expect(cssColor("state")).toBeUndefined();
  });
  it("formats relative time", () => {
    expect(relativeTime("2026-12-03T12:00:00Z", "en", Date.parse("2026-12-03T12:05:00Z"))).toBe("5 minutes ago");
  });
});
