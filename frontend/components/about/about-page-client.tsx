"use client";

import dynamic from "next/dynamic";

const AboutContent = dynamic(
  () =>
    import("@/components/about/about-content").then(
      (module) => module.AboutContent,
    ),
  {
    loading: () => (
      <div role="status" className="text-sm text-muted">
        Loading methodology…
      </div>
    ),
  },
);

export function AboutPageClient({
  methodology,
}: {
  methodology: string | null;
}) {
  return <AboutContent methodology={methodology} />;
}
