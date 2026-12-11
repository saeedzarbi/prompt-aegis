import type { SiteAdapter } from "../core/types";
import { readEditableText, writeRichEditor, writeTextControl } from "./editor-write";
import { textsMatch } from "./text-utils";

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

  /**
   * When true (ChatGPT / ProseMirror), never fall back to raw DOM mutation.
   * A DOM-only write can pass visual verification while the editor still submits
   * its internal unmasked document.
   */
  protected readonly requireEditorPipeline: boolean = false;

  matches(url: URL): boolean {
    return url.protocol === "https:" && this.hostnames.includes(url.hostname);
  }

  findComposer(root: ParentNode): HTMLElement | null {
    return this.firstVisible(root, this.selectors.composer);
  }

  readComposerText(composer: HTMLElement): string {
    return readEditableText(composer);
  }

  writeComposerText(composer: HTMLElement, text: string): boolean {
    try {
      composer.focus();
      if (isTextControl(composer)) {
        return writeTextControl(composer, text);
      }
      if (writeRichEditor(composer, text)) return true;
      if (this.requireEditorPipeline) {
        // Fail closed: ProseMirror must accept the edit through its input pipeline.
        return false;
      }
      return writeDomFallback(composer, text);
    } catch {
      return false;
    }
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

/** Test-environment / non-framework fallback. Not used when `requireEditorPipeline` is set. */
function writeDomFallback(composer: HTMLElement, text: string): boolean {
  const doc = composer.ownerDocument;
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
  return textsMatch(readEditableText(composer), text);
}

export { textsMatch } from "./text-utils";
