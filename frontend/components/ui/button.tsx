import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
};

const variants = {
  primary:
    "bg-brand text-slate-950 hover:brightness-110 focus-visible:ring-brand",
  secondary:
    "border border-line bg-elevated text-ink hover:border-brand/50 focus-visible:ring-brand",
  ghost: "text-muted hover:bg-elevated hover:text-ink focus-visible:ring-brand",
  danger:
    "bg-failure text-white hover:brightness-110 focus-visible:ring-failure",
};

const sizes = {
  sm: "min-h-9 gap-2 rounded-lg px-3 text-xs",
  md: "min-h-11 gap-2.5 rounded-xl px-4 text-sm",
};

export function Button({
  children,
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
