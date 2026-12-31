import { describe, expect, it } from "vitest";

import { dayEntries, readSchedule, type Schedule } from "../src/room-controller/schedule";
import { deleteEntry, dragTo, editEntry, editableDays, moveMode, newEntry, overlaps, parseClock, roomUses, saveEntry, supportsScheduleEdit } from "../src/room-controller/schedule-edit";
import { dayName } from "../src/room-controller/schedule-view";
import type { TemperatureRow } from "../src/room-controller/temperatures";
import type { HomeAssistant } from "../src/types";

const comfort = (from: number, to: number) => ({ from, to, temperature_mode: "comfort" });
const read = (entries: unknown[]): Schedule =>
  readSchedule({
    schedule: {
      active_mode: 3,
      modes: [{ id: -8, name: "Ferie" }, { id: 5, name: "" }, { id: 4, name: "" }, { id: 3, name: "" }],
      default: { temperature_mode: "eco" },
      entries,
    },
  })!;
const WEEK = read([3, 4].flatMap((mode) => [{ mode, ...comfort(360, 480) }, { mode, ...comfort(960, 1320) }]));
const morning = editEntry(WEEK.entries[0]);
/** Tuesday 29 December 2026, 14:20. */
const NOW = new Date(2026, 11, 29, 14, 20);

describe("changing the schedule", () => {
  it("keeps stored periods apart in the calendar, with the gaps between them", () => {
    const spans = dayEntries(read([{ mode: 3, ...comfort(0, 600) }, { mode: 3, ...comfort(600, 900) }]), 3);
    expect(spans.map((s) => [s.from, s.to, s.mode, s.entry !== null])).toEqual([
      [0, 600, "comfort", true],
      [600, 900, "comfort", true],
      [900, 1440, "eco", false],
    ]);
  });

  it("offers the weekdays first, and no day it could not send back", () => {
    expect(editableDays(WEEK)).toEqual([3, 4, 5, -8]);
    expect(editableDays(read([{ mode: 4, from: 0, to: 60, temperature_mode: null }]))).toEqual([3, 5, -8]);
  });

  it("starts a new period in the gap, or today from the next whole hour", () => {
    expect(newEntry(WEEK, NOW, { day: 3, from: 480, to: 960 })).toEqual({
      original: null,
      draft: { days: [3], from: 480, to: 960, mode: "comfort", temperature: null },
    });
    expect(newEntry(WEEK, NOW).draft).toMatchObject({ days: [4], from: 900, to: 1020 });
    expect(newEntry(WEEK, new Date(2026, 11, 29, 23, 30)).draft).toMatchObject({ from: 1320, to: 1440 });
  });

  it("changes a period of one day and leaves the other days out", () => {
    const edit = { ...morning, draft: { ...morning.draft, to: 540 } };
    expect(overlaps(WEEK, edit)).toBe(false);
    expect(saveEntry(WEEK, edit)).toEqual([{ mode: 3, entries: [comfort(360, 540), comfort(960, 1320)] }]);
  });

  it("replaces the same period on the days that are added", () => {
    const edit = { ...morning, draft: { ...morning.draft, from: 420, days: [3, 4, 5] } };
    expect(overlaps(WEEK, edit)).toBe(false);
    expect(saveEntry(WEEK, edit)).toEqual([
      { mode: 3, entries: [comfort(420, 480), comfort(960, 1320)] },
      { mode: 4, entries: [comfort(420, 480), comfort(960, 1320)] },
      { mode: 5, entries: [comfort(420, 480)] },
    ]);
  });

  it("moves a period to another day", () => {
    expect(saveEntry(WEEK, { ...morning, draft: { ...morning.draft, days: [5] } })).toEqual([
      { mode: 3, entries: [comfort(960, 1320)] },
      { mode: 5, entries: [comfort(360, 480)] },
    ]);
  });

  it("goes before what it runs over: cut short, split or gone", () => {
    const { draft } = newEntry(WEEK, NOW, { day: 3, from: 400, to: 1000 });
    const eco = { ...draft, mode: "eco" as const };
    expect(overlaps(WEEK, { draft: eco, original: null })).toBe(true);
    const entries = (from: number, to: number) => saveEntry(WEEK, { draft: { ...eco, from, to }, original: null })[0].entries;
    const cut = (from: number, to: number) => ({ from, to, temperature_mode: "eco" });
    expect(entries(400, 1000)).toEqual([comfort(360, 400), cut(400, 1000), comfort(1000, 1320)]);
    expect(entries(1000, 1100)).toEqual([comfort(360, 480), comfort(960, 1000), cut(1000, 1100), comfort(1100, 1320)]);
    expect(entries(0, 1440)).toEqual([cut(0, 1440)]);
  });

  it("removes a period, and the last one of a day", () => {
    expect(deleteEntry(WEEK, WEEK.entries[0])).toEqual([{ mode: 3, entries: [comfort(960, 1320)] }]);
    const one = read([{ mode: 3, ...comfort(0, 60) }]);
    expect(deleteEntry(one, one.entries[0])).toEqual([{ mode: 3, entries: [] }]);
  });

  it("sends a fixed temperature and the wait for presence, also of the other periods", () => {
    const fixed = { from: 0, to: 60, temperature_mode: "fixed", temperature: 22.5, heating: true, cooling: false, need_activate: true };
    const schedule = read([{ mode: 3, ...fixed }]);
    const { draft } = newEntry(schedule, NOW, { day: 3, from: 60, to: 120 });
    expect(saveEntry(schedule, { draft, original: null })).toEqual([{ mode: 3, entries: [fixed, comfort(60, 120)] }]);
  });

  it("knows what the room does and what PyLoxone can", () => {
    const row = (key: TemperatureRow["key"]) => ({ key, temperature: 20, group: "heating" }) as TemperatureRow;
    expect(roomUses([row("comfort_heating"), row("heat_protection")])).toEqual({ heating: true, cooling: false });
    expect(roomUses([row("comfort_cooling")])).toEqual({ heating: false, cooling: true });
    expect(roomUses([])).toEqual({ heating: true, cooling: false });
    const hass = (service: string, platform = "loxone") =>
      ({ services: { loxone: { [service]: {} } }, entities: { "climate.a": { platform } } }) as unknown as HomeAssistant;
    expect(supportsScheduleEdit(hass("set_schedule"), "climate.a")).toBe(true);
    expect(supportsScheduleEdit(hass("set_temperature_mode"), "climate.a")).toBe(false);
    expect(supportsScheduleEdit(hass("set_schedule", "generic_thermostat"), "climate.a")).toBe(false);
  });

  it("reads the time fields", () => {
    expect(parseClock("08:30", false)).toBe(510);
    expect(parseClock("00:00", false)).toBe(0);
    expect(parseClock("00:00", true)).toBe(1440);
    expect(parseClock("", true)).toBeNull();
  });

  it("knows the modes the room does not use yet, and tells two of the same name apart", () => {
    const schedule = readSchedule({
      schedule: { modes: [{ id: -5, name: "Party" }], other_modes: [{ id: -13, name: "Party" }, { id: -15, name: "Evening" }], entries: [] },
    })!;
    expect(WEEK.others).toEqual([]);
    expect(editableDays(schedule)).toEqual([-5]);
    expect([-5, -13, -15].map((day) => dayName(undefined, schedule, day))).toEqual(["Party (-5)", "Party (-13)", "Evening"]);
    const { draft } = newEntry(schedule, NOW, { day: -15, from: 0, to: 60 });
    expect(saveEntry(schedule, { draft, original: null })).toEqual([{ mode: -15, entries: [comfort(0, 60)] }]);
  });

  it("moves an operating mode in the order of priority", () => {
    expect(moveMode([1, 2, 3], 3, 0)).toEqual([3, 1, 2]);
    expect(moveMode([1, 2, 3], 1, 1)).toEqual([2, 1, 3]);
    expect(moveMode([1, 2, 3], 1, 9)).toEqual([2, 3, 1]);
    expect(moveMode([1, 2, 3], 1, -1)).toEqual([1, 2, 3]);
  });
});

