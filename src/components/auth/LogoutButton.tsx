"use client";

import { useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function LogoutButton({
  redirectTo = "/login",
  label = "Sign Out",
  iconOnly = false,
  className = "",
}: {
  redirectTo?: string;
  label?: string;
  iconOnly?: boolean;
  className?: string;
}) {
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { Accept: "application/json" },
        cache: "no-store",
      }).catch(() => undefined);
    } finally {
      window.location.replace(redirectTo);
    }
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={signingOut}
      aria-label={label}
      className={`cursor-pointer disabled:opacity-60 ${className}`}
    >
      {signingOut ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
      ) : (
        <LogOut className="h-4 w-4 shrink-0" />
      )}
      {!iconOnly && <span>{signingOut ? "Signing out..." : label}</span>}
    </button>
  );
}
