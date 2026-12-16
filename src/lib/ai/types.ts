export type AiProviderName = "gemini" | "openrouter" | "groq";
export type AiLanguage = "auto" | "en" | "ur" | "roman_ur";
export type AiStaffRole = "cr" | "gr" | "admin" | "super_admin";

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiCompletionRequest {
  systemPrompt: string;
  messages: AiChatMessage[];
  image?: {
    base64: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  };
  jsonMode?: boolean;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  providerOrder?: AiProviderName[];
}

export interface AiCompletionResult {
  text: string;
  provider: AiProviderName;
  model: string;
  attempts: number;
}

export interface CrAiContextSnapshot {
  scope: "cr_gr";
  generatedAtIso: string;
  staff: {
    userId: string;
    fullName: string;
    role: "cr" | "gr";
    program: string;
    semester: number;
    section: string;
    ownFeeStatus: "due" | "pending_verification" | "verified";
    ownFeeAmountPkr?: number;
  };
  event: {
    eventTitle: string;
    feeAmountPkr: number;
    cashSubmissionsOpen: boolean;
    crPassesEnabled: boolean;
    adminContactPhone: string;
  };
  summary: {
    totalStudents: number;
    paidVerifiedCount: number;
    pendingUnpaidCount: number;
    resubmitFlaggedCount?: number;
    rejectedCount: number;
    totalCollectedPkr: number;
    onlineCollectedPkr?: number;
    cashCollectedPkr?: number;
    approvedPkr: number;
    pendingTransfersPkr: number;
    approvedTransfersPkr: number;
    settledCashPkr?: number;
    settledOnlinePkr?: number;
    remainingDuePkr: number;
  };
  dashboardActions?: {
    canRegisterStudents: boolean;
    canSubmitSettlement: boolean;
    canPayOwnFee: boolean;
    passesAvailable: boolean;
  };
  unpaidStudents: Array<{
    regId: string;
    fullName: string;
    amountPkr: number;
    status: string;
    inPendingTransfer: boolean;
    createdAt: string;
  }>;
  recentTransfers: Array<{
    id: string;
    amountPkr: number;
    method: "cash" | "easypaisa" | "jazzcash" | "bank";
    trxId: string | null;
    status: "pending" | "approved" | "rejected";
    adminNotes: string | null;
    createdAt: string;
  }>;
  latestAnnouncements: Array<{
    id: string;
    title: string;
    message: string;
    priority: "normal" | "urgent";
    createdAt: string;
    acknowledged: boolean;
  }>;
  directMessages: Array<{
    title: string;
    body: string;
    priority: "normal" | "urgent";
    createdAt: string;
  }>;
  paymentAccounts?: Array<{
    method: "easypaisa" | "jazzcash" | "bank" | string;
    label: string;
    accountTitle: string;
    accountNumber: string;
    bankName: string | null;
    iban: string | null;
    instructions: string | null;
  }>;
  onlinePaymentNotice?: {
    enabled: boolean;
    preferJazzcash: boolean;
    title: string;
    message: string;
  };
  commonTopics?: string[];
}

