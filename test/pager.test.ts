import { describe, expect, it } from "vitest";

import { paginate } from "../src/pager";

const room = (heights: number[], size: number) => (first: number, last: number) =>
  heights.slice(first, last + 1).reduce((sum, height) => sum + height, 0) <= size;

describe("paginate", () => {
  it("fills pages in order", () => {
    expect(paginate(5, room([50, 50, 50, 50, 50], 120))).toEqual([[0, 1], [2, 3], [4, 4]]);
  });
  it("gives a part that never fits its own page", () => {
    expect(paginate(3, room([50, 300, 50], 120))).toEqual([[0, 0], [1, 1], [2, 2]]);
  });
  it("keeps a heading with what follows", () => {
    expect(paginate(4, room([50, 50, 20, 50], 120), (index) => index === 2)).toEqual([[0, 1], [2, 3]]);
  });
  it("has no pages without parts", () => {
    expect(paginate(0, () => true)).toEqual([]);
  });
});
