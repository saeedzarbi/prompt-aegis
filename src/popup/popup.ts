import { isRtl, resolveLanguage, t, type MessageKey, type ResolvedLanguage } from "../core/i18n";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeSettings,
  saveSettings,
  type ExtensionSettings,
  type LanguagePreference,
} from "../core/settings";
import { clearVault, sessionVaultSize } from "../content/session-vault";

const enabledEl = document.getElementById("enabled") as HTMLInputElement;
const pasteEl = document.getElementById("intercept-paste") as HTMLInputElement;
const filesEl = document.getElementById("intercept-files") as HTMLInputElement;
const secretsEl = document.getElementById("det-secrets") as HTMLInputElement;
const piiEl = document.getElementById("det-pii") as HTMLInputElement;
const iranianEl = document.getElementById("det-iranian") as HTMLInputElement;
const strictEncodedEl = document.getElementById("strict-encoded") as HTMLInputElement;
const languageEl = document.getElementById("language") as HTMLSelectElement;
const allowlistEl = document.getElementById("allowlist") as HTMLTextAreaElement;
const denylistEl = document.getElementById("denylist") as HTMLTextAreaElement;
const vaultCountEl = document.getElementById("vault-count") as HTMLElement;
const clearVaultBtn = document.getElementById("clear-vault") as HTMLButtonElement;
const siteStatusEl = document.getElementById("site-status") as HTMLElement;

let uiLang: ResolvedLanguage = "en";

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
    strictEncoded: strictEncodedEl.checked,
    allowlist: linesOf(allowlistEl.value),
    denylist: linesOf(denylistEl.value),
    language: languageEl.value as LanguagePreference,
  });
}

function writeForm(settings: ExtensionSettings): void {
  enabledEl.checked = settings.enabled;
  pasteEl.checked = settings.interceptPaste;
  filesEl.checked = settings.interceptFiles;
  secretsEl.checked = settings.detectors.secrets;
  piiEl.checked = settings.detectors.pii;
  iranianEl.checked = settings.detectors.iranian;
  strictEncodedEl.checked = settings.strictEncoded;
  languageEl.value = settings.language;
  allowlistEl.value = settings.allowlist.join("\n");
  denylistEl.value = settings.denylist.join("\n");
}

function applyLanguage(settings: ExtensionSettings): void {
  uiLang = resolveLanguage(settings.language);
  const rtl = isRtl(uiLang);
  document.documentElement.lang = uiLang;
  document.documentElement.dir = rtl ? "rtl" : "ltr";
  document.body.dir = rtl ? "rtl" : "ltr";

  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = el.getAttribute("data-i18n") as MessageKey | null;
    if (!key) continue;
    el.textContent = t(key, uiLang);
  }

  // Keep option labels in their natural script even after bulk i18n pass.
  for (const opt of languageEl.options) {
    if (opt.value === "auto") opt.textContent = t("langAuto", uiLang);
    else if (opt.value === "fa") opt.textContent = t("langFa", uiLang);
    else if (opt.value === "en") opt.textContent = t("langEn", uiLang);
  }

  refreshStatusBadge(settings);
}

function refreshStatusBadge(settings: ExtensionSettings): void {
  // No `tabs` permission (manifest is storage-only). Show global protection state
  // and the sites the content script is allowed to run on.
  if (settings.enabled) {
    siteStatusEl.textContent = t("statusOn", uiLang);
    siteStatusEl.className = "badge badge-active";
  } else {
    siteStatusEl.textContent = t("statusOff", uiLang);
    siteStatusEl.className = "badge badge-inactive";
  }
}

async function persist(): Promise<void> {
  const settings = readForm();
  await saveSettings(settings);
  applyLanguage(settings);
}

async function refreshVaultCount(): Promise<void> {
  vaultCountEl.textContent = String(await sessionVaultSize());
}

async function init(): Promise<void> {
  const settings = await loadSettings().catch(() => ({
    ...DEFAULT_SETTINGS,
    detectors: { ...DEFAULT_SETTINGS.detectors },
    allowlist: [] as string[],
    denylist: [] as string[],
  }));
  writeForm(settings);
  applyLanguage(settings);
  await refreshVaultCount();

  for (const el of [enabledEl, pasteEl, filesEl, secretsEl, piiEl, iranianEl, strictEncodedEl, languageEl]) {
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
        applyLanguage(next);
      });
    }
  });
}

void init();
