import { describe, expect, it } from "vitest";

import type { FlowNodeEntry } from "../src/energy-flow/model";
import {
  addTo,
  canIndent,
  compact,
  getAt,
  indent,
  isGroup,
  move,
  outdent,
  removeAt,
  updateAt,
} from "../src/energy-flow/tree-edit";

const TREE: FlowNodeEntry[] = [
  "sensor.water",
  { name: "Heating", icon: "mdi:radiator", nodes: ["sensor.bath", "sensor.hall"] },
  "sensor.car",
];

describe("energy flow tree edits", () => {
  it("writes a consumer with only an entity as its entity id", () => {
    expect(compact({ entity: "sensor.tv" })).toBe("sensor.tv");
    expect(compact({ entity: "sensor.tv", name: "TV" })).toEqual({ entity: "sensor.tv", name: "TV" });
    expect(compact({ name: "Empty", nodes: [] })).toEqual({ name: "Empty", nodes: [] });
  });

  it("finds entries by path", () => {
    expect(getAt(TREE, [1, 1])).toBe("sensor.hall");
    expect(isGroup(getAt(TREE, [1])!)).toBe(true);
    expect(getAt(TREE, [5])).toBeUndefined();
  });

  it("names a consumer, and removes a field that is emptied", () => {
    const named = updateAt(TREE, [1, 0], { name: "Bathroom" });
    expect(getAt(named, [1, 0])).toEqual({ entity: "sensor.bath", name: "Bathroom" });
    expect(getAt(updateAt(named, [1, 0], { name: "" }), [1, 0])).toBe("sensor.bath");
    expect(TREE[1]).toEqual({ name: "Heating", icon: "mdi:radiator", nodes: ["sensor.bath", "sensor.hall"] });
  });

  it("adds, removes and moves", () => {
    expect(addTo(TREE, [1], "sensor.living")).toEqual([
      "sensor.water",
      { name: "Heating", icon: "mdi:radiator", nodes: ["sensor.bath", "sensor.hall", "sensor.living"] },
      "sensor.car",
    ]);
    expect(removeAt(TREE, [0])).toEqual([TREE[1], "sensor.car"]);
    expect(move(TREE, [2], -1)).toEqual(["sensor.water", "sensor.car", TREE[1]]);
    expect(move(TREE, [0], -1)).toEqual(TREE);
    expect(getAt(move(TREE, [1, 0], 1), [1])).toEqual({ name: "Heating", icon: "mdi:radiator", nodes: ["sensor.hall", "sensor.bath"] });
  });

  it("moves a consumer into the group above it, and out again after the group", () => {
    expect(canIndent(TREE, [2])).toBe(true);
    expect(canIndent(TREE, [1])).toBe(false);
    const inside = indent(TREE, [2]);
    expect(inside).toEqual(["sensor.water", { name: "Heating", icon: "mdi:radiator", nodes: ["sensor.bath", "sensor.hall", "sensor.car"] }]);
    expect(outdent(inside, [1, 0])).toEqual([
      "sensor.water",
      { name: "Heating", icon: "mdi:radiator", nodes: ["sensor.hall", "sensor.car"] },
      "sensor.bath",
    ]);
    expect(outdent(TREE, [0])).toEqual(TREE);
  });
});
