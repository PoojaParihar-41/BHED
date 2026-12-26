import { forwardRef, useId, type InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    helperText,
    error,
    className = "",
    wrapperClassName = "",
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;

  return (
    <div className={`space-y-2 ${wrapperClassName}`}>
      {label && (
        <label
          htmlFor={inputId}
          className="block text-sm font-semibold text-ink"
        >
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={
          error ? errorId : helperText ? helperId : props["aria-describedby"]
        }
        className={`min-h-11 w-full rounded-xl border border-line bg-surface px-4 text-sm text-ink shadow-sm outline-none transition placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 aria-[invalid=true]:border-failure ${className}`}
        {...props}
      />
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-medium text-failure"
        >
          {error}
        </p>
      ) : (
        helperText && (
          <p id={helperId} className="text-xs leading-5 text-muted">
            {helperText}
          </p>
        )
      )}
    </div>
  );
});
