import { describe, expect, it } from "vitest";
import {
  awsAccessKeyDetector,
  creditCardDetector,
  dbConnectionStringDetector,
  emailDetector,
  genericSecretDetector,
  githubTokenDetector,
  ipv4Detector,
  iranianBankCardDetector,
  iranianNationalIdDetector,
  iranianPhoneDetector,
  iranianPostalCodeDetector,
  iranianShebaDetector,
  jwtDetector,
  privateKeyDetector,
} from "../src/core/detectors";
import type { Detector } from "../src/core/types";
import { fixtures, toArabicIndicDigits, toPersianDigits, withLuhn } from "./helpers";

const values = (d: Detector, text: string) => d.detect(text).map((x) => x.value);

describe("secret detectors", () => {
  describe("AWS access keys", () => {
    it("detects AKIA and ASIA keys", () => {
      expect(values(awsAccessKeyDetector, `key=${fixtures.awsKey()}`)).toEqual([fixtures.awsKey()]);
      const asia = "ASIA" + "ABCDEFGHIJKLMNOP";
      expect(values(awsAccessKeyDetector, `export AWS_ACCESS_KEY_ID=${asia}`)).toEqual([asia]);
    });

    it("ignores wrong prefixes, wrong lengths and embedded matches", () => {
      expect(values(awsAccessKeyDetector, "AKIA1234")).toEqual([]);
      expect(values(awsAccessKeyDetector, "BKIA" + "IOSFODNN7EXAMPLE")).toEqual([]);
      expect(values(awsAccessKeyDetector, "xAKIA" + "IOSFODNN7EXAMPLE")).toEqual([]);
      expect(values(awsAccessKeyDetector, fixtures.awsKey() + "Z")).toEqual([]);
    });
  });

  describe("GitHub tokens", () => {
    it("detects classic and fine-grained tokens", () => {
      expect(values(githubTokenDetector, `token ${fixtures.githubPat()} end`)).toEqual([fixtures.githubPat()]);
      expect(values(githubTokenDetector, fixtures.githubFineGrained())).toEqual([fixtures.githubFineGrained()]);
      const oauth = "gho_" + "Z".repeat(36);
      expect(values(githubTokenDetector, oauth)).toEqual([oauth]);
    });

    it("ignores short or malformed tokens", () => {
      expect(values(githubTokenDetector, "ghp_short")).toEqual([]);
      expect(values(githubTokenDetector, "ghx_" + "a".repeat(36))).toEqual([]);
    });
  });

  describe("JWT", () => {
    it("detects a three-part token", () => {
      expect(values(jwtDetector, `Authorization header: ${fixtures.jwt()}.`)).toEqual([fixtures.jwt() + ""]);
    });

    it("ignores dotted strings that are not JWTs", () => {
      expect(values(jwtDetector, "a.b.c")).toEqual([]);
      expect(values(jwtDetector, "eyJhbGciOiJIUzI1NiJ9 only-one-part")).toEqual([]);
    });
  });

  describe("PEM private keys", () => {
    it("masks the entire block when complete", () => {
      const text = `before\n${fixtures.pem()}\nafter`;
      expect(values(privateKeyDetector, text)).toEqual([fixtures.pem()]);
    });

    it("masks at least the header when the block is truncated", () => {
      const header = "-----BEGIN OPENSSH " + "PRIVATE KEY-----";
      expect(values(privateKeyDetector, `${header}\nb3BlbnNzaC1rZXk`)).toEqual([header]);
    });

    it("ignores public keys and certificates", () => {
      expect(values(privateKeyDetector, "-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----")).toEqual([]);
      expect(values(privateKeyDetector, "-----BEGIN CERTIFICATE-----")).toEqual([]);
    });
  });

  describe("generic key/token assignments", () => {
    it("masks only the value, keeping the key name", () => {
      const text = 'const api_key = "sk_live_51Habc123def456";';
      const [d] = genericSecretDetector.detect(text);
      expect(d?.value).toBe("sk_live_51Habc123def456");
      expect(text.slice(0, d!.start)).toBe('const api_key = "');
    });

    it.each([
      ["API_KEY=abcd1234efgh5678", "abcd1234efgh5678"],
      ['"client_secret": "s3cr3t-value-123"', "s3cr3t-value-123"],
      ["password: 'hunter2hunter2'", "hunter2hunter2"],
      ["ACCESS_TOKEN = x7Yz9Q2w8E", "x7Yz9Q2w8E"],
      ["Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123", "abcdefghijklmnopqrstuvwxyz0123"],
    ])("detects %s", (text, expected) => {
      expect(values(genericSecretDetector, text)).toEqual([expected]);
    });

    it.each([
      "api_key = process.env.API_KEY",
      "token = getToken(request)",
      "const token = currentToken;",
      'api_key = "your_api_key_here"',
      "API_KEY=${API_KEY}",
      'secret = "<secret>"',
      'password = "xxxxxxxxxx"',
      'token = "short"',
      "tokenizer = BertTokenizer",
    ])("does not flag benign or placeholder assignment: %s", (text) => {
      expect(values(genericSecretDetector, text)).toEqual([]);
    });

    it("does not re-mask an existing placeholder", () => {
      expect(values(genericSecretDetector, 'api_key = "[GENERIC_SECRET_1]"')).toEqual([]);
    });

    it("detects Persian secret labels", () => {
      expect(values(genericSecretDetector, "رمز عبور: hunter2secret99")).toEqual(["hunter2secret99"]);
      expect(values(genericSecretDetector, "توکن = abcd1234efgh5678")).toEqual(["abcd1234efgh5678"]);
      expect(values(genericSecretDetector, 'کلید API: "sk_live_persian_test_99"')).toEqual(["sk_live_persian_test_99"]);
      expect(values(genericSecretDetector, "گذرواژه myPassw0rd!x")).toEqual(["myPassw0rd!x"]);
      expect(values(genericSecretDetector, "سیکرت: corp-token-7788")).toEqual(["corp-token-7788"]);
      expect(values(genericSecretDetector, "کد پرسنلی: EMP-99887766")).toEqual(["EMP-99887766"]);
    });

    it("does not flag normal Persian prose as secrets", () => {
      expect(values(genericSecretDetector, "این رمز عبور قوی است")).toEqual([]);
      expect(values(genericSecretDetector, "توکن در این جمله معنی دیگری دارد")).toEqual([]);
      expect(values(genericSecretDetector, "لطفاً رمز خود را فراموش نکنید")).toEqual([]);
    });
  });

  describe("database connection strings", () => {
    it.each([
      "postgres://admin:p4ss@db.internal:5432/app",
      "postgresql://user:pw@localhost/db?sslmode=require",
      "mongodb+srv://u:p@cluster0.abc.mongodb.net/test",
      "mysql://root:root@127.0.0.1:3306/shop",
      "redis://:secret@cache:6379/0",
    ])("detects %s", (uri) => {
      expect(values(dbConnectionStringDetector, `DATABASE_URL=${uri}`)).toEqual([uri]);
    });

    it("excludes trailing sentence punctuation", () => {
      expect(values(dbConnectionStringDetector, "Connect to postgres://u:p@h/db.")).toEqual(["postgres://u:p@h/db"]);
    });

    it("ignores http URLs", () => {
      expect(values(dbConnectionStringDetector, "https://example.com/path")).toEqual([]);
    });
  });
});

