import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    "bg-orange-600 text-white hover:bg-orange-500 active:bg-orange-700 shadow-sm shadow-orange-600/20",
  secondary:
    "border border-[#dfd7cb] bg-white text-slate-800 hover:border-orange-400 hover:bg-orange-50/40",
  ghost:
    "text-slate-600 hover:text-slate-900 hover:bg-[#f2ece3]",
  danger:
    "border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100",
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: "min-h-[44px] px-3.5 py-2 text-xs sm:text-sm rounded-xl",
  md: "min-h-[48px] px-5 py-2.5 text-sm sm:text-base rounded-xl",
  lg: "min-h-[52px] px-6 py-3 text-base rounded-2xl",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "primary",
      size = "md",
      loading = false,
      disabled,
      className = "",
      children,
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={`inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition-all duration-150 active:scale-[0.97] disabled:opacity-55 disabled:pointer-events-none cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...props}
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";
