import type { SiteAdapter } from "../core/types";

export interface AdapterSelectors {
  /** Candidate selectors for the prompt composer, most specific first. */
  composer: readonly string[];
  /** Candidate selectors for the send button. */
  sendButton: readonly string[];
  /** Candidate selectors for assistant reply containers. */
  response: readonly string[];
}

function isTextControl(el: HTMLElement): el is HTMLTextAreaElement | HTMLInputElement {
  return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
}

/**
 * Shared behaviour for site adapters. Concrete adapters only declare hostnames and
 * selector lists, which keeps the fragile, site-specific surface tiny and reviewable.
 *
 * Selector lists are tried in order. Prefer stable hooks (`aria-label`, `data-testid`,
 * `role`) over generated class names.
 */
export abstract class BaseAdapter implements SiteAdapter {
  abstract readonly id: string;
  abstract readonly hostnames: readonly string[];
  protected abstract readonly selectors: AdapterSelectors;

  matches(url: URL): boolean {
    return url.protocol === "https:" && this.hostnames.includes(url.hostname);
  }

  findComposer(root: ParentNode): HTMLElement | null {
    return this.firstVisible(root, this.selectors.composer);
  }

  readComposerText(composer: HTMLElement): string {
    if (isTextControl(composer)) return composer.value;
    // `innerText` preserves line breaks produced by block elements in rich editors.
    return composer.innerText ?? composer.textContent ?? "";
  }

  writeComposerText(composer: HTMLElement, text: string): boolean {
    try {
      composer.focus();
      if (isTextControl(composer)) {
        writeTextControl(composer, text);
      } else {
        writeRichEditor(composer, text);
      }
    } catch {
      return false;
    }
    // Fail closed: only report success if the new text is verifiably in place.
    return textsMatch(this.readComposerText(composer), text);
  }

  isSendButton(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return this.selectors.sendButton.some((selector) => target.closest(selector) !== null);
  }

  findResponseNodes(root: ParentNode): HTMLElement[] {
    const nodes = new Set<HTMLElement>();
    for (const selector of this.selectors.response) {
      root.querySelectorAll<HTMLElement>(selector).forEach((el) => nodes.add(el));
    }
    return [...nodes];
  }

  protected firstVisible(root: ParentNode, selectors: readonly string[]): HTMLElement | null {
    for (const selector of selectors) {
      for (const el of root.querySelectorAll<HTMLElement>(selector)) {
        if (isUsableComposer(el)) return el;
      }
    }
    return null;
  }
}

function isUsableComposer(el: HTMLElement): boolean {
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    return !el.disabled && !el.readOnly;
  }
  return el.isContentEditable;
}

function writeTextControl(composer: HTMLTextAreaElement | HTMLInputElement, text: string): void {
  const proto = composer instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  // Use the native setter so frameworks such as React observe the change.
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(composer, text);
  composer.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertReplacementText", data: text }));
  composer.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Replace contenteditable / ProseMirror / Quill contents through the editor input
 * pipeline so framework state stays in sync. Strategies are tried until verification
 * would pass; the caller still re-reads and fail-closes if none stick.
 */
function writeRichEditor(composer: HTMLElement, text: string): void {
  const doc = composer.ownerDocument;
  composer.focus();

  if (tryInsertText(doc, composer, text)) return;
  if (tryRangeReplace(doc, composer, text)) return;

  // Last resort: direct DOM write + synthetic InputEvent. Framework editors may
  // ignore this; verification then fails and the guard blocks (fail-closed).
  // Prefer plain text nodes so `innerText` / `textContent` round-trip cleanly
  // in both browsers and jsdom/happy-dom test environments.
  composer.textContent = "";
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    composer.append(doc.createTextNode(line));
    if (index < lines.length - 1) composer.append(doc.createElement("br"));
  });
  composer.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      cancelable: true,
      inputType: "insertReplacementText",
      data: text,
    }),
  );
}

function tryInsertText(doc: Document, composer: HTMLElement, text: string): boolean {
  if (typeof doc.execCommand !== "function") return false;
  try {
    const selection = doc.getSelection();
    if (!selection) return false;
    selection.selectAllChildren(composer);
    const ok = doc.execCommand("insertText", false, text);
    return Boolean(ok) && textsMatch(readElementText(composer), text);
  } catch {
    return false;
  }
}

function tryRangeReplace(doc: Document, composer: HTMLElement, text: string): boolean {
  if (typeof doc.execCommand !== "function") return false;
  try {
    const selection = doc.getSelection();
    if (!selection) return false;
    const range = doc.createRange();
    range.selectNodeContents(composer);
    selection.removeAllRanges();
    selection.addRange(range);
    doc.execCommand("delete", false);
    const ok = doc.execCommand("insertText", false, text);
    if (ok && textsMatch(readElementText(composer), text)) return true;

    // Quill / some Lexical builds respond better to beforeinput+input with a selection.
    selection.selectAllChildren(composer);
    composer.dispatchEvent(
      new InputEvent("beforeinput", {
        bubbles: true,
        cancelable: true,
        inputType: "insertFromPaste",
        data: text,
      }),
    );
    return Boolean(doc.execCommand("insertText", false, text)) && textsMatch(readElementText(composer), text);
  } catch {
    return false;
  }
}

function readElementText(composer: HTMLElement): string {
  if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) return composer.value;
  return composer.innerText ?? composer.textContent ?? "";
}

export function textsMatch(actual: string, expected: string): boolean {
  return normalizeNewlines(actual).trim() === normalizeNewlines(expected).trim();
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
}
