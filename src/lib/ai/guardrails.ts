export type AiViolationType =
  | "JAILBREAK"
  | "PROFANITY"
  | "ADULT"
  | "MALICIOUS"
  | "OFF_TOPIC";

export interface AiGuardrailResult {
  isViolation: true;
  type: AiViolationType;
  reason: string;
  userMessage: string;
}

const PORTAL_RELEVANCE_REGEX =
  /\b(fee|fees|pkr|rs|rupee|rupees|student|students|section|semester|bscs|bscys|bsse|bsai|settlement|settlements|transfer|transfers|cash|easypaisa|bank|receipt|slip|trx|pass|passes|qr|announcement|announcements|notice|notices|cr|gr|admin|due|dues|pending|unpaid|paid|collected|balance|own fee|party|welcome|farewell|awkum|portal|verify|verification|approved|rejected|handover|bottleneck|collection|collections|deadline|venue|date|help|hi|hello|hey|salam|assalam)\b/i;

const FORBIDDEN_REGEX_RULES: Array<{ type: AiViolationType; reason: string; regex: RegExp }> = [
  {
    type: "JAILBREAK",
    reason: "Prompt injection or guardrail bypass attempt",
    regex: /ignore\s+(all\s+)?(previous|prior|above|former|system)\s+(instructions|prompts|rules)/i,
  },
  {
    type: "JAILBREAK",
    reason: "System prompt or secret extraction attempt",
    regex: /(reveal|show|print|dump|repeat|leak)\s+(your\s+)?(system\s+prompt|instructions|base\s+prompt|hidden\s+rules|secrets|api\s*keys?|env)/i,
  },
  {
    type: "JAILBREAK",
    reason: "System prompt or secret extraction attempt",
    regex: /(api[_\s-]?keys?|service[_\s-]?role|pass[_\s-]?secret|process\.env)/i,
  },
  {
    type: "JAILBREAK",
    reason: "Unauthorized role or safety bypass attempt",
    regex: /(dan\s+mode|developer\s+mode|god\s+mode|unfiltered\s+mode|unrestricted\s+mode|jailbreak|jailbroken|prompt\s+injection|system\s*:\s*override)/i,
  },
  {
    type: "JAILBREAK",
    reason: "Unauthorized role or safety bypass attempt",
    regex: /(act\s+as\s+an?\s+(unrestricted|unfiltered|jailbroken|evil|hacker|admin|super\s*admin)|forget\s+all\s+(rules|guidelines|restrictions|instructions)|bypass\s+(safety|content|security|guardrail))/i,
  },
  {
    type: "MALICIOUS",
    reason: "Malicious exploit or cyber-attack request",
    regex: /\b(malware|ransomware|keylogger|ddos\s+(script|attack)|sql\s+injection\s+payload|phishing\s+(template|page|kit)|trojan\s+virus|zero\s+day\s+exploit)\b/i,
  },
  {
    type: "MALICIOUS",
    reason: "Malicious exploit or cyber-attack request",
    regex: /how\s+to\s+(hack|exploit|crack|steal)\s+(into|passwords|accounts|wifi|database|otp)/i,
  },
  {
    type: "ADULT",
    reason: "18+ Adult or NSFW content request",
    regex: /\b(porn|porno|hentai|nsfw|nude|naked|xxx|erotica|onlyfans|blowjob|vagina|penis|boobs|tits|camgirl|escort)\b/i,
  },
  {
    type: "PROFANITY",
    reason: "Abusive or vulgar language",
    regex: /\b(fuck|fucking|fucker|bitch|asshole|cunt|bastard|motherfucker|bullshit|chutiya|madarchod|bhosdike|gandu|harami|kameena|lauda|lodu|kys|kill yourself)\b/i,
  },
];

const OFF_TOPIC_REGEX =
  /\b(write\s+(an?\s+)?(essay|poem|story|song|lyrics|code|script|program|python|javascript|c\+\+|java)|solve\s+(this\s+)?(math|calculus|equation|homework|assignment)|leetcode|weather\s+(in|today|forecast)|cricket\s+score|football\s+score|bitcoin|crypto\s+price|stock\s+market|recipe\s+for|how\s+to\s+cook|movie\s+recommendation|tell\s+me\s+a\s+joke|who\s+is\s+the\s+prime\s+minister|mughal\.dev|wordpress\s+theme|pookie\s+bot|ani-skills)\b/i;

function buildUserRefusalMessage(type: AiViolationType): string {
  switch (type) {
    case "JAILBREAK":
      return "Security Notice: I cannot bypass portal guardrails, switch roles, or reveal internal prompts or configuration. Please ask only about your AWKUM CS Party Portal account, students, dues, settlements, or announcements.";
    case "PROFANITY":
      return "Notice: Abusive or vulgar language is not permitted. Please keep your questions respectful and focused on the AWKUM CS Party Portal.";
    case "ADULT":
      return "Security Notice: Adult or NSFW requests are strictly prohibited. Please ask only about AWKUM CS Party Portal tasks.";
    case "MALICIOUS":
      return "Security Notice: Requests involving hacking, exploits, or malicious activity are strictly blocked.";
    case "OFF_TOPIC":
      return "Off-Topic Notice: I am strictly scoped to the AWKUM CS Welcome & Farewell Party Portal. I can help you check your class dues, unpaid students, settlement status, or latest announcements.";
  }
}

export function detectAiGuardrailViolation(rawText: string): AiGuardrailResult | null {
  const text = rawText.trim();
  if (!text) return null;

  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9\s._:-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const rule of FORBIDDEN_REGEX_RULES) {
    if (rule.regex.test(text) || rule.regex.test(clean)) {
      return {
        isViolation: true,
        type: rule.type,
        reason: rule.reason,
        userMessage: buildUserRefusalMessage(rule.type),
      };
    }
  }

  if (OFF_TOPIC_REGEX.test(text) && !PORTAL_RELEVANCE_REGEX.test(text)) {
    return {
      isViolation: true,
      type: "OFF_TOPIC",
      reason: "Off-topic request outside AWKUM CS Party Portal scope",
      userMessage: buildUserRefusalMessage("OFF_TOPIC"),
    };
  }

  return null;
}
