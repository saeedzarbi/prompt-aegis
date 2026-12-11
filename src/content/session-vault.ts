import type { Mapping } from "../core/types";

/**
 * Session-scoped placeholder vault backed by `chrome.storage.session`.
 *
 * Properties:
 *  - Memory-only (Chrome does not write session storage to disk).
 *  - Cleared when the browser closes.
 *  - Never exposed to page JavaScript (lives in the extension isolated world).
 *  - Keyed by origin + path so concurrent AI chats do not share mappings.
 */

const PREFIX = "prompt-aegis:vault:";

export function vaultStorageKey(href: string = typeof location !== "undefined" ? location.href : "about:blank"): string {
  try {
    const url = new URL(href);
    return `${PREFIX}${url.origin}${url.pathname}`;
  } catch {
    return `${PREFIX}${href}`;
  }
}

export async function loadVault(key: string = vaultStorageKey()): Promise<Mapping> {
  if (typeof chrome === "undefined" || !chrome.storage?.session) return Object.create(null) as Mapping;
  const stored = await chrome.storage.session.get(key);
  const value = stored[key];
  if (!value || typeof value !== "object") return Object.create(null) as Mapping;
  const mapping = Object.create(null) as Mapping;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof k === "string" && typeof v === "string") mapping[k] = v;
  }
  return mapping;
}

export async function saveVault(mapping: Mapping, key: string = vaultStorageKey()): Promise<void> {
  if (typeof chrome === "undefined" || !chrome.storage?.session) return;
  await chrome.storage.session.set({ [key]: { ...mapping } });
}

export async function mergeVault(partial: Mapping, key: string = vaultStorageKey()): Promise<Mapping> {
  const current = await loadVault(key);
  const merged = { ...current, ...partial } as Mapping;
  await saveVault(merged, key);
  return merged;
}

export async function clearVault(key?: string): Promise<void> {
  if (typeof chrome === "undefined" || !chrome.storage?.session) return;
  if (key) {
    await chrome.storage.session.remove(key);
    return;
  }
  const all = await chrome.storage.session.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith(PREFIX));
  if (keys.length > 0) await chrome.storage.session.remove(keys);
}

/** Count of placeholders currently held in the session vault (all conversations). */
export async function sessionVaultSize(): Promise<number> {
  if (typeof chrome === "undefined" || !chrome.storage?.session) return 0;
  const all = await chrome.storage.session.get(null);
  let count = 0;
  for (const [k, v] of Object.entries(all)) {
    if (!k.startsWith(PREFIX) || !v || typeof v !== "object") continue;
    count += Object.keys(v as object).length;
  }
  return count;
}
