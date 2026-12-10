import "server-only";

export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp: string | null
): Promise<{ ok: boolean; error?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return {
        ok: false,
        error: "Human verification is temporarily unavailable.",
      };
    }
    // Allow local development when Turnstile keys are not configured yet
    return { ok: true };
  }

  if (!token || token.trim().length < 10) {
    return {
      ok: false,
      error: "Please complete the human verification challenge.",
    };
  }

  try {
    const body = new URLSearchParams();
    body.set("secret", secret);
    body.set("response", token);
    if (remoteIp) {
      body.set("remoteip", remoteIp.split(",")[0]?.trim() || "");
    }

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        cache: "no-store",
      }
    );

    if (!res.ok) {
      return { ok: false, error: "Unable to verify security check." };
    }

    const data = (await res.json()) as { success?: boolean };
    if (!data.success) {
      return {
        ok: false,
        error: "Security verification expired. Please try again.",
      };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: "Network error verifying security check." };
  }
}
