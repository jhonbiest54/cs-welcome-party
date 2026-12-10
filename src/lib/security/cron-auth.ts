import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";

/**
 * Constant-time Bearer verification for scheduled CRON endpoints.
 */
export function isAuthorizedCronRequest(request: NextRequest): boolean {
  const { CRON_SECRET } = getServerEnv();
  if (!CRON_SECRET || CRON_SECRET.length < 16) {
    return false;
  }
  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${CRON_SECRET}`;
  const a = Buffer.from(authHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
