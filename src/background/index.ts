/**
 * Minimal MV3 service worker.
 *
 * Sole job: allow content scripts to use `chrome.storage.session`.
 * By default session storage is TRUSTED_CONTEXTS only (popup/background);
 * content scripts need TRUSTED_AND_UNTRUSTED_CONTEXTS.
 *
 * No network, no messaging, no alarms — storage access level only.
 */

function enableSessionAccessForContentScripts(): void {
  try {
    void chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });
  } catch {
    // Older Chromium builds or restricted contexts — content script has an in-memory fallback.
  }
}

enableSessionAccessForContentScripts();

chrome.runtime.onInstalled.addListener(() => {
  enableSessionAccessForContentScripts();
});

chrome.runtime.onStartup.addListener(() => {
  enableSessionAccessForContentScripts();
});
