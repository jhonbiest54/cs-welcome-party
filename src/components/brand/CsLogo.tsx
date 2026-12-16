import Image from "next/image";
import csBadgeWebp from "../../../public/images/brand/cs-awkum-badge.webp";

export const CS_LOGO_SRC = csBadgeWebp.src;

export function CsLogo({
  alt = "AWKUM CS Department Logo",
  className = "h-full w-full object-contain select-none",
  priority = false,
}: {
  alt?: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={csBadgeWebp}
      alt={alt}
      width={512}
      height={512}
      unoptimized
      priority={priority}
      className={className}
    />
  );
}

const FRAME_SIZES = {
  xs: "h-7 w-7 rounded-lg p-0.5",
  sm: "h-9 w-9 rounded-xl p-1",
  md: "h-10 w-10 rounded-xl p-1",
  lg: "h-11 w-11 rounded-2xl p-1",
  xl: "h-12 w-12 rounded-2xl p-1",
  hero: "h-16 w-16 rounded-2xl p-1.5",
} as const;

export function CsLogoFrame({
  size = "md",
  variant = "light",
  className = "",
  alt = "AWKUM CS Department Logo",
  priority = false,
}: {
  size?: keyof typeof FRAME_SIZES;
  variant?: "light" | "dark";
  className?: string;
  alt?: string;
  priority?: boolean;
}) {
  const surfaceClass =
    variant === "dark"
      ? "bg-[#0b1220] ring-1 ring-orange-400/55 shadow-xs"
      : "bg-white ring-1 ring-orange-200 shadow-xs";

  return (
    <div
      className={`${FRAME_SIZES[size]} ${surfaceClass} inline-flex items-center justify-center shrink-0 ${className}`.trim()}
    >
      <CsLogo alt={alt} priority={priority} />
    </div>
  );
}
