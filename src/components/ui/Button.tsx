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
    "bg-[#ea580c] text-[#ffffff] hover:bg-[#f97316] active:bg-[#c2410c] shadow-sm shadow-orange-600/20",
  secondary:
    "border border-[#dfd7cb] bg-[#ffffff] text-[#1e293b] hover:border-[#fb923c] hover:bg-[#fff7ed]",
  ghost:
    "text-[#475569] hover:text-[#0f172a] hover:bg-[#f2ece3]",
  danger:
    "border border-[#fda4af] bg-[#fff1f2] text-[#be123c] hover:bg-[#ffe4e6]",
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
