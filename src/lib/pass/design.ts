import { z } from "zod";

export const PASS_DESIGN_ACTION = "PASS_DESIGN_CONFIG";

export const passThemePresetSchema = z.enum([
  "vip_gold",
  "royal_orange",
  "emerald_vip",
  "ivory_gold",
  "white_royal_gold",
  "ivory_crimson_gold",
  "white_emerald_gold",
  "white_sapphire_gold",
  "white_lavender_gold",
  "sapphire_platinum",
  "crimson_velvet",
  "awkum_cs_heritage",
  "cyber_aurora",
  "awkum_vip_emerald_gold",
]);

export type PassThemePreset = z.infer<typeof passThemePresetSchema>;

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color like #fbbf24")
  .nullable()
  .optional();

export const passDesignConfigSchema = z.object({
  themePreset: passThemePresetSchema.default("vip_gold"),
  customBgPrimary: hexColorSchema.default(null),
  customBgSecondary: hexColorSchema.default(null),
  customAccent: hexColorSchema.default(null),
  showCrestLogo: z.boolean().default(true),
  useVipFrameStyle: z.boolean().default(false),
  semesterColorMode: z.boolean().default(false),
  badgeText: z.string().trim().min(2).max(32).default("VIP ENTRY PASS"),
  batchLabel: z.string().trim().max(48).default("SESSION 2026 · AWKUM CS"),
  gateLabel: z.string().trim().max(48).default("THE GLASSHOUSE MARDAN"),
  footerNote: z
    .string()
    .trim()
    .min(4)
    .max(64)
    .default("OFFICIAL CS DEPT PASS · NON-TRANSFERABLE"),
  backgroundImagePath: z
    .string()
    .trim()
    .max(200)
    .regex(/^pass-assets\/[a-zA-Z0-9._-]+$/)
    .nullable()
    .optional()
    .default(null),
  backgroundOpacity: z.coerce.number().min(0.03).max(0.35).default(0.12),
  backgroundOffsetX: z.coerce.number().min(-400).max(400).default(0),
  backgroundOffsetY: z.coerce.number().min(-500).max(500).default(0),
  backgroundScale: z.coerce.number().min(0.4).max(2.5).default(1),
  signatureImagePath: z
    .string()
    .trim()
    .max(200)
    .regex(/^pass-assets\/[a-zA-Z0-9._-]+$/)
    .nullable()
    .optional()
    .default(null),
  signatureLabel: z.string().trim().max(40).default("AUTHORIZED SIGNATURE"),
  signatureRemoveWhiteBg: z.boolean().default(true),
  updatedAt: z.string().optional(),
});

export type PassDesignConfig = z.infer<typeof passDesignConfigSchema>;

export const DEFAULT_PASS_DESIGN: PassDesignConfig = {
  themePreset: "vip_gold",
  customBgPrimary: null,
  customBgSecondary: null,
  customAccent: null,
  showCrestLogo: true,
  useVipFrameStyle: false,
  semesterColorMode: false,
  badgeText: "VIP ENTRY PASS",
  batchLabel: "SESSION 2026 · AWKUM CS",
  gateLabel: "THE GLASSHOUSE MARDAN",
  footerNote: "OFFICIAL CS DEPT PASS · NON-TRANSFERABLE",
  backgroundImagePath: null,
  backgroundOpacity: 0.12,
  backgroundOffsetX: 0,
  backgroundOffsetY: 0,
  backgroundScale: 1,
  signatureImagePath: null,
  signatureLabel: "AUTHORIZED SIGNATURE",
  signatureRemoveWhiteBg: true,
};

export interface PassThemePalette {
  id: PassThemePreset;
  name: string;
  description: string;
  isLight: boolean;
  bgStart: string;
  bgMid: string;
  bgEnd: string;
  accent: string;
  accentStrong: string;
  accentSoft: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  panelBg: string;
  panelBorder: string;
}

