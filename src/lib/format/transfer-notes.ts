import type { PayMethod } from "@/types/database";

export interface ParsedTransferNote {
  cleanNote: string;
  studentCodes: string[];
  isOwnFee: boolean;
  walletBrand: "jazzcash" | null;
}

/**
 * Strips internal system tags ([CR_OWN_FEE], [Students: ...], [Wallet: JazzCash])
 * from transfer/handover notes and extracts structured metadata for clean rendering.
 */
export function parseTransferNotes(raw: string | null | undefined): ParsedTransferNote {
  if (!raw) {
    return { cleanNote: "", studentCodes: [], isOwnFee: false, walletBrand: null };
  }

  const isOwnFee = /\[CR_OWN_FEE\]/i.test(raw);
  const walletBrand: "jazzcash" | null = /\[Wallet:\s*JazzCash\]/i.test(raw)
    ? "jazzcash"
    : null;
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
    .replace(/\[Wallet:\s*[^\]]+\]/gi, "")
    .replace(/\[Students:\s*[^\]]+\]/gi, "")
    .replace(/\s*·\s*$/g, "")
    .replace(/^\s*·\s*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return { cleanNote, studentCodes, isOwnFee, walletBrand };
}

/**
 * Resolves the human-readable payment method name (e.g. "JazzCash", "Easypaisa", "Bank Transfer", "Cash")
 * while honoring any zero-downtime [Wallet: JazzCash] note tag on historical/fallback records.
 */
export function resolveEffectivePayMethod(
  method: PayMethod | string,
  notesOrRef?: string | null
): PayMethod {
  if (method === "jazzcash") return "jazzcash";
  if (notesOrRef && /\[Wallet:\s*JazzCash\]|JAZZCASH/i.test(notesOrRef)) {
    return "jazzcash";
  }
  if (method === "bank") return "bank";
  if (method === "cash") return "cash";
  return "easypaisa";
}

export function formatPayMethodLabel(method: PayMethod | string, notesOrRef?: string | null): string {
  const effective = resolveEffectivePayMethod(method, notesOrRef);
  if (effective === "cash") return "Cash";
  if (effective === "jazzcash") return "JazzCash";
  if (effective === "bank") return "Bank Transfer";
  return "Easypaisa";
}
