import { describe, expect, it } from "vitest";

import { clockView, daysText, entryCall, entryProblem, modeNames, specialModes, stepDuration, stepVolume, type ClockEntry } from "../src/alarm-clock/model";
import { alarmCall, alarmView, needsCode } from "../src/alarm/model";
import { fullCardFor } from "../src/full-card/model";
import { smokeView } from "../src/smoke-alarm/model";
import type { HassEntityState, HomeAssistant } from "../src/types";
import { airQuality, stepSpeed, ventilationView } from "../src/ventilation/model";
import { blockName, stepLimit, wallboxParts, wallboxView } from "../src/wallbox/model";
import { contactIds, monitors, windowsStatus, windowsView } from "../src/windows/model";

/** Entities shaped as PyLoxone 0.18.0 gives them. */
const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id,
  state: value,
  attributes,
  last_changed: "2027-01-01T08:00:00+00:00",
  last_updated: "2027-01-01T08:00:00+00:00",
});
const house = (states: HassEntityState[], device = "d", platform = "loxone"): HomeAssistant => ({
  states: Object.fromEntries(states.map((item) => [item.entity_id, item])),
  entities: Object.fromEntries(states.map(({ entity_id }) => [entity_id, { entity_id, platform, device_id: device, area_id: "a" }])),
  devices: {},
  areas: { a: { area_id: "a", name: "Kitchen" } },
});

describe("alarm clock", () => {
  const entries = [
    { id: "2", name: "Weekend", active: false, time: "09:00:00", modes: [0, 8, 9] },
    { id: "1", name: "Workday", active: true, time: "06:30:00", modes: [3, 4, 5, 6, 7] },
    { id: "0", name: "Nightlight", active: true, time: "07:00:00", daily: true },
  ];
  const clock = (value: string, attributes: Record<string, unknown> = {}) =>
    state("sensor.clock", value, { device_type: "AlarmClock", enabled: true, ringing: false, ringing_until: null, snooze_until: null, next_entry: "Workday", current_entry: null, entries, ...attributes });
  const workday = clockView(clock("unknown")).entries![0];

  it("waits, rings or snoozes", () => {
    const next = "2027-01-04T05:30:00+00:00";
    expect(clockView(clock(next))).toMatchObject({ phase: "waiting", entry: "Workday", next: new Date(next) });
    expect(clockView(clock("unknown")).phase).toBe("none");
    const ringing = { ringing: true, current_entry: "Weekend", ringing_until: "2027-01-01T08:05:00+00:00" };
    expect(clockView(clock(next, ringing))).toMatchObject({ phase: "ringing", entry: "Weekend" });
    const snoozing = clockView(clock(next, { ...ringing, snooze_until: "2027-01-01T08:10:00+00:00" }));
    expect([snoozing.phase, snoozing.until?.getUTCMinutes()]).toEqual(["snoozing", 10]);
  });

  it("lists the alarms by time, and none before they are known", () => {
    expect(clockView(clock("unknown")).entries?.map(({ time, modes, daily }) => [time, modes?.length ?? daily])).toEqual([["06:30", 5], ["07:00", true], ["09:00", 3]]);
    expect(clockView(clock("unknown", { entries: null })).entries).toBeNull();
  });

  it("has words for common days", () => {
    expect([[7, 3, 4, 5, 6], [8, 9], [3, 4, 5, 6, 7, 8, 9], [3, 8], []].map(daysText)).toEqual(["workdays", "weekend", "daily", null, null]);
  });

  it("finds the names of operating modes in the schedules, unless two differ", () => {
    const schedule = (id: string, other_modes: unknown[]) => state(id, "on", { schedule: { modes: [{ id: 3, name: "Monday" }], other_modes } });
    const hass = house([schedule("sensor.a", [{ id: 0, name: "Holiday" }, { id: 2, name: "Away" }, { id: 11, name: "Cooling" }]), schedule("sensor.b", [{ id: 0, name: "Holiday" }, { id: 2, name: "Travel" }])]);
    expect([...modeNames(hass)]).toEqual([[0, "Holiday"], [11, "Cooling"]]);
    expect(specialModes(modeNames(hass), { ...workday, modes: [1, 3] })).toEqual([0, 1]);
  });

  it("sends only what changed", () => {
    const change = (after: Partial<ClockEntry>) => entryCall("sensor.clock", workday, { ...workday, ...after })?.data;
    expect(change({})).toBeUndefined();
    expect(change({ modes: [7, 6, 5, 4, 3] })).toBeUndefined();
    expect(change({ time: "06:45", modes: [9, 3] })).toEqual({ entity_id: "sensor.clock", entry: "1", time: "06:45:00", modes: [3, 9] });
    expect(change({ active: false })).toEqual({ entity_id: "sensor.clock", entry: "1", active: false });
  });

  it("does not store what Loxone cannot read", () => {
    const problem = (after: Partial<ClockEntry>) => entryProblem({ ...workday, ...after });
    expect([problem({}), problem({ time: "" }), problem({ name: " " }), problem({ name: "a/b" }), problem({ modes: [] })]).toEqual([null, "ak_no_time", "ak_no_name", "ak_slash", "ak_no_day"]);
  });

  it("steps the settings within PyLoxone's limits", () => {
    expect([stepDuration("snooze_duration", 60, -1), stepDuration("snooze_duration", 90, 1), stepDuration("prepare_duration", 300, -1)]).toEqual([60, 120, 0]);
    // More than the card offers is kept until it is changed downwards.
    expect([stepDuration("snooze_duration", 2400, 1), stepDuration("snooze_duration", 2400, -1)]).toEqual([2400, 2340]);
    expect([stepVolume(5, -1), stepVolume(42, 1), stepVolume(42, -1), stepVolume(100, 1)]).toEqual([5, 45, 40, 100]);
  });
});

