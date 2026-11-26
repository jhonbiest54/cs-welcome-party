"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button, useToast } from "@/components/ui";

export function StaleCardsBanner({ staleCount }: { staleCount: number }) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [running, setRunning] = useState(false);

  if (staleCount <= 0) return null;

  async function handleRegenerate() {
    setRunning(true);
    try {
      const res = await fetch("/api/admin/regenerate-cards", {
        method: "POST",
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; regeneratedCount?: number; remainingStaleCount?: number; error?: string }
        | null;

      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Failed to regenerate pass cards.", "error");
        return;
      }

      pushToast(
        `Regenerated ${json.regeneratedCount ?? 0} pass cards. ${json.remainingStaleCount ?? 0} remaining.`,
        "success"
      );
      router.refresh();
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="rounded-2xl border border-orange-300 bg-orange-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <p className="text-sm font-bold text-orange-950">
          {staleCount} Approved Pass Card{staleCount === 1 ? "" : "s"} Outdated
        </p>
        <p className="text-xs text-orange-800">
          Event date/venue changed since these passes were rendered. Regenerate
          in batches of 10.
        </p>
      </div>
      <Button
        type="button"
        variant="primary"
        size="md"
        loading={running}
        onClick={handleRegenerate}
      >
        <RefreshCw className="h-4 w-4" />
        Regenerate Batch (10)
      </Button>
    </div>
  );
}
