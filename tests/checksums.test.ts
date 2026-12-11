import { describe, expect, it } from "vitest";
import {
  computeShebaCheckDigits,
  digitsOnly,
  isValidIranianNationalId,
  isValidLuhn,
  isValidSheba,
  normalizeDigits,
} from "../src/core/checksums";
import { toArabicIndicDigits, toPersianDigits } from "./helpers";

describe("normalizeDigits", () => {
  it("maps Persian and Arabic-Indic digits to ASCII without changing length", () => {
    expect(normalizeDigits("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
    expect(normalizeDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
    expect(normalizeDigits("کد ۱۲")).toBe("کد 12");
    expect(normalizeDigits("abc")).toHaveLength(3);
  });

  it("digitsOnly strips separators", () => {
    expect(digitsOnly("۴۱۱۱ ۱۱۱۱-1111 1111")).toBe("4111111111111111");
  });
});

describe("isValidLuhn", () => {
  it.each(["4111111111111111", "4242424242424242", "5555555555554444", "378282246310005", "6037991899971018"])(
    "accepts valid number %s",
    (n) => expect(isValidLuhn(n)).toBe(true),
  );

  it.each(["4111111111111112", "6037991899971019", "1234567812345678"])("rejects invalid number %s", (n) =>
    expect(isValidLuhn(n)).toBe(false),
  );

  it("rejects non-digit and out-of-range lengths", () => {
    expect(isValidLuhn("4111 1111 1111 1111")).toBe(false);
    expect(isValidLuhn("4111")).toBe(false);
    expect(isValidLuhn("")).toBe(false);
  });
});

describe("isValidIranianNationalId", () => {
  it.each(["0013542419", "0499370899", "1234567891"])("accepts valid code %s", (id) =>
    expect(isValidIranianNationalId(id)).toBe(true),
  );

  it("rejects a wrong check digit", () => {
    expect(isValidIranianNationalId("0013542418")).toBe(false);
    expect(isValidIranianNationalId("0499370890")).toBe(false);
    expect(isValidIranianNationalId("1234567890")).toBe(false);
  });

  it("rejects repeated-digit codes even though some satisfy the checksum", () => {
    for (let d = 0; d <= 9; d++) expect(isValidIranianNationalId(String(d).repeat(10))).toBe(false);
  });

  it("rejects wrong lengths and non-digits", () => {
    expect(isValidIranianNationalId("001354241")).toBe(false);
    expect(isValidIranianNationalId("00135424199")).toBe(false);
    expect(isValidIranianNationalId("00135424a9")).toBe(false);
  });

  it("only validates ASCII input; callers normalise first", () => {
    expect(isValidIranianNationalId(toPersianDigits("0013542419"))).toBe(false);
    expect(isValidIranianNationalId(normalizeDigits(toPersianDigits("0013542419")))).toBe(true);
    expect(isValidIranianNationalId(normalizeDigits(toArabicIndicDigits("0013542419")))).toBe(true);
  });
});

describe("isValidSheba (ISO 7064 mod 97-10)", () => {
  it("accepts a well-known valid Sheba", () => {
    expect(isValidSheba("IR062960000000100324200001")).toBe(true);
  });

  it("accepts generated Shebas with computed check digits", () => {
    for (const bban of ["0170000000123456789012", "0120000000000123456789", "0550000000000000000001"]) {
      expect(isValidSheba(`IR${computeShebaCheckDigits(bban)}${bban}`)).toBe(true);
    }
  });

  it("rejects a wrong check digit, wrong length, wrong country and lower case", () => {
    expect(isValidSheba("IR072960000000100324200001")).toBe(false);
    expect(isValidSheba("IR06296000000010032420000")).toBe(false);
    expect(isValidSheba("IR0629600000001003242000011")).toBe(false);
    expect(isValidSheba("DE062960000000100324200001")).toBe(false);
    expect(isValidSheba("ir062960000000100324200001")).toBe(false);
  });

  it("detects every single-digit corruption", () => {
    const valid = "IR062960000000100324200001";
    for (let i = 4; i < valid.length; i++) {
      const changed = String((Number(valid[i]) + 1) % 10);
      expect(isValidSheba(valid.slice(0, i) + changed + valid.slice(i + 1))).toBe(false);
    }
  });

  it("computeShebaCheckDigits validates its input", () => {
    expect(() => computeShebaCheckDigits("123")).toThrow();
    expect(computeShebaCheckDigits("0000600000100324200001".slice(0, 22))).toBe("25");
  });
});