export interface AdminAiContextSnapshot {
  scope: "admin";
  generatedAtIso: string;
  staff: {
    userId: string;
    fullName: string;
    role: "admin" | "super_admin";
  };
  event: {
    eventTitle: string;
    feeAmountPkr: number;
    registrationOpen: boolean;
    cashSubmissionsOpen: boolean;
    crPassesEnabled: boolean;
  };
  overall: {
    totalActiveRegistrations: number;
    approvedRegistrations: number;
    pendingRegistrations: number;
    resubmitRegistrations: number;
    rejectedRegistrations: number;
    onlineCollectedPkr: number;
    studentOnlineCollectedPkr: number;
    crOnlineSettledPkr: number;
    cashCollectedPkr: number;
    cashHandedOverPkr: number;
    physicalCashHandedOverPkr: number;
    totalCrSettledPkr: number;
    cashOutstandingPkr: number;
    todaySubmissionsCount: number;
    todayCollectedPkr: number;
    todayCashPkr: number;
    todayOnlinePkr: number;
    todayCrTransfersCount: number;
    todayCrTransfersPkr: number;
    pendingTransfersCount: number;
    pendingTransfersTotalPkr: number;
    pendingCrOnboardingCount: number;
    duplicateWarningCount: number;
    totalCrGrCount: number;
    crCount: number;
    grCount: number;
  };
  crPendingDuesRanking: Array<{
    userId: string;
    fullName: string;
    role: "cr" | "gr";
    classLabel: string;
    totalStudents: number;
    approvedCount: number;
    pendingCount: number;
    resubmitCount: number;
    rejectedCount: number;
    collectedPkr: number;
    settledCashPkr: number;
    settledOnlinePkr: number;
    handedOverPkr: number;
    outstandingPkr: number;
    pendingTransfersCount: number;
    ownFeeStatus: "due" | "pending_verification" | "verified";
  }>;
  longestWaitingSettlements: Array<{
    transferId: string;
    crName: string;
    amountPkr: number;
    method: "cash" | "easypaisa" | "jazzcash" | "bank";
    trxId: string | null;
    hasReceipt: boolean;
    createdAt: string;
    waitingHours: number;
    receiptIssueFlag?: string | null;
  }>;
  recentSubmissions: Array<{
    regId: string;
    fullName: string;
    program: string;
    semester: number;
    section: string;
    payMethod: string;
    amountPkr: number;
    status: string;
    createdAt: string;
  }>;
  expensesSummary?: {
    totalPaidExpensesPkr: number;
    cashPaidExpensesPkr: number;
    onlinePaidExpensesPkr: number;
    plannedExpensesPkr: number;
    netCashInHandPkr: number;
    netOnlineBalancePkr: number;
    netSurplusDeficitPkr: number;
    topCategories: Array<{
      label: string;
      paidPkr: number;
      plannedPkr: number;
    }>;
  };
  bottlenecks: string[];
}

export type ScopedAiSnapshot = CrAiContextSnapshot | AdminAiContextSnapshot;

export interface AiChatRequestBody {
  message: string;
  history?: AiChatMessage[];
  language?: AiLanguage;
}

export interface AiActionLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface AiChatResponseBody {
  ok: true;
  reply: string;
  language: Exclude<AiLanguage, "auto">;
  provider: AiProviderName | "guardrail" | "offline";
  scope: "cr_gr" | "admin";
  blocked?: boolean;
  violationType?: string;
  actionLinks?: AiActionLink[];
}

export interface AiReceiptScanRequestBody {
  mode: "cr_precheck" | "cr_own_fee" | "admin_settlement";
  transferId?: string;
  imageBase64?: string;
  mimeType?: "image/jpeg" | "image/png" | "image/webp";
  expectedAmount?: number;
  claimedTrxId?: string;
  transferMethod?: "easypaisa" | "jazzcash" | "bank" | "cash";
}

export interface AiReceiptExtraction {
  amountPkr: number | null;
  trxId: string | null;
  dateText: string | null;
  senderOrBank: string | null;
  qualityOk: boolean;
  blurryWarning: boolean;
  croppedWarning: boolean;
  amountMatch: "match" | "mismatch" | "unknown";
  trxMatch: "match" | "mismatch" | "unknown";
  warnings: string[];
  summary: string;
}

export interface AiDuplicateReceiptMatch {
  source: "cr_transfer" | "registration" | "receipt_image";
  id: string;
  label: string;
  amountPkr: number;
  status: string;
  trxId: string | null;
  at: string;
}

export interface AiDuplicateReceiptCheck {
  isDuplicateTrx: boolean;
  isDuplicateImage: boolean;
  matches: AiDuplicateReceiptMatch[];
}

export interface AiReceiptScanResponseBody {
  ok: true;
  extraction: AiReceiptExtraction;
  claimedAmountPkr: number | null;
  provider: AiProviderName;
  duplicateCheck?: AiDuplicateReceiptCheck;
}

export interface AiDraftRequestBody {
  target: "announcement" | "direct_message";
  language: "en" | "ur";
  notes: string;
  priority?: "normal" | "urgent";
  recipientContext?: {
    crStaffId: string;
  };
}

export interface AiDraftResponseBody {
  ok: true;
  title: string;
  message: string;
  priority: "normal" | "urgent";
  language: "en" | "ur";
  provider: AiProviderName;
}
