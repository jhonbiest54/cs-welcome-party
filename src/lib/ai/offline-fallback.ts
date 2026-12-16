import "server-only";
import type {
  AdminAiContextSnapshot,
  CrAiContextSnapshot,
  ScopedAiSnapshot,
} from "@/lib/ai/types";

function formatPkr(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-PK")} PKR`;
}

function buildCrOfflineReply(
  message: string,
  snapshot: CrAiContextSnapshot
): string {
  const lower = message.toLowerCase();
  const isGr = snapshot.staff.role === "gr";
  const classLabel = `${snapshot.staff.program} Sem ${snapshot.staff.semester} Sec ${snapshot.staff.section}`;
  const greeting = isGr
    ? `Here is what you need for your **GR** desk (**${classLabel}**):`
    : `Here is the latest update for your **CR** desk (**${classLabel}**):`;

  const passesNote = snapshot.event.crPassesEnabled
    ? "The **Passes tab** is currently **OPEN** — once a student's payment is approved, you can download their QR pass from the **Passes tab** or the **Check Status** page."
    : "Please note that the **Passes tab is currently OFF by the Admin** and will be opened once **registrations are completed**. Until then, you can check who is approved or pending on the **Check Status** page.";

  const lines: string[] = [greeting, ""];

  if (/\b(pass|passes|qr|download|ticket|card)\b/.test(lower)) {
    lines.push(passesNote);
    lines.push("");
    lines.push("**Recommended Next Steps:**");
    lines.push(
      `- Approved students in your class: **${snapshot.summary.paidVerifiedCount}** of **${snapshot.summary.totalStudents}**`
    );
    lines.push("- Open the **Check Status** page to view individual student approval statuses.");
    if (snapshot.summary.pendingUnpaidCount > 0) {
      lines.push(
        `- You still have **${snapshot.summary.pendingUnpaidCount}** pending student(s) and **${formatPkr(snapshot.summary.remainingDuePkr)}** remaining due.`
      );
    }
    return lines.join("\n");
  }

  if (/\b(easypaisa|jazzcash|bank|iban|account|number|payment number)\b/.test(lower)) {
    const notice = snapshot.onlinePaymentNotice;
    if (notice?.enabled) {
      lines.push(`**${notice.title}:** ${notice.message}`);
      lines.push("");
    }
    const accounts = snapshot.paymentAccounts ?? [];
    if (accounts.length > 0) {
      lines.push("Here are the active **Official Payment Accounts** for your settlement:");
      for (const acc of accounts) {
        const bankExtra = acc.bankName ? ` (${acc.bankName})` : "";
        const ibanExtra = acc.iban ? ` · IBAN: **${acc.iban}**` : "";
        lines.push(
          `- **${acc.label}**${bankExtra}: **${acc.accountNumber}** — Title: **${acc.accountTitle}**${ibanExtra}`
        );
        if (acc.instructions && acc.instructions !== notice?.message) {
          lines.push(`  - Note: ${acc.instructions}`);
        }
      }
    } else {
      lines.push(
        "Active payment account numbers are listed directly inside your **Transfer** tab."
      );
    }
    lines.push("");
    lines.push("**Recommended Next Steps:**");
    lines.push("- Send your collected amount to the account above, save the **Transaction / TRX ID** and **receipt screenshot**, and submit it in the **Transfer** tab.");
    lines.push(
      `- Your remaining due to transfer: **${formatPkr(snapshot.summary.remainingDuePkr)}**.`
    );
    return lines.join("\n");
  }

  if (/\b(announcement|announcements|notice|message|updates)\b/.test(lower)) {
    if (snapshot.latestAnnouncements.length > 0) {
      lines.push("**Latest Portal Announcements:**");
      for (const a of snapshot.latestAnnouncements.slice(0, 3)) {
        lines.push(`- **${a.title}**: ${a.message}`);
      }
    } else {
      lines.push("There are no active announcements right now.");
    }
    if (snapshot.directMessages.length > 0) {
      lines.push("");
      lines.push("**Direct Messages from Admin:**");
      for (const dm of snapshot.directMessages.slice(0, 2)) {
        lines.push(`- **${dm.title}**: ${dm.body}`);
      }
    }
    return lines.join("\n");
  }

  if (/\b(settlement|transfer|cash|trx|receipt|submit|handover)\b/.test(lower)) {
    lines.push("**How to Submit Your Settlement (Transfer Tab):**");
    lines.push("1. Open the **Transfer** tab on your desk.");
    lines.push("2. Select the students included in this batch.");
    lines.push("3. Choose **Online Transfer** (JazzCash / EasyPaisa / Bank with Transaction ID & screenshot) or **Cash Handover**.");
    lines.push("4. Submit for Admin verification.");
    lines.push("");
    lines.push(
      `- **Pending Transfers:** ${formatPkr(snapshot.summary.pendingTransfersPkr)} | **Approved Transfers:** ${formatPkr(snapshot.summary.approvedTransfersPkr)} | **Remaining Due:** ${formatPkr(snapshot.summary.remainingDuePkr)}`
    );
    return lines.join("\n");
  }

  // Default concise CR/GR status + recommendations
  const settledOnlinePkr = snapshot.summary.settledOnlinePkr ?? 0;
  const settledCashPkr = snapshot.summary.settledCashPkr ?? 0;
  const cashPkr = snapshot.summary.cashCollectedPkr ?? snapshot.summary.totalCollectedPkr;
  const ownFeeLabel =
    snapshot.staff.ownFeeStatus === "verified"
      ? "Paid & Verified"
      : snapshot.staff.ownFeeStatus === "pending_verification"
        ? "Pending Verification"
        : `Due (${formatPkr(snapshot.staff.ownFeeAmountPkr ?? snapshot.event.feeAmountPkr)})`;

  lines.push("**Your Live Dashboard Summary**");
  lines.push(`- **Students:** ${snapshot.summary.totalStudents} active (**${snapshot.summary.paidVerifiedCount}** verified, **${snapshot.summary.pendingUnpaidCount}** pending${snapshot.summary.rejectedCount > 0 ? `, **${snapshot.summary.rejectedCount}** rejected` : ""})`);
  lines.push(`- **Total Collected:** ${formatPkr(cashPkr)} · **Settled with Admin:** ${formatPkr(snapshot.summary.approvedTransfersPkr)} (**Cash:** ${formatPkr(settledCashPkr)} · **Online (JazzCash / EP):** ${formatPkr(settledOnlinePkr)})`);
  lines.push(`- **Remaining Balance Due:** ${formatPkr(snapshot.summary.remainingDuePkr)}`);
  lines.push(`- **Your Own Fee:** **${ownFeeLabel}**`);
  lines.push(`- **Passes:** ${snapshot.event.crPassesEnabled ? "OPEN in Passes tab" : "Currently OFF by Admin (opens after registrations complete)"}`);
  if (snapshot.summary.remainingDuePkr > 0) {
    lines.push(`- **Next Step:** Submit **${formatPkr(snapshot.summary.remainingDuePkr)}** in the **Transfer** tab.`);
  } else if (snapshot.unpaidStudents.length > 0) {
    lines.push(`- **Next Step:** Follow up on **${snapshot.unpaidStudents.length}** pending student(s).`);
  }

  return lines.join("\n");
}

