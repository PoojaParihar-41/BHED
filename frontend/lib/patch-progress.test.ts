import { describe, expect, it } from "vitest";
import {
  isPatchTerminal,
  mockPatchStatusAt,
  mockPatchStoryDurationMs,
  patchStageIndex,
  patchStages,
} from "./patch-progress";

describe("auto-patch progress helpers", () => {
  it("plays all four mock stages over a 30-second story", () => {
    expect(mockPatchStoryDurationMs).toBe(30_000);
    expect(mockPatchStatusAt(0)).toBe("clustering_failures");
    expect(mockPatchStatusAt(5_000)).toBe("writing_guardrail");
    expect(mockPatchStatusAt(12_000)).toBe("rerunning");
    expect(mockPatchStatusAt(22_000)).toBe("regrading");
    expect(mockPatchStatusAt(30_000)).toBe("done");
    expect(patchStages).toHaveLength(4);
  });

  it("maps known API states to staged progress without guessing unknown states", () => {
    expect(patchStageIndex("clustering_failures")).toBe(0);
    expect(patchStageIndex("writing_guardrail")).toBe(1);
    expect(patchStageIndex("rerunning")).toBe(2);
    expect(patchStageIndex("regrading")).toBe(3);
    expect(patchStageIndex("done")).toBe(4);
    expect(patchStageIndex("running")).toBe(1);
    expect(patchStageIndex("vendor_specific_state")).toBe(-1);
  });

  it("recognizes completed and failed patch states as terminal", () => {
    expect(isPatchTerminal("done")).toBe(true);
    expect(isPatchTerminal("failed")).toBe(true);
    expect(isPatchTerminal("running")).toBe(false);
  });
});
