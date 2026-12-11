import { ANY_DIGIT, digitsOnly, isRepeatedChar, isValidLuhn, isValidIranianNationalId, isValidSheba, normalizeDigits } from "../checksums";
import type { Detection, Detector } from "../types";
import { regexDetector } from "./util";

export const PII_PRIORITY = {
  IR_IBAN: 60,
  IR_BANK_CARD: 58,
  CREDIT_CARD: 55,
  IR_NATIONAL_ID: 50,
  IR_PHONE: 48,
  IR_POSTAL_CODE: 46,
  EMAIL: 45,
  IPV4: 40,
} as const;

const NOT_DIGIT_BEFORE = `(?<!${ANY_DIGIT})`;
const NOT_DIGIT_AFTER = `(?!${ANY_DIGIT})`;

export const emailDetector = regexDetector({
  id: "pii.email",
  type: "EMAIL",
  priority: PII_PRIORITY.EMAIL,
  pattern: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-])/,
});

const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
export const ipv4Detector = regexDetector({
  id: "pii.ipv4",
  type: "IPV4",
  priority: PII_PRIORITY.IPV4,
  // Rejects out-of-range octets and longer dotted sequences such as version strings `1.2.3.4.5`.
  pattern: new RegExp(`(?<![\\d.])${OCTET}(?:\\.${OCTET}){3}(?!\\d|\\.\\d)`),
});

/** 16-digit groups (`4444 4444 4444 4444`), 15-digit Amex groups, or a contiguous 13–19 digit run. */
const CARD_PATTERN = new RegExp(
  `${NOT_DIGIT_BEFORE}(?:` +
    `${ANY_DIGIT}{4}([ -]?)${ANY_DIGIT}{4}\\1${ANY_DIGIT}{4}\\1${ANY_DIGIT}{4}` + // 16 digits, grouped
    `|${ANY_DIGIT}{4}([ -]?)${ANY_DIGIT}{6}\\2${ANY_DIGIT}{5}` + // 15 digits, Amex-style
    `|${ANY_DIGIT}{13,19}` + // contiguous
    `)${NOT_DIGIT_AFTER}`,
);

function isValidCardNumber(raw: string): boolean {
  const digits = digitsOnly(raw);
  return digits.length >= 13 && digits.length <= 19 && !isRepeatedChar(digits) && isValidLuhn(digits);
}

/**
 * Iranian issuer identification numbers (first 6 digits) of common domestic cards. A 16-digit
 * Luhn-valid number with one of these prefixes is reported as `IR_BANK_CARD`; any other
 * Luhn-valid number is reported as the generic `CREDIT_CARD`.
 */
export const IRANIAN_BINS: ReadonlySet<string> = new Set([
  "603799", // Melli
  "589210", // Sepah
  "627648", // Tose'e Saderat
  "627961", // Sanat va Madan
  "603770", // Keshavarzi
  "628023", // Maskan
  "627760", // Post Bank
  "502908", // Tose'e Ta'avon
  "627412", // Eghtesad Novin
  "622106", // Parsian
  "502229", // Pasargad
  "639347", // Pasargad
  "639607", // Sarmayeh
  "627488", // Karafarin
  "621986", // Saman
  "639346", // Sina
  "639599", // Ghavamin
  "636214", // Ayandeh
  "502806", // Shahr
  "504706", // Shahr
  "502938", // Dey
  "603769", // Saderat
  "610433", // Mellat
  "991975", // Mellat
  "585983", // Tejarat
  "627353", // Tejarat
  "589463", // Refah
  "628157", // Etebari Tose'e
  "505416", // Gardeshgari
  "636795", // Markazi
  "507677", // Noor
  "606373", // Mehr Iran
  "504172", // Resalat
  "505785", // Iran Zamin
  "606256", // Melal
  "639370", // Mehr Eghtesad
]);

export const creditCardDetector = regexDetector({
  id: "pii.credit-card",
  type: "CREDIT_CARD",
  priority: PII_PRIORITY.CREDIT_CARD,
  pattern: CARD_PATTERN,
  validate: (value) => isValidCardNumber(value),
});

export const iranianBankCardDetector = regexDetector({
  id: "pii.ir-bank-card",
  type: "IR_BANK_CARD",
  priority: PII_PRIORITY.IR_BANK_CARD,
  pattern: CARD_PATTERN,
  validate: (value) => {
    const digits = digitsOnly(value);
    return digits.length === 16 && isValidCardNumber(value) && IRANIAN_BINS.has(digits.slice(0, 6));
  },
});

export const iranianNationalIdDetector = regexDetector({
  id: "pii.ir-national-id",
  type: "IR_NATIONAL_ID",
  priority: PII_PRIORITY.IR_NATIONAL_ID,
  pattern: new RegExp(`${NOT_DIGIT_BEFORE}${ANY_DIGIT}{10}${NOT_DIGIT_AFTER}`),
  validate: (value) => isValidIranianNationalId(normalizeDigits(value)),
});

export const iranianShebaDetector = regexDetector({
  id: "pii.ir-iban",
  type: "IR_IBAN",
  priority: PII_PRIORITY.IR_IBAN,
  // `IR` + 24 digits, optionally written in blocks separated by spaces or hyphens (ASCII or Persian digits).
  pattern: new RegExp(`(?<![A-Za-z0-9])IR(?:[ -]?${ANY_DIGIT}){24}${NOT_DIGIT_AFTER}`, "i"),
  validate: (value) => isValidSheba(normalizeDigits(value).replace(/[ -]/g, "").toUpperCase()),
});

