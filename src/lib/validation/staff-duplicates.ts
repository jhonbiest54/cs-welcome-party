export type StaffCandidateRole = "super_admin" | "admin" | "cr" | "gr" | "scanner";

export interface ExistingStaffAccountRecord {
  user_id?: string;
  email: string;
  full_name: string;
  role: StaffCandidateRole;
  phone?: string | null;
  assigned_program?: string | null;
  assigned_semester?: number | null;
  assigned_section?: string | null;
  onboarding_status?: string | null;
  active?: boolean | null;
}

export interface DuplicateCandidateInput {
  email: string;
  fullName: string;
  role: StaffCandidateRole;
  phone?: string | null;
  assignedProgram?: string | null;
  assignedSemester?: number | null;
  assignedSection?: string | null;
}

export function normalizeAccountName(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeAccountPhoneDigits(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.startsWith("92") && digits.length === 12) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

/**
 * Only Zaid Ali's CR account is exempt from the strict single-account CR limit
 * (allowing multi-capacity or multiple CR class/account assignments).
 * Login email itself must still remain unique per auth credential.
 */
export function isZaidAliCrException(fullName: string, role: string): boolean {
  return role.toLowerCase() === "cr" && normalizeAccountName(fullName) === "zaid ali";
}

export function detectAccountDuplicate(
  candidate: DuplicateCandidateInput,
  existingProfiles: ExistingStaffAccountRecord[],
  existingAllowlist: ExistingStaffAccountRecord[] = []
): string | null {
  const cleanEmail = candidate.email.trim().toLowerCase();
  const cleanName = normalizeAccountName(candidate.fullName);
  const cleanPhone = normalizeAccountPhoneDigits(candidate.phone);
  const candidateRole = candidate.role;
  const isZaidException = isZaidAliCrException(candidate.fullName, candidateRole);

  const activeProfiles = existingProfiles.filter(
    (p) => p.onboarding_status !== "rejected"
  );
  const activeAllowlist = existingAllowlist.filter((a) => a.active !== false);

  // 1. Login email must always be strictly unique across all accounts & allowlist entries
  if (cleanEmail) {
    const emailConflict =
      activeProfiles.find((p) => p.email.trim().toLowerCase() === cleanEmail) ??
      existingAllowlist.find((a) => a.email.trim().toLowerCase() === cleanEmail);
    if (emailConflict) {
      return `Duplicate account blocked: an account with email "${cleanEmail}" already exists (${emailConflict.full_name} · ${emailConflict.role.toUpperCase()}).`;
    }
  }

  // Remaining single-account restrictions do not block Zaid Ali's CR account exception
  if (isZaidException) {
    return null;
  }

  // 2. Duplicate mobile number check (except Zaid Ali CR)
  if (cleanPhone.length >= 10) {
    const phoneConflict = activeProfiles.find((p) => {
      if (isZaidAliCrException(p.full_name, p.role)) return false;
      const pPhone = normalizeAccountPhoneDigits(p.phone);
      return pPhone.length >= 10 && pPhone === cleanPhone;
    });
    if (phoneConflict) {
      return `Duplicate account blocked: mobile number ${candidate.phone?.trim()} is already registered to ${phoneConflict.full_name} (${phoneConflict.role.toUpperCase()}).`;
    }
  }

  // 3. Duplicate person name + same role check (every CR/GR/staff acts strictly as a single account, except Zaid Ali CR)
  if (cleanName.length >= 2) {
    const nameRoleConflict =
      activeProfiles.find((p) => {
        if (p.role !== candidateRole) return false;
        if (isZaidAliCrException(p.full_name, p.role)) return false;
        return normalizeAccountName(p.full_name) === cleanName;
      }) ??
      activeAllowlist.find((a) => {
        if (a.role !== candidateRole) return false;
        if (isZaidAliCrException(a.full_name, a.role)) return false;
        return normalizeAccountName(a.full_name) === cleanName;
      });
    if (nameRoleConflict) {
      return `Duplicate ${candidateRole.toUpperCase()} blocked: ${candidate.fullName.trim()} already has a ${candidateRole.toUpperCase()} account (${nameRoleConflict.email}). Only Zaid Ali (CR) is permitted multiple CR accounts.`;
    }
  }

  // 4. Single CR / single GR per class section check (Program + Semester + Section), except Zaid Ali CR
  if (
    (candidateRole === "cr" || candidateRole === "gr") &&
    candidate.assignedProgram &&
    candidate.assignedSemester &&
    candidate.assignedSection
  ) {
    const prog = candidate.assignedProgram.toLowerCase();
    const sem = Number(candidate.assignedSemester);
    const sec = candidate.assignedSection.toUpperCase();

    const sectionConflict =
      activeProfiles.find((p) => {
        if (p.role !== candidateRole) return false;
        if (isZaidAliCrException(p.full_name, p.role)) return false;
        return (
          (p.assigned_program ?? "").toLowerCase() === prog &&
          Number(p.assigned_semester) === sem &&
          (p.assigned_section ?? "").toUpperCase() === sec
        );
      }) ??
      activeAllowlist.find((a) => {
        if (a.role !== candidateRole) return false;
        if (isZaidAliCrException(a.full_name, a.role)) return false;
        return (
          (a.assigned_program ?? "").toLowerCase() === prog &&
          Number(a.assigned_semester) === sem &&
          (a.assigned_section ?? "").toUpperCase() === sec
        );
      });

    if (sectionConflict) {
      return `Duplicate ${candidateRole.toUpperCase()} for ${prog.toUpperCase()} · Sem ${sem} (${sec}) blocked: already assigned to ${sectionConflict.full_name}. Only one ${candidateRole.toUpperCase()} account is allowed per section (Zaid Ali CR is the only exception).`;
    }
  }

  return null;
}
