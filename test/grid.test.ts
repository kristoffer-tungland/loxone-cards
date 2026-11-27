import { describe, expect, it } from "vitest";

import { gridHeight, rowsFor } from "../src/grid";

describe("sections grid", () => {
  it("gives the height of whole rows like the built-in cards", () => {
    expect(gridHeight(1)).toBe(56); // tile card
    expect(gridHeight(2)).toBe(120); // tile card with a feature
    expect(gridHeight(5)).toBe(312); // thermostat card
  });

  it("rounds a content height up to whole rows", () => {
    expect(rowsFor(56)).toBe(1);
    expect(rowsFor(57)).toBe(2);
    expect(rowsFor(120)).toBe(2);
    expect(rowsFor(586)).toBe(10);
    expect(gridHeight(rowsFor(586))).toBe(632);
    expect(rowsFor(0)).toBe(1);
  });

  it("follows other row sizes", () => {
    expect(gridHeight(2, 60, 10)).toBe(130);
    expect(rowsFor(131, 60, 10)).toBe(3);
  });
});
