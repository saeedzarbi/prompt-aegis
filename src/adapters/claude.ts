import { BaseAdapter, type AdapterSelectors } from "./base";

export class ClaudeAdapter extends BaseAdapter {
  readonly id = "claude";
  readonly hostnames = ["claude.ai"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"][role="textbox"]', "fieldset textarea"],
    sendButton: ['button[aria-label="Send message"]', 'button[aria-label="Send Message"]'],
    response: ["div.font-claude-response", '[data-is-streaming]'],
  };
}
