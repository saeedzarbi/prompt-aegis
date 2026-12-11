import type { EntityType } from "./types";
import type { LanguagePreference } from "./settings";

/** Resolved UI language (after expanding `"auto"`). */
export type ResolvedLanguage = "fa" | "en";

export type MessageKey =
  | "extName"
  | "enableProtection"
  | "interceptPaste"
  | "interceptFiles"
  | "detectors"
  | "detSecrets"
  | "detPii"
  | "detIranian"
  | "strictEncoded"
  | "strictEncodedHint"
  | "allowlist"
  | "allowlistHint"
  | "denylist"
  | "denylistHint"
  | "sessionMasked"
  | "clearVault"
  | "privacyNote"
  | "language"
  | "langAuto"
  | "langFa"
  | "langEn"
  | "statusOn"
  | "statusOff"
  | "checkingSite"
  | "credit"
  | "reviewTitle"
  | "reviewTitleFile"
  | "reviewBlocked"
  | "reviewBlockedReason"
  | "maskAndSend"
  | "edit"
  | "sendAnyway"
  | "cancel"
  | "maskAndAttach"
  | "attachAnyway"
  | "dismiss"
  | "sendAnywayConfirm"
  | "sendAnywayYes"
  | "sendAnywayNo"
  | "attachAnywayConfirm"
  | "attachAnywayYes"
  | "attachAnywayNo"
  | "fileNeedsConfirm"
  | "revealOriginals"
  | "hideOriginals"
  | "copyUnmasked"
  | "copied"
  | "copyFailed"
  | "secretsGroup";

const EN: Record<MessageKey, string> = {
  extName: "Prompt Aegis",
  enableProtection: "Enable protection",
  interceptPaste: "Intercept paste",
  interceptFiles: "Scan attached text files",
  detectors: "Detectors",
  detSecrets: "Secrets & credentials",
  detPii: "General PII",
  detIranian: "Iranian IDs & cards",
  strictEncoded: "Strict encoded-data mode",
  strictEncodedHint: "Also mask large opaque Base64 blobs that do not decode to readable text.",
  allowlist: "Allowlist",
  allowlistHint: "Exact values that must never be masked (one per line).",
  denylist: "Denylist",
  denylistHint: "Exact values that must always be masked (one per line).",
  sessionMasked: "Session masked items",
  clearVault: "Clear Session Vault",
  privacyNote: "100% local. Zero telemetry. No network access from the extension.",
  language: "Language",
  langAuto: "Auto",
  langFa: "فارسی",
  langEn: "English",
  statusOn: "On · ChatGPT / Claude / Gemini",
  statusOff: "Protection off",
  checkingSite: "Checking site…",
  credit: "Built by Saeed Zarbi · Ramona Sepehr (ramonasep.ir)",
  reviewTitle: "Sensitive data detected",
  reviewTitleFile: "Sensitive file attachment",
  reviewBlocked: "Send blocked",
  reviewBlockedReason: "The masked text could not be verified in the composer.",
  maskAndSend: "Mask & Send",
  edit: "Edit",
  sendAnyway: "Send Anyway (once)",
  cancel: "Cancel",
  maskAndAttach: "Mask & Attach",
  attachAnyway: "Attach Anyway",
  dismiss: "Dismiss",
  sendAnywayConfirm: "This will send the original unmasked text to the AI site once. Are you sure?",
  sendAnywayYes: "Yes, send unmasked once",
  sendAnywayNo: "No, keep reviewing",
  attachAnywayConfirm: "This will attach the original unmasked file(s) to the AI site. Are you sure?",
  attachAnywayYes: "Yes, attach unmasked",
  attachAnywayNo: "No, keep reviewing",
  fileNeedsConfirm: "Attachment requires confirmation.",
  revealOriginals: "Reveal originals",
  hideOriginals: "Hide originals",
  copyUnmasked: "Copy Unmasked",
  copied: "Copied",
  copyFailed: "Copy failed",
  secretsGroup: "Secrets",
};

const FA: Record<MessageKey, string> = {
  extName: "Prompt Aegis",
  enableProtection: "فعال‌سازی محافظت",
  interceptPaste: "رهگیری چسباندن (Paste)",
  interceptFiles: "اسکن فایل‌های متنی پیوست",
  detectors: "آشکارسازها",
  detSecrets: "اسرار و اعتبارنامه‌ها",
  detPii: "اطلاعات شخصی عمومی",
  detIranian: "شناسه‌ها و کارت‌های ایرانی",
  strictEncoded: "حالت سخت‌گیرانه داده‌های کدگذاری‌شده",
  strictEncodedHint: "بلوک‌های بزرگ Base64 که به متن خوانا تبدیل نمی‌شوند نیز ماسک می‌شوند.",
  allowlist: "فهرست مجاز",
  allowlistHint: "مقادیری که هرگز نباید ماسک شوند (هر خط یک مقدار).",
  denylist: "فهرست ممنوع",
  denylistHint: "مقادیری که همیشه باید ماسک شوند (هر خط یک مقدار).",
  sessionMasked: "موارد ماسک‌شده در این نشست",
  clearVault: "پاک‌کردن خزانه نشست",
  privacyNote: "۱۰۰٪ محلی. بدون تله‌متری. بدون دسترسی شبکه از سوی افزونه.",
  language: "زبان",
  langAuto: "خودکار",
  langFa: "فارسی",
  langEn: "English",
  statusOn: "فعال · ChatGPT / Claude / Gemini",
  statusOff: "محافظت خاموش",
  checkingSite: "در حال بررسی سایت…",
  credit: "توسعه‌یافته توسط سعید ضربی · رامونا سپهر (ramonasep.ir)",
  reviewTitle: "داده حساس شناسایی شد",
  reviewTitleFile: "پیوست فایل حساس",
  reviewBlocked: "ارسال مسدود شد",
  reviewBlockedReason: "متن ماسک‌شده در کادر ورودی تأیید نشد.",
  maskAndSend: "ماسک و ارسال",
  edit: "ویرایش",
  sendAnyway: "ارسال بدون ماسک (یک‌بار)",
  cancel: "لغو",
  maskAndAttach: "ماسک و پیوست",
  attachAnyway: "پیوست بدون ماسک",
  dismiss: "بستن",
  sendAnywayConfirm: "متن اصلی بدون ماسک یک‌بار به سایت هوش مصنوعی ارسال می‌شود. مطمئن هستید؟",
  sendAnywayYes: "بله، یک‌بار بدون ماسک ارسال شود",
  sendAnywayNo: "خیر، ادامه بررسی",
  attachAnywayConfirm: "فایل(های) اصلی بدون ماسک به سایت هوش مصنوعی پیوست می‌شوند. مطمئن هستید؟",
  attachAnywayYes: "بله، بدون ماسک پیوست شود",
  attachAnywayNo: "خیر، ادامه بررسی",
  fileNeedsConfirm: "پیوست نیاز به تأیید دارد.",
  revealOriginals: "نمایش مقادیر اصلی",
  hideOriginals: "مخفی‌کردن مقادیر اصلی",
  copyUnmasked: "کپی متن اصلی",
  copied: "کپی شد",
  copyFailed: "کپی ناموفق",
  secretsGroup: "اسرار",
};

