import type { Detection } from "../../core/types";
import { summariseDetections } from "../guard";
import { REVIEW_BAR_CSS } from "./review-bar-styles";

export type ReviewAction = "mask-and-send" | "edit" | "send-anyway" | "dismiss";

export interface ReviewBarPayload {
  detections: readonly Detection[];
  maskedPreview: string;
  title?: string;
  tone?: "info" | "warning" | "danger";
  /** When true, only a dismiss action is shown (blocked / error states). */
  blocked?: boolean;
  reason?: string;
}

export interface ReviewBarController {
  show(payload: ReviewBarPayload): Promise<ReviewAction>;
  showBlocked(message: string): void;
  hide(): void;
  destroy(): void;
  /** Test helper: closed by default so host pages cannot read the tree. */
  readonly shadowRoot: ShadowRoot | null;
}

const HOST_ID = "prompt-aegis-review-host";

export interface ReviewBarOptions {
  /** Use `open` in unit tests so the tree can be queried. Production uses `closed`. */
  shadowMode?: "open" | "closed";
}

/**
 * Shadow-DOM isolated review banner. Styles come from an attached stylesheet —
 * never inline `style=""` attributes — so host CSS cannot leak in and extension
 * CSP stays free of `unsafe-inline`.
 */
export function createReviewBar(options: ReviewBarOptions = {}): ReviewBarController {
  const mode = options.shadowMode ?? "closed";
  let host = document.getElementById(HOST_ID) as HTMLElement | null;
  if (!host) {
    host = document.createElement("div");
    host.id = HOST_ID;
    document.documentElement.append(host);
  }

  const shadow = host.shadowRoot ?? host.attachShadow({ mode });
  ensureStyles(shadow);

  let root = shadow.querySelector<HTMLElement>(".aegis-root");
  if (!root) {
    root = document.createElement("div");
    root.className = "aegis-root";
    root.hidden = true;
    shadow.append(root);
  }

  let resolveAction: ((action: ReviewAction) => void) | null = null;

  function hide(): void {
    root!.hidden = true;
    root!.replaceChildren();
    resolveAction = null;
  }

  function finish(action: ReviewAction): void {
    const resolve = resolveAction;
    hide();
    resolve?.(action);
  }

  function show(payload: ReviewBarPayload): Promise<ReviewAction> {
    if (resolveAction) finish("dismiss");

    const panel = document.createElement("div");
    panel.className = "aegis-panel";
    panel.setAttribute("data-tone", payload.tone ?? (payload.blocked ? "danger" : "warning"));
    panel.setAttribute("role", "alertdialog");
    panel.setAttribute("aria-label", "Prompt Aegis review");
    panel.dir = "auto";

    const title = document.createElement("p");
    title.className = "aegis-title";
    title.textContent = payload.title ?? (payload.blocked ? "Send blocked" : "Sensitive data detected");
    panel.append(title);

    const summary = document.createElement("p");
    summary.className = "aegis-summary";
    if (payload.blocked) {
      summary.textContent = payload.reason ?? "The masked text could not be verified in the composer.";
    } else {
      summary.textContent = summariseDetections(payload.detections);
    }
    panel.append(summary);

    if (!payload.blocked) {
      const preview = document.createElement("pre");
      preview.className = "aegis-preview";
      preview.textContent = truncate(payload.maskedPreview, 480);
      panel.append(preview);
    }

    const actions = document.createElement("div");
    actions.className = "aegis-actions";

    if (payload.blocked) {
      actions.append(button("Dismiss", "aegis-btn aegis-btn-primary", () => finish("dismiss")));
    } else {
      actions.append(button("Mask & Send", "aegis-btn aegis-btn-primary", () => finish("mask-and-send")));
      actions.append(button("Edit", "aegis-btn", () => finish("edit")));
      actions.append(
        button("Send Anyway (once)", "aegis-btn aegis-btn-danger", () => {
          showSendAnywayConfirm(panel, finish);
        }),
      );
      actions.append(button("Cancel", "aegis-btn aegis-btn-ghost", () => finish("dismiss")));
    }

    panel.append(actions);
    root!.replaceChildren(panel);
    root!.hidden = false;

    return new Promise<ReviewAction>((resolve) => {
      resolveAction = resolve;
    });
  }

  function showBlocked(message: string): void {
    void show({
      detections: [],
      maskedPreview: "",
      blocked: true,
      tone: "danger",
      title: "Prompt Aegis: send blocked",
      reason: message,
    });
  }

  function destroy(): void {
    if (resolveAction) finish("dismiss");
    hide();
    host?.remove();
  }

  return {
    show,
    showBlocked,
    hide,
    destroy,
    get shadowRoot() {
      return mode === "open" ? shadow : null;
    },
  };
}

function showSendAnywayConfirm(panel: HTMLElement, finish: (action: ReviewAction) => void): void {
  let confirm = panel.querySelector<HTMLElement>(".aegis-confirm");
  if (confirm) return;
  confirm = document.createElement("div");
  confirm.className = "aegis-confirm";
  confirm.textContent = "This will send the original unmasked text to the AI site once. Are you sure?";
  const row = document.createElement("div");
  row.className = "aegis-actions";
  row.append(button("Yes, send unmasked once", "aegis-btn aegis-btn-danger", () => finish("send-anyway")));
  row.append(
    button("No, keep reviewing", "aegis-btn", () => {
      confirm?.remove();
    }),
  );
  confirm.append(row);
  panel.append(confirm);
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = className;
  btn.textContent = label;
  btn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClick();
  });
  return btn;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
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
      // Fall through to <style> element.
    }
  }
  const style = document.createElement("style");
  style.setAttribute("data-aegis-style", "true");
  style.textContent = REVIEW_BAR_CSS;
  shadow.append(style);
}