describe("a period that is dragged", () => {
  const { draft } = editEntry({ day: 3, mode: "comfort", temperature: null, from: 8, to: 908 });
  const at = (...args: [part: "move" | "from" | "to", minutes: number, day?: number]) => {
    const { from, to, days } = dragTo(draft, args[0], args[1], args[2] ?? 3);
    return [from, to, days[0]];
  };

  it("keeps its length, goes in quarters and stays within the day", () => {
    expect(at("move", 97, 4)).toEqual([90, 990, 4]);
    expect(at("move", -50)).toEqual([0, 900, 3]);
    expect(at("move", 1000)).toEqual([540, 1440, 3]);
  });

  it("changes one end, never past the other", () => {
    expect(at("from", 62)).toEqual([60, 908, 3]);
    expect(at("from", 2000)).toEqual([893, 908, 3]);
    expect(at("to", 1500)).toEqual([8, 1440, 3]);
    expect(at("to", 0)).toEqual([8, 23, 3]);
  });

  it("replaces nothing on the day it goes to, also not a period just like it", () => {
    const edit = { ...morning, draft: dragTo(morning.draft, "move", 420, 4) };
    expect(overlaps(WEEK, edit)).toBe(true);
    expect(saveEntry(WEEK, edit)).toEqual([
      { mode: 3, entries: [comfort(960, 1320)] },
      { mode: 4, entries: [comfort(360, 420), comfort(420, 540), comfort(960, 1320)] },
    ]);
  });

  it("takes its fixed temperature and the wait for presence along to another day", () => {
    const fixed = { temperature_mode: "fixed", temperature: 22.5, heating: true, cooling: false, need_activate: true };
    const schedule = read([{ mode: 3, from: 480, to: 600, ...fixed }, { mode: 4, ...comfort(360, 720) }]);
    const edit = editEntry(schedule.entries[0]);
    expect(saveEntry(schedule, { ...edit, draft: dragTo(edit.draft, "move", 660, 4) })).toEqual([
      { mode: 3, entries: [] },
      { mode: 4, entries: [comfort(360, 660), { from: 660, to: 780, ...fixed }] },
    ]);
  });
});
