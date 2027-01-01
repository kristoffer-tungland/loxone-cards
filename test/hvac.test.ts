import { describe, expect, it } from "vitest";

import { fullCardFor } from "../src/full-card/model";
import { hvacRooms, hvacView, isHvac, limitCall, limitRange, modeCall, percent } from "../src/hvac/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

const ID = "sensor.hvac";
/** As PyLoxone 0.17.0 gives an HVAC controller. */
const sensor = (attributes: Record<string, unknown> = {}, state = "idle"): HassEntityState => ({
  entity_id: ID,
  state,
  attributes: {
    device_type: "ClimateController",
    operating_mode: "auto",
    outdoor_temperature: 10,
    outdoor_temperature_mode: "average_past_48h",
    maximum_outdoor_temperature_heating: 15,
    minimum_outdoor_temperature_cooling: 20,
    protection_temperature: 18,
    heat_demand: 2,
    cool_demand: 0,
    heat_demand_percent: 40,
    cool_demand_percent: 0,
    threshold: 20,
    capabilities: 19,
    mode_timer_until: null,
    controlled_by_logic: [],
    current_status_flags: [],
    ...attributes,
  },
  last_changed: "",
  last_updated: "",
});
const climate = (id: string, attributes: Record<string, unknown>, state = "auto"): HassEntityState => ({
  entity_id: id, state, attributes, last_changed: "", last_updated: "",
});
const hass = (...states: HassEntityState[]): HomeAssistant => ({
  states: Object.fromEntries(states.map((state) => [state.entity_id, state])),
  entities: { [ID]: { entity_id: ID, platform: "loxone" } },
  devices: {},
  services: { loxone: { set_climate_controller_mode: {}, set_outdoor_temperature_limits: {} } },
});
const view = (attributes: Record<string, unknown> = {}, state?: string) => hvacView(hass(), sensor(attributes, state));
const hint = (attributes: Record<string, unknown>) => {
  const { hint: found } = view(attributes);
  return found && [found.what, found.why];
};

