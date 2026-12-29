import { describe, expect, it } from "vitest";

import { applyChange, fewMoods, listPosition, loxoneMoods, moodCall, nameProblem, sameMoods, shownMoods } from "../src/light-controller/mood-edit";
import type { HomeAssistant } from "../src/types";

const ID = "light.living";
const ACTIONS = ["create_mood", "save_mood", "rename_mood", "delete_mood", "move_mood", "set_next_mood", "add_mood", "remove_mood"];

function hass(attributes: Record<string, unknown> = {}, actions = ACTIONS): HomeAssistant {
  return {
    states: {
      [ID]: {
        entity_id: ID,
        state: "on",
        last_changed: "",
        last_updated: "",
        attributes: {
          // As PyLoxone 0.15.0 states them, with "Off" in the middle.
          moods: [
            { id: 1, name: "Morning", static: false },
            { id: 2, name: "Day", static: false },
            { id: 778, name: "Off", static: true },
            { id: 3, name: "Night", static: false },
            { id: 777, name: "All on", static: false },
          ],
          active_moods: [2],
          favorite_moods: [1, 2, 3],
          ...attributes,
        },
      },
    },
    entities: {},
    devices: {},
    services: { loxone: Object.fromEntries(actions.map((action) => [action, {}])) },
  };
}
const names = (moods: Array<{ name: string }>) => moods.map((mood) => mood.name);

describe("moods by id", () => {
  it("reads them without Off", () => {
    const moods = loxoneMoods(hass(), ID)!;
    expect(names(moods)).toEqual(["Morning", "Day", "Night", "All on"]);
    expect(moods.map((mood) => mood.active)).toEqual([false, true, false, false]);
    expect(moods.map((mood) => mood.hidden)).toEqual([false, false, false, true]);
  });
  it("needs the attributes and all actions of PyLoxone 0.15.0", () => {
    expect(loxoneMoods(hass({ moods: undefined }), ID)).toBeNull();
    expect(loxoneMoods(hass({}, ACTIONS.slice(1)), ID)).toBeNull();
    expect(loxoneMoods({ ...hass(), services: undefined }, ID)).toBeNull();
    expect(loxoneMoods(hass(), "light.gone")).toBeNull();
  });
  it("shows the favourites, and a hidden mood while it is active", () => {
    const shown = (attributes: Record<string, unknown>) => names(shownMoods(loxoneMoods(hass(attributes), ID)!));
    expect(shown({})).toEqual(["Morning", "Day", "Night"]);
    expect(shown({ active_moods: [777] })).toEqual(["Morning", "Day", "Night", "All on"]);
    expect(shown({ favorite_moods: null })).toHaveLength(4);
    expect(shown({ favorite_moods: [] })).toHaveLength(4);
  });
});

describe("moods before See all", () => {
  const few = (active: number[]) => fewMoods([1, 2, 3, 4, 5, 6], (mood) => active.includes(mood));
  it("are the first four", () => {
    expect(few([])).toEqual([1, 2, 3, 4]);
    expect(few([2])).toEqual([1, 2, 3, 4]);
    expect(fewMoods([1, 2], () => true)).toEqual([1, 2]);
  });
  it("give the fourth place to an active one from behind", () => {
    expect(few([6])).toEqual([1, 2, 3, 6]);
    expect(few([2, 5, 6])).toEqual([1, 2, 3, 5]);
    // The fourth is active itself: it stays.
    expect(few([4, 6])).toEqual([1, 2, 3, 4]);
  });
});

describe("changes to moods", () => {
  it("counts a new place in Loxone's list, with Off", () => {
    // Morning to the third place, after Night: Day, Off, Night, Morning.
    expect(listPosition(hass(), ID, 1, 2)).toBe(3);
    expect(listPosition(hass(), ID, 3, 0)).toBe(0);
    expect(listPosition(hass(), ID, 3, 1)).toBe(1);
    expect(listPosition(hass(), ID, 1, 3)).toBe(4);
  });
  it("lands where the list shows it", () => {
    for (const id of [1, 2, 3, 777]) {
      for (const to of [0, 1, 2, 3]) {
        const h = hass();
        const wanted = names(applyChange(loxoneMoods(h, ID)!, { kind: "move", id, to }));
        const list = h.states[ID].attributes.moods as Array<{ id: number }>;
        const at = listPosition(h, ID, id, to);
        const [moved] = list.splice(list.findIndex((mood) => mood.id === id), 1);
        list.splice(at, 0, moved);
        expect(names(loxoneMoods(h, ID)!)).toEqual(wanted);
      }
    }
  });
  it("shows a change before Loxone reports it", () => {
    const moods = loxoneMoods(hass(), ID)!;
    expect(names(applyChange(moods, { kind: "rename", id: 3, name: "Late" }))[2]).toBe("Late");
    expect(names(applyChange(moods, { kind: "delete", id: 1 }))).toEqual(["Day", "Night", "All on"]);
    expect(applyChange(moods, { kind: "hide", id: 1, hidden: true })[0].hidden).toBe(true);
  });
  it("is confirmed whichever mood is active", () => {
    const moods = loxoneMoods(hass(), ID)!;
    expect(sameMoods(moods, loxoneMoods(hass({ active_moods: [1, 3] }), ID)!)).toBe(true);
    expect(sameMoods(moods, applyChange(moods, { kind: "move", id: 1, to: 1 }))).toBe(false);
  });
  it("checks names", () => {
    expect(nameProblem(hass(), ID, "  ")).toBe("empty");
    expect(nameProblem(hass(), ID, "TV/film")).toBe("slash");
    expect(nameProblem(hass(), ID, " Day ")).toBe("taken");
    expect(nameProblem(hass(), ID, "Off")).toBe("taken");
    expect(nameProblem(hass(), ID, "Day", 2)).toBeNull();
    expect(nameProblem(hass(), ID, "Cinema")).toBeNull();
  });
  it("calls PyLoxone's actions", () => {
    expect(moodCall({ kind: "create", name: "Cinema" })).toEqual({ service: "create_mood", data: { name: "Cinema" } });
    expect(moodCall({ kind: "replace", id: 3 })).toEqual({ service: "save_mood", data: { mood_id: 3 } });
    expect(moodCall({ kind: "move", id: 3, to: 0 })).toEqual({ service: "move_mood", data: { mood_id: 3, position: 0 } });
    expect(moodCall({ kind: "hide", id: 3, hidden: true })).toEqual({ service: "set_next_mood", data: { mood_id: 3, enabled: false } });
  });
});
