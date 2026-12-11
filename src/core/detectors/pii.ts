import { ANY_DIGIT, digitsOnly, isRepeatedChar, isValidLuhn, isValidIranianNationalId, isValidSheba, normalizeDigits } from "../checksums";
import type { Detector } from "../types";
import { regexDetector } from "./util";

export const PII_PRIORITY = {
  IR_IBAN: 60,
  IR_BANK_CARD: 58,
  CREDIT_CARD: 55,
  IR_NATIONAL_ID: 50,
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
  // `IR` + 24 digits, optionally written in blocks separated by spaces or hyphens.
  pattern: new RegExp(`(?<![A-Za-z0-9])IR(?:[ -]?${ANY_DIGIT}){24}${NOT_DIGIT_AFTER}`, "i"),
  validate: (value) => isValidSheba(normalizeDigits(value).replace(/[ -]/g, "").toUpperCase()),
});

export const piiDetectors: Detector[] = [
  iranianShebaDetector,
  iranianBankCardDetector,
  creditCardDetector,
  iranianNationalIdDetector,
  emailDetector,
  ipv4Detector,
];
