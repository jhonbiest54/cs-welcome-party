import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";
import { getPassDesignConfig } from "@/lib/pass/design-server";

async function listFolderRecursive(
  bucket: "photos" | "receipts",
  prefix: string
): Promise<Array<{ path: string; createdAt: string | null }>> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
  if (!data) return [];

  const results: Array<{ path: string; createdAt: string | null }> = [];
  for (const item of data) {
    const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
    if (!item.id) {
      const nested = await listFolderRecursive(bucket, fullPath);
      results.push(...nested);
    } else {
      results.push({ path: fullPath, createdAt: item.created_at ?? null });
    }
  }
  return results;
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const [{ data: regs }, { data: staff }, { data: crTransfers }, { data: partyExpenses }, passDesign] =
    await Promise.all([
      admin.from("registrations").select("photo_path, receipt_path"),
      admin.from("staff_profiles").select("photo_path"),
      admin.from("cr_transfers").select("receipt_path, admin_receipt_path"),
      admin.from("party_expenses").select("receipt_path"),
      getPassDesignConfig(),
    ]);

  const referencedPhotos = new Set<string>();
  const referencedReceipts = new Set<string>();

  if (passDesign.backgroundImagePath) referencedPhotos.add(passDesign.backgroundImagePath);
  if (passDesign.signatureImagePath) referencedPhotos.add(passDesign.signatureImagePath);

  for (const r of regs ?? []) {
    if (r.photo_path) referencedPhotos.add(r.photo_path);
    if (r.receipt_path) referencedReceipts.add(r.receipt_path);
  }
  for (const s of staff ?? []) {
    if (s.photo_path) referencedPhotos.add(s.photo_path);
  }
  for (const t of crTransfers ?? []) {
    if (t.receipt_path) referencedReceipts.add(t.receipt_path);
    if (t.admin_receipt_path) referencedReceipts.add(t.admin_receipt_path);
  }
  for (const exp of partyExpenses ?? []) {
    if (exp.receipt_path) referencedReceipts.add(exp.receipt_path);
  }

  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  let deletedPhotos = 0;
  let deletedReceipts = 0;

  const allPhotos = await listFolderRecursive("photos", "");
  const orphanPhotos = allPhotos
    .filter(
      (f) =>
        !referencedPhotos.has(f.path) &&
        f.createdAt &&
        new Date(f.createdAt).getTime() < cutoffMs
    )
    .map((f) => f.path);

  if (orphanPhotos.length > 0) {
    await admin.storage.from("photos").remove(orphanPhotos);
    deletedPhotos = orphanPhotos.length;
  }

  const allReceipts = await listFolderRecursive("receipts", "");
  const orphanReceipts = allReceipts
    .filter(
      (f) =>
        !referencedReceipts.has(f.path) &&
        f.createdAt &&
        new Date(f.createdAt).getTime() < cutoffMs
    )
    .map((f) => f.path);

  if (orphanReceipts.length > 0) {
    await admin.storage.from("receipts").remove(orphanReceipts);
    deletedReceipts = orphanReceipts.length;
  }

  return NextResponse.json({
    ok: true,
    deletedPhotos,
    deletedReceipts,
  });
}
