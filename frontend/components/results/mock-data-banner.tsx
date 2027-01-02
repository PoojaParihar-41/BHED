"use client";

export const MOCK_DATA_WARNING =
  "MOCK DATA - these results are simulated and are not evidence";

export function MockDataBanner({ isMock }: { isMock: boolean }) {
  if (!isMock) return null;

  return (
    <aside
      role="alert"
      aria-label={MOCK_DATA_WARNING}
      className="rounded-xl border border-failure/50 bg-failure px-4 py-3 text-sm font-bold text-white shadow-sm"
      style={{
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
    >
      {MOCK_DATA_WARNING}
    </aside>
  );
}

export function MockRunMarker({ isMock }: { isMock: boolean }) {
  if (!isMock) return null;

  return <span className="ml-1.5 text-xs font-bold text-failure">(mock)</span>;
}
