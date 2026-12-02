export const DUE_NOTIFY_COOLDOWN_HOURS = 6;
export const DUE_NOTIFY_COOLDOWN_MS = DUE_NOTIFY_COOLDOWN_HOURS * 60 * 60 * 1000;

/**
 * Formats remaining cooldown time until `cooldownUntilMs` relative to `nowMs`.
 * Returns `null` once the cooldown has expired.
 */
export function formatCooldownRemaining(
  cooldownUntilMs: number | undefined,
  nowMs: number
): string | null {
  if (!cooldownUntilMs || cooldownUntilMs <= nowMs) return null;
  const diffMs = cooldownUntilMs - nowMs;
  const totalMinutes = Math.ceil(diffMs / 60000);
  if (totalMinutes <= 1) return "< 1m";
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours <= 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}
