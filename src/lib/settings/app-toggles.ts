import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const CR_APPS_ACTION = "CR_APPLICATIONS_SETTING";

/**
 * Checks whether public CR/GR self-applications on /cr/apply are open.
 * Defaults to false (closed) unless an admin explicitly turns it ON.
 */
export async function getCrApplicationsOpen(): Promise<boolean> {
  const admin = createSupabaseAdminClient();

  // Check if migration 006 column exists on event_settings
  const { data: settingsRow, error: colErr } = await admin
    .from("event_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (
    !colErr &&
    settingsRow &&
    "cr_applications_open" in settingsRow &&
    typeof (settingsRow as { cr_applications_open?: unknown })
      .cr_applications_open === "boolean"
  ) {
    return Boolean(
      (settingsRow as { cr_applications_open: boolean }).cr_applications_open
    );
  }

  // Zero-downtime fallback backed by audit_log
  const { data: latest } = await admin
    .from("audit_log")
    .select("meta")
    .eq("action", CR_APPS_ACTION)
    .order("at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const meta = latest?.meta as { open?: unknown } | null;
  return typeof meta?.open === "boolean" ? meta.open : false;
}

export async function setCrApplicationsOpen(
  open: boolean,
  staffId: string
): Promise<void> {
  const admin = createSupabaseAdminClient();

  // Try native column update if migration 006 has been applied (safe no-op if not)
  const { data: settingsRow } = await admin
    .from("event_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (settingsRow && "cr_applications_open" in settingsRow) {
    await admin
      .from("event_settings")
      .update({ cr_applications_open: open })
      .eq("id", 1);
  }

  await admin.from("audit_log").insert({
    staff_id: staffId,
    action: CR_APPS_ACTION,
    meta: { open },
  });
}
