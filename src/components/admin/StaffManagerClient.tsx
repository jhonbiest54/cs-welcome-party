"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { m } from "framer-motion";
import { CheckCircle2, KeyRound, UserCheck, UserPlus, XCircle } from "lucide-react";
import { Button, Card, Input, Modal, Select, useToast } from "@/components/ui";
import type { Database } from "@/types/database";

type StaffProfileRow = Database["public"]["Tables"]["staff_profiles"]["Row"];
type AllowlistRow = Database["public"]["Tables"]["staff_allowlist"]["Row"];

export function StaffManagerClient({
  staffList,
  allowlist,
  currentUserId,
  isSuperAdmin,
}: {
  staffList: StaffProfileRow[];
  allowlist: AllowlistRow[];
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

  // Allowlist form
  const [alEmail, setAlEmail] = useState("");
  const [alPassword, setAlPassword] = useState("AwkumCS@2026");
  const [alName, setAlName] = useState("");
  const alRole = "cr" as const;
  const [alProgram, setAlProgram] = useState<"bscs" | "bsai" | "bsse" | "bscys">("bscs");
  const [alSemester, setAlSemester] = useState("3");
  const [alSection, setAlSection] = useState<"A" | "B" | "C">("A");
  const [addingAllow, setAddingAllow] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Super-Admin-only password reset modal
  const [pwTarget, setPwTarget] = useState<StaffProfileRow | null>(null);
  const [pwValue, setPwValue] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  const [activeTab, setActiveTab] = useState<"cr" | "allowlist" | "staff">("cr");

  const crApplicants = staffList.filter(
    (s) => s.role === "cr" || s.role === "gr"
  );
  const coreStaff = staffList.filter(
    (s) => s.role !== "cr" && s.role !== "gr"
  );

  async function postStaff(
    payload: Record<string, unknown>,
    successMsg: string,
    key?: string
  ) {
    if (key) setBusyKey(key);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Staff operation failed.", "error");
        return false;
      }
      pushToast(successMsg, "success");
      router.refresh();
      return true;
    } finally {
      if (key) setBusyKey(null);
    }
  }

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const ok = await postStaff(
        {
          action: "create_staff",
          email: newEmail,
          fullName: newName,
          password: newPassword,
          role: newRole,
        },
        `${newRole.toUpperCase()} account created for ${newEmail}.`
      );
      if (ok) {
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
    setAddingAllow(true);
    try {
      const ok = await postStaff(
        {
          action: "add_allowlist",
          email: alEmail,
          password: alPassword,
          fullName: alName,
          role: alRole,
          assignedProgram: alProgram,
          assignedSemester: Number(alSemester),
          assignedSection: alSection,
        },
        `CR account created & allowlisted for ${alEmail}.`
      );
      if (ok) {
        setAlEmail("");
        setAlName("");
        setAlPassword("AwkumCS@2026");
      }
    } finally {
      setAddingAllow(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          Staff &amp; CR Management
        </h1>
        <p className="text-sm text-slate-600">
          Approve CR applications, manage allowlists, create scanner/admin
          accounts, or deactivate staff (`active = false`).
        </p>
      </div>

      {isSuperAdmin && (
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#e7dfd4] bg-white p-1.5 shadow-xs">
          {(
            [
              { id: "cr", label: `CR Accounts (${crApplicants.length})` },
              { id: "allowlist", label: `CR Allowlist (${allowlist.length})` },
              { id: "staff", label: `Staff & Scanners (${coreStaff.length})` },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-colors active:scale-[0.97] cursor-pointer ${
                  active ? "text-white" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {active && (
                  <m.span
                    layoutId="staff-tab-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-orange-600 shadow-sm"
                  />
                )}
                <span className="relative z-10 px-2 truncate block">
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 1. CR Onboarding & Active Accounts */}
      {(!isSuperAdmin || activeTab === "cr") && (
      <Card className="p-5 space-y-4">
        <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-orange-600" />
          CR Onboarding &amp; Accounts ({crApplicants.length})
        </h2>
        <div className="space-y-3">
          {crApplicants.map((cr) => (
            <div
              key={cr.user_id}
              className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="font-bold text-slate-900">
                  {cr.full_name}{" "}
                  <span className="font-mono-code text-xs text-orange-700 uppercase">
                    ({cr.role})
                  </span>
                </p>
                <p className="text-xs text-slate-600">
                  {cr.email} · {cr.phone ?? "No phone"} ·{" "}
                  {(cr.assigned_program ?? "").toUpperCase()} Sem{" "}
                  {cr.assigned_semester} ({cr.assigned_section})
                </p>
                <p className="text-xs font-semibold text-slate-700 mt-1">
                  Onboarding: <span className="uppercase">{cr.onboarding_status}</span> ·
                  Active: {cr.active ? "YES" : "NO"}
                  {cr.own_registration_id ? ` · Own Reg: ${cr.own_registration_id}` : ""}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 shrink-0">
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
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Activate /cr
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
                    >
                      Approve for Fee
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
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Activate /cr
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
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Set Password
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
                    >
                      {cr.active ? "Deactivate" : "Reactivate"}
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
                    >
                      <XCircle className="h-3.5 w-3.5 text-rose-600" />
                      Decline
                    </Button>
                  )}
              </div>
            </div>
          ))}
          {crApplicants.length === 0 && (
            <p className="text-xs text-slate-500">No CR accounts yet.</p>
          )}
        </div>
      </Card>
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
            <div className="grid grid-cols-2 gap-3">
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
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="w-full"
              loading={creating}
            >
              Create Account
            </Button>
          </form>

          <div className="pt-3 border-t border-[#ede4d8] space-y-2">
            {coreStaff.map((s) => (
              <div
                key={s.user_id}
                className="flex items-center justify-between gap-2 text-xs py-1.5"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {s.full_name} ({s.role.toUpperCase()})
                  </p>
                  <p className="text-slate-500">{s.email}</p>
                </div>
                {s.user_id !== currentUserId && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setPwTarget(s);
                        setPwValue("");
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Password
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
                    >
                      {s.active ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>
      )}

      {/* 3. CR Email Allowlist (Super Admin Only) */}
      {isSuperAdmin && activeTab === "allowlist" && (
        <div className="max-w-2xl">
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-extrabold text-slate-900">
            CR Email Allowlist
          </h2>
          <form onSubmit={handleAddAllowlist} className="space-y-3">
            <Input
              label="Full Name"
              value={alName}
              onChange={(e) => setAlName(e.target.value)}
              required
            />
            <Input
              label="Email"
              type="email"
              value={alEmail}
              onChange={(e) => setAlEmail(e.target.value)}
              required
            />
            <Input
              label="Initial Password (Min 8 chars)"
              type="text"
              minLength={8}
              value={alPassword}
              onChange={(e) => setAlPassword(e.target.value)}
              placeholder="e.g. AwkumCS@2026"
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
            <Button
              type="submit"
              variant="secondary"
              size="md"
              className="w-full"
              loading={addingAllow}
            >
              Add to Allowlist
            </Button>
          </form>

          <div className="pt-3 border-t border-[#ede4d8] space-y-2">
            {allowlist.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-2 text-xs py-1.5"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {a.full_name} ({a.role.toUpperCase()})
                  </p>
                  <p className="text-slate-500">
                    {a.email} · {a.assigned_program.toUpperCase()} Sem{" "}
                    {a.assigned_semester} ({a.assigned_section})
                  </p>
                </div>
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
                >
                  {a.active ? "Disable" : "Enable"}
                </Button>
              </div>
            ))}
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
                const ok = await postStaff(
                  {
                    action: "reset_password",
                    userId: pwTarget.user_id,
                    newPassword: pwValue,
                  },
                  `Password updated for ${pwTarget.email}.`
                );
                if (ok) {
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
    </div>
  );
}
