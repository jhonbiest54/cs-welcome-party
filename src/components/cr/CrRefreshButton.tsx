"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

export function CrRefreshButton() {
  const router = useRouter();
  const [spinning, setSpinning] = useState(false);

  return (
    <button
      type="button"
      disabled={spinning}
      onClick={() => {
        setSpinning(true);
        router.refresh();
        setTimeout(() => setSpinning(false), 650);
      }}
      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#dfd7cb] hover:border-orange-400 bg-white px-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer disabled:opacity-60"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${spinning ? "animate-spin" : ""}`} />
      {spinning ? "Refreshing..." : "Refresh"}
    </button>
  );
}
