import { describe, expect, it } from "vitest";
import { extractExportHeadHash, headHashesMatch } from "./reproducibility";

describe("reproducibility export helpers", () => {
  it("prefers the explicit head hash in the export", () => {
    expect(
      extractExportHeadHash({
        head_hash: "  abc123  ",
        items: [{ results: [{ entry_hash: "older" }] }],
      }),
    ).toBe("abc123");
  });

  it("falls back to the last chained result entry", () => {
    expect(
      extractExportHeadHash({
        items: [
          { results: [{ entry_hash: "first" }] },
          { pair: [{ results: [{ entry_hash: "last" }] }] },
        ],
      }),
    ).toBe("last");
  });

  it("compares head hashes with Web Crypto, case-insensitively", async () => {
    await expect(headHashesMatch("ABcd12", "abcd12")).resolves.toBe(true);
    await expect(headHashesMatch("abcd12", "different")).resolves.toBe(false);
  });

  it("returns null when an export contains no chain head", () => {
    expect(extractExportHeadHash({ run_id: "run-1", items: [] })).toBeNull();
  });
});
