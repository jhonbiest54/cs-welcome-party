"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, LoadMoreControls, Modal, Select, useToast } from "@/components/ui";
import { copyToClipboard } from "@/components/ui/motion-kit";
import {
  detectAccountDuplicate,
  isZaidAliCrException,
} from "@/lib/validation/staff-duplicates";
import type { Database } from "@/types/database";

type StaffProfileRow = Database["public"]["Tables"]["staff_profiles"]["Row"];
type AllowlistRow = Database["public"]["Tables"]["staff_allowlist"]["Row"];

export function StaffManagerClient({
  staffList,
  allowlist,
  crPasswords = {},
  ownFeeStates = {},
  currentUserId,
  isSuperAdmin,
}: {
  staffList: StaffProfileRow[];
  allowlist: AllowlistRow[];
  crPasswords?: Record<string, string>;
  ownFeeStates?: Record<
    string,
    { status: "due" | "pending_verification" | "verified"; ownRegistrationId: string | null }
  >;
  currentUserId: string;
  isSuperAdmin: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  // Create scanner/admin form
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"scanner" | "admin">("scanner");
  const [creating, setCreating] = useState(false);

  // Allowlist form (CR & GR)
  const [alEmail, setAlEmail] = useState("");
  const [alPhone, setAlPhone] = useState("");
  const [alPassword, setAlPassword] = useState("Awkum123");
  const [alName, setAlName] = useState("");
  const [alRole, setAlRole] = useState<"cr" | "gr">("cr");
  const [alProgram, setAlProgram] = useState<"bscs" | "bsai" | "bsse" | "bscys">("bscs");
  const [alSemester, setAlSemester] = useState("3");
  const [alSection, setAlSection] = useState<"A" | "B" | "C">("A");
  const [addingAllow, setAddingAllow] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [crRoleFilter, setCrRoleFilter] = useState<"all" | "cr" | "gr">("all");

  // Super-Admin-only password reveal & reset modal
  const [pwTarget, setPwTarget] = useState<StaffProfileRow | null>(null);
  const [pwValue, setPwValue] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StaffProfileRow | null>(null);
  const [deletingStaff, setDeletingStaff] = useState(false);
  const [revealedPwMap, setRevealedPwMap] = useState<Record<string, boolean>>({});
  const [localPasswords, setLocalPasswords] = useState<Record<string, string>>({});

  const mergedPasswords: Record<string, string> = {
    ...crPasswords,
    ...localPasswords,
  };

  const [activeTab, setActiveTab] = useState<"cr" | "allowlist" | "staff">("cr");
  const [crVisible, setCrVisible] = useState(8);
  const [allowVisible, setAllowVisible] = useState(8);
  const PAGE_STEP = 8;

  const crApplicants = staffList.filter(
    (s) => s.role === "cr" || s.role === "gr"
  );
  const crOnlyCount = crApplicants.filter((s) => s.role === "cr").length;
  const grOnlyCount = crApplicants.filter((s) => s.role === "gr").length;
  const filteredCrAccounts =
    crRoleFilter === "all"
      ? crApplicants
      : crApplicants.filter((s) => s.role === crRoleFilter);
  const coreStaff = staffList.filter(
    (s) => s.role !== "cr" && s.role !== "gr"
  );

  // Immediate live duplicate checks on both account creation forms
  const staffDuplicateError = useMemo(() => {
    if (!newName.trim() && !newEmail.trim()) return null;
    return detectAccountDuplicate(
      {
        email: newEmail,
        fullName: newName,
        role: newRole,
      },
      staffList,
      allowlist
    );
  }, [newEmail, newName, newRole, staffList, allowlist]);

  const allowlistDuplicateError = useMemo(() => {
    if (!alName.trim() && !alEmail.trim() && !alPhone.trim()) {
      return detectAccountDuplicate(
        {
          email: "",
          fullName: "",
          role: alRole,
          assignedProgram: alProgram,
          assignedSemester: Number(alSemester),
          assignedSection: alSection,
        },
        staffList,
        allowlist
      );
    }
    return detectAccountDuplicate(
      {
        email: alEmail,
        fullName: alName,
        role: alRole,
        phone: alPhone,
        assignedProgram: alProgram,
        assignedSemester: Number(alSemester),
        assignedSection: alSection,
      },
      staffList,
      allowlist
    );
  }, [
    alEmail,
    alName,
    alRole,
    alPhone,
    alProgram,
    alSemester,
    alSection,
    staffList,
    allowlist,
  ]);

  const isAllowZaidException = isZaidAliCrException(alName, alRole);

  async function postStaff(
    payload: Record<string, unknown>,
    successMsg: string,
    key?: string
  ): Promise<{ ok: boolean; userId?: string }> {
    if (key) setBusyKey(key);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; userId?: string; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Staff operation failed.", "error");
        return { ok: false };
      }
      pushToast(successMsg, "success");
      router.refresh();
      return { ok: true, userId: json.userId };
    } finally {
      if (key) setBusyKey(null);
    }
  }

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    if (staffDuplicateError) {
      pushToast(staffDuplicateError, "error");
      return;
    }
    setCreating(true);
    try {
      const res = await postStaff(
        {
          action: "create_staff",
          email: newEmail,
          fullName: newName,
          password: newPassword,
          role: newRole,
        },
        `${newRole.toUpperCase()} account created for ${newEmail}.`
      );
      if (res.ok) {
        if (res.userId) {
          setLocalPasswords((prev) => ({ ...prev, [res.userId!]: newPassword }));
        }
        setNewEmail("");
        setNewName("");
        setNewPassword("");
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleAddAllowlist(e: FormEvent) {
    e.preventDefault();
    if (allowlistDuplicateError) {
      pushToast(allowlistDuplicateError, "error");
      return;
    }
    setAddingAllow(true);
    try {
      const res = await postStaff(
        {
          action: "add_allowlist",
          email: alEmail,
          phone: alPhone,
          password: alPassword,
          fullName: alName,
          role: alRole,
          assignedProgram: alProgram,
          assignedSemester: Number(alSemester),
          assignedSection: alSection,
        },
        `${alRole.toUpperCase()} account created & allowlisted for ${alEmail}.`
      );
      if (res.ok) {
        if (res.userId) {
          setLocalPasswords((prev) => ({ ...prev, [res.userId!]: alPassword }));
        }
        setAlEmail("");
        setAlPhone("");
        setAlName("");
        setAlPassword("Awkum123");
      }
    } finally {
      setAddingAllow(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          Staff, CR &amp; GR Management
        </h1>
        <p className="text-sm text-slate-600">
          Approve CR &amp; GR applications, add CR/GR accounts via allowlist,
          create scanner/admin accounts, or deactivate staff (`active = false`).
        </p>
      </div>

      {isSuperAdmin && (
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#e7dfd4] bg-white p-1.5 shadow-xs">
          {(
            [
              {
                id: "cr",
                shortLabel: `CR/GR (${crApplicants.length})`,
                label: `CR & GR Accounts (${crApplicants.length})`,
              },
              {
                id: "allowlist",
                shortLabel: `Allow (${allowlist.length})`,
                label: `CR & GR Allowlist (${allowlist.length})`,
              },
              {
                id: "staff",
                shortLabel: `Staff (${coreStaff.length})`,
                label: `Staff & Scanners (${coreStaff.length})`,
              },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[42px] rounded-xl px-2 text-xs sm:text-sm font-bold transition-colors active:scale-[0.97] cursor-pointer ${
                  active
                    ? "bg-orange-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span className="sm:hidden truncate block">{t.shortLabel}</span>
                <span className="hidden sm:block truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 1. CR & GR Onboarding & Active Accounts — flat standalone cards prevent mobile Chrome scroll mix-up */}
      {(!isSuperAdmin || activeTab === "cr") && (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-orange-600" />
            CR &amp; GR Onboarding &amp; Accounts ({filteredCrAccounts.length})
          </h2>
          <div className="inline-flex items-center gap-1 rounded-xl border border-[#e7dfd4] bg-white p-1 text-xs font-bold">
            {(
              [
                { id: "all", label: `All (${crApplicants.length})` },
                { id: "cr", label: `CR (${crOnlyCount})` },
                { id: "gr", label: `GR (${grOnlyCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCrRoleFilter(opt.id);
                  setCrVisible(PAGE_STEP);
                }}
                className={`rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                  crRoleFilter === opt.id
                    ? "bg-orange-600 text-white"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2.5">
          {filteredCrAccounts.slice(0, crVisible).map((cr) => (
            <div
              key={cr.user_id}
              className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] w-full rounded-2xl border border-[#e7dfd4] bg-white p-3.5 sm:p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0 w-full sm:w-auto">
                <p className="font-bold text-slate-900 break-words flex flex-wrap items-center gap-1.5">
                  <span>{cr.full_name}</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                      cr.role === "gr"
                        ? "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700"
                        : "border-orange-200 bg-orange-50 text-orange-700"
                    }`}
                  >
                    {cr.role.toUpperCase()}
                  </span>
                </p>
                <p className="text-xs text-slate-600 break-all sm:break-words">
                  {cr.email} · {cr.phone ?? "No phone"} ·{" "}
                  {(cr.assigned_program ?? "").toUpperCase()} Sem{" "}
                  {cr.assigned_semester} ({cr.assigned_section})
                </p>
                <p className="text-xs font-semibold text-slate-700 mt-1">
                  Onboarding: <span className="uppercase">{cr.onboarding_status}</span> ·
                  Active: {cr.active ? "YES" : "NO"}
                </p>
                {(() => {
                  const feeStatus = ownFeeStates[cr.user_id]?.status ?? "due";
                  return (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                          feeStatus === "verified"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : feeStatus === "pending_verification"
                              ? "border-blue-200 bg-blue-50 text-blue-700"
                              : "border-rose-200 bg-rose-50 text-rose-700"
                        }`}
                      >
                        {feeStatus === "verified"
                          ? "Own Fee: VERIFIED"
                          : feeStatus === "pending_verification"
                            ? "Own Fee: PENDING VERIFY"
                            : "Own Fee: DUE (2,000 PKR)"}
                      </span>
                    </div>
                  );
                })()}
                {isSuperAdmin && (
                  <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[#e7dfd4] bg-white px-2.5 py-1 text-[11px]">
                    <span className="font-semibold text-slate-500">Pass:</span>
                    {mergedPasswords[cr.user_id] ? (
                      <>
                        <span className="font-mono-code font-bold text-slate-900">
                          {revealedPwMap[cr.user_id]
                            ? mergedPasswords[cr.user_id]
                            : "••••••••"}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedPwMap((prev) => ({
                              ...prev,
                              [cr.user_id]: !prev[cr.user_id],
                            }))
                          }
                          aria-label={
                            revealedPwMap[cr.user_id]
                              ? "Hide password"
                              : "Show password"
                          }
                          className="p-0.5 text-slate-500 hover:text-orange-700 cursor-pointer"
                        >
                          {revealedPwMap[cr.user_id] ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyToClipboard(
                              mergedPasswords[cr.user_id]
                            );
                            if (ok) pushToast("Account password copied", "success");
                          }}
                          aria-label="Copy account password"
                          className="p-0.5 text-slate-500 hover:text-orange-700 cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setPwTarget(cr);
                          setPwValue("");
                        }}
                        className="font-semibold text-orange-700 hover:underline cursor-pointer"
                      >
                        Not synced · Set now
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="w-full sm:w-auto flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
                {cr.onboarding_status === "pending_approval" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      loading={busyKey === `act-${cr.user_id}`}
                      disabled={busyKey !== null}
                      onClick={() =>
                        postStaff(
                          {
                            action: "cr_onboarding",
                            userId: cr.user_id,
                            decision: "activate",
                          },
                          `Activated ${cr.full_name}'s /cr portal!`,
                          `act-${cr.user_id}`
                        )
                      }
                      className="min-h-[36px] px-2.5 text-xs whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Activate
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={busyKey === `fee-${cr.user_id}`}
                      disabled={busyKey !== null}
                      onClick={() =>
                        postStaff(
                          {
                            action: "cr_onboarding",
                            userId: cr.user_id,
                            decision: "approve_for_fee",
                          },
                          `Approved ${cr.full_name} for party fee payment.`,
                          `fee-${cr.user_id}`
                        )
                      }
                      className="min-h-[36px] px-2.5 text-xs whitespace-nowrap"
                    >
                      Fee Gate
                    </Button>
                  </>
                )}

                {(cr.onboarding_status === "fee_submitted" ||
                  cr.onboarding_status === "fee_required") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={busyKey === `act-${cr.user_id}`}
                    disabled={busyKey !== null}
                    onClick={() =>
                      postStaff(
                        {
                          action: "cr_onboarding",
                          userId: cr.user_id,
                          decision: "activate",
                        },
                        `Activated ${cr.full_name}'s /cr portal!`,
                        `act-${cr.user_id}`
                      )
                    }
                    className="min-h-[36px] px-2.5 text-xs whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Activate
                  </Button>
                )}

                {cr.onboarding_status === "active" && isSuperAdmin && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setPwTarget(cr);
                        setPwValue("");
                      }}
                      className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0" />
                      Pass
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={busyKey === `tog-${cr.user_id}`}
                      disabled={busyKey !== null}
                      onClick={() =>
                        postStaff(
                          {
                            action: "toggle_staff_active",
                            userId: cr.user_id,
                            active: !cr.active,
                          },
                          `${cr.full_name} set to active=${!cr.active}.`,
                          `tog-${cr.user_id}`
                        )
                      }
                      className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs whitespace-nowrap"
                    >
                      {cr.active ? "Disable" : "Enable"}
                    </Button>
                  </>
                )}

                {cr.onboarding_status !== "rejected" &&
                  cr.onboarding_status !== "active" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={busyKey === `dec-${cr.user_id}`}
                      disabled={busyKey !== null}
                      onClick={() =>
                        postStaff(
                          {
                            action: "cr_onboarding",
                            userId: cr.user_id,
                            decision: "reject",
                          },
                          `Declined ${cr.full_name}.`,
                          `dec-${cr.user_id}`
                        )
                      }
                      className="min-h-[36px] px-2.5 text-xs whitespace-nowrap"
                    >
                      <XCircle className="h-3.5 w-3.5 text-rose-600" />
                      Decline
                    </Button>
                  )}

                {isSuperAdmin && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setDeleteTarget(cr)}
                    className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs border-rose-200 text-rose-700 hover:bg-rose-50 hover:border-rose-300 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    Remove
                  </Button>
                )}
              </div>
            </div>
          ))}
          {filteredCrAccounts.length === 0 && (
            <p className="text-xs text-slate-500">
              No {crRoleFilter === "all" ? "CR or GR" : crRoleFilter.toUpperCase()} accounts found.
            </p>
          )}
          <LoadMoreControls
            totalItems={filteredCrAccounts.length}
            visibleCount={crVisible}
            step={PAGE_STEP}
            onLoadMore={() => setCrVisible((v) => v + PAGE_STEP)}
            onShowAll={() => setCrVisible(filteredCrAccounts.length)}
          />
        </div>
      </div>
      )}

      {/* 2. Core Admin & Scanner Staff (Super Admin Only) */}
      {isSuperAdmin && activeTab === "staff" && (
      <div className="max-w-2xl">
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-orange-600" />
            Create Scanner / Admin Account
          </h2>
          <form onSubmit={handleCreateStaff} className="space-y-3">
            <Input
              label="Full Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <Input
              label="Email"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <Select
                label="Role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as "scanner" | "admin")}
              >
                <option value="scanner">Gate Scanner</option>
                <option value="admin">Admin</option>
              </Select>
            </div>
            {staffDuplicateError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{staffDuplicateError}</span>
              </div>
            )}
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="w-full"
              loading={creating}
              disabled={Boolean(staffDuplicateError)}
            >
              Create Account
            </Button>
          </form>

          <div className="pt-3 border-t border-[#ede4d8] space-y-2.5">
            {coreStaff.map((s) => (
              <div
                key={s.user_id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <p className="font-bold text-slate-900 truncate">
                    {s.full_name} ({s.role.toUpperCase()})
                  </p>
                  <p className="text-slate-500 truncate">{s.email}</p>
                  {isSuperAdmin && s.user_id !== currentUserId && (
                    <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[#e7dfd4] bg-white px-2 py-0.5 text-[11px]">
                      <span className="font-semibold text-slate-500">Pass:</span>
                      {mergedPasswords[s.user_id] ? (
                        <>
                          <span className="font-mono-code font-bold text-slate-900">
                            {revealedPwMap[`st-${s.user_id}`]
                              ? mergedPasswords[s.user_id]
                              : "••••••••"}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedPwMap((prev) => ({
                                ...prev,
                                [`st-${s.user_id}`]: !prev[`st-${s.user_id}`],
                              }))
                            }
                            aria-label="Toggle password visibility"
                            className="p-0.5 text-slate-500 hover:text-orange-700 cursor-pointer"
                          >
                            {revealedPwMap[`st-${s.user_id}`] ? (
                              <EyeOff className="h-3 w-3" />
                            ) : (
                              <Eye className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyToClipboard(
                                mergedPasswords[s.user_id]
                              );
                              if (ok) pushToast("Staff password copied", "success");
                            }}
                            aria-label="Copy password"
                            className="p-0.5 text-slate-500 hover:text-orange-700 cursor-pointer"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setPwTarget(s);
                            setPwValue("");
                          }}
                          className="font-semibold text-orange-700 hover:underline cursor-pointer"
                        >
                          Not synced · Set now
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {s.user_id !== currentUserId && (
                  <div className="w-full sm:w-auto flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setPwTarget(s);
                        setPwValue("");
                      }}
                      className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0" />
                      Pass
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        postStaff(
                          {
                            action: "toggle_staff_active",
                            userId: s.user_id,
                            active: !s.active,
                          },
                          `${s.full_name} active=${!s.active}.`
                        )
                      }
                      className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs whitespace-nowrap"
                    >
                      {s.active ? "Disable" : "Enable"}
                    </Button>
                    {s.role !== "super_admin" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setDeleteTarget(s)}
                        className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs border-rose-200 text-rose-700 hover:bg-rose-50 hover:border-rose-300 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        Remove
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>
      )}

      {/* 3. CR & GR Email Allowlist (Super Admin Only) */}
      {isSuperAdmin && activeTab === "allowlist" && (
        <div className="max-w-2xl">
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-slate-900">
              Add CR / GR Account &amp; Allowlist
            </h2>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
              <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-orange-700">
                CR
              </span>
              <span className="rounded-full border border-fuchsia-200 bg-fuchsia-50 px-2 py-0.5 text-fuchsia-700">
                GR
              </span>
            </span>
          </div>
          <form onSubmit={handleAddAllowlist} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Full Name"
                value={alName}
                onChange={(e) => setAlName(e.target.value)}
                required
              />
              <Input
                label="Mobile Number"
                type="tel"
                inputMode="tel"
                placeholder="03001234567"
                value={alPhone}
                onChange={(e) => setAlPhone(e.target.value)}
                required
              />
            </div>
            <Input
              label="Email"
              type="email"
              value={alEmail}
              onChange={(e) => setAlEmail(e.target.value)}
              required
            />
            <Input
              label="Initial Password (Default: Awkum123)"
              type="text"
              minLength={8}
              value={alPassword}
              onChange={(e) => setAlPassword(e.target.value)}
              placeholder="Awkum123"
              required
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Select
                label="Role"
                value={alRole}
                onChange={(e) => setAlRole(e.target.value as "cr" | "gr")}
              >
                <option value="cr">CR (Class Rep)</option>
                <option value="gr">GR (Girls Rep)</option>
              </Select>
              <Select
                label="Program"
                value={alProgram}
                onChange={(e) =>
                  setAlProgram(
                    e.target.value as "bscs" | "bsai" | "bsse" | "bscys"
                  )
                }
              >
                <option value="bscs">BSCS</option>
                <option value="bsai">BSAI</option>
                <option value="bsse">BSSE</option>
                <option value="bscys">BSCYS</option>
              </Select>
              <Select
                label="Sem"
                value={alSemester}
                onChange={(e) => setAlSemester(e.target.value)}
              >
                <option value="1">1</option>
                <option value="3">3</option>
                <option value="5">5</option>
                <option value="7">7</option>
              </Select>
              <Select
                label="Sec"
                value={alSection}
                onChange={(e) => setAlSection(e.target.value as "A" | "B" | "C")}
              >
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
              </Select>
            </div>
            {isAllowZaidException && !allowlistDuplicateError && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  Zaid Ali (CR) exception active — multiple CR accounts/section capacity permitted (login email must still be unique).
                </span>
              </div>
            )}
            {allowlistDuplicateError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{allowlistDuplicateError}</span>
              </div>
            )}
            <Button
              type="submit"
              variant="secondary"
              size="md"
              className="w-full"
              loading={addingAllow}
              disabled={Boolean(allowlistDuplicateError)}
            >
              Add {alRole.toUpperCase()} to Allowlist
            </Button>
          </form>

          <div className="pt-3 border-t border-[#ede4d8] space-y-2.5">
            {allowlist.slice(0, allowVisible).map((a) => {
              const linkedProfile = staffList.find(
                (s) => s.email.toLowerCase() === a.email.toLowerCase()
              );
              const knownPw = linkedProfile
                ? mergedPasswords[linkedProfile.user_id]
                : undefined;
              return (
                <div
                  key={a.id}
                  className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] w-full rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                      <span className="truncate">{a.full_name}</span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase shrink-0 ${
                          a.role === "gr"
                            ? "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700"
                            : "border-orange-200 bg-orange-50 text-orange-700"
                        }`}
                      >
                        {a.role.toUpperCase()}
                      </span>
                    </p>
                    <p className="text-slate-600 break-all">
                      {a.email}
                      {linkedProfile?.phone ? ` · ${linkedProfile.phone}` : ""}
                    </p>
                    <p className="font-mono-code text-[11px] text-slate-500">
                      {a.assigned_program.toUpperCase()} Sem{" "}
                      {a.assigned_semester} ({a.assigned_section})
                    </p>
                    <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[#e7dfd4] bg-white px-2 py-0.5 text-[11px]">
                      <span className="font-semibold text-slate-500">Pass:</span>
                      {knownPw ? (
                        <>
                          <span className="font-mono-code font-bold text-slate-900">
                            {revealedPwMap[`al-${a.id}`] ? knownPw : "••••••••"}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedPwMap((prev) => ({
                                ...prev,
                                [`al-${a.id}`]: !prev[`al-${a.id}`],
                              }))
                            }
                            aria-label="Toggle password visibility"
                            className="p-0.5 text-slate-500 hover:text-orange-700 cursor-pointer"
                          >
                            {revealedPwMap[`al-${a.id}`] ? (
                              <EyeOff className="h-3 w-3" />
                            ) : (
                              <Eye className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyToClipboard(knownPw);
                              if (ok) pushToast("Account password copied", "success");
                            }}
                            aria-label="Copy password"
                            className="p-0.5 text-slate-500 hover:text-orange-700 cursor-pointer"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </>
                      ) : linkedProfile ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPwTarget(linkedProfile);
                            setPwValue("");
                          }}
                          className="font-semibold text-orange-700 hover:underline cursor-pointer"
                        >
                          Not synced · Set now
                        </button>
                      ) : (
                        <span className="text-slate-400">Default: Awkum123</span>
                      )}
                    </div>
                  </div>
                  <div className="w-full sm:w-auto flex items-center gap-1.5 shrink-0">
                    {linkedProfile && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setPwTarget(linkedProfile);
                          setPwValue("");
                        }}
                        className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs whitespace-nowrap"
                      >
                        <KeyRound className="h-3.5 w-3.5 shrink-0" />
                        Pass
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        postStaff(
                          {
                            action: "toggle_allowlist",
                            id: a.id,
                            active: !a.active,
                          },
                          `Allowlist updated for ${a.email}.`
                        )
                      }
                      className="min-h-[36px] flex-1 sm:flex-initial px-2.5 text-xs whitespace-nowrap"
                    >
                      {a.active ? "Disable" : "Enable"}
                    </Button>
                  </div>
                </div>
              );
            })}
            <LoadMoreControls
              totalItems={allowlist.length}
              visibleCount={allowVisible}
              step={PAGE_STEP}
              onLoadMore={() => setAllowVisible((v) => v + PAGE_STEP)}
              onShowAll={() => setAllowVisible(allowlist.length)}
            />
          </div>
        </Card>
      </div>
      )}

      {isSuperAdmin && (
        <Modal
          open={pwTarget !== null}
          onClose={() => setPwTarget(null)}
          title={`Update Password — ${pwTarget?.full_name ?? ""}`}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pwTarget || pwValue.length < 8) return;
              setSavingPw(true);
              try {
                const res = await postStaff(
                  {
                    action: "reset_password",
                    userId: pwTarget.user_id,
                    newPassword: pwValue,
                  },
                  `Password updated for ${pwTarget.email}.`
                );
                if (res.ok) {
                  setLocalPasswords((prev) => ({
                    ...prev,
                    [pwTarget.user_id]: pwValue,
                  }));
                  setPwTarget(null);
                  setPwValue("");
                }
              } finally {
                setSavingPw(false);
              }
            }}
            className="space-y-4"
          >
            <p className="text-xs text-slate-600">
              Account: <strong>{pwTarget?.email}</strong> (
              {pwTarget?.role.toUpperCase()})
            </p>
            <Input
              label="New Password (Min 8 characters)"
              type="text"
              minLength={8}
              value={pwValue}
              onChange={(e) => setPwValue(e.target.value)}
              placeholder="Enter new password"
              required
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              loading={savingPw}
            >
              Save New Password
            </Button>
          </form>
        </Modal>
      )}

      {isSuperAdmin && (
        <Modal
          open={deleteTarget !== null}
          onClose={() => {
            if (!deletingStaff) setDeleteTarget(null);
          }}
          title={`Remove Account — ${deleteTarget?.full_name ?? ""}`}
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-1">
              <p className="font-bold">
                Permanently remove {deleteTarget?.role.toUpperCase()} account?
              </p>
              <p>
                <strong>{deleteTarget?.full_name}</strong> ({deleteTarget?.email}) will
                be deleted from login access, staff profiles, and the allowlist.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="md"
                className="flex-1"
                disabled={deletingStaff}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                loading={deletingStaff}
                className="flex-1 bg-rose-600 hover:bg-rose-700"
                onClick={async () => {
                  if (!deleteTarget) return;
                  setDeletingStaff(true);
                  try {
                    const res = await postStaff(
                      {
                        action: "delete_staff",
                        userId: deleteTarget.user_id,
                      },
                      `Removed ${deleteTarget.full_name} (${deleteTarget.email}).`
                    );
                    if (res.ok) setDeleteTarget(null);
                  } finally {
                    setDeletingStaff(false);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                Delete Account
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
