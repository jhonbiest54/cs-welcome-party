import "server-only";
import ExcelJS from "exceljs";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { applyOrangeSheetTheme } from "@/lib/admin/excel-theme";
import { getExpenseCategoryLabel } from "@/lib/admin/expenses";
import { stripRoleFromName } from "@/lib/format/author";
import {
  parseTransferNotes,
  resolveEffectivePayMethod,
} from "@/lib/format/transfer-notes";

function sanitizeCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/^[=+\-@]/.test(str)) return `'${str}`;
  return str;
}

function formatKarachi(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export async function generateAdminWorkbookBuffer(options?: {
  role?: "admin" | "super_admin";
  actorName?: string;
}): Promise<Buffer> {
  const isSuperAdmin = (options?.role ?? "super_admin") === "super_admin";
  const scopeLabel = isSuperAdmin
    ? "Scope: Full System Records"
    : "Scope: Operational View Only";
  const generatedPkt = formatKarachi(new Date().toISOString());
  const cleanActor = stripRoleFromName(options?.actorName);
  const byActor = cleanActor ? ` · Exported by ${cleanActor}` : "";

  const admin = createSupabaseAdminClient();

  const [
    { data: registrations },
    { data: staffList },
    { data: handovers },
    { data: crTransfers },
    { data: paymentAccounts },
    { data: passes },
    { data: scanLogs },
    { data: partyExpenses },
  ] = await Promise.all([
    admin.from("registrations").select("*").order("serial_no", { ascending: true }),
    admin
      .from("staff_profiles")
      .select("user_id, full_name, role, assigned_program, assigned_semester, assigned_section, email")
      .order("created_at", { ascending: true }),
    admin.from("cash_handovers").select("*").order("handed_over_at", { ascending: true }),
    admin.from("cr_transfers").select("*").order("created_at", { ascending: false }),
    isSuperAdmin
      ? admin.from("payment_accounts").select("*").order("sort_order", { ascending: true })
      : Promise.resolve({ data: [] }),
    admin.from("passes").select("*"),
    admin.from("scan_logs").select("*").order("scanned_at", { ascending: false }),
    admin
      .from("party_expenses")
      .select("*")
      .order("incurred_at", { ascending: false }),
  ]);

  const regs = registrations ?? [];
  const staff = staffList ?? [];
  const transferRows = crTransfers ?? [];
  const accounts = paymentAccounts ?? [];
  const passRows = passes ?? [];
  const scans = scanLogs ?? [];
  const expenseRows = partyExpenses ?? [];

  const staffById = new Map(staff.map((s) => [s.user_id, s]));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const passByRegId = new Map(passRows.map((p) => [p.registration_id, p]));

  const wb = new ExcelJS.Workbook();
  wb.creator = "AWKUM CS Party Portal";
  wb.created = new Date();

  const nonRejected = regs.filter((r) => r.status !== "rejected");
  const approved = regs.filter((r) => r.status === "approved");
  const pending = regs.filter((r) => r.status === "pending");
  const rejected = regs.filter((r) => r.status === "rejected");
  const resubmit = regs.filter((r) => r.status === "resubmit");
  const checkedIn = passRows.filter((p) => p.checked_in);

  const sumAmount = (list: typeof regs) =>
    list.reduce((acc, r) => acc + (r.amount || 0), 0);

  // 1. Summary (with live cross-sheet Excel formulas)
  const summaryWs = wb.addWorksheet("Summary");
  summaryWs.columns = [
    { header: "Metric", key: "metric", width: 38 },
    { header: "Value / Amount", key: "value", width: 22 },
  ];

  const allRegsLastRow = regs.length + 3; // banner rows 1-2 + header row 3
  const hasRegs = regs.length > 0;

  summaryWs.addRows([
    {
      metric: "Total Registrations",
      value: hasRegs
        ? { formula: `COUNTA('All Registrations'!A4:A${allRegsLastRow})` }
        : 0,
    },
    {
      metric: "Approved Passes",
      value: hasRegs
        ? { formula: `COUNTIF('All Registrations'!M4:M${allRegsLastRow},"APPROVED")` }
        : 0,
    },
    {
      metric: "Pending Queue",
      value: hasRegs
        ? { formula: `COUNTIF('All Registrations'!M4:M${allRegsLastRow},"PENDING")` }
        : 0,
    },
    {
      metric: "Resubmit Requested",
      value: hasRegs
        ? { formula: `COUNTIF('All Registrations'!M4:M${allRegsLastRow},"RESUBMIT")` }
        : 0,
    },
    {
      metric: "Rejected",
      value: hasRegs
        ? { formula: `COUNTIF('All Registrations'!M4:M${allRegsLastRow},"REJECTED")` }
        : 0,
    },
    { metric: "Checked In at Gate", value: checkedIn.length },
    {
      metric: "Expected Revenue (Non-Rejected PKR)",
      value: hasRegs
        ? { formula: `SUMIF('All Registrations'!M4:M${allRegsLastRow},"<>REJECTED",'All Registrations'!J4:J${allRegsLastRow})` }
        : 0,
    },
    {
      metric: "Confirmed Revenue (Approved PKR)",
      value: hasRegs
        ? { formula: `SUMIF('All Registrations'!M4:M${allRegsLastRow},"APPROVED",'All Registrations'!J4:J${allRegsLastRow})` }
        : 0,
    },
    {
      metric: "Pending Revenue (Pending+Resubmit PKR)",
      value: hasRegs
        ? {
            formula: `SUMIF('All Registrations'!M4:M${allRegsLastRow},"PENDING",'All Registrations'!J4:J${allRegsLastRow})+SUMIF('All Registrations'!M4:M${allRegsLastRow},"RESUBMIT",'All Registrations'!J4:J${allRegsLastRow})`,
          }
        : 0,
    },
    {
      metric: "Cash Revenue (Non-Rejected PKR)",
      value: hasRegs
        ? {
            formula: `SUMIFS('All Registrations'!J4:J${allRegsLastRow},'All Registrations'!H4:H${allRegsLastRow},"CASH",'All Registrations'!M4:M${allRegsLastRow},"<>REJECTED")`,
          }
        : 0,
    },
    {
      metric: "Online Revenue (JazzCash / EasyPaisa / Bank PKR)",
      value: hasRegs
        ? {
            formula: `SUMIFS('All Registrations'!J4:J${allRegsLastRow},'All Registrations'!H4:H${allRegsLastRow},"<>CASH",'All Registrations'!M4:M${allRegsLastRow},"<>REJECTED")`,
          }
        : 0,
    },
  ]);

  summaryWs.addRow({ metric: "Class Breakdown (Active Entries)", value: "Count" });
  const classCounts = new Map<string, number>();
  for (const r of nonRejected) {
    const key = `${r.program.toUpperCase()} - Sem ${r.semester} (${r.section})`;
    classCounts.set(key, (classCounts.get(key) ?? 0) + 1);
  }
  for (const [k, v] of Array.from(classCounts.entries()).sort()) {
    summaryWs.addRow({ metric: sanitizeCell(k), value: v });
  }

  applyOrangeSheetTheme(summaryWs, {
    reportTitle: "AWKUM CS PARTY 2026 — EXECUTIVE SUMMARY",
    subtitle: `${scopeLabel} · Generated ${generatedPkt} PKT${byActor}`,
    autoFilter: false,
  });

  // Format PKR rows specifically in Summary
  for (let r = 10; r <= 14; r++) {
    const cell = summaryWs.getRow(r).getCell(2);
    cell.numFmt = '#,##0 "PKR"';
  }
  const classHeaderRow = summaryWs.getRow(15);
  classHeaderRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (colNumber > 2) return;
    cell.font = { bold: true, size: 10.5, color: { argb: "FF7C2D12" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFFEDD5" },
    };
  });

  // 2. CR & GR Cash Summary
  const crWs = wb.addWorksheet("CR & GR Cash Summary");
  crWs.columns = isSuperAdmin
    ? [
        { header: "Name", key: "name", width: 24 },
        { header: "Role", key: "role", width: 10 },
        { header: "Email", key: "email", width: 28 },
        { header: "Assigned Class", key: "cls", width: 22 },
        { header: "Students", key: "submitted", width: 12 },
        { header: "Approved", key: "approved", width: 12 },
        { header: "Pending", key: "pending", width: 12 },
        { header: "Resubmit", key: "resubmit", width: 12 },
        { header: "Rejected", key: "rejected", width: 12 },
        { header: "Cash Collected (PKR)", key: "collected", width: 20 },
        { header: "Cash Settled (PKR)", key: "settledCash", width: 18 },
        { header: "Online Settled (PKR)", key: "settledOnline", width: 20 },
        { header: "Total Settled (PKR)", key: "handed", width: 20 },
        { header: "Balance Due (PKR)", key: "outstanding", width: 20 },
      ]
    : [
        { header: "Name", key: "name", width: 24 },
        { header: "Role", key: "role", width: 10 },
        { header: "Assigned Class", key: "cls", width: 24 },
        { header: "Students", key: "submitted", width: 12 },
        { header: "Approved", key: "approved", width: 12 },
        { header: "Pending", key: "pending", width: 12 },
        { header: "Resubmit", key: "resubmit", width: 12 },
        { header: "Rejected", key: "rejected", width: 12 },
        { header: "Cash Collected (PKR)", key: "collected", width: 20 },
        { header: "Cash Settled (PKR)", key: "settledCash", width: 18 },
        { header: "Online Settled (PKR)", key: "settledOnline", width: 20 },
        { header: "Total Settled (PKR)", key: "handed", width: 20 },
        { header: "Balance Due (PKR)", key: "outstanding", width: 20 },
      ];

  const crStaff = staff.filter((s) => s.role === "cr" || s.role === "gr");
  for (const s of crStaff) {
    const allAssigned = regs.filter((r) => r.collected_by_staff_id === s.user_id);
    const crRegs = allAssigned.filter(
      (r) => r.pay_method === "cash" && r.status !== "rejected"
    );
    const collected = sumAmount(crRegs);
    const approvedTransfers = transferRows.filter(
      (t) =>
        t.cr_staff_id === s.user_id &&
        t.status === "approved" &&
        !t.is_own_fee
    );
    const settledCash = approvedTransfers
      .filter((t) => t.transfer_method === "cash")
      .reduce((acc, t) => acc + (t.amount || 0), 0);
    const settledOnline = approvedTransfers
      .filter((t) => t.transfer_method !== "cash")
      .reduce((acc, t) => acc + (t.amount || 0), 0);
    const handed = settledCash + settledOnline;

    const rowData: Record<string, string | number> = {
      name: sanitizeCell(s.full_name),
      role: s.role.toUpperCase(),
      cls: `${(s.assigned_program ?? "").toUpperCase()} Sem ${s.assigned_semester ?? ""} (${s.assigned_section ?? ""})`,
      submitted: crRegs.length,
      approved: allAssigned.filter((r) => r.status === "approved").length,
      pending: allAssigned.filter((r) => r.status === "pending").length,
      resubmit: allAssigned.filter((r) => r.status === "resubmit").length,
      rejected: allAssigned.filter((r) => r.status === "rejected").length,
      collected,
      settledCash,
      settledOnline,
      handed,
      outstanding: Math.max(0, collected - handed),
    };
    if (isSuperAdmin) rowData.email = sanitizeCell(s.email);
    crWs.addRow(rowData);
  }

  applyOrangeSheetTheme(crWs, {
    reportTitle: "AWKUM CS PARTY 2026 — CR & GR CASH SUMMARY",
    subtitle: `${scopeLabel} · ${crStaff.length} CR & GR Accounts · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "TOTALS",
      formulas: isSuperAdmin
        ? {
            5: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            6: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            7: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            8: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            9: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            10: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            11: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            12: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            13: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            14: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
          }
        : {
            4: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            5: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            6: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            7: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            8: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            9: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            10: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            11: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            12: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            13: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
          },
    },
  });

  // Helper to populate registration sheets
  const buildRegSheet = (sheetTitle: string, rows: typeof regs) => {
    const ws = wb.addWorksheet(sheetTitle);
    ws.columns = [
      { header: "Reg ID", key: "regId", width: 20, style: { numFmt: "@" } },
      { header: "Full Name", key: "fullName", width: 24 },
      { header: "Mobile", key: "phone", width: 16, style: { numFmt: "@" } },
      { header: "CNIC", key: "cnic", width: 18, style: { numFmt: "@" } },
      { header: "Program", key: "program", width: 10 },
      { header: "Semester", key: "semester", width: 10 },
      { header: "Section", key: "section", width: 10 },
      { header: "Payment Method", key: "payMethod", width: 16 },
      { header: "CR / Account", key: "source", width: 26 },
      { header: "Amount (PKR)", key: "amount", width: 15 },
      { header: "TRX ID", key: "trxId", width: 20, style: { numFmt: "@" } },
      { header: "Duplicate Flag", key: "dup", width: 14 },
      { header: "Status", key: "status", width: 14 },
      { header: "Verified By", key: "verifiedBy", width: 22 },
      { header: "Checked In", key: "checkedIn", width: 14 },
      { header: "Email", key: "email", width: 26 },
      { header: "Reject / Resubmit Reason", key: "rejectReason", width: 32 },
      { header: "Submitted At (PKT)", key: "createdAt", width: 22 },
    ];
    for (const r of rows) {
      const collector = r.collected_by_staff_id
        ? staffById.get(r.collected_by_staff_id)
        : undefined;
      const source =
        r.pay_method === "cash"
          ? collector
            ? `${collector.full_name} (${collector.role.toUpperCase()})`
            : "CR"
          : isSuperAdmin
            ? accountById.get(r.paid_to_account_id ?? "")?.label ?? r.pay_method
            : r.pay_method.toUpperCase();
      const verifierProfile = r.verified_by
        ? staffById.get(r.verified_by)
        : undefined;
      const verifier = verifierProfile
        ? stripRoleFromName(verifierProfile.full_name, "Admin")
        : "";
      const pass = passByRegId.get(r.id);

      ws.addRow({
        regId: sanitizeCell(r.reg_id),
        fullName: sanitizeCell(r.full_name),
        phone: sanitizeCell(r.phone),
        cnic: sanitizeCell(r.cnic),
        program: r.program.toUpperCase(),
        semester: r.semester,
        section: r.section,
        payMethod: r.pay_method.toUpperCase(),
        source: sanitizeCell(source),
        amount: r.amount,
        trxId: sanitizeCell(r.trx_id),
        dup: r.duplicate_warning ? "YES" : "NO",
        status: r.status.toUpperCase(),
        verifiedBy: sanitizeCell(verifier),
        checkedIn: pass?.checked_in ? "YES" : "NO",
        email: sanitizeCell(r.email),
        rejectReason: sanitizeCell(r.reject_reason),
        createdAt: formatKarachi(r.created_at),
      });
    }

    applyOrangeSheetTheme(ws, {
      reportTitle: `AWKUM CS PARTY 2026 — ${sheetTitle.toUpperCase()}`,
      subtitle: `${scopeLabel} · ${rows.length} Records · Generated ${generatedPkt} PKT`,
      totalsRow: {
        labelCol: 1,
        label: "TOTALS",
        formulas: {
          2: (a, b, c) => `COUNTA(${c}${a}:${c}${b})`,
          10: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
          15: (a, b, c) => `COUNTIF(${c}${a}:${c}${b},"YES")`,
        },
      },
    });
    return ws;
  };

  // 3. All Registrations
  buildRegSheet("All Registrations", regs);

  // 4. Payments Reconciliation (Super Admin Only — hides receiving bank account metadata from Admins)
  if (isSuperAdmin) {
    const payWs = wb.addWorksheet("Payments Reconciliation");
    payWs.columns = [
      { header: "Method", key: "method", width: 14 },
      { header: "TRX ID", key: "trxId", width: 20, style: { numFmt: "@" } },
      { header: "Amount (PKR)", key: "amount", width: 15 },
      { header: "Paid At (PKT)", key: "paidAt", width: 22 },
      { header: "Sender Name", key: "payerName", width: 22 },
      { header: "Last 4", key: "payerRef", width: 10, style: { numFmt: "@" } },
      { header: "Paid To Account", key: "account", width: 26 },
      { header: "Student", key: "student", width: 24 },
      { header: "Reg ID", key: "regId", width: 20, style: { numFmt: "@" } },
      { header: "Status", key: "status", width: 14 },
    ];
    const onlineRegs = regs
      .filter((r) => r.pay_method !== "cash")
      .sort((a, b) => a.paid_at.localeCompare(b.paid_at));
    for (const r of onlineRegs) {
      payWs.addRow({
        method: r.pay_method.toUpperCase(),
        trxId: sanitizeCell(r.trx_id),
        amount: r.amount,
        paidAt: formatKarachi(r.paid_at),
        payerName: sanitizeCell(r.payer_name),
        payerRef: sanitizeCell(r.payer_ref),
        account: sanitizeCell(accountById.get(r.paid_to_account_id ?? "")?.label),
        student: sanitizeCell(r.full_name),
        regId: sanitizeCell(r.reg_id),
        status: r.status.toUpperCase(),
      });
    }
    applyOrangeSheetTheme(payWs, {
      reportTitle: "AWKUM CS PARTY 2026 — ONLINE PAYMENTS RECONCILIATION",
      subtitle: `${scopeLabel} · ${onlineRegs.length} Online Records · Generated ${generatedPkt} PKT`,
      totalsRow: {
        labelCol: 1,
        label: "TOTALS",
        formulas: {
          2: (a, b, c) => `COUNTA(${c}${a}:${c}${b})`,
          3: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
        },
      },
    });
  }

  // 5-7. Filtered status sheets
  buildRegSheet("Approved", approved);
  buildRegSheet("Pending", pending);
  buildRegSheet("Rejected & Resubmit", [...rejected, ...resubmit]);

  // 8. By Class
  const byClassWs = wb.addWorksheet("By Class");
  byClassWs.columns = [
    { header: "Program", key: "program", width: 12 },
    { header: "Semester", key: "semester", width: 10 },
    { header: "Section", key: "section", width: 10 },
    { header: "Reg ID", key: "regId", width: 20, style: { numFmt: "@" } },
    { header: "Full Name", key: "fullName", width: 26 },
    { header: "Status", key: "status", width: 14 },
    { header: "Signature", key: "sig", width: 24 },
  ];
  const sortedByClass = [...nonRejected].sort(
    (a, b) =>
      a.program.localeCompare(b.program) ||
      a.semester - b.semester ||
      a.section.localeCompare(b.section) ||
      a.full_name.localeCompare(b.full_name)
  );
  for (const r of sortedByClass) {
    byClassWs.addRow({
      program: r.program.toUpperCase(),
      semester: r.semester,
      section: r.section,
      regId: sanitizeCell(r.reg_id),
      fullName: sanitizeCell(r.full_name),
      status: r.status.toUpperCase(),
      sig: "",
    });
  }
  applyOrangeSheetTheme(byClassWs, {
    reportTitle: "AWKUM CS PARTY 2026 — ATTENDANCE SHEET BY CLASS",
    subtitle: `${scopeLabel} · ${sortedByClass.length} Active Students · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "TOTAL STUDENTS",
      formulas: {
        5: (a, b, c) => `COUNTA(${c}${a}:${c}${b})`,
      },
    },
  });

  // 9. Check-ins
  const scansWs = wb.addWorksheet("Check-ins");
  scansWs.columns = [
    { header: "Scanned At (PKT)", key: "scannedAt", width: 22 },
    { header: "Synced At (PKT)", key: "syncedAt", width: 22 },
    { header: "Mode", key: "mode", width: 12 },
    { header: "Status", key: "status", width: 16 },
    { header: "Identifier", key: "identifier", width: 18, style: { numFmt: "@" } },
    { header: "Scanner Staff", key: "staff", width: 22 },
    { header: "Details", key: "details", width: 32 },
  ];
  for (const s of scans) {
    scansWs.addRow({
      scannedAt: formatKarachi(s.scanned_at),
      syncedAt: formatKarachi(s.synced_at),
      mode: s.scan_mode,
      status: s.status,
      identifier: sanitizeCell(s.identifier),
      staff: sanitizeCell(
        stripRoleFromName(staffById.get(s.staff_id ?? "")?.full_name, "Gate")
      ),
      details: sanitizeCell(s.details),
    });
  }
  applyOrangeSheetTheme(scansWs, {
    reportTitle: "AWKUM CS PARTY 2026 — GATE CHECK-IN LOGS",
    subtitle: `${scopeLabel} · ${scans.length} Scan Events · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "TOTAL SCANS",
      formulas: {
        4: (a, b, c) => `COUNTIF(${c}${a}:${c}${b},"VALID")`,
        5: (a, b, c) => `COUNTA(${c}${a}:${c}${b})`,
      },
    },
  });

  // 10. Scans By Scanner
  const byScannerWs = wb.addWorksheet("Scans By Scanner");
  byScannerWs.columns = isSuperAdmin
    ? [
        { header: "Scanner Name", key: "name", width: 26 },
        { header: "Email", key: "email", width: 28 },
        { header: "Valid Check-Ins", key: "valid", width: 16 },
        { header: "Duplicates", key: "duplicate", width: 14 },
        { header: "Invalid / Denied", key: "rejected", width: 18 },
        { header: "Inspects", key: "inspect", width: 12 },
        { header: "Total Scans", key: "total", width: 14 },
      ]
    : [
        { header: "Scanner Name", key: "name", width: 28 },
        { header: "Valid Check-Ins", key: "valid", width: 16 },
        { header: "Duplicates", key: "duplicate", width: 14 },
        { header: "Invalid / Denied", key: "rejected", width: 18 },
        { header: "Inspects", key: "inspect", width: 12 },
        { header: "Total Scans", key: "total", width: 14 },
      ];
  const scannerStats = new Map<
    string,
    {
      name: string;
      email: string;
      valid: number;
      duplicate: number;
      rejected: number;
      inspect: number;
      total: number;
    }
  >();
  for (const st of staff.filter((x) => x.role === "scanner")) {
    scannerStats.set(st.user_id, {
      name: st.full_name,
      email: isSuperAdmin ? st.email : "",
      valid: 0,
      duplicate: 0,
      rejected: 0,
      inspect: 0,
      total: 0,
    });
  }
  for (const s of scans) {
    if (!s.staff_id) continue;
    const st = staffById.get(s.staff_id);
    const row = scannerStats.get(s.staff_id) ?? {
      name: st?.full_name ?? "Gate Staff",
      email: isSuperAdmin ? st?.email ?? "" : "",
      valid: 0,
      duplicate: 0,
      rejected: 0,
      inspect: 0,
      total: 0,
    };
    if (s.status === "VALID") row.valid++;
    else if (s.status === "DUPLICATE") row.duplicate++;
    else if (s.status === "INSPECT_RESULT") row.inspect++;
    else if (s.status === "INVALID" || s.status === "NOT_ALLOWED") row.rejected++;
    row.total++;
    scannerStats.set(s.staff_id, row);
  }
  for (const row of scannerStats.values()) {
    const dataRow: Record<string, string | number> = {
      name: sanitizeCell(row.name),
      valid: row.valid,
      duplicate: row.duplicate,
      rejected: row.rejected,
      inspect: row.inspect,
      total: row.total,
    };
    if (isSuperAdmin) dataRow.email = sanitizeCell(row.email);
    byScannerWs.addRow(dataRow);
  }
  applyOrangeSheetTheme(byScannerWs, {
    reportTitle: "AWKUM CS PARTY 2026 — SCANS BY GATE SCANNER",
    subtitle: `${scopeLabel} · ${scannerStats.size} Gate Scanners · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "TOTALS",
      formulas: isSuperAdmin
        ? {
            3: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            4: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            5: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            6: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            7: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
          }
        : {
            2: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            3: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            4: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            5: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
            6: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
          },
    },
  });

  // 11. CR Settlements (cr_transfers)
  const transferWs = wb.addWorksheet("CR Settlements");
  transferWs.columns = [
    { header: "CR / GR Name", key: "crName", width: 24 },
    { header: "Role", key: "role", width: 10 },
    { header: "Amount (PKR)", key: "amount", width: 15 },
    { header: "Method", key: "method", width: 14 },
    { header: "TRX ID", key: "trxId", width: 20, style: { numFmt: "@" } },
    { header: "Status", key: "status", width: 14 },
    { header: "CR / GR Notes", key: "notes", width: 28 },
    { header: "Admin Notes", key: "adminNotes", width: 28 },
    { header: "Submitted At (PKT)", key: "createdAt", width: 22 },
    { header: "Reviewed At (PKT)", key: "reviewedAt", width: 22 },
  ];
  for (const t of transferRows) {
    const senderProf = staffById.get(t.cr_staff_id);
    const parsedNote = parseTransferNotes(t.notes);
    const cleanNoteParts = [
      parsedNote.isOwnFee ? "Own Fee" : null,
      parsedNote.studentCodes.length > 0
        ? `Students: ${parsedNote.studentCodes.join(", ")}`
        : null,
      parsedNote.cleanNote || null,
    ].filter(Boolean);
    const effectiveMethod = resolveEffectivePayMethod(t.transfer_method, t.notes);

    transferWs.addRow({
      crName: sanitizeCell(senderProf?.full_name ?? "CR"),
      role: (senderProf?.role ?? "cr").toUpperCase(),
      amount: t.amount,
      method: effectiveMethod.toUpperCase(),
      trxId: sanitizeCell(t.trx_id),
      status: t.status.toUpperCase(),
      notes: sanitizeCell(cleanNoteParts.join(" · ")),
      adminNotes: sanitizeCell(t.admin_notes),
      createdAt: formatKarachi(t.created_at),
      reviewedAt: formatKarachi(t.reviewed_at),
    });
  }
  applyOrangeSheetTheme(transferWs, {
    reportTitle: "AWKUM CS PARTY 2026 — CR & GR SETTLEMENT TRANSFERS",
    subtitle: `${scopeLabel} · ${transferRows.length} Settlements · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "APPROVED / TOTALS",
      formulas: {
        3: (a, b, c) => `SUMIF(F${a}:F${b},"APPROVED",${c}${a}:${c}${b})`,
        6: (a, b, c) => `COUNTIF(${c}${a}:${c}${b},"APPROVED")`,
      },
    },
  });

  // 12. Party Expenses
  const expWs = wb.addWorksheet("Party Expenses");
  expWs.columns = [
    { header: "Date (PKT)", key: "incurredAt", width: 20 },
    { header: "Expense Title", key: "title", width: 28 },
    { header: "Category", key: "category", width: 22 },
    { header: "Vendor", key: "vendor", width: 22 },
    { header: "Payment Source", key: "paySource", width: 15 },
    { header: "Status", key: "status", width: 14 },
    { header: "Amount (PKR)", key: "amount", width: 15 },
    { header: "Notes", key: "notes", width: 32 },
    { header: "Recorded By", key: "recordedBy", width: 22 },
  ];
  for (const exp of expenseRows) {
    expWs.addRow({
      incurredAt: formatKarachi(exp.incurred_at),
      title: sanitizeCell(exp.title),
      category: sanitizeCell(
        getExpenseCategoryLabel(exp.category, exp.custom_category_label)
      ),
      vendor: sanitizeCell(exp.vendor_name),
      paySource: exp.pay_source.toUpperCase(),
      status: exp.status.toUpperCase(),
      amount: exp.amount,
      notes: sanitizeCell(exp.notes),
      recordedBy: sanitizeCell(
        stripRoleFromName(staffById.get(exp.recorded_by)?.full_name, "Admin")
      ),
    });
  }
  applyOrangeSheetTheme(expWs, {
    reportTitle: "AWKUM CS PARTY 2026 — PARTY EXPENSES & VENDOR BUDGET",
    subtitle: `${scopeLabel} · ${expenseRows.length} Expense Entries · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "PAID / REIMBURSED TOTAL",
      formulas: {
        7: (a, b, c) => `SUMIF(F${a}:F${b},"<>PLANNED",${c}${a}:${c}${b})`,
      },
    },
  });

  // 13. Net P&L Summary (formula-linked across All Registrations, CR Settlements, and Party Expenses)
  const pnlWs = wb.addWorksheet("Net P&L Summary");
  pnlWs.columns = [
    { header: "Financial Line Item", key: "item", width: 42 },
    { header: "Amount (PKR)", key: "amount", width: 22 },
    { header: "Formula Basis / Notes", key: "notes", width: 44 },
  ];
  const hasTransfers = transferRows.length > 0;
  const transferLastRow = transferRows.length + 3;
  const hasExpenses = expenseRows.length > 0;
  const expLastRow = expenseRows.length + 3;

  pnlWs.addRows([
    {
      item: "Student Direct Online (JazzCash / EasyPaisa / Bank) Inflow",
      amount: hasRegs
        ? {
            formula: `SUMIFS('All Registrations'!J4:J${allRegsLastRow},'All Registrations'!H4:H${allRegsLastRow},"<>CASH",'All Registrations'!M4:M${allRegsLastRow},"<>REJECTED")`,
          }
        : 0,
      notes: "Non-rejected direct JazzCash, EasyPaisa & Bank registrations",
    },
    {
      item: "CR/GR Online (JazzCash / EasyPaisa / Bank) Settlements",
      amount: hasTransfers
        ? {
            formula: `SUMIFS('CR Settlements'!C4:C${transferLastRow},'CR Settlements'!D4:D${transferLastRow},"<>CASH",'CR Settlements'!F4:F${transferLastRow},"APPROVED")`,
          }
        : 0,
      notes: "Approved CR/GR online/wallet/bank transfers",
    },
    {
      item: "Total Verified Online Inflow",
      amount: { formula: "B4+B5" },
      notes: "Combined verified online funds received",
    },
    {
      item: "Physical Cash Handed Over by CRs/GRs",
      amount: hasTransfers
        ? {
            formula: `SUMIFS('CR Settlements'!C4:C${transferLastRow},'CR Settlements'!D4:D${transferLastRow},"CASH",'CR Settlements'!F4:F${transferLastRow},"APPROVED")`,
          }
        : 0,
      notes: "Approved physical cash handovers received by Admin",
    },
    {
      item: "Total Verified Event Inflow",
      amount: { formula: "B6+B7" },
      notes: "Online Inflow + Physical Cash Handed Over",
    },
    {
      item: "Cash Expenses Paid / Reimbursed",
      amount: hasExpenses
        ? {
            formula: `SUMIFS('Party Expenses'!G4:G${expLastRow},'Party Expenses'!E4:E${expLastRow},"CASH",'Party Expenses'!F4:F${expLastRow},"<>PLANNED")`,
          }
        : 0,
      notes: "Physical cash outflows from Party Expenses",
    },
    {
      item: "Online (JazzCash / EasyPaisa / Bank) Expenses Paid / Reimbursed",
      amount: hasExpenses
        ? {
            formula: `SUMIFS('Party Expenses'!G4:G${expLastRow},'Party Expenses'!E4:E${expLastRow},"ONLINE",'Party Expenses'!F4:F${expLastRow},"<>PLANNED")`,
          }
        : 0,
      notes: "Online/wallet/bank outflows from Party Expenses",
    },
    {
      item: "Total Paid Party Expenses",
      amount: { formula: "B9+B10" },
      notes: "Cash Outflow + Online Outflow",
    },
    {
      item: "Planned Expense Commitments (Unpaid)",
      amount: hasExpenses
        ? {
            formula: `SUMIF('Party Expenses'!F4:F${expLastRow},"PLANNED",'Party Expenses'!G4:G${expLastRow})`,
          }
        : 0,
      notes: "Budgeted / upcoming vendor quotes",
    },
    {
      item: "Net Cash in Hand",
      amount: { formula: "B7-B9" },
      notes: "Physical Cash Handed Over minus Cash Paid Expenses",
    },
    {
      item: "Net Online Balance",
      amount: { formula: "B6-B10" },
      notes: "Total Online Inflow minus Online Paid Expenses",
    },
    {
      item: "Net Event Surplus / (Deficit)",
      amount: { formula: "B8-B11" },
      notes: "Total Verified Inflow minus Total Paid Expenses",
    },
  ]);

  applyOrangeSheetTheme(pnlWs, {
    reportTitle: "AWKUM CS PARTY 2026 — NET P&L SUMMARY",
    subtitle: `${scopeLabel} · Formula-Linked Inflows, Outflows & Net Balance · Generated ${generatedPkt} PKT`,
    autoFilter: false,
  });

  // Emphasize subtotal and net balance rows on Net P&L Summary
  for (const rNum of [6, 8, 11, 13, 14, 15]) {
    const row = pnlWs.getRow(rNum);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > 3) return;
      cell.font = { bold: true, size: 10.5, color: { argb: "FF7C2D12" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: rNum === 15 ? "FFFFEDD5" : "FFFFF7ED" },
      };
    });
  }

  // 14. Cash Handovers Log
  const handoverRows = handovers ?? [];
  const handoverWs = wb.addWorksheet("Cash Handovers");
  handoverWs.columns = [
    { header: "CR / GR Name", key: "crName", width: 24 },
    { header: "Role", key: "role", width: 10 },
    { header: "Amount (PKR)", key: "amount", width: 16 },
    { header: "Notes", key: "notes", width: 38 },
    { header: "Recorded By", key: "recordedBy", width: 22 },
    { header: "Handed Over At (PKT)", key: "handedAt", width: 22 },
  ];
  for (const h of handoverRows) {
    const crProf = staffById.get(h.cr_gr_staff_id);
    const recProf = staffById.get(h.received_by);
    const parsedHandover = parseTransferNotes(h.notes);
    const cleanHandoverNotes = [
      parsedHandover.isOwnFee ? "Own Fee" : null,
      parsedHandover.studentCodes.length > 0
        ? `Students: ${parsedHandover.studentCodes.join(", ")}`
        : null,
      parsedHandover.cleanNote || null,
    ]
      .filter(Boolean)
      .join(" · ");

    handoverWs.addRow({
      crName: sanitizeCell(crProf?.full_name ?? h.cr_gr_staff_id),
      role: (crProf?.role ?? "cr").toUpperCase(),
      amount: h.amount,
      notes: sanitizeCell(cleanHandoverNotes),
      recordedBy: sanitizeCell(stripRoleFromName(recProf?.full_name, "Admin")),
      handedAt: formatKarachi(h.handed_over_at),
    });
  }
  applyOrangeSheetTheme(handoverWs, {
    reportTitle: "AWKUM CS PARTY 2026 — PHYSICAL & VERIFIED HANDOVERS",
    subtitle: `${scopeLabel} · ${handoverRows.length} Handover Entries · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "TOTAL HANDED OVER",
      formulas: {
        3: (a, b, c) => `SUM(${c}${a}:${c}${b})`,
      },
    },
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
