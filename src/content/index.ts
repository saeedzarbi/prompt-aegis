import { adapterFor } from "../adapters";
import { ChatGptAdapter } from "../adapters/chatgpt";
import { resolveLanguage } from "../core/i18n";
import { Masker } from "../core/masker";
import { loadSettings, normalizeSettings, type ExtensionSettings } from "../core/settings";
import { killEvent } from "./events";
import {
  assignFilesToInput,
  buildDataTransfer,
  buildMaskedFiles,
  clearFileInput,
  scanFiles,
  shouldInterceptFilesSync,
} from "./file-guard";
import { applyMaskedText, commitMask, evaluateSubmit, evaluateText, type GuardOutcome } from "./guard";
import { loadVault, mergeVault, vaultStorageKey } from "./session-vault";
import { createUnmasker } from "./unmasker";
import { createReviewBar } from "./ui/review-bar";

/**
 * Content script entry point.
 * Capture-phase listeners attach synchronously BEFORE any await so a storage
 * error can never leave the page unprotected.
 */

const adapter = adapterFor(new URL(location.href));
const masker = new Masker();
const reviewBar = createReviewBar();
const unmasker = adapter ? createUnmasker(adapter) : null;

let settings: ExtensionSettings = normalizeSettings({});
/** Allows exactly one subsequent submit after a verified masked rewrite (or Send Anyway). */
let bypassOnce = false;
let handling = false;

/** One-shot bypass for synthetic `change` on a specific file input. */
const bypassFileInputs = new WeakSet<HTMLInputElement>();
/** One-shot bypass for a synthetic `drop` we re-dispatched. */
let bypassDrop = false;

const CAPTURE: AddEventListenerOptions = { capture: true };

// Attach guards immediately — before any async storage work.
if (adapter) {
  window.addEventListener("keydown", onKeyDown, CAPTURE);
  window.addEventListener("beforeinput", onBeforeInput, CAPTURE);
  window.addEventListener("paste", onPaste, CAPTURE);
  window.addEventListener("click", onPointerLike, CAPTURE);
  window.addEventListener("pointerdown", onPointerLike, CAPTURE);
  window.addEventListener("change", onFileChange, CAPTURE);
  window.addEventListener("drop", onDrop, CAPTURE);
  void bootstrap();
}

async function bootstrap(): Promise<void> {
  if (!adapter) return;

  try {
    settings = await loadSettings();
    masker.configure({ settings });
  } catch {
    settings = normalizeSettings({});
    masker.configure({ settings });
  }

  try {
    const vault = await loadVault(vaultStorageKey());
    masker.hydrate(vault);
    unmasker?.setMapping(masker.getMapping());
  } catch {
    // Vault unavailable — masker starts empty; interception still works.
  }

  unmasker?.setEnabled(settings.enabled);
  applyUiLanguage(settings);

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local") {
        void (async () => {
          try {
            settings = await loadSettings();
            masker.configure({ settings });
            unmasker?.setEnabled(settings.enabled);
            applyUiLanguage(settings);
          } catch {
            // keep previous settings
          }
        })();
      }
      if (area === "session") {
        void (async () => {
          try {
            const next = await loadVault(vaultStorageKey());
            masker.hydrate(next);
            unmasker?.setMapping(masker.getMapping());
          } catch {
            // keep previous vault
          }
        })();
      }
    });
  } catch {
    // storage.onChanged unavailable — popup toggles won't hot-reload; defaults still apply.
  }
}

function applyUiLanguage(next: ExtensionSettings): void {
  const lang = resolveLanguage(next.language);
  reviewBar.setLanguage(lang);
  unmasker?.setLanguage(lang);
}

function onKeyDown(event: Event): void {
  if (!(event instanceof KeyboardEvent)) return;
  if (!settings.enabled || !adapter) return;
  if (!isSubmitKey(event) || !isInsideComposer(event.target)) return;
  interceptSubmit(event);
}

function onBeforeInput(event: Event): void {
  if (!(event instanceof InputEvent)) return;
  if (!settings.enabled || !adapter) return;
  if (!isInsideComposer(event.target)) return;

  if (isSubmitBeforeInput(event)) {
    interceptSubmit(event);
  }
}

function onPointerLike(event: Event): void {
  if (!settings.enabled || !adapter) return;
  if (!adapter.isSendButton(event.target)) return;
  if (event.type === "click" && event.defaultPrevented) return;
  interceptSubmit(event);
}

function onPaste(event: Event): void {
  if (!(event instanceof ClipboardEvent)) return;
  if (!settings.enabled || !adapter) return;
  if (bypassOnce) return;

  // File paste (e.g. OS clipboard file) — before text paste handling.
  const clipFiles = event.clipboardData?.files;
  if (settings.interceptFiles && clipFiles && clipFiles.length > 0) {
    const files = Array.from(clipFiles);
    if (shouldInterceptFilesSync(files)) {
      killEvent(event);
      void handleFileBatchReview(files, {
        kind: "paste",
        target: event.target,
      });
      return;
    }
    // Images-only / passthrough — leave for the page (and optional text paste below).
  }

  if (!settings.interceptPaste) return;
  if (!isInsideComposer(event.target)) return;

  const pasted = event.clipboardData?.getData("text/plain") ?? "";
  if (!pasted) return;

  const outcome = evaluateText(pasted, masker);
  if (outcome.action !== "needs-review") return;

  const composer = adapter.findComposer(document, event.target) ?? focusedEditable();
  killEvent(event);
  void handlePasteReview(outcome, composer);
}

