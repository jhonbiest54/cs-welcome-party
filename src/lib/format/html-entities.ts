const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
};

/**
 * Decodes numeric hex (`&#x2014;`), decimal (`&#8212;`), and common named
 * HTML entities cleanly into readable UTF-8 text without executing HTML.
 */
export function decodeHtmlEntitiesClean(raw: string): string {
  if (!raw || !raw.includes("&")) return raw.trim();

  const decoded = raw
    .replace(/&#x([0-9a-fA-F]+);/gi, (full, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return full;
      try {
        return String.fromCodePoint(code);
      } catch {
        return full;
      }
    })
    .replace(/&#([0-9]+);/g, (full, dec: string) => {
      const code = Number.parseInt(dec, 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return full;
      try {
        return String.fromCodePoint(code);
      } catch {
        return full;
      }
    })
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => {
      return NAMED_ENTITIES[name.toLowerCase()] ?? full;
    });

  return decoded.replace(/\s+/g, " ").trim();
}
