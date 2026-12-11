/**
 * Checksum primitives used to cut false positives. All functions accept ASCII
 * digits only; callers normalise Persian/Arabic-Indic digits first.
 */

const DIGIT_CLASS = "0-9\\u06F0-\\u06F9\\u0660-\\u0669";

/** Regex source fragment matching one ASCII, Persian (۰-۹) or Arabic-Indic (٠-٩) digit. */
export const ANY_DIGIT = `[${DIGIT_CLASS}]`;

/**
 * Index-preserving digit normalisation: maps Persian digits (`۰-۹`, U+06F0–U+06F9)
 * and Arabic-Indic digits (`٠-٩`, U+0660–U+0669) to ASCII `0-9` with a strict 1:1
 * character mapping. Length and every non-digit code unit stay unchanged, so
 * detector offsets into the original text remain valid after validation on the
 * normalised form (National ID, IBAN mod-97, Luhn, phone, postal code, …).
 */
export function normalizeDigits(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x06f0 && code <= 0x06f9) out += String.fromCharCode(code - 0x06f0 + 48);
    else if (code >= 0x0660 && code <= 0x0669) out += String.fromCharCode(code - 0x0660 + 48);
    else out += input.charAt(i);
  }
  return out;
}

/** Map a single code unit if it is a Persian/Arabic-Indic digit; otherwise return it unchanged. */
export function normalizeDigitChar(ch: string): string {
  if (ch.length === 0) return ch;
  const code = ch.charCodeAt(0);
  if (code >= 0x06f0 && code <= 0x06f9) return String.fromCharCode(code - 0x06f0 + 48);
  if (code >= 0x0660 && code <= 0x0669) return String.fromCharCode(code - 0x0660 + 48);
  return ch;
}

/** Strip everything that is not an ASCII digit (after digit normalisation). */
export function digitsOnly(input: string): string {
  return normalizeDigits(input).replace(/\D/g, "");
}

/** True if the string is non-empty and every character is the same. */
export function isRepeatedChar(input: string): boolean {
  return input.length > 0 && input.split("").every((c) => c === input[0]);
}

/** Luhn (mod 10) check used by payment card numbers. */
export function isValidLuhn(digits: string): boolean {
  if (!/^\d{12,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

/**
 * Iranian national ID (کد ملی): 10 digits, the last is a mod-11 check digit.
 * sum = Σ d[i] * (10 - i) for i in 0..8; r = sum mod 11;
 * valid iff (r < 2 and check == r) or (r >= 2 and check == 11 - r).
 * Codes made of one repeated digit (0000000000 … 9999999999) are rejected.
 */
export function isValidIranianNationalId(digits: string): boolean {
  if (!/^\d{10}$/.test(digits) || isRepeatedChar(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (digits.charCodeAt(i) - 48) * (10 - i);
  const r = sum % 11;
  const check = digits.charCodeAt(9) - 48;
  return r < 2 ? check === r : check === 11 - r;
}

/** Compute `n mod 97` over an arbitrarily long digit string without BigInt. */
function mod97(digits: string): number {
  let remainder = 0;
  for (let i = 0; i < digits.length; i++) {
    remainder = (remainder * 10 + (digits.charCodeAt(i) - 48)) % 97;
  }
  return remainder;
}

/**
 * Iranian IBAN (شبا): `IR` + 2 check digits + 22 digits (26 characters), ISO 13616 /
 * ISO 7064 MOD 97-10. Move the first four characters to the end, map letters to
 * numbers (I=18, R=27) and require the result mod 97 to equal 1.
 * Input must be upper-case, ASCII, without separators.
 */
export function isValidSheba(iban: string): boolean {
  if (!/^IR\d{24}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + "1827" + iban.slice(2, 4);
  return mod97(rearranged) === 1;
}

/** Build the two check digits for a 22-digit Iranian BBAN. Useful for tests and fixtures. */
export function computeShebaCheckDigits(bban22: string): string {
  if (!/^\d{22}$/.test(bban22)) throw new Error("BBAN must be exactly 22 digits");
  const check = 98 - mod97(bban22 + "1827" + "00");
  return String(check).padStart(2, "0");
}
