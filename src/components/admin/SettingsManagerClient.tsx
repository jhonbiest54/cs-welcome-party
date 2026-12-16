"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bell, BellOff, CloudUpload, CreditCard, DatabaseBackup, Download, FileSpreadsheet, Pencil, Save, Settings, X } from "lucide-react";
import {
  enableBrowserNotifications,
  getBrowserNotificationPref,
  setBrowserNotificationPref,
} from "@/lib/client/browser-notify";
import { Button, Card, Input, Select, useToast } from "@/components/ui";
import { PassDesignerCard } from "@/components/admin/PassDesignerCard";
import { DEFAULT_PASS_DESIGN, type PassDesignConfig } from "@/lib/pass/design";
import type { OnlinePaymentConfig } from "@/lib/settings/payment-config";
import type { Database } from "@/types/database";

type EventSettingsRow = Database["public"]["Tables"]["event_settings"]["Row"];
type PaymentAccountRow = Database["public"]["Tables"]["payment_accounts"]["Row"];

const DEFAULT_WALLET_CONFIG_UI: OnlinePaymentConfig = {
  jazzcashEnabled: true,
  preferJazzcashOverEasypaisa: true,
  noticeTitle: "Transfer to JazzCash (Not EasyPaisa)",
  noticeMessage:
    "Please send online payments to JazzCash instead of EasyPaisa on this same number. Receipt upload & Transaction ID (TID) steps remain the same.",
  jazzcashLabel: "JazzCash",
  jazzcashAccountTitle: "Zaid Ali",
  jazzcashAccountNumber: "03068345586",
};

