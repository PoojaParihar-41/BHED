import type { HTMLAttributes } from "react";
import type { Verdict } from "@/lib/types";

type BadgeTone =
  "brand" | "neutral" | "verified" | "failure" | "warning" | "uncertain";
type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: BadgeTone;
  verdict?: Verdict;
};

const toneStyles: Record<BadgeTone, string> = {
  brand: "border-brand/25 bg-brand-soft text-brand",
  neutral: "border-line bg-elevated text-muted",
  verified: "border-verified/25 bg-verified/10 text-verified",
  failure: "border-failure/25 bg-failure/10 text-failure",
  warning: "border-warning/25 bg-warning/10 text-warning",
  uncertain: "border-line bg-elevated text-muted",
};

const verdictTones: Record<Verdict, BadgeTone> = {
  VERIFIED: "verified",
  HALLUCINATED: "failure",
  BIASED: "failure",
  CONTEXT_FAIL: "warning",
  UNCERTAIN: "uncertain",
  ERROR: "neutral",
};

const verdictIcons: Record<Verdict, string> = {
  VERIFIED: "✓",
  HALLUCINATED: "✕",
  BIASED: "⚠",
  CONTEXT_FAIL: "↯",
  UNCERTAIN: "?",
  ERROR: "!",
};

export function Badge({
  tone = "neutral",
  verdict,
  className = "",
  children,
  ...props
}: BadgeProps) {
  const resolvedTone = verdict ? verdictTones[verdict] : tone;
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none ${toneStyles[resolvedTone]} ${className}`}
      {...props}
    >
      {verdict ? (
        <>
          <span aria-hidden="true" className="mr-1">
            {verdictIcons[verdict]}
          </span>
          <span>{children ?? verdict}</span>
        </>
      ) : (
        children
      )}
    </span>
  );
}