function buildAdminOfflineReply(snapshot: AdminAiContextSnapshot): string {
  const lines: string[] = [
    `Live AI providers are temporarily busy, so here is your live **Admin Portal Summary** for **${snapshot.staff.fullName}**:`,
    "",
    `- **Active Registrations:** ${snapshot.overall.totalActiveRegistrations} (**${snapshot.overall.approvedRegistrations}** approved, **${snapshot.overall.pendingRegistrations}** pending, **${snapshot.overall.rejectedRegistrations}** rejected)`,
    `- **Online (JazzCash / EP) Total:** ${formatPkr(snapshot.overall.onlineCollectedPkr)} (Student: ${formatPkr(snapshot.overall.studentOnlineCollectedPkr)} + CR/GR Online: ${formatPkr(snapshot.overall.crOnlineSettledPkr)})`,
    `- **Physical Cash Handed Over:** ${formatPkr(snapshot.overall.physicalCashHandedOverPkr)} · **CR/GR Intake:** ${formatPkr(snapshot.overall.cashCollectedPkr)} (**${formatPkr(snapshot.overall.cashOutstandingPkr)}** due)`,
    `- **Pending CR/GR Settlements:** ${snapshot.overall.pendingTransfersCount} (**${formatPkr(snapshot.overall.pendingTransfersTotalPkr)}**)`,
    `- **CR/GR Passes Tab:** ${snapshot.event.crPassesEnabled ? "OPEN" : "OFF (waiting for registrations to complete)"}`,
  ];

  if (snapshot.bottlenecks.length > 0) {
    lines.push("");
    lines.push("**Recommended Actions:**");
    for (const b of snapshot.bottlenecks.slice(0, 4)) {
      lines.push(`- ${b}`);
    }
  }

  return lines.join("\n");
}

export function buildOfflineFallbackReply(
  message: string,
  snapshot: ScopedAiSnapshot
): string {
  if (snapshot.scope === "cr_gr") {
    return buildCrOfflineReply(message, snapshot);
  }
  return buildAdminOfflineReply(snapshot);
}