function onFileChange(event: Event): void {
  if (!settings.enabled || !adapter || !settings.interceptFiles) return;
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "file") return;

  if (bypassFileInputs.has(input)) {
    bypassFileInputs.delete(input);
    return;
  }

  const files = input.files ? Array.from(input.files) : [];
  if (files.length === 0) return;
  if (!shouldInterceptFilesSync(files)) return;

  killEvent(event);
  void handleFileBatchReview(files, { kind: "input-change", input });
}

function onDrop(event: Event): void {
  if (!(event instanceof DragEvent)) return;
  if (!settings.enabled || !adapter || !settings.interceptFiles) return;

  if (bypassDrop) {
    bypassDrop = false;
    return;
  }

  const list = event.dataTransfer?.files;
  if (!list || list.length === 0) return;

  const files = Array.from(list);
  if (!shouldInterceptFilesSync(files)) return;

  const dropTarget = event.target;
  killEvent(event);
  void handleFileBatchReview(files, { kind: "drop", dropTarget });
}

type FileDelivery =
  | { kind: "input-change"; input: HTMLInputElement }
  | { kind: "drop"; dropTarget: EventTarget | null }
  | { kind: "paste"; target: EventTarget | null };

async function handleFileBatchReview(files: File[], delivery: FileDelivery): Promise<void> {
  if (!adapter || handling) return;
  handling = true;
  try {
    const batch = await scanFiles(files, masker);

    if (!batch.needsReview) {
      // Clean after sniff (or all passthrough) — deliver originals.
      await deliverFiles(
        files,
        delivery,
        batch.results.every((r) => r.status === "passthrough") ? "passthrough" : "clean",
      );
      return;
    }

    const hasMaskable = batch.results.some((r) => r.status === "needs-mask");
    const action = await reviewBar.show({
      mode: "file",
      attachOnly: !hasMaskable,
      detections: batch.detections,
      maskedPreview: batch.maskedPreview,
      detail: batch.filenames.length > 0 ? `Files: ${batch.filenames.join(", ")}` : undefined,
      reason: batch.summary,
      title: "Sensitive file attachment",
      tone: "warning",
    });

    if (action === "dismiss") {
      if (delivery.kind === "input-change") clearFileInput(delivery.input);
      return;
    }

    if (action === "mask-and-attach") {
      const finalFiles = buildMaskedFiles(batch.results, masker);
      await persistVault();
      unmasker?.setMapping(masker.getMapping());
      await deliverFiles(finalFiles, delivery, "masked");
      return;
    }

    if (action === "attach-anyway") {
      await deliverFiles(files, delivery, "anyway");
    }
  } finally {
    handling = false;
  }
}

