"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import JSZip from "jszip";
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Bell,
  Bold,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileCheck2,
  List,
  ListOrdered,
  Loader2,
  MessageSquare,
  PackageCheck,
  Receipt,
  RotateCcw,
  ScanSearch,
  Search,
  Send,
  Smartphone,
  Upload,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button, Card, Input, LoadMoreControls, Modal, useToast } from "@/components/ui";
import { CameraCaptureModal } from "@/components/ui/CameraCaptureModal";
import { AdminReceiptReadout } from "@/components/ai/AdminReceiptReadout";
import { AiDraftAssistant } from "@/components/ai/AiDraftAssistant";
import { CrGrReportsPanel } from "@/components/admin/CrGrReportsPanel";
import { compressImageClient } from "@/lib/client/compress-image";
import { parseTransferNotes } from "@/lib/format/transfer-notes";
import { compareByLatestRequestDesc } from "@/lib/admin/sort-cr-requests";
import { formatCooldownRemaining } from "@/lib/notifications/cooldown";

export interface DirectMessageHistoryItem {
  id: string;
  messageNumber: number;
  title: string;
  message: string;
  priority: "normal" | "urgent";
  senderName: string;
  at: string;
  seen?: boolean;
  seenAt?: string | null;
}

export interface CrCashSummaryItem {
  userId: string;
  fullName: string;
  role: "cr" | "gr";
  classLabel: string;
  totalStudents: number;
  approvedCount?: number;
  pendingCount?: number;
  resubmitCount?: number;
  rejectedCount?: number;
  students?: Array<{
    id: string;
    regId: string;
    fullName: string;
    status: string;
    amount: number;
    payMethod: string;
  }>;
  photoReadyPendingIds: string[];
  collected: number;
  handedOver: number;
  settledCash?: number;
  settledOnline?: number;
  availableCredit: number;
  outstanding: number;
  ownFeeStatus?: "due" | "pending_verification" | "verified";
  latestRequestAt?: string | null;
  pendingTransfers: Array<{
    id: string;
    amount: number;
    transferMethod: "cash" | "easypaisa" | "jazzcash" | "bank";
    trxId: string | null;
  }>;
  sentMessages?: DirectMessageHistoryItem[];
}

export interface AdminCrTransferItem {
  id: string;
  crStaffId: string;
  crName: string;
  amount: number;
  transferMethod: "cash" | "easypaisa" | "jazzcash" | "bank";
  trxId: string | null;
  notes: string | null;
  isOwnFee?: boolean;
  status: "pending" | "approved" | "rejected";
  adminNotes: string | null;
  createdAt: string;
  receiptUrl: string | null;
  adminReceiptUrl: string | null;
  pendingStudents: Array<{
    id: string;
    fullName: string;
    phone: string;
    cnic: string | null;
    amount: number;
  }>;
}

export interface PassesHandoverItem {
  userId: string;
  fullName: string;
  role: "cr" | "gr";
  classLabel: string;
  approvedPassCount: number;
  approvedRegistrationIds?: string[];
  zipDownloadedAt: string | null;
  handedOver: boolean;
  handedOverAt: string | null;
  handedOverByName: string | null;
  handedOverCount: number;
  needsExtraPasses: boolean;
  extraPassCount: number;
}

function extractSlipIssueFlag(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const match = notes.match(/\[Slip Issue:\s*([^\]]+)\]/i);
  return match?.[1]?.trim() || null;
}

function isPngBufferBelow4K(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 24) return true;
  const view = new DataView(buf);
  const isPng =
    view.getUint8(0) === 0x89 &&
    view.getUint8(1) === 0x50 &&
    view.getUint8(2) === 0x4e &&
    view.getUint8(3) === 0x47;
  if (!isPng) return true;
  return view.getUint32(16, false) < 3200;
}

function safePassFileSegment(name: string): string {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Student"
  );
}

function formatPktDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-PK", {
      timeZone: "Asia/Karachi",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

interface DirectMessagePreset {
  id: string;
  label: string;
  priority: "normal" | "urgent";
  title: string;
  buildBody: (target: CrCashSummaryItem) => string;
}

const DIRECT_MESSAGE_PRESETS: DirectMessagePreset[] = [
  {
    id: "urgent_settlement",
    label: "Urgent Settlement",
    priority: "urgent",
    title: "Urgent Settlement Follow-Up",
    buildBody: (target) =>
      target.outstanding > 0
        ? `Assalam-o-Alaikum ${target.fullName}, please settle your pending ${target.outstanding.toLocaleString()} PKR class collection with Admin at your earliest convenience so your students' verification and passes are not delayed.`
        : `Assalam-o-Alaikum ${target.fullName}, please complete your pending settlement and own fee submission at your earliest convenience so your class records stay cleared.`,
  },
  {
    id: "missing_proof",
    label: "Missing Proof / TRX",
    priority: "urgent",
    title: "Receipt / TRX Verification Needed",
    buildBody: (target) =>
      `Assalam-o-Alaikum ${target.fullName}, kindly upload or re-check a clear payment receipt screenshot and accurate Transaction ID (TRX) in your Transfer History so Admin can verify your request right away.`,
  },
  {
    id: "passes_unlocked",
    label: "Passes Ready",
    priority: "normal",
    title: "Passes Ready for Download",
    buildBody: (target) =>
      `Assalam-o-Alaikum ${target.fullName}, your approved passes are ready. Please check your Passes tab to download QR Entry Passes for your verified students (${target.classLabel}) and share event reminders.`,
  },
  {
    id: "deadline_cutoff",
    label: "Deadline Reminder",
    priority: "urgent",
    title: "Section Collection Deadline Reminder",
    buildBody: (target) =>
      `Assalam-o-Alaikum ${target.fullName}, kindly finalize all pending student registrations and submit collected funds before today's cutoff so ${target.classLabel} passes are processed on time.`,
  },
  {
    id: "appreciation",
    label: "Thank You / Verified",
    priority: "normal",
    title: "Records Confirmed — Thank You",
    buildBody: (target) =>
      `Assalam-o-Alaikum ${target.fullName}, thank you for your prompt coordination and clean records for ${target.classLabel}! Keep checking your Notification Bell for event-day updates.`,
  },
  {
    id: "quick_checklist",
    label: "Settlement Checklist",
    priority: "normal",
    title: "Quick Action Checklist",
    buildBody: (target) =>
      `Assalam-o-Alaikum ${target.fullName}, please complete these steps for **${target.classLabel}**:\n1. Verify all paid student entries in your ledger\n2. Submit any remaining **${target.outstanding.toLocaleString()} PKR** via Cash Handover or EasyPaisa/Bank\n3. Reply in Transfer notes with your Transaction ID if paying online`,
  },
  {
    id: "issue_resolved",
    label: "Issue Resolved",
    priority: "normal",
    title: "Settlement & Records Updated",
    buildBody: (target) =>
      `Assalam-o-Alaikum ${target.fullName}, we have reviewed your latest update for **${target.classLabel}** and updated your ledger.\n- **Collected:** ${target.collected.toLocaleString()} PKR\n- **Remaining Balance:** ${target.outstanding.toLocaleString()} PKR\n\nThank you for staying on top of your section!`,
  },
];