const ENTITY_LABELS_EN: Record<EntityType, string> = {
  AWS_ACCESS_KEY: "AWS Access Key",
  GITHUB_TOKEN: "GitHub Token",
  JWT: "JWT",
  PRIVATE_KEY: "Private Key",
  GENERIC_SECRET: "Secret",
  DB_CONNECTION_STRING: "DB Connection",
  ENCODED_DATA: "Encoded data",
  EMAIL: "Email",
  IPV4: "IPv4",
  CREDIT_CARD: "Credit Card",
  IR_NATIONAL_ID: "National ID",
  IR_IBAN: "Sheba (IBAN)",
  IR_BANK_CARD: "Bank Card",
  IR_PHONE: "Phone",
  IR_POSTAL_CODE: "Postal Code",
};

const ENTITY_LABELS_FA: Record<EntityType, string> = {
  AWS_ACCESS_KEY: "کلید AWS",
  GITHUB_TOKEN: "توکن GitHub",
  JWT: "توکن JWT",
  PRIVATE_KEY: "کلید خصوصی",
  GENERIC_SECRET: "رمز/سیکرت",
  DB_CONNECTION_STRING: "رشته اتصال پایگاه‌داده",
  ENCODED_DATA: "داده کدگذاری‌شده",
  EMAIL: "ایمیل",
  IPV4: "آدرس IPv4",
  CREDIT_CARD: "کارت بانکی",
  IR_NATIONAL_ID: "کد ملی",
  IR_IBAN: "شماره شبا",
  IR_BANK_CARD: "شماره کارت",
  IR_PHONE: "شماره تماس",
  IR_POSTAL_CODE: "کد پستی",
};

const TABLES: Record<ResolvedLanguage, Record<MessageKey, string>> = { en: EN, fa: FA };
const ENTITY_TABLES: Record<ResolvedLanguage, Record<EntityType, string>> = {
  en: ENTITY_LABELS_EN,
  fa: ENTITY_LABELS_FA,
};

/** Detect browser UI language without network I/O. */
export function detectBrowserLanguage(): string {
  try {
    if (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage) {
      return chrome.i18n.getUILanguage();
    }
  } catch {
    // ignore
  }
  if (typeof navigator !== "undefined" && navigator.language) return navigator.language;
  return "en";
}

/** Expand `"auto"` using the browser UI language (`fa*` → Persian, else English). */
export function resolveLanguage(preference: LanguagePreference, browserLang = detectBrowserLanguage()): ResolvedLanguage {
  if (preference === "fa" || preference === "en") return preference;
  return browserLang.toLowerCase().startsWith("fa") ? "fa" : "en";
}

export function isRtl(lang: ResolvedLanguage): boolean {
  return lang === "fa";
}

export function t(key: MessageKey, lang: ResolvedLanguage = "en"): string {
  return TABLES[lang][key] ?? EN[key] ?? key;
}

export function entityLabel(type: EntityType, lang: ResolvedLanguage = "en"): string {
  return ENTITY_TABLES[lang][type] ?? type;
}

/** Human-friendly summary, e.g. `2 اسرار, 1 کد ملی` / `2 Secrets, 1 Email`. */
export function summariseDetectionsLocalized(
  detections: readonly { type: EntityType }[],
  lang: ResolvedLanguage = "en",
): string {
  const counts = new Map<string, number>();
  for (const d of detections) {
    const label = isSecretType(d.type) ? t("secretsGroup", lang) : entityLabel(d.type, lang);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, n]) => `${n} ${label}`).join(lang === "fa" ? "، " : ", ");
}

function isSecretType(type: EntityType): boolean {
  return (
    type === "AWS_ACCESS_KEY" ||
    type === "GITHUB_TOKEN" ||
    type === "JWT" ||
    type === "PRIVATE_KEY" ||
    type === "GENERIC_SECRET" ||
    type === "DB_CONNECTION_STRING"
  );
}

/** Persian-friendly local font stack (never loads remote fonts — CSP stays default-src 'none'). */
export const UI_FONT_STACK =
  '"Vazirmatn", "IRANSans", "Tahoma", "Segoe UI", system-ui, sans-serif';
