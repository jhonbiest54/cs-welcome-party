import type { Metadata } from "next";
import { StatusPortal } from "@/components/status/StatusPortal";

export const metadata: Metadata = {
  title: "Check Pass Status | AWKUM CS Party 2026",
  description:
    "Check your AWKUM CS Welcome & Farewell Party 2026 registration, payment verification status, or download your verified entry pass.",
};

export default async function StatusPage({
  searchParams,
}: {
  searchParams: Promise<{ regId?: string }>;
}) {
  const params = await searchParams;
  const initialRegId =
    typeof params.regId === "string" ? params.regId.trim() : "";

  return <StatusPortal initialRegId={initialRegId} />;
}
