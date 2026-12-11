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

  findComposers(root: ParentNode): HTMLElement[] {
    const seen = new Set<HTMLElement>();
    const out: HTMLElement[] = [];
    for (const selector of this.selectors.composer) {
      for (const el of root.querySelectorAll<HTMLElement>(selector)) {
        if (!isUsableComposer(el) || seen.has(el)) continue;
        seen.add(el);
        out.push(el);
      }
    }
    return out;
  }

  findComposer(root: ParentNode, target?: EventTarget | null): HTMLElement | null {
    const composers = this.findComposers(root);
    if (composers.length === 0) return null;
    return pickComposer(composers, root, target);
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
}

/**
 * Rank composers so ChatGPT's dual-ProseMirror layout (hidden empty + active filled)
 * resolves to the editor the user is actually using.
 */
export function pickComposer(
  composers: readonly HTMLElement[],
  root: ParentNode,
  target?: EventTarget | null,
): HTMLElement | null {
  if (composers.length === 0) return null;

  // a. Matching composer that equals or contains `target`.
  if (target instanceof Node) {
    const hit = composers.find((c) => c === target || c.contains(target));
    if (hit) return hit;

    // b. Target inside a <form> (e.g. Send button) → visible composer in that form.
    const form = target instanceof Element ? target.closest("form") : null;
    if (form) {
      const inForm = composers.filter((c) => form.contains(c) && isComposerVisible(c));
      const withText = inForm.find((c) => readEditableText(c).trim().length > 0);
      if (withText) return withText;
      if (inForm[0]) return inForm[0];
    }
  }

  // c. Matching composer that equals or contains document.activeElement.
  const doc = ownerDocument(root);
  const active = doc?.activeElement ?? null;
  if (active instanceof Node) {
    const focused = composers.find((c) => c === active || c.contains(active));
    if (focused) return focused;
  }

  const visible = composers.filter((c) => isComposerVisible(c));

  // d. Visible matching composer with non-empty text.
  const withText = visible.find((c) => readEditableText(c).trim().length > 0);
  if (withText) return withText;

  // e. Any visible matching composer.
  if (visible[0]) return visible[0];

  // f. Fallback: first usable match (jsdom / no layout rects).
  return composers[0] ?? null;
}

export function isComposerVisible(el: HTMLElement): boolean {
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el.hasAttribute("hidden")) return false;
  if (el.closest("[hidden], [aria-hidden='true']")) return false;

  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (style) {
    if (style.display === "none" || style.visibility === "hidden") return false;
    const opacity = Number.parseFloat(style.opacity || "1");
    if (opacity === 0) return false;
  }

  const rect = el.getBoundingClientRect();
  // Real browsers report non-zero layout on the page; jsdom/happy-dom often report 0×0
  // for everything — only enforce rect size when the document has real layout info.
  if (documentHasNonZeroLayout(el.ownerDocument)) {
    return rect.width > 0 && rect.height > 0;
  }
  return true;
}

function documentHasNonZeroLayout(doc: Document): boolean {
  const root = doc.documentElement;
  if (!root) return false;
  const rect = root.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) return true;
  const body = doc.body;
  if (!body) return false;
  const bodyRect = body.getBoundingClientRect();
  return bodyRect.width > 0 || bodyRect.height > 0;
}

function ownerDocument(root: ParentNode): Document | null {
  if (root instanceof Document) return root;
  if (root instanceof Element) return root.ownerDocument;
  return null;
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
