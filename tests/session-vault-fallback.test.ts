/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMasker } from "../src/core/masker";
import { evaluateText, evaluateSubmit } from "../src/content/guard";
import { killEvent } from "../src/content/events";
import {
  clearVault,
  loadVault,
  mergeVault,
  resetMemoryVaultForTests,
  saveVault,
  sessionVaultSize,
  vaultStorageKey,
} from "../src/content/session-vault";
import { BaseAdapter, type AdapterSelectors } from "../src/adapters/base";

class SoftAdapter extends BaseAdapter {
  readonly id = "soft";
  readonly hostnames = ["example.test"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: ["#prompt-textarea"],
    sendButton: ['button[data-testid="send-button"]'],
    response: ['[data-message-author-role="assistant"]'],
  };
}

describe("session vault resilience when chrome.storage.session is denied", () => {
  beforeEach(() => {
    resetMemoryVaultForTests();
  });

  afterEach(() => {
    resetMemoryVaultForTests();
    vi.unstubAllGlobals();
  });

  it("loadVault falls back to memory when session.get rejects (MV3 TRUSTED_CONTEXTS)", async () => {
    vi.stubGlobal("chrome", {
      storage: {
        session: {
          get: vi.fn(async () => {
            throw new Error("Access to storage is not allowed from this context.");
          }),
          set: vi.fn(async () => {
            throw new Error("Access to storage is not allowed from this context.");
          }),
          remove: vi.fn(async () => {
            throw new Error("Access to storage is not allowed from this context.");
          }),
        },
      },
    });

    const key = vaultStorageKey("https://chatgpt.com/c/denied");
    await expect(loadVault(key)).resolves.toEqual({});

    // Writes still succeed via in-memory fallback and never throw.
    await expect(saveVault({ "[EMAIL_1]": "a@b.co" }, key)).resolves.toBeUndefined();
    await expect(loadVault(key)).resolves.toEqual({ "[EMAIL_1]": "a@b.co" });
    await expect(mergeVault({ "[IPV4_1]": "10.0.0.1" }, key)).resolves.toEqual({
      "[EMAIL_1]": "a@b.co",
      "[IPV4_1]": "10.0.0.1",
    });
    expect(await sessionVaultSize()).toBe(2);
    await expect(clearVault(key)).resolves.toBeUndefined();
    await expect(loadVault(key)).resolves.toEqual({});
  });

  it("interception still works when vault storage is denied (listeners + evaluate path)", async () => {
    vi.stubGlobal("chrome", {
      storage: {
        session: {
          get: vi.fn(async () => {
            throw new Error("Access to storage is not allowed from this context.");
          }),
          set: vi.fn(async () => {
            throw new Error("Access to storage is not allowed from this context.");
          }),
          remove: vi.fn(async () => undefined),
        },
        local: {
          get: vi.fn(async () => ({ enabled: true })),
          set: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn() },
      },
    });

    // Simulate bootstrap vault load failing open into empty mapping.
    const key = vaultStorageKey("https://chatgpt.com/c/live");
    const vault = await loadVault(key);
    const masker = createMasker();
    masker.hydrate(vault);

    document.body.innerHTML = `<div id="prompt-textarea" contenteditable="true">mail a@b.co</div>
      <button data-testid="send-button">Send</button>`;
    const adapter = new SoftAdapter();
    const composer = adapter.findComposer(document)!;

    const outcome = evaluateSubmit(adapter, composer, masker);
    expect(outcome.action).toBe("needs-review");

    // Capture-phase kill still works independently of storage.
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    killEvent(event);
    expect(event.defaultPrevented).toBe(true);

    // Paste evaluation likewise does not need session storage.
    expect(evaluateText("password: hunter2hunter2", masker).action).toBe("needs-review");

    // After commit, memory vault can persist for the tab even if session is denied.
    if (outcome.action === "needs-review") {
      const committed = masker.mask(outcome.originalText);
      await mergeVault(masker.getMapping(), key);
      expect(await loadVault(key)).toEqual(committed.mapping);
    }
  });
});
