import { describe, expect, it } from "vitest";

import { daySpans, readSchedule, restOfDay, scheduleDays, type Schedule } from "../src/room-controller/schedule";
import { clock, periodLabel } from "../src/room-controller/schedule-view";
import type { HomeAssistant } from "../src/types";

const entry = (mode: number, from: number, to: number, temperature_mode: string | null = "comfort", more = {}) => ({ mode, from, to, temperature_mode, ...more });
/** As PyLoxone reports it. */
const read = (entries: unknown[], active_mode: number | null = 3): Schedule =>
  readSchedule({
    schedule: {
      active_mode,
      modes: [{ id: 0, name: "Feiertag" }, { id: 1, name: "Urlaub" }, { id: 4, name: "Dienstag" }, { id: 3, name: "Montag" }],
      default: { temperature_mode: "eco" },
      entries,
    },
  })!;

describe("the schedule", () => {
  it("is missing with a PyLoxone that does not report it", () => {
    expect(readSchedule({})).toBeNull();
    expect(readSchedule({ schedule: null })).toBeNull();
    expect(readSchedule({ schedule: "x" })).toBeNull();
  });

  it("fills the day around the entries", () => {
    const spans = daySpans(read([entry(3, 960, 1320), entry(3, 360, 480), entry(4, 0, 1440)]), 3);
    expect(spans.map((s) => [s.from, s.to, s.mode])).toEqual([
      [0, 360, "eco"],
      [360, 480, "comfort"],
      [480, 960, "eco"],
      [960, 1320, "comfort"],
      [1320, 1440, "eco"],
    ]);
  });

  it("joins what belongs together and never overlaps", () => {
    const spans = daySpans(read([entry(3, 0, 600), entry(3, 600, 900), entry(3, 800, 1440, "building_protection")]), 3);
    expect(spans.map((s) => [s.from, s.to, s.mode])).toEqual([
      [0, 900, "comfort"],
      [900, 1440, "building_protection"],
    ]);
  });

  it("is the fallback all day without entries", () => {
    expect(daySpans(read([]), 3)).toEqual([{ from: 0, to: 1440, mode: "eco", temperature: null }]);
  });

  it("shows the weekdays first, then the others that are used", () => {
    expect(scheduleDays(read([entry(3, 0, 60), entry(1, 0, 60)]))).toEqual([3, 4, 1]);
    // The holiday has no entries, but applies today: it goes first.
    expect(scheduleDays(read([entry(3, 0, 60)], 0))).toEqual([0, 3, 4]);
    expect(scheduleDays(read([entry(-8, 0, 1440), entry(-7, 0, 60), entry(3, 0, 60)], -8))).toEqual([-8, 3, 4, -7]);
    expect(scheduleDays(read([entry(1, 0, 60)], null))).toEqual([1]);
    expect(scheduleDays(read([], null))).toEqual([]);
  });

  it("goes on from now", () => {
    const schedule = read([entry(3, 360, 1320)]);
    expect(restOfDay(schedule, 700).map((s) => [s.from, s.to, s.mode])).toEqual([
      [700, 1320, "comfort"],
      [1320, 1440, "eco"],
    ]);
    expect(restOfDay(schedule, 1320).map((s) => s.from)).toEqual([1320]);
    expect(restOfDay(read([], null), 0)).toEqual([]);
  });

  it("names a fixed temperature, also in Norwegian", () => {
    const [span] = daySpans(read([entry(3, 0, 1440, "fixed", { temperature: 22.5 })]), 3);
    const hass = (lang: string) => ({ language: lang, locale: { language: lang } }) as unknown as HomeAssistant;
    expect(periodLabel(hass("en"), span)).toBe("Fixed 22.5°");
    expect(periodLabel(hass("nb"), span)).toMatch(/ 22,5°$/);
    expect(periodLabel(hass("en"), { mode: null, temperature: null })).toBe("–");
    expect([clock(0), clock(390), clock(1440)]).toEqual(["00:00", "06:30", "24:00"]);
  });
});
