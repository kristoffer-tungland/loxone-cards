import { describe, expect, it } from "vitest";

import { rowSize } from "../src/row-size";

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