describe("burglar alarm", () => {
  const now = Date.parse("2027-01-01T08:00:00Z");
  const panel = (value: string, attributes: Record<string, unknown> = {}) => state("alarm_control_panel.a", value, { code_format: null, level: 0, armed_at: 0, next_level_at: 0, ...attributes });

  it("knows armed with and without motion, and the level of an alarm", () => {
    expect(["disarmed", "armed_home", "armed_away", "arming", "unknown"].map((value) => alarmView(panel(value), now).state)).toEqual(["disarmed", "home", "away", "arming", null]);
    expect(alarmView(panel("triggered", { level: 2, next_level_at: now / 1000 + 60 }), now)).toMatchObject({ level: "am_level_acoustic", nextLevelAt: new Date(now + 60_000) });
  });

  it("gives a time only while it is to come", () => {
    expect(alarmView(panel("arming", { armed_at: now / 1000 + 30 }), now).armedAt).toEqual(new Date(now + 30_000));
    expect(alarmView(panel("arming", { armed_at: now / 1000 - 30 }), now).armedAt).toBeNull();
    expect(alarmView(panel("armed_away", { armed_at: now / 1000 + 30 }), now).armedAt).toBeNull();
  });

  it("asks for the code where Loxone does", () => {
    const open = alarmView(panel("disarmed"));
    const secured = alarmView(panel("disarmed", { code_format: "text", code_arm_required: true }));
    const disarmOnly = alarmView(panel("disarmed", { code_format: "number", code_arm_required: false }));
    expect([open, secured, disarmOnly].map((view) => [needsCode(view, "arm_away"), needsCode(view, "disarm")])).toEqual([[false, false], [true, true], [false, true]]);
    expect(alarmCall("alarm_control_panel.a", "disarm", "x").data).toEqual({ entity_id: "alarm_control_panel.a", code: "x" });
  });
});

