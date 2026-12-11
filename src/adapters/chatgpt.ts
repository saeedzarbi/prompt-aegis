import { BaseAdapter, type AdapterSelectors } from "./base";

export class ChatGptAdapter extends BaseAdapter {
  readonly id = "chatgpt";
  readonly hostnames = ["chatgpt.com"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: ["#prompt-textarea", 'div[contenteditable="true"][role="textbox"]', "form textarea"],
    sendButton: ['button[data-testid="send-button"]', 'button[aria-label="Send prompt"]'],
    response: ['[data-message-author-role="assistant"]'],
  };
}
