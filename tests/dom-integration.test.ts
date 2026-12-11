/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BaseAdapter, type AdapterSelectors } from "../src/adapters/base";
import { createMasker, unmask } from "../src/core/masker";
import { applyMaskedText, evaluateSubmit, evaluateText } from "../src/content/guard";
import { createReviewBar } from "../src/content/ui/review-bar";
import { createUnmasker } from "../src/content/unmasker";
import {
  clearVault,
  loadVault,
  mergeVault,
  resetMemoryVaultForTests,
  saveVault,
  sessionVaultSize,
  vaultStorageKey,
} from "../src/content/session-vault";

class TestAdapter extends BaseAdapter {
  readonly id = "test";
  readonly hostnames = ["example.test"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: ["#composer", '[contenteditable="true"]'],
    sendButton: ['button[data-testid="send"]'],
    response: [".assistant"],
  };
}

function installChromeSessionMock(): void {
  const session = new Map<string, unknown>();
  vi.stubGlobal("chrome", {
    storage: {
      session: {
        get: vi.fn(async (key: string | null) => {
          if (key === null) return Object.fromEntries(session);
          if (typeof key === "string") return { [key]: session.get(key) };
          return {};
        }),
        set: vi.fn(async (values: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(values)) session.set(k, v);
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) session.delete(k);
        }),
      },
      local: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined),
      },
      onChanged: { addListener: vi.fn() },
    },
  });
}

describe("adapter write + fail-closed verification (DOM)", () => {
  const adapter = new TestAdapter();

  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("writes and verifies textarea values via the native setter path", () => {
    document.body.innerHTML = `<textarea id="composer">mail a@b.co</textarea>`;
    const composer = adapter.findComposer(document)!;
    expect(applyMaskedText(adapter, composer, "mail [EMAIL_1]")).toBe(true);
    expect(adapter.readComposerText(composer)).toBe("mail [EMAIL_1]");
  });

  it("writes contenteditable text and verifies it", () => {
    document.body.innerHTML = `<div id="composer" contenteditable="true" role="textbox">secret a@b.co</div>`;
    const composer = adapter.findComposer(document)!;
    expect(adapter.writeComposerText(composer, "secret [EMAIL_1]")).toBe(true);
    expect(adapter.readComposerText(composer).trim()).toBe("secret [EMAIL_1]");
  });

  it("blocks send when masked rewrite cannot be verified", () => {
    document.body.innerHTML = `<textarea id="composer">mail a@b.co</textarea>`;
    const composer = adapter.findComposer(document)!;
    const outcome = evaluateSubmit(adapter, composer, createMasker());
    expect(outcome.action).toBe("needs-review");
    const broken = {
      writeComposerText: () => false,
    };
    expect(applyMaskedText(broken as never, composer, "mail [EMAIL_1]")).toBe(false);
  });

  it("detects send button clicks via selectors", () => {
    document.body.innerHTML = `<button data-testid="send"><span>Go</span></button>`;
    expect(adapter.isSendButton(document.querySelector("span"))).toBe(true);
  });
});

