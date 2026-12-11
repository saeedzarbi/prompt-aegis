import { describe, expect, it } from "vitest";
import { createMasker, formatPlaceholder, mask, resolveOverlaps, unmask } from "../src/core/masker";
import type { Detection } from "../src/core/types";
import { fixtures, toPersianDigits } from "./helpers";

const det = (start: number, end: number, priority: number, type: Detection["type"] = "EMAIL"): Detection => ({
  type,
  start,
  end,
  value: "x".repeat(end - start),
  detectorId: "test",
  priority,
});

describe("mask", () => {
  it("replaces sensitive spans with typed placeholders and leaves the rest untouched", () => {
    const text = "Contact alice@example.com from 10.0.0.1 please.";
    const result = mask(text);
    expect(result.maskedText).toBe("Contact [EMAIL_1] from [IPV4_1] please.");
    expect(result.mapping).toEqual({ "[EMAIL_1]": "alice@example.com", "[IPV4_1]": "10.0.0.1" });
    expect(result.detections.map((d) => d.type)).toEqual(["EMAIL", "IPV4"]);
  });

  it("returns the input unchanged when nothing is found", () => {
    const result = mask("Just a normal sentence about TypeScript.");
    expect(result.maskedText).toBe("Just a normal sentence about TypeScript.");
    expect(result.detections).toEqual([]);
    expect(result.mapping).toEqual({});
  });

  it("is deterministic within a session: equal values share one placeholder", () => {
    const masker = createMasker();
    const first = masker.mask("a@x.io then b@x.io then a@x.io");
    expect(first.maskedText).toBe("[EMAIL_1] then [EMAIL_2] then [EMAIL_1]");
    const second = masker.mask("again b@x.io and c@x.io");
    expect(second.maskedText).toBe("again [EMAIL_2] and [EMAIL_3]");
    expect(Object.keys(second.mapping)).toEqual(["[EMAIL_1]", "[EMAIL_2]", "[EMAIL_3]"]);
  });

  it("is independent between sessions", () => {
    expect(mask("b@x.io").maskedText).toBe("[EMAIL_1]");
    expect(mask("c@x.io").maskedText).toBe("[EMAIL_1]");
  });

  it("detection offsets refer to the original text", () => {
    const text = "x a@b.co y";
    const [d] = mask(text).detections;
    expect(text.slice(d!.start, d!.end)).toBe(d!.value);
    expect(d!.value).toBe("a@b.co");
  });

  it("masks every secret family and mixed content in one pass", () => {
    const text = [
      `aws=${fixtures.awsKey()}`,
      `gh: ${fixtures.githubPat()}`,
      `jwt ${fixtures.jwt()}`,
      "DB postgres://u:pw@db:5432/app",
      "mail me@corp.io",
    ].join("\n");
    const { maskedText, mapping } = mask(text);
    expect(maskedText).not.toContain(fixtures.awsKey());
    expect(maskedText).not.toContain(fixtures.githubPat());
    expect(maskedText).not.toContain(fixtures.jwt());
    expect(maskedText).not.toContain("pw@db");
    expect(maskedText).not.toContain("me@corp.io");
    expect(Object.keys(mapping).sort()).toEqual(
      ["[AWS_ACCESS_KEY_1]", "[DB_CONNECTION_STRING_1]", "[EMAIL_1]", "[GITHUB_TOKEN_1]", "[JWT_1]"].sort(),
    );
  });

  it("masks Iranian identifiers written with Persian digits", () => {
    const text = `کد ملی ${toPersianDigits("0013542419")} و شبا IR062960000000100324200001`;
    const { maskedText, mapping } = mask(text);
    expect(maskedText).toBe("کد ملی [IR_NATIONAL_ID_1] و شبا [IR_IBAN_1]");
    expect(mapping["[IR_NATIONAL_ID_1]"]).toBe(toPersianDigits("0013542419"));
  });
});