export const PASS_THEME_PALETTES: Record<PassThemePreset, PassThemePalette> = {
  vip_gold: {
    id: "vip_gold",
    name: "VIP Gold & Obsidian",
    description: "Deep midnight slate with brushed champagne gold borders",
    isLight: false,
    bgStart: "#0b1120",
    bgMid: "#111827",
    bgEnd: "#05070e",
    accent: "#fbbf24",
    accentStrong: "#d97706",
    accentSoft: "#fef3c7",
    textPrimary: "#ffffff",
    textSecondary: "#e2e8f0",
    textMuted: "#94a3b8",
    panelBg: "rgba(15, 23, 42, 0.86)",
    panelBorder: "rgba(251, 191, 36, 0.35)",
  },
  royal_orange: {
    id: "royal_orange",
    name: "Royal Orange & Midnight",
    description: "Signature AWKUM CS orange glow on deep navy",
    isLight: false,
    bgStart: "#0f172a",
    bgMid: "#111827",
    bgEnd: "#050814",
    accent: "#f97316",
    accentStrong: "#ea580c",
    accentSoft: "#fed7aa",
    textPrimary: "#ffffff",
    textSecondary: "#e2e8f0",
    textMuted: "#94a3b8",
    panelBg: "rgba(15, 23, 42, 0.86)",
    panelBorder: "rgba(249, 115, 22, 0.35)",
  },
  emerald_vip: {
    id: "emerald_vip",
    name: "Emerald & Gold Gala",
    description: "Rich emerald velvet gradient with warm gold trim",
    isLight: false,
    bgStart: "#041f1a",
    bgMid: "#062e26",
    bgEnd: "#02120f",
    accent: "#34d399",
    accentStrong: "#fbbf24",
    accentSoft: "#d1fae5",
    textPrimary: "#ffffff",
    textSecondary: "#d1fae5",
    textMuted: "#6ee7b7",
    panelBg: "rgba(4, 31, 26, 0.86)",
    panelBorder: "rgba(52, 211, 153, 0.38)",
  },
  ivory_gold: {
    id: "ivory_gold",
    name: "Ivory & Champagne",
    description: "Warm luxury ivory card with bronze-gold foil accents",
    isLight: true,
    bgStart: "#fcfaf6",
    bgMid: "#f5efe6",
    bgEnd: "#ebe1d1",
    accent: "#b45309",
    accentStrong: "#92400e",
    accentSoft: "#78350f",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    panelBg: "rgba(255, 255, 255, 0.88)",
    panelBorder: "rgba(180, 83, 9, 0.28)",
  },
  white_royal_gold: {
    id: "white_royal_gold",
    name: "White & Royal Gold Print",
    description: "Crisp pure white card with royal gold foil — ideal for printing",
    isLight: true,
    bgStart: "#ffffff",
    bgMid: "#f8fafc",
    bgEnd: "#f1f5f9",
    accent: "#c59b27",
    accentStrong: "#926c0a",
    accentSoft: "#78350f",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    panelBg: "rgba(255, 255, 255, 0.92)",
    panelBorder: "rgba(197, 155, 39, 0.45)",
  },
  ivory_crimson_gold: {
    id: "ivory_crimson_gold",
    name: "Pearl White & Crimson Gold",
    description: "Warm pearl-white print theme with AWKUM crimson & gold trim",
    isLight: true,
    bgStart: "#fffdf9",
    bgMid: "#faf6ee",
    bgEnd: "#f3ebdc",
    accent: "#b8860b",
    accentStrong: "#991b1b",
    accentSoft: "#7f1d1d",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    panelBg: "rgba(255, 255, 255, 0.9)",
    panelBorder: "rgba(153, 27, 27, 0.35)",
  },
  white_emerald_gold: {
    id: "white_emerald_gold",
    name: "White & Emerald Gold",
    description: "Clean white print pass with AWKUM emerald & gold foil",
    isLight: true,
    bgStart: "#ffffff",
    bgMid: "#f4fbf8",
    bgEnd: "#e8f5ef",
    accent: "#c59b27",
    accentStrong: "#065f46",
    accentSoft: "#064e3b",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    panelBg: "rgba(255, 255, 255, 0.94)",
    panelBorder: "rgba(6, 95, 70, 0.35)",
  },
  white_sapphire_gold: {
    id: "white_sapphire_gold",
    name: "Porcelain White & Sapphire",
    description: "Crisp white print card with royal sapphire & champagne gold",
    isLight: true,
    bgStart: "#ffffff",
    bgMid: "#f5f8ff",
    bgEnd: "#eaf1fe",
    accent: "#c59b27",
    accentStrong: "#1d4ed8",
    accentSoft: "#1e3a8a",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    panelBg: "rgba(255, 255, 255, 0.94)",
    panelBorder: "rgba(29, 78, 216, 0.3)",
  },
  white_lavender_gold: {
    id: "white_lavender_gold",
    name: "Pearl White & Royal Plum",
    description: "Soft white print theme with royal violet & gold trim",
    isLight: true,
    bgStart: "#ffffff",
    bgMid: "#faf7ff",
    bgEnd: "#f2ebfe",
    accent: "#c59b27",
    accentStrong: "#6d28d9",
    accentSoft: "#4c1d95",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    panelBg: "rgba(255, 255, 255, 0.94)",
    panelBorder: "rgba(109, 40, 217, 0.3)",
  },
  sapphire_platinum: {
    id: "sapphire_platinum",
    name: "Sapphire & Platinum",
    description: "Deep sapphire midnight with crisp platinum-sky foil trim",
    isLight: false,
    bgStart: "#08142e",
    bgMid: "#0d1f47",
    bgEnd: "#040b1c",
    accent: "#38bdf8",
    accentStrong: "#0284c7",
    accentSoft: "#e0f2fe",
    textPrimary: "#ffffff",
    textSecondary: "#e0f2fe",
    textMuted: "#7dd3fc",
    panelBg: "rgba(8, 20, 46, 0.86)",
    panelBorder: "rgba(56, 189, 248, 0.36)",
  },
  crimson_velvet: {
    id: "crimson_velvet",
    name: "Crimson Velvet & Gold",
    description: "Royal burgundy velvet with warm champagne gold accents",
    isLight: false,
    bgStart: "#260913",
    bgMid: "#360d1c",
    bgEnd: "#140409",
    accent: "#f59e0b",
    accentStrong: "#d97706",
    accentSoft: "#fde68a",
    textPrimary: "#ffffff",
    textSecondary: "#fce7f3",
    textMuted: "#f9a8d4",
    panelBg: "rgba(38, 9, 19, 0.86)",
    panelBorder: "rgba(245, 158, 11, 0.36)",
  },
  awkum_cs_heritage: {
    id: "awkum_cs_heritage",
    name: "AWKUM CS Heritage",
    description: "Official AWKUM green & maroon crest tones with CS crispness",
    isLight: false,
    bgStart: "#062417",
    bgMid: "#0c3523",
    bgEnd: "#240912",
    accent: "#4ade80",
    accentStrong: "#991b1b",
    accentSoft: "#dcfce7",
    textPrimary: "#ffffff",
    textSecondary: "#ecfdf5",
    textMuted: "#86efac",
    panelBg: "rgba(6, 36, 23, 0.86)",
    panelBorder: "rgba(74, 222, 128, 0.38)",
  },
  cyber_aurora: {
    id: "cyber_aurora",
    name: "Cyber Aurora & Violet",
    description: "Deep indigo-obsidian tech gala with luminous violet foil",
    isLight: false,
    bgStart: "#0d0b21",
    bgMid: "#171238",
    bgEnd: "#070514",
    accent: "#a78bfa",
    accentStrong: "#7c3aed",
    accentSoft: "#ede9fe",
    textPrimary: "#ffffff",
    textSecondary: "#ede9fe",
    textMuted: "#c4b5fd",
    panelBg: "rgba(13, 11, 33, 0.86)",
    panelBorder: "rgba(167, 139, 250, 0.38)",
  },
  awkum_vip_emerald_gold: {
    id: "awkum_vip_emerald_gold",
    name: "AWKUM VIP Emerald & Gold",
    description: "Rich emerald spotlight, crimson glow & brushed champagne gold",
    isLight: false,
    bgStart: "#0A2620",
    bgMid: "#134237",
    bgEnd: "#051310",
    accent: "#D4AF37",
    accentStrong: "#AA7F1B",
    accentSoft: "#F3E2A9",
    textPrimary: "#ffffff",
    textSecondary: "#E2E8F0",
    textMuted: "#94A3B8",
    panelBg: "rgba(8, 28, 23, 0.72)",
    panelBorder: "rgba(212, 175, 55, 0.55)",
  },
};

