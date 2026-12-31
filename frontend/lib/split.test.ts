import { describe, expect, it } from "vitest";
import { splitBatch } from "./split";

describe("splitBatch", () => {
  it.each([
    [40, ["a", "b", "c", "d"], { a: 10, b: 10, c: 10, d: 10 }],
    [40, ["a", "b", "c"], { a: 14, b: 13, c: 13 }],
    [40, ["a", "b"], { a: 20, b: 20 }],
    [80, ["a", "b", "c", "d"], { a: 20, b: 20, c: 20, d: 20 }],
    [60, ["a", "b", "c", "d"], { a: 15, b: 15, c: 15, d: 15 }],
    [60, ["a", "b", "c"], { a: 20, b: 20, c: 20 }],
    [80, ["a", "b", "c"], { a: 27, b: 27, c: 26 }],
    [10, ["a", "b", "c", "d"], { a: 3, b: 3, c: 2, d: 2 }],
  ])(
    "splits %i cases across the selected models",
    (total, models, expected) => {
      expect(splitBatch(total, models)).toEqual(expected);
    },
  );

  it("assigns the entire batch to one model", () => {
    expect(splitBatch(9, ["only"])).toEqual({ only: 9 });
  });

  it("allows models to receive zero cases when the batch is smaller", () => {
    expect(splitBatch(2, ["a", "b", "c", "d"])).toEqual({
      a: 1,
      b: 1,
      c: 0,
      d: 0,
    });
  });

  it("returns an empty record when there are no models", () => {
    expect(splitBatch(10, [])).toEqual({});
  });

  it("assigns zero cases when the batch is empty", () => {
    expect(splitBatch(0, ["a", "b"])).toEqual({ a: 0, b: 0 });
  });

  it("treats invalid and negative batch totals as zero", () => {
    expect(splitBatch(-3, ["a", "b"])).toEqual({ a: 0, b: 0 });
    expect(splitBatch(Number.NaN, ["a"])).toEqual({ a: 0 });
  });
});