/**
 * Iranian mobile (`09…`, `+989…`, `00989…`) and major landline formats with area code
 * (`021-xxxxxxxx`, `031-xxxxxxxx`, …). Separators (space / dash) are allowed; masking keeps
 * the exact original slice so Persian/Arabic digits are preserved.
 *
 * Fixed ASCII digits are expanded to also match Persian (U+06F0–U+06F9) and Arabic-Indic
 * (U+0660–U+0669) forms so `۰۹۱۲…` is detected with the same offsets as `0912…`.
 */
function digitClass(asciiDigit: string): string {
  const n = Number(asciiDigit);
  return `[${asciiDigit}\\u${(0x06f0 + n).toString(16).toUpperCase().padStart(4, "0")}\\u${(0x0660 + n).toString(16).toUpperCase().padStart(4, "0")}]`;
}

const D0 = digitClass("0");
const D9 = digitClass("9");
const D8 = digitClass("8");
const COUNTRY_98 = `(?:98|${D9}${D8})`;

const IR_MOBILE_PATTERN =
  `(?:` +
  `\\+${COUNTRY_98}[ -]?${D9}(?:[ -]?${ANY_DIGIT}){9}` +
  `|00${COUNTRY_98}[ -]?${D9}(?:[ -]?${ANY_DIGIT}){9}` +
  `|${D0}${D9}(?:[ -]?${ANY_DIGIT}){9}` +
  `)`;

/** Common 2-digit landline area codes as ASCII|Persian|Arabic-Indic pairs. */
const IR_AREA_CODES = [
  "21",
  "25",
  "26",
  "28",
  "31",
  "34",
  "35",
  "38",
  "41",
  "44",
  "45",
  "51",
  "54",
  "56",
  "61",
  "66",
  "71",
  "74",
  "76",
  "77",
  "81",
  "83",
  "84",
  "86",
  "87",
  "11",
  "13",
  "17",
  "23",
  "24",
];

const IR_AREA = `(?:${IR_AREA_CODES.map((code) => digitClass(code[0]!) + digitClass(code[1]!)).join("|")})`;

const IR_LANDLINE_PATTERN = `${D0}${IR_AREA}(?:[ -]?${ANY_DIGIT}){7,8}`;

const IR_PHONE_PATTERN = new RegExp(
  `${NOT_DIGIT_BEFORE}(?:${IR_MOBILE_PATTERN}|${IR_LANDLINE_PATTERN})${NOT_DIGIT_AFTER}`,
);

function isValidIranianPhone(raw: string): boolean {
  const digits = digitsOnly(raw);
  // Mobile: 09xxxxxxxxx (11), +989… / 989… (12), 00989… (14)
  if (/^09\d{9}$/.test(digits)) return true;
  if (/^989\d{9}$/.test(digits)) return true;
  if (/^00989\d{9}$/.test(digits)) return true;
  // Landline: 0 + 2-digit area + 7–8 subscriber → 10–11 digits total
  if (
    /^0(?:21|25|26|28|31|34|35|38|41|44|45|51|54|56|61|66|71|74|76|77|81|83|84|86|87|11|13|17|23|24)\d{7,8}$/.test(
      digits,
    )
  ) {
    return true;
  }
  return false;
}

export const iranianPhoneDetector = regexDetector({
  id: "pii.ir-phone",
  type: "IR_PHONE",
  priority: PII_PRIORITY.IR_PHONE,
  pattern: IR_PHONE_PATTERN,
  validate: (value) => isValidIranianPhone(value),
});

/** Keywords that gate Iranian postal-code detection (Persian + English). */
const POSTAL_CONTEXT =
  /(?:کد\s*پستی|کدپستی|پستی|postal\s*code|zip(?:\s*code)?)/i;

/**
 * 10-digit Iranian postal codes (`1234567890` or `12345-67890`), only when a nearby
 * postal keyword appears in the surrounding ~40 characters (cuts false positives on
 * bare 10-digit runs such as national IDs already handled by their own detector).
 */
export const iranianPostalCodeDetector: Detector = {
  id: "pii.ir-postal-code",
  entityTypes: ["IR_POSTAL_CODE"],
  detect(text: string): Detection[] {
    const pattern = new RegExp(
      `${NOT_DIGIT_BEFORE}${ANY_DIGIT}{5}[ -]?${ANY_DIGIT}{5}${NOT_DIGIT_AFTER}`,
      "gd",
    );
    const found: Detection[] = [];
    for (const match of text.matchAll(pattern)) {
      const span = match.indices?.[0];
      if (!span) continue;
      const start = span[0];
      const end = span[1];
      const value = text.slice(start, end);
      const digits = digitsOnly(value);
      if (digits.length !== 10 || isRepeatedChar(digits)) continue;
      // National-ID-shaped runs are left to the national-ID detector (higher priority + checksum).
      if (isValidIranianNationalId(digits)) continue;
      const windowStart = Math.max(0, start - 40);
      const windowEnd = Math.min(text.length, end + 40);
      const window = text.slice(windowStart, windowEnd);
      if (!POSTAL_CONTEXT.test(window)) continue;
      found.push({
        type: "IR_POSTAL_CODE",
        start,
        end,
        value,
        detectorId: "pii.ir-postal-code",
        priority: PII_PRIORITY.IR_POSTAL_CODE,
      });
    }
    return found;
  },
};

export const piiDetectors: Detector[] = [
  iranianShebaDetector,
  iranianBankCardDetector,
  creditCardDetector,
  iranianNationalIdDetector,
  iranianPhoneDetector,
  iranianPostalCodeDetector,
  emailDetector,
  ipv4Detector,
];
