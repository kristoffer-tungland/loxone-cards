import { describe, expect, it } from "vitest";

import { groupByDay, hasActivityLog, parseLog } from "../src/activity-log/model";
import { formatDay } from "../src/localize";
import type { HomeAssistant } from "../src/types";

const ID = "light.living";
const seconds = (...date: [number, number, number, number, number]) => new Date(...date).getTime() / 1000;
const answer = (entries: unknown) => ({ context: {}, response: { entries } });

function hass(platform = "loxone", actions = ["get_control_history"]): HomeAssistant {
  return {
    states: {},
    entities: { [ID]: { entity_id: ID, platform } },
    devices: {},
    services: { loxone: Object.fromEntries(actions.map((action) => [action, {}])) },
  };
}

describe("hasActivityLog", () => {
  it("needs a Loxone entity and PyLoxone's action", () => {
    expect(hasActivityLog(hass(), ID)).toBe(true);
    expect(hasActivityLog(hass("group"), ID)).toBe(false);
    expect(hasActivityLog(hass("loxone", ["add_mood"]), ID)).toBe(false);
    expect(hasActivityLog({ ...hass(), services: undefined }, ID)).toBe(false);
    expect(hasActivityLog(hass(), "light.other")).toBe(false);
    expect(hasActivityLog(hass(), undefined)).toBe(false);
  });

  it("goes by what PyLoxone tells, when it does", () => {
    const states = Object.fromEntries(
      Object.entries({
        [ID]: { device_type: "LightControllerV2", history_max_entries: 20 },
        "binary_sensor.hall": { device_type: "presence", history_max_entries: 50 },
        "switch.pump": { device_type: "Switch" },
      }).map(([entity_id, attributes]) => [entity_id, { entity_id, state: "on", attributes }]),
    );
    const entities = Object.fromEntries(Object.keys(states).map((id) => [id, { entity_id: id, platform: "loxone" }]));
    const newer = { ...hass(), states, entities } as unknown as HomeAssistant;
    expect(hasActivityLog(newer, ID)).toBe(true);
    expect(hasActivityLog(newer, "binary_sensor.hall")).toBe(true);
    expect(hasActivityLog(newer, "switch.pump")).toBe(false);
  });

  it("leaves out the controls without a log that an older PyLoxone can fetch", () => {
    const of = (device_type: string) => ({
      ...hass(),
      states: { [ID]: { entity_id: ID, state: "on", attributes: { device_type } } },
    }) as unknown as HomeAssistant;
    expect(hasActivityLog(of("LightControllerV2"), ID)).toBe(true);
    for (const type of ["presence", "Daytimer", "LoadManager"]) expect(hasActivityLog(of(type), ID)).toBe(false);
  });
});

describe("parseLog", () => {
  it("puts the newest first, also within a second", () => {
    const log = parseLog(answer([
      { ts: 100, what: "a", trigger: "Anna", impacts: [] },
      { ts: 200, what: "b", trigger: "Schedule", impacts: ["c"] },
      { ts: 200, what: "d" },
    ]));
    expect(log.map(({ what }) => what)).toEqual(["d", "b", "a"]);
    expect(log[1]).toEqual({ time: new Date(200_000), what: "b", trigger: "Schedule", impacts: ["c"] });
    expect(log[0]).toMatchObject({ trigger: "", impacts: [] });
  });

  it("has the sensor of a presence detector under what happened", () => {
    const [entry] = parseLog(answer([{ ts: 100, what: "Presence detected\nMotion sensor hall" }]));
    expect(entry).toMatchObject({ what: "Presence detected", trigger: "Motion sensor hall" });
  });

  it("leaves out what it cannot read", () => {
    expect(parseLog(answer([null, { what: "no time" }, { ts: 5, what: " " }, { ts: 6, impacts: ["x", 1, ""] }]))).toEqual([
      { time: new Date(6000), what: "", trigger: "", impacts: ["x"] },
    ]);
    expect(parseLog(answer("nothing"))).toEqual([]);
    expect(parseLog(undefined)).toEqual([]);
  });
});

describe("days", () => {
  it("groups by the local day", () => {
    const log = parseLog(answer([
      { ts: seconds(2026, 11, 27, 23, 59), what: "a" },
      { ts: seconds(2026, 11, 28, 0, 1), what: "b" },
      { ts: seconds(2026, 11, 28, 9, 0), what: "c" },
    ]));
    expect(groupByDay(log).map((day) => day.entries.map(({ what }) => what))).toEqual([["c", "b"], ["a"]]);
  });

  it("names them", () => {
    const now = new Date(2026, 0, 1, 12);
    const nb = { locale: { language: "nb" } };
    expect(formatDay(undefined, new Date(2026, 0, 1, 0, 5), now)).toBe("Today");
    expect(formatDay(nb, new Date(2025, 11, 31, 23), now)).toBe("I går");
    expect(formatDay(nb, new Date(2025, 11, 24), now)).toMatch(/^Onsdag 24\. desember 2025$/);
    expect(formatDay(undefined, new Date(2026, 0, 5), new Date(2026, 0, 9))).toBe("Monday 5 January");
  });
});
