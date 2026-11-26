"use client";

import * as React from "react";
import {
  AnimatePresence,
  m,
  type Variants,
} from "framer-motion";
import { Plus, Search, X, type LucideIcon } from "lucide-react";

/* ============================================================================
   1. Motion Presets & Utilities (LazyMotion `m` compatible)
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

export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = React.useState<T>(value);

  React.useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through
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

export function useTiltSpotlight<T extends HTMLElement = HTMLDivElement>(
  options: { maxTiltDeg?: number; disabled?: boolean } = {}
) {
  const { maxTiltDeg = 6, disabled = false } = options;
  const ref = React.useRef<T | null>(null);
  const reduced = useReducedMotionFlag();

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent<T>) => {
      const el = ref.current;
      if (!el || disabled || e.pointerType !== "mouse") return;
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
    <m.div
      initial={{ opacity: 0, y: yOffset, filter: `blur(${blur}px)` }}
      {...(inView
        ? {
            whileInView: { opacity: 1, y: 0, filter: "blur(0px)" },
            viewport: { once: true, amount: 0.05 },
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
    </m.div>
  );
}

export interface BlurRevealTextProps {
  text: string;
  highlightWord?: string;
  highlightClassName?: string;
  className?: string;
  delay?: number;
  stagger?: number;
  as?: "h1" | "h2" | "h3" | "p" | "span" | "div";
}

export function BlurRevealText({
  text,
  highlightWord,
  highlightClassName = "text-orange-600",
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
    <Tag className={cn("inline-flex flex-wrap gap-x-[0.26em]", className)}>
      {words.map((word, index) => {
        const isHighlighted =
          highlightWord &&
          word.toLowerCase().includes(highlightWord.toLowerCase());
        return (
          <m.span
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
            className={cn("inline-block", isHighlighted && highlightClassName)}
          >
            {word}
          </m.span>
        );
      })}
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
    transition: { staggerChildren: 0.08 },
  },
};

const GROUP_PRESETS: Record<
  AnimatedGroupPreset,
  { container: Variants; item: Variants }
> = {
  fade: {
    container: GROUP_CONTAINER_VARIANTS,
    item: { hidden: { opacity: 0 }, visible: { opacity: 1 } },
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
    <m.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.05 }}
      variants={containerVariants}
      className={cn(className)}
    >
      {React.Children.map(children, (child, index) => (
        <m.div key={index} variants={itemVariants}>
          {child}
        </m.div>
      ))}
    </m.div>
  );
}

export interface LetterRevealProps {
  text: string;
  className?: string;
  maxTotalMs?: number;
}

export function LetterReveal({
  text,
  className,
  maxTotalMs = 900,
}: LetterRevealProps) {
  const wordMode = text.length > 260;
  const tokens = React.useMemo(
    () => (wordMode ? text.split(/(\s+)/) : Array.from(text)),
    [text, wordMode]
  );
  const stepMs = Math.min(18, maxTotalMs / Math.max(tokens.length, 1));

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
   4. Interactive Feature Components (BlobSelect, TiltSpotlightCard, Search, FAQ)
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

export function AnimatedSearch({
  value,
  onChange,
  placeholders = [
    "Search registrations by name, mobile, or Reg ID...",
    "Try typing AWKUM-CS-2026-...",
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
        "relative flex items-center w-full min-h-[48px] rounded-xl border border-border bg-card px-3.5 py-2.5 transition-all duration-200 overflow-hidden",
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
        <span
          ref={mirrorRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute left-0 top-0 whitespace-pre text-base font-normal"
        />

        {!value && (
          <div className="pointer-events-none absolute inset-0 flex items-center overflow-hidden">
            <AnimatePresence mode="wait">
              <m.span
                key={activePhrase}
                initial={{ opacity: 0, y: 4, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
                transition={{ duration: 0.28, ease: MOTION.easeOut }}
                className="truncate text-sm text-muted-foreground"
              >
                {activePhrase}
              </m.span>
            </AnimatePresence>
          </div>
        )}

        {focused && !composing && (
          <m.span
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
          className="idea-native-input w-full bg-transparent text-base text-foreground outline-none"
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
          className="ml-2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      ) : (
        <kbd className="ml-2 hidden sm:inline-flex h-6 items-center rounded border border-border px-1.5 font-mono-code text-[11px] text-muted-foreground">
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
  fullWidth?: boolean;
}

export function BlobSelect<T extends string = string>({
  options,
  value,
  onChange,
  layoutId = "awkum-blob-pill",
  className,
  fullWidth = false,
}: BlobSelectProps<T>) {
  return (
    <div
      role="tablist"
      className={cn(
        fullWidth
          ? "grid grid-cols-2 gap-1.5 w-full rounded-2xl border border-[#e6dfd5] bg-[#f4efe8] p-1.5"
          : "inline-flex flex-wrap items-center gap-1 rounded-full border border-[#e6dfd5] bg-[#f4efe8] p-1",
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
              "relative min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors duration-200 select-none cursor-pointer",
              fullWidth ? "rounded-xl" : "rounded-full",
              active
                ? "text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            {active && (
              <m.span
                layoutId={layoutId}
                transition={MOTION.springBlob}
                className={cn(
                  "absolute inset-0 bg-orange-600 shadow-sm shadow-orange-600/25",
                  fullWidth ? "rounded-xl" : "rounded-full"
                )}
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

export function TiltSpotlightCard({
  maxTiltDeg = 4,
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
        "tool-card rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-sm",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface FaqEntry {
  id: string | number;
  question: string;
  answer: string;
}

export function SmoothFaqAccordion({
  items,
  className,
}: {
  items: FaqEntry[];
  className?: string;
}) {
  const [openId, setOpenId] = React.useState<string | number | null>(
    items[0]?.id ?? null
  );

  return (
    <div className={cn("grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4", className)}>
      {items.map((item) => {
        const isOpen = openId === item.id;
        return (
          <div
            key={item.id}
            className={cn(
              "rounded-2xl border transition-all duration-300 self-start shadow-xs",
              isOpen
                ? "border-orange-400/70 bg-white shadow-md shadow-orange-500/5"
                : "border-[#e7dfd4] bg-white/90 hover:border-orange-300/70"
            )}
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenId(isOpen ? null : item.id)}
              className="flex w-full min-h-[56px] items-center justify-between gap-4 px-5 py-4 text-left text-sm sm:text-base font-semibold text-slate-900 transition-colors hover:text-orange-700 cursor-pointer"
            >
              <span>{item.question}</span>
              <Plus
                className="h-4 w-4 shrink-0 text-orange-600"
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
                transition: "grid-template-rows 380ms var(--st-ease-out-expo)",
              }}
            >
              <div className="overflow-hidden">
                <div className="px-5 pb-4 pt-3 border-t border-[#efe9e0] text-xs sm:text-sm leading-relaxed text-slate-600">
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
        "group relative col-span-1 flex flex-col justify-start overflow-hidden rounded-3xl",
        "bg-white border border-[#e7dfd4] transform-gpu transition-all duration-300 hover:border-orange-400/60 hover:shadow-lg",
        className
      )}
    >
      <div className="pointer-events-none absolute -right-8 -bottom-8 opacity-[0.04] group-hover:opacity-[0.08] transition-opacity duration-300">
        <Icon className="h-44 w-44 text-orange-600" strokeWidth={1} />
      </div>
      <div className="z-10 flex transform-gpu flex-col gap-1.5 p-6">
        <Icon className="h-9 w-9 origin-left transform-gpu text-orange-600 transition-all duration-300 ease-in-out group-hover:scale-95" />
        <h3 className="mt-2 text-lg font-bold text-slate-900">{name}</h3>
        <p className="max-w-lg text-sm text-slate-600 leading-relaxed">{description}</p>
        {(href || onClick) && (
          <div className="mt-3">
            {href ? (
              <a
                href={href}
                className="animated-underline text-xs font-semibold text-orange-600"
              >
                {cta} →
              </a>
            ) : (
              <button
                type="button"
                onClick={onClick}
                className="animated-underline text-xs font-semibold text-orange-600 cursor-pointer"
              >
                {cta} →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