describe("the HVAC controller", () => {
  it("is its main sensor, and has a card of its own", () => {
    const h = hass(sensor());
    expect(isHvac(h, sensor())).toBe(true);
    expect(isHvac(h, sensor({ device_type: "IRoomControllerV2" }))).toBe(false);
    expect(fullCardFor(h, ID)?.type).toBe("custom:loxone-hvac-card");
  });

  it("tells what it does and why", () => {
    expect(hint({ current_status_flags: ["heating_stage_1"] })).toEqual([["hv_heating_active", "hv_cooling_disabled"], "hv_too_cold"]);
    expect(hint({ outdoor_temperature: 17 })).toEqual([["hv_both_inactive"], "hv_both_blocked"]);
    expect(hint({ operating_mode: "heating", outdoor_temperature: 17 })).toEqual([["hv_heating_disabled"], "hv_too_warm"]);
    expect(hint({ operating_mode: "heating", heat_demand: 0 })).toEqual([["hv_heating_disabled"], "hv_little_demand"]);
    expect(hint({ operating_mode: "off" })).toBeNull();
    // An outdoor temperature that is not known blocks nothing.
    expect(hint({ outdoor_temperature: null, cool_demand: 1 })).toBeNull();
  });

  it("shows the demand for what the mode allows", () => {
    expect(view().heating).toEqual({ shown: true, percent: 40, active: false, blocked: false });
    expect(view().cooling.blocked).toBe(true);
    expect(view({ operating_mode: "heating" }).cooling.shown).toBe(false);
    expect(view({ heat_demand_percent: null, cool_demand_percent: null }).heating.shown).toBe(false);
    expect([0, 0.3, 40.4, 120].map(percent)).toEqual([0, 1, 40, 100]);
  });

  it("offers the modes the system is capable of", () => {
    expect(view().modes).toEqual(["auto", "heating", "cooling", "off"]);
    expect(view({ capabilities: 1 }).modes).toEqual(["auto", "heating", "off"]);
    expect(view({ capabilities: 1 }).threshold).toBeNull();
  });

  it("can be operated unless a timer, logic or an old PyLoxone is in the way", () => {
    expect(view().canSetMode).toBe(true);
    expect(view().canSetLimit).toEqual({ maximum_heating: true, minimum_cooling: true });
    expect(view({ mode_timer_until: "unlimited" })).toMatchObject({ canSetMode: false, timer: "unlimited" });
    expect(view({ mode_timer_until: "2027-01-01T10:00:00+00:00" }).timer).toEqual(new Date("2027-01-01T10:00:00Z"));
    const logic = view({ controlled_by_logic: ["operating_mode", "maximum_outdoor_temperature_heating"] });
    expect([logic.canSetMode, logic.canSetLimit]).toEqual([false, { maximum_heating: false, minimum_cooling: true }]);
    expect(hvacView({ ...hass(), services: { loxone: {} } }, sensor()).canSetMode).toBe(false);
    expect(view({}, "unavailable").canSetMode).toBe(false);
  });

  it("divides the outdoor temperature in zones", () => {
    const zones = (attributes: Record<string, unknown>) => view(attributes).zones.map(({ heat, cool, below, active }) => [heat, cool, below, active]);
    // Both allowed in between; cold enough here that cooling is not.
    expect(zones({ maximum_outdoor_temperature_heating: 15, minimum_outdoor_temperature_cooling: 10, outdoor_temperature: -3.9 })).toEqual([
      [false, true, "maximum_heating", false],
      [true, true, "minimum_cooling", false],
      [true, false, undefined, true],
    ]);
    // The other way round neither is allowed in between.
    expect(zones({ outdoor_temperature: 17 })).toEqual([
      [false, true, "minimum_cooling", false],
      [false, false, "maximum_heating", true],
      [true, false, undefined, false],
    ]);
    // On a limit it is still allowed.
    expect(view({ outdoor_temperature: 15 }).zones.map(({ active }) => active)).toEqual([false, false, true]);
    expect(zones({ operating_mode: "heating", outdoor_temperature: 20 })).toEqual([
      [false, undefined, "maximum_heating", true],
      [true, undefined, undefined, false],
    ]);
    expect(zones({ outdoor_temperature: null }).map((zone) => zone[3])).toEqual([false, false, false]);
    expect(zones({ outdoor_temperature: null, outdoor_temperature_mode: null })).toEqual([]);
  });

  it("knows how far a limit can go", () => {
    expect(limitRange(sensor(), "maximum_heating")).toEqual({ min: -10, max: 40 });
    // Not under the temperature that protects the building.
    expect(limitRange(sensor(), "minimum_cooling")).toEqual({ min: 18, max: 40 });
    expect(limitRange(sensor({ minimum_outdoor_temperature_cooling: 70, protection_temperature: null }), "maximum_heating")).toEqual({ min: 14, max: 104 });
  });

  it("finds the room controllers of its rooms", () => {
    const rooms = [{ uuid: "b", name: "Living room", demand: 1 }, { uuid: "a", name: "Bath", demand: -1 }, { uuid: "x", name: "Cellar", demand: 0 }];
    const h = hass(
      climate("climate.living", { uuid: "b", current_temperature: 20.5, temperature: 22 }),
      climate("climate.bath", { uuid: "a", current_temperature: 26, temperature: null, target_temp_low: 21, target_temp_high: 24 }),
    );
    expect(hvacRooms(h, sensor({ room_controllers: rooms })).map((room) => [room.name, room.entityId, room.temperature, room.target])).toEqual([
      ["Bath", "climate.bath", 26, 24],
      ["Cellar", undefined, null, null],
      ["Living room", "climate.living", 20.5, 22],
    ]);
    expect(hvacRooms(h, sensor())).toEqual([]);
  });

  it("uses PyLoxone's actions", () => {
    expect(modeCall(ID, "cooling")).toEqual({ domain: "loxone", service: "set_climate_controller_mode", data: { entity_id: ID, mode: "cooling" } });
    expect(limitCall(ID, "minimum_cooling", 21.5)).toEqual({
      domain: "loxone", service: "set_outdoor_temperature_limits", data: { entity_id: ID, minimum_cooling: 21.5 },
    });
  });

  it("tells what a switch waits for", () => {
    expect(hint({ current_status_flags: ["switching_to_cooling", "reversing_valve_delay"] })).toEqual([["hv_to_cooling"], "hv_wait_valve"]);
    expect(hint({ current_status_flags: ["heating_stage_1", "fan_overrun_delay"] })).toEqual([["hv_heating_active"], "hv_wait_fan"]);
    expect(hint({ current_status_flags: ["minimum_off_time_delay"] })).toEqual([["hv_switching"], "hv_wait_off"]);
    expect(hint({ operating_mode: "off", current_status_flags: ["switching_to_heating"] })).toBeNull();
  });

  it("puts the service mode before all else", () => {
    expect(hint({ service_mode: "standby", operating_mode: "off" })).toEqual([["hv_service_standby"], undefined]);
    expect(hint({ service_mode: "off", operating_mode: "off" })).toBeNull();
    expect(hint({ service_mode: "unknown_9", operating_mode: "off" })).toBeNull();
  });

  it("knows the fan and the emergency heating, and their end", () => {
    const old = view();
    expect([old.fan, old.emergency]).toEqual([null, null]);
    const until = "2027-01-01T18:00:00+00:00";
    const now = view({ fan: true, fan_timer_until: until, emergency_heating: true, emergency_heating_timer_until: "unlimited" });
    expect([now.fan, now.emergency]).toEqual([{ until: new Date(until) }, { until: "unlimited" }]);
    expect(view({ fan: true }).fan).toEqual({ until: null });
    expect(view({ fan: false }).fan).toBeNull();
  });
});
