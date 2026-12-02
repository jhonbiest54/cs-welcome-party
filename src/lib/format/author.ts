/**
 * Strips trailing or parenthetical role labels like `(Super Admin)` or `(Admin)`
 * from staff display names so exports, announcements, and cross-role views show
 * clean person names (e.g. `Zaid Ali`, `Dr Aftab Ahmed`).
 */
export function stripRoleFromName(
  raw: string | null | undefined,
  fallback = ""
): string {
  const cleaned = (raw ?? "")
    .replace(/\s*[-·|]?\s*\(?\s*(?:super\s*admin|admin)\s*\)?/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || fallback;
}
