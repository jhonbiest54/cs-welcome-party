import "server-only";
import crypto from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const AUDIT_PASSES_DOWNLOAD_STATE = "PASSES_DOWNLOAD_STATE";
export const AUDIT_PASSES_DOWNLOAD_BATCH = "PASSES_DOWNLOAD_BATCH";

export interface DownloadedPassState {
  downloadedSet: Set<string>;
  lastUpdatedAt: string | null;
  lastUpdatedBy: string | null;
}

export async function getDownloadedPassIdsState(): Promise<DownloadedPassState> {
  const admin = createSupabaseAdminClient();
  const { data: latest } = await admin
    .from("audit_log")
    .select("at, meta")
    .eq("action", AUDIT_PASSES_DOWNLOAD_STATE)
    .order("at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const meta = (latest?.meta as Record<string, unknown> | null) ?? null;
  const rawIds = Array.isArray(meta?.downloadedIds) ? meta.downloadedIds : [];
  const downloadedSet = new Set(
    rawIds.filter((id): id is string => typeof id === "string" && id.length > 0)
  );
  const lastUpdatedBy =
    typeof meta?.byName === "string" && meta.byName.trim()
      ? meta.byName.trim()
      : null;

  return {
    downloadedSet,
    lastUpdatedAt: latest?.at ?? null,
    lastUpdatedBy,
  };
}

export async function saveDownloadedPassIdsState(params: {
  downloadedIds: Iterable<string>;
  staffId: string;
  adminName: string;
}): Promise<{ downloadedIds: string[]; updatedAt: string }> {
  const admin = createSupabaseAdminClient();
  const uniqueIds = Array.from(new Set(params.downloadedIds)).filter(Boolean);
  const nowIso = new Date().toISOString();

  await admin.from("audit_log").insert({
    staff_id: params.staffId,
    action: AUDIT_PASSES_DOWNLOAD_STATE,
    meta: {
      downloadedIds: uniqueIds,
      count: uniqueIds.length,
      byName: params.adminName,
      at: nowIso,
    },
  });

  return { downloadedIds: uniqueIds, updatedAt: nowIso };
}

export async function markPassIdsDownloaded(params: {
  idsToAdd: string[];
  staffId: string;
  adminName: string;
}): Promise<{ downloadedIds: string[]; updatedAt: string }> {
  const current = await getDownloadedPassIdsState();
  for (const id of params.idsToAdd) {
    if (id) current.downloadedSet.add(id);
  }
  return saveDownloadedPassIdsState({
    downloadedIds: current.downloadedSet,
    staffId: params.staffId,
    adminName: params.adminName,
  });
}

export async function unmarkPassIdsDownloaded(params: {
  idsToRemove: string[];
  staffId: string;
  adminName: string;
}): Promise<{ downloadedIds: string[]; updatedAt: string }> {
  const current = await getDownloadedPassIdsState();
  for (const id of params.idsToRemove) {
    current.downloadedSet.delete(id);
  }
  return saveDownloadedPassIdsState({
    downloadedIds: current.downloadedSet,
    staffId: params.staffId,
    adminName: params.adminName,
  });
}

export async function createDownloadBatchToken(params: {
  registrationIds: string[];
  staffId: string;
  scope: "all" | "cr_section";
  onlyNew: boolean;
  crId?: string | null;
}): Promise<string | null> {
  if (params.registrationIds.length === 0) return null;
  const admin = createSupabaseAdminClient();
  const batchId = crypto.randomUUID();
  const { error } = await admin.from("audit_log").insert({
    staff_id: params.staffId,
    action: AUDIT_PASSES_DOWNLOAD_BATCH,
    target_id: params.crId ?? null,
    meta: {
      batchId,
      registrationIds: params.registrationIds,
      count: params.registrationIds.length,
      scope: params.scope,
      onlyNew: params.onlyNew,
    },
  });
  return error ? null : batchId;
}

export async function confirmDownloadBatchToken(params: {
  batchId: string;
  staffId: string;
  adminName: string;
}): Promise<{
  ok: boolean;
  addedCount: number;
  downloadedIds: string[];
  updatedAt: string;
}> {
  const admin = createSupabaseAdminClient();
  const { data: recentBatches } = await admin
    .from("audit_log")
    .select("meta")
    .eq("action", AUDIT_PASSES_DOWNLOAD_BATCH)
    .order("at", { ascending: false })
    .limit(40);

  const match = (recentBatches ?? []).find((row) => {
    const meta = (row.meta as Record<string, unknown> | null) ?? null;
    return meta?.batchId === params.batchId;
  });

  if (!match) {
    const current = await getDownloadedPassIdsState();
    return {
      ok: false,
      addedCount: 0,
      downloadedIds: Array.from(current.downloadedSet),
      updatedAt: current.lastUpdatedAt ?? new Date().toISOString(),
    };
  }

  const meta = (match.meta as Record<string, unknown>) ?? {};
  const ids = Array.isArray(meta.registrationIds)
    ? meta.registrationIds.filter(
        (id): id is string => typeof id === "string" && id.length > 0
      )
    : [];

  const saved = await markPassIdsDownloaded({
    idsToAdd: ids,
    staffId: params.staffId,
    adminName: params.adminName,
  });

  return {
    ok: true,
    addedCount: ids.length,
    downloadedIds: saved.downloadedIds,
    updatedAt: saved.updatedAt,
  };
}
