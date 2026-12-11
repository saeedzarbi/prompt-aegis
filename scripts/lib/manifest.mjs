/**
 * Shared manifest helpers for Chrome/Edge and Firefox packaging.
 * Pure transforms — no I/O — so unit tests can import them safely.
 */

/** @param {Record<string, unknown>} chromeManifest */
export function toFirefoxManifest(chromeManifest) {
  const firefox = structuredClone(chromeManifest);
  delete firefox.minimum_chrome_version;
  firefox.background = { scripts: ["background.js"] };
  firefox.browser_specific_settings = {
    gecko: {
      id: "prompt-aegis@ramonasep.ir",
      strict_min_version: "115.0",
      data_collection_permissions: {
        required: ["none"],
      },
    },
  };
  return firefox;
}
