// design-check-ignore-file
"use client";

import * as React from "react";
import {
  AnimatePresence,
  motion,
  type Transition,
  type Variants,
} from "framer-motion";
import { Plus, Search, X, type LucideIcon } from "lucide-react";

/* ============================================================================
   1. Motion Presets & Utilities (Zero external utils required)
   ============================================================================ */

export const MOTION = {
  durations: {
    micro: 0.14,
    base: 0.32,
    panel: 0.5,
    exit: 0.16,
  },
  easeOut: [0.23, 1, 0.32, 1] as const,
  easeLink: [0.16, 1, 0.3, 1] as const,
  springSnappy: { type: "spring" as const, stiffness: 500, damping: 38 },
  springSoft: { type: "spring" as const, stiffness: 400, damping: 32 },
  springBlob: { type: "spring" as const, stiffness: 420, damping: 34 },
  blurReveal: {
    blur: 8,
    y: 8,
    staggerMin: 40,
    staggerMax: 70,
  },
} as const;

type ClassDictionary = Record<string, boolean | null | undefined>;
export type ClassInput =
  | string
  | number
  | boolean
  | null
  | undefined
  | ClassDictionary
  | ClassInput[];

/** Lightweight className joiner so no clsx/tailwind-merge install is mandatory. */
export function cn(...inputs: ClassInput[]): string {
  const classes: string[] = [];
  const push = (val: ClassInput) => {
    if (!val && val !== 0) return;
    if (typeof val === "string" || typeof val === "number") {
      const trimmed = String(val).trim();
      if (trimmed) classes.push(trimmed);
      return;
    }
    if (Array.isArray(val)) {
      val.forEach(push);
      return;
    }
    if (typeof val === "object") {
      for (const [key, enabled] of Object.entries(val)) {
        if (enabled) classes.push(key);
      }
    }
  };
  inputs.forEach(push);
  return classes.join(" ");
}

/* ============================================================================
   2. Portable Frontend Hooks & Helpers
   ============================================================================ */

/** SSR-safe hook to detect user's `prefers-reduced-motion` OS preference. */
export function useReducedMotionFlag(): boolean {
  const [reduced, setReduced] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  return reduced;
}

/** SSR-safe responsive viewport breakpoint hook. */
export function useIsMobile(breakpoint = 768): boolean {
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [breakpoint]);

  return isMobile;
}

/** Debounce rapidly changing input values (search boxes, filters, etc.). */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = React.useState<T>(value);

  React.useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}

/** Copy text with Clipboard API + legacy textarea fallback for restricted contexts. */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea fallback
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Interactive pointer spotlight (`--mx`, `--my`) and optional 3D tilt (`--rx`, `--ry`)
 * hook. Pair with `.idea-card` or `.tool-card` from `promptly-theme.css`.
 */
export function useTiltSpotlight<T extends HTMLElement = HTMLDivElement>(
  options: { maxTiltDeg?: number; disabled?: boolean } = {}
) {
  const { maxTiltDeg = 6, disabled = false } = options;
  const ref = React.useRef<T | null>(null);
  const reduced = useReducedMotionFlag();

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent<T>) => {
      const el = ref.current;
      if (!el || disabled) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);

      if (!reduced && maxTiltDeg > 0) {
        const ry = ((px - 0.5) * 2 * maxTiltDeg).toFixed(2);
        const rx = (((0.5 - py) * 2) * maxTiltDeg).toFixed(2);
        el.style.setProperty("--rx", `${rx}deg`);
        el.style.setProperty("--ry", `${ry}deg`);
      }
    },
    [disabled, maxTiltDeg, reduced]
  );

  const onPointerLeave = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  }, []);

  return {
    ref,
    handlers: {
      onPointerMove,
      onPointerLeave,
    },
  };
}

/* ============================================================================
   3. Blur & Stagger Animation Primitives
   ============================================================================ */

export interface BlurRevealProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  duration?: number;
  yOffset?: number;
  blur?: number;
  inView?: boolean;
}

