import { describe, expect, it } from "vitest";

import { daySpans, periodLimits, readSchedule, restOfDay, scheduleDays, type Schedule } from "../src/room-controller/schedule";
import { clock, periodLabel } from "../src/room-controller/schedule-view";
import type { TemperatureRow } from "../src/room-controller/temperatures";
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

  it("has a column for every operating mode, in Loxone's order", () => {
    expect(scheduleDays(read([entry(3, 0, 60)]))).toEqual([0, 1, 4, 3]);
    // One the list does not name is shown all the same.
    expect(scheduleDays(read([entry(-8, 0, 1440)], -7))).toEqual([0, 1, 4, 3, -8, -7]);
    expect(scheduleDays(readSchedule({ schedule: { entries: [] } })!)).toEqual([]);
  });

  it("shows the temperatures the room uses", () => {
    const row = (key: TemperatureRow["key"], temperature: number) => ({ key, temperature, group: "heating" }) as TemperatureRow;
    const heats = [row("comfort_heating", 24), row("eco_heating_offset", 18), row("frost_protection", 12), row("heat_protection", 28)];
    const of = (mode: "comfort" | "eco" | "building_protection", rows: TemperatureRow[]) => periodLimits({ mode, temperature: null }, rows);
    expect(of("eco", heats)).toEqual({ heat: 18, cool: null });
    expect(of("building_protection", heats)).toEqual({ heat: 12, cool: null });
    expect(of("building_protection", [...heats, row("comfort_cooling", 26)])).toEqual({ heat: 12, cool: 28 });
    const [fixed] = daySpans(read([entry(3, 0, 1440, "fixed", { temperature: 18, heating: true, cooling: false })]), 3);
    expect(periodLimits(fixed, heats)).toEqual({ heat: 18, cool: null });
    expect(periodLimits({ mode: "fixed", temperature: 20, heating: true, cooling: true }, heats)).toEqual({ heat: 20, cool: 20 });
    expect(periodLimits({ mode: null, temperature: null }, heats)).toEqual({ heat: null, cool: null });
  });

  it("keeps a period that waits for presence apart", () => {
    const spans = daySpans(read([entry(3, 0, 600), entry(3, 600, 1440, "comfort", { need_activate: true })]), 3);
    expect(spans.map((s) => [s.from, s.to, s.presence ?? false])).toEqual([[0, 600, false], [600, 1440, true]]);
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
