import type { HTMLAttributes } from "react";

type CardProps = HTMLAttributes<HTMLDivElement>;

export function Card({ className = "", ...props }: CardProps) {
  return (
    <div
      className={`rounded-card border border-line/80 bg-surface p-6 shadow-glow ${className}`}
      {...props}
    />
  );
}