export function BlurReveal({
  children,
  className,
  delay = 0,
  duration = 0.55,
  yOffset = MOTION.blurReveal.y,
  blur = MOTION.blurReveal.blur,
  inView = false,
}: BlurRevealProps) {
  const reduced = useReducedMotionFlag();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: yOffset, filter: `blur(${blur}px)` }}
      {...(inView
        ? {
            whileInView: { opacity: 1, y: 0, filter: "blur(0px)" },
            viewport: { once: true, amount: 0.2 },
          }
        : {
            animate: { opacity: 1, y: 0, filter: "blur(0px)" },
          })}
      transition={{
        duration,
        delay,
        ease: MOTION.easeOut,
      }}
      className={cn(className)}
    >
      {children}
    </motion.div>
  );
}

export interface BlurRevealTextProps {
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
  as?: "h1" | "h2" | "h3" | "p" | "span" | "div";
}

export function BlurRevealText({
  text,
  className,
  delay = 0,
  stagger = 0.045,
  as: Tag = "p",
}: BlurRevealTextProps) {
  const reduced = useReducedMotionFlag();
  const words = React.useMemo(() => text.split(" "), [text]);

  if (reduced) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <Tag className={cn("inline-flex flex-wrap gap-x-[0.28em]", className)}>
      {words.map((word, index) => (
        <motion.span
          key={`${word}-${index}`}
          initial={{
            opacity: 0,
            y: MOTION.blurReveal.y,
            filter: `blur(${MOTION.blurReveal.blur}px)`,
          }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{
            duration: 0.5,
            delay: delay + index * stagger,
            ease: MOTION.easeOut,
          }}
          className="inline-block"
        >
          {word}
        </motion.span>
      ))}
    </Tag>
  );
}

export type AnimatedGroupPreset =
  | "fade"
  | "slide"
  | "scale"
  | "blur"
  | "blur-slide"
  | "zoom"
  | "flip"
  | "bounce"
  | "rotate"
  | "swing";

const GROUP_CONTAINER_VARIANTS: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
    },
  },
};

const GROUP_PRESETS: Record<
  AnimatedGroupPreset,
  { container: Variants; item: Variants }
> = {
  fade: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0 },
      visible: { opacity: 1 },
    },
  },
  slide: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, y: 20 },
      visible: {
        opacity: 1,
        y: 0,
        transition: { duration: 0.45, ease: MOTION.easeOut },
      },
    },
  },
  scale: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, scale: 0.88 },
      visible: {
        opacity: 1,
        scale: 1,
        transition: { duration: 0.4, ease: MOTION.easeOut },
      },
    },
  },
  blur: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, filter: "blur(6px)" },
      visible: {
        opacity: 1,
        filter: "blur(0px)",
        transition: { duration: 0.45, ease: MOTION.easeOut },
      },
    },
  },
  "blur-slide": {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, filter: "blur(6px)", y: 18 },
      visible: {
        opacity: 1,
        filter: "blur(0px)",
        y: 0,
        transition: { duration: 0.5, ease: MOTION.easeOut },
      },
    },
  },
  zoom: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, scale: 0.5 },
      visible: {
        opacity: 1,
        scale: 1,
        transition: { type: "spring", stiffness: 300, damping: 20 },
      },
    },
  },
  flip: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, rotateX: -90 },
      visible: {
        opacity: 1,
        rotateX: 0,
        transition: { type: "spring", stiffness: 300, damping: 20 },
      },
    },
  },
  bounce: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, y: -40 },
      visible: {
        opacity: 1,
        y: 0,
        transition: { type: "spring", stiffness: 400, damping: 14 },
      },
    },
  },
  rotate: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, rotate: -180 },
      visible: {
        opacity: 1,
        rotate: 0,
        transition: { type: "spring", stiffness: 200, damping: 15 },
      },
    },
  },
  swing: {
    container: GROUP_CONTAINER_VARIANTS,
    item: {
      hidden: { opacity: 0, rotate: -10 },
      visible: {
        opacity: 1,
        rotate: 0,
        transition: { type: "spring", stiffness: 300, damping: 8 },
      },
    },
  },
};

