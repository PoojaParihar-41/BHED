import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  loading?: boolean;
};

const variants = {
  primary:
    "bg-brand text-on-brand hover:brightness-110 focus-visible:ring-brand",
  secondary:
    "border border-line bg-elevated text-ink hover:border-brand/50 focus-visible:ring-brand",
  ghost: "text-muted hover:bg-elevated hover:text-ink focus-visible:ring-brand",
  danger:
    "bg-failure text-on-failure hover:brightness-110 focus-visible:ring-failure",
};

const sizes = {
  sm: "min-h-9 gap-2 rounded-full px-4 text-xs",
  md: "min-h-11 gap-2.5 rounded-full px-5 text-sm",
};

export function Button({
  children,
  variant = "primary",
  size = "md",
  loading = false,
  className = "",
  type = "button",
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
        />
      )}
      {children}
    </button>
  );
}
