import { z } from "zod";
import { normalizePakPhone } from "./upload";

export const PROGRAM_OPTIONS = [
  { value: "bscs", label: "BSCS (Hons)" },
  { value: "bsai", label: "BS Artificial Intelligence" },
  { value: "bsse", label: "BS Software Engineering" },
  { value: "bscys", label: "BS Cyber Security" },
] as const;

export const SEMESTER_OPTIONS = [1, 3, 5, 7] as const;

export function getSectionsForSemester(semester: number): Array<"A" | "B" | "C"> {
  return semester === 1 || semester === 3 ? ["A", "B", "C"] : ["A", "B"];
}

export function normalizeStudentName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

export function stripTrxHash(raw: string): string {
  return raw.trim().replace(/^#+/, "").replace(/\s+/g, "");
}

export const registerPayloadSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(3, "Full name must be at least 3 characters")
      .max(80, "Full name must be 80 characters or fewer"),
    phone: z
      .string()
      .trim()
      .refine((v) => normalizePakPhone(v) !== null, {
        message: "Enter a valid Pakistani mobile number (e.g. 03001234567)",
      }),
    email: z
      .string()
      .trim()
      .email("Enter a valid email address")
      .max(160)
      .optional()
      .or(z.literal("")),
    program: z.enum(["bscs", "bsai", "bsse", "bscys"]),
    semester: z.coerce
      .number()
      .int()
      .refine((v) => [1, 3, 5, 7].includes(v), {
        message: "Semester must be 1, 3, 5, or 7",
      }),
    section: z.enum(["A", "B", "C"]),
    photoPath: z
      .string()
      .trim()
      .min(10, "Portrait photo is required")
      .refine((p) => p.startsWith("online/"), {
        message: "Invalid portrait photo reference",
      }),
    payMethod: z.enum(["easypaisa", "jazzcash", "bank"]),
    paidToAccountId: z.string().uuid("Select a valid payment account"),
    trxId: z.string().trim().min(6, "Transaction ID is required").max(40),
    payerName: z
      .string()
      .trim()
      .min(2, "Sender account name is required")
      .max(80, "Sender name is too long"),
    payerRef: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Enter the last 4 digits of the sender account/number"),
    receiptPath: z
      .string()
      .trim()
      .min(10, "Payment receipt screenshot is required")
      .refine((p) => p.startsWith("online/"), {
        message: "Invalid receipt reference",
      }),
    expectedFee: z.coerce.number().int().positive(),
    agreedTerms: z.literal(true, {
      errorMap: () => ({
        message: "You must confirm the terms before submitting",
      }),
    }),
    turnstileToken: z.string().optional().default(""),
  })
  .superRefine((val, ctx) => {
    if ((val.semester === 5 || val.semester === 7) && val.section === "C") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["section"],
        message: "Semesters 5 and 7 only have Sections A and B",
      });
    }

    const cleanTrx = stripTrxHash(val.trxId);
    if (val.payMethod === "easypaisa") {
      if (!/^\d{11}$/.test(cleanTrx)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["trxId"],
          message: "Easypaisa TRX ID must be exactly 11 digits (e.g. 12345678901)",
        });
      }
    } else if (val.payMethod === "jazzcash") {
      if (!/^[A-Za-z0-9\-_/]{8,30}$/.test(cleanTrx)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["trxId"],
          message: "JazzCash Transaction ID (TID) must be 8–30 characters",
        });
      }
    } else if (!/^[A-Za-z0-9\-_/]{6,30}$/.test(cleanTrx)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trxId"],
        message: "Bank reference ID must be 6–30 alphanumeric characters",
      });
    }
  });
