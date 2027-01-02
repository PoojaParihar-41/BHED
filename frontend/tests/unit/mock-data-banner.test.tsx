import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  MOCK_DATA_WARNING,
  MockDataBanner,
  MockRunMarker,
} from "@/components/results/mock-data-banner";

afterEach(cleanup);

describe("MockDataBanner", () => {
  it("shows the exact red warning and preserves it for print", () => {
    render(<MockDataBanner isMock />);

    const banner = screen.getByRole("alert");
    expect(banner.textContent).toBe(MOCK_DATA_WARNING);
    expect(banner.className).toContain("bg-failure");
    expect(banner.style.printColorAdjust).toBe("exact");
  });

  it("renders no warning for a real run", () => {
    render(<MockDataBanner isMock={false} />);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("marks simulated history runs and leaves real runs unmarked", () => {
    const { rerender } = render(<MockRunMarker isMock />);

    expect(screen.getByText("(mock)")).toBeTruthy();
    rerender(<MockRunMarker isMock={false} />);
    expect(screen.queryByText("(mock)")).toBeNull();
  });
});
