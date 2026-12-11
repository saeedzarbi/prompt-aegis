/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from "vitest";
import { createEncodedDataDetector, defaultDetectors, MAX_DECODE_DEPTH } from "../src/core/detectors";
import { createMasker, mask, unmask } from "../src/core/masker";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/core/settings";
import { buildMaskedFiles, scanFiles } from "../src/content/file-guard";
import { fixtures } from "./helpers";

const b64 = (s: string): string => Buffer.from(s, "utf8").toString("base64");
const b64url = (s: string): string => b64(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hex = (s: string): string => Buffer.from(s, "utf8").toString("hex");
const pct = (s: string): string =>
  [...Buffer.from(s, "utf8")].map((b) => "%" + b.toString(16).padStart(2, "0").toUpperCase()).join("");
const uesc = (s: string): string =>
  [...s].map((ch) => "\\u" + (ch.codePointAt(0) as number).toString(16).padStart(4, "0")).join("");
const xesc = (s: string): string =>
  [...Buffer.from(s, "utf8")].map((b) => "\\x" + b.toString(16).padStart(2, "0")).join("");

const NATIONAL_ID = "0013542419";
const SHEBA = "IR062960000000100324200001";
const MOBILE = "09123456789";
const PERSIAN_PII = `کد ملی: ${NATIONAL_ID} و شبا ${SHEBA} و موبایل ${MOBILE}`;

function encodedTypes(text: string, settings = DEFAULT_SETTINGS): string[] {
  return createMasker({ settings: normalizeSettings(settings) })
    .detect(text)
    .map((d) => d.type);
}

describe("encoded data: Base64 / Base64URL", () => {
  it("masks a Base64 AWS key and restores the exact encoded string", () => {
    const encoded = b64(`AWS_ACCESS_KEY_ID=${fixtures.awsKey()}`);
    const text = `config blob: ${encoded} end`;
    const masker = createMasker();
    const result = masker.mask(text);
    expect(result.maskedText).toBe("config blob: [ENCODED_DATA_1] end");
    expect(result.mapping["[ENCODED_DATA_1]"]).toBe(encoded);
    expect(masker.unmask(result.maskedText)).toBe(text);
    expect(unmask(result.maskedText, result.mapping)).toBe(text);
  });

  it("masks Base64URL (no padding, - and _) tokens", () => {
    const secret = `password=${"p>?~" + "w0rd??>>"}${"~".repeat(6)}`;
    const encoded = b64url(secret);
    expect(/[-_]/.test(encoded)).toBe(true);
    const result = mask(`x ${encoded} y`);
    expect(result.maskedText).toBe("x [ENCODED_DATA_1] y");
    expect(result.mapping["[ENCODED_DATA_1]"]).toBe(encoded);
  });

  it("catches Persian UTF-8 national ID, Sheba and mobile inside Base64", () => {
    for (const piece of [`کد ملی: ${NATIONAL_ID}`, `شماره شبا: ${SHEBA}`, `شماره موبایل: ${MOBILE}`, PERSIAN_PII]) {
      const encoded = b64(piece);
      const result = mask(`payload=${encoded}`);
      expect(result.maskedText, piece).toBe("payload=[ENCODED_DATA_1]");
      expect(result.mapping["[ENCODED_DATA_1]"]).toBe(encoded);
    }
  });

  it("leaves harmless Base64, plain prose and identifiers alone", () => {
    const harmless = b64("The quick brown fox jumps over the lazy dog, twice.");
    const text = `${harmless} /usr/local/lib/python3/site-packages/some_module_name VeryLongCamelCaseIdentifierName`;
    expect(mask(text).detections).toEqual([]);
    expect(mask("Just a normal sentence about TypeScript and Persian سلام دنیا.").detections).toEqual([]);
  });

  it("finds Base64 inside a URL path segment", () => {
    const encoded = b64url(`token=${"s3cr3tValue".repeat(2)}`);
    const result = mask(`GET https://api.example.org/v1/callback/${encoded}/done`);
    expect(result.maskedText).toBe("GET https://api.example.org/v1/callback/[ENCODED_DATA_1]/done");
  });
});

describe("encoded data: double / triple encoding", () => {
  const inner = `AWS_ACCESS_KEY_ID=${fixtures.awsKey()}`;

  it("catches depth 2 (Base64 of Base64)", () => {
    expect(MAX_DECODE_DEPTH).toBe(2);
    const double = b64(b64(inner));
    expect(mask(double).maskedText).toBe("[ENCODED_DATA_1]");
  });

  it("caps depth 3 safely without hanging", () => {
    const triple = b64(b64(b64(inner)));
    const started = Date.now();
    const result = mask(`v=${triple}`);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(result.detections).toEqual([]);
    expect(result.maskedText).toBe(`v=${triple}`);
  });

  it("survives a pathological nesting / huge token without hanging", () => {
    let nested = "plain text";
    for (let i = 0; i < 40; i++) nested = b64(nested);
    const huge = "A".repeat(200_000);
    const started = Date.now();
    mask(`${nested}\n${huge}\n${"%41".repeat(50_000)}`);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("encoded data: hex", () => {
  it("masks hex-encoded secrets and Persian PII", () => {
    const secretHex = hex(`api_key = "${"Zx9Qp3Lm7Vb2Nc5Rt8"}"`);
    expect(mask(`blob ${secretHex}`).maskedText).toBe("blob [ENCODED_DATA_1]");
    const persianHex = hex(`کد ملی: ${NATIONAL_ID}`);
    const result = mask(persianHex);
    expect(result.maskedText).toBe("[ENCODED_DATA_1]");
    expect(result.mapping["[ENCODED_DATA_1]"]).toBe(persianHex);
  });

  it("masks \\xHH escape sequences", () => {
    const text = `data = "${xesc(`password: ${"hunter2hunter2"}`)}"`;
    expect(mask(text).maskedText).toBe('data = "[ENCODED_DATA_1]"');
    expect(mask(xesc(PERSIAN_PII)).maskedText).toBe("[ENCODED_DATA_1]");
  });

  it("does not flag git SHAs or SHA-256 / SHA-512 digests", () => {
    const sha1 = "4cdd8dd47fbe8418203716d48eb8d7a1f93307bc";
    const sha256 = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    const sha512 = sha256 + sha256;
    const md5 = "d41d8cd98f00b204e9800998ecf8427e";
    const text = [`commit ${sha1}`, `sha256: ${sha256}`, `sha512 ${sha512}`, `md5=${md5}`, `crypto/${"ab".repeat(30)}`].join("\n");
    expect(mask(text).detections).toEqual([]);
  });
});

describe("encoded data: percent-encoding and unicode escapes", () => {
  it("masks URL-encoded secrets and Persian PII", () => {
    const secret = pct(`password=${"hunter2hunter2"}`);
    expect(mask(`q=${secret}&x=1`).maskedText).toBe("q=[ENCODED_DATA_1]&x=1");
    const persian = pct(`کد ملی: ${NATIONAL_ID}`);
    const result = mask(`https://example.org/?note=${persian}`);
    expect(result.maskedText).toBe("https://example.org/?note=[ENCODED_DATA_1]");
    expect(result.mapping["[ENCODED_DATA_1]"]).toBe(persian);
  });

  it("ignores ordinary URLs and a single %XX escape", () => {
    expect(mask("see https://example.org/a%20b?x=1 and 100%").detections).toEqual([]);
    expect(mask(`path: ${pct("سلام دنیا")} ok`).detections).toEqual([]);
  });

  it("masks \\uXXXX escaped secrets and Persian PII", () => {
    const secret = `{"cfg": "${uesc(`token=${"abcd1234efgh5678"}`)}"}`;
    expect(mask(secret).maskedText).toBe('{"cfg": "[ENCODED_DATA_1]"}');
    const persian = uesc(`کد ملی: ${NATIONAL_ID} شبا ${SHEBA}`);
    const result = mask(`{"msg":"${persian}"}`);
    expect(result.maskedText).toBe('{"msg":"[ENCODED_DATA_1]"}');
    expect(result.mapping["[ENCODED_DATA_1]"]).toBe(persian);
    expect(mask(`{"name":"${uesc("سلام دنیا")}"}`).detections).toEqual([]);
  });

  it("catches escapes inside Persian text written with Persian digits", () => {
    const persianDigits = "۰۰۱۳۵۴۲۴۱۹";
    const result = mask(uesc(`کد ملی: ${persianDigits}`));
    expect(result.maskedText).toBe("[ENCODED_DATA_1]");
  });
});

describe("encoded data: structured contexts", () => {
  it("masks Authorization: Basic credentials but keeps the header readable", () => {
    const token = b64("deploy-bot:S3cureP@ss!");
    const result = mask(`curl -H "Authorization: Basic ${token}" https://x.example.org`);
    expect(result.maskedText).toBe('curl -H "Authorization: Basic [ENCODED_DATA_1]" https://x.example.org');
    expect(result.mapping["[ENCODED_DATA_1]"]).toBe(token);
    expect(mask("Authorization: Basic dXNlcg==").detections).toEqual([]);
  });

  it("masks Kubernetes Secret data and stringData values", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: Secret",
      "metadata:",
      "  name: db-creds",
      "type: Opaque",
      "data:",
      `  username: ${b64("admin")}`,
      `  password: ${b64("correct-horse-battery")}`,
      "stringData:",
      "  apiHost: localhost-service",
      "  note: ok",
      "",
    ].join("\n");
    const masker = createMasker();
    const result = masker.mask(yaml);
    expect(result.maskedText).not.toContain(b64("admin"));
    expect(result.maskedText).not.toContain(b64("correct-horse-battery"));
    expect(result.maskedText).not.toContain("localhost-service");
    expect(result.maskedText).toContain("  note: ok");
    expect(result.maskedText).toContain("  username: [ENCODED_DATA_1]");
    expect(result.maskedText).toContain("kind: Secret");
    expect(masker.unmask(result.maskedText)).toBe(yaml);
  });

  it("does not touch the data: block of a ConfigMap or the keys after a Secret document", () => {
    const yaml = [
      "kind: ConfigMap",
      "data:",
      `  motd: ${b64("hello world, nothing secret here")}`,
      "---",
      "kind: Secret",
      "data:",
      `  token: ${b64("super-secret-token-value")}`,
      "---",
      "kind: Service",
      "data:",
      `  other: ${b64("harmless harmless harmless")}`,
    ].join("\n");
    const result = mask(yaml);
    expect(result.detections.map((d) => d.value)).toEqual([b64("super-secret-token-value")]);
  });

  it("keeps a JWT as a single JWT mask with no nested double-masking", () => {
    const payload = b64url(JSON.stringify({ sub: "42", email: "alice@example.org", nid: NATIONAL_ID }));
    const jwt = [fixtures.jwt().split(".")[0], payload, "c2lnbmF0dXJlLWJ5dGVzLWFyZS1maW5lLWhlcmU"].join(".");
    const result = mask(`Authorization: Bearer ${jwt}`);
    expect(result.detections).toHaveLength(1);
    expect(result.detections[0]?.value).toBe(jwt);
    expect(result.detections[0]?.type).toBe("JWT");
    expect(result.maskedText).toBe("Authorization: Bearer [JWT_1]");
    expect(createMasker().unmask(result.maskedText, result.mapping)).toBe(`Authorization: Bearer ${jwt}`);
  });
});

describe("encoded data: strict mode and settings", () => {
  const opaque = Buffer.from(Array.from({ length: 96 }, (_, i) => (i * 37 + 191) & 0xff)).toString("base64");

  it("defaults strictEncoded to false and normalises it", () => {
    expect(DEFAULT_SETTINGS.strictEncoded).toBe(false);
    expect(normalizeSettings({}).strictEncoded).toBe(false);
    expect(normalizeSettings({ strictEncoded: true }).strictEncoded).toBe(true);
  });

  it("ignores opaque Base64 blobs when strict mode is off, flags them when on", () => {
    expect(opaque.length).toBeGreaterThanOrEqual(64);
    expect(mask(`blob ${opaque}`).detections).toEqual([]);
    const strict = createMasker({ settings: normalizeSettings({ strictEncoded: true }) });
    const result = strict.mask(`blob ${opaque}`);
    expect(result.maskedText).toBe("blob [ENCODED_DATA_1]");
    expect(strict.unmask(result.maskedText)).toBe(`blob ${opaque}`);
  });

  it("strict mode still ignores readable Base64, hashes and slugs", () => {
    const strict = createMasker({ settings: normalizeSettings({ strictEncoded: true }) });
    const text = [
      b64("This is only a friendly sentence, long enough to pass sixty four characters!"),
      "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "this-is-a-rather-long-url-slug-for-a-blog-post-about-browser-extensions-2026",
    ].join("\n");
    expect(strict.mask(text).detections).toEqual([]);
  });

  it("respects category toggles and the allowlist for decoded findings", () => {
    const encoded = b64(`AWS_ACCESS_KEY_ID=${fixtures.awsKey()}`);
    expect(encodedTypes(encoded, { ...DEFAULT_SETTINGS, detectors: { secrets: false, pii: true, iranian: true } })).toEqual([]);
    expect(encodedTypes(encoded)).toEqual(["ENCODED_DATA"]);
    const emailEncoded = b64("contact: alice@example.org");
    expect(encodedTypes(emailEncoded, { ...DEFAULT_SETTINGS, detectors: { secrets: true, pii: false, iranian: true } })).toEqual([]);
    expect(encodedTypes(emailEncoded, { ...DEFAULT_SETTINGS, detectors: { secrets: false, pii: true, iranian: false } })).toEqual(["ENCODED_DATA"]);
    expect(encodedTypes(emailEncoded, { ...DEFAULT_SETTINGS, allowlist: ["alice@example.org"] })).toEqual([]);
  });

  it("applies the user denylist inside decoded text", () => {
    const encoded = b64("note: corp-internal-token-999 here");
    expect(encodedTypes(encoded, { ...DEFAULT_SETTINGS, denylist: ["corp-internal-token-999"] })).toEqual(["ENCODED_DATA"]);
    expect(encodedTypes(encoded)).toEqual([]);
  });

  it("exposes a standalone detector factory using only the given inner detectors", () => {
    const detector = createEncodedDataDetector(defaultDetectors);
    const encoded = b64(`token=${"abcd1234efgh5678"}`);
    expect(detector.detect(encoded).map((d) => d.value)).toEqual([encoded]);
    expect(detector.detect("plain words only")).toEqual([]);
  });
});

describe("encoded data: round trip and file pipeline", () => {
  it("round-trips every encoding kind byte-for-byte", () => {
    const secret = `password: ${"hunter2hunter2"}`;
    const samples = [b64(secret), b64url(`${secret}~~~?>`), hex(secret), pct(secret), uesc(secret), xesc(secret), b64(b64(secret))];
    for (const sample of samples) {
      const masker = createMasker();
      const text = `before ${sample} after`;
      const result = masker.mask(text);
      expect(result.maskedText, sample).toBe("before [ENCODED_DATA_1] after");
      expect(masker.unmask(result.maskedText), sample).toBe(text);
    }
  });

  it("reuses one placeholder for the same encoded value and preview does not commit", () => {
    const encoded = b64(`token=${"abcd1234efgh5678"}`);
    const masker = createMasker();
    const preview = masker.preview(`${encoded} ${encoded}`);
    expect(preview.maskedText).toBe("[ENCODED_DATA_1] [ENCODED_DATA_1]");
    expect(masker.size).toBe(0);
    expect(masker.mask(`${encoded} ${encoded}`).maskedText).toBe("[ENCODED_DATA_1] [ENCODED_DATA_1]");
    expect(masker.size).toBe(1);
  });

  it("masks Base64 secrets in .yaml, .env and .log files via the file pipeline", async () => {
    const encoded = b64(`AWS_ACCESS_KEY_ID=${fixtures.awsKey()}`);
    const files = [
      new File([`kind: Secret\ndata:\n  creds: ${encoded}\n`], "secret.yaml", { type: "text/yaml" }),
      new File([`BLOB=${encoded}\n`], ".env", { type: "text/plain" }),
      new File([`2026-12-11 INFO payload ${b64(PERSIAN_PII)}\n`], "app.log", { type: "text/plain" }),
      new File(["nothing to see here\n"], "clean.log", { type: "text/plain" }),
    ];
    const masker = createMasker();
    const batch = await scanFiles(files, masker);
    expect(batch.results.map((r) => r.status)).toEqual(["needs-mask", "needs-mask", "needs-mask", "clean"]);
    const masked = buildMaskedFiles(batch.results, masker);
    const texts = await Promise.all(masked.map((f) => f.text()));
    expect(texts[0]).toContain("[ENCODED_DATA_1]");
    expect(texts[0]).not.toContain(encoded);
    expect(texts[1]).toBe("BLOB=[ENCODED_DATA_1]\n");
    expect(texts[2]).toMatch(/payload \[ENCODED_DATA_2\]/);
    expect(masker.unmask(texts[1] as string)).toBe(`BLOB=${encoded}\n`);
  });
});

describe("encoded data: escape spans stop at the end of the escaped run", () => {
  it("does not swallow the rest of a line after \\uXXXX escapes", () => {
    const escaped = uesc(`password: ${"hunter2hunter2"}`);
    expect(mask(`${escaped} and then some prose`).maskedText).toBe("[ENCODED_DATA_1] and then some prose");
  });
});
