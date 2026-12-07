"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  AlertCircle,
  ArrowUpRight,
  Award,
  Banknote,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Download,
  FileCheck2,
  Loader2,
  Lock,
  Megaphone,
  MessageCircle,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Upload,
  Users,
  X,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { copyToClipboard } from "@/components/ui/motion-kit";
import {
  Button,
  Input,
  LoadMoreControls,
  Modal,
  Select,
  ToastProvider,
  useToast,
} from "@/components/ui";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import {
  extractWhatsappGroupLinks,
  RichAnnouncementBody,
} from "@/components/notifications/RichAnnouncementBody";
import {
  CR_ONBOARDING_STEPS,
  CrOnboardingGuideBanner,
} from "@/components/cr/CrFirstLoginAndGuide";
import { compressImageClient } from "@/lib/client/compress-image";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  getBrowserNotificationPref,
  sendBrowserNotification,
} from "@/lib/client/browser-notify";
import { safeRandomId } from "@/lib/client/safe-id";
import { parseTransferNotes } from "@/lib/format/transfer-notes";
import { normalizePakPhone } from "@/lib/validation/upload";
import { AiCopilotDrawer } from "@/components/ai/AiCopilotDrawer";
import { CrAiIntroPopup } from "@/components/cr/CrAiIntroPopup";
import { ReceiptSlipCheckCard } from "@/components/ai/ReceiptSlipCheckCard";
import {
  EditStudentModal,
  type EditableStudentData,
} from "@/components/admin/EditStudentModal";
import type { AnnouncementItem } from "@/lib/notifications/service";
import type { ProgramType, RegStatus } from "@/types/database";

export interface CrPaymentAccount {
  id: string;
  method: "easypaisa" | "bank";
  label: string;
  account_title: string;
  account_number: string;
  bank_name: string | null;
  iban: string | null;
}

export interface CrStudentEntry {
  id: string;
  regId: string;
  fullName: string;
  phone: string;
  cnic: string | null;
  payMethod: "cash" | "easypaisa" | "bank";
  amount: number;
  status: string;
  createdAt: string;
  passDownloadUrl?: string | null;
  checkedIn?: boolean;
}

export interface CrTransferItem {
  id: string;
  amount: number;
  transferMethod: "cash" | "easypaisa" | "bank";
  trxId: string | null;
  notes: string | null;
  status: "pending" | "approved" | "rejected";
  adminNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
  receiptUrl: string | null;
  adminReceiptUrl: string | null;
}

interface CrCashDeskProps {
  staffUserId: string;
  staffName: string;
  role: "cr" | "gr";
  assignedProgram: string;
  assignedSemester: number;
  assignedSection: string;
  feeAmount: number;
  cashOpen: boolean;
  crPassesEnabled: boolean;
  adminContactPhone?: string;
  mustChangePassword?: boolean;
  initialShowOnboarding?: boolean;
  initialOwnFeeStatus?: "due" | "pending_verification" | "verified";
  initialOwnRegistrationId?: string | null;
  initialOwnFeeRemindUntil?: number;
  initialAnnouncements?: AnnouncementItem[];
  initialCount: number;
  initialTotalCash: number;
  paymentAccounts: CrPaymentAccount[];
  initialEntries: CrStudentEntry[];
  initialTransfers: CrTransferItem[];
}

type ReceiptMimeType = "image/jpeg" | "image/png" | "image/webp";

function normalizeReceiptMimeType(
  raw: string,
  fileName?: string
): ReceiptMimeType | null {
  const lower = raw.toLowerCase();
  if (lower === "image/jpeg" || lower === "image/jpg") return "image/jpeg";
  if (lower === "image/png") return "image/png";
  if (lower === "image/webp") return "image/webp";
  const nameLower = (fileName ?? "").toLowerCase();
  if (nameLower.endsWith(".jpg") || nameLower.endsWith(".jpeg")) return "image/jpeg";
  if (nameLower.endsWith(".png")) return "image/png";
  if (nameLower.endsWith(".webp")) return "image/webp";
  return null;
}

async function fileToBase64Receipt(
  file: File
): Promise<{ base64: string; mimeType: ReceiptMimeType } | null> {
  const mimeType = normalizeReceiptMimeType(file.type, file.name);
  if (!mimeType) return null;
  const dataUrl = await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
  if (!dataUrl) return null;
  const commaIdx = dataUrl.indexOf(",");
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  if (!base64) return null;
  return { base64, mimeType };
}

function formatCnicInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

function formatPktDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PK", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function prioritizeLoginAnnouncements(
  list: AnnouncementItem[]
): AnnouncementItem[] {
  return list
    .filter((a) => !a.acknowledged)
    .sort((a, b) => {
      const aGroup = extractWhatsappGroupLinks(a.message).length > 0 ? 1 : 0;
      const bGroup = extractWhatsappGroupLinks(b.message).length > 0 ? 1 : 0;
      if (bGroup !== aGroup) return bGroup - aGroup;
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
}

function CashDeskInner({
  staffUserId,
  staffName,
  role,
  assignedProgram,
  assignedSemester,
  assignedSection,
  feeAmount,
  cashOpen,
  crPassesEnabled,
  adminContactPhone = "03341043109",
  initialShowOnboarding = false,
  initialOwnFeeStatus = "due",
  initialOwnRegistrationId = null,
  initialOwnFeeRemindUntil = 0,
  initialAnnouncements,
  initialCount,
  initialTotalCash,
  paymentAccounts,
  initialEntries,
  initialTransfers,
}: CrCashDeskProps) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [showOnboarding, setShowOnboarding] = useState(initialShowOnboarding);
  const [onboardingStep, setOnboardingStep] = useState(0);
  const [activeTab, setActiveTab] = useState<"collect" | "transfer" | "passes">("collect");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (t === "collect" || t === "transfer" || t === "passes") {
      setActiveTab(t);
    }

    const onTabEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (
        detail?.tab === "collect" ||
        detail?.tab === "transfer" ||
        detail?.tab === "passes"
      ) {
        setActiveTab(detail.tab);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };

    window.addEventListener("awkum:cr-tab", onTabEvent);
    return () => window.removeEventListener("awkum:cr-tab", onTabEvent);
  }, []);
  const [count, setCount] = useState(initialCount);
  const [totalCash, setTotalCash] = useState(initialTotalCash);
  const [liveCashOpen, setLiveCashOpen] = useState(cashOpen);
  const [liveCrPassesEnabled, setLiveCrPassesEnabled] = useState(crPassesEnabled);
  const [entries, setEntries] = useState<CrStudentEntry[]>(initialEntries);
  const [editingEntry, setEditingEntry] = useState<EditableStudentData | null>(null);
  const [transfers, setTransfers] = useState<CrTransferItem[]>(initialTransfers);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);

  // CR Own Fee state (PKR 2,000 due popup, 18h remind snooze, Pay Now auto-prepare)
  const [ownFeeStatus, setOwnFeeStatus] = useState<
    "due" | "pending_verification" | "verified"
  >(initialOwnFeeStatus);
  const [ownRegId, setOwnRegId] = useState<string | null>(initialOwnRegistrationId);
  const [showOwnFeeModal, setShowOwnFeeModal] = useState(false);
  const [ownFeeBusy, setOwnFeeBusy] = useState<"pay" | "remind" | null>(null);

  // Unacknowledged Announcements Popup state (strictly prioritizes group login announcements first)
  const [unackAnnouncements, setUnackAnnouncements] = useState<AnnouncementItem[]>(
    () => prioritizeLoginAnnouncements(initialAnnouncements ?? [])
  );
  const [announcementsLoaded, setAnnouncementsLoaded] = useState(
    () => initialAnnouncements !== undefined
  );
  const [annExpanded, setAnnExpanded] = useState(false);
  const annSeenSentRef = useRef<Set<string>>(new Set());
  const [milestoneBanner, setMilestoneBanner] = useState<number | null>(null);
  const localAckIdsRef = useRef<Set<string>>(new Set());

  const handleAnnouncementsSync = useCallback((list: AnnouncementItem[]) => {
    setAnnouncementsLoaded(true);
    setUnackAnnouncements(
      prioritizeLoginAnnouncements(
        list.filter((a) => !localAckIdsRef.current.has(a.id))
      )
    );
  }, []);

  // Automatically record exact first-view timestamp (`seen_at`) when CR/GR sees the announcement popup
  const activeAnnouncementId =
    unackAnnouncements.length > 0 ? unackAnnouncements[0]?.id ?? null : null;

  useEffect(() => {
    if (!activeAnnouncementId) return;
    if (annSeenSentRef.current.has(activeAnnouncementId)) return;
    annSeenSentRef.current.add(activeAnnouncementId);
    fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "seen_announcement",
        announcementId: activeAnnouncementId,
      }),
      keepalive: true,
    }).catch(() => undefined);
  }, [activeAnnouncementId]);

  function handleAcknowledgeAnnouncement(announcementId: string) {
    setAnnExpanded(false);
    annSeenSentRef.current.add(announcementId);
    localAckIdsRef.current.add(announcementId);
    setUnackAnnouncements((prev) => prev.filter((a) => a.id !== announcementId));
    fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ack_announcement", announcementId }),
      keepalive: true,
    })
      .then(() => {
        window.dispatchEvent(new CustomEvent("awkum-sync-notifications"));
      })
      .catch(() => undefined);
  }

  // Student collection form state (clean student details only)
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [cnic, setCnic] = useState("");
  const [email, setEmail] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<{
    regId: string;
    studentName: string;
  } | null>(null);

  const approvedEntries = useMemo(
    () => entries.filter((e) => e.status === "approved"),
    [entries]
  );
  const approvedTotal = useMemo(
    () => approvedEntries.reduce((sum, e) => sum + e.amount, 0),
    [approvedEntries]
  );

  // Transfer to Admin state
  const settledOrPending = useMemo(
    () =>
      Math.max(
        transfers
          .filter((t) => t.status === "pending" || t.status === "approved")
          .reduce((sum, t) => sum + t.amount, 0),
        approvedTotal
      ),
    [transfers, approvedTotal]
  );
  const remainingBalance = Math.max(0, totalCash - settledOrPending);

  const settledCashTotal = useMemo(
    () =>
      transfers
        .filter((t) => t.status === "approved" && t.transferMethod === "cash")
        .reduce((sum, t) => sum + t.amount, 0),
    [transfers]
  );

  const settledOnlineTotal = useMemo(
    () =>
      transfers
        .filter((t) => t.status === "approved" && t.transferMethod !== "cash")
        .reduce((sum, t) => sum + t.amount, 0),
    [transfers]
  );

  const [trAmount, setTrAmount] = useState(
    remainingBalance > 0 ? String(remainingBalance) : ""
  );
  const [trMethod, setTrMethod] = useState<"cash" | "easypaisa" | "bank">("cash");
  const [trTrxId, setTrTrxId] = useState("");
  const [trReceiptPath, setTrReceiptPath] = useState<string | null>(null);
  const [trReceiptImageData, setTrReceiptImageData] = useState<{
    base64: string;
    mimeType: ReceiptMimeType;
  } | null>(null);
  const [trReceiptIssueFlag, setTrReceiptIssueFlag] = useState<string | null>(null);
  const [trUploadingReceipt, setTrUploadingReceipt] = useState(false);
  const [trNotes, setTrNotes] = useState("");
  const [trSubmitting, setTrSubmitting] = useState(false);
  const [trError, setTrError] = useState<string | null>(null);
  const [uploadingCashReceiptId, setUploadingCashReceiptId] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState("");
  const [studentStatusFilter, setStudentStatusFilter] = useState<"all" | "pending" | "approved">("all");
  const [entriesVisible, setEntriesVisible] = useState(8);
  const [transfersVisible, setTransfersVisible] = useState(8);
  const [passesVisible, setPassesVisible] = useState(8);
  const [passSearch, setPassSearch] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  useEffect(() => {
    setEntries(initialEntries);
  }, [initialEntries]);

  useEffect(() => {
    setTransfers(initialTransfers);
  }, [initialTransfers]);

  useEffect(() => {
    setCount(initialCount);
  }, [initialCount]);

  useEffect(() => {
    setTotalCash(initialTotalCash);
  }, [initialTotalCash]);

  useEffect(() => {
    setOwnFeeStatus(initialOwnFeeStatus);
  }, [initialOwnFeeStatus]);

  useEffect(() => {
    setOwnRegId(initialOwnRegistrationId);
  }, [initialOwnRegistrationId]);

  useEffect(() => {
    setLiveCashOpen(cashOpen);
  }, [cashOpen]);

  useEffect(() => {
    setLiveCrPassesEnabled(crPassesEnabled);
  }, [crPassesEnabled]);

  // Show CR/GR Own Fee popup when due and outside 18h snooze window
  useEffect(() => {
    if (ownFeeStatus !== "due") {
      setShowOwnFeeModal(false);
      return;
    }
    const localKey = `cr_own_fee_remind_${staffUserId}`;
    let localUntil = 0;
    try {
      localUntil = Number(window.localStorage.getItem(localKey) ?? "0") || 0;
    } catch {
      localUntil = 0;
    }
    const effectiveUntil = Math.max(initialOwnFeeRemindUntil, localUntil);
    if (Date.now() >= effectiveUntil) {
      setShowOwnFeeModal(true);
    }
  }, [ownFeeStatus, initialOwnFeeRemindUntil, staffUserId]);

  function handleRemindOwnFeeLater() {
    const until = Date.now() + 18 * 60 * 60 * 1000;
    try {
      window.localStorage.setItem(`cr_own_fee_remind_${staffUserId}`, String(until));
    } catch {
      // ignore storage errors
    }
    setShowOwnFeeModal(false);
    pushToast("Reminder snoozed for 18 hours.", "info");
    fetch("/api/cr/own-fee", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remind_later" }),
      keepalive: true,
    }).catch(() => undefined);
  }

  async function handlePayOwnFeeNow() {
    setOwnFeeBusy("pay");
    try {
      const res = await fetch("/api/cr/own-fee", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "prepare_own_registration" }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        entry?: {
          id: string;
          reg_id: string;
          full_name: string;
          phone: string;
          cnic: string | null;
          pay_method: "cash" | "easypaisa" | "bank";
          amount: number;
          status: string;
          created_at: string;
        };
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.entry) {
        pushToast(json?.error ?? "Unable to prepare your CR own fee entry.", "error");
        return;
      }

      const row = json.entry;
      setOwnRegId(row.id);
      setEntries((prev) => {
        if (prev.some((e) => e.id === row.id)) return prev;
        setCount((c) => c + 1);
        setTotalCash((t) => t + row.amount);
        return [
          {
            id: row.id,
            regId: row.reg_id,
            fullName: row.full_name,
            phone: row.phone,
            cnic: row.cnic,
            payMethod: row.pay_method,
            amount: row.amount,
            status: row.status,
            createdAt: row.created_at,
          },
          ...prev,
        ];
      });

      setSelectedStudentIds((prev) =>
        prev.includes(row.id) ? prev : [row.id, ...prev]
      );
      setShowOwnFeeModal(false);
      setActiveTab("transfer");
      pushToast(
        `${row.full_name} selected for ${row.amount.toLocaleString()} PKR settlement. Submit cash or online transfer below.`,
        "success"
      );
    } finally {
      setOwnFeeBusy(null);
    }
  }

  // Identify students already tagged in pending transfers ([Students: REG-01, REG-02])
  const pendingTransferRegIds = useMemo(() => {
    const ids = new Set<string>();
    for (const t of transfers) {
      if (t.status !== "pending" || !t.notes) continue;
      const match = t.notes.match(/\[Students:\s*([^\]]+)\]/i);
      if (match?.[1]) {
        for (const code of match[1].split(",")) {
          const trimmed = code.trim();
          if (trimmed) ids.add(trimmed);
        }
      }
    }
    return ids;
  }, [transfers]);

  const pendingEntries = useMemo(
    () => entries.filter((e) => e.status !== "approved" && e.status !== "rejected"),
    [entries]
  );
  const selectablePendingEntries = useMemo(
    () => pendingEntries.filter((e) => !pendingTransferRegIds.has(e.regId)),
    [pendingEntries, pendingTransferRegIds]
  );
  const selectedPendingEntries = useMemo(
    () => selectablePendingEntries.filter((e) => selectedStudentIds.includes(e.id)),
    [selectablePendingEntries, selectedStudentIds]
  );
  const selectedTotal = useMemo(
    () => selectedPendingEntries.reduce((sum, e) => sum + e.amount, 0),
    [selectedPendingEntries]
  );

  function toggleStudentForTransfer(id: string) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAllForTransfer() {
    if (
      selectablePendingEntries.length > 0 &&
      selectedPendingEntries.length === selectablePendingEntries.length
    ) {
      setSelectedStudentIds([]);
    } else {
      setSelectedStudentIds(selectablePendingEntries.map((e) => e.id));
    }
  }

  const pendingCount = pendingEntries.length;

  const filteredEntries = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return entries.filter((entry) => {
      const matchesStatus =
        studentStatusFilter === "all"
          ? true
          : studentStatusFilter === "approved"
            ? entry.status === "approved"
            : entry.status !== "approved" && entry.status !== "rejected";
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        entry.fullName.toLowerCase().includes(q) ||
        entry.regId.toLowerCase().includes(q) ||
        entry.phone.toLowerCase().includes(q) ||
        (entry.cnic ?? "").toLowerCase().includes(q)
      );
    });
  }, [entries, studentStatusFilter, studentSearch]);

  const filteredApprovedEntries = useMemo(() => {
    const q = passSearch.trim().toLowerCase();
    if (!q) return approvedEntries;
    return approvedEntries.filter(
      (entry) =>
        entry.fullName.toLowerCase().includes(q) ||
        entry.regId.toLowerCase().includes(q) ||
        entry.phone.toLowerCase().includes(q)
    );
  }, [approvedEntries, passSearch]);

  const PAGE_STEP = 8;
  const paginatedEntries = useMemo(
    () => filteredEntries.slice(0, entriesVisible),
    [filteredEntries, entriesVisible]
  );
  const paginatedTransfers = useMemo(
    () => transfers.slice(0, transfersVisible),
    [transfers, transfersVisible]
  );
  const paginatedApprovedEntries = useMemo(
    () => filteredApprovedEntries.slice(0, passesVisible),
    [filteredApprovedEntries, passesVisible]
  );

  useEffect(() => {
    setEntriesVisible(PAGE_STEP);
  }, [studentSearch, studentStatusFilter]);

  useEffect(() => {
    setPassesVisible(PAGE_STEP);
  }, [passSearch]);

  async function handleCopyField(key: string, value: string, label: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      pushToast(`${label} copied`, "success");
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    }
  }

  const syncInFlightRef = useRef(false);
  const lastSyncedMsRef = useRef(0);

  const handleRefreshData = useCallback(
    async (silent = false) => {
      if (syncInFlightRef.current) return;
      const now = Date.now();
      if (silent && now - lastSyncedMsRef.current < 8_000) return;
      syncInFlightRef.current = true;
      lastSyncedMsRef.current = now;
      if (!silent) {
        setRefreshing(true);
        window.dispatchEvent(new CustomEvent("awkum-sync-notifications"));
      }
      try {
        const res = await fetch("/api/cr/refresh", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          count?: number;
          totalCash?: number;
          cashOpen?: boolean;
          crPassesEnabled?: boolean;
          ownFeeStatus?: "due" | "pending_verification" | "verified";
          ownRegistrationId?: string | null;
          entries?: CrStudentEntry[];
          transfers?: CrTransferItem[];
        } | null;

        if (res.ok && json?.ok) {
          if (typeof json.count === "number") setCount(json.count);
          if (typeof json.totalCash === "number") setTotalCash(json.totalCash);
          if (typeof json.cashOpen === "boolean") setLiveCashOpen(json.cashOpen);
          if (typeof json.crPassesEnabled === "boolean") {
            setLiveCrPassesEnabled(json.crPassesEnabled);
          }
          if (json.ownFeeStatus) setOwnFeeStatus(json.ownFeeStatus);
          if (json.ownRegistrationId !== undefined) {
            setOwnRegId(json.ownRegistrationId);
          }
          if (Array.isArray(json.entries)) setEntries(json.entries);
          if (Array.isArray(json.transfers)) setTransfers(json.transfers);
          if (!silent) pushToast("Synced latest status.", "success");
        } else if (!silent) {
          router.refresh();
        }
      } catch {
        if (!silent) {
          router.refresh();
          pushToast("Could not reach server. Try again.", "error");
        }
      } finally {
        syncInFlightRef.current = false;
        if (!silent) setRefreshing(false);
      }
    },
    [pushToast, router]
  );

  // Live Realtime + tab-focus sync scoped strictly to this CR/GR's events
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSilentSync = (force = false) => {
      if (force) lastSyncedMsRef.current = 0;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void handleRefreshData(true);
      }, 280);
    };

    const channel = supabase
      .channel(`cr-live-sync-${staffUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "cr_transfers",
          filter: `cr_staff_id=eq.${staffUserId}`,
        },
        () => scheduleSilentSync(true)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "registrations",
          filter: `collected_by_staff_id=eq.${staffUserId}`,
        },
        () => scheduleSilentSync(true)
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "event_settings",
        },
        () => scheduleSilentSync(true)
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "audit_log",
        },
        (payload) => {
          const row = (payload.new ?? {}) as {
            action?: string;
            staff_id?: string | null;
            target_id?: string | null;
          };
          const act = row.action ?? "";
          if (
            act === "CR_ANNOUNCEMENT" ||
            act === "CR_ANNOUNCEMENT_DELETED" ||
            act === "CR_ANNOUNCEMENT_PINNED" ||
            act === "TOGGLE_CR_PASSES" ||
            row.target_id === staffUserId ||
            ((act === "CR_TRANSFER_APPROVED" ||
              act === "CR_TRANSFER_REJECTED" ||
              act === "STAFF_TOGGLE_ACTIVE") &&
              row.staff_id !== staffUserId)
          ) {
            scheduleSilentSync(true);
          }
        }
      )
      .subscribe();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        scheduleSilentSync(false);
      }
    };
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
      void supabase.removeChannel(channel);
    };
  }, [handleRefreshData, staffUserId]);

  function goToOnboardingStep(nextStep: number) {
    const clamped = Math.max(
      0,
      Math.min(CR_ONBOARDING_STEPS.length - 1, nextStep)
    );
    setOnboardingStep(clamped);
    const target = CR_ONBOARDING_STEPS[clamped]?.pointsTo;
    if (target === "collect" || target === "transfer" || target === "passes") {
      setActiveTab(target);
      if (target === "transfer" && !trAmount && remainingBalance > 0) {
        setTrAmount(String(remainingBalance));
      }
    }
  }

  function finishOnboarding() {
    setShowOnboarding(false);
    fetch("/api/cr/onboarding-seen", { method: "POST" }).catch(() => undefined);
  }

  async function uploadReceiptFile(
    file: File | undefined,
    onDone: (path: string) => void,
    setBusy: (b: boolean) => void,
    setErr: (e: string | null) => void,
    onCompressed?: (compressedFile: File) => void | Promise<void>
  ) {
    if (!file) return;
    setErr(null);
    setBusy(true);
    try {
      const compressed = await compressImageClient(file, {
        maxLongEdge: 1400,
        quality: 0.78,
        maxBytes: 550 * 1024,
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
        const msg = json?.error ?? "Receipt upload failed.";
        setErr(msg);
        pushToast(msg, "error");
        return;
      }

      onDone(json.path);
      if (onCompressed) {
        await onCompressed(compressed);
      }
      const kb = Math.max(1, Math.round(compressed.size / 1024));
      pushToast(`Receipt uploaded (${kb} KB)`, "success");
    } catch {
      setErr("Network error uploading receipt.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitStudent(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!normalizePakPhone(phone)) {
      setError("Enter a valid Pakistani mobile number (e.g. 03001234567).");
      return;
    }

    if (cnic.replace(/\D/g, "").length !== 13) {
      setError("Enter a valid 13-digit CNIC (e.g. 16101-1234567-1).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/cr/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          cnic: cnic.trim(),
          email: email.trim(),
          payMethod: "cash",
        }),
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        id?: string;
        regId?: string;
        stats?: { count: number; totalCash: number };
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.regId) {
        const msg = json?.error ?? "Unable to record student entry.";
        setError(msg);
        pushToast(msg, "error");
        return;
      }

      const prevCount = count;
      const nextCount = json.stats?.count ?? prevCount + 1;
      if (json.stats) {
        setCount(json.stats.count);
        setTotalCash(json.stats.totalCash);
      } else {
        setCount((prev) => prev + 1);
        setTotalCash((prev) => prev + feeAmount);
      }

      const CR_MILESTONES = [10, 15, 25, 30, 50] as const;
      const crossedMilestone = [...CR_MILESTONES]
        .reverse()
        .find((m) => prevCount < m && nextCount >= m);
      if (crossedMilestone) {
        try {
          const storageKey = `awkum_cr_milestone_${staffUserId}`;
          const lastCelebrated = Number(
            window.localStorage.getItem(storageKey) ?? "0"
          );
          if (crossedMilestone > lastCelebrated) {
            window.localStorage.setItem(storageKey, String(crossedMilestone));
            setMilestoneBanner(crossedMilestone);
            pushToast(
              `Milestone reached! ${crossedMilestone} students registered by your desk.`,
              "success"
            );
          }
        } catch {
          setMilestoneBanner(crossedMilestone);
        }
      }

      const createdEntry: CrStudentEntry = {
        id: json.id || safeRandomId(),
        regId: json.regId,
        fullName: fullName.trim(),
        phone: phone.trim(),
        cnic: cnic.trim(),
        payMethod: "cash",
        amount: feeAmount,
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      setEntries((prev) => [createdEntry, ...prev]);

      setLastSubmitted({
        regId: json.regId,
        studentName: fullName.trim(),
      });

      // Reset form cleanly for fast next entry
      setFullName("");
      setPhone("");
      setCnic("");
      setEmail("");
      pushToast(
        `Recorded ${json.regId}. Your cash submission is awaiting verification.`,
        "success"
      );
      window.dispatchEvent(new CustomEvent("awkum-sync-notifications"));
      if (getBrowserNotificationPref(`awkum_browser_notify_cr_${staffUserId}`)) {
        sendBrowserNotification(
          "Payment Request Received",
          `Your cash submission for ${createdEntry.fullName} (${json.regId}) has been received. Please wait while your request is being verified.`,
          `cr-reg-${json.regId}`
        );
      }
    } catch {
      setError("Network error submitting entry.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitTransfer(e: FormEvent) {
    e.preventDefault();
    setTrError(null);

    const hasSelectable = selectablePendingEntries.length > 0;
    if (hasSelectable && selectedPendingEntries.length === 0) {
      setTrError("Please checkmark at least one student to settle.");
      return;
    }

    const parsedAmount = hasSelectable ? selectedTotal : Number(trAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setTrError("Enter a valid transfer amount.");
      return;
    }
    if (parsedAmount > remainingBalance) {
      setTrError(
        `Transfer amount exceeds your remaining cash balance (${remainingBalance.toLocaleString()} PKR).`
      );
      return;
    }

    if (trMethod !== "cash") {
      if (trTrxId.trim().length < 6) {
        setTrError("Enter Transaction / Reference ID for online transfer.");
        return;
      }
      if (!trReceiptPath) {
        setTrError("Upload your transfer receipt screenshot.");
        return;
      }
    }

    setTrSubmitting(true);
    const includesOwnFee = hasSelectable
      ? Boolean(ownRegId && selectedPendingEntries.some((s) => s.id === ownRegId))
      : trNotes.toLowerCase().includes("own fee");
    try {
      const res = await fetch("/api/cr/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parsedAmount,
          transferMethod: trMethod,
          trxId: trMethod === "cash" ? null : trTrxId.trim(),
          receiptPath: trMethod === "cash" ? null : trReceiptPath,
          receiptIssueFlag: trMethod === "cash" ? null : trReceiptIssueFlag,
          notes: trNotes.trim() || null,
          isOwnFee: includesOwnFee,
          selectedRegistrationIds: hasSelectable
            ? selectedPendingEntries.map((s) => s.id)
            : undefined,
        }),
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        receiptUrl?: string | null;
        transfer?: {
          id: string;
          amount: number;
          transfer_method: "cash" | "easypaisa" | "bank";
          trx_id: string | null;
          notes: string | null;
          status: "pending" | "approved" | "rejected";
          admin_notes: string | null;
          created_at: string;
          reviewed_at: string | null;
        };
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.transfer) {
        const msg = json?.error ?? "Failed to submit transfer.";
        setTrError(msg);
        pushToast(msg, "error");
        return;
      }

      const t = json.transfer;
      setTransfers((prev) => [
        {
          id: t.id,
          amount: t.amount,
          transferMethod: t.transfer_method,
          trxId: t.trx_id,
          notes: t.notes,
          status: t.status,
          adminNotes: t.admin_notes,
          createdAt: t.created_at,
          reviewedAt: t.reviewed_at,
          receiptUrl: json.receiptUrl ?? null,
          adminReceiptUrl: null,
        },
        ...prev,
      ]);

      setSelectedStudentIds([]);
      setTrAmount("");
      setTrTrxId("");
      setTrReceiptPath(null);
      setTrReceiptImageData(null);
      setTrReceiptIssueFlag(null);
      setTrNotes("");
      if (includesOwnFee) {
        setOwnFeeStatus("pending_verification");
      }
      pushToast(
        "Your payment request has been received. Please wait while your request is being verified.",
        "success"
      );
      window.dispatchEvent(new CustomEvent("awkum-sync-notifications"));
      if (getBrowserNotificationPref(`awkum_browser_notify_cr_${staffUserId}`)) {
        sendBrowserNotification(
          "Payment Request Received",
          `Your payment request (${t.amount.toLocaleString()} PKR) has been received. Please wait while your request is being verified.`,
          `cr-tr-${t.id}`
        );
      }
      router.refresh();
    } catch {
      setTrError("Network error submitting transfer.");
    } finally {
      setTrSubmitting(false);
    }
  }

  async function handleDownloadPass(entry: CrStudentEntry) {
    if (entry.passDownloadUrl) {
      const a = document.createElement("a");
      a.href = entry.passDownloadUrl;
      a.download = `${entry.fullName.replace(/[^a-zA-Z0-9_-]+/g, "_")}-${entry.regId}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    setDownloadingId(entry.id);
    try {
      const res = await fetch("/api/cr/passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId: entry.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        downloadUrl?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.downloadUrl) {
        pushToast(json?.error ?? "Unable to generate pass.", "error");
        return;
      }

      setEntries((prev) =>
        prev.map((item) =>
          item.id === entry.id
            ? { ...item, passDownloadUrl: json.downloadUrl }
            : item
        )
      );

      const a = document.createElement("a");
      a.href = json.downloadUrl;
      a.download = `${entry.fullName.replace(/[^a-zA-Z0-9_-]+/g, "_")}-${entry.regId}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      pushToast(`Downloaded pass for ${entry.fullName}`, "success");
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDownloadAllPasses() {
    if (approvedEntries.length === 0) return;
    setDownloadingAll(true);
    try {
      for (const entry of approvedEntries) {
        await handleDownloadPass(entry);
        await new Promise((r) => setTimeout(r, 250));
      }
    } finally {
      setDownloadingAll(false);
    }
  }

  const classLabel = `${assignedProgram.toUpperCase()} · Sem ${assignedSemester} · Sec ${assignedSection}`;
  const currentGuideTarget = showOnboarding
    ? CR_ONBOARDING_STEPS[onboardingStep]?.pointsTo
    : null;

  return (
    <div className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 pb-28 sm:pb-24">
      <header className="sticky top-0 z-30 border-b border-[#e8e0d4] bg-[#faf8f5]/98">
        <div className="mx-auto max-w-2xl px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-white p-1 ring-1 ring-orange-200 flex items-center justify-center shrink-0">
              <Image
                src="/images/brand/cs-awkum-badge.webp"
                alt="AWKUM CS Crest"
                width={32}
                height={32}
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {staffName}
                </p>
                <span
                  className={`rounded-md border px-1.5 py-0.5 font-mono-code text-[10px] font-bold uppercase shrink-0 ${
                    role === "gr"
                      ? "bg-fuchsia-50 border-fuchsia-200 text-fuchsia-700"
                      : "bg-orange-100 border-orange-200 text-orange-700"
                  }`}
                >
                  {role}
                </span>
              </div>
              <p className="font-mono-code text-[11px] text-slate-500 truncate">
                {classLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <NotificationBell
              userId={staffUserId}
              audience="cr"
              onNewAnnouncements={handleAnnouncementsSync}
            />
            <button
              type="button"
              onClick={() => {
                void handleRefreshData(false);
              }}
              disabled={refreshing}
              title="Refresh live status"
              aria-label="Refresh live status"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin text-orange-600" : ""}`} />
            </button>
            <LogoutButton
              redirectTo="/login"
              label="Logout"
              iconOnly
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 transition-colors cursor-pointer shrink-0"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-4 space-y-4">
        {showOnboarding && (
          <CrOnboardingGuideBanner
            step={onboardingStep}
            onSelectStep={goToOnboardingStep}
            onBack={() => goToOnboardingStep(onboardingStep - 1)}
            onNext={() => goToOnboardingStep(onboardingStep + 1)}
            onFinish={finishOnboarding}
          />
        )}

        {/* Quick Context + Guide Bar (keeps top header roomy on mobile) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Class Cash Overview
            </p>
            {ownFeeStatus === "verified" ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                Own Fee Verified
              </span>
            ) : ownFeeStatus === "pending_verification" ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-blue-700">
                <Clock className="h-3 w-3" />
                Own Fee Pending
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setShowOwnFeeModal(true)}
                className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                Own Fee Due · {feeAmount.toLocaleString()} PKR
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <a
              href={`https://wa.me/${adminContactPhone
                .replace(/\D/g, "")
                .replace(/^0/, "92")}?text=${encodeURIComponent(
                `Assalam-o-Alaikum, I am ${staffName} (${role.toUpperCase()} · ${assignedProgram.toUpperCase()} · Sem ${assignedSemester} · Sec ${assignedSection}). My question: `
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 transition-colors shadow-2xs"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" />
              WhatsApp Query
            </a>
            <button
              type="button"
              onClick={() => {
                setShowOnboarding(true);
                goToOnboardingStep(0);
              }}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-white px-3 text-[11px] font-bold text-orange-700 hover:bg-orange-50 transition-colors cursor-pointer shadow-2xs"
            >
              <Compass className="h-3.5 w-3.5 shrink-0" />
              Portal Guide
            </button>
          </div>
        </div>

        {/* Cash Ledger Summary */}
        <div
          className={`grid grid-cols-3 gap-2 rounded-2xl transition-all ${
            currentGuideTarget === "summary"
              ? "ring-2 ring-orange-500 ring-offset-2 ring-offset-[#faf8f5]"
              : ""
          }`}
        >
          <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3 shadow-xs space-y-1 min-w-0">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap">
              <Users className="h-3 w-3 text-orange-600 shrink-0" />
              <span className="truncate">Students</span>
            </div>
            <p className="font-mono-code text-lg sm:text-2xl font-extrabold text-slate-900">
              {count}
            </p>
          </div>

          <div className="rounded-2xl border border-orange-200 bg-white p-3 shadow-xs space-y-1 min-w-0">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap">
              <Banknote className="h-3 w-3 text-orange-600 shrink-0" />
              <span className="truncate">Collected</span>
            </div>
            <p className="font-mono-code text-base sm:text-2xl font-extrabold text-orange-600 truncate">
              {totalCash.toLocaleString()} <span className="text-[10px] font-bold">PKR</span>
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-white p-3 shadow-xs space-y-1 min-w-0">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap">
              <Send className="h-3 w-3 text-emerald-600 shrink-0" />
              <span className="truncate">Balance Due</span>
            </div>
            <p className="font-mono-code text-base sm:text-2xl font-extrabold text-emerald-700 truncate">
              {remainingBalance.toLocaleString()} <span className="text-[10px] font-bold">PKR</span>
            </p>
          </div>
        </div>

        {/* Separated Cash vs Online Settled Pills */}
        {(settledCashTotal > 0 || settledOnlineTotal > 0) && (
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 flex items-center justify-between gap-2 text-xs min-w-0">
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900 truncate">
                <Banknote className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                <span className="truncate">Cash Settled</span>
              </span>
              <span className="font-mono-code font-extrabold text-amber-950 shrink-0">
                {settledCashTotal.toLocaleString()} PKR
              </span>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2 flex items-center justify-between gap-2 text-xs min-w-0">
              <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-900 truncate">
                <Smartphone className="h-3.5 w-3.5 text-indigo-700 shrink-0" />
                <span className="truncate">Online / EasyPaisa</span>
              </span>
              <span className="font-mono-code font-extrabold text-indigo-950 shrink-0">
                {settledOnlineTotal.toLocaleString()} PKR
              </span>
            </div>
          </div>
        )}

        {/* Celebratory Submission Milestone Banner */}
        {milestoneBanner !== null && (
          <div
            role="status"
            className="rounded-2xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-white to-orange-50 px-4 py-3 shadow-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                <Award className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                  Congratulations, {staffName}! {milestoneBanner} Student Milestone Reached
                </p>
                <p className="text-[11px] text-slate-600">
                  Awesome leadership for {assignedProgram} Sem {assignedSemester} Sec {assignedSection} — keep the momentum going!
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMilestoneBanner(null)}
              aria-label="Dismiss milestone banner"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Settlement & Approval Guidance Strip */}
        {remainingBalance > 0 ? (
          <div className="rounded-2xl border border-orange-200 bg-orange-50/90 px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-orange-950">
                {remainingBalance.toLocaleString()} PKR awaiting settlement
              </p>
              <p className="text-[11px] text-orange-800/90">
                Students are approved once your payment is submitted &amp; verified by Admin.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab("transfer");
                setTrAmount(String(remainingBalance));
              }}
              className="min-h-[36px] shrink-0 rounded-xl bg-orange-600 px-3 text-xs font-bold text-white shadow-xs hover:bg-orange-700 active:scale-[0.97] transition-all cursor-pointer"
            >
              Settle Now
            </button>
          </div>
        ) : pendingCount > 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-900">
            <Clock className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>{pendingCount}</strong> student{pendingCount === 1 ? "" : "s"} awaiting Admin verification.
            </span>
          </div>
        ) : null}

        {/* Tab Switcher */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#e7dfd4] bg-white p-1.5 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab("collect")}
            className={`min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-all active:scale-[0.97] cursor-pointer ${
              activeTab === "collect"
                ? "bg-orange-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Students ({entries.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("transfer");
              if (!trAmount && remainingBalance > 0) {
                setTrAmount(String(remainingBalance));
              }
            }}
            className={`min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-all active:scale-[0.97] cursor-pointer ${
              activeTab === "transfer"
                ? "bg-orange-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Transfer ({transfers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("passes")}
            className={`min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-all active:scale-[0.97] cursor-pointer ${
              activeTab === "passes"
                ? "bg-orange-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Passes ({approvedEntries.length})
          </button>
        </div>

        {activeTab === "collect" ? (
          <>
            {lastSubmitted && (
              <div
                role="status"
                className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 space-y-1.5 shadow-sm"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-emerald-950">
                      Submitted! <strong>{lastSubmitted.studentName}</strong>{" "}
                      recorded
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      {feeAmount.toLocaleString()} PKR · Sent to Admin under{" "}
                      <strong>{staffName}</strong>. Once approved &amp; released,
                      download their pass in the <strong>Passes</strong> tab.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div
              className={`rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-sm space-y-5 transition-all ${
                currentGuideTarget === "collect"
                  ? "ring-2 ring-orange-500 ring-offset-2 ring-offset-[#faf8f5]"
                  : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-extrabold text-slate-900">
                    Register Class Student
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Auto-assigned to <strong>{classLabel}</strong> · Fee{" "}
                    <strong>{feeAmount.toLocaleString()} PKR</strong>
                  </p>
                </div>
                {!liveCashOpen && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 border border-rose-200 px-2.5 py-1 text-[11px] font-bold text-rose-700">
                    <Lock className="h-3 w-3" />
                    Closed
                  </span>
                )}
              </div>

              {!liveCashOpen ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                  Student intake is currently paused by Admin.
                </div>
              ) : (
                <form onSubmit={handleSubmitStudent} className="space-y-4">
                  <Input
                    label="Student Full Name"
                    placeholder="e.g. Muhammad Hamza"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Student Mobile Number"
                      type="tel"
                      inputMode="tel"
                      placeholder="03001234567"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                    />
                    <Input
                      label="Student CNIC"
                      placeholder="16101-1234567-1"
                      value={cnic}
                      onChange={(e) => setCnic(formatCnicInput(e.target.value))}
                      required
                    />
                  </div>

                  <Input
                    label="Email (Optional)"
                    type="email"
                    placeholder="student@awkum.edu.pk"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />

                  <div className="rounded-2xl border border-orange-200 bg-[#faf8f5] px-4 py-3 text-xs text-slate-700 flex items-center justify-between gap-2">
                    <span>
                      Submitted under <strong>{staffName}</strong> ({classLabel})
                    </span>
                    <span className="font-mono-code font-extrabold text-orange-700 shrink-0">
                      {feeAmount.toLocaleString()} PKR
                    </span>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 flex items-start gap-2"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={submitting}
                    className="w-full text-sm sm:text-base"
                  >
                    Register Student · {feeAmount.toLocaleString()} PKR
                  </Button>
                </form>
              )}
            </div>

            {/* Recent Entries List */}
            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 space-y-3 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-slate-900">
                  Your Recorded Students ({entries.length})
                </h2>
                {entries.length > 0 && (
                  <div className="flex items-center gap-1 rounded-xl border border-[#e7dfd4] bg-[#faf8f5] p-0.5 text-[11px] font-bold">
                    {(["all", "pending", "approved"] as const).map((statusKey) => (
                      <button
                        key={statusKey}
                        type="button"
                        onClick={() => setStudentStatusFilter(statusKey)}
                        className={`rounded-lg px-2.5 py-1 capitalize transition-colors cursor-pointer ${
                          studentStatusFilter === statusKey
                            ? "bg-orange-600 text-white shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {statusKey}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {entries.length > 0 && (
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search student name, Reg ID, phone or CNIC..."
                    className="w-full min-h-[38px] rounded-xl border border-[#e7dfd4] bg-[#faf8f5] pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-400"
                  />
                </div>
              )}

              {entries.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No students recorded yet. Use the form above to submit your first entry.
                </p>
              ) : filteredEntries.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No students match your current search or filter.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="divide-y divide-[#f0e9de]">
                    {paginatedEntries.map((entry) => {
                      const isApproved = entry.status === "approved";
                      const isRejected = entry.status === "rejected";
                      const badgeClasses = isApproved
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : isRejected
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : "border-amber-200 bg-amber-50 text-amber-800";
                      const statusLabel = isApproved
                        ? "Approved"
                        : isRejected
                          ? "Rejected"
                          : "Pending";
                      return (
                        <div
                          key={entry.id}
                          className="py-3 space-y-1 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-bold text-slate-900 text-sm truncate">
                              {entry.fullName}
                            </p>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {entry.status === "pending" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingEntry({
                                      id: entry.id,
                                      regId: entry.regId,
                                      fullName: entry.fullName,
                                      program: assignedProgram as ProgramType,
                                      semester: assignedSemester,
                                      section: assignedSection as "A" | "B" | "C",
                                      phone: entry.phone,
                                      cnic: entry.cnic,
                                      email: null,
                                      status: entry.status as RegStatus,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white hover:border-orange-300 px-2 py-0.5 text-[10px] font-bold text-slate-700 transition-colors cursor-pointer"
                                  title="Edit pending student details"
                                >
                                  <Pencil className="h-2.5 w-2.5 text-orange-600" />
                                  Edit
                                </button>
                              )}
                              <span
                                className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono-code text-[10px] font-bold uppercase ${badgeClasses}`}
                              >
                                {statusLabel}
                              </span>
                            </div>
                          </div>
                          <p className="font-mono-code text-[11px] font-bold text-orange-700">
                            {entry.regId}
                          </p>
                          <p className="font-mono-code text-slate-600">
                            {entry.phone}
                            {entry.cnic ? ` · ${entry.cnic}` : ""}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {formatPktDateTime(entry.createdAt)} PKT
                          </p>
                        </div>
                      );
                    })}
                  </div>
                  <LoadMoreControls
                    totalItems={filteredEntries.length}
                    visibleCount={entriesVisible}
                    step={PAGE_STEP}
                    onLoadMore={() => setEntriesVisible((v) => v + PAGE_STEP)}
                    onShowAll={() => setEntriesVisible(filteredEntries.length)}
                  />
                </div>
              )}
            </div>
          </>
        ) : activeTab === "transfer" ? (
          <>
            {/* Transfer to Admin Tab */}
            <div
              className={`rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-sm space-y-4 transition-all ${
                currentGuideTarget === "transfer"
                  ? "ring-2 ring-orange-500 ring-offset-2 ring-offset-[#faf8f5]"
                  : ""
              }`}
            >
              <div>
                <h1 className="text-lg font-extrabold text-slate-900">
                  Transfer Collected Funds to Admin
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Submit end-of-day cash or online settlement to Admin. Remaining
                  unsubmitted cash balance:{" "}
                  <strong className="text-emerald-700">
                    {remainingBalance.toLocaleString()} PKR
                  </strong>
                </p>
              </div>

              {ownFeeStatus === "due" && !ownRegId && (
                <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-extrabold text-purple-950">
                      CR Own Party Fee Due ({feeAmount.toLocaleString()} PKR)
                    </p>
                    <p className="text-purple-800">
                      Tap to add &amp; select your own name ({staffName}) for{" "}
                      {feeAmount.toLocaleString()} PKR settlement.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={ownFeeBusy === "pay"}
                    onClick={handlePayOwnFeeNow}
                    className="max-w-full shrink-0 bg-purple-700 hover:bg-purple-800 whitespace-normal text-center leading-tight sm:whitespace-nowrap"
                  >
                    Select {staffName} ({feeAmount.toLocaleString()} PKR)
                  </Button>
                </div>
              )}

              {remainingBalance <= 0 ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  <span>
                    All collected cash is either approved or pending Admin review.
                  </span>
                </div>
              ) : (
                <form onSubmit={handleSubmitTransfer} className="space-y-4">
                  {/* Student Checklist for Settlement */}
                  {selectablePendingEntries.length > 0 && (
                    <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-extrabold text-slate-900">
                          1. Checkmark Students to Settle ({selectedPendingEntries.length}/
                          {selectablePendingEntries.length})
                        </p>
                        <button
                          type="button"
                          onClick={toggleSelectAllForTransfer}
                          className="text-[11px] font-bold text-orange-700 hover:underline cursor-pointer"
                        >
                          {selectedPendingEntries.length ===
                          selectablePendingEntries.length
                            ? "Clear All"
                            : "Select All"}
                        </button>
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                        {selectablePendingEntries.map((student) => {
                          const checked = selectedStudentIds.includes(student.id);
                          return (
                            <label
                              key={student.id}
                              className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs cursor-pointer transition-colors ${
                                checked
                                  ? "border-orange-400 bg-orange-50/70"
                                  : "border-[#e7dfd4] bg-white hover:border-orange-200"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleStudentForTransfer(student.id)}
                                  className="h-4 w-4 rounded border-slate-300 text-orange-600 shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="font-bold text-slate-900 truncate">
                                      {student.fullName}
                                    </p>
                                    {ownRegId === student.id && (
                                      <span className="rounded-md border border-purple-200 bg-purple-50 px-1.5 py-0.5 font-mono-code text-[9px] font-bold uppercase text-purple-800">
                                        CR OWN FEE
                                      </span>
                                    )}
                                  </div>
                                  <p className="font-mono-code text-[10px] text-slate-500">
                                    {student.regId} · {student.phone}
                                  </p>
                                </div>
                              </div>
                              <span className="font-mono-code font-bold text-orange-700 shrink-0">
                                {student.amount.toLocaleString()} PKR
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between border-t border-[#e7dfd4] pt-2 text-xs">
                        <span className="font-semibold text-slate-600">
                          Calculated Settlement Total:
                        </span>
                        <span className="font-mono-code text-sm font-extrabold text-emerald-700">
                          {selectedTotal.toLocaleString()} PKR
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selectablePendingEntries.length > 0 ? (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-slate-700">
                          Settlement Amount (Auto-Calculated)
                        </label>
                        <div className="min-h-[44px] flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 text-sm font-mono-code font-extrabold text-emerald-800">
                          <span>{selectedTotal.toLocaleString()} PKR</span>
                          <span className="text-[10px] font-bold uppercase text-emerald-700">
                            {selectedPendingEntries.length} Student
                            {selectedPendingEntries.length === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Input
                          label="Transfer Amount (PKR)"
                          type="number"
                          min={1}
                          max={remainingBalance}
                          value={trAmount}
                          onChange={(e) => setTrAmount(e.target.value)}
                          required
                        />
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setTrAmount(String(remainingBalance))}
                            className="rounded-lg border border-orange-200 bg-orange-50 px-2 py-1 text-[10px] font-bold text-orange-800 hover:bg-orange-100 cursor-pointer"
                          >
                            Full Due ({remainingBalance.toLocaleString()})
                          </button>
                          {remainingBalance > feeAmount && (
                            <button
                              type="button"
                              onClick={() => setTrAmount(String(feeAmount))}
                              className="rounded-lg border border-[#e7dfd4] bg-[#faf8f5] px-2 py-1 text-[10px] font-bold text-slate-700 hover:border-orange-300 cursor-pointer"
                            >
                              1 Student ({feeAmount.toLocaleString()})
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    <Select
                      label="Transfer Method"
                      value={trMethod}
                      onChange={(e) => {
                        const nextMethod = e.target.value as "cash" | "easypaisa" | "bank";
                        setTrMethod(nextMethod);
                        if (nextMethod === "cash") {
                          setTrReceiptImageData(null);
                        }
                      }}
                    >
                      <option value="cash">Cash Handover to Admin</option>
                      <option value="easypaisa">Online · Easypaisa Transfer</option>
                      <option value="bank">Online · Bank Transfer</option>
                    </Select>
                  </div>

                  {trMethod === "cash" ? (
                    <div className="rounded-2xl border border-orange-200 bg-[#faf8f5] p-4 space-y-1 text-xs text-slate-700">
                      <p className="font-bold text-slate-900">
                        Cash Handover Instructions
                      </p>
                      <p className="text-slate-600">
                        Submit this cash settlement request first. After submitting,
                        you can upload your written/signed Admin receipt{" "}
                        <strong>one-time</strong> in <strong>Settlement History</strong>{" "}
                        below.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-orange-200 bg-[#faf8f5] p-3.5 sm:p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 min-w-0">
                          {trMethod === "easypaisa" ? (
                            <Smartphone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <Building2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                          )}
                          <span className="truncate">
                            Send to {trMethod === "easypaisa" ? "Easypaisa" : "Bank"}
                          </span>
                        </p>
                        <span className="rounded-full bg-white border border-[#e7dfd4] px-2.5 py-0.5 text-[10px] font-bold text-slate-600 whitespace-nowrap shrink-0">
                          Copy Details
                        </span>
                      </div>

                      {paymentAccounts.filter((a) => a.method === trMethod).length === 0 ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          No active {trMethod === "easypaisa" ? "Easypaisa" : "Bank"} account is configured yet. Please contact Admin or choose Cash Handover.
                        </div>
                      ) : (
                        paymentAccounts
                          .filter((a) => a.method === trMethod)
                          .map((acc) => {
                            const numKey = `num-${acc.id}`;
                            const titleKey = `title-${acc.id}`;
                            const ibanKey = `iban-${acc.id}`;
                            return (
                              <div
                                key={acc.id}
                                className="rounded-xl border border-[#e7dfd4] bg-white p-3.5 text-xs space-y-2.5 shadow-2xs"
                              >
                                <div className="flex items-center justify-between gap-2 border-b border-[#f0e9de] pb-2">
                                  <p className="font-extrabold text-slate-900">
                                    {acc.bank_name ? `${acc.bank_name} · ${acc.label}` : acc.label}
                                  </p>
                                  <span className="rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] font-bold uppercase text-orange-700">
                                    {acc.method}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                      Account Title
                                    </p>
                                    <p className="font-bold text-slate-900 truncate">
                                      {acc.account_title}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyField(titleKey, acc.account_title, "Account title")
                                    }
                                    className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-[#faf8f5] px-2.5 text-[11px] font-semibold text-slate-700 hover:border-orange-300 shrink-0 cursor-pointer active:scale-[0.97]"
                                  >
                                    {copiedKey === titleKey ? (
                                      <>
                                        <Check className="h-3 w-3 text-emerald-600" />
                                        <span className="text-emerald-700">Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        Copy
                                      </>
                                    )}
                                  </button>
                                </div>

                                <div className="flex items-center justify-between gap-2 rounded-lg bg-[#faf8f5] border border-[#ede4d8] px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                      Account Number
                                    </p>
                                    <p className="font-mono-code text-sm font-extrabold text-slate-900 truncate">
                                      {acc.account_number}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyField(numKey, acc.account_number, "Account number")
                                    }
                                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 text-[11px] font-bold text-white hover:bg-orange-700 shrink-0 cursor-pointer active:scale-[0.97]"
                                  >
                                    {copiedKey === numKey ? (
                                      <>
                                        <Check className="h-3 w-3" />
                                        Copied!
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        Copy Number
                                      </>
                                    )}
                                  </button>
                                </div>

                                {acc.iban && (
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                        IBAN
                                      </p>
                                      <p className="font-mono-code text-[11px] font-semibold text-slate-700 break-all">
                                        {acc.iban}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyField(ibanKey, acc.iban ?? "", "IBAN")
                                      }
                                      className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-[#faf8f5] px-2.5 text-[11px] font-semibold text-slate-700 hover:border-orange-300 shrink-0 cursor-pointer active:scale-[0.97]"
                                    >
                                      {copiedKey === ibanKey ? (
                                        <>
                                          <Check className="h-3 w-3 text-emerald-600" />
                                          <span className="text-emerald-700">Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="h-3 w-3" />
                                          Copy
                                        </>
                                      )}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })
                      )}

                      <Input
                        label="Transaction / TRX ID"
                        placeholder="e.g. 9876543210"
                        value={trTrxId}
                        onChange={(e) => setTrTrxId(e.target.value)}
                        required
                      />

                      <label className="min-h-[46px] inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-orange-300 bg-white px-4 text-xs font-bold text-orange-800 cursor-pointer hover:bg-orange-50">
                        {trUploadingReceipt ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Uploading transfer receipt...
                          </>
                        ) : trReceiptPath ? (
                          <>
                            <FileCheck2 className="h-4 w-4 text-emerald-600" />
                            Transfer receipt attached (tap to replace)
                          </>
                        ) : (
                          <>
                            <Upload className="h-4 w-4" />
                            Upload Transfer Receipt Screenshot
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          disabled={trUploadingReceipt}
                          onChange={(e) => {
                            const selectedFile = e.target.files?.[0];
                            e.target.value = "";
                            void uploadReceiptFile(
                              selectedFile,
                              setTrReceiptPath,
                              setTrUploadingReceipt,
                              setTrError,
                              async (compressedFile) => {
                                const encoded = await fileToBase64Receipt(compressedFile);
                                setTrReceiptImageData(encoded);
                              }
                            );
                          }}
                        />
                      </label>

                      {trReceiptPath && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setTrReceiptPath(null);
                              setTrReceiptImageData(null);
                              setTrReceiptIssueFlag(null);
                            }}
                            className="text-[11px] font-semibold text-slate-500 hover:text-rose-700 underline cursor-pointer"
                          >
                            Clear attached receipt
                          </button>
                        </div>
                      )}

                      {trReceiptImageData && (
                        <ReceiptSlipCheckCard
                          mode="cr_precheck"
                          imageBase64={trReceiptImageData.base64}
                          mimeType={trReceiptImageData.mimeType}
                          expectedAmount={
                            selectablePendingEntries.length > 0
                              ? selectedTotal > 0
                                ? selectedTotal
                                : undefined
                              : Number(trAmount) > 0
                                ? Number(trAmount)
                                : undefined
                          }
                          claimedTrxId={trTrxId}
                          transferMethod={trMethod}
                          autoScan={true}
                          onQualityResult={(report) =>
                            setTrReceiptIssueFlag(
                              report.hasIssue ? report.issueSummary : null
                            )
                          }
                        />
                      )}
                    </div>
                  )}

                  <Input
                    label="Notes for Admin (Optional)"
                    placeholder="e.g. 5 students Day 1 cash settlement"
                    value={trNotes}
                    onChange={(e) => setTrNotes(e.target.value)}
                  />

                  {trError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 flex items-start gap-2"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{trError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={trSubmitting}
                    disabled={trUploadingReceipt}
                    className="w-full"
                  >
                    <Send className="h-4 w-4" />
                    Submit Settlement to Admin
                  </Button>
                </form>
              )}
            </div>

            {/* Transfer History */}
            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 space-y-3 shadow-xs">
              <h2 className="text-sm font-extrabold text-slate-900">
                Settlement History ({transfers.length})
              </h2>
              {transfers.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No transfers submitted to Admin yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {paginatedTransfers.map((t) => {
                    const isCash = t.transferMethod === "cash";
                    const methodLabel = isCash
                      ? "CASH PAYMENT"
                      : t.transferMethod === "easypaisa"
                        ? "ONLINE · EASYPAISA"
                        : "ONLINE · BANK";
                    const methodBadge = isCash
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-blue-200 bg-blue-50 text-blue-700";
                    return (
                      <div
                        key={t.id}
                        className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] min-w-0 max-w-full rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3.5 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-extrabold text-slate-900">
                              {t.amount.toLocaleString()} PKR
                            </p>
                            <span
                              className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${methodBadge}`}
                            >
                              {methodLabel}
                            </span>
                          </div>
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
                          Submitted: {formatPktDateTime(t.createdAt)} PKT
                        </p>

                      {t.trxId && (
                        <p className="font-mono-code text-slate-600 break-all">
                          TRX: {t.trxId}
                        </p>
                      )}
                      {t.notes && (() => {
                        const parsed = parseTransferNotes(t.notes);
                        return (
                          <div className="space-y-1">
                            {parsed.cleanNote && (
                              <p className="text-slate-600">{parsed.cleanNote}</p>
                            )}
                            {parsed.studentCodes.length > 0 && (
                              <p className="font-mono-code text-[11px] text-slate-600">
                                Students: {parsed.studentCodes.join(", ")}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                      {t.adminNotes && (
                        <p className="rounded-lg bg-white border border-[#e7dfd4] px-2.5 py-1.5 text-slate-700">
                          <strong>Admin Note:</strong> {t.adminNotes}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        {t.receiptUrl ? (
                          <a
                            href={t.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 py-1 font-semibold text-slate-700 hover:border-orange-300"
                          >
                            Your Receipt
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : t.transferMethod === "cash" ? (
                          <label className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 font-bold text-orange-800 hover:bg-orange-100 cursor-pointer">
                            {uploadingCashReceiptId === t.id ? (
                              <>
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Uploading...
                              </>
                            ) : (
                              <>
                                <Upload className="h-3 w-3" />
                                Upload Cash Receipt (One-Time)
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              disabled={uploadingCashReceiptId !== null}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                await uploadReceiptFile(
                                  file,
                                  async (path) => {
                                    const res = await fetch("/api/cr/transfers", {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({
                                        transferId: t.id,
                                        receiptPath: path,
                                      }),
                                    });
                                    const json = (await res.json().catch(() => null)) as {
                                      ok?: boolean;
                                      receiptUrl?: string | null;
                                      error?: string;
                                    } | null;
                                    if (!res.ok || !json?.ok) {
                                      pushToast(
                                        json?.error ?? "Failed to attach receipt.",
                                        "error"
                                      );
                                      return;
                                    }
                                    if (json.receiptUrl) {
                                      setTransfers((prev) =>
                                        prev.map((item) =>
                                          item.id === t.id
                                            ? { ...item, receiptUrl: json.receiptUrl ?? null }
                                            : item
                                        )
                                      );
                                    }
                                    pushToast("Cash receipt uploaded!", "success");
                                    router.refresh();
                                  },
                                  (busy) =>
                                    setUploadingCashReceiptId(busy ? t.id : null),
                                  setTrError
                                );
                              }}
                            />
                          </label>
                        ) : null}
                        {t.adminReceiptUrl && (
                          <a
                            href={t.adminReceiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            View Admin Return Receipt
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                    );
                  })}
                  <LoadMoreControls
                    totalItems={transfers.length}
                    visibleCount={transfersVisible}
                    step={PAGE_STEP}
                    onLoadMore={() => setTransfersVisible((v) => v + PAGE_STEP)}
                    onShowAll={() => setTransfersVisible(transfers.length)}
                  />
                </div>
              )}
            </div>
          </>
        ) : (
          <div
            className={`rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-sm space-y-4 transition-all ${
              currentGuideTarget === "passes"
                ? "ring-2 ring-orange-500 ring-offset-2 ring-offset-[#faf8f5]"
                : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-orange-600" />
                  Approved Student Passes ({approvedEntries.length})
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Download verified QR entry passes for your approved class students.
                </p>
              </div>

              {liveCrPassesEnabled && approvedEntries.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  loading={downloadingAll}
                  onClick={handleDownloadAllPasses}
                >
                  <Download className="h-4 w-4" />
                  Download All ({approvedEntries.length})
                </Button>
              )}
            </div>

            {!liveCrPassesEnabled ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex items-start gap-3">
                <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Pass Downloads Locked by Admin</p>
                  <p className="text-xs mt-0.5 text-amber-900/90">
                    You currently have{" "}
                    <strong>{approvedEntries.length}</strong> approved student(s).
                    Once Admin unlocks CR Pass Downloads, you can generate and
                    download all passes here.
                  </p>
                </div>
              </div>
            ) : approvedEntries.length === 0 ? (
              <p className="text-xs text-slate-500">
                No approved students yet. Once Admin verifies your payment &amp; students,
                their passes will appear here.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={passSearch}
                    onChange={(e) => setPassSearch(e.target.value)}
                    placeholder="Search approved passes by name, Reg ID or phone..."
                    className="w-full min-h-[38px] rounded-xl border border-[#e7dfd4] bg-[#faf8f5] pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-400"
                  />
                </div>
                {filteredApprovedEntries.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No approved passes match your search.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="divide-y divide-[#f0e9de]">
                      {paginatedApprovedEntries.map((entry) => (
                        <div
                          key={entry.id}
                          className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] min-w-0 py-3.5 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-bold text-slate-900 text-sm truncate">
                              {entry.fullName}
                            </p>
                            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono-code text-[10px] font-bold uppercase text-emerald-700">
                              {entry.checkedIn ? "Checked In" : "Approved"}
                            </span>
                          </div>
                          <p className="font-mono-code text-[11px] font-bold text-orange-700">
                            {entry.regId}
                          </p>
                          <p className="font-mono-code text-slate-600">
                            {entry.phone}
                            {entry.cnic ? ` · ${entry.cnic}` : ""}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <p className="text-[11px] text-slate-400">
                              {formatPktDateTime(entry.createdAt)} PKT
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              loading={downloadingId === entry.id}
                              disabled={downloadingAll}
                              onClick={() => handleDownloadPass(entry)}
                              className="shrink-0"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download Pass
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <LoadMoreControls
                      totalItems={filteredApprovedEntries.length}
                      visibleCount={passesVisible}
                      step={PAGE_STEP}
                      onLoadMore={() => setPassesVisible((v) => v + PAGE_STEP)}
                      onShowAll={() => setPassesVisible(filteredApprovedEntries.length)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      <Modal
        open={
          announcementsLoaded &&
          unackAnnouncements.length === 0 &&
          showOwnFeeModal &&
          ownFeeStatus === "due"
        }
        onClose={handleRemindOwnFeeLater}
        title="Party Registration Fee"
        size="md"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 pb-1">
            <div className="h-11 w-11 rounded-xl bg-white p-1.5 ring-1 ring-[#e2d8ca] flex items-center justify-center shrink-0">
              <Image
                src="/images/brand/cs-awkum-badge.webp"
                alt="AWKUM CS Crest"
                width={36}
                height={36}
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-slate-900 truncate">
                {staffName}
              </p>
              <p className="text-xs text-slate-500 truncate">{classLabel}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] divide-y divide-[#ede4d8] text-xs">
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-600">Account Type</span>
              <span className="font-bold text-slate-900 uppercase">{role} · Self Fee</span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-600">Status</span>
              <span className="font-bold text-rose-700">Payment Due</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold text-slate-700">Payable Amount</span>
              <span className="font-mono-code text-base font-extrabold text-slate-900">
                {feeAmount.toLocaleString()} PKR
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Your own event pass registration fee is pending. Pay now to select your
            name in Settlement and submit for Admin verification.
          </p>

          <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="md"
              className="flex-1"
              disabled={ownFeeBusy === "pay"}
              onClick={handleRemindOwnFeeLater}
            >
              Remind Later (18h)
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              className="flex-1"
              loading={ownFeeBusy === "pay"}
              onClick={handlePayOwnFeeNow}
            >
              Pay Now · {feeAmount.toLocaleString()} PKR
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={unackAnnouncements.length > 0}
        onClose={() => {
          if (unackAnnouncements[0]) {
            handleAcknowledgeAnnouncement(unackAnnouncements[0].id);
          }
        }}
        title={
          unackAnnouncements[0]?.priority === "urgent"
            ? "Urgent Department Notice"
            : "Department Notice"
        }
        size="md"
      >
        {unackAnnouncements[0] && (() => {
          const ann = unackAnnouncements[0];
          const isLongAnn =
            ann.message.length > 180 || ann.message.split("\n").length > 4;
          const displayMsg =
            isLongAnn && !annExpanded
              ? `${ann.message.slice(0, 180).trimEnd()}...`
              : ann.message;

          return (
            <div className="space-y-4 min-w-0 max-w-full overflow-hidden">
              <div
                className={`min-w-0 max-w-full overflow-hidden rounded-2xl border border-[#e7dfd4] border-l-4 bg-[#faf8f5] p-3.5 sm:p-4 space-y-2.5 ${
                  ann.priority === "urgent"
                    ? "border-l-rose-600"
                    : "border-l-orange-600"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide ${
                      ann.priority === "urgent" ? "text-rose-700" : "text-orange-700"
                    }`}
                  >
                    <Megaphone className="h-3.5 w-3.5 shrink-0" />
                    {ann.priority === "urgent" ? "Urgent Notice" : "Notice"}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {formatPktDateTime(ann.createdAt)} PKT
                  </span>
                </div>

                <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                  {ann.title}
                </h3>

                <RichAnnouncementBody
                  message={displayMsg}
                  fullMessage={ann.message}
                />

                {isLongAnn && (
                  <button
                    type="button"
                    onClick={() => setAnnExpanded((v) => !v)}
                    className="text-xs font-bold text-orange-700 hover:underline cursor-pointer"
                  >
                    {annExpanded ? "Show less" : "Read more"}
                  </button>
                )}

                <div className="pt-2 border-t border-[#e7dfd4] flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>By {ann.createdByName}</span>
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                className="w-full"
                onClick={() => handleAcknowledgeAnnouncement(ann.id)}
              >
                OK
              </Button>
            </div>
          );
        })()}
      </Modal>

      <CrAiIntroPopup
        staffUserId={staffUserId}
        staffName={staffName}
        role={role}
        pausedByHigherModal={Boolean(activeAnnouncementId)}
      />

      <EditStudentModal
        student={editingEntry}
        open={editingEntry !== null}
        mode="cr"
        onClose={() => setEditingEntry(null)}
        onSaved={(updated) => {
          setEntries((prev) =>
            prev.map((item) =>
              item.id === updated.id
                ? {
                    ...item,
                    fullName: updated.fullName,
                    regId: updated.regId,
                    phone: updated.phone,
                    cnic: updated.cnic,
                  }
                : item
            )
          );
          router.refresh();
        }}
      />

      <AiCopilotDrawer
        roleScope="cr_gr"
        title={role === "gr" ? "GR AI Assistant" : "CR AI Assistant"}
        subtitle="AWKUM CS Welcome & Farewell Party"
        staffName={staffName}
        staffRole={role}
        starterChips={[
          "How much fee is still pending from my class?",
          "Show my students with unpaid dues",
          "What is the EasyPaisa or Bank account number?",
          "How does my role work step by step?",
        ]}
      />
    </div>
  );
}

export function CrCashDesk(props: CrCashDeskProps) {
  return (
    <MotionProvider>
      <ToastProvider>
        <CashDeskInner {...props} />
      </ToastProvider>
    </MotionProvider>
  );
}