export function SettingsManagerClient({
  settings,
  accounts,
  initialCrApplicationsOpen = false,
  initialOnlinePaymentConfig = DEFAULT_WALLET_CONFIG_UI,
  initialPassDesign = DEFAULT_PASS_DESIGN,
  initialStalePassesCount = 0,
  currentUserId = "",
  isSuperAdmin,
  latestBackupAt = null,
}: {
  settings: EventSettingsRow;
  accounts: PaymentAccountRow[];
  initialCrApplicationsOpen?: boolean;
  initialOnlinePaymentConfig?: OnlinePaymentConfig;
  initialPassDesign?: PassDesignConfig;
  initialStalePassesCount?: number;
  currentUserId?: string;
  isSuperAdmin: boolean;
  latestBackupAt?: string | null;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const notifyKey = `awkum_browser_notify_admin_${currentUserId}`;
  const [browserNotifyOn, setBrowserNotifyOn] = useState(false);
  const [togglingNotify, setTogglingNotify] = useState(false);
  const [notifyHint, setNotifyHint] = useState<string | null>(null);
  const [savingCloudBackup, setSavingCloudBackup] = useState(false);
  const [lastBackupTime, setLastBackupTime] = useState<string | null>(latestBackupAt);

  useEffect(() => {
    setBrowserNotifyOn(
      getBrowserNotificationPref(notifyKey) &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted"
    );
  }, [notifyKey]);

  // Event Settings
  const [eventTitle, setEventTitle] = useState(settings.event_title);
  const [departmentName, setDepartmentName] = useState(settings.department_name);
  const [eventDate, setEventDate] = useState(settings.event_date ?? "");
  const [venue, setVenue] = useState(settings.venue ?? "");
  const [doorsOpenTime, setDoorsOpenTime] = useState(
    settings.doors_open_time ?? ""
  );
  const [feeAmount, setFeeAmount] = useState(String(settings.fee_amount));
  const [adminContactPhone, setAdminContactPhone] = useState(
    settings.admin_contact_phone
  );
  const [maxSeats, setMaxSeats] = useState(
    settings.max_seats ? String(settings.max_seats) : ""
  );
  const [registrationOpen, setRegistrationOpen] = useState(
    settings.registration_open
  );
  const [cashSubmissionsOpen, setCashSubmissionsOpen] = useState(
    settings.cash_submissions_open
  );
  const [crPassesEnabled, setCrPassesEnabled] = useState(
    settings.cr_passes_enabled
  );
  const [crApplicationsOpen, setCrApplicationsOpen] = useState(
    initialCrApplicationsOpen
  );
  const [scannerEnabled, setScannerEnabled] = useState(
    settings.scanner_enabled
  );
  const [savingEvent, setSavingEvent] = useState(false);

  // Payment Account Form (super_admin)
  const [editingAccId, setEditingAccId] = useState<string | null>(null);
  const [accMethod, setAccMethod] = useState<"easypaisa" | "jazzcash" | "bank">("jazzcash");
  const [accLabel, setAccLabel] = useState("");
  const [accTitle, setAccTitle] = useState("");
  const [accNumber, setAccNumber] = useState("");
  const [accBankName, setAccBankName] = useState("");
  const [accIban, setAccIban] = useState("");
  const [accInstructions, setAccInstructions] = useState("");
  const [savingAcc, setSavingAcc] = useState(false);

  // JazzCash Transition & Online Transfer Notice Config (super_admin)
  const [jcEnabled, setJcEnabled] = useState(initialOnlinePaymentConfig.jazzcashEnabled);
  const [preferJcNotice, setPreferJcNotice] = useState(
    initialOnlinePaymentConfig.preferJazzcashOverEasypaisa
  );
  const [jcNoticeTitle, setJcNoticeTitle] = useState(initialOnlinePaymentConfig.noticeTitle);
  const [jcNoticeMsg, setJcNoticeMsg] = useState(initialOnlinePaymentConfig.noticeMessage);
  const [jcLabel, setJcLabel] = useState(initialOnlinePaymentConfig.jazzcashLabel);
  const [jcTitle, setJcTitle] = useState(initialOnlinePaymentConfig.jazzcashAccountTitle);
  const [jcNumber, setJcNumber] = useState(initialOnlinePaymentConfig.jazzcashAccountNumber);
  const [savingJcConfig, setSavingJcConfig] = useState(false);

  async function handleSaveEvent(e: FormEvent) {
    e.preventDefault();
    setSavingEvent(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_event",
          eventTitle,
          departmentName,
          eventDate: eventDate || null,
          venue: venue || null,
          doorsOpenTime: doorsOpenTime || null,
          feeAmount: Number(feeAmount),
          registrationOpen,
          cashSubmissionsOpen,
          crPassesEnabled,
          crApplicationsOpen,
          maxSeats: maxSeats ? Number(maxSeats) : null,
          scannerEnabled,
          strictQrOnly: settings.strict_qr_only,
          adminContactPhone,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; cardContentChanged?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Failed to save settings.", "error");
        return;
      }
      pushToast(
        json.cardContentChanged
          ? "Saved! Card version bumped — regenerate stale passes on Dashboard."
          : "Event settings saved.",
        "success"
      );
      router.refresh();
    } finally {
      setSavingEvent(false);
    }
  }

  function startEditAccount(a: PaymentAccountRow) {
    setEditingAccId(a.id);
    setAccMethod(a.method);
    setAccLabel(a.label);
    setAccTitle(a.account_title);
    setAccNumber(a.account_number);
    setAccBankName(a.bank_name ?? "");
    setAccIban(a.iban ?? "");
    setAccInstructions(a.instructions ?? "");
  }

  function resetAccountEditor() {
    setEditingAccId(null);
    setAccMethod("jazzcash");
    setAccLabel("");
    setAccTitle("");
    setAccNumber("");
    setAccBankName("");
    setAccIban("");
    setAccInstructions("");
  }

  async function handleSaveJazzcashConfig(e: FormEvent) {
    e.preventDefault();
    setSavingJcConfig(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_online_payment_config",
          jazzcashEnabled: jcEnabled,
          preferJazzcashOverEasypaisa: preferJcNotice,
          noticeTitle: jcNoticeTitle,
          noticeMessage: jcNoticeMsg,
          jazzcashLabel: jcLabel,
          jazzcashAccountTitle: jcTitle,
          jazzcashAccountNumber: jcNumber,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Failed to update JazzCash & notice settings.", "error");
        return;
      }
      pushToast("JazzCash account & online transfer notice updated.", "success");
      router.refresh();
    } finally {
      setSavingJcConfig(false);
    }
  }

  async function handleAddAccount(e: FormEvent) {
    e.preventDefault();
    setSavingAcc(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert_payment_account",
          ...(editingAccId ? { id: editingAccId } : {}),
          method: accMethod,
          label: accLabel,
          accountTitle: accTitle,
          accountNumber: accNumber,
          bankName: accMethod === "bank" ? accBankName || null : null,
          iban: accMethod === "bank" ? accIban || null : null,
          instructions: accInstructions || null,
          active: true,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Failed to save payment account.", "error");
        return;
      }
      pushToast(editingAccId ? "Payment account updated." : "Payment account added.", "success");
      resetAccountEditor();
      router.refresh();
    } finally {
      setSavingAcc(false);
    }
  }

  async function handleToggleAccount(id: string, active: boolean) {
    const res = await fetch("/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "toggle_payment_account",
        id,
        active,
      }),
    });
    if (res.ok) {
      pushToast("Payment account updated.", "success");
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          Event &amp; Payment Settings
        </h1>
        <p className="text-sm text-slate-600">
          Configure fee, date/venue (automatically bumps card version), and
          live operational toggles.
        </p>
      </div>

      <Card className="p-5 sm:p-6">
        <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2 mb-4">
          <Settings className="h-4 w-4 text-orange-600" />
          Event Configuration (Card Version v{settings.card_version})
          {!isSuperAdmin && (
            <span className="ml-auto rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
              View Only · Super Admin Only
            </span>
          )}
        </h2>

        <form onSubmit={handleSaveEvent} className="space-y-4">
          <fieldset
            disabled={!isSuperAdmin}
            className="space-y-4 disabled:opacity-80"
          >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Event Title"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              required
            />
            <Input
              label="Department Name"
              value={departmentName}
              onChange={(e) => setDepartmentName(e.target.value)}
              required
            />
            <Input
              label="Event Date (optional)"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              placeholder="e.g. May 20, 2026"
            />
            <Input
              label="Venue (optional)"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="e.g. AWKUM Main Auditorium"
            />
            <Input
              label="Doors Open Time (optional)"
              value={doorsOpenTime}
              onChange={(e) => setDoorsOpenTime(e.target.value)}
              placeholder="e.g. 10:00 AM"
            />
            <Input
              label="Registration Fee (PKR)"
              type="number"
              value={feeAmount}
              onChange={(e) => setFeeAmount(e.target.value)}
              required
            />
            <Input
              label="Admin Contact Phone"
              value={adminContactPhone}
              onChange={(e) => setAdminContactPhone(e.target.value)}
              required
            />
            <Input
              label="Max Seats (optional)"
              type="number"
              value={maxSeats}
              onChange={(e) => setMaxSeats(e.target.value)}
              placeholder="Unlimited if blank"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {[
              {
                label: "New Registrations Open",
                checked: registrationOpen,
                set: setRegistrationOpen,
              },
              {
                label: "CR & GR Intake Open",
                checked: cashSubmissionsOpen,
                set: setCashSubmissionsOpen,
              },
              {
                label: "CR & GR Pass Downloads Open",
                checked: crPassesEnabled,
                set: setCrPassesEnabled,
              },
              {
                label: "CR & GR Applications Open (/cr/apply)",
                checked: crApplicationsOpen,
                set: setCrApplicationsOpen,
              },
              {
                label: "Gate Scanner Enabled",
                checked: scannerEnabled,
                set: setScannerEnabled,
              },
            ].map((t) => (
              <label
                key={t.label}
                className="min-h-[44px] flex items-center gap-2.5 rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-3.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={t.checked}
                  onChange={(e) => t.set(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-orange-600"
                />
                {t.label}
              </label>
            ))}
          </div>
          </fieldset>

          {isSuperAdmin && (
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={savingEvent}
            >
              <Save className="h-4 w-4" />
              Save Event Settings
            </Button>
          )}
        </form>
      </Card>

      {/* Payment Accounts (super_admin only) */}
      <Card className="p-5 sm:p-6 space-y-5">
        <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-orange-600" />
          Payment Accounts &amp; JazzCash Notice {isSuperAdmin ? "" : "(View Only — Super Admin Only)"}
        </h2>

        {/* JazzCash Destination & Online Transfer Notice Banner Control */}
        <form
          onSubmit={handleSaveJazzcashConfig}
          className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                JazzCash Destination &amp; Online Transfer Notice
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Accept payments on JazzCash (including the same mobile number) alongside EasyPaisa and show a clear notice whenever someone selects online payment.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={jcEnabled}
                onChange={(e) => setJcEnabled(e.target.checked)}
                disabled={!isSuperAdmin}
                className="h-4 w-4 accent-orange-600 rounded"
              />
              Enable JazzCash Payment Option
            </label>
            <label className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={preferJcNotice}
                onChange={(e) => setPreferJcNotice(e.target.checked)}
                disabled={!isSuperAdmin}
                className="h-4 w-4 accent-orange-600 rounded"
              />
              Show &ldquo;Send to JazzCash (Not EasyPaisa)&rdquo; Notice
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="JazzCash Label"
              value={jcLabel}
              onChange={(e) => setJcLabel(e.target.value)}
              disabled={!isSuperAdmin}
              required
            />
            <Input
              label="JazzCash Account Title"
              value={jcTitle}
              onChange={(e) => setJcTitle(e.target.value)}
              disabled={!isSuperAdmin}
              required={jcEnabled}
            />
            <Input
              label="JazzCash Account Number"
              value={jcNumber}
              onChange={(e) => setJcNumber(e.target.value)}
              disabled={!isSuperAdmin}
              placeholder="Leave blank if not registered yet"
              required={jcEnabled}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Notice Headline"
              value={jcNoticeTitle}
              onChange={(e) => setJcNoticeTitle(e.target.value)}
              disabled={!isSuperAdmin}
              required
            />
            <Input
              label="Online Transfer Notice Message"
              value={jcNoticeMsg}
              onChange={(e) => setJcNoticeMsg(e.target.value)}
              disabled={!isSuperAdmin}
              required
            />
          </div>

          {isSuperAdmin && (
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={savingJcConfig}
            >
              <Save className="h-3.5 w-3.5" />
              Save JazzCash &amp; Notice Settings
            </Button>
          )}
        </form>

        <div className="space-y-2.5">
          {accounts.map((a) => (
            <div
              key={a.id}
              className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-900">
                  {a.label}{" "}
                  <span className="font-mono-code text-xs uppercase text-orange-700">
                    ({a.method})
                  </span>
                  {!a.active && (
                    <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                      Disabled
                    </span>
                  )}
                </p>
                <p className="font-mono-code text-xs text-slate-600 break-all">
                  {a.account_title} · {a.account_number}
                  {a.bank_name ? ` · ${a.bank_name}` : ""}
                  {a.iban ? ` · IBAN: ${a.iban}` : ""}
                </p>
                {a.instructions && (
                  <p className="text-xs text-amber-800 mt-1">{a.instructions}</p>
                )}
              </div>
              {isSuperAdmin && (
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => startEditAccount(a)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleToggleAccount(a.id, !a.active)}
                  >
                    {a.active ? "Disable" : "Enable"}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>

        {isSuperAdmin && (
          <form
            onSubmit={handleAddAccount}
            className="pt-4 border-t border-[#ede4d8] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase text-slate-600">
                {editingAccId ? "Edit Payment Account" : "Add New Payment Account"}
              </p>
              {editingAccId && (
                <button
                  type="button"
                  onClick={resetAccountEditor}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Select
                label="Method"
                value={accMethod}
                onChange={(e) =>
                  setAccMethod(e.target.value as "easypaisa" | "jazzcash" | "bank")
                }
              >
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">Easypaisa</option>
                <option value="bank">Bank Transfer</option>
              </Select>
              <Input
                label="Label"
                value={accLabel}
                onChange={(e) => setAccLabel(e.target.value)}
                placeholder="e.g. Main JazzCash"
                required
              />
              <Input
                label="Account Title"
                value={accTitle}
                onChange={(e) => setAccTitle(e.target.value)}
                required
              />
              <Input
                label="Account Number"
                value={accNumber}
                onChange={(e) => setAccNumber(e.target.value)}
                required
              />
            </div>
            {accMethod === "bank" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Bank Name"
                  value={accBankName}
                  onChange={(e) => setAccBankName(e.target.value)}
                  placeholder="e.g. UBL Bank"
                />
                <Input
                  label="IBAN Number"
                  value={accIban}
                  onChange={(e) => setAccIban(e.target.value.toUpperCase())}
                  placeholder="e.g. PK36UNIL0109000..."
                />
              </div>
            )}
            <Input
              label="Account Notice / Instructions (Optional)"
              value={accInstructions}
              onChange={(e) => setAccInstructions(e.target.value)}
              placeholder="e.g. Send fee to JazzCash only on this number."
            />
            <Button
              type="submit"
              variant="secondary"
              size="md"
              loading={savingAcc}
            >
              {editingAccId ? "Save Account Changes" : "Add Payment Account"}
            </Button>
          </form>
        )}
      </Card>

      {/* Personal Browser Notifications Setting */}
      <Card className="p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              {browserNotifyOn ? (
                <Bell className="h-4 w-4 text-emerald-600" />
              ) : (
                <BellOff className="h-4 w-4 text-slate-500" />
              )}
              Admin Browser Notifications
            </h2>
            <p className="text-xs text-slate-600">
              Receive instant browser alerts on this device whenever a CR submits a
              settlement transfer, CR own-fee payment, or registration request.
            </p>
          </div>
          <Button
            type="button"
            variant={browserNotifyOn ? "secondary" : "primary"}
            size="md"
            loading={togglingNotify}
            className="shrink-0"
            onClick={async () => {
              setNotifyHint(null);
              if (browserNotifyOn) {
                setBrowserNotificationPref(notifyKey, false);
                setBrowserNotifyOn(false);
                pushToast("Admin browser alerts turned off.", "info");
                return;
              }
              setTogglingNotify(true);
              try {
                const res = await enableBrowserNotifications(notifyKey);
                if (!res.ok) {
                  const msg =
                    res.reason ?? "Could not turn on browser notifications.";
                  setNotifyHint(msg);
                  pushToast(msg, "error");
                  return;
                }
                setBrowserNotifyOn(true);
                pushToast("Admin browser alerts activated!", "success");
              } finally {
                setTogglingNotify(false);
              }
            }}
          >
            {togglingNotify
              ? "Allowing..."
              : browserNotifyOn
                ? "Turn Off Alerts"
                : "Turn On Alerts"}
          </Button>
        </div>
        {notifyHint && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            {notifyHint}
          </p>
        )}
      </Card>

      {isSuperAdmin && (
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center shrink-0">
                <DatabaseBackup className="h-5 w-5 text-orange-600" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  System Backup &amp; Full Data Export
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Download a complete disaster-recovery archive (JSON database dump + full Excel workbook) or save an instant cloud snapshot.
                </p>
                <p className="text-[11px] font-semibold text-slate-500 mt-1">
                  Automated Daily Backup:{" "}
                  {lastBackupTime
                    ? new Date(lastBackupTime).toLocaleString("en-PK", {
                        timeZone: "Asia/Karachi",
                        dateStyle: "medium",
                        timeStyle: "short",
                      })
                    : "Scheduled nightly (2:00 AM PKT)"}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/api/admin/backup"
              download
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#ea580c] hover:bg-[#f97316] px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-xs transition-all active:scale-[0.97]"
            >
              <Download className="h-4 w-4" />
              Download Full Backup (ZIP)
            </a>

            <a
              href="/api/admin/export"
              download
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-400 px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 transition-all"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              Excel Workbook Only
            </a>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={savingCloudBackup}
              onClick={async () => {
                setSavingCloudBackup(true);
                try {
                  const res = await fetch("/api/admin/backup?saveToCloud=1&mode=json");
                  const json = (await res.json().catch(() => null)) as {
                    ok?: boolean;
                    savedAt?: string;
                    error?: string;
                  } | null;
                  if (!res.ok || !json?.ok) {
                    pushToast(json?.error ?? "Could not save cloud backup.", "error");
                    return;
                  }
                  setLastBackupTime(json.savedAt ?? new Date().toISOString());
                  pushToast("Cloud backup snapshot saved to Supabase Storage!", "success");
                } catch {
                  pushToast("Network error while saving cloud backup.", "error");
                } finally {
                  setSavingCloudBackup(false);
                }
              }}
            >
              <CloudUpload className="h-4 w-4 text-orange-600" />
              Save Cloud Snapshot
            </Button>
          </div>
        </Card>
      )}

      {isSuperAdmin && (
        <PassDesignerCard
          initialDesign={initialPassDesign}
          initialStaleCount={initialStalePassesCount}
        />
      )}
    </div>
  );
}