describe("fire and water alarm", () => {
  const alarm = (value: string, attributes = {}) => smokeView(state("binary_sensor.a", value, { device_type: "smoke", ...attributes }));

  it("tells the level and the causes", () => {
    expect(alarm("off", { alarm_level: "none", alarm_causes: [] })).toMatchObject({ level: "none", causes: [] });
    const main = alarm("on", { alarm_level: "main_alarm", alarm_causes: ["smoke", "water"] });
    expect([main.level, main.causes.map(({ text }) => text)]).toEqual(["main", ["sm_smoke", "sm_water"]]);
  });

  it("is an alarm also when the level is not known, and never OK without a state", () => {
    expect(alarm("on").level).toBe("alarm");
    expect(alarm("on", { alarm_level: null, alarm_causes: null }).level).toBe("alarm");
    expect([alarm("unknown").level, alarm("unavailable").level]).toEqual([null, null]);
  });
});

describe("ventilation", () => {
  const fan = (value: string, attributes = {}) => state("fan.a", value, { device_type: "Fan", percentage: 40, preset_modes: ["Exhaust", "Heat exchanger", "Auto"], preset_mode: "Exhaust", ...attributes });
  const sensors = [state("sensor.t", "4.5", { device_class: "temperature" }), state("sensor.h", "46", { device_class: "humidity" }), state("sensor.c", "unknown", { device_class: "carbon_dioxide" })];

  it("has the modes, the way back and the sensors with a value, in the order of the app", () => {
    const view = ventilationView(house([fan("on"), ...sensors]), fan("on"));
    expect([view.speed, view.mode, view.modes, view.auto]).toEqual([40, "Exhaust", ["Exhaust", "Heat exchanger"], "Auto"]);
    expect(view.values.map(({ entityId }) => entityId)).toEqual(["sensor.h", "sensor.t"]);
  });

  it("does not take the sensors of another integration", () => {
    const hass = house([fan("on"), ...sensors]);
    hass.entities["sensor.h"].platform = "template";
    expect(ventilationView(hass, fan("on")).values.map(({ entityId }) => entityId)).toEqual(["sensor.t"]);
  });

  it("steps in tens and rates the air", () => {
    expect([stepSpeed(40, 1), stepSpeed(43, -1), stepSpeed(0, -1), stepSpeed(100, 1)]).toEqual([50, 40, 0, 100]);
    expect([600, 601, 800, 1000, 1400].map(airQuality)).toEqual(["ve_air_ideal", "ve_air_good", "ve_air_ok", "ve_air_moderate", "ve_air_poor"]);
  });
});

describe("wallbox", () => {
  const part = (id: string, value: string, attributes = {}) => state(id, value, { device_type: "Wallbox2", ...attributes });
  const allowed = part("switch.w", "on");
  const mode = part("select.w", "Manual", { options: ["Solar", "Manual"], mode_id: 99 });
  const limit = part("number.w", "6", { min: 1.4, max: 11, step: 0.1, unit_of_measurement: "kW" });
  const plug = (value: string) => part("binary_sensor.p", value, { device_class: "plug" });
  const active = (value: string) => part("binary_sensor.c", value, { device_class: "battery_charging" });

  it("finds its parts by kind, on the same device", () => {
    const hass = house([allowed, mode, limit, part("binary_sensor.shed", "off"), plug("on"), active("off"), state("sensor.other", "1", { device_class: "power" })]);
    const parts = wallboxParts(hass, "switch.w");
    expect(Object.values(parts).map((item) => item?.entity_id)).toEqual(["select.w", "number.w", "binary_sensor.p", "binary_sensor.c"]);
    expect(wallboxView(allowed, parts)).toMatchObject({ status: "wb_connected", mode: "Manual", manual: true, limit: { value: 6, min: 1.4, max: 11 } });
  });

  it("tells charging first, then the vehicle, then what is allowed", () => {
    const status = (parts: Parameters<typeof wallboxView>[1], on = "on") => wallboxView(part("switch.w", on), parts).status;
    expect([status({ charging: active("on"), connected: plug("on") }), status({ connected: plug("off") }), status({}), status({}, "off")]).toEqual(["wb_charging", "wb_not_connected", "wb_allowed", "wb_not_allowed"]);
  });

  it("is named after the block, not its switch", () => {
    expect([blockName("Garage Charging allowed"), blockName("My charger")]).toEqual(["Garage", "My charger"]);
  });

  it("steps the limit by half a kilowatt, within the range of the wallbox", () => {
    const range = { min: 1.4, max: 11 };
    expect([stepLimit({ value: 6, ...range }, 1), stepLimit({ value: 6.2, ...range }, -1), stepLimit({ value: 1.4, ...range }, -1), stepLimit({ value: 11, ...range }, 1), stepLimit({ value: null, ...range }, 1)]).toEqual([6.5, 6, 1.4, 11, 1.5]);
    // Loxone reports 0 before a limit is set; less is not 1.4.
    expect(stepLimit({ value: 0, ...range }, -1)).toBe(0);
  });
});

