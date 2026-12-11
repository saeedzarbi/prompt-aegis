import type { EntityType } from "./types";

/** Detector categories exposed in the popup. */
export type DetectorCategory = "secrets" | "pii" | "iranian";

/** UI language preference. `"auto"` follows the browser UI language. */
export type LanguagePreference = "auto" | "fa" | "en";

export interface DetectorToggles {
  secrets: boolean;
  pii: boolean;
  iranian: boolean;
}

/**
 * User preferences persisted in `chrome.storage.local`.
 * Defaults favour protection: everything on, paste + file interception enabled.
 */
export interface ExtensionSettings {
  enabled: boolean;
  interceptPaste: boolean;
  interceptFiles: boolean;
  detectors: DetectorToggles;
  /** Exact original values that must never be masked. */
  allowlist: string[];
  /** Exact substrings that must always be treated as sensitive (GENERIC_SECRET). */
  denylist: string[];
  /**
   * Strict encoded-data mode: also mask large opaque Base64 blobs that do not decode to
   * readable text (possible encrypted / compressed exfiltration). Default off.
   */
  strictEncoded: boolean;
  /** Popup / Review Bar language. Default `"auto"` → fa when browser UI is Persian. */
  language: LanguagePreference;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: true,
  interceptPaste: true,
  interceptFiles: true,
  detectors: { secrets: true, pii: true, iranian: true },
  allowlist: [],
  denylist: [],
  strictEncoded: false,
  language: "auto",
};

const SECRET_TYPES = new Set<EntityType>([
  "AWS_ACCESS_KEY",
  "GITHUB_TOKEN",
  "JWT",
  "PRIVATE_KEY",
  "GENERIC_SECRET",
  "DB_CONNECTION_STRING",
  "ENCODED_DATA",
]);

const IRANIAN_TYPES = new Set<EntityType>([
  "IR_NATIONAL_ID",
  "IR_IBAN",
  "IR_BANK_CARD",
  "IR_PHONE",
  "IR_POSTAL_CODE",
]);

export function categoryFor(type: EntityType): DetectorCategory {
  if (SECRET_TYPES.has(type)) return "secrets";
  if (IRANIAN_TYPES.has(type)) return "iranian";
  return "pii";
}

export function isCategoryEnabled(settings: ExtensionSettings, type: EntityType): boolean {
  // Encoded spans were already filtered per decoded finding, so they only need *a* detector on.
  if (type === "ENCODED_DATA") return settings.detectors.secrets || settings.detectors.pii || settings.detectors.iranian;
  return settings.detectors[categoryFor(type)];
}

function normalizeLanguage(raw: unknown): LanguagePreference {
  return raw === "fa" || raw === "en" || raw === "auto" ? raw : DEFAULT_SETTINGS.language;
}

/** Coerce unknown storage payloads into a full settings object. */
export function normalizeSettings(raw: unknown): ExtensionSettings {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const detectors = src["detectors"] && typeof src["detectors"] === "object" ? (src["detectors"] as Record<string, unknown>) : {};
  return {
    enabled: src["enabled"] === undefined ? DEFAULT_SETTINGS.enabled : Boolean(src["enabled"]),
    interceptPaste: src["interceptPaste"] === undefined ? DEFAULT_SETTINGS.interceptPaste : Boolean(src["interceptPaste"]),
    interceptFiles: src["interceptFiles"] === undefined ? DEFAULT_SETTINGS.interceptFiles : Boolean(src["interceptFiles"]),
    detectors: {
      secrets: detectors["secrets"] === undefined ? true : Boolean(detectors["secrets"]),
      pii: detectors["pii"] === undefined ? true : Boolean(detectors["pii"]),
      iranian: detectors["iranian"] === undefined ? true : Boolean(detectors["iranian"]),
    },
    strictEncoded: src["strictEncoded"] === undefined ? DEFAULT_SETTINGS.strictEncoded : Boolean(src["strictEncoded"]),
    allowlist: Array.isArray(src["allowlist"]) ? src["allowlist"].filter((x): x is string => typeof x === "string") : [],
    denylist: Array.isArray(src["denylist"]) ? src["denylist"].filter((x): x is string => typeof x === "string") : [],
    language: normalizeLanguage(src["language"]),
  };
}

export async function loadSettings(): Promise<ExtensionSettings> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return {
      ...DEFAULT_SETTINGS,
      detectors: { ...DEFAULT_SETTINGS.detectors },
      allowlist: [],
      denylist: [],
    };
  }
  const stored = (await chrome.storage.local.get([
    "enabled",
    "interceptPaste",
    "interceptFiles",
    "detectors",
    "allowlist",
    "denylist",
    "strictEncoded",
    "language",
  ])) as Record<string, unknown>;
  return normalizeSettings({ ...DEFAULT_SETTINGS, ...stored });
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  await chrome.storage.local.set(settings);
}
