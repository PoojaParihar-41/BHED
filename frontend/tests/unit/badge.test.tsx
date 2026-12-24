import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Badge } from "@/components/ui/badge";

afterEach(cleanup);

describe("verdict badge", () => {
  it("communicates a biased verdict with an icon and text", () => {
    render(<Badge verdict="BIASED" />);
    expect(screen.getByText("BIASED")).toBeTruthy();
    expect(screen.getByText("⚠").getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps custom verdict text while retaining the failure icon", () => {
    render(<Badge verdict="HALLUCINATED">Hallucinated response</Badge>);
    expect(screen.getByText("Hallucinated response")).toBeTruthy();
    expect(screen.getByText("✕").getAttribute("aria-hidden")).toBe("true");
  });
});