describe("windows and doors", () => {
  const contact = (id: string, value: string, position: string | null, attributes = {}) =>
    state(`binary_sensor.${id}`, value, { device_type: "WindowMonitor", device_class: "window", monitor: "Ground floor", position, friendly_name: id, ...attributes });
  const all = [contact("closed", "off", "closed"), contact("locked", "off", "locked"), contact("open", "on", "open", { install_place: "West" }), contact("tilted", "on", "tilted"), contact("gone", "unavailable", null)];

  it("puts what needs attention first", () => {
    const view = windowsView(house(all), {});
    expect(view.contacts.map(({ name }) => name)).toEqual(["gone", "open", "tilted", "closed", "locked"]);
    expect(view.contacts[1].place).toBe("Kitchen · West");
    expect(windowsStatus(view)).toEqual([{ key: "wi_n_offline", count: 1 }, { key: "wi_1_open", count: 1 }, { key: "wi_n_tilted", count: 1 }]);
  });

  it("says closed, and locked only when nothing with a lock is open", () => {
    const status = (...states: HassEntityState[]) => windowsStatus(windowsView(house(states), {})).map(({ key }) => key);
    expect(status(all[0])).toEqual(["wi_all_closed"]);
    expect(status(all[0], all[1])).toEqual(["wi_all_locked"]);
    expect(status(all[1], contact("door", "off", "unlocked"))).toEqual(["wi_1_unlocked"]);
    expect(status(contact("a", "off", "unlocked"), contact("b", "off", "unlocked"))).toEqual(["wi_n_unlocked"]);
  });

  it("takes one monitor, or chosen contacts of any integration", () => {
    const hass = house([...all, contact("attic", "off", "closed", { monitor: "Attic" }), state("binary_sensor.zigbee", "on", { device_class: "door" })]);
    expect(monitors(hass)).toEqual(["Attic", "Ground floor"]);
    expect(contactIds(hass, { monitor: "Attic" })).toEqual(["binary_sensor.attic"]);
    expect(windowsView(hass, { entities: ["binary_sensor.zigbee", "binary_sensor.missing"] }).contacts).toMatchObject([{ door: true, position: "open" }]);
  });
});

describe("full card of the blocks", () => {
  it("is found for Loxone's own, and not for others", () => {
    const states = [state("sensor.clock", "unknown", { device_type: "AlarmClock" }), state("alarm_control_panel.a", "disarmed"), state("binary_sensor.fire", "off", { device_type: "smoke" }), state("fan.a", "on", { device_type: "Fan" }), state("switch.w", "on", { device_type: "Wallbox2" }), state("switch.plain", "on", { device_type: "Switch" })];
    const types = (platform: string) => states.map(({ entity_id }) => fullCardFor(house(states, "d", platform), entity_id)?.type.replace(/^custom:loxone-|-card$/g, ""));
    expect(types("loxone")).toEqual(["alarm-clock", "alarm", "smoke-alarm", "ventilation", "wallbox", undefined]);
    expect(types("other")).toEqual(Array(6).fill(undefined));
  });
});