describe("PII detectors", () => {
  describe("email", () => {
    it("detects typical addresses", () => {
      expect(values(emailDetector, "Mail alice.smith+test@sub.example.co.uk, or bob@example.com.")).toEqual([
        "alice.smith+test@sub.example.co.uk",
        "bob@example.com",
      ]);
    });

    it("ignores things that merely contain an @", () => {
      expect(values(emailDetector, "@mention user@ nodomain@localhost")).toEqual([]);
    });
  });

  describe("IPv4", () => {
    it("detects valid addresses", () => {
      expect(values(ipv4Detector, "ssh 10.0.0.1 and 192.168.1.254, 8.8.8.8")).toEqual(["10.0.0.1", "192.168.1.254", "8.8.8.8"]);
    });

    it("rejects out-of-range octets and version strings", () => {
      expect(values(ipv4Detector, "999.1.1.1 256.256.256.256 1.2.3.4.5 v1.2.3")).toEqual([]);
    });
  });

  describe("credit cards (Luhn)", () => {
    it("detects contiguous, spaced and hyphenated valid numbers", () => {
      expect(values(creditCardDetector, "4111111111111111")).toEqual(["4111111111111111"]);
      expect(values(creditCardDetector, "card 4242 4242 4242 4242 exp")).toEqual(["4242 4242 4242 4242"]);
      expect(values(creditCardDetector, "5555-5555-5555-4444")).toEqual(["5555-5555-5555-4444"]);
      expect(values(creditCardDetector, "3782 822463 10005")).toEqual(["3782 822463 10005"]);
    });

    it("rejects numbers that fail Luhn", () => {
      expect(values(creditCardDetector, "4111111111111112")).toEqual([]);
      expect(values(creditCardDetector, "1234 5678 9012 3456")).toEqual([]);
    });

    it("rejects repeated digits and too long runs", () => {
      expect(values(creditCardDetector, "0000000000000000")).toEqual([]);
      expect(values(creditCardDetector, "41111111111111111111")).toEqual([]);
    });

    it("supports Persian digits", () => {
      expect(values(creditCardDetector, toPersianDigits("4111111111111111"))).toEqual([toPersianDigits("4111111111111111")]);
    });
  });

  describe("Iranian national ID", () => {
    it("detects valid codes in Latin, Persian and Arabic-Indic digits", () => {
      expect(values(iranianNationalIdDetector, "کد ملی من 0013542419 است")).toEqual(["0013542419"]);
      expect(values(iranianNationalIdDetector, `کد ملی: ${toPersianDigits("0499370899")}`)).toEqual([toPersianDigits("0499370899")]);
      expect(values(iranianNationalIdDetector, toArabicIndicDigits("0013542419"))).toEqual([toArabicIndicDigits("0013542419")]);
    });

    it("rejects invalid checksums and repeated digits", () => {
      expect(values(iranianNationalIdDetector, "0013542418")).toEqual([]);
      expect(values(iranianNationalIdDetector, toPersianDigits("0013542418"))).toEqual([]);
      expect(values(iranianNationalIdDetector, "1111111111")).toEqual([]);
    });

    it("does not match inside longer digit runs", () => {
      expect(values(iranianNationalIdDetector, "00135424190")).toEqual([]);
      expect(values(iranianNationalIdDetector, "900135424199")).toEqual([]);
    });
  });

  describe("Iranian Sheba (IBAN)", () => {
    it("detects compact, grouped and Persian-digit forms", () => {
      expect(values(iranianShebaDetector, "شبا: IR062960000000100324200001")).toEqual(["IR062960000000100324200001"]);
      expect(values(iranianShebaDetector, "IR06 2960 0000 0010 0324 2000 01")).toEqual(["IR06 2960 0000 0010 0324 2000 01"]);
      expect(values(iranianShebaDetector, "IR06-2960-0000-0010-0324-2000-01")).toEqual(["IR06-2960-0000-0010-0324-2000-01"]);
      expect(values(iranianShebaDetector, "ir062960000000100324200001")).toEqual(["ir062960000000100324200001"]);
      const persian = "IR" + toPersianDigits("062960000000100324200001");
      expect(values(iranianShebaDetector, persian)).toEqual([persian]);
      const spacedPersian =
        "IR" +
        [
          toPersianDigits("06"),
          toPersianDigits("2960"),
          toPersianDigits("0000"),
          toPersianDigits("0010"),
          toPersianDigits("0324"),
          toPersianDigits("2000"),
          toPersianDigits("01"),
        ].join(" ");
      expect(values(iranianShebaDetector, spacedPersian)).toEqual([spacedPersian]);
    });

    it("rejects invalid check digits and wrong lengths", () => {
      expect(values(iranianShebaDetector, "IR072960000000100324200001")).toEqual([]);
      expect(values(iranianShebaDetector, "IR06296000000010032420000")).toEqual([]);
      expect(values(iranianShebaDetector, "IR0629600000001003242000011")).toEqual([]);
    });
  });

  describe("Iranian bank cards", () => {
    const melli = withLuhn("603799189997101");
    const mellat = withLuhn("610433123456789");

    it("detects Luhn-valid 16-digit cards with an Iranian BIN in Latin and Persian digits", () => {
      expect(melli).toBe("6037991899971018");
      expect(values(iranianBankCardDetector, `کارت ${melli}`)).toEqual([melli]);
      expect(values(iranianBankCardDetector, toPersianDigits(mellat))).toEqual([toPersianDigits(mellat)]);
      const spaced = mellat.replace(/(\d{4})(?=\d)/g, "$1 ");
      expect(values(iranianBankCardDetector, spaced)).toEqual([spaced]);
    });

    it("rejects cards that fail Luhn", () => {
      expect(values(iranianBankCardDetector, "6037991899971019")).toEqual([]);
      expect(values(iranianBankCardDetector, toPersianDigits("6037991899971019"))).toEqual([]);
    });

    it("leaves non-Iranian cards to the generic credit card detector", () => {
      expect(values(iranianBankCardDetector, "4111111111111111")).toEqual([]);
      expect(values(creditCardDetector, "4111111111111111")).toEqual(["4111111111111111"]);
    });
  });

  describe("Iranian phone numbers", () => {
    it("detects mobile formats including Persian digits", () => {
      expect(values(iranianPhoneDetector, "تماس با 09121234567")).toEqual(["09121234567"]);
      expect(values(iranianPhoneDetector, "0912-123-4567")).toEqual(["0912-123-4567"]);
      expect(values(iranianPhoneDetector, "+989121234567")).toEqual(["+989121234567"]);
      expect(values(iranianPhoneDetector, "00989121234567")).toEqual(["00989121234567"]);
      expect(values(iranianPhoneDetector, toPersianDigits("09121234567"))).toEqual([toPersianDigits("09121234567")]);
    });

    it("detects major landline area codes", () => {
      expect(values(iranianPhoneDetector, "021-88776655")).toEqual(["021-88776655"]);
      expect(values(iranianPhoneDetector, "03133445566")).toEqual(["03133445566"]);
    });

    it("rejects incomplete numbers", () => {
      expect(values(iranianPhoneDetector, "091212345")).toEqual([]);
      expect(values(iranianPhoneDetector, "021123")).toEqual([]);
    });
  });

  describe("Iranian postal codes", () => {
    it("detects context-gated postal codes", () => {
      expect(values(iranianPostalCodeDetector, "کد پستی 12345-67890")).toEqual(["12345-67890"]);
      expect(values(iranianPostalCodeDetector, "postal code: 1496754991")).toEqual(["1496754991"]);
      expect(values(iranianPostalCodeDetector, `کدپستی ${toPersianDigits("1496754991")}`)).toEqual([
        toPersianDigits("1496754991"),
      ]);
    });

    it("ignores bare 10-digit runs without postal context", () => {
      expect(values(iranianPostalCodeDetector, "شماره پیگیری 1496754991 است")).toEqual([]);
    });
  });
});