async function deliverFiles(
  files: readonly File[],
  delivery: FileDelivery,
  _reason: "clean" | "masked" | "anyway" | "passthrough",
): Promise<void> {
  if (delivery.kind === "input-change") {
    assignFilesToInput(delivery.input, files);
    bypassFileInputs.add(delivery.input);
    delivery.input.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  if (delivery.kind === "drop") {
    const dt = buildDataTransfer(files);
    const target = delivery.dropTarget instanceof EventTarget ? delivery.dropTarget : document;
    bypassDrop = true;
    try {
      const dropEvent = new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      });
      target.dispatchEvent(dropEvent);
    } catch {
      // DragEvent + DataTransfer may be limited; fall back to a visible file input.
      const input = findNearbyFileInput(delivery.dropTarget);
      if (input) {
        assignFilesToInput(input, files);
        bypassFileInputs.add(input);
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
      bypassDrop = false;
    }
    setTimeout(() => {
      bypassDrop = false;
    }, 500);
    return;
  }

  // Paste with files: prefer assigning to a nearby file input; otherwise no-op
  // (raw paste was already killed — user can Mask & Attach into an input if present).
  if (delivery.kind === "paste") {
    const input = findNearbyFileInput(delivery.target);
    if (input) {
      assignFilesToInput(input, files);
      bypassFileInputs.add(input);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
}

function findNearbyFileInput(target: EventTarget | null): HTMLInputElement | null {
  if (target instanceof Element) {
    const scoped = target.closest("form")?.querySelector<HTMLInputElement>('input[type="file"]');
    if (scoped) return scoped;
  }
  return document.querySelector<HTMLInputElement>('input[type="file"]');
}

/**
 * Synchronous gate: decide + kill the event before yielding to the review UI.
 * Re-validates on bypassOnce so a failed ProseMirror write cannot leak.
 */
function interceptSubmit(event: Event): void {
  if (!adapter || handling) {
    if (handling) killEvent(event);
    return;
  }

  const composer = adapter.findComposer(document, event.target) ?? focusedEditable();

  if (bypassOnce) {
    bypassOnce = false;
    const check = composer
      ? evaluateSubmit(adapter, composer, masker)
      : { action: "blocked" as const, reason: "composer-not-found" as const };
    if (check.action === "allow") {
      return;
    }
    killEvent(event);
    reviewBar.showBlocked(
      check.action === "blocked"
        ? describeBlocked(check.reason)
        : "Composer still contains sensitive data after masking. Send blocked (fail-closed).",
    );
    return;
  }

  const outcome = evaluateSubmit(adapter, composer, masker);
  if (outcome.action === "allow") return;

  killEvent(event);

  if (outcome.action === "blocked") {
    reviewBar.showBlocked(describeBlocked(outcome.reason));
    return;
  }

  void handleSubmitReview(outcome, composer, event);
}

async function handlePasteReview(
  outcome: Extract<GuardOutcome, { action: "needs-review" }>,
  composer: HTMLElement | null,
): Promise<void> {
  if (!adapter || handling) return;
  handling = true;
  try {
    const action = await reviewBar.show({
      detections: outcome.detections,
      maskedPreview: outcome.maskedText,
      title: "Paste contains sensitive data",
      tone: "warning",
    });

    if (!composer) {
      reviewBar.showBlocked("Composer not found; paste was blocked.");
      return;
    }

    if (action === "mask-and-send" || action === "edit") {
      const committed = commitMask(masker, outcome.originalText);
      const ok = insertMaskedIntoComposer(composer, committed.maskedText);
      if (!ok) {
        reviewBar.showBlocked("Could not verify the masked paste in the editor. Nothing was inserted.");
        return;
      }
      if (evaluateText(adapter.readComposerText(composer), masker).action !== "allow") {
        reviewBar.showBlocked("Editor still reports sensitive data after paste mask. Fail-closed.");
        return;
      }
      await persistVault();
      unmasker?.setMapping(masker.getMapping());
      return;
    }

    if (action === "send-anyway") {
      const ok = insertMaskedIntoComposer(composer, outcome.originalText);
      if (!ok) {
        reviewBar.showBlocked("Could not insert paste text into the editor.");
      }
    }
  } finally {
    handling = false;
  }
}

async function handleSubmitReview(
  outcome: Extract<GuardOutcome, { action: "needs-review" }>,
  composer: HTMLElement | null,
  sourceEvent: Event,
): Promise<void> {
  if (!adapter) return;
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
      const verify = evaluateSubmit(adapter, composer, masker);
      if (verify.action !== "allow") {
        reviewBar.showBlocked("Editor state still contains sensitive data after mask. Send blocked (fail-closed).");
        return;
      }
      await persistVault();
      unmasker?.setMapping(masker.getMapping());
      queueVerifiedSend(composer, sourceEvent);
      return;
    }

    if (action === "edit") {
      const committed = commitMask(masker, outcome.originalText);
      const ok = applyMaskedText(adapter, composer, committed.maskedText);
      if (!ok) {
        reviewBar.showBlocked("Could not write masked text for editing. Send blocked.");
        return;
      }
      const verify = evaluateSubmit(adapter, composer, masker);
      if (verify.action !== "allow") {
        reviewBar.showBlocked("Editor state still contains sensitive data after mask. Fail-closed.");
        return;
      }
      await persistVault();
      unmasker?.setMapping(masker.getMapping());
      return;
    }

    if (action === "send-anyway") {
      bypassOnce = true;
      queueVerifiedSend(composer, sourceEvent);
    }
  } finally {
    handling = false;
  }
}

function insertMaskedIntoComposer(composer: HTMLElement, text: string): boolean {
  if (!adapter) return false;
  if (adapter instanceof ChatGptAdapter) {
    return adapter.insertMaskedPaste(composer, text);
  }
  return applyMaskedText(adapter, composer, text);
}

function queueVerifiedSend(composer: HTMLElement, sourceEvent: Event): void {
  bypassOnce = true;
  requestAnimationFrame(() => {
    if (sourceEvent instanceof KeyboardEvent || sourceEvent instanceof InputEvent) {
      composer.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }),
      );
    } else {
      findSendNear(composer)?.click();
    }
    setTimeout(() => {
      bypassOnce = false;
    }, 800);
  });
}

async function persistVault(): Promise<void> {
  try {
    await mergeVault(masker.getMapping(), vaultStorageKey());
  } catch {
    // In-memory masker mapping still works for this tab.
  }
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

function isSubmitBeforeInput(event: InputEvent): boolean {
  return event.inputType === "insertParagraph";
}

function isInsideComposer(target: EventTarget | null): boolean {
  if (!adapter || !(target instanceof Node)) return false;
  const composers = adapter.findComposers(document);
  if (composers.length === 0) {
    return target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement);
  }
  return composers.some((composer) => composer === target || composer.contains(target));
}

function focusedEditable(): HTMLElement | null {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    (active.isContentEditable || active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement)
  ) {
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
