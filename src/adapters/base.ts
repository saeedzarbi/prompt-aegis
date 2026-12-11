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
        const proto = composer instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        // Use the native setter so frameworks such as React observe the change.
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(composer, text);
        composer.dispatchEvent(new Event("input", { bubbles: true }));
      } else {
        const selection = composer.ownerDocument.getSelection();
        selection?.selectAllChildren(composer);
        // `insertText` goes through the editor's own input pipeline (ProseMirror, Quill, …).
        composer.ownerDocument.execCommand("insertText", false, text);
      }
    } catch {
      return false;
    }
    // Fail closed: only report success if the new text is verifiably in place.
    return normalizeNewlines(this.readComposerText(composer)).trim() === normalizeNewlines(text).trim();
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
      const el = root.querySelector<HTMLElement>(selector);
      if (el) return el;
    }
    return null;
  }
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
}
