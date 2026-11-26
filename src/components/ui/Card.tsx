import type { HTMLAttributes, ReactNode } from "react";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  accent?: boolean;
  children: ReactNode;
}

export function Card({
  accent = false,
  className = "",
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={`rounded-3xl border bg-white ${
        accent
          ? "border-orange-300 shadow-lg shadow-orange-500/10"
          : "border-[#e7dfd4] shadow-sm"
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
