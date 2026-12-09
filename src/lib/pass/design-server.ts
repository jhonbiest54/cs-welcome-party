import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_PASS_DESIGN,
  PASS_DESIGN_ACTION,
  passDesignConfigSchema,
  type PassDesignConfig,
} from "@/lib/pass/design";

export async function getPassDesignConfig(): Promise<PassDesignConfig> {
  const admin = createSupabaseAdminClient();
  const { data: latest } = await admin
    .from("audit_log")
    .select("meta, at")
    .eq("action", PASS_DESIGN_ACTION)
    .order("at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!latest?.meta) {
    return DEFAULT_PASS_DESIGN;
  }

  const parsed = passDesignConfigSchema.safeParse(latest.meta);
  if (!parsed.success) {
    return DEFAULT_PASS_DESIGN;
  }

  return {
    ...parsed.data,
    updatedAt: latest.at ?? parsed.data.updatedAt,
  };
}

export async function savePassDesignConfig(
  input: PassDesignConfig,
  staffId: string
): Promise<{ config: PassDesignConfig; cardVersion: number }> {
  const admin = createSupabaseAdminClient();
  const validated = passDesignConfigSchema.parse({
    ...input,
    updatedAt: new Date().toISOString(),
  });

  const { data: current } = await admin
    .from("event_settings")
    .select("card_version")
    .eq("id", 1)
    .single();

  const nextVersion = (current?.card_version ?? 1) + 1;

  await admin
    .from("event_settings")
    .update({ card_version: nextVersion })
    .eq("id", 1);

  await admin.from("audit_log").insert({
    staff_id: staffId,
    action: PASS_DESIGN_ACTION,
    meta: validated,
  });

  return { config: validated, cardVersion: nextVersion };
}
