import { BaseAdapter, type AdapterSelectors } from "./base";
import { insertViaEditorPipeline, writeRichEditor } from "./editor-write";

/**
 * ChatGPT uses ProseMirror contenteditables (often more than one in the DOM).
 * Raw `textContent` / `innerText` writes are ignored by ProseMirror's document
 * model, so submit would still send the unmasked prompt. All writes go through
 * the editor input pipeline and are fail-closed on verification.
 */
export class ChatGptAdapter extends BaseAdapter {
  readonly id = "chatgpt";
  readonly hostnames = ["chatgpt.com"] as const;
  protected override readonly requireEditorPipeline = true;

  protected readonly selectors: AdapterSelectors = {
    composer: [
      'div.ProseMirror[contenteditable="true"][aria-label="Ask ChatGPT"]',
      "#prompt-textarea",
      'div[contenteditable="true"]#prompt-textarea',
      'div.ProseMirror[contenteditable="true"]#prompt-textarea',
      "div.ProseMirror#prompt-textarea",
      'div.ProseMirror[contenteditable="true"][role="textbox"]',
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-testid="composer"]',
      'form div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    sendButton: [
      'button[data-testid="send-button"]',
      'button[aria-label="Send prompt"]',
      'button[aria-label="Send message"]',
      'button[data-testid="fruitjuice-send-button"]',
      'form button[type="submit"]',
    ],
    response: [
      '[data-message-author-role="assistant"]',
      'article[data-testid^="conversation-turn"] [data-message-author-role="assistant"]',
      '[data-message-author-role="assistant"] .markdown',
    ],
  };

  override writeComposerText(composer: HTMLElement, text: string): boolean {
    try {
      composer.focus();
      // Prefer the full replace pipeline (selectAll → insertText → paste fallbacks).
      if (writeRichEditor(composer, text)) return true;
      // Fail closed — never claim success from a DOM-only mutation.
      return false;
    } catch {
      return false;
    }
  }

  /** Insert masked paste text through ProseMirror without a raw clipboard commit. */
  insertMaskedPaste(composer: HTMLElement, maskedText: string): boolean {
    try {
      composer.focus();
      return insertViaEditorPipeline(composer, maskedText) || writeRichEditor(composer, maskedText);
    } catch {
      return false;
    }
  }
}
