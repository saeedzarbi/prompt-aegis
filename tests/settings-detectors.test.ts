import { describe, expect, it } from "vitest";
import { createMasker } from "../src/core/masker";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/core/settings";
import { envSecretDetector, looksLikeHash, looksLikeUuid } from "../src/core/detectors";
import { fixtures } from "./helpers";

describe("settings-aware masking", () => {
  it("defaults language to auto and accepts fa/en", () => {
    expect(normalizeSettings({}).language).toBe("auto");
    expect(normalizeSettings({ language: "fa" }).language).toBe("fa");
    expect(normalizeSettings({ language: "en" }).language).toBe("en");
    expect(normalizeSettings({ language: "de" }).language).toBe("auto");
  });

  it("respects category toggles", () => {
    const settings = normalizeSettings({
      ...DEFAULT_SETTINGS,
      detectors: { secrets: true, pii: false, iranian: false },
    });
    const masker = createMasker({ settings });
    const result = masker.mask(`mail a@b.co and key=${fixtures.awsKey()}`);
    expect(result.maskedText).toContain("[AWS_ACCESS_KEY_1]");
    expect(result.maskedText).toContain("a@b.co");
  });

  it("honours allowlist and denylist", () => {
    const settings = normalizeSettings({
      ...DEFAULT_SETTINGS,
      allowlist: ["safe@example.com"],
      denylist: ["corp-internal-token-999"],
    });
    const masker = createMasker({ settings });
    const result = masker.mask("safe@example.com and corp-internal-token-999");
    expect(result.maskedText).toContain("safe@example.com");
    expect(result.maskedText).toContain("[GENERIC_SECRET_1]");
    expect(result.maskedText).not.toContain("corp-internal-token-999");
  });
});

describe("code-aware / false-positive resistant detection", () => {
  it("detects secrets inside .env / YAML / JSON style snippets", () => {
    const text = `
DATABASE_PASSWORD=s3cretValue99
api_token: "abcd1234efgh5678"
{"client_secret": "zz99yy88xx77ww66"}
`;
    const values = envSecretDetector.detect(text).map((d) => d.value);
    expect(values).toEqual(expect.arrayContaining(["s3cretValue99", "abcd1234efgh5678", "zz99yy88xx77ww66"]));
  });

  it("does not treat UUIDs or hex hashes as secret values", () => {
    expect(looksLikeUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(looksLikeHash("a".repeat(40))).toBe(true);
    const masker = createMasker();
    const text = `token = 550e8400-e29b-41d4-a716-446655440000\napi_key = ${"a".repeat(40)}`;
    expect(masker.mask(text).detections).toEqual([]);
  });

  it("still masks high-signal secrets inside fenced code blocks", () => {
    const text = ["```env", `AWS_ACCESS_KEY_ID=${fixtures.awsKey()}`, "```"].join("\n");
    const { maskedText } = createMasker().mask(text);
    expect(maskedText).toContain("[AWS_ACCESS_KEY_1]");
    expect(maskedText).not.toContain(fixtures.awsKey());
  });
});
