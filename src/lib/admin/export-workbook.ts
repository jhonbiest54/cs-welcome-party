import "server-only";
import ExcelJS from "exceljs";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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

export async function generateAdminWorkbookBuffer(): Promise<Buffer> {
  const admin = createSupabaseAdminClient();

  const [
    { data: registrations },
    { data: staffList },
    { data: handovers },
    { data: crTransfers },
    { data: paymentAccounts },
    { data: passes },
    { data: scanLogs },
  ] = await Promise.all([
    admin.from("registrations").select("*").order("serial_no", { ascending: true }),
    admin.from("staff_profiles").select("*").order("created_at", { ascending: true }),
    admin.from("cash_handovers").select("*").order("handed_over_at", { ascending: true }),
    admin.from("cr_transfers").select("*").order("created_at", { ascending: false }),
    admin.from("payment_accounts").select("*").order("sort_order", { ascending: true }),
    admin.from("passes").select("*"),
    admin.from("scan_logs").select("*").order("scanned_at", { ascending: false }),
  ]);

  const regs = registrations ?? [];
  const staff = staffList ?? [];
  const handoverRows = handovers ?? [];
  const transferRows = crTransfers ?? [];
  const accounts = paymentAccounts ?? [];
  const passRows = passes ?? [];
  const scans = scanLogs ?? [];

  const staffById = new Map(staff.map((s) => [s.user_id, s]));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const passByRegId = new Map(passRows.map((p) => [p.registration_id, p]));

  const wb = new ExcelJS.Workbook();
  wb.creator = "AWKUM CS Party Admin";
  wb.created = new Date();

  // 1. Summary
  const summaryWs = wb.addWorksheet("Summary");
  summaryWs.columns = [
    { header: "Metric", key: "metric", width: 34 },
    { header: "Value", key: "value", width: 22 },
  ];

  const nonRejected = regs.filter((r) => r.status !== "rejected");
  const approved = regs.filter((r) => r.status === "approved");
  const pending = regs.filter((r) => r.status === "pending");
  const rejected = regs.filter((r) => r.status === "rejected");
  const resubmit = regs.filter((r) => r.status === "resubmit");
  const checkedIn = passRows.filter((p) => p.checked_in);

  const sumAmount = (list: typeof regs) =>
    list.reduce((acc, r) => acc + (r.amount || 0), 0);

  summaryWs.addRows([
    { metric: "Total Registrations", value: regs.length },
    { metric: "Approved", value: approved.length },
    { metric: "Pending", value: pending.length },
    { metric: "Resubmit Requested", value: resubmit.length },
    { metric: "Rejected", value: rejected.length },
    { metric: "Checked In", value: checkedIn.length },
    { metric: "Expected Revenue (Non-Rejected PKR)", value: sumAmount(nonRejected) },
    { metric: "Confirmed Revenue (Approved PKR)", value: sumAmount(approved) },
    { metric: "Pending Revenue (Pending+Resubmit PKR)", value: sumAmount([...pending, ...resubmit]) },
    {
      metric: "Easypaisa Non-Rejected (PKR)",
      value: sumAmount(nonRejected.filter((r) => r.pay_method === "easypaisa")),
    },
    {
      metric: "Bank Non-Rejected (PKR)",
      value: sumAmount(nonRejected.filter((r) => r.pay_method === "bank")),
    },
    {
      metric: "Cash Non-Rejected (PKR)",
      value: sumAmount(nonRejected.filter((r) => r.pay_method === "cash")),
    },
  ]);

  // Program x Semester x Section matrix
  summaryWs.addRow({});
  summaryWs.addRow({ metric: "Class Breakdown", value: "Non-Rejected Count" });
  const classCounts = new Map<string, number>();
  for (const r of nonRejected) {
    const key = `${r.program.toUpperCase()} - Sem ${r.semester} (${r.section})`;
    classCounts.set(key, (classCounts.get(key) ?? 0) + 1);
  }
  for (const [k, v] of Array.from(classCounts.entries()).sort()) {
    summaryWs.addRow({ metric: sanitizeCell(k), value: v });
  }

  // 2. CR_GR Cash Summary
  const crWs = wb.addWorksheet("CR_GR Cash Summary");
  crWs.columns = [
    { header: "Name", key: "name", width: 24 },
    { header: "Role", key: "role", width: 10 },
    { header: "Email", key: "email", width: 28 },
    { header: "Assigned Class/Section", key: "cls", width: 22 },
    { header: "Students Submitted", key: "submitted", width: 18 },
    { header: "Approved", key: "approved", width: 12 },
    { header: "Pending", key: "pending", width: 12 },
    { header: "Total Cash Collected (PKR)", key: "collected", width: 24 },
    { header: "Cash Handed Over (PKR)", key: "handed", width: 22 },
    { header: "Outstanding Cash (PKR)", key: "outstanding", width: 22 },
  ];

  const crStaff = staff.filter((s) => s.role === "cr" || s.role === "gr");
  for (const s of crStaff) {
    const crRegs = regs.filter(
      (r) => r.collected_by_staff_id === s.user_id && r.status !== "rejected"
    );
    const collected = sumAmount(crRegs);
    const handed = handoverRows
      .filter((h) => h.cr_gr_staff_id === s.user_id)
      .reduce((acc, h) => acc + (h.amount || 0), 0);
    crWs.addRow({
      name: sanitizeCell(s.full_name),
      role: s.role.toUpperCase(),
      email: sanitizeCell(s.email),
      cls: `${(s.assigned_program ?? "").toUpperCase()} Sem ${s.assigned_semester ?? ""} (${s.assigned_section ?? ""})`,
      submitted: crRegs.length,
      approved: crRegs.filter((r) => r.status === "approved").length,
      pending: crRegs.filter((r) => r.status === "pending").length,
      collected,
      handed,
      outstanding: collected - handed,
    });
  }

  // Helper to populate registration sheets
  const buildRegSheet = (title: string, rows: typeof regs) => {
    const ws = wb.addWorksheet(title);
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
      { header: "Amount (PKR)", key: "amount", width: 14 },
      { header: "TRX ID", key: "trxId", width: 20, style: { numFmt: "@" } },
      { header: "Duplicate Flag", key: "dup", width: 14 },
      { header: "Status", key: "status", width: 14 },
      { header: "Verified By", key: "verifiedBy", width: 22 },
      { header: "Checked In", key: "checkedIn", width: 14 },
    ];
    for (const r of rows) {
      const source =
        r.pay_method === "cash"
          ? staffById.get(r.collected_by_staff_id ?? "")?.full_name ?? "CR"
          : accountById.get(r.paid_to_account_id ?? "")?.label ?? r.pay_method;
      const verifier = r.verified_by
        ? staffById.get(r.verified_by)?.full_name ?? r.verified_by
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
      });
    }
    return ws;
  };

  // 3. All Registrations
  buildRegSheet("All Registrations", regs);

  // 4. Payments Reconciliation
  const payWs = wb.addWorksheet("Payments Reconciliation");
  payWs.columns = [
    { header: "Method", key: "method", width: 14 },
    { header: "TRX ID", key: "trxId", width: 20, style: { numFmt: "@" } },
    { header: "Amount", key: "amount", width: 12 },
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

  // 5-7. Filtered status sheets
  buildRegSheet("Approved", approved);
  buildRegSheet("Pending", pending);
  buildRegSheet("Rejected & Resubmit", [...rejected, ...resubmit]);

  // 8. By Class
  const byClassWs = wb.addWorksheet("By Class");
  byClassWs.columns = [
    { header: "Program", key: "program", width: 10 },
    { header: "Semester", key: "semester", width: 10 },
    { header: "Section", key: "section", width: 10 },
    { header: "Reg ID", key: "regId", width: 20, style: { numFmt: "@" } },
    { header: "Full Name", key: "fullName", width: 24 },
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
      staff: sanitizeCell(staffById.get(s.staff_id ?? "")?.full_name ?? s.staff_id),
      details: sanitizeCell(s.details),
    });
  }

  // 10. Scans By Scanner
  const byScannerWs = wb.addWorksheet("Scans By Scanner");
  byScannerWs.columns = [
    { header: "Scanner Name", key: "name", width: 26 },
    { header: "Email", key: "email", width: 28 },
    { header: "Valid Check-Ins", key: "valid", width: 16 },
    { header: "Duplicates", key: "duplicate", width: 14 },
    { header: "Invalid / Not Allowed", key: "rejected", width: 20 },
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
      email: st.email,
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
      name: st?.full_name ?? s.staff_id,
      email: st?.email ?? "",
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
    byScannerWs.addRow({
      name: sanitizeCell(row.name),
      email: sanitizeCell(row.email),
      valid: row.valid,
      duplicate: row.duplicate,
      rejected: row.rejected,
      inspect: row.inspect,
      total: row.total,
    });
  }

  // 11. CR Settlements (cr_transfers)
  const transferWs = wb.addWorksheet("CR Settlements");
  transferWs.columns = [
    { header: "CR Name", key: "crName", width: 24 },
    { header: "Amount (PKR)", key: "amount", width: 15 },
    { header: "Method", key: "method", width: 14 },
    { header: "TRX ID", key: "trxId", width: 20, style: { numFmt: "@" } },
    { header: "Status", key: "status", width: 14 },
    { header: "CR Notes", key: "notes", width: 28 },
    { header: "Admin Notes", key: "adminNotes", width: 28 },
    { header: "Submitted At (PKT)", key: "createdAt", width: 22 },
    { header: "Reviewed At (PKT)", key: "reviewedAt", width: 22 },
  ];
  for (const t of transferRows) {
    transferWs.addRow({
      crName: sanitizeCell(staffById.get(t.cr_staff_id)?.full_name ?? t.cr_staff_id),
      amount: t.amount,
      method: t.transfer_method.toUpperCase(),
      trxId: sanitizeCell(t.trx_id),
      status: t.status.toUpperCase(),
      notes: sanitizeCell(t.notes),
      adminNotes: sanitizeCell(t.admin_notes),
      createdAt: formatKarachi(t.created_at),
      reviewedAt: formatKarachi(t.reviewed_at),
    });
  }

  // Apply AWKUM CS Department styling across every worksheet
  for (const ws of wb.worksheets) {
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (ws.columnCount > 0) {
      ws.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: ws.columnCount },
      };
    }

    const headerRow = ws.getRow(1);
    headerRow.height = 26;
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF0F172A" },
      };
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.alignment = { vertical: "middle", horizontal: "left" };
      cell.border = {
        bottom: { style: "medium", color: { argb: "FFF97316" } },
      };
    });

    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      row.height = 20;
      const isEven = rowNumber % 2 === 0;
      row.eachCell((cell) => {
        if (isEven) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFFAF8F5" },
          };
        }
        cell.border = {
          bottom: { style: "thin", color: { argb: "FFE7DFD4" } },
        };
        cell.alignment = { vertical: "middle" };
        if (typeof cell.value === "number" && cell.numFmt !== "@") {
          const colHeader = String(ws.getRow(1).getCell(cell.col).value ?? "");
          if (colHeader.includes("PKR") || colHeader === "Amount") {
            cell.numFmt = '#,##0 "PKR"';
          }
        }
      });
    });
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
