import { describe, expect, it } from "vitest";

import { dayEntries, weekdayOf } from "../src/room-controller/schedule";
import { deleteEntry, editEntry, newEntry, saveEntry } from "../src/room-controller/schedule-edit";
import { periodColor } from "../src/room-controller/schedule-view";
import { dragTo } from "../src/schedule/calendar";
import { activateCall, blockStatus, blockView, isScheduleBlock, lockAt, modesCall, readBlockSchedule, shortStatus, startTimerCall, stopTimerCall } from "../src/schedule/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

const ID = "sensor.boiler";
const ACTIONS = ["daytimer_start_override", "daytimer_stop_override", "daytimer_activate", "daytimer_set_schedule", "event_websocket_command"];
/** As in the app's own example: away from 00:08 to 15:08 and 19:14 to 23:14. */
const AWAY = [{ mode: 2, from: 8, to: 908 }, { mode: 2, from: 1154, to: 1394 }];
const plan = (entries: unknown[], fallback: unknown = {}) => ({
  active_mode: 2,
  modes: [{ id: 2, name: "Away" }, ...[3, 4, 5, 6, 7, 8, 9].map((id) => ({ id, name: `${id}` }))],
  other_modes: [{ id: 0, name: "Holiday" }],
  default: fallback,
  entries,
});
const sensor = (state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id: ID,
  state,
  attributes: { device_type: "Daytimer", analog: false, override_active: false, needs_activation: false, reset_active: false, schedule: plan(AWAY), ...attributes },
  last_changed: "",
  last_updated: "",
});
const hass = (stateObj: HassEntityState, actions = ACTIONS, platform = "loxone"): HomeAssistant => ({
  states: { [ID]: stateObj },
  entities: { [ID]: { entity_id: ID, platform } },
  devices: {},
  services: { loxone: Object.fromEntries(actions.map((name) => [name, {}])) },
});
const at = (hour: number, minute = 0) => new Date(2026, 11, 31, hour, minute);
const view = (stateObj: HassEntityState, now: Date, ...rest: [actions?: string[], platform?: string]) => blockView(hass(stateObj, ...rest), stateObj, now);

describe("a schedule block", () => {
  it("is PyLoxone's sensor for a Daytimer", () => {
    const stateObj = sensor("on");
    expect(isScheduleBlock(hass(stateObj), stateObj)).toBe(true);
    expect(isScheduleBlock(hass(stateObj, ACTIONS, "template"), stateObj)).toBe(false);
    expect(isScheduleBlock(hass(stateObj), sensor("on", { device_type: "Meter" }))).toBe(false);
  });

  it("tells since when and until when it is on, and when it is on next", () => {
    expect(blockStatus(view(sensor("on"), at(0, 45)))).toEqual({ key: "sc_on_since", from: 8, to: 908 });
    expect(blockStatus(view(sensor("off"), at(16)))).toEqual({ key: "sc_off_until", until: 1154 });
    expect(blockStatus(view(sensor("off"), at(23, 30)))).toEqual({ key: "sc_off" });
    expect(blockStatus(view(sensor("unavailable"), at(1)))).toBeNull();
  });

  it("tells only the end on a small card, and none at the end of the day", () => {
    expect(shortStatus({ key: "sc_on_since", from: 8, to: 908 })).toEqual({ key: "sc_on_until", until: 908 });
    expect(shortStatus({ key: "sc_on_since", from: 0, to: 1440 })).toEqual({ key: "sc_on" });
    expect(shortStatus({ key: "sc_off" })).toEqual({ key: "sc_off" });
  });

  it("lets a timer go before the periods, and activation before both times", () => {
    const override_until = at(1, 46).toISOString();
    expect(blockStatus(view(sensor("on", { override_active: true, override_until, needs_activation: true }), at(0, 46)))).toEqual({ key: "sc_on_until", until: at(1, 46) });
    expect(blockStatus(view(sensor("off", { override_active: true, override_until }), at(0, 46)))?.key).toBe("sc_off_until");
    expect(blockStatus(view(sensor("on", { override_active: true, override_until: null }), at(0, 46)))).toEqual({ key: "sc_on" });
    expect(blockStatus(view(sensor("off", { needs_activation: true }), at(0, 50)))).toEqual({ key: "sc_needs" });
    expect(blockStatus(view(sensor("off", { needs_activation: true, reset_active: true }), at(0, 50)))).toEqual({ key: "sc_reset" });
  });

  it("shows the minute that was chosen for a timer", () => {
    const override_until = new Date(2026, 11, 31, 2, 19, 58).toISOString();
    expect(view(sensor("on", { override_active: true, override_until }), at(1, 20)).timerEnd).toEqual(at(2, 20));
  });

  it("tells that the output is on when Loxone asks for activation again", () => {
    const now = view(sensor("on", { needs_activation: true }), at(1));
    expect([blockStatus(now), now.needsActivation]).toEqual([{ key: "sc_on" }, true]);
  });

  it("does not trust the mode of a timer, or one the block does not use", () => {
    const active = (attributes: Record<string, unknown>) => readBlockSchedule(sensor("on", attributes).attributes)!.active;
    expect(active({})).toBe(2);
    expect(active({ override_active: true })).toBeNull();
    expect(active({ schedule: { ...plan(AWAY), active_mode: 0 } })).toBeNull();
  });

  it("falls back on the weekday, numbered from 3 for Monday to 9 for Sunday", () => {
    expect([at(1), new Date(2027, 0, 3), new Date(2027, 0, 4)].map(weekdayOf)).toEqual([6, 9, 3]);
  });

  it("puts the padlock in the middle, clear of the line for now", () => {
    expect(lockAt({ from: 60, to: 240 }, 600)).toBe(150);
    expect(lockAt({ from: 60, to: 240 }, 140)).toBe(220);
    expect(lockAt({ from: 60, to: 240 }, 160)).toBe(80);
    expect(lockAt({ from: 0, to: 40 }, 30)).toBe(110);
    expect(lockAt({ from: 1400, to: 1440 }, 1410)).toBe(1330);
  });

  it("shows the value of an analog block", () => {
    const analog = { analog: true, schedule: plan([{ ...AWAY[0], value: 28.5 }], { value: 10 }) };
    const now = view(sensor("28.5", analog), at(1));
    expect([now.value, now.on, blockStatus(now)]).toEqual([28.5, true, { key: "sc_value_until", until: 908 }]);
    expect(view(sensor("10", analog), at(16)).on).toBe(false);
    expect(blockStatus(view(sensor("10", analog), at(16)))).toEqual({ key: "value" });
  });

  it("offers only what PyLoxone can do", () => {
    const can = (...args: Parameters<typeof view>) => {
      const { canTimer, canActivate, canEdit, canSetModes } = view(...args);
      return [canTimer, canActivate, canEdit, canSetModes];
    };
    expect(can(sensor("on"), at(1))).toEqual([true, true, true, true]);
    expect(can(sensor("on"), at(1), [])).toEqual([false, false, false, false]);
    expect(can(sensor("on", { schedule: undefined }), at(1))).toEqual([true, true, false, false]);
    expect(can(sensor("unavailable"), at(1))).toEqual([false, false, false, false]);
  });
});

