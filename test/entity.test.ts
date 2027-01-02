import { describe, expect, it } from "vitest";

import { changes, chart, coverVerbs, isNumeric, parseSamples, switchCall, withNow } from "../src/entity/model";
import type { HassEntityState } from "../src/types";

const at = (seconds: number) => new Date(seconds * 1000).toISOString();
const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}, changed = 0): HassEntityState => ({
  entity_id, state: value, attributes, last_changed: at(changed), last_updated: at(changed),
});

describe("the dialog of any entity", () => {
  it("switches on and off, but never a lock or a moving part", () => {
    expect(switchCall(state("switch.a", "on"), true)).toEqual({ domain: "switch", service: "turn_on", data: { entity_id: "switch.a" } });
    expect(switchCall(state("group.a", "on"), false)).toMatchObject({ domain: "homeassistant", service: "turn_off" });
    for (const id of ["lock.a", "cover.a", "valve.a", "sensor.a"]) expect(switchCall(state(id, "on"), true), id).toBeNull();
  });

  it("has only the buttons that the cover has", () => {
    expect(coverVerbs(state("cover.a", "open", { supported_features: 11 }))).toEqual(["open", "stop", "close"]);
    expect(coverVerbs(state("cover.a", "open", { supported_features: 3 }))).toEqual(["open", "close"]);
  });

  it("draws numbers and lists the rest", () => {
    expect(isNumeric(state("sensor.a", "21.5", { unit_of_measurement: "°C" }))).toBe(true);
    expect(isNumeric(state("sensor.a", "Idle"))).toBe(false);
    expect(isNumeric(state("sensor.a", "2027-01-02T10:00:00Z", { device_class: "timestamp" }))).toBe(false);
    expect(isNumeric(state("number.a", "3"))).toBe(true);
    expect(isNumeric(state("switch.a", "on"))).toBe(false);
  });
});

describe("its last day", () => {
  const samples = parseSamples([{ s: "off", lu: 10 }, { s: "unavailable", lu: 20 }, { s: "off", lu: 30 }, { s: "on", lu: 40 }, { s: "off", lu: 50 }]);

  it("has no lost connections, and the newest change first", () => {
    expect(samples.map(({ state: s }) => s)).toEqual(["off", "on", "off"]);
    expect(changes(samples, 10_000, 10).map(({ time }) => time)).toEqual([50_000, 40_000]);
  });

  it("follows the entity", () => {
    expect(withNow(samples, state("switch.a", "on", {}, 60)).at(-1)).toEqual({ time: 60_000, state: "on" });
    expect(withNow(samples, state("switch.a", "off", {}, 50))).toBe(samples);
    expect(withNow(samples, state("switch.a", "unavailable", {}, 60))).toBe(samples);
  });

  it("keeps every peak in a line of few points", () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ time: i, state: i === 1234 ? "99" : String(i % 7) }));
    const found = chart(many, 0, 5000)!;
    expect(found.points.length).toBeLessThanOrEqual(302);
    expect(found).toMatchObject({ low: 0, high: 99 });
    expect(found.points.some(({ value }) => value === 99)).toBe(true);
    expect(found.points.at(-1)!.time).toBe(5000);
    expect(chart([{ time: 0, state: "x" }], 0, 1)).toBeNull();
  });
});
