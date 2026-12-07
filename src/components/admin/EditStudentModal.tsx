"use client";

import { useEffect, useState } from "react";
import { Pencil, RefreshCw } from "lucide-react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import {
  PROGRAM_OPTIONS,
  SEMESTER_OPTIONS,
  getSectionsForSemester,
} from "@/lib/validation/registration";
import type { ProgramType, RegStatus } from "@/types/database";

export interface EditableStudentData {
  id: string;
  regId: string;
  fullName: string;
  program: ProgramType;
  semester: number;
  section: "A" | "B" | "C";
  phone: string;
  cnic: string | null;
  email: string | null;
  status: RegStatus;
}

export function EditStudentModal({
  student,
  open,
  mode = "admin",
  onClose,
  onSaved,
}: {
  student: EditableStudentData | null;
  open: boolean;
  mode?: "admin" | "cr";
  onClose: () => void;
  onSaved?: (updated: EditableStudentData, passSynced?: boolean) => void;
}) {
  const { pushToast } = useToast();
  const [fullName, setFullName] = useState("");
  const [regId, setRegId] = useState("");
  const [program, setProgram] = useState<ProgramType>("bscs");
  const [semester, setSemester] = useState<number>(1);
  const [section, setSection] = useState<"A" | "B" | "C">("A");
  const [phone, setPhone] = useState("");
  const [cnic, setCnic] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!student) return;
    setFullName(student.fullName);
    setRegId(student.regId);
    setProgram(student.program);
    setSemester(student.semester);
    setSection(student.section);
    setPhone(student.phone);
    setCnic(student.cnic ?? "");
    setEmail(student.email ?? "");
  }, [student]);

  const availableSections = getSectionsForSemester(semester);
  useEffect(() => {
    if (!availableSections.includes(section)) {
      setSection("A");
    }
  }, [availableSections, section]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!student) return;
    setSaving(true);
    try {
      const isCr = mode === "cr";
      const res = await fetch(
        isCr ? "/api/cr/register" : "/api/admin/registration-action",
        {
          method: isCr ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isCr
              ? {
                  id: student.id,
                  fullName: fullName.trim(),
                  phone: phone.trim(),
                  cnic: cnic.trim() || null,
                  email: email.trim() || null,
                }
              : {
                  action: "edit_student",
                  id: student.id,
                  fullName: fullName.trim(),
                  regId: regId.trim(),
                  program,
                  semester,
                  section,
                  phone: phone.trim(),
                  cnic: cnic.trim() || null,
                  email: email.trim() || null,
                }
          ),
        }
      );

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        passSynced?: boolean;
        updated?: Partial<EditableStudentData>;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Could not update student details.", "error");
        return;
      }

      const nextStudent: EditableStudentData = {
        ...student,
        fullName: json.updated?.fullName ?? fullName.trim(),
        regId: json.updated?.regId ?? regId.trim().toUpperCase(),
        program: json.updated?.program ?? program,
        semester: json.updated?.semester ?? semester,
        section: json.updated?.section ?? section,
        phone: json.updated?.phone ?? phone.trim(),
        cnic: json.updated?.cnic ?? (cnic.trim() || null),
        email: json.updated?.email ?? (email.trim() || null),
      };

      pushToast(
        json.passSynced
          ? "Student updated & pass card re-synced (QR token preserved)."
          : "Student details updated cleanly.",
        "success"
      );
      onSaved?.(nextStudent, json.passSynced);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open && student !== null}
      onClose={onClose}
      title={`Edit Student — ${student?.regId ?? ""}`}
      size="md"
    >
      {student && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "admin" && student.status === "approved" && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-start gap-2">
              <RefreshCw className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                Approved pass detected — saving will automatically re-sync the
                pass PNG with updated details while keeping the existing QR
                token valid.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              minLength={2}
              maxLength={100}
              required
            />
            {mode === "admin" && (
              <Input
                label="Registration ID / Roll No"
                value={regId}
                onChange={(e) => setRegId(e.target.value.toUpperCase())}
                minLength={4}
                maxLength={32}
                required
              />
            )}
          </div>

          {mode === "admin" && (
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Program
                </label>
                <select
                  value={program}
                  onChange={(e) => setProgram(e.target.value as ProgramType)}
                  className="w-full min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white px-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-orange-500 focus:outline-none"
                >
                  {PROGRAM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Semester
                </label>
                <select
                  value={semester}
                  onChange={(e) => setSemester(Number(e.target.value))}
                  className="w-full min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white px-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-orange-500 focus:outline-none"
                >
                  {SEMESTER_OPTIONS.map((sem) => (
                    <option key={sem} value={sem}>
                      Sem {sem}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Section
                </label>
                <select
                  value={section}
                  onChange={(e) =>
                    setSection(e.target.value as "A" | "B" | "C")
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white px-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-orange-500 focus:outline-none"
                >
                  {availableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Sec {sec}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Mobile Number"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
            <Input
              label="CNIC (Optional)"
              placeholder="16101-1234567-1"
              value={cnic}
              onChange={(e) => setCnic(e.target.value)}
              maxLength={20}
            />
          </div>

          <Input
            label="Email (Optional)"
            type="email"
            placeholder="student@awkum.edu.pk"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={120}
          />

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={saving}
            >
              <Pencil className="h-3.5 w-3.5" />
              Save Changes
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
