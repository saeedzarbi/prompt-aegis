import { BaseAdapter, type AdapterSelectors } from "./base";

export class GeminiAdapter extends BaseAdapter {
  readonly id = "gemini";
  readonly hostnames = ["gemini.google.com"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: ['rich-textarea div.ql-editor[contenteditable="true"]', 'div[contenteditable="true"][role="textbox"]'],
    sendButton: ['button[aria-label="Send message"]', "button.send-button"],
    response: ["message-content", ".model-response-text"],
  };
}
