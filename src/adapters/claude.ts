import { BaseAdapter, type AdapterSelectors } from "./base";

export class ClaudeAdapter extends BaseAdapter {
  readonly id = "claude";
  readonly hostnames = ["claude.ai"] as const;
  /** Claude's composer is ProseMirror — same fail-closed write rules as ChatGPT. */
  protected override readonly requireEditorPipeline = true;
  protected readonly selectors: AdapterSelectors = {
    composer: [
      'div[contenteditable="true"].ProseMirror',
      'div.ProseMirror[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][aria-label*="Write"]',
      'div[contenteditable="true"][aria-label*="Reply"]',
      'div[contenteditable="true"][role="textbox"]',
      "fieldset div[contenteditable=true]",
      "fieldset textarea",
      "div[data-testid='chat-input'] div[contenteditable='true']",
    ],
    sendButton: [
      'button[aria-label="Send message"]',
      'button[aria-label="Send Message"]',
      'button[aria-label="Send"]',
      'button[type="button"][aria-label*="Send"]',
      'button[data-testid="send-button"]',
    ],
    response: [
      "div.font-claude-response",
      "[data-is-streaming]",
      '[data-testid="assistant-message"]',
      ".assistant-message",
      '[class*="assistant"] [class*="markdown"]',
    ],
  };
}