describe("its periods", () => {
  const schedule = readBlockSchedule({ schedule: plan([AWAY[0], { ...AWAY[1], need_activate: true }]) })!;

  it("are green, and orange where activation is needed", () => {
    const spans = dayEntries(schedule, 2);
    expect(spans.map((s) => [s.from, s.to, s.entry !== null])).toEqual([[0, 8, false], [8, 908, true], [908, 1154, false], [1154, 1394, true], [1394, 1440, false]]);
    expect([spans[1], spans[3]].map(periodColor)).toEqual(["var(--lx-green)", "var(--lx-orange)"]);
  });

  it("are sent without a value for a digital block, and keep the activation", () => {
    const edit = editEntry(schedule.entries[0]);
    expect(saveEntry(schedule, { ...edit, draft: { ...edit.draft, to: 600 } })).toEqual([
      { mode: 2, entries: [{ from: 8, to: 600 }, { from: 1154, to: 1394, need_activate: true }] },
    ]);
    expect(deleteEntry(schedule, schedule.entries[1])).toEqual([{ mode: 2, entries: [AWAY[0]].map(({ from, to }) => ({ from, to })) }]);
  });

  it("are sent with the value of an analog block, and two values are two periods", () => {
    const analog = readBlockSchedule({ schedule: plan([{ mode: 3, from: 0, to: 60, value: 20 }], { value: 0 }) })!;
    const { draft } = newEntry(analog, at(1), { day: 3, from: 60, to: 120 }, { mode: "output", temperature: null, value: 21.5 });
    expect(saveEntry(analog, { draft, original: null })).toEqual([{ mode: 3, entries: [{ from: 0, to: 60, value: 20 }, { from: 60, to: 120, value: 21.5 }] }]);
  });
});

describe("a period that is dragged", () => {
  const { draft } = editEntry(readBlockSchedule({ schedule: plan(AWAY) })!.entries[0]);
  const at = (...args: [part: "move" | "from" | "to", minutes: number, day?: number]) => {
    const { from, to, days } = dragTo(draft, args[0], args[1], args[2] ?? 2);
    return [from, to, days[0]];
  };

  it("keeps its length, goes in quarters and stays within the day", () => {
    expect(at("move", 97, 4)).toEqual([90, 990, 4]);
    expect(at("move", -50)).toEqual([0, 900, 2]);
    expect(at("move", 1000)).toEqual([540, 1440, 2]);
  });

  it("changes one end, never past the other", () => {
    expect(at("from", 62)).toEqual([60, 908, 2]);
    expect(at("from", 2000)).toEqual([893, 908, 2]);
    expect(at("to", 1500)).toEqual([8, 1440, 2]);
    expect(at("to", 0)).toEqual([8, 23, 2]);
  });
});

describe("the commands", () => {
  it("are those of PyLoxone", () => {
    expect(activateCall(ID)).toEqual({ domain: "loxone", service: "daytimer_activate", data: { entity_id: ID } });
    expect(stopTimerCall(ID).service).toBe("daytimer_stop_override");
    expect(startTimerCall(ID, 1, at(1, 46), at(0, 46))).toEqual({ domain: "loxone", service: "daytimer_start_override", data: { entity_id: ID, value: 1, duration: { seconds: 3600 } } });
    expect(startTimerCall(ID, 1, at(0), at(1))).toBeNull();
    expect(startTimerCall(ID, 1, new Date(NaN), at(1))).toBeNull();
    expect(modesCall(ID, [0, 2]).data).toEqual({ device: ID, value: "modeslist/0,2,3,4,5,6,7,8,9" });
  });
});
