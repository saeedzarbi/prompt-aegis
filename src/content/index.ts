import { adapterFor } from "../adapters";
import { Masker } from "../core/masker";
import { loadSettings, normalizeSettings, type ExtensionSettings } from "../core/settings";
import { applyMaskedText, commitMask, evaluateSubmit, evaluateText, type GuardOutcome } from "./guard";
import { loadVault, mergeVault, vaultStorageKey } from "./session-vault";
import { createUnmasker } from "./unmasker";
import { createReviewBar } from "./ui/review-bar";

/**
 * Content script entry point.
 *  1. Intercept paste (optional) and submit (Enter / Send).
 *  2. Fail closed when a rewrite cannot be verified.
 *  3. Keep a Shadow DOM review bar for Mask & Send / Edit / Send Anyway.
 *  4. Reveal placeholders in assistant replies from the session vault.
 */

const adapter = adapterFor(new URL(location.href));
const masker = new Masker();
const reviewBar = createReviewBar();
const unmasker = adapter ? createUnmasker(adapter) : null;

let settings: ExtensionSettings = normalizeSettings({});
let bypassOnce = false;
let handling = false;

async function bootstrap(): Promise<void> {
  if (!adapter) return;

  settings = await loadSettings();
  masker.configure({ settings });

  const vault = await loadVault(vaultStorageKey());
  masker.hydrate(vault);
  unmasker?.setMapping(masker.getMapping());
  unmasker?.setEnabled(settings.enabled);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      void (async () => {
        settings = await loadSettings();
        masker.configure({ settings });
        unmasker?.setEnabled(settings.enabled);
      })();
    }
    if (area === "session") {
      void (async () => {
        const next = await loadVault(vaultStorageKey());
        masker.hydrate(next);
        unmasker?.setMapping(masker.getMapping());
      })();
    }
  });

  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("paste", onPaste, true);
}

function onKeyDown(event: KeyboardEvent): void {
  if (!settings.enabled || !adapter) return;
  if (!isSubmitKey(event) || !isInsideComposer(event.target)) return;
  void handleSubmit(event);
}

function onClick(event: MouseEvent): void {
  if (!settings.enabled || !adapter) return;
  if (!adapter.isSendButton(event.target)) return;
  void handleSubmit(event);
}

function onPaste(event: ClipboardEvent): void {
  if (!settings.enabled || !adapter || !settings.interceptPaste || bypassOnce) return;
  if (!isInsideComposer(event.target)) return;
  const pasted = event.clipboardData?.getData("text/plain") ?? "";
  if (!pasted) return;

  const outcome = evaluateText(pasted, masker);
  if (outcome.action !== "needs-review") return;

  event.preventDefault();
  event.stopImmediatePropagation();
  void handlePasteReview(outcome);
}

async function handlePasteReview(outcome: Extract<GuardOutcome, { action: "needs-review" }>): Promise<void> {
  if (!adapter || handling) return;
  handling = true;
  try {
    const action = await reviewBar.show({
      detections: outcome.detections,
      maskedPreview: outcome.maskedText,
      title: "Paste contains sensitive data",
      tone: "warning",
    });

    const composer = adapter.findComposer(document) ?? focusedEditable();
    if (!composer) {
      reviewBar.showBlocked("Composer not found; paste was blocked.");
      return;
    }

    if (action === "mask-and-send" || action === "edit") {
      const committed = commitMask(masker, outcome.originalText);
      const ok = applyMaskedText(adapter, composer, committed.maskedText);
      if (!ok) {
        reviewBar.showBlocked("Could not verify the masked paste in the editor. Nothing was inserted.");
        return;
      }
      await persistVault();
      unmasker?.setMapping(masker.getMapping());
      return;
    }

    if (action === "send-anyway") {
      const ok = applyMaskedText(adapter, composer, outcome.originalText);
      if (!ok) {
        // Fall back to execCommand insertText for paste-anyway.
        composer.focus();
        document.execCommand("insertText", false, outcome.originalText);
      }
      return;
    }
  } finally {
    handling = false;
  }
}

