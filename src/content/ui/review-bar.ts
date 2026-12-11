import type { Detection } from "../../core/types";
import { summariseDetections } from "../guard";
import { REVIEW_BAR_CSS } from "./review-bar-styles";

export type ReviewAction =
  | "mask-and-send"
  | "edit"
  | "send-anyway"
  | "mask-and-attach"
  | "attach-anyway"
  | "dismiss";

export type ReviewMode = "text" | "file";

export interface ReviewBarPayload {
  detections: readonly Detection[];
  maskedPreview: string;
  title?: string;
  tone?: "info" | "warning" | "danger";
  /** When true, only a dismiss action is shown (blocked / error states). */
  blocked?: boolean;
  reason?: string;
  /** Extra summary line (e.g. filenames) shown above detection counts. */
  detail?: string;
  /** Text composer vs file attachment button labels. */
  mode?: ReviewMode;
  /**
   * File-only: when true, Mask & Attach is hidden (oversized / sensitive binary
   * with nothing to sanitize). Attach Anyway + Cancel remain.
   */
  attachOnly?: boolean;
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

    const reviewMode: ReviewMode = payload.mode ?? "text";
    const panel = document.createElement("div");
    panel.className = "aegis-panel";
    panel.setAttribute("data-tone", payload.tone ?? (payload.blocked ? "danger" : "warning"));
    panel.setAttribute("role", "alertdialog");
    panel.setAttribute("aria-label", "Prompt Aegis review");
    panel.dir = "auto";

    const title = document.createElement("p");
    title.className = "aegis-title";
    title.textContent =
      payload.title ??
      (payload.blocked ? "Send blocked" : reviewMode === "file" ? "Sensitive file attachment" : "Sensitive data detected");
    panel.append(title);

    if (payload.detail) {
      const detail = document.createElement("p");
      detail.className = "aegis-summary";
      detail.textContent = payload.detail;
      panel.append(detail);
    }

    const summary = document.createElement("p");
    summary.className = "aegis-summary";
    if (payload.blocked) {
      summary.textContent = payload.reason ?? "The masked text could not be verified in the composer.";
    } else if (payload.detections.length > 0) {
      summary.textContent = summariseDetections(payload.detections);
    } else if (payload.reason) {
      summary.textContent = payload.reason;
    } else {
      summary.textContent = reviewMode === "file" ? "Attachment requires confirmation." : "";
    }
    if (summary.textContent) panel.append(summary);

    if (!payload.blocked && payload.maskedPreview) {
      const preview = document.createElement("pre");
      preview.className = "aegis-preview";
      preview.textContent = truncate(payload.maskedPreview, reviewMode === "file" ? 1500 : 480);
      panel.append(preview);
    }

    const actions = document.createElement("div");
    actions.className = "aegis-actions";

    if (payload.blocked) {
      actions.append(button("Dismiss", "aegis-btn aegis-btn-primary", () => finish("dismiss")));
    } else if (reviewMode === "file") {
      if (!payload.attachOnly) {
        actions.append(button("Mask & Attach", "aegis-btn aegis-btn-primary", () => finish("mask-and-attach")));
      }
      actions.append(
        button("Attach Anyway", "aegis-btn aegis-btn-danger", () => {
          showAttachAnywayConfirm(panel, finish);
        }),
      );
      actions.append(button("Cancel", "aegis-btn aegis-btn-ghost", () => finish("dismiss")));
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

function showAttachAnywayConfirm(panel: HTMLElement, finish: (action: ReviewAction) => void): void {
  let confirm = panel.querySelector<HTMLElement>(".aegis-confirm");
  if (confirm) return;
  confirm = document.createElement("div");
  confirm.className = "aegis-confirm";
  confirm.textContent = "This will attach the original unmasked file(s) to the AI site. Are you sure?";
  const row = document.createElement("div");
  row.className = "aegis-actions";
  row.append(button("Yes, attach unmasked", "aegis-btn aegis-btn-danger", () => finish("attach-anyway")));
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
