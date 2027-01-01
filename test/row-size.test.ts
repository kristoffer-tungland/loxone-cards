import { describe, expect, it } from "vitest";

import { isPhoneRow, rowSize, tileSize } from "../src/row-size";

describe("rowSize", () => {
  it("leaves a full-width row alone, also on a phone", () => {
    expect(rowSize(324)).toBeNull();
    expect(rowSize(0)).toBeNull();
  });
  it("steps down with the columns of a 324 px section", () => {
    expect(rowSize(241)).toBe("m"); // 9 columns
    expect(rowSize(158)).toBe("s"); // 6
    expect(rowSize(102)).toBe("xs"); // 4
    expect(rowSize(75)).toBe("xs"); // 3
  });
});

describe("tileSize", () => {
  it("leaves a tile of 5 columns or more alone", () => {
    expect(tileSize(0)).toBeNull();
    expect(tileSize(158)).toBeNull(); // 6 columns of a 324 px section
    expect(tileSize(130)).toBeNull(); // 5
    expect(tileSize(119)).toBeNull(); // 3 of a 500 px section
  });
  it("drops buttons as the tile gets narrower", () => {
    expect(tileSize(102)).toBe("s"); // 4 columns
    expect(tileSize(75)).toBe("xs"); // 3
  });
});

describe("isPhoneRow", () => {
  it("is a full-width row on a phone", () => {
    expect([241, 300, 342, 379, 380, 500].map(isPhoneRow)).toEqual([false, true, true, true, false, false]);
  });
});