export function CashHandoverClient({
  rows,
  recentHandovers,
  transfers,
  initialDueCooldowns = {},
  initialCrPassesEnabled,
  isSuperAdmin = false,
  initialPassesHandoverRows = [],
  initialGlobalZipDownloadedAt = null,
  initialDownloadedPassIds = [],
}: {
  rows: CrCashSummaryItem[];
  recentHandovers: Array<{
    id: string;
    crName: string;
    amount: number;
    notes: string | null;
    handedOverAt: string;
  }>;
  transfers: AdminCrTransferItem[];
  initialDueCooldowns?: Record<string, number>;
  initialCrPassesEnabled: boolean;
  isSuperAdmin?: boolean;
  initialPassesHandoverRows?: PassesHandoverItem[];
  initialGlobalZipDownloadedAt?: string | null;
  initialDownloadedPassIds?: string[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [crPassesEnabled, setCrPassesEnabled] = useState(
    initialCrPassesEnabled
  );
  const [togglingPasses, setTogglingPasses] = useState(false);

  const [approvingCrId, setApprovingCrId] = useState<string | null>(null);

  // CR Transfer review modal
  const [reviewTransfer, setReviewTransfer] =
    useState<AdminCrTransferItem | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [adminReceiptPath, setAdminReceiptPath] = useState<string | null>(null);
  const [adminReceiptInfo, setAdminReceiptInfo] = useState<{
    previewUrl: string;
  } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [uploadingReceiptSource, setUploadingReceiptSource] = useState<
    "camera" | "gallery" | null
  >(null);
  const [reviewingTransfer, setReviewingTransfer] = useState<
    "approve" | "reject" | null
  >(null);

  useEffect(() => {
    setAdminReceiptInfo((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, [reviewTransfer?.id]);

  const [activeTab, setActiveTab] = useState<"cards" | "reports" | "requests" | "passes">("cards");
  const [passesRows, setPassesRows] = useState<PassesHandoverItem[]>(
    initialPassesHandoverRows
  );
  const [downloadedPassIds, setDownloadedPassIds] = useState<string[]>(
    initialDownloadedPassIds
  );
  const downloadedIdsSet = useMemo(
    () => new Set(downloadedPassIds),
    [downloadedPassIds]
  );
  const [globalZipDownloadedAt, setGlobalZipDownloadedAt] = useState<string | null>(
    initialGlobalZipDownloadedAt
  );
  const [passesFilter, setPassesFilter] = useState<
    "all" | "has_new" | "all_downloaded" | "pending" | "handed_over" | "needs_extra"
  >("all");
  const [passesSearch, setPassesSearch] = useState("");
  const [handoverBusy, setHandoverBusy] = useState<{
    userId: string;
    action: "save" | "undo";
  } | null>(null);
  const [downloadingZipKey, setDownloadingZipKey] = useState<string | null>(null);
  const [passesDownloadError, setPassesDownloadError] = useState<string | null>(null);
  const [zipProgress, setZipProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorScopeItem, setInspectorScopeItem] =
    useState<PassesHandoverItem | null>(null);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<"new" | "downloaded" | "all">("new");
  const [inspectorSearch, setInspectorSearch] = useState("");
  const [inspectorBusyId, setInspectorBusyId] = useState<string | null>(null);
  const [downloadingSingleId, setDownloadingSingleId] = useState<string | null>(null);
  const [inspectorStudents, setInspectorStudents] = useState<
    Array<{
      id: string;
      regId: string;
      fullName: string;
      program: string;
      semester: number;
      section: string;
      crStaffId: string | null;
      crName: string;
      approvedAt: string;
      downloaded: boolean;
      readyUrl?: string | null;
    }>
  >([]);
  const [handoverModalItem, setHandoverModalItem] =
    useState<PassesHandoverItem | null>(null);
  const [handoverModalLoading, setHandoverModalLoading] = useState(false);
  const [handoverStudents, setHandoverStudents] = useState<
    Array<{
      id: string;
      regId: string;
      fullName: string;
      program: string;
      semester: number;
      section: string;
    }>
  >([]);
  const [handoverSelectedIds, setHandoverSelectedIds] = useState<string[]>([]);
  const [transfersVisible, setTransfersVisible] = useState(transfers.length || 50);
  const [ledgerVisible, setLedgerVisible] = useState(recentHandovers.length || 50);
  const [requestSearch, setRequestSearch] = useState("");
  const [requestStatusFilter, setRequestStatusFilter] = useState<
    "all" | "pending" | "approved" | "rejected"
  >("all");
  const [requestMethodFilter, setRequestMethodFilter] = useState<
    "all" | "cash" | "online" | "has_receipt"
  >("all");
  const [requestCrFilter, setRequestCrFilter] = useState<string>("all");
  const [scanModalTransfer, setScanModalTransfer] =
    useState<AdminCrTransferItem | null>(null);
  const [notifyingAllDue, setNotifyingAllDue] = useState(false);
  const [notifyingCrId, setNotifyingCrId] = useState<string | null>(null);
  const [dueCooldowns, setDueCooldowns] =
    useState<Record<string, number>>(initialDueCooldowns);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Targeted direct message composer state (strictly separate from 6h due cooldown)
  const [dmTarget, setDmTarget] = useState<CrCashSummaryItem | null>(null);
  const [dmTitle, setDmTitle] = useState("");
  const [dmMessage, setDmMessage] = useState("");
  const [dmPriority, setDmPriority] = useState<"normal" | "urgent">("normal");
  const [dmSending, setDmSending] = useState(false);
  const dmTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [cardSearch, setCardSearch] = useState("");
  const [expandedDmCards, setExpandedDmCards] = useState<Record<string, boolean>>({});
  const [expandedTxCards, setExpandedTxCards] = useState<Record<string, boolean>>({});
  const [expandedNameCards, setExpandedNameCards] = useState<Record<string, boolean>>({});
  const [extraDmByCr, setExtraDmByCr] = useState<Record<string, DirectMessageHistoryItem[]>>({});
  const [receiptPreview, setReceiptPreview] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [receiptZoom, setReceiptZoom] = useState(1);

  function openReceiptPopup(url: string, title: string, subtitle?: string) {
    setReceiptPreview({ url, title, subtitle });
    setReceiptZoom(1);
  }

  function openDirectMessageModal(target: CrCashSummaryItem) {
    setDmTarget(target);
    setDmTitle("");
    setDmMessage("");
    setDmPriority("normal");
  }

  function applyDmFormatting(mode: "bold" | "bullets" | "numbers") {
    const el = dmTextareaRef.current;
    const text = dmMessage;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const selected = text.slice(start, end);

    let replacement = "";
    let cursorOffset = 0;

    if (mode === "bold") {
      if (selected.trim()) {
        replacement = `**${selected}**`;
        cursorOffset = start + replacement.length;
      } else {
        replacement = "**bold text**";
        cursorOffset = start + replacement.length;
      }
    } else if (mode === "bullets") {
      const source = selected.trim() ? selected : "Key point";
      const lines = source
        .split(/\r?\n/)
        .map((line) => (line.trimStart().startsWith("- ") ? line : `- ${line.trim()}`));
      replacement =
        (start > 0 && text[start - 1] !== "\n" ? "\n" : "") + lines.join("\n");
      cursorOffset = start + replacement.length;
    } else {
      const source = selected.trim() ? selected : "First step\nSecond step";
      const lines = source
        .split(/\r?\n/)
        .map((line, idx) =>
          /^\d+\.\s/.test(line.trimStart()) ? line : `${idx + 1}. ${line.trim()}`
        );
      replacement =
        (start > 0 && text[start - 1] !== "\n" ? "\n" : "") + lines.join("\n");
      cursorOffset = start + replacement.length;
    }

    const updated = (text.slice(0, start) + replacement + text.slice(end)).slice(0, 1000);
    setDmMessage(updated);
    requestAnimationFrame(() => {
      if (!dmTextareaRef.current) return;
      dmTextareaRef.current.focus();
      const pos = Math.min(cursorOffset, updated.length);
      dmTextareaRef.current.setSelectionRange(pos, pos);
    });
  }

  function applyDirectMessagePreset(preset: DirectMessagePreset) {
    if (!dmTarget) return;
    setDmTitle(preset.title);
    setDmMessage(preset.buildBody(dmTarget));
    setDmPriority(preset.priority);
  }

  async function handleSendDirectMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!dmTarget) return;
    const cleanMsg = dmMessage.trim();
    if (cleanMsg.length < 3) {
      pushToast("Please select a preset or enter at least 3 characters.", "error");
      return;
    }

    setDmSending(true);
    try {
      const res = await fetch("/api/admin/cr-direct-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crStaffId: dmTarget.userId,
          title: dmTitle.trim() || undefined,
          message: cleanMsg,
          priority: dmPriority,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        sentMessage?: {
          messageNumber: number;
          title: string;
          message: string;
          priority: "normal" | "urgent";
          senderName: string;
          at: string;
        };
      } | null;

      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Could not send direct message.", "error");
        return;
      }

      if (json.sentMessage) {
        const createdItem: DirectMessageHistoryItem = {
          id: `local-${Date.now()}`,
          ...json.sentMessage,
        };
        setExtraDmByCr((prev) => ({
          ...prev,
          [dmTarget.userId]: [createdItem, ...(prev[dmTarget.userId] ?? [])],
        }));
        setExpandedDmCards((prev) => ({ ...prev, [dmTarget.userId]: true }));
      }

      pushToast(
        `Direct message #${json.sentMessage?.messageNumber ?? ""} sent privately to ${dmTarget.fullName}.`,
        "success"
      );
      setDmTarget(null);
      setDmTitle("");
      setDmMessage("");
      setDmPriority("normal");
    } catch {
      pushToast("Network error while sending direct message.", "error");
    } finally {
      setDmSending(false);
    }
  }

  useEffect(() => {
    setDueCooldowns(initialDueCooldowns);
  }, [initialDueCooldowns]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const sortedRows = useMemo(
    () =>
      [...rows].sort((a, b) =>
        compareByLatestRequestDesc(
          { latestRequestAt: a.latestRequestAt, fullName: a.fullName },
          { latestRequestAt: b.latestRequestAt, fullName: b.fullName }
        )
      ),
    [rows]
  );

  const filteredCardRows = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    if (!q) return sortedRows;
    return sortedRows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.classLabel.toLowerCase().includes(q) ||
        r.role.toLowerCase().includes(q) ||
        r.userId.toLowerCase().includes(q)
    );
  }, [sortedRows, cardSearch]);

  function getCardSentMessages(row: CrCashSummaryItem): DirectMessageHistoryItem[] {
    const extras = extraDmByCr[row.userId] ?? [];
    const base = row.sentMessages ?? [];
    const seenNums = new Set(extras.map((m) => m.messageNumber));
    return [...extras, ...base.filter((m) => !seenNums.has(m.messageNumber))];
  }

  const totalIntake = rows.reduce((sum, r) => sum + r.collected, 0);
  const totalCashSettled = rows.reduce((sum, r) => sum + (r.settledCash ?? 0), 0);
  const totalOnlineSettled = rows.reduce(
    (sum, r) => sum + (r.settledOnline ?? 0),
    0
  );
  const totalOutstanding = rows.reduce((sum, r) => sum + r.outstanding, 0);

  const pendingCount = transfers.filter((t) => t.status === "pending").length;
  const dueRows = rows.filter(
    (r) => r.outstanding > 0 || r.ownFeeStatus === "due"
  );
  const dueCrCount = dueRows.length;
  const eligibleDueRows = dueRows.filter((r) => {
    const until = dueCooldowns[r.userId];
    return !until || until <= nowMs;
  });
  const earliestCooldownMs = dueRows
    .map((r) => dueCooldowns[r.userId])
    .filter((v): v is number => Boolean(v && v > nowMs))
    .sort((a, b) => a - b)[0];
  const bulkCooldownRemaining = formatCooldownRemaining(
    earliestCooldownMs,
    nowMs
  );
  const PAGE_STEP = 25;
  const filteredTransfers = useMemo(() => {
    const q = requestSearch.trim().toLowerCase();
    return transfers.filter((t) => {
      if (requestStatusFilter !== "all" && t.status !== requestStatusFilter) {
        return false;
      }
      if (requestMethodFilter === "cash" && t.transferMethod !== "cash") {
        return false;
      }
      if (requestMethodFilter === "online" && t.transferMethod === "cash") {
        return false;
      }
      if (requestMethodFilter === "has_receipt" && !t.receiptUrl && !t.adminReceiptUrl) {
        return false;
      }
      if (requestCrFilter !== "all" && t.crStaffId !== requestCrFilter) {
        return false;
      }
      if (q) {
        const hit =
          t.crName.toLowerCase().includes(q) ||
          (t.trxId ?? "").toLowerCase().includes(q) ||
          String(t.amount).includes(q) ||
          (t.notes ?? "").toLowerCase().includes(q) ||
          (t.adminNotes ?? "").toLowerCase().includes(q) ||
          t.transferMethod.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [
    transfers,
    requestSearch,
    requestStatusFilter,
    requestMethodFilter,
    requestCrFilter,
  ]);
  const paginatedTransfers = filteredTransfers.slice(0, transfersVisible);

  const filteredHandovers = useMemo(() => {
    const q = requestSearch.trim().toLowerCase();
    return recentHandovers.filter((h) => {
      if (requestCrFilter !== "all") {
        const selectedCr = rows.find((r) => r.userId === requestCrFilter);
        if (selectedCr && h.crName !== selectedCr.fullName) return false;
      }
      if (q) {
        const hit =
          h.crName.toLowerCase().includes(q) ||
          String(h.amount).includes(q) ||
          (h.notes ?? "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [recentHandovers, requestSearch, requestCrFilter, rows]);
  const paginatedHandovers = filteredHandovers.slice(0, ledgerVisible);

  async function handleNotifyDueCrs(
    mode: "all_due" | "single",
    crStaffId?: string,
    crName?: string
  ) {
    if (mode === "all_due") {
      setNotifyingAllDue(true);
    } else if (crStaffId) {
      setNotifyingCrId(crStaffId);
    }
    try {
      const res = await fetch("/api/admin/notify-due-crs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "single" ? { mode: "single", crStaffId } : { mode: "all_due" }
        ),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        notifiedCount?: number;
        cooldownUntilByCr?: Record<string, number>;
        error?: string;
        message?: string;
      } | null;
      if (json?.cooldownUntilByCr) {
        setDueCooldowns((prev) => ({
          ...prev,
          ...json.cooldownUntilByCr,
        }));
      }
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Could not send due notification.", "error");
        return;
      }
      if (mode === "single") {
        pushToast(`Due payment reminder sent to ${crName ?? "account"}.`, "success");
      } else if ((json.notifiedCount ?? 0) === 0) {
        pushToast(json.message ?? "All CRs & GRs are already cleared.", "info");
      } else {
        pushToast(
          `Payment due reminder sent to ${json.notifiedCount} CR/GR account${
            json.notifiedCount === 1 ? "" : "s"
          }.`,
          "success"
        );
      }
      router.refresh();
    } finally {
      setNotifyingAllDue(false);
      setNotifyingCrId(null);
    }
  }

  async function handleBatchApproveCr(row: CrCashSummaryItem) {
    if (row.photoReadyPendingIds.length === 0) return;
    setApprovingCrId(row.userId);
    try {
      let approved = 0;
      for (let i = 0; i < row.photoReadyPendingIds.length; i += 8) {
        const chunk = row.photoReadyPendingIds.slice(i, i + 8);
        const res = await fetch("/api/admin/approve-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: chunk }),
        });
        const json = (await res.json().catch(() => null)) as {
          succeeded?: string[];
        } | null;
        approved += json?.succeeded?.length ?? 0;
      }
      pushToast(
        `Approved ${approved} cash students for ${row.fullName}.`,
        "success"
      );
      router.refresh();
    } finally {
      setApprovingCrId(null);
    }
  }

  async function handleAdminReceiptUpload(
    file: File | undefined,
    source: "camera" | "gallery"
  ) {
    if (!file) return;
    setUploadingReceiptSource(source);
    try {
      const compressed = await compressImageClient(file, {
        maxLongEdge: 1440,
        quality: 0.82,
        maxBytes: 600 * 1024,
        centerFace: false,
      });
      const fd = new FormData();
      fd.set("purpose", "receipt");
      fd.set("file", compressed);

      const res = await fetch("/api/upload-url", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        path?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.path) {
        pushToast(json?.error ?? "Admin receipt upload failed.", "error");
        return;
      }
      setAdminReceiptPath(json.path);
      const previewUrl = URL.createObjectURL(compressed);
      setAdminReceiptInfo((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { previewUrl };
      });
      const kb = Math.max(1, Math.round(compressed.size / 1024));
      pushToast(`Admin return receipt attached (${kb} KB).`, "success");
    } finally {
      setUploadingReceiptSource(null);
    }
  }

  async function handleReviewTransfer(decision: "approve" | "reject") {
    if (!reviewTransfer) return;
    setReviewingTransfer(decision);
    try {
      const res = await fetch("/api/admin/cr-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transferId: reviewTransfer.id,
          decision,
          adminNotes: reviewNotes.trim() || null,
          adminReceiptPath,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        approvedStudentsCount?: number;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Transfer review failed.", "error");
        return;
      }
      pushToast(
        decision === "approve"
          ? `Approved ${reviewTransfer.amount.toLocaleString()} PKR from ${reviewTransfer.crName}${json.approvedStudentsCount ? ` & approved ${json.approvedStudentsCount} student(s)` : ""}.`
          : `Rejected transfer from ${reviewTransfer.crName}.`,
        "success"
      );
      setReviewTransfer(null);
      setReviewNotes("");
      setAdminReceiptPath(null);
      router.refresh();
    } finally {
      setReviewingTransfer(null);
    }
  }

  async function handleToggleCrPasses() {
    const next = !crPassesEnabled;
    setTogglingPasses(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_cr_passes", enabled: next }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Failed to update CR pass release.", "error");
        return;
      }
      setCrPassesEnabled(next);
      pushToast(
        next
          ? "Pass downloads unlocked for all CR & GR portals!"
          : "Pass downloads locked.",
        "success"
      );
      router.refresh();
    } finally {
      setTogglingPasses(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            CR &amp; GR Cash Handover &amp; Settlement Ledger
          </h1>
          <p className="text-sm text-slate-600">
            Track collected cash vs handed over amounts per CR/GR, approve
            settlements with return receipts, and verify collected students.
          </p>
        </div>

        <div
          className={`${
            isSuperAdmin
              ? "grid grid-cols-2 sm:flex sm:flex-nowrap"
              : "flex"
          } items-center gap-2 w-full sm:w-auto shrink-0`}
        >
          <Button
            type="button"
            size="md"
            variant="secondary"
            loading={notifyingAllDue}
            disabled={eligibleDueRows.length === 0}
            title={
              dueCrCount === 0
                ? "All CRs & GRs are cleared"
                : eligibleDueRows.length === 0 && bulkCooldownRemaining
                  ? `6h cooldown active · Next due notify in ${bulkCooldownRemaining}`
                  : `Notify ${eligibleDueRows.length} due CR/GR${eligibleDueRows.length === 1 ? "" : "s"}`
            }
            onClick={() => handleNotifyDueCrs("all_due")}
            className="w-full sm:w-auto px-2.5 sm:px-4 text-xs sm:text-sm whitespace-nowrap shrink-0"
          >
            <Bell className="h-4 w-4 text-orange-600 shrink-0" />
            <span className="truncate">
              Notify Due ({eligibleDueRows.length})
            </span>
          </Button>
          {isSuperAdmin && (
            <Button
              type="button"
              size="md"
              variant={crPassesEnabled ? "secondary" : "primary"}
              loading={togglingPasses}
              onClick={handleToggleCrPasses}
              className="w-full sm:w-auto px-2.5 sm:px-4 text-xs sm:text-sm whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {crPassesEnabled ? "Passes: Unlocked" : "Unlock Passes"}
              </span>
            </Button>
          )}
        </div>
      </div>

      {/* Aggregate Cash vs Online Breakdown Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3 sm:px-3.5 sm:py-2.5 shadow-xs min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 truncate">
            Total CR/GR Intake
          </p>
          <p className="mt-0.5 font-mono-code text-[15px] sm:text-lg font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
            {totalIntake.toLocaleString()}{" "}
            <span className="text-[10.5px] sm:text-[11px] font-semibold">PKR</span>
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3 sm:px-3.5 sm:py-2.5 shadow-xs min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-amber-800 inline-flex items-center gap-1 max-w-full truncate">
            <Banknote className="h-3 w-3 text-amber-700 shrink-0" />
            <span className="truncate">Cash Settled</span>
          </p>
          <p className="mt-0.5 font-mono-code text-[15px] sm:text-lg font-extrabold text-amber-900 whitespace-nowrap tabular-nums">
            {totalCashSettled.toLocaleString()}{" "}
            <span className="text-[10.5px] sm:text-[11px] font-semibold">PKR</span>
          </p>
        </div>
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3 sm:px-3.5 sm:py-2.5 shadow-xs min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-indigo-800 inline-flex items-center gap-1 max-w-full truncate">
            <Smartphone className="h-3 w-3 text-indigo-700 shrink-0" />
            <span className="truncate">Online (JazzCash / EP)</span>
          </p>
          <p className="mt-0.5 font-mono-code text-[15px] sm:text-lg font-extrabold text-indigo-900 whitespace-nowrap tabular-nums">
            {totalOnlineSettled.toLocaleString()}{" "}
            <span className="text-[10.5px] sm:text-[11px] font-semibold">PKR</span>
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-3 sm:px-3.5 sm:py-2.5 shadow-xs min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-rose-800 truncate">
            Balance Due
          </p>
          <p className="mt-0.5 font-mono-code text-[15px] sm:text-lg font-extrabold text-rose-700 whitespace-nowrap tabular-nums">
            {totalOutstanding.toLocaleString()}{" "}
            <span className="text-[10.5px] sm:text-[11px] font-semibold">PKR</span>
          </p>
        </div>
      </div>

      {/* 4-Tab Switcher */}
      <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-[#e7dfd4] bg-white p-1.5 shadow-xs">
        {(
          [
            {
              id: "cards",
              shortLabel: `CR/GR (${rows.length})`,
              label: `CR & GR Cards (${rows.length})`,
            },
            {
              id: "reports",
              shortLabel: `Reports`,
              label: `Reports (${rows.length})`,
            },
            {
              id: "requests",
              shortLabel: `Requests (${transfers.length})`,
              label: `Payment Requests (${transfers.length})`,
              badge: pendingCount,
            },
            {
              id: "passes",
              shortLabel: `Passes (${passesRows.filter((p) => p.handedOver).length}/${passesRows.length})`,
              label: `Passes (${passesRows.filter((p) => p.handedOver).length}/${passesRows.length})`,
              badge: passesRows.filter((p) => p.needsExtraPasses).length,
            },
          ] as const
        ).map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[44px] rounded-xl px-2 text-xs sm:text-sm font-bold transition-colors active:scale-[0.97] cursor-pointer ${
                active
                  ? "bg-orange-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <span className="inline-flex items-center justify-center gap-1.5 max-w-full">
                <span className="sm:hidden truncate">{t.shortLabel}</span>
                <span className="hidden sm:inline truncate">{t.label}</span>
                {"badge" in t && t.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono-code text-[10px] font-extrabold shrink-0 ${
                      active
                        ? "bg-white text-orange-700"
                        : "bg-orange-600 text-white"
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Section-Wise CR & GR Reports Tab */}
      {activeTab === "reports" && <CrGrReportsPanel rows={rows} />}

      {/* Unified Payment Requests & History Tab */}
      {activeTab === "requests" && (
      <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Send className="h-4 w-4 text-orange-600" />
            CR Submitted Transfers ({filteredTransfers.length} of {transfers.length})
          </h2>
          {transfersVisible < filteredTransfers.length && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setTransfersVisible(filteredTransfers.length)}
            >
              Show All ({filteredTransfers.length})
            </Button>
          )}
        </div>

        {/* Search & Filter Bar for Requests & Ledger History */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={requestSearch}
              onChange={(e) => setRequestSearch(e.target.value)}
              placeholder="Search name, TRX ID, Reg ID, amount..."
              className="w-full min-h-[42px] rounded-xl border border-[#e7dfd4] bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          <select
            value={requestCrFilter}
            onChange={(e) => setRequestCrFilter(e.target.value)}
            aria-label="Filter requests by CR or GR"
            className="min-h-[42px] rounded-xl border border-[#e7dfd4] bg-white px-3 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          >
            <option value="all">All CRs &amp; GRs ({rows.length})</option>
            {sortedRows.map((r) => (
              <option key={r.userId} value={r.userId}>
                {r.fullName} ({r.role.toUpperCase()} · {r.classLabel})
              </option>
            ))}
          </select>

          <select
            value={requestStatusFilter}
            onChange={(e) =>
              setRequestStatusFilter(
                e.target.value as "all" | "pending" | "approved" | "rejected"
              )
            }
            aria-label="Filter requests by status"
            className="min-h-[42px] rounded-xl border border-[#e7dfd4] bg-white px-3 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending ({pendingCount})</option>
            <option value="approved">
              Approved ({transfers.filter((t) => t.status === "approved").length})
            </option>
            <option value="rejected">
              Rejected ({transfers.filter((t) => t.status === "rejected").length})
            </option>
          </select>

          <select
            value={requestMethodFilter}
            onChange={(e) =>
              setRequestMethodFilter(
                e.target.value as "all" | "cash" | "online" | "has_receipt"
              )
            }
            aria-label="Filter requests by method"
            className="min-h-[42px] rounded-xl border border-[#e7dfd4] bg-white px-3 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          >
            <option value="all">All Methods (Cash &amp; Online)</option>
            <option value="online">Online (JazzCash / EasyPaisa / Bank)</option>
            <option value="has_receipt">
              Uploaded Receipts Only ({transfers.filter((t) => Boolean(t.receiptUrl || t.adminReceiptUrl)).length})
            </option>
            <option value="cash">Cash Handover</option>
          </select>
        </div>

        {filteredTransfers.length === 0 ? (
          <p className="text-xs text-slate-500">
            {transfers.length === 0
              ? "No CR settlement transfers submitted yet."
              : "No payment requests match your search or filters."}
          </p>
        ) : (
          <div className="space-y-3">
            {paginatedTransfers.map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-extrabold text-slate-900">
                      {t.crName} · {t.amount.toLocaleString()} PKR
                    </p>
                    {t.isOwnFee && (
                      <span className="rounded-md border border-purple-200 bg-purple-50 px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase text-purple-800">
                        {rows.find((row) => row.userId === t.crStaffId)?.role === "gr"
                          ? "GR OWN FEE"
                          : "CR OWN FEE"}
                      </span>
                    )}
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                        t.transferMethod === "cash"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-indigo-200 bg-indigo-50 text-indigo-800"
                      }`}
                    >
                      {t.transferMethod === "cash"
                        ? "CASH PAYMENT"
                        : `ONLINE · ${t.transferMethod.toUpperCase()}`}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                        t.status === "approved"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : t.status === "rejected"
                            ? "border-rose-200 bg-rose-50 text-rose-700"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Submitted: {formatPktDateTime(t.createdAt)} (PKT)
                  </p>
                  {t.trxId && (
                    <p className="font-mono-code text-slate-600">TRX: {t.trxId}</p>
                  )}
                  {(() => {
                    const parsed = parseTransferNotes(t.notes);
                    const slipIssue = extractSlipIssueFlag(t.notes);
                    return (
                      <>
                        {slipIssue && (
                          <div className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900">
                            <span>Slip Issue Flagged: {slipIssue}</span>
                          </div>
                        )}
                        {parsed.cleanNote && (
                          <p className="text-slate-600 break-words">
                            {parsed.cleanNote.replace(/\[Slip Issue:\s*[^\]]+\]/gi, "").trim()}
                          </p>
                        )}
                        {parsed.studentCodes.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[11px] font-semibold text-slate-500">
                              Reg ID:
                            </span>
                            {parsed.studentCodes.map((code) => (
                              <span
                                key={code}
                                className="rounded-md border border-[#e2d8ca] bg-white px-1.5 py-0.5 font-mono-code text-[10px] font-bold text-slate-700"
                              >
                                {code}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                  {t.adminNotes && (
                    <p className="text-slate-700">
                      <strong>Admin Note:</strong> {t.adminNotes}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {t.receiptUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          openReceiptPopup(
                            t.receiptUrl!,
                            `${t.crName} — ${t.amount.toLocaleString()} PKR`,
                            `${t.transferMethod.toUpperCase()}${t.trxId ? ` · TRX: ${t.trxId}` : ""} · ${formatPktDateTime(t.createdAt)} PKT`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 py-1 font-semibold text-slate-700 hover:border-orange-300 cursor-pointer"
                      >
                        <ZoomIn className="h-3 w-3 text-orange-600" />
                        View CR Receipt
                      </button>
                    )}
                    {t.receiptUrl && (
                      <button
                        type="button"
                        onClick={() => setScanModalTransfer(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 hover:bg-orange-100 px-2.5 py-1 font-bold text-[#c2410c] cursor-pointer"
                      >
                        <ScanSearch className="h-3 w-3" />
                        AI Scan / Verify TRX
                      </button>
                    )}
                    {t.adminReceiptUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          openReceiptPopup(
                            t.adminReceiptUrl!,
                            `Admin Return Receipt — ${t.crName}`,
                            `${t.amount.toLocaleString()} PKR · ${formatPktDateTime(t.createdAt)} PKT`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 cursor-pointer"
                      >
                        <ZoomIn className="h-3 w-3" />
                        Admin Return Receipt
                      </button>
                    )}
                  </div>
                </div>

                {t.status === "pending" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setReviewTransfer(t);
                      setReviewNotes("");
                      setAdminReceiptPath(null);
                    }}
                  >
                    Review &amp; Upload Receipt
                  </Button>
                )}
              </div>
            ))}
            <LoadMoreControls
              totalItems={filteredTransfers.length}
              visibleCount={transfersVisible}
              step={PAGE_STEP}
              onLoadMore={() => setTransfersVisible((v) => v + PAGE_STEP)}
              onShowAll={() => setTransfersVisible(filteredTransfers.length)}
            />
          </div>
        )}
      </Card>

      {recentHandovers.length > 0 && (
        <Card className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Banknote className="h-4 w-4 text-orange-600" />
              Verified Ledger Entries ({filteredHandovers.length} of {recentHandovers.length})
            </h2>
            {ledgerVisible < filteredHandovers.length && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setLedgerVisible(filteredHandovers.length)}
              >
                Show All ({filteredHandovers.length})
              </Button>
            )}
          </div>
          <div className="divide-y divide-[#ede4d8] text-xs sm:text-sm">
            {paginatedHandovers.map((h) => (
              <div
                key={h.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">{h.crName}</p>
                  {(() => {
                    const parsed = parseTransferNotes(h.notes);
                    return (
                      <>
                        {parsed.cleanNote && (
                          <p className="text-xs text-slate-500 break-words">{parsed.cleanNote}</p>
                        )}
                        {parsed.studentCodes.length > 0 && (
                          <p className="font-mono-code text-[11px] text-slate-500 break-words">
                            Students: {parsed.studentCodes.join(", ")}
                          </p>
                        )}
                      </>
                    );
                  })()}
                </div>
                <div className="text-right">
                  <p className="font-extrabold text-emerald-700">
                    +{h.amount.toLocaleString()} PKR
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {formatPktDateTime(h.handedOverAt)} (PKT)
                  </p>
                </div>
              </div>
            ))}
          </div>
          <LoadMoreControls
            totalItems={filteredHandovers.length}
            visibleCount={ledgerVisible}
            step={PAGE_STEP}
            onLoadMore={() => setLedgerVisible((v) => v + PAGE_STEP)}
            onShowAll={() => setLedgerVisible(filteredHandovers.length)}
          />
        </Card>
      )}
      </div>
      )}

      {/* Per-CR Reconciliation Cards */}
      {activeTab === "cards" && (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search CR/GR by name, section, program, or ID..."
              value={cardSearch}
              onChange={(e) => setCardSearch(e.target.value)}
              className="pl-10"
            />
          </div>
          <p className="text-xs font-medium text-slate-500">
            Showing {filteredCardRows.length} of {sortedRows.length} CR/GR accounts · Sorted by latest request
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredCardRows.map((r) => {
          const sentMessages = getCardSentMessages(r);
          const dmExpanded = Boolean(expandedDmCards[r.userId]);
          const nameExpanded = Boolean(expandedNameCards[r.userId]);
          return (
          <Card
            key={r.userId}
            className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] p-4 sm:p-5 space-y-3.5"
          >
            <div className="space-y-1.5">
              {/* Row 1: Name (tap to expand) + CR/GR tag top-right */}
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedNameCards((prev) => ({
                      ...prev,
                      [r.userId]: !prev[r.userId],
                    }))
                  }
                  aria-expanded={nameExpanded}
                  title={nameExpanded ? "Tap to collapse name" : "Tap to reveal full name"}
                  className="group min-w-0 flex-1 text-left cursor-pointer focus:outline-none"
                >
                  <p className="text-[15px] sm:text-base font-extrabold text-slate-900 group-hover:text-orange-700 transition-colors min-w-0">
                    <span
                      className={
                        nameExpanded
                          ? "break-words whitespace-normal leading-snug block"
                          : "truncate block"
                      }
                    >
                      {r.fullName}
                    </span>
                  </p>
                </button>

                <Link
                  href={`/admin/cash/${r.userId}`}
                  title={`Open ${r.fullName}'s student ledger`}
                  className={`rounded-full border px-2 py-0.5 font-mono-code text-[9.5px] font-bold uppercase shrink-0 inline-flex items-center gap-1 transition-colors ${
                    r.role === "gr"
                      ? "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100"
                      : "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
                  }`}
                >
                  {r.role.toUpperCase()}
                  <ArrowUpRight className="h-3 w-3 shrink-0" />
                </Link>
              </div>

              {/* Row 2: Section / Program Details */}
              <div>
                <Link
                  href={`/admin/cash/${r.userId}`}
                  className="block text-[11.5px] sm:text-xs font-medium text-slate-500 hover:text-orange-700 whitespace-nowrap truncate"
                >
                  {r.classLabel} · {r.totalStudents} students
                </Link>
              </div>

              {/* Row 3: Own Fee + Settled + Bell + Message on one adaptive single line */}
              <div className="flex items-center justify-between gap-1.5 flex-nowrap min-w-0 pt-0.5">
                <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
                  {r.ownFeeStatus && (
                    <span
                      className={`rounded-full border px-1.5 sm:px-2 py-0.5 font-mono-code text-[8.5px] sm:text-[9.5px] font-bold uppercase whitespace-nowrap truncate min-w-0 ${
                        r.ownFeeStatus === "verified"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : r.ownFeeStatus === "pending_verification"
                            ? "border-blue-200 bg-blue-50 text-blue-700"
                            : "border-rose-200 bg-rose-50 text-rose-700"
                      }`}
                    >
                      {r.ownFeeStatus === "verified"
                        ? "Own Fee: OK"
                        : r.ownFeeStatus === "pending_verification"
                          ? "Own Fee: Pending"
                          : "Own Fee: Due"}
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold whitespace-nowrap shrink-0 ${
                      r.outstanding > 0
                        ? "border-orange-200 bg-orange-50 text-orange-800"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    {r.outstanding > 0 ? "Cash Due" : "Settled"}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(() => {
                    const hasDues = r.outstanding > 0 || r.ownFeeStatus === "due";
                    const cooldownRem = formatCooldownRemaining(
                      dueCooldowns[r.userId],
                      nowMs
                    );
                    const isLocked = !hasDues || Boolean(cooldownRem);
                    const busy = notifyingCrId === r.userId;
                    const tooltip = cooldownRem
                      ? `Cooldown active · Next notify in ${cooldownRem}`
                      : hasDues
                        ? r.ownFeeStatus === "due" && r.outstanding > 0
                          ? `Notify ${r.role.toUpperCase()} about own fee & ${r.outstanding.toLocaleString()} PKR remaining balance due`
                          : r.ownFeeStatus === "due"
                            ? `Notify ${r.role.toUpperCase()} about own fee due`
                            : `Notify ${r.role.toUpperCase()} about ${r.outstanding.toLocaleString()} PKR remaining balance due`
                        : r.ownFeeStatus === "pending_verification"
                          ? "Disabled — own fee pending verification & zero remaining dues"
                          : "Disabled — own fee cleared & zero remaining dues";
                    return (
                      <button
                        type="button"
                        disabled={isLocked || busy}
                        onClick={() =>
                          handleNotifyDueCrs("single", r.userId, r.fullName)
                        }
                        title={tooltip}
                        aria-label={tooltip}
                        className={`h-7 px-2 inline-flex items-center justify-center gap-1 rounded-full border text-[10px] font-bold transition-colors ${
                          !isLocked
                            ? "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 cursor-pointer"
                            : "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-70"
                        }`}
                      >
                        {busy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Bell className="h-3 w-3 shrink-0" />
                        )}
                        {cooldownRem && (
                          <span className="font-mono-code whitespace-nowrap">
                            {cooldownRem}
                          </span>
                        )}
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => openDirectMessageModal(r)}
                    title={`Send direct message to ${r.fullName} (no cooldown)`}
                    aria-label={`Send direct message to ${r.fullName}`}
                    className="h-7 px-2.5 inline-flex items-center justify-center gap-1 rounded-full border border-[#dfd7cb] bg-white text-[10px] font-bold text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquare className="h-3 w-3 shrink-0" />
                    <span>Message</span>
                  </button>
                </div>
              </div>
            </div>

            {r.pendingTransfers.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-amber-950 truncate">
                    {r.pendingTransfers.length} Pending Request ·{" "}
                    {r.pendingTransfers[0].amount.toLocaleString()} PKR (
                    {r.pendingTransfers[0].transferMethod.toUpperCase()})
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  className="min-h-[32px] px-2.5 py-1 text-[11px] shrink-0"
                  onClick={() => {
                    const target = transfers.find(
                      (t) => t.id === r.pendingTransfers[0].id
                    );
                    if (target) {
                      setReviewTransfer(target);
                      setReviewNotes("");
                      setAdminReceiptPath(null);
                    } else {
                      setActiveTab("requests");
                    }
                  }}
                >
                  Review
                </Button>
              </div>
            )}

            <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs space-y-2 overflow-hidden">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)] gap-2">
                <div className="min-w-0 overflow-hidden">
                  <p className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap truncate">
                    Collected
                  </p>
                  <p className="mt-0.5 font-mono-code text-sm sm:text-base font-extrabold text-slate-900 whitespace-nowrap truncate tabular-nums">
                    {r.collected.toLocaleString()}
                  </p>
                </div>
                <div className="min-w-0 overflow-hidden">
                  <p className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap truncate">
                    Settled
                  </p>
                  <p className="mt-0.5 font-mono-code text-sm sm:text-base font-extrabold text-emerald-700 whitespace-nowrap truncate tabular-nums">
                    {r.handedOver.toLocaleString()}
                  </p>
                </div>
                <div className="min-w-0 overflow-hidden">
                  <p className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap truncate">
                    Balance Due
                  </p>
                  <p
                    className={`mt-0.5 font-mono-code text-sm sm:text-base font-extrabold whitespace-nowrap truncate tabular-nums ${
                      r.outstanding > 0 ? "text-rose-700" : "text-slate-700"
                    }`}
                  >
                    {r.outstanding.toLocaleString()}{" "}
                    <span className="text-[10.5px] font-bold">PKR</span>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#e7dfd4] text-[10.5px] sm:text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold text-amber-800 whitespace-nowrap">
                  <Banknote className="h-3 w-3 text-amber-600 shrink-0" />
                  Cash: {(r.settledCash ?? 0).toLocaleString()} PKR
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-indigo-800 whitespace-nowrap">
                  <Smartphone className="h-3 w-3 text-indigo-600 shrink-0" />
                  Online (JazzCash / EP): {(r.settledOnline ?? 0).toLocaleString()} PKR
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <Link
                href={`/admin/cash/${r.userId}`}
                prefetch={true}
                className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 px-2.5 text-xs font-bold text-orange-800 transition-all active:scale-[0.97] whitespace-nowrap"
              >
                Students ({r.totalStudents})
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              </Link>

              {r.pendingTransfers.length > 0 ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="px-2.5 text-xs whitespace-nowrap"
                  onClick={() => setActiveTab("requests")}
                >
                  <Send className="h-3.5 w-3.5 shrink-0" />
                  Requests ({r.pendingTransfers.length})
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="px-2.5 text-xs whitespace-nowrap"
                  disabled
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  {r.outstanding <= 0 ? "Settled" : "Awaiting CR"}
                </Button>
              )}

              {r.photoReadyPendingIds.length > 0 && r.availableCredit > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="col-span-2 sm:col-span-1 px-2.5 text-xs whitespace-nowrap"
                  loading={approvingCrId === r.userId}
                  onClick={() => handleBatchApproveCr(r)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  Approve ({r.photoReadyPendingIds.length})
                </Button>
              )}
            </div>

            {/* Numbered Direct Messages History Inside Card */}
            <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-3 py-2 space-y-2">
              <button
                type="button"
                onClick={() =>
                  setExpandedDmCards((prev) => ({
                    ...prev,
                    [r.userId]: !prev[r.userId],
                  }))
                }
                className="w-full flex items-center justify-between gap-2 text-xs font-bold text-slate-700 hover:text-orange-700 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <MessageSquare className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                  <span>Sent Messages ({sentMessages.length})</span>
                  {sentMessages[0] && (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold shrink-0 ${
                        sentMessages[0].seen
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-slate-100 text-slate-500 border border-slate-200"
                      }`}
                    >
                      {sentMessages[0].seen ? (
                        <>
                          <CheckCheck className="h-2.5 w-2.5" />
                          Seen
                        </>
                      ) : (
                        <>
                          <Check className="h-2.5 w-2.5" />
                          Sent
                        </>
                      )}
                    </span>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 shrink-0">
                  <span>{dmExpanded ? "Hide" : "View history"}</span>
                  {dmExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>

              {dmExpanded && (
                <div className="space-y-1.5 pt-1 border-t border-[#e7dfd4]">
                  {sentMessages.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No direct messages sent yet. Use the Message button above to send #1.
                    </p>
                  ) : (
                    <>
                      <p className="text-[10px] text-slate-500">
                        Stored in Admin Cash Desk &amp; Super Admin Activity Log.
                      </p>
                      <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                        {sentMessages.map((dm) => (
                          <div
                            key={dm.id}
                            className="rounded-lg border border-[#e7dfd4] bg-white px-2.5 py-2 text-[11.5px] space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                #{dm.messageNumber} · {dm.title}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                                  dm.priority === "urgent"
                                    ? "bg-rose-50 text-rose-700 border border-rose-200"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {dm.priority}
                              </span>
                            </div>
                            <p className="text-slate-600 break-words leading-snug whitespace-pre-line">
                              {dm.message}
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 text-[10px]">
                              <span className="text-slate-400">
                                By {dm.senderName} · {formatPktDateTime(dm.at)} PKT
                              </span>
                              {dm.seen ? (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700"
                                  title={
                                    dm.seenAt
                                      ? `Seen ${formatPktDateTime(dm.seenAt)} PKT`
                                      : "Seen by recipient"
                                  }
                                >
                                  <CheckCheck className="h-3 w-3 shrink-0" />
                                  Seen{dm.seenAt ? ` · ${formatPktDateTime(dm.seenAt)}` : ""}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-medium text-slate-500">
                                  <Check className="h-3 w-3 shrink-0" />
                                  Sent (Unseen)
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Per-CR/GR Transactions History Inside Card */}
            {(() => {
              const crTxs = transfers.filter((t) => t.crStaffId === r.userId);
              const txExpanded = Boolean(expandedTxCards[r.userId]);
              return (
                <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-3 py-2 space-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTxCards((prev) => ({
                        ...prev,
                        [r.userId]: !prev[r.userId],
                      }))
                    }
                    className="w-full flex items-center justify-between gap-2 text-xs font-bold text-slate-700 hover:text-orange-700 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Receipt className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                      <span>Transactions History ({crTxs.length})</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 shrink-0">
                      <span>{txExpanded ? "Hide" : "View history"}</span>
                      {txExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>

                  {txExpanded && (
                    <div className="space-y-1.5 pt-1 border-t border-[#e7dfd4]">
                      {crTxs.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          No settlement or fee transactions submitted yet.
                        </p>
                      ) : (
                        <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                          {crTxs.map((tx) => (
                            <div
                              key={tx.id}
                              className="rounded-lg border border-[#e7dfd4] bg-white px-2.5 py-2 text-[11px] space-y-1"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="font-extrabold text-slate-900 tabular-nums">
                                  {tx.amount.toLocaleString()} PKR ·{" "}
                                  {tx.transferMethod === "cash"
                                    ? "CASH"
                                    : tx.transferMethod.toUpperCase()}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                                    tx.status === "approved"
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : tx.status === "rejected"
                                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                                        : "bg-amber-50 text-amber-800 border border-amber-200"
                                  }`}
                                >
                                  {tx.status}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-500">
                                <span>{formatPktDateTime(tx.createdAt)} PKT</span>
                                {tx.isOwnFee && (
                                  <span className="rounded bg-purple-50 border border-purple-200 px-1.5 py-0.5 font-bold text-purple-800">
                                    OWN FEE
                                  </span>
                                )}
                              </div>
                              {tx.trxId && (
                                <p className="font-mono-code text-[10px] text-slate-600">
                                  TRX: {tx.trxId}
                                </p>
                              )}
                              {(tx.receiptUrl || tx.adminReceiptUrl) && (
                                <div className="flex flex-wrap gap-1.5 pt-0.5">
                                  {tx.receiptUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openReceiptPopup(
                                          tx.receiptUrl!,
                                          `${r.fullName} (${r.role.toUpperCase()}) — ${tx.amount.toLocaleString()} PKR`,
                                          `${tx.transferMethod.toUpperCase()}${tx.trxId ? ` · TRX: ${tx.trxId}` : ""} · ${formatPktDateTime(tx.createdAt)} PKT`
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-[#dfd7cb] bg-[#faf8f5] hover:border-orange-400 px-2 py-0.5 text-[10px] font-bold text-slate-800 cursor-pointer"
                                    >
                                      <ZoomIn className="h-3 w-3 text-orange-600" />
                                      View Receipt
                                    </button>
                                  )}
                                  {tx.adminReceiptUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openReceiptPopup(
                                          tx.adminReceiptUrl!,
                                          `Admin Return Receipt — ${r.fullName}`,
                                          `${tx.amount.toLocaleString()} PKR · ${formatPktDateTime(tx.createdAt)} PKT`
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 cursor-pointer"
                                    >
                                      <ZoomIn className="h-3 w-3" />
                                      Admin Receipt
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </Card>
          );
        })}

        {filteredCardRows.length === 0 && (
          <Card className="p-6 text-sm text-slate-500 md:col-span-2">
            {rows.length === 0
              ? "No CR/GR accounts found yet."
              : "No CR/GR accounts match your search."}
          </Card>
        )}
        </div>
      </div>
      )}

      {/* Passes Handover & Section-Wise Batch ZIP Tab */}
      {activeTab === "passes" && (() => {
        const getSectionPrintCounts = (item: PassesHandoverItem) => {
          const regIds = item.approvedRegistrationIds ?? [];
          const downloadedCount = regIds.filter((id) =>
            downloadedIdsSet.has(id)
          ).length;
          const newCount = Math.max(0, item.approvedPassCount - downloadedCount);
          return { downloadedCount, newCount };
        };

        const handedOverTotal = passesRows.filter((p) => p.handedOver).length;
        const totalApprovedPasses = passesRows.reduce(
          (sum, p) => sum + p.approvedPassCount,
          0
        );
        const totalDownloadedPasses = passesRows.reduce(
          (sum, p) => sum + getSectionPrintCounts(p).downloadedCount,
          0
        );
        const totalNewPasses = Math.max(
          0,
          totalApprovedPasses - totalDownloadedPasses
        );
        const sectionsWithNewTotal = passesRows.filter(
          (p) => getSectionPrintCounts(p).newCount > 0
        ).length;
        const sectionsAllDownloadedTotal = passesRows.filter(
          (p) =>
            p.approvedPassCount > 0 &&
            getSectionPrintCounts(p).newCount === 0
        ).length;
        const needsExtraTotal = passesRows.filter((p) => p.needsExtraPasses).length;
        const qPasses = passesSearch.trim().toLowerCase();
        const filteredPassesRows = passesRows.filter((p) => {
          const { newCount } = getSectionPrintCounts(p);
          if (passesFilter === "has_new" && newCount === 0) return false;
          if (
            passesFilter === "all_downloaded" &&
            !(p.approvedPassCount > 0 && newCount === 0)
          ) {
            return false;
          }
          if (passesFilter === "pending" && p.handedOver) return false;
          if (passesFilter === "handed_over" && !p.handedOver) return false;
          if (passesFilter === "needs_extra" && !p.needsExtraPasses) return false;
          if (!qPasses) return true;
          return (
            p.fullName.toLowerCase().includes(qPasses) ||
            p.classLabel.toLowerCase().includes(qPasses) ||
            p.role.toLowerCase().includes(qPasses)
          );
        });

        async function fetchSinglePassBytes(student: {
          id: string;
          regId: string;
          fullName: string;
          readyUrl?: string | null;
        }): Promise<
          { ok: true; bytes: ArrayBuffer } | { ok: false; reason: string }
        > {
          let lastReason = "Unknown error";
          let needsForceRegen = false;

          if (student.readyUrl) {
            try {
              const directRes = await fetch(student.readyUrl, {
                cache: "no-store",
              });
              if (directRes.ok) {
                const buf = await directRes.arrayBuffer();
                if (buf.byteLength > 0 && !isPngBufferBelow4K(buf)) {
                  return { ok: true, bytes: buf };
                }
                needsForceRegen = true;
              } else {
                lastReason = `CDN HTTP ${directRes.status}`;
              }
            } catch (err) {
              lastReason =
                err instanceof Error && err.message
                  ? err.message
                  : "CDN fetch failed";
            }
          }

          const delays = [0, 600, 1500];
          for (let attempt = 0; attempt < delays.length; attempt++) {
            if (delays[attempt] > 0) {
              await new Promise((resolve) =>
                setTimeout(resolve, delays[attempt])
              );
            }
            try {
              const regenParam = needsForceRegen ? "&forceRegen=1" : "";
              const urlRes = await fetch(
                `/api/admin/passes/zip?registrationId=${encodeURIComponent(student.id)}&mode=url${regenParam}`,
                { cache: "no-store" }
              );
              if (urlRes.ok) {
                const urlJson = (await urlRes.json().catch(() => null)) as {
                  ok?: boolean;
                  signedUrl?: string;
                } | null;
                if (urlJson?.signedUrl) {
                  for (let cdnTry = 0; cdnTry < 2; cdnTry++) {
                    if (cdnTry > 0) {
                      await new Promise((resolve) => setTimeout(resolve, 400));
                    }
                    const cdnRes = await fetch(urlJson.signedUrl, {
                      cache: "no-store",
                    });
                    if (cdnRes.ok) {
                      const buf = await cdnRes.arrayBuffer();
                      if (buf.byteLength > 0) {
                        return { ok: true, bytes: buf };
                      }
                    } else {
                      lastReason = `Storage CDN HTTP ${cdnRes.status}`;
                    }
                  }
                }
              } else {
                const errJson = (await urlRes.json().catch(() => null)) as {
                  error?: string;
                } | null;
                lastReason = errJson?.error
                  ? errJson.error
                  : `Server HTTP ${urlRes.status}`;
                if (urlRes.status === 403 || urlRes.status === 401) {
                  return { ok: false, reason: lastReason };
                }
              }

              const blobRes = await fetch(
                `/api/admin/passes/zip?registrationId=${encodeURIComponent(student.id)}&mode=blob`,
                { cache: "no-store" }
              );
              if (blobRes.ok) {
                const buf = await blobRes.arrayBuffer();
                if (buf.byteLength > 0) {
                  return { ok: true, bytes: buf };
                }
              } else {
                const blobErr = (await blobRes.json().catch(() => null)) as {
                  error?: string;
                } | null;
                lastReason = blobErr?.error
                  ? blobErr.error
                  : `Blob HTTP ${blobRes.status}`;
              }
            } catch (err) {
              lastReason =
                err instanceof Error && err.message
                  ? err.message
                  : "Network connection error";
            }
          }
          return { ok: false, reason: lastReason };
        }

        async function handleDownloadZip(crId?: string, onlyNew?: boolean) {
          const key = `${crId ?? "all"}-${onlyNew ? "new" : "all"}`;
          setDownloadingZipKey(key);
          setPassesDownloadError(null);
          setZipProgress(null);

          try {
            const manifestParams = new URLSearchParams({ includeUrls: "1" });
            if (crId) manifestParams.set("crStaffId", crId);
            if (onlyNew) manifestParams.set("only", "new");

            const manifestRes = await fetch(
              `/api/admin/passes-print?${manifestParams.toString()}`,
              { cache: "no-store" }
            );
            const manifestJson = (await manifestRes.json().catch(() => null)) as {
              ok?: boolean;
              error?: string;
              students?: Array<{
                id: string;
                regId: string;
                fullName: string;
                program: string;
                semester: number;
                section: string;
                readyUrl: string | null;
              }>;
            } | null;

            if (!manifestRes.ok || !manifestJson?.ok || !manifestJson.students) {
              const msg =
                manifestJson?.error ?? "Could not load passes list for ZIP download.";
              setPassesDownloadError(msg);
              pushToast(msg, "error");
              return;
            }

            const targetStudents = manifestJson.students;
            if (targetStudents.length === 0) {
              const msg = onlyNew
                ? "All approved passes in this selection have already been downloaded."
                : "No approved passes found to download.";
              setPassesDownloadError(msg);
              pushToast(msg, "info");
              return;
            }

            const crMeta = crId
              ? passesRows.find((p) => p.userId === crId)
              : undefined;
            const baseLabel = crMeta
              ? `${safePassFileSegment(crMeta.fullName)} - ${safePassFileSegment(crMeta.classLabel)}${onlyNew ? ` - New (${targetStudents.length})` : ""}`
              : onlyNew
                ? `AWKUM CS 2026 - New Passes (${targetStudents.length})`
                : "AWKUM CS 2026 - All Passes";

            // Split oversized global downloads (>75 passes) into clean 60-card parts so browser memory stays smooth
            const CHUNK_SIZE = targetStudents.length > 75 ? 60 : targetStudents.length;
            const parts: Array<typeof targetStudents> = [];
            for (let i = 0; i < targetStudents.length; i += CHUNK_SIZE) {
              parts.push(targetStudents.slice(i, i + CHUNK_SIZE));
            }

            let overallDone = 0;
            const allExportedIds: string[] = [];
            const failedDetails: Array<{
              fullName: string;
              regId: string;
              reason: string;
            }> = [];

            setZipProgress({
              done: 0,
              total: targetStudents.length,
              label: `Preparing ${baseLabel}...`,
            });

            for (let partIdx = 0; partIdx < parts.length; partIdx++) {
              const partStudents = parts[partIdx];
              const zip = new JSZip();
              const usedNames = new Set<string>();
              const results: Array<{
                student: (typeof partStudents)[number];
                bytes: ArrayBuffer | null;
                reason?: string;
              }> = new Array(partStudents.length);

              const serverRegenNeeded = partStudents.filter((s) => !s.readyUrl).length;
              let cursor = 0;
              const WORKER_COUNT = Math.min(
                serverRegenNeeded > 4 ? 2 : 3,
                partStudents.length
              );
              const workers = Array.from({ length: WORKER_COUNT }, async () => {
                while (true) {
                  const idx = cursor++;
                  if (idx >= partStudents.length) break;
                  const stu = partStudents[idx];
                  const res = await fetchSinglePassBytes(stu);
                  results[idx] = res.ok
                    ? { student: stu, bytes: res.bytes }
                    : { student: stu, bytes: null, reason: res.reason };
                  if (res.ok) {
                    overallDone++;
                  }
                  setZipProgress({
                    done: overallDone,
                    total: targetStudents.length,
                    label:
                      parts.length > 1
                        ? `${baseLabel} (Part ${partIdx + 1}/${parts.length})`
                        : baseLabel,
                  });
                }
              });

              await Promise.all(workers);

              // Sequential rescue pass (concurrency = 1) for any pass that had a transient hiccup
              const rescueIndices = results
                .map((r, i) => (!r || !r.bytes ? i : -1))
                .filter((i) => i >= 0);

              if (rescueIndices.length > 0) {
                for (let rIdx = 0; rIdx < rescueIndices.length; rIdx++) {
                  const idx = rescueIndices[rIdx];
                  const stu = partStudents[idx];
                  setZipProgress({
                    done: overallDone,
                    total: targetStudents.length,
                    label: `Retrying ${stu.fullName} (${rIdx + 1}/${rescueIndices.length})...`,
                  });
                  await new Promise((resolve) => setTimeout(resolve, 700));
                  const retryRes = await fetchSinglePassBytes(stu);
                  if (retryRes.ok) {
                    results[idx] = { student: stu, bytes: retryRes.bytes };
                    overallDone++;
                  } else {
                    results[idx] = {
                      student: stu,
                      bytes: null,
                      reason: retryRes.reason,
                    };
                    overallDone++;
                  }
                  setZipProgress({
                    done: overallDone,
                    total: targetStudents.length,
                    label:
                      parts.length > 1
                        ? `${baseLabel} (Part ${partIdx + 1}/${parts.length})`
                        : baseLabel,
                  });
                }
              }

              const partFailed = results.filter((r) => !r || !r.bytes);
              if (partFailed.length > 0) {
                for (const f of partFailed) {
                  failedDetails.push({
                    fullName: f.student.fullName,
                    regId: f.student.regId,
                    reason: f.reason ?? "Download failed",
                  });
                }
                // Do NOT emit incomplete/half ZIP files when any pass in this part failed
                continue;
              }

              const partExportedIds: string[] = [];
              for (const resItem of results) {
                if (!resItem || !resItem.bytes) continue;
                const { student, bytes } = resItem;
                const baseName = `${safePassFileSegment(student.fullName)} - ${student.regId}`;
                const sectionFolder = crId
                  ? ""
                  : `${safePassFileSegment(`${student.program.toUpperCase()} Sem ${student.semester} (${student.section})`)}/`;
                let fileName = `${sectionFolder}${baseName}.png`;
                let dupCounter = 2;
                while (usedNames.has(fileName)) {
                  fileName = `${sectionFolder}${baseName}_${dupCounter++}.png`;
                }
                usedNames.add(fileName);
                zip.file(fileName, bytes);
                partExportedIds.push(student.id);
              }

              if (partExportedIds.length === 0) {
                continue;
              }

              const zipBlob = await zip.generateAsync({
                type: "blob",
                compression: "STORE",
              });

              const partSuffix =
                parts.length > 1 ? ` - Part ${partIdx + 1} of ${parts.length}` : "";
              const filename = `${baseLabel}${partSuffix}.zip`;
              const objUrl = URL.createObjectURL(zipBlob);
              const a = document.createElement("a");
              a.href = objUrl;
              a.download = filename;
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(objUrl), 2500);

              allExportedIds.push(...partExportedIds);
            }

            if (allExportedIds.length === 0) {
              const sample = failedDetails
                .slice(0, 3)
                .map((f) => `${f.fullName} (${f.regId}): ${f.reason}`)
                .join(" | ");
              const msg = sample
                ? `Could not prepare complete ZIP (${failedDetails.length} pass(es) failed — ${sample}). No partial ZIP was saved; please retry.`
                : "Could not prepare pass images for this batch. Please check internet connection or try Individual PNG.";
              setPassesDownloadError(msg);
              pushToast(msg, "error");
              return;
            }

            const confirmRes = await fetch("/api/admin/passes-print", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "mark_downloaded",
                registrationIds: allExportedIds,
                recordZipLog: true,
                crStaffId: crId ?? null,
                onlyNew: Boolean(onlyNew),
              }),
            });
            const confirmJson = (await confirmRes.json().catch(() => null)) as {
              ok?: boolean;
              downloadedIds?: string[];
            } | null;
            if (
              confirmRes.ok &&
              confirmJson?.ok &&
              Array.isArray(confirmJson.downloadedIds)
            ) {
              setDownloadedPassIds(confirmJson.downloadedIds);
            }

            const nowIso = new Date().toISOString();
            if (crId) {
              setPassesRows((prev) =>
                prev.map((r) =>
                  r.userId === crId ? { ...r, zipDownloadedAt: nowIso } : r
                )
              );
            } else {
              setGlobalZipDownloadedAt(nowIso);
            }

            if (failedDetails.length > 0) {
              const sample = failedDetails
                .slice(0, 3)
                .map((f) => `${f.fullName} (${f.regId}): ${f.reason}`)
                .join(" | ");
              const warn = `Downloaded ${allExportedIds.length} passes; ${failedDetails.length} pass(es) in an incomplete part were NOT downloaded (${sample}). Click Download New to retry remaining.`;
              setPassesDownloadError(warn);
              pushToast(warn, "error");
            } else {
              pushToast(
                `Downloaded all ${allExportedIds.length} pass(es) in 1 complete ZIP & marked as Downloaded.`,
                "success"
              );
            }
          } catch (err) {
            const detail =
              err instanceof Error && err.message ? ` (${err.message})` : "";
            const msg = `Error while downloading passes ZIP${detail}. Please retry.`;
            setPassesDownloadError(msg);
            pushToast(msg, "error");
          } finally {
            setZipProgress(null);
            setDownloadingZipKey(null);
          }
        }

        async function openPassInspector(item?: PassesHandoverItem | null) {
          setInspectorScopeItem(item ?? null);
          setInspectorOpen(true);
          setInspectorLoading(true);
          setInspectorSearch("");
          try {
            const url = item
              ? `/api/admin/passes-print?includeUrls=1&crStaffId=${encodeURIComponent(item.userId)}`
              : "/api/admin/passes-print?includeUrls=1";
            const res = await fetch(url, { cache: "no-store" });
            const json = (await res.json().catch(() => null)) as {
              ok?: boolean;
              error?: string;
              newCount?: number;
              students?: typeof inspectorStudents;
            } | null;
            if (!res.ok || !json?.ok || !Array.isArray(json.students)) {
              pushToast(
                json?.error ?? "Failed to load passes list.",
                "error"
              );
              setInspectorOpen(false);
              return;
            }
            setInspectorStudents(json.students);
            setInspectorTab((json.newCount ?? 0) > 0 ? "new" : "all");
          } catch {
            pushToast("Network error while loading passes list.", "error");
            setInspectorOpen(false);
          } finally {
            setInspectorLoading(false);
          }
        }

        async function handleToggleStudentDownloaded(
          studentId: string,
          markAsDownloaded: boolean
        ) {
          setInspectorBusyId(studentId);
          try {
            const res = await fetch("/api/admin/passes-print", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: markAsDownloaded
                  ? "mark_downloaded"
                  : "unmark_downloaded",
                registrationIds: [studentId],
              }),
            });
            const json = (await res.json().catch(() => null)) as {
              ok?: boolean;
              downloadedIds?: string[];
            } | null;
            if (res.ok && json?.ok && Array.isArray(json.downloadedIds)) {
              setDownloadedPassIds(json.downloadedIds);
              setInspectorStudents((prev) =>
                prev.map((s) =>
                  s.id === studentId
                    ? { ...s, downloaded: markAsDownloaded }
                    : s
                )
              );
              pushToast(
                markAsDownloaded
                  ? "Marked as Downloaded."
                  : "Reset to New / Not Downloaded.",
                "success"
              );
            }
          } finally {
            setInspectorBusyId(null);
          }
        }

        async function handleBulkInspectorStatus(markAsDownloaded: boolean) {
          const targetIds = inspectorStudents
            .filter((s) => (markAsDownloaded ? !s.downloaded : s.downloaded))
            .map((s) => s.id);
          if (targetIds.length === 0) return;
          setInspectorBusyId("__bulk__");
          try {
            const res = await fetch("/api/admin/passes-print", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: markAsDownloaded
                  ? "mark_downloaded"
                  : "unmark_downloaded",
                registrationIds: targetIds,
              }),
            });
            const json = (await res.json().catch(() => null)) as {
              ok?: boolean;
              downloadedIds?: string[];
            } | null;
            if (res.ok && json?.ok && Array.isArray(json.downloadedIds)) {
              setDownloadedPassIds(json.downloadedIds);
              const targetSet = new Set(targetIds);
              setInspectorStudents((prev) =>
                prev.map((s) =>
                  targetSet.has(s.id)
                    ? { ...s, downloaded: markAsDownloaded }
                    : s
                )
              );
              pushToast(
                markAsDownloaded
                  ? `Marked ${targetIds.length} passes as Downloaded.`
                  : `Reset ${targetIds.length} passes to New.`,
                "success"
              );
            }
          } finally {
            setInspectorBusyId(null);
          }
        }

        async function handleDownloadSinglePassPng(student: {
          id: string;
          regId: string;
          fullName: string;
          readyUrl?: string | null;
        }) {
          setDownloadingSingleId(student.id);
          try {
            const res = await fetchSinglePassBytes(student);
            if (!res.ok) {
              pushToast(
                `Could not download student pass PNG (${res.reason}).`,
                "error"
              );
              return;
            }
            const rawBytes = res.bytes;
            const blob = new Blob([rawBytes], { type: "image/png" });
            const objUrl = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = objUrl;
            a.download = `${safePassFileSegment(student.fullName)}-${student.regId}.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(objUrl), 1500);

            const markRes = await fetch("/api/admin/passes-print", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "mark_downloaded",
                registrationIds: [student.id],
              }),
            });
            const markJson = (await markRes.json().catch(() => null)) as {
              ok?: boolean;
              downloadedIds?: string[];
            } | null;
            if (markRes.ok && markJson?.ok && Array.isArray(markJson.downloadedIds)) {
              setDownloadedPassIds(markJson.downloadedIds);
              setInspectorStudents((prev) =>
                prev.map((s) =>
                  s.id === student.id ? { ...s, downloaded: true } : s
                )
              );
            }
          } catch {
            pushToast("Network error downloading pass.", "error");
          } finally {
            setDownloadingSingleId(null);
          }
        }

        async function openHandoverModal(item: PassesHandoverItem) {
          setHandoverModalItem(item);
          setHandoverModalLoading(true);
          setHandoverStudents([]);
          setHandoverSelectedIds([]);
          try {
            const res = await fetch(
              `/api/admin/passes-handover?crStaffId=${encodeURIComponent(item.userId)}`,
              { cache: "no-store" }
            );
            const json = (await res.json().catch(() => null)) as {
              ok?: boolean;
              error?: string;
              students?: Array<{
                id: string;
                regId: string;
                fullName: string;
                program: string;
                semester: number;
                section: string;
              }>;
              handedOverRegistrationIds?: string[];
            } | null;
            if (!res.ok || !json?.ok) {
              pushToast(
                json?.error ?? "Failed to load approved students.",
                "error"
              );
              setHandoverModalItem(null);
              return;
            }
            const studentsList = json.students ?? [];
            const existingIds = json.handedOverRegistrationIds ?? [];
            setHandoverStudents(studentsList);
            setHandoverSelectedIds(
              existingIds.length > 0
                ? existingIds
                : studentsList.map((s) => s.id)
            );
          } catch {
            pushToast("Network error while loading students.", "error");
            setHandoverModalItem(null);
          } finally {
            setHandoverModalLoading(false);
          }
        }

        async function handleSaveSelectedHandover() {
          if (!handoverModalItem) return;
          await handleTogglePassHandover(
            handoverModalItem,
            handoverSelectedIds.length > 0,
            handoverSelectedIds
          );
          setHandoverModalItem(null);
        }

        async function handleTogglePassHandover(
          item: PassesHandoverItem,
          nextState: boolean,
          registrationIds?: string[]
        ) {
          setHandoverBusy({
            userId: item.userId,
            action: nextState ? "save" : "undo",
          });
          try {
            const res = await fetch("/api/admin/passes-handover", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                crStaffId: item.userId,
                handedOver: nextState,
                ...(Array.isArray(registrationIds) ? { registrationIds } : {}),
              }),
            });
            const json = (await res.json().catch(() => null)) as {
              ok?: boolean;
              error?: string;
              handedOver?: boolean;
              passCount?: number;
              handedOverAt?: string;
              handedOverByName?: string;
            } | null;

            if (!res.ok || !json?.ok) {
              pushToast(
                json?.error ?? "Could not update pass handover status.",
                "error"
              );
              return;
            }

            setPassesRows((prev) =>
              prev.map((row) => {
                if (row.userId !== item.userId) return row;
                const handedCount = json.handedOver ? (json.passCount ?? 0) : 0;
                const extraCount = json.handedOver
                  ? Math.max(0, row.approvedPassCount - handedCount)
                  : 0;
                return {
                  ...row,
                  handedOver: Boolean(json.handedOver),
                  handedOverAt: json.handedOverAt ?? new Date().toISOString(),
                  handedOverByName: json.handedOverByName ?? "Admin",
                  handedOverCount: handedCount,
                  needsExtraPasses: Boolean(json.handedOver) && extraCount > 0,
                  extraPassCount: extraCount,
                };
              })
            );
            pushToast(
              json.handedOver
                ? `Marked ${json.passCount ?? 0} pass(es) handed over to ${item.fullName}.`
                : `Reset pass handover status for ${item.fullName}.`,
              "success"
            );
            router.refresh();
          } catch {
            pushToast("Network error while updating pass handover.", "error");
          } finally {
            setHandoverBusy(null);
          }
        }

        return (
          <div className="space-y-4">
            {/* Overall Passes Handover & Section-Wise New/Downloaded Print Manager */}
            <Card className="p-4 sm:p-5 space-y-3 border-[#e7dfd4]">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                      <PackageCheck className="h-4 w-4 text-orange-600" />
                      Section-Wise Passes &amp; Handover
                    </h2>
                    <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-slate-800 whitespace-nowrap">
                      {totalDownloadedPasses} / {totalApprovedPasses} Downloaded
                    </span>
                    {totalNewPasses > 0 ? (
                      <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 font-mono-code text-[11px] font-extrabold text-amber-900 whitespace-nowrap">
                        {totalNewPasses} New (Not Downloaded)
                      </span>
                    ) : totalApprovedPasses > 0 ? (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-emerald-800 whitespace-nowrap">
                        All Downloaded ✓
                      </span>
                    ) : null}
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-emerald-800 whitespace-nowrap">
                      {handedOverTotal} / {passesRows.length} Handed Over
                    </span>
                    {needsExtraTotal > 0 && (
                      <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-amber-800 whitespace-nowrap">
                        {needsExtraTotal} Need Extra Passes
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    New passes approved later automatically appear as{" "}
                    <strong className="text-slate-800">New (Not Downloaded)</strong>{" "}
                    so you only download &amp; print remaining students.
                    {globalZipDownloadedAt && (
                      <>
                        {" · "}Last ZIP{" "}
                        <span className="font-semibold text-slate-700">
                          {formatPktDateTime(globalZipDownloadedAt)}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {totalNewPasses > 0 && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={downloadingZipKey === "all-new"}
                      disabled={downloadingZipKey !== null}
                      onClick={() => handleDownloadZip(undefined, true)}
                      className="min-h-[40px] px-3.5 whitespace-nowrap"
                    >
                      <Download className="h-4 w-4" />
                      Download New Passes ({totalNewPasses})
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant={totalNewPasses > 0 ? "secondary" : "primary"}
                    size="sm"
                    loading={downloadingZipKey === "all-all"}
                    disabled={downloadingZipKey !== null || totalApprovedPasses === 0}
                    onClick={() => handleDownloadZip(undefined, false)}
                    className="min-h-[40px] px-3.5 whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" />
                    All Passes ZIP ({totalApprovedPasses})
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={totalApprovedPasses === 0}
                    onClick={() => openPassInspector(null)}
                    className="min-h-[40px] px-3 whitespace-nowrap"
                  >
                    Individual / List
                  </Button>
                </div>
              </div>

              {zipProgress && (
                <div className="rounded-xl border border-orange-200 bg-orange-50/80 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-orange-950">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600 shrink-0" />
                      {zipProgress.label}
                    </span>
                    <span className="font-mono-code shrink-0">
                      {zipProgress.done} / {zipProgress.total} (
                      {Math.round(
                        (zipProgress.done / Math.max(1, zipProgress.total)) * 100
                      )}
                      %)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-orange-200/70 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-orange-600 transition-all duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (zipProgress.done / Math.max(1, zipProgress.total)) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Filter Pills + Search */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: `All Sections (${passesRows.length})` },
                      {
                        id: "has_new",
                        label: `New / Not Downloaded (${sectionsWithNewTotal})`,
                      },
                      {
                        id: "all_downloaded",
                        label: `Downloaded (${sectionsAllDownloadedTotal})`,
                      },
                      {
                        id: "pending",
                        label: `Pending Handover (${passesRows.filter((p) => !p.handedOver).length})`,
                      },
                      {
                        id: "handed_over",
                        label: `Handed Over (${handedOverTotal})`,
                      },
                      {
                        id: "needs_extra",
                        label: `Needs Extra Passes (${needsExtraTotal})`,
                      },
                    ] as const
                  ).map((pill) => {
                    const active = passesFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setPassesFilter(pill.id)}
                        className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? "border-orange-500 bg-orange-600 text-white"
                            : "border-[#e7dfd4] bg-[#faf8f5] text-slate-700 hover:border-orange-300"
                        }`}
                      >
                        {pill.label}
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={passesSearch}
                    onChange={(e) => setPassesSearch(e.target.value)}
                    placeholder="Filter CR/GR or section..."
                    className="w-full min-h-[36px] rounded-xl border border-[#e7dfd4] bg-[#faf8f5] pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-400"
                  />
                </div>
              </div>
            </Card>

            {passesDownloadError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span className="break-words">{passesDownloadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPassesDownloadError(null)}
                  className="shrink-0 font-bold text-rose-700 hover:underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Per-CR/GR Pass Handover Checklist Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredPassesRows.map((item) => {
                const { downloadedCount: sectionDownloaded, newCount: sectionNew } =
                  getSectionPrintCounts(item);
                const isSaveBusy =
                  handoverBusy?.userId === item.userId &&
                  handoverBusy.action === "save";
                const isUndoBusy =
                  handoverBusy?.userId === item.userId &&
                  handoverBusy.action === "undo";
                const isAnyBusy = handoverBusy?.userId === item.userId;
                return (
                  <Card
                    key={item.userId}
                    className={`p-4 space-y-3 ${
                      sectionNew > 0 || item.needsExtraPasses
                        ? "border-amber-300 bg-amber-50/20"
                        : item.handedOver
                          ? "border-emerald-200"
                          : "border-[#e7dfd4]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-extrabold text-slate-900 truncate">
                            {item.fullName}
                          </h3>
                          <span className="rounded-md border border-orange-200 bg-orange-50 px-1.5 py-0.5 font-mono-code text-[10px] font-bold uppercase text-orange-800">
                            {item.role}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {item.classLabel}
                        </p>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="rounded-full border border-[#dfd7cb] bg-[#faf8f5] px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-slate-800 whitespace-nowrap">
                          {item.approvedPassCount} Approved
                        </span>
                        {item.approvedPassCount > 0 && (
                          sectionNew > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900 whitespace-nowrap">
                              <Download className="h-2.5 w-2.5" />
                              {sectionNew} New · {sectionDownloaded} Downloaded
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 whitespace-nowrap">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              {sectionDownloaded} Downloaded
                            </span>
                          )
                        )}
                        {item.needsExtraPasses && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900 whitespace-nowrap">
                            <AlertTriangle className="h-3 w-3" />
                            Needs Extra Handover (+{item.extraPassCount})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Section ZIP Download Strip (New vs All) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-3 py-2 text-[11px]">
                      <div className="flex items-center gap-1.5 text-slate-600 min-w-0">
                        <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        {item.zipDownloadedAt ? (
                          <span className="truncate">
                            ZIP{" "}
                            <span className="font-semibold text-slate-800">
                              {formatPktDateTime(item.zipDownloadedAt)}
                            </span>
                          </span>
                        ) : (
                          <span>Not downloaded yet</span>
                        )}
                      </div>

                      {item.approvedPassCount > 0 ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {sectionNew > 0 && sectionDownloaded > 0 && (
                            <button
                              type="button"
                              disabled={downloadingZipKey !== null}
                              onClick={() => handleDownloadZip(item.userId, true)}
                              className="inline-flex items-center gap-1 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-60 px-2.5 py-1 text-[11px] font-bold text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                            >
                              <Download className="h-3 w-3" />
                              {downloadingZipKey === `${item.userId}-new`
                                ? "Preparing..."
                                : `New (${sectionNew})`}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={downloadingZipKey !== null}
                            onClick={() => handleDownloadZip(item.userId, false)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                              sectionNew > 0 && sectionDownloaded === 0
                                ? "border-orange-500 bg-orange-600 text-white hover:bg-orange-700"
                                : "border-orange-200 bg-white text-orange-700 hover:bg-orange-50"
                            }`}
                          >
                            <Download className="h-3 w-3" />
                            {downloadingZipKey === `${item.userId}-all`
                              ? "Preparing..."
                              : sectionNew === 0
                                ? `Re-download (${item.approvedPassCount})`
                                : sectionDownloaded > 0
                                  ? `All (${item.approvedPassCount})`
                                  : `Section ZIP (${item.approvedPassCount})`}
                          </button>
                          <button
                            type="button"
                            onClick={() => openPassInspector(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white hover:border-orange-300 px-2 py-1 text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            View List
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] font-semibold text-slate-400 whitespace-nowrap">
                          0 passes
                        </span>
                      )}
                    </div>

                    {/* Handover Status + Action Toggle */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      {item.handedOver ? (
                        <div className="min-w-0 text-[11px] text-emerald-800 space-y-0.5">
                          <p className="font-bold flex items-center gap-1 truncate">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            Handed Over ({item.handedOverCount})
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">
                            By {item.handedOverByName ?? "Admin"} ·{" "}
                            {formatPktDateTime(item.handedOverAt)}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-500 truncate">
                          Not handed over yet
                        </span>
                      )}

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            item.handedOver && !item.needsExtraPasses
                              ? "secondary"
                              : "primary"
                          }
                          loading={isSaveBusy}
                          disabled={isAnyBusy || item.approvedPassCount === 0}
                          onClick={() => openHandoverModal(item)}
                          className="min-h-[34px] px-2.5 text-[11px] whitespace-nowrap"
                        >
                          {item.handedOver
                            ? item.needsExtraPasses
                              ? `Update (${item.handedOverCount}/${item.approvedPassCount})`
                              : `Edit (${item.handedOverCount})`
                            : "Select & Hand Over"}
                        </Button>
                        {item.handedOver && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={isUndoBusy}
                            disabled={isAnyBusy}
                            onClick={() => handleTogglePassHandover(item, false)}
                            className="min-h-[34px] px-2.5 text-[11px] whitespace-nowrap"
                          >
                            Undo
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}

              {filteredPassesRows.length === 0 && (
                <Card className="p-6 text-xs text-slate-500 md:col-span-2">
                  No CR/GR pass handover records match this filter.
                </Card>
              )}
            </div>

      {/* Passes Handover Student Multi-Select Modal */}
      <Modal
        open={handoverModalItem !== null}
        onClose={() => setHandoverModalItem(null)}
        title={`Hand Over Passes — ${handoverModalItem?.fullName ?? ""}`}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            Select the approved students whose printed &amp; signed passes you are
            handing over to{" "}
            <span className="font-bold text-slate-900">
              {handoverModalItem?.fullName}
            </span>
            . Only selected students will unlock with a green Handed Over tick on
            their CR/GR dashboard.
          </p>

          {handoverModalLoading ? (
            <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-6 text-center text-xs text-slate-500">
              Loading approved students...
            </div>
          ) : handoverStudents.length === 0 ? (
            <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-6 text-center text-xs text-slate-500">
              No approved students found for this CR/GR.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  {handoverSelectedIds.length} of {handoverStudents.length}{" "}
                  selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setHandoverSelectedIds(handoverStudents.map((s) => s.id))
                    }
                    className="text-xs font-bold text-orange-700 hover:text-orange-800 cursor-pointer"
                  >
                    Select All
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setHandoverSelectedIds([])}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-[#f0e9de] rounded-xl border border-[#e7dfd4] bg-[#faf8f5]">
                {handoverStudents.map((student) => {
                  const checked = handoverSelectedIds.includes(student.id);
                  return (
                    <label
                      key={student.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-white transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setHandoverSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, student.id]
                                : prev.filter((id) => id !== student.id)
                            );
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">
                            {student.fullName}
                          </p>
                          <p className="font-mono-code text-[10px] text-slate-500 truncate">
                            {student.regId} · {student.program.toUpperCase()} Sem{" "}
                            {student.semester} ({student.section})
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          checked
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200/70 text-slate-500"
                        }`}
                      >
                        {checked ? "Selected" : "Locked"}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setHandoverModalItem(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={
                handoverModalItem !== null &&
                handoverBusy?.userId === handoverModalItem.userId &&
                handoverBusy.action === "save"
              }
              disabled={handoverModalLoading || handoverStudents.length === 0}
              onClick={handleSaveSelectedHandover}
            >
              Save Handover ({handoverSelectedIds.length})
            </Button>
          </div>
        </div>
      </Modal>

      {/* Section / Individual New vs Downloaded Passes Inspector Modal */}
      <Modal
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        title={
          inspectorScopeItem
            ? `Passes List — ${inspectorScopeItem.fullName} (${inspectorScopeItem.classLabel})`
            : "All Approved Passes — New vs Downloaded"
        }
        size="xl"
      >
        {(() => {
          const newStudents = inspectorStudents.filter((s) => !s.downloaded);
          const downloadedStudents = inspectorStudents.filter((s) => s.downloaded);
          const baseList =
            inspectorTab === "new"
              ? newStudents
              : inspectorTab === "downloaded"
                ? downloadedStudents
                : inspectorStudents;
          const qInsp = inspectorSearch.trim().toLowerCase();
          const visibleList = baseList.filter(
            (s) =>
              !qInsp ||
              s.fullName.toLowerCase().includes(qInsp) ||
              s.regId.toLowerCase().includes(qInsp) ||
              `${s.program} ${s.semester} ${s.section}`.toLowerCase().includes(qInsp) ||
              s.crName.toLowerCase().includes(qInsp)
          );

          return (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "new", label: `New / Not Downloaded (${newStudents.length})` },
                      { id: "downloaded", label: `Downloaded (${downloadedStudents.length})` },
                      { id: "all", label: `All (${inspectorStudents.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInspectorTab(t.id)}
                      className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold border transition-colors cursor-pointer ${
                        inspectorTab === t.id
                          ? "border-orange-500 bg-orange-600 text-white"
                          : "border-[#e7dfd4] bg-[#faf8f5] text-slate-700 hover:border-orange-300"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  {newStudents.length > 0 && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={downloadingZipKey !== null}
                      loading={
                        downloadingZipKey ===
                        `${inspectorScopeItem?.userId ?? "all"}-new`
                      }
                      onClick={() =>
                        handleDownloadZip(inspectorScopeItem?.userId, true)
                      }
                      className="min-h-[32px] text-[11px]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      ZIP New ({newStudents.length})
                    </Button>
                  )}
                  {inspectorTab === "new" && newStudents.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={inspectorBusyId === "__bulk__"}
                      onClick={() => handleBulkInspectorStatus(true)}
                      className="min-h-[32px] text-[11px]"
                    >
                      Mark New Downloaded
                    </Button>
                  )}
                  {inspectorTab === "downloaded" &&
                    downloadedStudents.length > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={inspectorBusyId === "__bulk__"}
                        onClick={() => handleBulkInspectorStatus(false)}
                        className="min-h-[32px] text-[11px]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset All to New
                      </Button>
                    )}
                </div>
              </div>

              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={inspectorSearch}
                  onChange={(e) => setInspectorSearch(e.target.value)}
                  placeholder="Search student name, Reg ID, class, or CR..."
                  className="w-full min-h-[36px] rounded-xl border border-[#e7dfd4] bg-[#faf8f5] pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-400"
                />
              </div>

              {inspectorLoading ? (
                <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-6 text-center text-xs text-slate-500">
                  Loading passes list...
                </div>
              ) : visibleList.length === 0 ? (
                <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-6 text-center text-xs text-slate-500">
                  {inspectorTab === "new"
                    ? "No new / un-downloaded passes remaining here."
                    : "No passes match this filter."}
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto divide-y divide-[#f0e9de] rounded-xl border border-[#e7dfd4] bg-[#faf8f5]">
                  {visibleList.map((student) => (
                    <div
                      key={student.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs hover:bg-white transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-slate-900 truncate">
                            {student.fullName}
                          </p>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              student.downloaded
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {student.downloaded ? "Downloaded" : "New"}
                          </span>
                        </div>
                        <p className="font-mono-code text-[10px] text-slate-500 truncate mt-0.5">
                          {student.regId} · {student.program.toUpperCase()} Sem{" "}
                          {student.semester} ({student.section}) · {student.crName}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={downloadingSingleId !== null}
                          onClick={() => handleDownloadSinglePassPng(student)}
                          className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white hover:bg-orange-50 px-2.5 py-1 text-[11px] font-bold text-orange-700 cursor-pointer disabled:opacity-50"
                        >
                          {downloadingSingleId === student.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Download className="h-3 w-3" />
                          )}
                          PNG
                        </button>
                        <button
                          type="button"
                          disabled={inspectorBusyId !== null}
                          onClick={() =>
                            handleToggleStudentDownloaded(
                              student.id,
                              !student.downloaded
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white hover:border-slate-400 px-2 py-1 text-[10px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                        >
                          {student.downloaded ? "Mark New" : "Mark Downloaded"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
          </div>
        );
      })()}

      {/* CR Transfer Review Modal — Landscape 2-Column Layout */}
      <Modal
        open={reviewTransfer !== null}
        onClose={() => setReviewTransfer(null)}
        title={`Review Settlement — ${reviewTransfer?.crName ?? ""}`}
        size="xl"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {/* Left Column: Summary + Live Receipt Preview */}
          <div className="space-y-3">
              <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold text-slate-900">
                  {reviewTransfer?.amount.toLocaleString()} PKR via{" "}
                  {reviewTransfer?.transferMethod.toUpperCase()}
                </p>
                {reviewTransfer?.isOwnFee && (
                  <span className="rounded-md border border-purple-200 bg-purple-50 px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase text-purple-800">
                    {rows.find((row) => row.userId === reviewTransfer.crStaffId)?.role === "gr"
                      ? "GR OWN FEE PAYMENT"
                      : "CR OWN FEE PAYMENT"}
                  </span>
                )}
              </div>
              {reviewTransfer?.trxId && (
                <p className="font-mono-code text-slate-600">
                  TRX: {reviewTransfer.trxId}
                </p>
              )}
              {reviewTransfer?.notes && (() => {
                const parsed = parseTransferNotes(reviewTransfer.notes);
                const slipIssue = extractSlipIssueFlag(reviewTransfer.notes);
                return (
                  <div className="space-y-1.5">
                    {slipIssue && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-800">
                        AI Pre-Check Flagged Slip Issue: {slipIssue}
                      </div>
                    )}
                    {parsed.cleanNote && (
                      <p className="text-slate-600 break-words">
                        {parsed.cleanNote.replace(/\[Slip Issue:\s*[^\]]+\]/gi, "").trim()}
                      </p>
                    )}
                    {parsed.studentCodes.length > 0 && (
                      <p className="font-mono-code text-[11px] text-slate-600">
                        Students: {parsed.studentCodes.join(", ")}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {reviewTransfer?.receiptUrl ? (
              <div className="rounded-xl border border-[#e7dfd4] bg-[#faf8f5] p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">
                    CR Payment / Receipt Preview
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openReceiptPopup(
                        reviewTransfer.receiptUrl!,
                        `${reviewTransfer.crName} — ${reviewTransfer.amount.toLocaleString()} PKR`,
                        `${reviewTransfer.transferMethod.toUpperCase()}${reviewTransfer.trxId ? ` · TRX: ${reviewTransfer.trxId}` : ""}`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-700 hover:border-orange-300 cursor-pointer"
                  >
                    <ZoomIn className="h-3 w-3" />
                    Zoom View
                  </button>
                </div>
                <a
                  href={reviewTransfer.receiptUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-lg overflow-hidden border border-[#e7dfd4] bg-white"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={reviewTransfer.receiptUrl}
                    alt={`Receipt uploaded by ${reviewTransfer.crName}`}
                    className="w-full max-h-[280px] object-contain mx-auto"
                  />
                </a>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#dfd7cb] bg-[#faf8f5] px-3 py-6 text-center text-xs text-slate-500">
                No CR receipt screenshot attached yet.
              </div>
            )}

            {reviewTransfer && (
              <AdminReceiptReadout
                transferId={reviewTransfer.id}
                hasReceipt={Boolean(reviewTransfer.receiptUrl)}
                claimedAmountPkr={reviewTransfer.amount}
                claimedTrxId={reviewTransfer.trxId}
                transferMethod={
                  reviewTransfer.transferMethod as
                    | "easypaisa"
                    | "jazzcash"
                    | "bank"
                    | "cash"
                }
              />
            )}
          </div>

          {/* Right Column: Pending Students + Notes + Return Receipt + Actions */}
          <div className="space-y-3">
            {reviewTransfer && reviewTransfer.pendingStudents.length > 0 && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-3 space-y-2 text-xs">
                <p className="font-bold text-orange-900">
                  Pending Students Under {reviewTransfer.crName} (
                  {reviewTransfer.pendingStudents.length}) — auto-approved with
                  settlement:
                </p>
                <div className="max-h-36 overflow-y-auto no-scrollbar space-y-1.5 pr-1">
                  {reviewTransfer.pendingStudents.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 border border-orange-100"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {st.fullName}
                        </p>
                        <p className="font-mono-code text-[11px] text-slate-500">
                          {st.phone}
                          {st.cnic ? ` · ${st.cnic}` : ""}
                        </p>
                      </div>
                      <span className="font-mono-code font-bold text-orange-700 shrink-0">
                        {st.amount.toLocaleString()} PKR
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Input
              label="Admin Notes / Return Reference (Optional)"
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="e.g. Verified & received in CS office"
            />

            <div className="space-y-2">
              <span className="text-sm font-semibold text-slate-800 block">
                Admin Return / Signed Receipt (Optional)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={uploadingReceiptSource !== null}
                  onClick={() => setCameraOpen(true)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3 text-xs font-bold text-orange-800 cursor-pointer hover:bg-orange-100 disabled:opacity-60"
                >
                  {uploadingReceiptSource === "camera" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="h-4 w-4 shrink-0" />
                      <span>Camera Photo</span>
                    </>
                  )}
                </button>
                <label
                  className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-orange-300 bg-white px-3 text-xs font-bold text-orange-800 hover:bg-orange-50 ${
                    uploadingReceiptSource !== null
                      ? "opacity-60 cursor-not-allowed"
                      : "cursor-pointer"
                  }`}
                >
                  {uploadingReceiptSource === "gallery" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span>Uploading...</span>
                    </>
                  ) : adminReceiptPath ? (
                    <>
                      <FileCheck2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>Replace File</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 shrink-0" />
                      <span>Gallery / File</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploadingReceiptSource !== null}
                    onChange={(e) => {
                      const chosen = e.target.files?.[0];
                      e.target.value = "";
                      void handleAdminReceiptUpload(chosen, "gallery");
                    }}
                  />
                </label>
              </div>
              {adminReceiptInfo?.previewUrl && (
                <div className="rounded-xl border border-[#e7dfd4] bg-[#faf8f5] p-2 flex items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={adminReceiptInfo.previewUrl}
                    alt="Attached admin return receipt preview"
                    className="h-12 w-12 rounded-lg object-cover border border-[#dfd7cb] shrink-0"
                  />
                  <div className="min-w-0 flex-1 text-[11px]">
                    <p className="font-bold text-emerald-700 truncate">
                      Return receipt attached
                    </p>
                    <p className="text-slate-500">
                      Ready to save with approval
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={
                  reviewingTransfer !== null || uploadingReceiptSource !== null
                }
                loading={reviewingTransfer === "reject"}
                onClick={() => handleReviewTransfer("reject")}
                className="whitespace-nowrap"
              >
                <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                Reject
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={
                  reviewingTransfer !== null || uploadingReceiptSource !== null
                }
                loading={reviewingTransfer === "approve"}
                onClick={() => handleReviewTransfer("approve")}
                className="whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Approve
              </Button>
            </div>
          </div>
        </div>
      </Modal>
      <Modal
        open={dmTarget !== null}
        onClose={() => {
          if (!dmSending) setDmTarget(null);
        }}
        title={
          dmTarget
            ? `Message ${dmTarget.fullName} (${dmTarget.role.toUpperCase()})`
            : "Direct Message"
        }
        size="md"
      >
        {dmTarget && (
          <form onSubmit={handleSendDirectMessage} className="space-y-4">
            <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="font-bold text-slate-900 truncate">
                  {dmTarget.fullName} · {dmTarget.role.toUpperCase()}
                </p>
                <p className="text-[11px] text-slate-500">
                  {dmTarget.classLabel} · Outstanding:{" "}
                  {dmTarget.outstanding.toLocaleString()} PKR
                </p>
              </div>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono-code text-[10px] font-bold text-emerald-700 whitespace-nowrap">
                Private · No Cooldown
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Quick Presets (Tap to Fill)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DIRECT_MESSAGE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyDirectMessagePreset(preset)}
                    className={`min-h-[32px] rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      dmTitle === preset.title
                        ? "border-orange-500 bg-orange-600 text-white"
                        : "border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <AiDraftAssistant
              target="direct_message"
              currentNotes={dmMessage}
              priority={dmPriority}
              recipientCrStaffId={dmTarget.userId}
              onInsert={({ title, message, priority }) => {
                setDmTitle(title);
                setDmMessage(message);
                setDmPriority(priority);
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <Input
                  label="Headline / Title (Optional)"
                  value={dmTitle}
                  onChange={(e) => setDmTitle(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. Direct Notice from Admin"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Priority
                </label>
                <select
                  value={dmPriority}
                  onChange={(e) =>
                    setDmPriority(e.target.value as "normal" | "urgent")
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white px-3 text-sm font-semibold text-slate-900 focus:border-orange-500 focus:outline-none"
                >
                  <option value="normal">Normal</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Custom Message (Delivered Only to {dmTarget.fullName})
                </label>
                <div
                  className="inline-flex items-center gap-1 rounded-lg border border-[#e7dfd4] bg-[#faf8f5] p-0.5"
                  role="toolbar"
                  aria-label="Message formatting toolbar"
                >
                  <button
                    type="button"
                    onClick={() => applyDmFormatting("bold")}
                    title="Bold (**text**)"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white hover:text-orange-700 transition-colors cursor-pointer"
                  >
                    <Bold className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Bold</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDmFormatting("bullets")}
                    title="Bullet list (- item)"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white hover:text-orange-700 transition-colors cursor-pointer"
                  >
                    <List className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Bullets</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDmFormatting("numbers")}
                    title="Numbered list (1. item)"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white hover:text-orange-700 transition-colors cursor-pointer"
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Numbered</span>
                  </button>
                </div>
              </div>
              <textarea
                ref={dmTextareaRef}
                rows={4}
                required
                minLength={3}
                maxLength={1000}
                value={dmMessage}
                onChange={(e) => setDmMessage(e.target.value)}
                placeholder={`Write a direct message for ${dmTarget.fullName} or tap a quick preset above...`}
                className="w-full rounded-xl border border-[#dfd7cb] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
              />
              {getCardSentMessages(dmTarget).length > 0 && (
                <p className="text-[11px] text-slate-500">
                  Latest sent (#{getCardSentMessages(dmTarget)[0].messageNumber}):{" "}
                  <span
                    className={
                      getCardSentMessages(dmTarget)[0].seen
                        ? "font-semibold text-emerald-700"
                        : "font-medium text-slate-600"
                    }
                  >
                    {getCardSentMessages(dmTarget)[0].seen
                      ? `Seen${
                          getCardSentMessages(dmTarget)[0].seenAt
                            ? ` · ${formatPktDateTime(getCardSentMessages(dmTarget)[0].seenAt)}`
                            : ""
                        }`
                      : "Delivered (Unread)"}
                  </span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={dmSending}
                onClick={() => setDmTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={dmSending}
              >
                <Send className="h-4 w-4 shrink-0" />
                Send Message
              </Button>
            </div>
          </form>
        )}
      </Modal>
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => {
          void handleAdminReceiptUpload(file, "camera");
        }}
        title="Capture Physical Receipt"
      />

      {/* Direct AI Receipt & Duplicate Scanner Modal */}
      <Modal
        open={scanModalTransfer !== null}
        onClose={() => setScanModalTransfer(null)}
        title={`AI Receipt & Duplicate Scanner — ${scanModalTransfer?.crName ?? ""}`}
        size="xl"
      >
        {scanModalTransfer && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div className="space-y-3">
              <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs space-y-1">
                <p className="font-bold text-slate-900">
                  {scanModalTransfer.amount.toLocaleString()} PKR ·{" "}
                  {scanModalTransfer.transferMethod.toUpperCase()} ({scanModalTransfer.status.toUpperCase()})
                </p>
                {scanModalTransfer.trxId && (
                  <p className="font-mono-code text-slate-600">
                    Claimed TRX: {scanModalTransfer.trxId}
                  </p>
                )}
                <p className="text-[11px] text-slate-500">
                  Submitted: {formatPktDateTime(scanModalTransfer.createdAt)} PKT
                </p>
              </div>
              {scanModalTransfer.receiptUrl && (
                <div className="rounded-xl border border-[#e7dfd4] bg-[#faf8f5] p-2 space-y-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={scanModalTransfer.receiptUrl}
                    alt="Receipt for AI Scan"
                    className="w-full max-h-80 object-contain rounded-lg bg-white border border-[#ede4d8]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      openReceiptPopup(
                        scanModalTransfer.receiptUrl!,
                        `${scanModalTransfer.crName} — ${scanModalTransfer.amount.toLocaleString()} PKR`,
                        `${scanModalTransfer.transferMethod.toUpperCase()}${scanModalTransfer.trxId ? ` · TRX: ${scanModalTransfer.trxId}` : ""}`
                      )
                    }
                    className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#dfd7cb] bg-white hover:border-orange-400 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <ZoomIn className="h-3.5 w-3.5 text-orange-600" />
                    Open Zoom Viewer
                  </button>
                </div>
              )}
            </div>
            <div>
              <AdminReceiptReadout
                transferId={scanModalTransfer.id}
                hasReceipt={Boolean(scanModalTransfer.receiptUrl)}
                claimedAmountPkr={scanModalTransfer.amount}
                claimedTrxId={scanModalTransfer.trxId}
                transferMethod={scanModalTransfer.transferMethod}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* In-Page Zoomable Receipt Popup Modal */}
      <Modal
        open={receiptPreview !== null}
        onClose={() => setReceiptPreview(null)}
        title={receiptPreview?.title ?? "Receipt Preview"}
        size="xl"
      >
        {receiptPreview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e7dfd4] bg-[#faf8f5] px-3 py-2">
              <p className="text-[11px] font-medium text-slate-600 truncate">
                {receiptPreview.subtitle ?? "Receipt Image"}
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setReceiptZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
                  className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 text-xs font-bold text-slate-700 hover:border-orange-400 cursor-pointer"
                  aria-label="Zoom out receipt"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono-code text-xs font-bold text-slate-800 px-1.5 tabular-nums">
                  {Math.round(receiptZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setReceiptZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
                  className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 text-xs font-bold text-slate-700 hover:border-orange-400 cursor-pointer"
                  aria-label="Zoom in receipt"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptZoom(1)}
                  className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:border-orange-400 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
            </div>

            <div className="max-h-[65vh] overflow-auto rounded-2xl border border-[#e7dfd4] bg-slate-950/90 p-3 flex items-start justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={receiptPreview.url}
                alt={receiptPreview.title}
                style={{
                  width: `${Math.round(receiptZoom * 100)}%`,
                  maxWidth: "none",
                }}
                className="rounded-lg object-contain transition-[width] duration-150"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
