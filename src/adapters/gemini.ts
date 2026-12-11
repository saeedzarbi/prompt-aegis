import { BaseAdapter, type AdapterSelectors } from "./base";

export class GeminiAdapter extends BaseAdapter {
  readonly id = "gemini";
  readonly hostnames = ["gemini.google.com"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: [
      'rich-textarea div.ql-editor[contenteditable="true"]',
      "div.ql-editor[contenteditable=true]",
      'div[contenteditable="true"][aria-label*="prompt"]',
      'div[contenteditable="true"][aria-label*="Enter"]',
      'div[contenteditable="true"][role="textbox"]',
      "rich-textarea [contenteditable=true]",
    ],
    sendButton: [
      'button[aria-label="Send message"]',
      'button[aria-label="Send"]',
      "button.send-button",
      'button[mattooltip*="Send"]',
      'button[aria-label*="Send"]',
    ],
    response: [
      "message-content",
      ".model-response-text",
      "model-response",
      ".response-content",
      '[data-message-author="model"]',
    ],
  };
}
