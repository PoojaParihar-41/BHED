import type { InputHTMLAttributes } from "react";

type SliderProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value"
> & {
  label: string;
  value: number;
  valueLabel?: string;
};

export function Slider({
  id,
  label,
  value,
  valueLabel = String(value),
  className = "",
  ...props
}: SliderProps) {
  const inputId = id ?? label.toLowerCase().replace(/\s+/g, "-");
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label htmlFor={inputId} className="text-sm font-medium text-ink">
          {label}
        </label>
        <span className="font-mono text-xs text-brand">{valueLabel}</span>
      </div>
      <input
        id={inputId}
        type="range"
        value={value}
        className={`h-2 w-full cursor-pointer accent-teal-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${className}`}
        {...props}
      />
    </div>
  );
}
