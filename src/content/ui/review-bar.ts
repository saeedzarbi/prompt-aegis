import { isRtl, t, type ResolvedLanguage } from "../../core/i18n";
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
  setLanguage(lang: ResolvedLanguage): void;
  /** Test helper: closed by default so host pages cannot read the tree. */
  readonly shadowRoot: ShadowRoot | null;
}

const HOST_ID = "prompt-aegis-review-host";

export interface ReviewBarOptions {
  /** Use `open` in unit tests so the tree can be queried. Production uses `closed`. */
  shadowMode?: "open" | "closed";
  language?: ResolvedLanguage;
}

/**
 * Shadow-DOM isolated review banner. Styles come from an attached stylesheet —
 * never inline `style=""` attributes — so host CSS cannot leak in and extension
 * CSP stays free of `unsafe-inline`.
 */
export function createReviewBar(options: ReviewBarOptions = {}): ReviewBarController {
  const mode = options.shadowMode ?? "closed";
  let language: ResolvedLanguage = options.language ?? "en";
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

  function applyDir(panel: HTMLElement): void {
    const rtl = isRtl(language);
    panel.dir = rtl ? "rtl" : "ltr";
    panel.lang = language;
    root!.dir = panel.dir;
    root!.lang = language;
  }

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
    applyDir(panel);

    const title = document.createElement("p");
    title.className = "aegis-title";
    title.textContent =
      payload.title ??
      (payload.blocked
        ? t("reviewBlocked", language)
        : reviewMode === "file"
          ? t("reviewTitleFile", language)
          : t("reviewTitle", language));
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
      summary.textContent = payload.reason ?? t("reviewBlockedReason", language);
    } else if (payload.detections.length > 0) {
      summary.textContent = summariseDetections(payload.detections, language);
    } else if (payload.reason) {
      summary.textContent = payload.reason;
    } else {
      summary.textContent = reviewMode === "file" ? t("fileNeedsConfirm", language) : "";
    }
    if (summary.textContent) panel.append(summary);

    if (!payload.blocked && payload.maskedPreview) {
      const preview = document.createElement("pre");
      preview.className = "aegis-preview";
      preview.dir = "auto";
      preview.textContent = truncate(payload.maskedPreview, reviewMode === "file" ? 1500 : 480);
      panel.append(preview);
    }

    const actions = document.createElement("div");
    actions.className = "aegis-actions";

    if (payload.blocked) {
      actions.append(button(t("dismiss", language), "aegis-btn aegis-btn-primary", () => finish("dismiss")));
    } else if (reviewMode === "file") {
      if (!payload.attachOnly) {
        actions.append(
          button(t("maskAndAttach", language), "aegis-btn aegis-btn-primary", () => finish("mask-and-attach")),
        );
      }
      actions.append(
        button(t("attachAnyway", language), "aegis-btn aegis-btn-danger", () => {
          showAttachAnywayConfirm(panel, finish, language);
        }),
      );
      actions.append(button(t("cancel", language), "aegis-btn aegis-btn-ghost", () => finish("dismiss")));
    } else {
      actions.append(button(t("maskAndSend", language), "aegis-btn aegis-btn-primary", () => finish("mask-and-send")));
      actions.append(button(t("edit", language), "aegis-btn", () => finish("edit")));
      actions.append(
        button(t("sendAnyway", language), "aegis-btn aegis-btn-danger", () => {
          showSendAnywayConfirm(panel, finish, language);
        }),
      );
      actions.append(button(t("cancel", language), "aegis-btn aegis-btn-ghost", () => finish("dismiss")));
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
      title: `Prompt Aegis: ${t("reviewBlocked", language)}`,
      reason: message,
    });
  }

  function destroy(): void {
    if (resolveAction) finish("dismiss");
    hide();
    host?.remove();
  }

  function setLanguage(lang: ResolvedLanguage): void {
    language = lang;
  }

  return {
    show,
    showBlocked,
    hide,
    destroy,
    setLanguage,
    get shadowRoot() {
      return mode === "open" ? shadow : null;
    },
  };
}

function showSendAnywayConfirm(
  panel: HTMLElement,
  finish: (action: ReviewAction) => void,
  language: ResolvedLanguage,
): void {
  let confirm = panel.querySelector<HTMLElement>(".aegis-confirm");
  if (confirm) return;
  confirm = document.createElement("div");
  confirm.className = "aegis-confirm";
  confirm.textContent = t("sendAnywayConfirm", language);
  const row = document.createElement("div");
  row.className = "aegis-actions";
  row.append(button(t("sendAnywayYes", language), "aegis-btn aegis-btn-danger", () => finish("send-anyway")));
  row.append(
    button(t("sendAnywayNo", language), "aegis-btn", () => {
      confirm?.remove();
    }),
  );
  confirm.append(row);
  panel.append(confirm);
}

function showAttachAnywayConfirm(
  panel: HTMLElement,
  finish: (action: ReviewAction) => void,
  language: ResolvedLanguage,
): void {
  let confirm = panel.querySelector<HTMLElement>(".aegis-confirm");
  if (confirm) return;
  confirm = document.createElement("div");
  confirm.className = "aegis-confirm";
  confirm.textContent = t("attachAnywayConfirm", language);
  const row = document.createElement("div");
  row.className = "aegis-actions";
  row.append(button(t("attachAnywayYes", language), "aegis-btn aegis-btn-danger", () => finish("attach-anyway")));
  row.append(
    button(t("attachAnywayNo", language), "aegis-btn", () => {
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
