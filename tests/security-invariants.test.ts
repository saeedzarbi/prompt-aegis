import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Executable versions of the guarantees in docs/ARCHITECTURE.md. If one of these fails,
 * a change has weakened the privacy model and needs explicit review.
 */

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|html|mjs)$/.test(name) ? [path] : [];
  });
}

describe("manifest", () => {
  it("uses Manifest V3", () => {
    expect(manifest.manifest_version).toBe(3);
  });

  it("requests only the storage permission and no host permissions", () => {
    expect(manifest.permissions).toEqual(["storage"]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toBeUndefined();
  });

  it("scopes the content script to exactly the supported chat sites over HTTPS", () => {
    const matches = manifest.content_scripts.flatMap((c: { matches: string[] }) => c.matches).sort();
    expect(matches).toEqual(["https://chatgpt.com/*", "https://claude.ai/*", "https://gemini.google.com/*"]);
  });

  it("never uses broad match patterns", () => {
    const raw = readFileSync("manifest.json", "utf8");
    expect(raw).not.toContain("<all_urls>");
    expect(raw).not.toMatch(/\*:\/\/\*|https?:\/\/\*\//);
  });

  it("exposes nothing to web pages and keeps the background surface minimal", () => {
    expect(manifest.web_accessible_resources).toBeUndefined();
    expect(manifest.externally_connectable).toBeUndefined();
    // Background exists only to set chrome.storage.session access level for content scripts.
    expect(manifest.background).toEqual({ service_worker: "background.js" });
    expect(manifest.background.type).toBeUndefined();
  });

  it("forbids network connections and remote code in extension pages", () => {
    const csp: string = manifest.content_security_policy.extension_pages;
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-eval|unsafe-inline|https?:/);
  });
});

describe("zero-network guarantee", () => {
  const forbidden: Array<[string, RegExp]> = [
    ["fetch()", /\bfetch\s*\(/],
    ["XMLHttpRequest", /\bXMLHttpRequest\b/],
    ["WebSocket", /\bWebSocket\b/],
    ["EventSource", /\bEventSource\b/],
    ["sendBeacon", /\bsendBeacon\b/],
    ["importScripts", /\bimportScripts\b/],
    ["eval()", /\beval\s*\(/],
    ["new Function()", /\bnew\s+Function\s*\(/],
    ["remote script/link", /<(?:script|link)[^>]+(?:src|href)=["']https?:/i],
    ["chrome.runtime messaging", /chrome\.runtime\.(?:sendMessage|connect)/],
  ];

  for (const [label, pattern] of forbidden) {
    it(`source contains no ${label}`, () => {
      const offenders = sourceFiles("src").filter((file) => pattern.test(readFileSync(file, "utf8")));
      expect(offenders).toEqual([]);
    });
  }

  it("background service worker only touches storage access level", () => {
    const bg = readFileSync("src/background/index.ts", "utf8");
    expect(bg).toContain("setAccessLevel");
    expect(bg).toContain("TRUSTED_AND_UNTRUSTED_CONTEXTS");
    expect(bg).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/);
  });

  it("has no runtime dependencies", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(pkg.dependencies ?? {}).toEqual({});
  });
});
