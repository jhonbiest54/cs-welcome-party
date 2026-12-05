/**
 * Builds a `crStaffId -> latest_request_at (ISO)` map from incoming settlement requests
 * (keeping the newest `created_at` per account).
 */
export function buildLatestRequestMap(
  transfers: ReadonlyArray<{ cr_staff_id: string; created_at: string }>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of transfers) {
    const prev = map.get(t.cr_staff_id);
    if (!prev || Date.parse(t.created_at) > Date.parse(prev)) {
      map.set(t.cr_staff_id, t.created_at);
    }
  }
  return map;
}

/**
 * Pure display comparator: sorts CR/GR cards by `latest_request_at` descending,
 * placing accounts with no requests after accounts that have requests.
 */
export function compareByLatestRequestDesc(
  a: { latestRequestAt?: string | null; fallbackCreatedAt?: string | null; fullName?: string },
  b: { latestRequestAt?: string | null; fallbackCreatedAt?: string | null; fullName?: string }
): number {
  const aReqMs = a.latestRequestAt ? Date.parse(a.latestRequestAt) : Number.NaN;
  const bReqMs = b.latestRequestAt ? Date.parse(b.latestRequestAt) : Number.NaN;
  const aHas = Number.isFinite(aReqMs);
  const bHas = Number.isFinite(bReqMs);

  if (aHas && !bHas) return -1;
  if (!aHas && bHas) return 1;
  if (aHas && bHas && aReqMs !== bReqMs) {
    return bReqMs - aReqMs;
  }

  const aFb = a.fallbackCreatedAt ? Date.parse(a.fallbackCreatedAt) : Number.NaN;
  const bFb = b.fallbackCreatedAt ? Date.parse(b.fallbackCreatedAt) : Number.NaN;
  if (Number.isFinite(aFb) && Number.isFinite(bFb) && aFb !== bFb) {
    return bFb - aFb;
  }

  return (a.fullName ?? "").localeCompare(b.fullName ?? "");
}