async function handleSubmit(event: Event): Promise<void> {
  if (!adapter || handling) return;

  if (bypassOnce) {
    bypassOnce = false;
    return;
  }

  const composer = adapter.findComposer(document) ?? focusedEditable();
  const outcome = evaluateSubmit(adapter, composer, masker);

  if (outcome.action === "allow") return;

  event.preventDefault();
  event.stopImmediatePropagation();

  if (outcome.action === "blocked") {
    reviewBar.showBlocked(describeBlocked(outcome.reason));
    return;
  }

  handling = true;
  try {
    const action = await reviewBar.show({
      detections: outcome.detections,
      maskedPreview: outcome.maskedText,
      title: "Sensitive data detected",
      tone: "warning",
    });

    if (!composer) {
      reviewBar.showBlocked("Composer not found; send was blocked.");
      return;
    }

    if (action === "mask-and-send") {
      const committed = commitMask(masker, outcome.originalText);
      const ok = applyMaskedText(adapter, composer, committed.maskedText);
      if (!ok) {
        reviewBar.showBlocked("Masked text could not be verified in the composer. Send blocked (fail-closed).");
        return;
      }
      await persistVault();
      unmasker?.setMapping(masker.getMapping());
      // Re-dispatch submit after verification.
      bypassOnce = true;
      requestAnimationFrame(() => {
        if (event instanceof KeyboardEvent) {
          composer.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
          );
        } else {
          const send = findSendNear(composer);
          send?.click();
        }
        // Safety: clear bypass if the site ignored the synthetic event.
        setTimeout(() => {
          bypassOnce = false;
        }, 500);
      });
      return;
    }

    if (action === "edit") {
      const committed = commitMask(masker, outcome.originalText);
      const ok = applyMaskedText(adapter, composer, committed.maskedText);
      if (!ok) {
        reviewBar.showBlocked("Could not write masked text for editing. Send blocked.");
        return;
      }
      await persistVault();
      unmasker?.setMapping(masker.getMapping());
      return;
    }

    if (action === "send-anyway") {
      bypassOnce = true;
      requestAnimationFrame(() => {
        if (event instanceof KeyboardEvent) {
          composer.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
          );
        } else {
          const send = findSendNear(composer);
          send?.click();
        }
        setTimeout(() => {
          bypassOnce = false;
        }, 500);
      });
    }
  } finally {
    handling = false;
  }
}

async function persistVault(): Promise<void> {
  await mergeVault(masker.getMapping(), vaultStorageKey());
}

function describeBlocked(reason: "composer-not-found" | "read-failed" | "write-failed"): string {
  switch (reason) {
    case "composer-not-found":
      return "Composer not found. The page layout may have changed, so nothing was sent.";
    case "read-failed":
      return "Could not read the composer. Send blocked.";
    case "write-failed":
      return "Could not verify masked text in the composer. Send blocked (fail-closed).";
  }
}

function isSubmitKey(event: KeyboardEvent): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey;
}

function isInsideComposer(target: EventTarget | null): boolean {
  if (!adapter || !(target instanceof Node)) return false;
  const composer = adapter.findComposer(document);
  if (!composer) return target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement);
  return composer === target || composer.contains(target);
}

function focusedEditable(): HTMLElement | null {
  const active = document.activeElement;
  if (active instanceof HTMLElement && (active.isContentEditable || active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement)) {
    return active;
  }
  return null;
}

function findSendNear(composer: HTMLElement): HTMLElement | null {
  const root = composer.closest("form") ?? composer.parentElement ?? document.body;
  const candidates = root.querySelectorAll<HTMLElement>("button, [role='button']");
  for (const el of candidates) {
    if (adapter?.isSendButton(el)) return el;
  }
  return null;
}

bootstrap();
