import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    { label, hint, error, leftIcon, rightSlot, id, className = "", ...props },
    ref
  ) => {
    const inputId = id ?? props.name;
    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-xs font-semibold uppercase tracking-wider text-slate-700"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="pointer-events-none absolute left-3.5 text-slate-400">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={Boolean(error)}
            className={`w-full min-h-[48px] rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none ${
              leftIcon ? "pl-10" : "pl-4"
            } ${rightSlot ? "pr-12" : "pr-4"} ${
              error
                ? "border-rose-400 focus:border-rose-500"
                : "border-[#dfd7cb] focus:border-orange-500"
            } ${className}`}
            {...props}
          />
          {rightSlot && <div className="absolute right-2">{rightSlot}</div>}
        </div>
        {error ? (
          <p className="text-xs text-rose-600">{error}</p>
        ) : hint ? (
          <p className="text-xs text-slate-500">{hint}</p>
        ) : null}
      </div>
    );
  }
);
Input.displayName = "Input";