export interface AnimatedGroupProps {
  children: React.ReactNode;
  className?: string;
  preset?: AnimatedGroupPreset;
  variants?: { container?: Variants; item?: Variants };
}

export function AnimatedGroup({
  children,
  className,
  preset = "blur-slide",
  variants,
}: AnimatedGroupProps) {
  const selected = GROUP_PRESETS[preset];
  const containerVariants = variants?.container ?? selected.container;
  const itemVariants = variants?.item ?? selected.item;

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={containerVariants}
      className={cn(className)}
    >
      {React.Children.map(children, (child, index) => (
        <motion.div key={index} variants={itemVariants}>
          {child}
        </motion.div>
      ))}
    </motion.div>
  );
}

export interface AnimatedLettersProps {
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
}

export function AnimatedLetters({
  text,
  className,
  delay = 0,
  stagger = 0.024,
}: AnimatedLettersProps) {
  const reduced = useReducedMotionFlag();
  if (reduced) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={cn("inline-flex flex-wrap", className)}>
      {Array.from(text).map((char, index) => (
        <motion.span
          key={`${char}-${index}`}
          initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{
            duration: 0.42,
            delay: delay + index * stagger,
            ease: MOTION.easeOut,
          }}
          className="inline-block whitespace-pre"
        >
          {char}
        </motion.span>
      ))}
    </span>
  );
}

export interface LetterRevealProps {
  text: string;
  className?: string;
  maxTotalMs?: number;
}

/**
 * Ultra-fast CSS-keyframe blur reveal (used inside accordions & dynamic answers).
 * Switches automatically from per-character to per-word above 320 characters.
 */
export function LetterReveal({
  text,
  className,
  maxTotalMs = 1100,
}: LetterRevealProps) {
  const wordMode = text.length > 320;
  const tokens = React.useMemo(
    () => (wordMode ? text.split(/(\s+)/) : Array.from(text)),
    [text, wordMode]
  );
  const stepMs = Math.min(22, maxTotalMs / Math.max(tokens.length, 1));

  return (
    <span className={cn("inline", className)}>
      {tokens.map((token, idx) => {
        if (/^\s+$/.test(token)) {
          return <React.Fragment key={idx}>{token}</React.Fragment>;
        }
        return (
          <span
            key={idx}
            className={wordMode ? "letter-reveal-word" : "letter-reveal-item"}
            style={
              {
                "--reveal-delay": `${Math.round(idx * stepMs)}ms`,
              } as React.CSSProperties
            }
          >
            {token}
          </span>
        );
      })}
    </span>
  );
}

/* ============================================================================
   4. Interactive Feature Components
   ============================================================================ */

export interface AnimatedSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholders?: string[];
  placeholder?: string;
  pending?: boolean;
  onSubmit?: (value: string) => void;
  shortcutKey?: string;
  className?: string;
  ariaLabel?: string;
}

/**
 * Promptly signature search bar:
 * - Custom mirror-measured spring caret
 * - Cycling character-blur placeholder prompts
 * - `/` keyboard shortcut to focus, `Esc` to clear/blur
 * - Top pending shimmer bar when fetching/filtering
 */
