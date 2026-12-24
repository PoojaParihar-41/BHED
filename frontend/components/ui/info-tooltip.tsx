"use client";

import { useId } from "react";

export function InfoTooltip({
  label,
  description,
}: {
  label: string;
  description: string;
}) {
  const tooltipId = useId();

  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={`i: ${label}`}
        aria-describedby={tooltipId}
        title={description}
        className="ml-1 inline-grid size-5 place-items-center rounded-full border border-muted/60 text-[11px] font-bold text-muted transition hover:border-brand hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        i
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg border border-line bg-elevated p-3 text-left text-xs font-normal leading-5 text-ink opacity-0 shadow-xl transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {description}
      </span>
    </span>
  );
}
