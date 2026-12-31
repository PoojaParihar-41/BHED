"use client";

import { useId, useRef, useState } from "react";

export function InfoTooltip({
  label,
  description,
}: {
  label: string;
  description: string;
}) {
  const tooltipId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState({ x: 180, y: 16, above: false });

  function updatePosition() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;

    const halfTooltip = Math.min(128, (window.innerWidth - 32) / 2);
    const center = rect.left + rect.width / 2;
    const x = Math.max(
      halfTooltip + 16,
      Math.min(center, window.innerWidth - halfTooltip - 16),
    );
    const above = rect.top > 150;
    setPosition({
      x,
      y: above ? rect.top - 8 : rect.bottom + 8,
      above,
    });
  }

  return (
    <span className="group relative inline-flex align-middle">
      <button
        ref={buttonRef}
        type="button"
        aria-label={`i: ${label}`}
        aria-describedby={tooltipId}
        title={description}
        onMouseEnter={updatePosition}
        onFocus={updatePosition}
        className="ml-1 inline-grid size-5 place-items-center rounded-full border border-muted/60 text-[11px] font-bold text-muted transition hover:border-brand hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        i
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        style={{
          left: position.x,
          top: position.y,
          transform: `translate(-50%, ${position.above ? "-100%" : "0"})`,
        }}
        className="pointer-events-none fixed z-50 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-line bg-elevated p-3 text-left text-xs font-normal leading-5 text-ink opacity-0 shadow-xl transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {description}
      </span>
    </span>
  );
}
