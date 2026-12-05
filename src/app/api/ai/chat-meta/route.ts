import { NextResponse } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { getAiBotNudgesEnabled } from "@/lib/admin/ai-chat-archive";
import { buildAiContextForUser } from "@/lib/ai/context";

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

  const nudgesEnabled = await getAiBotNudgesEnabled();
  if (!nudgesEnabled) {
    return NextResponse.json(
      { ok: true, nudgesEnabled: false, nudgeQuotes: [] },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const snapshot = await buildAiContextForUser(session.profile);
  const nudges: BotNudgeItem[] = [];

  if (snapshot.scope === "cr_gr") {
    const classTag = `${snapshot.staff.program} Sem ${snapshot.staff.semester}`;
    if (snapshot.summary.remainingDuePkr > 0) {
      nudges.push({
        label: `Pay dues on time · ${snapshot.summary.remainingDuePkr.toLocaleString()} PKR due`,
        prompt: `How do I submit my remaining ${snapshot.summary.remainingDuePkr.toLocaleString()} PKR settlement?`,
      });
      nudges.push({
        label: "Need EasyPaisa or Bank details?",
        prompt: "What are the active EasyPaisa and Bank account numbers for transfer?",
      });
    }
    if (snapshot.summary.pendingUnpaidCount > 0) {
      nudges.push({
        label: `${snapshot.summary.pendingUnpaidCount} pending student(s) — view list?`,
        prompt: "Show my students who still have pending or unpaid dues.",
      });
    }
    if (snapshot.staff.ownFeeStatus === "due") {
      nudges.push({
        label: "Your own fee is due — pay on time!",
        prompt: "How do I submit my own CR/GR fee?",
      });
    }
    nudges.push({
      label: `${snapshot.summary.totalStudents} in ${classTag} · Need help?`,
      prompt: "Summarize my class collection, approved amount, and remaining due.",
    });
    nudges.push({
      label: "Need help registering students?",
      prompt: "How do I register a new student in my class step by step?",
    });
    nudges.push({
      label: snapshot.event.crPassesEnabled
        ? "Passes open · Check approved passes?"
        : "Why is Passes tab OFF right now?",
      prompt: "What is the current status of the Passes tab and my class approvals?",
    });
  } else {
    if (snapshot.overall.pendingTransfersCount > 0) {
      nudges.push({
        label: `${snapshot.overall.pendingTransfersCount} settlements waiting review`,
        prompt: "List the settlements waiting longest for verification.",
      });
    }
    if (snapshot.overall.pendingRegistrations > 0) {
      nudges.push({
        label: `${snapshot.overall.pendingRegistrations} pending approvals — summary?`,
        prompt: "Summarize today's collections and pending approvals.",
      });
    }
    if (snapshot.overall.cashOutstandingPkr > 0) {
      nudges.push({
        label: `${snapshot.overall.cashOutstandingPkr.toLocaleString()} PKR cash due · Top CRs?`,
        prompt: "Which CRs/GRs have the highest pending dues right now?",
      });
    }
    nudges.push({
      label: "Draft a student registration campaign?",
      prompt: "Draft a short, urgent student registration campaign announcement.",
    });
  }

  return NextResponse.json(
    {
      ok: true,
      nudgesEnabled: true,
      nudgeQuotes: shuffleArray(nudges),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
