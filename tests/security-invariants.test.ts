import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { toFirefoxManifest } from "../scripts/lib/manifest.mjs";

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

function assertPrivacyInvariants(m: Record<string, unknown>, label: string): void {
  expect(m.manifest_version, label).toBe(3);
  expect(m.permissions, label).toEqual(["storage"]);
  expect(m.host_permissions, label).toBeUndefined();
  expect(m.optional_permissions, label).toBeUndefined();
  expect(m.optional_host_permissions, label).toBeUndefined();
  expect(m.web_accessible_resources, label).toBeUndefined();
  expect(m.externally_connectable, label).toBeUndefined();

  const csp = (m.content_security_policy as { extension_pages: string }).extension_pages;
  expect(csp, label).toContain("connect-src 'none'");
  expect(csp, label).toContain("script-src 'self'");
  expect(csp, label).not.toMatch(/unsafe-eval|unsafe-inline|https?:/);

  const matches = (m.content_scripts as Array<{ matches: string[] }>)
    .flatMap((c) => c.matches)
    .sort();
  expect(matches, label).toEqual([
    "https://chatgpt.com/*",
    "https://claude.ai/*",
    "https://gemini.google.com/*",
  ]);
}

describe("manifest", () => {
  it("uses Manifest V3 with i18n default locale", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.default_locale).toBe("en");
    expect(manifest.version).toBe("1.2.0");
    expect(manifest.author).toContain("Saeed Zarbi");
    expect(manifest.homepage_url).toBe("https://ramonasep.ir");
  });

  it("requests only the storage permission and no host permissions", () => {
    assertPrivacyInvariants(manifest, "source");
  });

  it("never uses broad match patterns", () => {
    const raw = readFileSync("manifest.json", "utf8");
    expect(raw).not.toContain("<all_urls>");
    expect(raw).not.toMatch(/\*:\/\/\*|https?:\/\/\*\//);
  });

  it("keeps the Chrome/Edge background as a service worker", () => {
    expect(manifest.background).toEqual({ service_worker: "background.js" });
    expect(manifest.background.type).toBeUndefined();
  });

  it("forbids network connections and remote code in extension pages", () => {
    const csp: string = manifest.content_security_policy.extension_pages;
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("default-src 'none'");
  });
});

describe("firefox manifest transform", () => {
  it("switches to background.scripts and adds gecko id without weakening privacy", () => {
    const firefox = toFirefoxManifest(manifest) as Record<string, unknown>;
    assertPrivacyInvariants(firefox, "firefox-transform");
    expect(firefox.background).toEqual({ scripts: ["background.js"] });
    expect(firefox.minimum_chrome_version).toBeUndefined();
    const gecko = (firefox.browser_specific_settings as { gecko: Record<string, unknown> }).gecko;
    expect(gecko.id).toBe("prompt-aegis@ramonasep.ir");
    expect(gecko.strict_min_version).toBe("115.0");
    expect(gecko.data_collection_permissions).toEqual({ required: ["none"] });
  });

  it("built Chrome/Edge and Firefox bundles keep invariants when present", () => {
    for (const dir of ["dist", "dist-firefox"]) {
      const path = join(dir, "manifest.json");
      if (!existsSync(path)) continue;
      const built = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
      assertPrivacyInvariants(built, dir);
      // Locales are required for v1.2+ builds; skip the check on stale pre-1.2 dist folders.
      if (built.version === "1.2.0") {
        expect(existsSync(join(dir, "_locales", "en", "messages.json"))).toBe(true);
        expect(existsSync(join(dir, "_locales", "fa", "messages.json"))).toBe(true);
      }
      if (dir === "dist-firefox") {
        expect(built.background).toEqual({ scripts: ["background.js"] });
      } else {
        expect(built.background).toEqual({ service_worker: "background.js" });
      }
    }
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
    ["new Function()", /\bnew\s*Function\s*\(/],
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
    expect(pkg.version).toBe("1.2.0");
    expect(pkg.author).toContain("Saeed Zarbi");
    expect(pkg.homepage).toBe("https://ramonasep.ir");
  });

  it("ships only extension icons from assets, not README demo media", () => {
    const build = readFileSync("scripts/build.mjs", "utf8");
    expect(build).toContain('copyFile("assets/icons/icon.svg"');
    expect(build).not.toMatch(/["']assets\/demo\.gif["']/);
    expect(build).not.toMatch(/\bcp\(\s*["']assets\/?["']/);

    const packager = readFileSync("scripts/package.mjs", "utf8");
    expect(packager).toContain("demo.gif");
    expect(packager).toContain("must not include README media");

    for (const dir of ["dist", "dist-firefox"]) {
      if (!existsSync(dir)) continue;
      const bundled = readdirSync(dir, { recursive: true }).map(String);
      const leaked = bundled.filter(
        (name) => name === "demo.gif" || name.endsWith("/demo.gif") || name.endsWith("\\demo.gif"),
      );
      expect(leaked).toEqual([]);
    }
  });

  it("popup credit links are noopener and do not load remote assets into the extension", () => {
    const html = readFileSync("src/popup/index.html", "utf8");
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("https://ramonasep.ir");
    expect(html).toContain("https://github.com/saeedzarbi/prompt-aegis");
    expect(html).not.toMatch(/<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
  });
});