describe("Shadow DOM review bar", () => {
  afterEach(() => {
    document.getElementById("prompt-aegis-review-host")?.remove();
  });

  it("renders preview, entity summary, and resolves Mask & Send", async () => {
    const bar = createReviewBar({ shadowMode: "open" });
    const pending = bar.show({
      detections: [
        {
          type: "EMAIL",
          start: 0,
          end: 5,
          value: "a@b.co",
          detectorId: "pii.email",
          priority: 45,
        },
        {
          type: "IR_NATIONAL_ID",
          start: 6,
          end: 16,
          value: "0013542419",
          detectorId: "pii.ir-national-id",
          priority: 50,
        },
      ],
      maskedPreview: "سلام [EMAIL_1] / [IR_NATIONAL_ID_1]",
    });

    const shadow = bar.shadowRoot!;
    expect(shadow.querySelector(".aegis-preview")?.textContent).toContain("[EMAIL_1]");
    expect(shadow.querySelector(".aegis-summary")?.textContent).toMatch(/Email|National ID|کد ملی/i);
    expect(shadow.querySelector(".aegis-panel")?.getAttribute("dir")).toBe("ltr");
    expect(shadow.querySelector(".aegis-preview")?.getAttribute("dir")).toBe("auto");

    shadow.querySelectorAll("button").forEach((btn) => {
      if (btn.textContent === "Mask & Send") btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await expect(pending).resolves.toBe("mask-and-send");
    bar.destroy();
  });

  it("requires explicit confirmation for Send Anyway", async () => {
    const bar = createReviewBar({ shadowMode: "open" });
    const pending = bar.show({
      detections: [
        {
          type: "EMAIL",
          start: 0,
          end: 5,
          value: "a@b.co",
          detectorId: "pii.email",
          priority: 45,
        },
      ],
      maskedPreview: "[EMAIL_1]",
    });
    const shadow = bar.shadowRoot!;
    [...shadow.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Send Anyway"))
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(shadow.querySelector(".aegis-confirm")).toBeTruthy();
    [...shadow.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Yes, send unmasked once"))
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect(pending).resolves.toBe("send-anyway");
    bar.destroy();
  });

  it("shows a blocked banner when verification fails", async () => {
    const bar = createReviewBar({ shadowMode: "open" });
    const pending = bar.show({
      detections: [],
      maskedPreview: "",
      blocked: true,
      reason: "Masked text could not be verified.",
    });
    expect(bar.shadowRoot!.querySelector(".aegis-summary")?.textContent).toContain("could not be verified");
    [...bar.shadowRoot!.querySelectorAll("button")]
      .find((b) => b.textContent === "Dismiss")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect(pending).resolves.toBe("dismiss");
    bar.destroy();
  });
});

describe("reversible reply unmasking", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.getElementById("prompt-aegis-unmask-host")?.remove();
  });

  it("reveals and hides placeholders without touching the composer", () => {
    document.body.innerHTML = `
      <textarea id="composer">leave me</textarea>
      <div class="assistant">Contact [EMAIL_1] please</div>
    `;
    const adapter = new TestAdapter();
    const unmasker = createUnmasker(adapter, { shadowMode: "open" });
    unmasker.setMapping({ "[EMAIL_1]": "alice@example.com" });
    unmasker.scan();

    const reply = document.querySelector(".assistant")!;
    expect(reply.textContent).toContain("[EMAIL_1]");
    expect(unmasker.shadowRoot!.querySelector(".aegis-unmask-bar")?.hasAttribute("hidden")).toBe(false);

    unmasker.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="reveal"]')?.click();
    expect(reply.textContent).toContain("alice@example.com");
    unmasker.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="reveal"]')?.click();
    expect(reply.textContent).toContain("[EMAIL_1]");

    expect(adapter.readComposerText(adapter.findComposer(document)!)).toBe("leave me");
    unmasker.destroy();
  });

  it("tolerates formatting drift in model replies", () => {
    expect(unmask("see (email 1) and 【EMAIL-1】", { "[EMAIL_1]": "a@b.co" })).toBe("see a@b.co and a@b.co");
  });
});

describe("chrome.storage.session vault lifecycle", () => {
  beforeEach(() => {
    resetMemoryVaultForTests();
    installChromeSessionMock();
  });

  afterEach(() => {
    resetMemoryVaultForTests();
    vi.unstubAllGlobals();
  });

  it("saves, loads, merges and clears session mappings", async () => {
    const key = vaultStorageKey("https://chatgpt.com/c/abc");
    expect(key).toContain("chatgpt.com");
    await saveVault({ "[EMAIL_1]": "a@b.co" }, key);
    expect(await loadVault(key)).toEqual({ "[EMAIL_1]": "a@b.co" });
    await mergeVault({ "[IPV4_1]": "10.0.0.1" }, key);
    expect(await loadVault(key)).toEqual({ "[EMAIL_1]": "a@b.co", "[IPV4_1]": "10.0.0.1" });
    expect(await sessionVaultSize()).toBe(2);
    await clearVault(key);
    expect(await loadVault(key)).toEqual({});
    expect(await sessionVaultSize()).toBe(0);
  });

  it("clearVault without key removes every vault entry", async () => {
    await saveVault({ "[EMAIL_1]": "a@b.co" }, vaultStorageKey("https://claude.ai/chat/1"));
    await saveVault({ "[JWT_1]": "x.y.z" }, vaultStorageKey("https://gemini.google.com/app"));
    expect(await sessionVaultSize()).toBe(2);
    await clearVault();
    expect(await sessionVaultSize()).toBe(0);
  });
});

describe("paste interception evaluation", () => {
  it("needs review for sensitive clipboard text and allows clean text", () => {
    const masker = createMasker();
    expect(evaluateText('password: "hunter2hunter2"', masker).action).toBe("needs-review");
    expect(evaluateText("explain binary search", masker).action).toBe("allow");
  });
});
