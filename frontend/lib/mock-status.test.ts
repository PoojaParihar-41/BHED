import { describe, expect, it } from "vitest";
import { hasMockFlag, isMockData, showEvaluationClaims } from "./mock-status";

describe("mock status", () => {
  it("reads explicit run and health mock flags", () => {
    expect(hasMockFlag({ mock: true })).toBe(true);
    expect(hasMockFlag({ mock_llm: true })).toBe(true);
    expect(hasMockFlag({ config: { mock: true } })).toBe(true);
    expect(hasMockFlag({ mock: false })).toBe(false);
    expect(hasMockFlag({ mock_llm: false })).toBe(false);
    expect(hasMockFlag({ config: { mock: false } })).toBe(false);
    expect(hasMockFlag({ status: "ok" })).toBe(false);
    expect(hasMockFlag(null)).toBe(false);
    expect(hasMockFlag("mock")).toBe(false);
  });

  it("marks a run simulated from its run, health, or client mode", () => {
    expect(isMockData({ mock: true }, { mock: false }, false)).toBe(true);
    expect(isMockData({ mock: false }, { mock: true }, false)).toBe(true);
    expect(isMockData({ mock: false }, { mock: false }, true)).toBe(true);
    expect(isMockData({ mock: false }, { mock: false }, false)).toBe(false);
  });

  it("hides evaluation claims only for mock data", () => {
    expect(showEvaluationClaims(true)).toBe(false);
    expect(showEvaluationClaims(false)).toBe(true);
  });
});
