import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeSettings,
  saveSettings,
  type ExtensionSettings,
} from "../core/settings";
import { clearVault, sessionVaultSize } from "../content/session-vault";

const enabledEl = document.getElementById("enabled") as HTMLInputElement;
const pasteEl = document.getElementById("intercept-paste") as HTMLInputElement;
const filesEl = document.getElementById("intercept-files") as HTMLInputElement;
const secretsEl = document.getElementById("det-secrets") as HTMLInputElement;
const piiEl = document.getElementById("det-pii") as HTMLInputElement;
const iranianEl = document.getElementById("det-iranian") as HTMLInputElement;
const allowlistEl = document.getElementById("allowlist") as HTMLTextAreaElement;
const denylistEl = document.getElementById("denylist") as HTMLTextAreaElement;
const vaultCountEl = document.getElementById("vault-count") as HTMLElement;
const clearVaultBtn = document.getElementById("clear-vault") as HTMLButtonElement;
const siteStatusEl = document.getElementById("site-status") as HTMLElement;

function linesOf(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function readForm(): ExtensionSettings {
  return normalizeSettings({
    enabled: enabledEl.checked,
    interceptPaste: pasteEl.checked,
    interceptFiles: filesEl.checked,
    detectors: {
      secrets: secretsEl.checked,
      pii: piiEl.checked,
      iranian: iranianEl.checked,
    },
    allowlist: linesOf(allowlistEl.value),
    denylist: linesOf(denylistEl.value),
  });
}

function writeForm(settings: ExtensionSettings): void {
  enabledEl.checked = settings.enabled;
  pasteEl.checked = settings.interceptPaste;
  filesEl.checked = settings.interceptFiles;
  secretsEl.checked = settings.detectors.secrets;
  piiEl.checked = settings.detectors.pii;
  iranianEl.checked = settings.detectors.iranian;
  allowlistEl.value = settings.allowlist.join("\n");
  denylistEl.value = settings.denylist.join("\n");
}

function refreshStatusBadge(settings: ExtensionSettings): void {
  // No `tabs` permission (manifest is storage-only). Show global protection state
  // and the sites the content script is allowed to run on.
  if (settings.enabled) {
    siteStatusEl.textContent = "On · ChatGPT / Claude / Gemini";
    siteStatusEl.className = "badge badge-active";
  } else {
    siteStatusEl.textContent = "Protection off";
    siteStatusEl.className = "badge badge-inactive";
  }
}

async function persist(): Promise<void> {
  const settings = readForm();
  await saveSettings(settings);
  refreshStatusBadge(settings);
}

async function refreshVaultCount(): Promise<void> {
  vaultCountEl.textContent = String(await sessionVaultSize());
}

async function init(): Promise<void> {
  const settings = await loadSettings().catch(() => ({
    ...DEFAULT_SETTINGS,
    detectors: { ...DEFAULT_SETTINGS.detectors },
  }));
  writeForm(settings);
  refreshStatusBadge(settings);
  await refreshVaultCount();

  for (const el of [enabledEl, pasteEl, filesEl, secretsEl, piiEl, iranianEl]) {
    el.addEventListener("change", () => {
      void persist();
    });
  }
  for (const el of [allowlistEl, denylistEl]) {
    el.addEventListener("change", () => {
      void persist();
    });
  }

  clearVaultBtn.addEventListener("click", () => {
    void (async () => {
      await clearVault();
      await refreshVaultCount();
    })();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session") void refreshVaultCount();
    if (area === "local") {
      void loadSettings().then((next) => {
        writeForm(next);
        refreshStatusBadge(next);
      });
    }
  });
}

void init();