describe("overlap resolution", () => {
  it("prefers the higher-priority detection", () => {
    expect(resolveOverlaps([det(0, 10, 40), det(2, 6, 90)]).map((d) => d.priority)).toEqual([90]);
  });

  it("prefers the longer span when priorities tie", () => {
    const out = resolveOverlaps([det(0, 4, 50), det(0, 12, 50), det(8, 14, 50)]);
    expect(out.map((d) => [d.start, d.end])).toEqual([[0, 12]]);
  });

  it("keeps non-overlapping detections and sorts them by position", () => {
    const out = resolveOverlaps([det(20, 25, 10), det(0, 5, 10), det(10, 15, 10)]);
    expect(out.map((d) => d.start)).toEqual([0, 10, 20]);
  });

  it("treats touching spans as non-overlapping", () => {
    expect(resolveOverlaps([det(0, 5, 10), det(5, 9, 10)])).toHaveLength(2);
  });

  it("labels a JWT inside a token assignment as JWT, not generic secret", () => {
    const { detections, maskedText } = mask(`access_token = "${fixtures.jwt()}"`);
    expect(detections.map((d) => d.type)).toEqual(["JWT"]);
    expect(maskedText).toBe('access_token = "[JWT_1]"');
  });

  it("labels a user:password@host URI as a connection string, not an email/IP", () => {
    const { detections } = mask("postgres://admin:pw@10.1.2.3:5432/app");
    expect(detections.map((d) => d.type)).toEqual(["DB_CONNECTION_STRING"]);
  });

  it("labels a Sheba as IR_IBAN rather than a card or national ID", () => {
    const { detections } = mask("IR062960000000100324200001");
    expect(detections.map((d) => d.type)).toEqual(["IR_IBAN"]);
  });

  it("labels an Iranian-BIN card as IR_BANK_CARD and a Visa as CREDIT_CARD", () => {
    expect(mask("6037991899971018").detections.map((d) => d.type)).toEqual(["IR_BANK_CARD"]);
    expect(mask("4111111111111111").detections.map((d) => d.type)).toEqual(["CREDIT_CARD"]);
  });

  it("is idempotent: masking masked text finds nothing new", () => {
    const once = mask("mail a@b.co key=" + fixtures.awsKey());
    expect(mask(once.maskedText).detections).toEqual([]);
  });
});

describe("unmask", () => {
  const original = `Mail alice@example.com, server 10.0.0.1, card 4111111111111111.`;

  it("round-trips exactly", () => {
    const masker = createMasker();
    const { maskedText, mapping } = masker.mask(original);
    expect(unmask(maskedText, mapping)).toBe(original);
    expect(masker.unmask(maskedText)).toBe(original);
  });

  it("round-trips every detector family including multi-line PEM blocks", () => {
    const text = [
      fixtures.pem(),
      fixtures.githubFineGrained(),
      "db: mysql://root:root@127.0.0.1:3306/shop",
      `ملی ${toPersianDigits("0499370899")}`,
    ].join("\n");
    const { maskedText, mapping } = mask(text);
    expect(maskedText).not.toBe(text);
    expect(unmask(maskedText, mapping)).toBe(text);
  });

  it.each([
    ["lower case", "[email_1]"],
    ["extra inner whitespace", "[ EMAIL_1 ]"],
    ["hyphen instead of underscore", "[EMAIL-1]"],
    ["space instead of underscore", "[Email 1]"],
    ["markdown-escaped underscore", "[EMAIL\\_1]"],
    ["round brackets", "(EMAIL_1)"],
    ["angle brackets", "<EMAIL_1>"],
    ["curly braces", "{EMAIL_1}"],
    ["double brackets", "[[EMAIL_1]]"],
    ["fullwidth lenticular brackets", "【EMAIL_1】"],
  ])("restores placeholders with %s", (_label, variant) => {
    const mapping = { "[EMAIL_1]": "alice@example.com" };
    expect(unmask(`Reply to ${variant} now`, mapping)).toBe("Reply to alice@example.com now");
  });

  it("leaves unknown placeholders and ordinary bracketed text alone", () => {
    const mapping = { "[EMAIL_1]": "a@b.co" };
    expect(unmask("[EMAIL_2] [note] [1] (see above) [IPV4_1]", mapping)).toBe("[EMAIL_2] [note] [1] (see above) [IPV4_1]");
  });

  it("distinguishes numbered placeholders of the same type", () => {
    const mapping = { "[EMAIL_1]": "one@x.io", "[EMAIL_10]": "ten@x.io" };
    expect(unmask("[EMAIL_1] and [EMAIL_10]", mapping)).toBe("one@x.io and ten@x.io");
  });

  it("does not interpret `$` sequences in the restored value", () => {
    const mapping = { "[GENERIC_SECRET_1]": "pa$&ss$1word" };
    expect(unmask("p=[GENERIC_SECRET_1]", mapping)).toBe("p=pa$&ss$1word");
  });

  it("does not re-expand placeholders contained in restored values", () => {
    const mapping = { "[EMAIL_1]": "[EMAIL_2]", "[EMAIL_2]": "boom" };
    expect(unmask("[EMAIL_1]", mapping)).toBe("[EMAIL_2]");
  });

  it("returns the text unchanged for an empty mapping", () => {
    expect(unmask("[EMAIL_1]", {})).toBe("[EMAIL_1]");
  });

  it("works across calls in one session after reset()", () => {
    const masker = createMasker();
    const a = masker.mask("a@x.io");
    expect(masker.unmask(a.maskedText)).toBe("a@x.io");
    masker.reset();
    expect(masker.size).toBe(0);
    expect(masker.unmask(a.maskedText)).toBe(a.maskedText);
    expect(masker.mask("z@x.io").maskedText).toBe("[EMAIL_1]");
  });
});

describe("formatPlaceholder", () => {
  it("uses the [TYPE_N] format", () => {
    expect(formatPlaceholder("IR_NATIONAL_ID", 3)).toBe("[IR_NATIONAL_ID_3]");
  });
});
