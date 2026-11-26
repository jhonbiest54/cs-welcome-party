# Promptly Portable UI, Animation & Frontend Kit

Drop-in package containing Promptly's warm Scandinavian Nordic theme tokens (light + dark), motion curves, CSS hover/spotlight utilities, animation primitives, and reusable frontend React components & hooks. Built to copy straight into **any** React, Vite, or Next.js + Tailwind project with zero internal repo dependencies.

## 1. Files Included

- `promptly-theme.css` — Light & Dark CSS custom properties (`--background`, `--foreground`, `--card`, `--accent`, `--st-*`, `--proof-*`), signature easing curves (`cubic-bezier(0.23, 1, 0.32, 1)`), keyframes (`letter-blur-in`, `idea-caret`, `stack-line`, `shimmer-text`, `fade-up`), interactive card classes (`.card-interactive`, `.tool-card`, `.idea-card`, `.advisor`, `.animated-underline`), and `prefers-reduced-motion` guards.
- `promptly-ui-kit.tsx` — Standalone `"use client"` TypeScript React module containing all motion primitives, interactive UI components, and frontend helpers.

## 2. Quick Installation in Another Website

### Step 1: Install the 2 peer dependencies
```bash
npm install framer-motion lucide-react
```

### Step 2: Copy the two files & import the CSS once
Copy `promptly-theme.css` and `promptly-ui-kit.tsx` into your new project (e.g. `src/styles/` and `src/components/`), then import the CSS in your root layout or entry file:

```tsx
// Next.js App Router (app/layout.tsx) or Vite (src/main.tsx)
import "./promptly-theme.css";
```

### Step 3: Map Tailwind semantic colors (if not already mapped)
In your `tailwind.config.ts`, include the HSL CSS variables under `theme.extend.colors`:

```ts
colors: {
  border: "hsl(var(--border))",
  input: "hsl(var(--input))",
  ring: "hsl(var(--ring))",
  background: "hsl(var(--background))",
  foreground: "hsl(var(--foreground))",
  primary: {
    DEFAULT: "hsl(var(--primary))",
    foreground: "hsl(var(--primary-foreground))",
  },
  secondary: {
    DEFAULT: "hsl(var(--secondary))",
    foreground: "hsl(var(--secondary-foreground))",
  },
  muted: {
    DEFAULT: "hsl(var(--muted))",
    foreground: "hsl(var(--muted-foreground))",
  },
  accent: {
    DEFAULT: "hsl(var(--accent))",
    foreground: "hsl(var(--accent-foreground))",
  },
  card: {
    DEFAULT: "hsl(var(--card))",
    foreground: "hsl(var(--card-foreground))",
  },
}
```

## 3. Everything Exported from `promptly-ui-kit.tsx`

| Category | Export | Purpose |
| :--- | :--- | :--- |
| **Motion Config** | `MOTION` | Exact `easeOut` (`[0.23, 1, 0.32, 1]`), `easeLink`, `springSnappy`, `springSoft`, `springBlob`, and `durations` |
| **Animations** | `BlurReveal`, `BlurRevealText` | Blur + vertical lift entrance for sections, hero headlines, and subtitles |
| **Animations** | `AnimatedGroup` | Staggered container with 10 presets (`fade`, `slide`, `scale`, `blur`, `blur-slide`, `zoom`, `flip`, `bounce`, `rotate`, `swing`) |
| **Animations** | `AnimatedLetters`, `LetterReveal` | Per-letter blur reveal (Framer Motion for heroes, GPU CSS-keyframe budget-capped for FAQ/answers) |
| **Interactive UI** | `AnimatedSearch` | Mirror-measured spring caret, cycling blurred placeholders, `/` shortcut, `Esc` clear, pending top progress bar |
| **Interactive UI** | `BlobSelect` | Elastic spring pill switcher (`layoutId` + subtle `scaleX` squish) |
| **Interactive UI** | `TiltSpotlightCard` | 3D perspective tilt + cursor-tracking radial spotlight card |
| **Interactive UI** | `SocialProofPill` | Stacked avatars that fan out on hover + cubic ease-out number counter |
| **Interactive UI** | `SmoothFaqAccordion` | Zero-jank CSS `grid-template-rows` expansion + springy Plus rotation + `LetterReveal` |
| **Interactive UI** | `TestimonialsColumn`, `TestimonialsGrid` | Infinite linear vertical marquee columns with top/bottom mask fade |
| **Layout UI** | `BentoGrid`, `BentoCard`, `FeatureAccordion` | Bento feature grid with icon choreography & split image-synced accordion showcase |
| **Frontend Hooks** | `useTiltSpotlight`, `useIsMobile`, `useDebouncedValue`, `useReducedMotionFlag`, `copyToClipboard`, `cn` | SSR-safe UI utility hooks for responsiveness, debouncing, clipboard, pointer glow, and accessibility |

## 4. Quick Example Usage

```tsx
import { useState } from "react";
import {
  BlurReveal,
  BlurRevealText,
  AnimatedSearch,
  BlobSelect,
  TiltSpotlightCard,
  SmoothFaqAccordion,
  useDebouncedValue,
} from "./promptly-ui-kit";

export function ExampleSection() {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 200);
  const [tab, setTab] = useState("all");

  return (
    <section className="mx-auto max-w-4xl space-y-8 py-16 px-6">
      <BlurRevealText
        as="h1"
        text="Build interfaces that feel effortless"
        className="text-4xl font-semibold tracking-tight"
      />

      <BlurReveal delay={0.12}>
        <AnimatedSearch value={query} onChange={setQuery} />
      </BlurReveal>

      <BlobSelect
        value={tab}
        onChange={setTab}
        options={[
          { value: "all", label: "All" },
          { value: "ui", label: "Components" },
          { value: "motion", label: "Animations" },
        ]}
      />

      <TiltSpotlightCard>
        <p className="text-sm text-muted-foreground">
          Active filter: <strong>{tab}</strong> · Debounced query: {debouncedQuery || "none"}
        </p>
      </TiltSpotlightCard>

      <SmoothFaqAccordion
        items={[
          {
            id: 1,
            question: "Does this support Dark Mode & Reduced Motion?",
            answer:
              "Yes. Toggle the .dark class on html/body for dark tokens, and prefers-reduced-motion disables animations automatically.",
          },
        ]}
      />
    </section>
  );
}
```
