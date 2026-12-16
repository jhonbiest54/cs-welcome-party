"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  Pencil,
  Plus,
  Receipt,
  Search,
  Smartphone,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
} from "lucide-react";
import {
  Button,
  Card,
  Input,
  LoadMoreControls,
  Modal,
  Select,
  useToast,
} from "@/components/ui";
import { compressImageClient } from "@/lib/client/compress-image";
import type { EventFinanceSummary } from "@/lib/admin/expenses";
import type {
  ExpenseCategory,
  ExpensePaySource,
  ExpenseStatus,
} from "@/types/database";

export interface ExpenseClientItem {
  id: string;
  title: string;
  category: ExpenseCategory;
  customCategoryLabel: string | null;
  vendorName: string | null;
  amount: number;
  paySource: ExpensePaySource;
  paymentAccountId: string | null;
  paymentAccountLabel: string | null;
  receiptPath: string | null;
  receiptUrl: string | null;
  status: ExpenseStatus;
  notes: string | null;
  incurredAt: string;
  recordedBy: string;
  recordedByName: string;
  createdAt: string;
}

export interface ExpenseAccountOption {
  id: string;
  label: string;
  method: string;
  account_number: string;
}

const CATEGORY_OPTIONS: Array<{
  value: ExpenseCategory;
  label: string;
  hint: string;
}> = [
  { value: "hall_booking", label: "Hall Booking", hint: "Main marquee / auditorium rent & advance" },
  {
    value: "hall_extra_charges",
    label: "Hall Extra Charges",
    hint: "Generator, overtime, security, cleaning, crockery",
  },
  { value: "band_music", label: "Band / Live Music", hint: "Live band, instruments & stage crew" },
  { value: "singer_artist", label: "Singer / Guest Artist", hint: "Solo singer, performer or guest appearance" },
  { value: "hosting_anchor", label: "Hosting / Anchor / MC", hint: "Event host, anchor & stage coordination" },
  { value: "food_catering", label: "Food & Catering", hint: "Dinner, refreshments, water & serving staff" },
  { value: "decor_stage", label: "Stage & Decor", hint: "Backdrop, lighting arch, flowers & seating" },
  { value: "sound_lighting", label: "Sound & Lighting", hint: "DJ sound, trusses, spotlights & mics" },
  { value: "printing_passes", label: "Printing & Passes", hint: "Physical passes, lanyards, banners & flexes" },
  { value: "photography_media", label: "Photography & Media", hint: "DSLR coverage, reels, drone & editing" },
  { value: "transport_logistics", label: "Transport & Logistics", hint: "Artist/equipment transport & fuel" },
  { value: "custom", label: "Custom Expense", hint: "Enter a custom category label" },
];

function categoryLabel(cat: ExpenseCategory, customLabel: string | null): string {
  if (cat === "custom" && customLabel?.trim()) return customLabel.trim();
  return CATEGORY_OPTIONS.find((c) => c.value === cat)?.label ?? cat;
}

function formatPktDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-PK", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function toLocalDateInput(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function ExpensesManagerClient({
  initialItems,
  initialSummary,
  accounts,
}: {
  initialItems: ExpenseClientItem[];
  initialSummary: EventFinanceSummary;
  accounts: ExpenseAccountOption[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [items, setItems] = useState<ExpenseClientItem[]>(initialItems);
  const [summary, setSummary] = useState<EventFinanceSummary>(initialSummary);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<"all" | ExpenseCategory>("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | ExpensePaySource>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | ExpenseStatus>("all");
  const [visibleCount, setVisibleCount] = useState(12);

  // Modal state (Add / Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("hall_booking");
  const [customLabel, setCustomLabel] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [amount, setAmount] = useState("");
  const [paySource, setPaySource] = useState<ExpensePaySource>("cash");
  const [paymentAccountId, setPaymentAccountId] = useState(accounts[0]?.id ?? "");
  const [status, setStatus] = useState<ExpenseStatus>("paid");
  const [incurredDate, setIncurredDate] = useState(() => toLocalDateInput(null));
  const [notes, setNotes] = useState("");
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  async function refreshFromApi() {
    const res = await fetch("/api/admin/expenses", { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      items?: ExpenseClientItem[];
      summary?: EventFinanceSummary;
    } | null;
    if (res.ok && json?.ok && json.items && json.summary) {
      setItems(json.items);
      setSummary(json.summary);
    }
    router.refresh();
  }

  function openCreateModal() {
    setEditingId(null);
    setTitle("");
    setCategory("hall_booking");
    setCustomLabel("");
    setVendorName("");
    setAmount("");
    setPaySource("cash");
    setPaymentAccountId(accounts[0]?.id ?? "");
    setStatus("paid");
    setIncurredDate(toLocalDateInput(null));
    setNotes("");
    setReceiptPath(null);
    setModalOpen(true);
  }

  function openEditModal(item: ExpenseClientItem) {
    setEditingId(item.id);
    setTitle(item.title);
    setCategory(item.category);
    setCustomLabel(item.customCategoryLabel ?? "");
    setVendorName(item.vendorName ?? "");
    setAmount(String(item.amount));
    setPaySource(item.paySource);
    setPaymentAccountId(item.paymentAccountId ?? accounts[0]?.id ?? "");
    setStatus(item.status);
    setIncurredDate(toLocalDateInput(item.incurredAt));
    setNotes(item.notes ?? "");
    setReceiptPath(item.receiptPath);
    setModalOpen(true);
  }

  async function handleReceiptUpload(file: File | undefined) {
    if (!file) return;
    setUploadingReceipt(true);
    try {
      const compressed = await compressImageClient(file, {
        maxLongEdge: 1400,
        quality: 0.78,
        maxBytes: 550 * 1024,
        centerFace: false,
      });
      const fd = new FormData();
      fd.set("purpose", "receipt");
      fd.set("folder", "expenses");
      fd.set("file", compressed);

      const res = await fetch("/api/upload-url", { method: "POST", body: fd });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        path?: string;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.path) {
        pushToast(json?.error ?? "Receipt upload failed.", "error");
        return;
      }
      setReceiptPath(json.path);
      const kb = Math.max(1, Math.round(compressed.size / 1024));
      pushToast(`Expense receipt uploaded (${kb} KB).`, "success");
    } catch {
      pushToast("Network error uploading receipt.", "error");
    } finally {
      setUploadingReceipt(false);
    }
  }

  async function handleSaveExpense(e: FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isInteger(numericAmount) || numericAmount <= 0) {
      pushToast("Enter a valid positive whole PKR amount.", "error");
      return;
    }
    if (category === "custom" && !customLabel.trim()) {
      pushToast("Enter a custom category label.", "error");
      return;
    }

    setSaving(true);
    try {
      const incurredAtIso = `${incurredDate}T12:00:00+05:00`;
      const payload = {
        title: title.trim(),
        category,
        customCategoryLabel: category === "custom" ? customLabel.trim() : null,
        vendorName: vendorName.trim() || null,
        amount: numericAmount,
        paySource,
        paymentAccountId: paySource === "online" && paymentAccountId ? paymentAccountId : null,
        receiptPath,
        status,
        notes: notes.trim() || null,
        incurredAt: incurredAtIso,
      };

      const url = editingId
        ? `/api/admin/expenses/${editingId}`
        : "/api/admin/expenses";
      const method = editingId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Could not save expense.", "error");
        return;
      }

      pushToast(
        editingId ? "Expense updated." : "Expense recorded.",
        "success"
      );
      setModalOpen(false);
      await refreshFromApi();
    } catch {
      pushToast("Network error saving expense.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickMarkPaid(item: ExpenseClientItem) {
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/admin/expenses/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "paid" }),
      });
      if (!res.ok) {
        pushToast("Could not mark expense paid.", "error");
        return;
      }
      pushToast(`Marked "${item.title}" as Paid.`, "success");
      await refreshFromApi();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteExpense(item: ExpenseClientItem) {
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/admin/expenses/${item.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        pushToast("Could not delete expense.", "error");
        return;
      }
      pushToast(`Deleted "${item.title}".`, "info");
      await refreshFromApi();
    } finally {
      setBusyId(null);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (catFilter !== "all" && item.category !== catFilter) return false;
      if (sourceFilter !== "all" && item.paySource !== sourceFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      const catText = categoryLabel(item.category, item.customCategoryLabel).toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        (item.vendorName ?? "").toLowerCase().includes(q) ||
        catText.includes(q) ||
        (item.notes ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, search, catFilter, sourceFilter, statusFilter]);

  const paginated = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const isSurplus = summary.netSurplusDeficit >= 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Party Expenses &amp; Vendor Budget
          </h1>
          <p className="text-sm text-slate-600">
            Track hall, band, singer, anchor, catering &amp; decor outflows separately from CR/GR student balances.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          size="md"
          onClick={openCreateModal}
          className="whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4 shrink-0" />
          Add Expense
        </Button>
      </div>

      {/* KPI & Net Balance Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
        <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3.5 shadow-xs min-w-0">
          <p className="text-[11px] font-semibold text-slate-500">
            Total Paid Expenses
          </p>
          <p className="mt-1 font-mono-code text-[15px] sm:text-lg font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
            {summary.totalPaidExpenses.toLocaleString()}{" "}
            <span className="text-[10.5px] font-semibold">PKR</span>
          </p>
          <p className="text-[10px] text-slate-500 mt-0.5 truncate">
            Cash {summary.cashPaidExpenses.toLocaleString()} · Online{" "}
            {summary.onlinePaidExpenses.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3.5 shadow-xs min-w-0">
          <p className="text-[11px] font-semibold text-slate-500">
            Planned Commitments
          </p>
          <p className="mt-1 font-mono-code text-[15px] sm:text-lg font-extrabold text-amber-700 whitespace-nowrap tabular-nums">
            {summary.plannedExpenses.toLocaleString()}{" "}
            <span className="text-[10.5px] font-semibold">PKR</span>
          </p>
          <p className="text-[10px] text-slate-500 mt-0.5">
            Upcoming / unpaid quotes
          </p>
        </div>

        <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3.5 shadow-xs min-w-0">
          <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
            <Banknote className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            Net Cash in Hand
          </p>
          <p
            className={`mt-1 font-mono-code text-[15px] sm:text-lg font-extrabold whitespace-nowrap tabular-nums ${
              summary.netCashInHand >= 0 ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {summary.netCashInHand.toLocaleString()}{" "}
            <span className="text-[10.5px] font-semibold">PKR</span>
          </p>
          <p className="text-[10px] text-slate-500 mt-0.5 truncate">
            Cash In {summary.physicalCashHandedOver.toLocaleString()} − Out{" "}
            {summary.cashPaidExpenses.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3.5 shadow-xs min-w-0">
          <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
            <Smartphone className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            Net Online Balance
          </p>
          <p
            className={`mt-1 font-mono-code text-[15px] sm:text-lg font-extrabold whitespace-nowrap tabular-nums ${
              summary.netOnlineBalance >= 0 ? "text-blue-700" : "text-rose-700"
            }`}
          >
            {summary.netOnlineBalance.toLocaleString()}{" "}
            <span className="text-[10.5px] font-semibold">PKR</span>
          </p>
          <p className="text-[10px] text-slate-500 mt-0.5 truncate">
            Online In {summary.onlineCollectedTotal.toLocaleString()} − Out{" "}
            {summary.onlinePaidExpenses.toLocaleString()}
          </p>
        </div>

        <div
          className={`col-span-2 lg:col-span-1 rounded-2xl border p-3.5 shadow-xs min-w-0 ${
            isSurplus
              ? "border-emerald-200 bg-emerald-50/50"
              : "border-rose-200 bg-rose-50/60"
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
            {isSurplus ? (
              <TrendingUp className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5 text-rose-700 shrink-0" />
            )}
            Net Event {isSurplus ? "Surplus" : "Deficit"}
          </p>
          <p
            className={`mt-1 font-mono-code text-[15px] sm:text-lg font-extrabold whitespace-nowrap tabular-nums ${
              isSurplus ? "text-emerald-800" : "text-rose-800"
            }`}
          >
            {summary.netSurplusDeficit.toLocaleString()}{" "}
            <span className="text-[10.5px] font-semibold">PKR</span>
          </p>
          <p className="text-[10px] text-slate-600 mt-0.5 truncate">
            Inflow {summary.totalVerifiedInflow.toLocaleString()} PKR
          </p>
        </div>
      </div>

      {/* Category Breakdown */}
      {summary.topCategories.length > 0 && (
        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-orange-600" />
              Category Spend Breakdown
            </h2>
            <span className="text-[11px] text-slate-500">
              {summary.topCategories.length} active categories
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.topCategories.map((c) => (
              <div
                key={`${c.category}-${c.label}`}
                className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-3 py-1.5 text-xs flex items-center gap-2"
              >
                <span className="font-bold text-slate-800">{c.label}</span>
                <span className="font-mono-code font-extrabold text-orange-700">
                  {c.paidAmount.toLocaleString()} PKR
                </span>
                {c.plannedAmount > 0 && (
                  <span className="text-[10px] font-semibold text-amber-700">
                    (+{c.plannedAmount.toLocaleString()} planned)
                  </span>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Search & Filters */}
      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, vendor, notes..."
              className="w-full min-h-[40px] rounded-xl border border-[#dfd7cb] bg-[#faf8f5] pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <select
            value={catFilter}
            onChange={(e) =>
              setCatFilter(e.target.value as "all" | ExpenseCategory)
            }
            className="min-h-[40px] rounded-xl border border-[#dfd7cb] bg-[#faf8f5] px-3 text-xs font-semibold text-slate-800 focus:border-orange-500 focus:outline-none"
          >
            <option value="all">All Categories</option>
            {CATEGORY_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) =>
              setSourceFilter(e.target.value as "all" | ExpensePaySource)
            }
            className="min-h-[40px] rounded-xl border border-[#dfd7cb] bg-[#faf8f5] px-3 text-xs font-semibold text-slate-800 focus:border-orange-500 focus:outline-none"
          >
            <option value="all">All Payment Sources</option>
            <option value="cash">Physical Cash</option>
            <option value="online">Online (JazzCash / EasyPaisa / Bank)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | ExpenseStatus)
            }
            className="min-h-[40px] rounded-xl border border-[#dfd7cb] bg-[#faf8f5] px-3 text-xs font-semibold text-slate-800 focus:border-orange-500 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="planned">Planned</option>
            <option value="reimbursed">Reimbursed</option>
          </select>
        </div>
      </Card>

      {/* Expense List */}
      <div className="space-y-3">
        {paginated.map((item) => {
          const isBusy = busyId === item.id;
          return (
            <Card key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {item.title}
                  </h3>
                  <span className="rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                    {categoryLabel(item.category, item.customCategoryLabel)}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                      item.status === "paid"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : item.status === "reimbursed"
                          ? "border-blue-200 bg-blue-50 text-blue-700"
                          : "border-amber-200 bg-amber-50 text-amber-800"
                    }`}
                  >
                    {item.status}
                  </span>
                  <span className="rounded-full border border-[#dfd7cb] bg-[#faf8f5] px-2 py-0.5 text-[10px] font-bold text-slate-700">
                    {item.paySource === "cash" ? "Cash" : "Online Transfer"}
                  </span>
                </div>

                <p className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="font-mono-code font-extrabold text-slate-900">
                    {item.amount.toLocaleString()} PKR
                  </span>
                  {item.vendorName && <span>Vendor: {item.vendorName}</span>}
                  {item.paymentAccountLabel && (
                    <span>Account: {item.paymentAccountLabel}</span>
                  )}
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Calendar className="h-3 w-3" />
                    {formatPktDate(item.incurredAt)}
                  </span>
                  <span className="text-slate-500">By {item.recordedByName}</span>
                </p>

                {item.notes && (
                  <p className="text-xs text-slate-500 break-words">
                    {item.notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {item.receiptUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewUrl(item.receiptUrl)}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-300 px-2.5 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5 text-orange-600" />
                    Slip
                  </button>
                )}
                {item.status === "planned" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={isBusy}
                    onClick={() => handleQuickMarkPaid(item)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Paid
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => openEditModal(item)}
                  disabled={isBusy}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-300 px-2.5 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5 text-orange-600" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteExpense(item)}
                  disabled={isBusy}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 text-xs font-bold text-rose-700 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </Card>
          );
        })}

        {filtered.length === 0 && (
          <Card className="p-8 text-center text-xs text-slate-500">
            {items.length === 0
              ? "No party expenses recorded yet. Click 'Add Expense' to log hall, music, catering, or custom vendor costs."
              : "No expense entries match your current filters."}
          </Card>
        )}

        <LoadMoreControls
          totalItems={filtered.length}
          visibleCount={paginated.length}
          step={12}
          onLoadMore={() => setVisibleCount((v) => v + 12)}
          onShowAll={() => setVisibleCount(filtered.length)}
        />
      </div>

      {/* Add / Edit Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingId ? "Edit Party Expense" : "Record Party Expense"}
        size="md"
      >
        <form onSubmit={handleSaveExpense} className="space-y-3.5">
          <Input
            label="Expense Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Grand Marquee Booking Advance"
            required
            minLength={2}
            maxLength={120}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>

            <Input
              label="Amount (PKR)"
              type="number"
              min={1}
              step={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 50000"
              required
            />
          </div>

          {category === "custom" && (
            <Input
              label="Custom Category Label"
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              placeholder="e.g. Security Guards / VIP Gifts"
              required
              maxLength={60}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Vendor / Payee Name (Optional)"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="e.g. Pearl Marquee / DJ Hamza"
              maxLength={100}
            />

            <Input
              label="Date Incurred"
              type="date"
              value={incurredDate}
              onChange={(e) => setIncurredDate(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Payment Source"
              value={paySource}
              onChange={(e) => setPaySource(e.target.value as ExpensePaySource)}
            >
              <option value="cash">Physical Cash</option>
              <option value="online">Online (JazzCash / EasyPaisa / Bank)</option>
            </Select>

            <Select
              label="Expense Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ExpenseStatus)}
            >
              <option value="paid">Paid</option>
              <option value="planned">Planned Commitment</option>
              <option value="reimbursed">Reimbursed</option>
            </Select>
          </div>

          {paySource === "online" && accounts.length > 0 && (
            <Select
              label="Paid From Account (Optional)"
              value={paymentAccountId}
              onChange={(e) => setPaymentAccountId(e.target.value)}
            >
              <option value="">Select account...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({a.account_number})
                </option>
              ))}
            </Select>
          )}

          {/* Receipt Upload */}
          <div className="rounded-xl border border-[#e7dfd4] bg-[#faf8f5] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Receipt className="h-3.5 w-3.5 text-orange-600" />
                Vendor Receipt / Slip (Optional)
              </span>
              {receiptPath && (
                <span className="text-[11px] font-bold text-emerald-700">
                  Attached
                </span>
              )}
            </div>
            <label className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-300 px-3 text-xs font-bold text-slate-700 cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-orange-600" />
              {uploadingReceipt
                ? "Compressing & Uploading..."
                : receiptPath
                  ? "Replace Receipt Image"
                  : "Upload Receipt Image"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingReceipt}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void handleReceiptUpload(f);
                }}
              />
            </label>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700">
              Notes (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Agreement details, advance vs remaining balance..."
              className="w-full rounded-xl border border-[#dfd7cb] bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={saving}
              disabled={uploadingReceipt}
            >
              <Clock className="h-4 w-4 shrink-0 hidden" />
              {editingId ? "Save Changes" : "Record Expense"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Receipt Preview Modal */}
      <Modal
        open={previewUrl !== null}
        onClose={() => setPreviewUrl(null)}
        title="Expense Receipt Slip"
        size="md"
      >
        {previewUrl && (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="Expense receipt"
              className="w-full max-h-[70vh] object-contain rounded-xl border border-[#e7dfd4] bg-[#faf8f5]"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