export function AnimatedSearch({
  value,
  onChange,
  placeholders = [
    "Search components, ideas, or prompts...",
    "Try typing dark mode card or hero animation...",
    "Press / anywhere to jump here...",
  ],
  placeholder,
  pending = false,
  onSubmit,
  shortcutKey = "/",
  className,
  ariaLabel = "Search",
}: AnimatedSearchProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const mirrorRef = React.useRef<HTMLSpanElement | null>(null);
  const [focused, setFocused] = React.useState(false);
  const [composing, setComposing] = React.useState(false);
  const [caretX, setCaretX] = React.useState(0);
  const [phraseIndex, setPhraseIndex] = React.useState(0);

  const activePhrases = placeholder ? [placeholder] : placeholders;
  const activePhrase = activePhrases[phraseIndex % activePhrases.length] ?? "";

  React.useEffect(() => {
    if (placeholder || activePhrases.length <= 1 || focused || value) return;
    const id = window.setInterval(() => {
      setPhraseIndex((prev) => (prev + 1) % activePhrases.length);
    }, 3600);
    return () => window.clearInterval(id);
  }, [placeholder, activePhrases.length, focused, value]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== shortcutKey) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (isEditable) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutKey]);

  React.useLayoutEffect(() => {
    const mirror = mirrorRef.current;
    const input = inputRef.current;
    if (!mirror || !input) return;
    const selStart = input.selectionStart ?? value.length;
    mirror.textContent = value.slice(0, selStart);
    setCaretX(mirror.getBoundingClientRect().width);
  }, [value, focused]);

  return (
    <div
      className={cn(
        "relative flex items-center w-full rounded-xl border border-border bg-card px-3.5 py-2.5 transition-all duration-200 overflow-hidden",
        focused && "idea-search-focused",
        className
      )}
    >
      {pending && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-transparent"
        >
          <div
            className="h-full w-1/3 bg-accent"
            style={{ animation: "stack-line 1.1s linear infinite" }}
          />
        </div>
      )}

      <Search className="h-4 w-4 shrink-0 text-muted-foreground mr-2.5" />

      <div className="relative flex-1 min-w-0 flex items-center">
        {/* Hidden text width mirror for spring caret */}
        <span
          ref={mirrorRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute left-0 top-0 whitespace-pre text-sm font-normal"
        />

        {/* Animated placeholder */}
        {!value && (
          <div className="pointer-events-none absolute inset-0 flex items-center overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.span
                key={activePhrase}
                initial={{ opacity: 0, y: 4, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
                transition={{ duration: 0.28, ease: MOTION.easeOut }}
                className="truncate text-sm text-muted-foreground"
              >
                {activePhrase}
              </motion.span>
            </AnimatePresence>
          </div>
        )}

        {/* Spring custom caret */}
        {focused && !composing && (
          <motion.span
            aria-hidden="true"
            animate={{ x: caretX }}
            transition={MOTION.springSnappy}
            className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-4 w-[1.5px] rounded-full bg-accent"
            style={{ animation: "idea-caret 1s steps(1) infinite" }}
          />
        )}

        <input
          ref={inputRef}
          type="text"
          value={value}
          aria-label={ariaLabel}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (value) onChange("");
              else inputRef.current?.blur();
            } else if (e.key === "Enter" && onSubmit) {
              onSubmit(value);
            }
          }}
          className="idea-native-input w-full bg-transparent text-sm text-foreground outline-none"
        />
      </div>

      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          aria-label="Clear search"
          className="ml-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : (
        <kbd className="ml-2 hidden sm:inline-flex h-5 items-center rounded border border-border px-1.5 font-mono text-[10px] text-muted-foreground">
          {shortcutKey}
        </kbd>
      )}
    </div>
  );
}

export interface BlobOption<T extends string = string> {
  value: T;
  label: string;
}

export interface BlobSelectProps<T extends string = string> {
  options: BlobOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  className?: string;
}

/**
 * Elastic morphing pill switcher powered by Framer Motion `layoutId` spring.
 */
