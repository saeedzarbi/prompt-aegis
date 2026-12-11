import type { SiteAdapter } from "../core/types";
import { ChatGptAdapter } from "./chatgpt";
import { ClaudeAdapter } from "./claude";
import { GeminiAdapter } from "./gemini";

export { BaseAdapter } from "./base";
export { ChatGptAdapter, ClaudeAdapter, GeminiAdapter };

export const adapters: readonly SiteAdapter[] = [new ChatGptAdapter(), new ClaudeAdapter(), new GeminiAdapter()];

export function adapterFor(url: URL): SiteAdapter | null {
  return adapters.find((a) => a.matches(url)) ?? null;
}
