import { adapterFor } from "../adapters";
import { Masker } from "../core/masker";
import { evaluateSubmit, type GuardOutcome } from "./guard";

/**
 * Content script entry point. Responsibilities:
 *   1. Intercept submit (Enter / send button) in the capture phase and mask the composer.
 *   2. Restore placeholders inside assistant replies.
 * All state lives in this page's memory and disappears when the tab is closed or reloaded.
 */

const adapter = adapterFor(new URL(location.href));
const masker = new Masker();
let enabled = true;

function showNotice(message: string): void {
  const id = "prompt-aegis-notice";
  document.getElementById(id)?.remove();
  const el = document.createElement("div");
  el.id = id;
  el.setAttribute("role", "status");
  el.textContent = `Prompt Aegis: ${message}`;
  el.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:360px;padding:10px 14px;" +
    "border-radius:8px;background:#111827;color:#f9fafb;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px #0006";
  document.body.append(el);
  setTimeout(() => el.remove(), 6000);
}

function describe(outcome: GuardOutcome): string | null {
  switch (outcome.action) {
    case "allow":
      return null;
    case "masked":
      return `masked ${outcome.count} sensitive item(s). Review the prompt, then send again.`;
    case "blocked":
      return `send blocked (${outcome.reason}). The page layout may have changed, so nothing was sent.`;
  }
}

function guard(event: Event): void {
  if (!enabled || !adapter) return;
  const composer = adapter.findComposer(document);
  const outcome = evaluateSubmit(adapter, composer, masker);
  if (outcome.action === "allow") return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const message = describe(outcome);
  if (message) showNotice(message);
}

function isSubmitKey(event: KeyboardEvent): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing;
}

function isInsideComposer(target: EventTarget | null): boolean {
  if (!adapter || !(target instanceof Node)) return false;
  const composer = adapter.findComposer(document);
  // Composer missing: treat any editable target as the composer so we fail closed.
  if (!composer) return target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement);
  return composer.contains(target);
}

function unmaskResponses(): void {
  if (!adapter || masker.size === 0) return;
  for (const node of adapter.findResponseNodes(document)) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const original = n.nodeValue ?? "";
      const restored = masker.unmask(original);
      if (restored !== original) n.nodeValue = restored;
    }
  }
}

function start(): void {
  if (!adapter) return;

  chrome.storage.local.get({ enabled: true }).then((s) => {
    enabled = Boolean(s["enabled"]);
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes["enabled"]) enabled = Boolean(changes["enabled"].newValue);
  });

  document.addEventListener(
    "keydown",
    (event) => {
      if (isSubmitKey(event) && isInsideComposer(event.target)) guard(event);
    },
    true,
  );
  document.addEventListener(
    "click",
    (event) => {
      if (adapter?.isSendButton(event.target)) guard(event);
    },
    true,
  );

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      unmaskResponses();
    });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}

start();