export function resolvePassPalette(config: PassDesignConfig): PassThemePalette {
  const base = PASS_THEME_PALETTES[config.themePreset] ?? PASS_THEME_PALETTES.vip_gold;
  return {
    ...base,
    bgStart: config.customBgPrimary || base.bgStart,
    bgEnd: config.customBgSecondary || base.bgEnd,
    accent: config.customAccent || base.accent,
    accentStrong: config.customAccent || base.accentStrong,
  };
}

export const SEMESTER_PASS_ACCENTS: Record<
  number,
  { accent: string; accentStrong: string; accentSoft: string; panelBorder: string }
> = {
  1: {
    accent: "#B45309",
    accentStrong: "#78350F",
    accentSoft: "#F59E0B",
    panelBorder: "rgba(180, 83, 9, 0.5)",
  },
  3: {
    accent: "#1D4ED8",
    accentStrong: "#1E40AF",
    accentSoft: "#60A5FA",
    panelBorder: "rgba(29, 78, 216, 0.48)",
  },
  5: {
    accent: "#172554",
    accentStrong: "#0F172A",
    accentSoft: "#3B82F6",
    panelBorder: "rgba(23, 37, 84, 0.52)",
  },
  7: {
    accent: "#B91C1C",
    accentStrong: "#7F1D1D",
    accentSoft: "#F87171",
    panelBorder: "rgba(185, 28, 28, 0.48)",
  },
};

export function resolvePassPaletteForSemester(
  config: PassDesignConfig,
  semester?: number
): PassThemePalette {
  const resolved = resolvePassPalette(config);
  if (!config.semesterColorMode || !semester) return resolved;
  const semOverride = SEMESTER_PASS_ACCENTS[semester];
  if (!semOverride) return resolved;
  return {
    ...resolved,
    accent: semOverride.accent,
    accentStrong: semOverride.accentStrong,
    accentSoft: semOverride.accentSoft,
    panelBorder: semOverride.panelBorder,
  };
}
