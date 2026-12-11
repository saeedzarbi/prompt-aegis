import type { Mapping } from "../core/types";

/**
 * Session-scoped placeholder vault backed by `chrome.storage.session`, with an
 * in-memory fallback when session storage is unavailable or denied (e.g. before
 * the background worker sets TRUSTED_AND_UNTRUSTED_CONTEXTS).
 *
 * Properties:
 *  - Memory-only (Chrome does not write session storage to disk).
 *  - Cleared when the browser closes (session) / tab unloads (fallback).
 *  - Never exposed to page JavaScript.
 *  - Keyed by origin + path so concurrent AI chats do not share mappings.
 *  - Never throws — every chrome.storage.session call is try/caught.
 */

const PREFIX = "prompt-aegis:vault:";

/** In-memory fallback shared within this content-script world. */
const memoryVault = new Map<string, Mapping>();

export function vaultStorageKey(href: string = typeof location !== "undefined" ? location.href : "about:blank"): string {
  try {
    const url = new URL(href);
    return `${PREFIX}${url.origin}${url.pathname}`;
  } catch {
    return `${PREFIX}${href}`;
  }
}

function emptyMapping(): Mapping {
  return Object.create(null) as Mapping;
}

function asMapping(value: unknown): Mapping {
  if (!value || typeof value !== "object") return emptyMapping();
  const mapping = emptyMapping();
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof k === "string" && typeof v === "string") mapping[k] = v;
  }
  return mapping;
}

function cloneMapping(mapping: Mapping): Mapping {
  return { ...mapping } as Mapping;
}

export async function loadVault(key: string = vaultStorageKey()): Promise<Mapping> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.session) {
      const stored = await chrome.storage.session.get(key);
      const mapping = asMapping(stored[key]);
      memoryVault.set(key, cloneMapping(mapping));
      return mapping;
    }
  } catch {
    // Access denied / not allowed from this context — use memory.
  }
  return cloneMapping(memoryVault.get(key) ?? emptyMapping());
}

export async function saveVault(mapping: Mapping, key: string = vaultStorageKey()): Promise<void> {
  const next = cloneMapping(mapping);
  memoryVault.set(key, next);
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.session) {
      await chrome.storage.session.set({ [key]: next });
    }
  } catch {
    // Keep memory copy; session write may be denied until access level is set.
  }
}

export async function mergeVault(partial: Mapping, key: string = vaultStorageKey()): Promise<Mapping> {
  const current = await loadVault(key);
  const merged = { ...current, ...partial } as Mapping;
  await saveVault(merged, key);
  return merged;
}

export async function clearVault(key?: string): Promise<void> {
  if (key) {
    memoryVault.delete(key);
  } else {
    for (const k of [...memoryVault.keys()]) {
      if (k.startsWith(PREFIX)) memoryVault.delete(k);
    }
  }

  try {
    if (typeof chrome === "undefined" || !chrome.storage?.session) return;
    if (key) {
      await chrome.storage.session.remove(key);
      return;
    }
    const all = await chrome.storage.session.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(PREFIX));
    if (keys.length > 0) await chrome.storage.session.remove(keys);
  } catch {
    // Memory already cleared.
  }
}

/** Count of placeholders currently held in the session vault (all conversations). */
export async function sessionVaultSize(): Promise<number> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.session) {
      const all = await chrome.storage.session.get(null);
      let count = 0;
      for (const [k, v] of Object.entries(all)) {
        if (!k.startsWith(PREFIX) || !v || typeof v !== "object") continue;
        count += Object.keys(v as object).length;
      }
      return count;
    }
  } catch {
    // Fall through to memory.
  }

  let count = 0;
  for (const [k, v] of memoryVault) {
    if (!k.startsWith(PREFIX)) continue;
    count += Object.keys(v).length;
  }
  return count;
}

/** Test helper: wipe the in-memory fallback (does not touch chrome.storage). */
export function resetMemoryVaultForTests(): void {
  memoryVault.clear();
}
