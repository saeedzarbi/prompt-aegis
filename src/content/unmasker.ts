import { isRtl, t, type ResolvedLanguage } from "../core/i18n";
import { textContainsMappedPlaceholder, unmask } from "../core/masker";
import type { Mapping, SiteAdapter } from "../core/types";
import { REVIEW_BAR_CSS } from "./ui/review-bar-styles";

const HOST_ID = "prompt-aegis-unmask-host";
const MARK_ATTR = "data-aegis-unmask";

export interface UnmaskerController {
  setMapping(mapping: Mapping): void;
  setEnabled(enabled: boolean): void;
  setLanguage(lang: ResolvedLanguage): void;
  scan(): void;
  destroy(): void;
  /** Present when constructed with `shadowMode: "open"` (tests). */
  readonly shadowRoot: ShadowRoot | null;
}

export interface UnmaskerOptions {
  shadowMode?: "open" | "closed";
  language?: ResolvedLanguage;
}

/**
 * Observe assistant replies for `[TYPE_N]` placeholders and offer a local
 * Reveal / Hide + Copy Unmasked toolbar. The toolbar is shown only when at
 * least one mapped placeholder is present in an assistant reply on the page.
 */
export function createUnmasker(adapter: SiteAdapter, options: UnmaskerOptions = {}): UnmaskerController {
  const mode = options.shadowMode ?? "closed";
  let mapping: Mapping = Object.create(null) as Mapping;
  let enabled = true;
  let revealed = false;
  let language: ResolvedLanguage = options.language ?? "en";
  const maskedSnapshots = new WeakMap<Text, string>();
  const unmaskedSnapshots = new WeakMap<Text, string>();

  const host = document.createElement("div");
  host.id = HOST_ID;
  document.documentElement.append(host);
  const shadow = host.attachShadow({ mode });
  ensureStyles(shadow);

  const bar = document.createElement("div");
  bar.className = "aegis-unmask-bar";
  bar.hidden = true;
  bar.setAttribute("hidden", "");
  applyBarDir();

  const revealBtn = document.createElement("button");
  revealBtn.type = "button";
  revealBtn.className = "aegis-btn";
  revealBtn.dataset.action = "reveal";
  revealBtn.textContent = t("revealOriginals", language);
  revealBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    revealed = !revealed;
    applyRevealState();
    revealBtn.textContent = revealed ? t("hideOriginals", language) : t("revealOriginals", language);
  });

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "aegis-btn";
  copyBtn.dataset.action = "copy";
  copyBtn.textContent = t("copyUnmasked", language);
  copyBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void copyUnmasked();
  });

  bar.append(revealBtn, copyBtn);
  shadow.append(bar);

  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      scan();
    });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  function applyBarDir(): void {
    bar.dir = isRtl(language) ? "rtl" : "ltr";
    bar.lang = language;
  }

  function refreshLabels(): void {
    revealBtn.textContent = revealed ? t("hideOriginals", language) : t("revealOriginals", language);
    copyBtn.textContent = t("copyUnmasked", language);
    applyBarDir();
  }

  function setMapping(next: Mapping): void {
    mapping = next;
    scan();
  }

  function setEnabled(next: boolean): void {
    enabled = next;
    if (!enabled) {
      revealed = false;
      restoreAllMasked();
      setBarVisible(false);
    } else {
      scan();
    }
  }

  function setLanguage(lang: ResolvedLanguage): void {
    language = lang;
    refreshLabels();
  }

  function setBarVisible(visible: boolean): void {
    bar.hidden = !visible;
    if (visible) bar.removeAttribute("hidden");
    else bar.setAttribute("hidden", "");
  }

  function isAssistantReply(el: HTMLElement): boolean {
    // Never treat the composer (or anything inside it) as an assistant reply.
    const composer = adapter.findComposer(document);
    if (composer && (el === composer || composer.contains(el))) return false;
    return true;
  }

  function scan(): void {
    if (!enabled || Object.keys(mapping).length === 0) {
      setBarVisible(false);
      return;
    }

    let foundInReply = false;
    for (const container of adapter.findResponseNodes(document)) {
      if (!isAssistantReply(container)) continue;

      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const textNode = node as Text;
        const current = textNode.nodeValue ?? "";
        if (!current) continue;

        // Only act on placeholders that resolve via the active session mapping.
        const baseline = maskedSnapshots.get(textNode) ?? current;
        const hasMapped =
          textContainsMappedPlaceholder(current, mapping) || textContainsMappedPlaceholder(baseline, mapping);
        if (!hasMapped) continue;

        foundInReply = true;
        const masked = textContainsMappedPlaceholder(current, mapping) ? current : baseline;
        const restored = unmask(masked, mapping);
        maskedSnapshots.set(textNode, masked);
        unmaskedSnapshots.set(textNode, restored);

        if (!textNode.parentElement?.hasAttribute(MARK_ATTR)) {
          textNode.parentElement?.setAttribute(MARK_ATTR, "1");
        }

        const desired = revealed ? restored : masked;
        if (textNode.nodeValue !== desired) textNode.nodeValue = desired;
      }
    }

    setBarVisible(foundInReply);
    if (!foundInReply) {
      revealed = false;
      revealBtn.textContent = t("revealOriginals", language);
    }
  }

  function applyRevealState(): void {
    for (const container of adapter.findResponseNodes(document)) {
      if (!isAssistantReply(container)) continue;
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const textNode = node as Text;
        const masked = maskedSnapshots.get(textNode);
        const restored = unmaskedSnapshots.get(textNode);
        if (!masked || !restored) continue;
        textNode.nodeValue = revealed ? restored : masked;
      }
    }
  }

  function restoreAllMasked(): void {
    for (const container of adapter.findResponseNodes(document)) {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const textNode = node as Text;
        const masked = maskedSnapshots.get(textNode);
        if (masked && textNode.nodeValue !== masked) textNode.nodeValue = masked;
      }
    }
  }

  async function copyUnmasked(): Promise<void> {
    const chunks: string[] = [];
    for (const container of adapter.findResponseNodes(document)) {
      if (!isAssistantReply(container)) continue;
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const textNode = node as Text;
        const restored = unmaskedSnapshots.get(textNode);
        if (restored) chunks.push(restored);
      }
    }
    const text = chunks.join("");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = t("copied", language);
      setTimeout(() => {
        copyBtn.textContent = t("copyUnmasked", language);
      }, 1500);
    } catch {
      copyBtn.textContent = t("copyFailed", language);
      setTimeout(() => {
        copyBtn.textContent = t("copyUnmasked", language);
      }, 1500);
    }
  }

  function destroy(): void {
    observer.disconnect();
    restoreAllMasked();
    host.remove();
  }

  return {
    setMapping,
    setEnabled,
    setLanguage,
    scan,
    destroy,
    get shadowRoot() {
      return mode === "open" ? shadow : null;
    },
  };
}

function ensureStyles(shadow: ShadowRoot): void {
  if (shadow.querySelector("style[data-aegis-style]")) return;
  if ("adoptedStyleSheets" in shadow && typeof CSSStyleSheet !== "undefined") {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(REVIEW_BAR_CSS);
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
      return;
    } catch {
      // Fall through.
    }
  }
  const style = document.createElement("style");
  style.setAttribute("data-aegis-style", "true");
  style.textContent = REVIEW_BAR_CSS;
  shadow.append(style);
}
