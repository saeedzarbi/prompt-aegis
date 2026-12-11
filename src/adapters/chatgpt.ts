import { BaseAdapter, type AdapterSelectors } from "./base";

export class ChatGptAdapter extends BaseAdapter {
  readonly id = "chatgpt";
  readonly hostnames = ["chatgpt.com"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: [
      "#prompt-textarea",
      'div[contenteditable="true"]#prompt-textarea',
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-testid="composer"]',
      'form div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][role="textbox"]',
      "form textarea",
      'textarea[name="prompt-textarea"]',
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
      '[data-testid="conversation-turn-"] [data-message-author-role="assistant"]',
      'article[data-testid^="conversation-turn"] [data-message-author-role="assistant"]',
    ],
  };
}
