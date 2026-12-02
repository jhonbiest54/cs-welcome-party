export interface ParsedTransferNote {
  cleanNote: string;
  studentCodes: string[];
  isOwnFee: boolean;
}

/**
 * Strips internal system tags ([CR_OWN_FEE], [Students: ...]) from transfer/handover notes
 * and extracts structured student registration codes for clean badge rendering.
 */
export function parseTransferNotes(raw: string | null | undefined): ParsedTransferNote {
  if (!raw) {
    return { cleanNote: "", studentCodes: [], isOwnFee: false };
  }

  const isOwnFee = /\[CR_OWN_FEE\]/i.test(raw);
  const studentCodes: string[] = [];

  const studentsMatch = raw.match(/\[Students:\s*([^\]]+)\]/i);
  if (studentsMatch?.[1]) {
    for (const part of studentsMatch[1].split(",")) {
      const code = part.trim();
      if (code && !studentCodes.includes(code)) {
        studentCodes.push(code);
      }
    }
  }

  const cleanNote = raw
    .replace(/\[CR_OWN_FEE\]/gi, "")
    .replace(/\[Students:\s*[^\]]+\]/gi, "")
    .replace(/\s*·\s*$/g, "")
    .replace(/^\s*·\s*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return { cleanNote, studentCodes, isOwnFee };
}