export function BlobSelect<T extends string = string>({
  options,
  value,
  onChange,
  layoutId = "promptly-blob-pill",
  className,
}: BlobSelectProps<T>) {
  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-full border border-border/70 bg-muted/60 p-1",
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "relative rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 select-none",
              active
                ? "text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={MOTION.springBlob}
                animate={{ scaleX: [1, 1.08, 1] }}
                className="absolute inset-0 rounded-full bg-primary shadow-sm"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface TiltSpotlightCardProps
  extends React.HTMLAttributes<HTMLDivElement> {
  maxTiltDeg?: number;
  children: React.ReactNode;
}

/**
 * Tactile 3D tilt + pointer radial spotlight card.
 */
export function TiltSpotlightCard({
  maxTiltDeg = 5,
  className,
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}: TiltSpotlightCardProps) {
  const { ref, handlers } = useTiltSpotlight<HTMLDivElement>({ maxTiltDeg });

  return (
    <div
      ref={ref}
      onPointerMove={(e) => {
        handlers.onPointerMove(e);
        onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        handlers.onPointerLeave();
        onPointerLeave?.(e);
      }}
      className={cn(
        "tool-card rounded-2xl border border-border/70 bg-card p-6",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface SocialProofAvatar {
  name: string;
  src?: string;
}

export interface SocialProofPillProps {
  avatars: SocialProofAvatar[];
  count: number;
  suffix?: string;
  delayMs?: number;
  durationMs?: number;
  className?: string;
}

/**
 * Animated social proof pill with stacked avatar fan-out and cubic ease-out counter.
 */
export function SocialProofPill({
  avatars,
  count,
  suffix = "builders shipping faster",
  delayMs = 400,
  durationMs = 900,
  className,
}: SocialProofPillProps) {
  const [displayCount, setDisplayCount] = React.useState(0);
  const reduced = useReducedMotionFlag();

  React.useEffect(() => {
    if (reduced) {
      setDisplayCount(count);
      return;
    }

    let rafId = 0;
    let startTime = 0;

    const timer = window.setTimeout(() => {
      const tick = (now: number) => {
        if (!startTime) startTime = now;
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        setDisplayCount(Math.round(eased * count));
        if (progress < 1) {
          rafId = window.requestAnimationFrame(tick);
        }
      };
      rafId = window.requestAnimationFrame(tick);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [count, delayMs, durationMs, reduced]);

  return (
    <div className={cn("social-proof-pill", className)}>
      <div className="social-proof-avatars">
        {avatars.map((avatar, i) => (
          <ProofPortrait key={`${avatar.name}-${i}`} avatar={avatar} />
        ))}
      </div>
      <span className="text-xs leading-none" style={{ color: "var(--proof-text)" }}>
        <strong
          className="font-semibold tabular-nums"
          style={{ color: "var(--proof-count)" }}
        >
          {displayCount.toLocaleString()}+
        </strong>{" "}
        {suffix}
      </span>
    </div>
  );
}

function ProofPortrait({ avatar }: { avatar: SocialProofAvatar }) {
  const [failed, setFailed] = React.useState(false);
  const initials = avatar.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <span
      className="inline-flex h-6 w-6 items-center justify-center overflow-hidden rounded-full text-[10px] font-medium bg-muted text-foreground ring-2"
      style={{ "--tw-ring-color": "var(--proof-avatar-ring)" } as React.CSSProperties}
      title={avatar.name}
    >
      {avatar.src && !failed ? (
        <img
          src={avatar.src}
          alt={avatar.name}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initials
      )}
    </span>
  );
}

export interface FaqEntry {
  id: string | number;
  question: string;
  answer: string;
}

export interface SmoothFaqAccordionProps {
  items: FaqEntry[];
  className?: string;
}

/**
 * Smooth grid-template-rows FAQ accordion with spring Plus->Cross rotation and LetterReveal.
 */
export function SmoothFaqAccordion({
  items,
  className,
}: SmoothFaqAccordionProps) {
  const [openId, setOpenId] = React.useState<string | number | null>(
    items[0]?.id ?? null
  );

  return (
    <div className={cn("divide-y divide-border/60 border-y border-border/60", className)}>
      {items.map((item) => {
        const isOpen = openId === item.id;
        return (
          <div key={item.id} className="py-1">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenId(isOpen ? null : item.id)}
              className="flex w-full items-center justify-between gap-4 py-4 text-left text-sm sm:text-base font-medium text-foreground transition-colors hover:text-foreground/80"
            >
              <span>{item.question}</span>
              <Plus
                className="h-4 w-4 shrink-0 text-muted-foreground"
                style={{
                  transform: isOpen ? "rotate(45deg)" : "rotate(0deg)",
                  transition: "transform 400ms cubic-bezier(0.34, 1.56, 0.64, 1)",
                }}
              />
            </button>

            <div
              style={{
                display: "grid",
                gridTemplateRows: isOpen ? "1fr" : "0fr",
                transition: "grid-template-rows 400ms var(--st-ease-out-expo)",
              }}
            >
              <div className="overflow-hidden">
                <div className="pb-4 text-sm leading-relaxed text-muted-foreground">
                  {isOpen ? <LetterReveal text={item.answer} /> : item.answer}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface TestimonialItem {
  text: string;
  name: string;
  role: string;
  image?: string;
}

export interface TestimonialsColumnProps {
  testimonials: TestimonialItem[];
  duration?: number;
  className?: string;
}

/** Vertical infinite linear marquee column for testimonials. */
export function TestimonialsColumn({
  testimonials,
  duration = 18,
  className,
}: TestimonialsColumnProps) {
  const reduced = useReducedMotionFlag();

  return (
    <div className={cn("overflow-hidden", className)}>
      <motion.div
        animate={reduced ? undefined : { translateY: "-50%" }}
        transition={
          reduced
            ? undefined
            : {
                duration,
                repeat: Infinity,
                ease: "linear",
                repeatType: "loop",
              }
        }
        className="flex flex-col gap-5 pb-5"
      >
        {[0, 1].map((loopIndex) => (
          <React.Fragment key={loopIndex}>
            {testimonials.map((item, idx) => (
              <div
                key={`${loopIndex}-${idx}`}
                className="card-elevated rounded-2xl p-6 max-w-xs w-full"
              >
                <p className="text-sm leading-relaxed text-foreground/90">
                  “{item.text}”
                </p>
                <div className="mt-4 flex items-center gap-3">
                  {item.image && (
                    <img
                      src={item.image}
                      alt={item.name}
                      className="h-9 w-9 rounded-full object-cover border border-border"
                    />
                  )}
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-foreground">
                      {item.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {item.role}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </React.Fragment>
        ))}
      </motion.div>
    </div>
  );
}

export function TestimonialsGrid({
  testimonials,
  className,
}: {
  testimonials: TestimonialItem[];
  className?: string;
}) {
  const firstCol = testimonials.slice(0, Math.ceil(testimonials.length / 3));
  const secondCol = testimonials.slice(
    Math.ceil(testimonials.length / 3),
    Math.ceil((testimonials.length * 2) / 3)
  );
  const thirdCol = testimonials.slice(Math.ceil((testimonials.length * 2) / 3));

  return (
    <div
      className={cn(
        "flex justify-center gap-6 overflow-hidden max-h-[680px] [mask-image:linear-gradient(to_bottom,transparent,black_18%,black_82%,transparent)]",
        className
      )}
    >
      <TestimonialsColumn testimonials={firstCol} duration={16} />
      <TestimonialsColumn
        testimonials={secondCol.length ? secondCol : firstCol}
        duration={21}
        className="hidden md:block"
      />
      <TestimonialsColumn
        testimonials={thirdCol.length ? thirdCol : firstCol}
        duration={18}
        className="hidden lg:block"
      />
    </div>
  );
}

/* ============================================================================
   5. Bento Grid & Synchronized Feature Accordion
   ============================================================================ */

export function BentoGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid w-full auto-rows-[13rem] grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3",
        className
      )}
    >
      {children}
    </div>
  );
}

export interface BentoCardProps {
  name: string;
  description: string;
  Icon: LucideIcon;
  href?: string;
  cta?: string;
  className?: string;
  onClick?: () => void;
}

export function BentoCard({
  name,
  description,
  Icon,
  href,
  cta = "Explore",
  className,
  onClick,
}: BentoCardProps) {
  return (
    <div
      className={cn(
        "group relative col-span-1 flex flex-col justify-start overflow-hidden rounded-xl",
        "bg-card border border-border/50 transform-gpu transition-all duration-300 hover:border-border hover:shadow-lg",
        className
      )}
    >
      <div className="pointer-events-none absolute -right-8 -bottom-8 opacity-[0.03] group-hover:opacity-[0.06] transition-opacity duration-300">
        <Icon className="h-48 w-48 text-primary" strokeWidth={1} />
      </div>
      <div className="z-10 flex transform-gpu flex-col gap-1 p-6 transition-transform duration-300 group-hover:translate-y-1.5">
        <Icon className="h-10 w-10 origin-left transform-gpu text-muted-foreground transition-all duration-300 ease-in-out group-hover:scale-90 group-hover:text-primary" />
        <h3 className="mt-2 text-lg font-semibold text-foreground">{name}</h3>
        <p className="max-w-lg text-sm text-muted-foreground">{description}</p>
        {(href || onClick) && (
          <div className="mt-3 opacity-0 translate-y-3 transition-all duration-300 group-hover:opacity-100 group-hover:translate-y-0">
            {href ? (
              <a
                href={href}
                className="animated-underline text-xs font-medium text-primary"
              >
                {cta}
              </a>
            ) : (
              <button
                type="button"
                onClick={onClick}
                className="animated-underline text-xs font-medium text-primary"
              >
                {cta}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="pointer-events-none absolute inset-0 transform-gpu transition-all duration-300 group-hover:bg-muted/10" />
    </div>
  );
}

export interface FeatureShowcaseItem {
  id: string | number;
  title: string;
  description: string;
  image: string;
}

export function FeatureAccordion({
  features,
  title,
  description,
  className,
}: {
  features: FeatureShowcaseItem[];
  title?: string;
  description?: string;
  className?: string;
}) {
  const [activeId, setActiveId] = React.useState<string | number>(
    features[0]?.id ?? ""
  );
  const activeFeature =
    features.find((item) => item.id === activeId) ?? features[0];

  return (
    <section className={cn("py-20 lg:py-28", className)}>
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        {(title || description) && (
          <div className="mb-14 text-center">
            {title && (
              <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                {title}
              </h2>
            )}
            {description && (
              <p className="mx-auto mt-3 max-w-2xl text-base text-muted-foreground sm:text-lg">
                {description}
              </p>
            )}
          </div>
        )}

        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div className="divide-y divide-border/50 border-y border-border/50">
            {features.map((tab) => {
              const isOpen = tab.id === activeId;
              return (
                <div key={tab.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setActiveId(tab.id)}
                    className="flex w-full items-center justify-between py-5 text-left"
                  >
                    <span className="text-base font-medium text-foreground">
                      {tab.title}
                    </span>
                    <Plus
                      className="h-4 w-4 text-muted-foreground"
                      style={{
                        transform: isOpen ? "rotate(45deg)" : "rotate(0deg)",
                        transition:
                          "transform 350ms cubic-bezier(0.34, 1.56, 0.64, 1)",
                      }}
                    />
                  </button>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateRows: isOpen ? "1fr" : "0fr",
                      transition:
                        "grid-template-rows 400ms var(--st-ease-out-expo)",
                    }}
                  >
                    <div className="overflow-hidden">
                      <p className="pb-4 text-sm leading-relaxed text-muted-foreground">
                        {tab.description}
                      </p>
                      <div className="mb-4 lg:hidden">
                        <img
                          src={tab.image}
                          alt={tab.title}
                          className="aspect-video w-full rounded-lg border border-border/30 object-cover"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {activeFeature && (
            <div className="hidden lg:block">
              <AnimatePresence mode="wait">
                <motion.img
                  key={activeFeature.id}
                  src={activeFeature.image}
                  alt={activeFeature.title}
                  initial={{ opacity: 0, y: 6, filter: "blur(6px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
                  transition={{ duration: 0.3, ease: MOTION.easeOut }}
                  className="aspect-video w-full rounded-xl border border-border/40 object-cover shadow-sm"
                />
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
