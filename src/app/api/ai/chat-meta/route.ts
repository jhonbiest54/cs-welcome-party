import { NextResponse } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { getAiBotNudgesEnabled } from "@/lib/admin/ai-chat-archive";
import { buildAiContextForUser } from "@/lib/ai/context";
import { enforceAiRateLimit } from "@/lib/ai/rate-limit";

export const dynamic = "force-dynamic";

export interface BotNudgeItem {
  label: string;
  prompt: string;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j]!;
    arr[j] = tmp!;
  }
  return arr;
}

export async function GET() {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr", "admin", "super_admin"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const rl = await enforceAiRateLimit("chat", session.userId);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many AI requests. Please wait a moment." },
      { status: 429 }
    );
  }

  const firstName = session.profile.full_name.trim().split(/\s+/)[0] || "there";
  const snapshot = await buildAiContextForUser(session.profile);

  const mood: "happy" | "friendly" | "concerned" =
    snapshot.scope === "cr_gr"
      ? snapshot.summary.remainingDuePkr > 0 || snapshot.staff.ownFeeStatus === "due"
        ? "concerned"
        : snapshot.summary.totalStudents >= 10
          ? "happy"
          : "friendly"
      : snapshot.overall.pendingTransfersCount > 0
        ? "concerned"
        : snapshot.overall.approvedRegistrations > 0
          ? "happy"
          : "friendly";

  const nudgesEnabled = await getAiBotNudgesEnabled();
  if (!nudgesEnabled) {
    return NextResponse.json(
      { ok: true, nudgesEnabled: false, firstName, mood, nudgeQuotes: [] },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const nudges: BotNudgeItem[] = [];
  const pktHour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Karachi",
      hour: "numeric",
      hour12: false,
    }).format(new Date())
  );
  const timeWord =
    pktHour >= 5 && pktHour < 12
      ? "morning"
      : pktHour >= 12 && pktHour < 17
        ? "afternoon"
        : pktHour >= 17 && pktHour < 21
          ? "evening"
          : "tonight";

  if (snapshot.scope === "cr_gr") {
    const classTag = `${snapshot.staff.program} Sem ${snapshot.staff.semester}`;
    nudges.push({
      label: `Hi ${firstName}, how's your ${timeWord}? Ledger summary?`,
      prompt: "Summarize my class collection, approved amount, and remaining due.",
    });
    if (snapshot.summary.remainingDuePkr > 0) {
      nudges.push({
        label: `Hey ${firstName}, ${snapshot.summary.remainingDuePkr.toLocaleString()} PKR due — pay on time?`,
        prompt: `How do I submit my remaining ${snapshot.summary.remainingDuePkr.toLocaleString()} PKR settlement?`,
      });
      nudges.push({
        label: `${firstName}, need EasyPaisa or Bank details?`,
        prompt: "What are the active EasyPaisa and Bank account numbers for transfer?",
      });
    }
    if (snapshot.summary.pendingUnpaidCount > 0) {
      nudges.push({
        label: `${firstName}, ${snapshot.summary.pendingUnpaidCount} pending student(s) — view list?`,
        prompt: "Show my students who still have pending or unpaid dues.",
      });
    }
    if (snapshot.staff.ownFeeStatus === "due") {
      nudges.push({
        label: `Hi ${firstName}, your own fee is due — pay on time!`,
        prompt: "How do I submit my own CR/GR fee?",
      });
    }
    nudges.push({
      label: `${firstName}: ${snapshot.summary.totalStudents} in ${classTag} · Quick stats?`,
      prompt: "Give me a quick update on my section registrations and payments.",
    });
    nudges.push({
      label: `Need help registering students, ${firstName}?`,
      prompt: "How do I register a new student in my class step by step?",
    });
    nudges.push({
      label: snapshot.event.crPassesEnabled
        ? `Hi ${firstName}! Passes open — check passes?`
        : `${firstName}, check pass release updates?`,
      prompt: "What is the current status of the Passes tab and my class approvals?",
    });
  } else {
    nudges.push({
      label: `Hi ${firstName}, Cash vs Online report ${timeWord}?`,
      prompt: "Give me a full Cash vs Online/EasyPaisa financial and settlement breakdown.",
    });
    if (snapshot.overall.pendingTransfersCount > 0) {
      nudges.push({
        label: `${firstName}, ${snapshot.overall.pendingTransfersCount} settlements waiting review`,
        prompt: "List the settlements waiting longest for verification.",
      });
    }
    if (snapshot.overall.pendingRegistrations > 0) {
      nudges.push({
        label: `Hey ${firstName}, ${snapshot.overall.pendingRegistrations} pending approvals — summary?`,
        prompt: "Summarize today's collections and pending approvals.",
      });
    }
    if (snapshot.overall.cashOutstandingPkr > 0) {
      nudges.push({
        label: `${firstName}, ${snapshot.overall.cashOutstandingPkr.toLocaleString()} PKR due · Top CRs?`,
        prompt: "Which CRs/GRs have the highest pending dues right now?",
      });
    }
    nudges.push({
      label: `Hi ${firstName}, draft a registration campaign?`,
      prompt: "Draft a short, urgent student registration campaign announcement.",
    });
    nudges.push({
      label: `${firstName}, spot delayed CR/GR handovers?`,
      prompt: "Which CRs or GRs have delayed settlements or slip warnings?",
    });
  }

  return NextResponse.json(
    {
      ok: true,
      nudgesEnabled: true,
      firstName,
      mood,
      nudgeQuotes: shuffleArray(nudges),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
