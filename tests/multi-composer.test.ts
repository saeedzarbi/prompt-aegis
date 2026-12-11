/**
 * @vitest-environment happy-dom
 *
 * Simulates ChatGPT's dual-ProseMirror DOM: a hidden/empty first editor and an
 * active second editor that holds the user's secrets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatGptAdapter } from "../src/adapters/chatgpt";
import { isComposerVisible, pickComposer } from "../src/adapters/base";
import { createMasker } from "../src/core/masker";
import { applyMaskedText, evaluateSubmit, evaluateText } from "../src/content/guard";
import { killEvent } from "../src/content/events";
import { createReviewBar } from "../src/content/ui/review-bar";

function installExecCommandMock(): void {
  document.execCommand = ((commandId: string, _showUI?: boolean, value?: string) => {
    const sel = document.getSelection();
    const active = document.activeElement as HTMLElement | null;
    if (!active) return false;

    if (commandId === "selectAll") {
      const range = document.createRange();
      range.selectNodeContents(active);
      sel?.removeAllRanges();
      sel?.addRange(range);
      return true;
    }

    if (commandId === "delete") {
      if (sel && !sel.isCollapsed) {
        sel.deleteFromDocument();
        return true;
      }
      active.textContent = "";
      return true;
    }

    if (commandId === "insertText" && typeof value === "string") {
      if (sel && !sel.isCollapsed) sel.deleteFromDocument();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(value));
        sel.collapseToEnd();
      } else {
        active.textContent = value;
      }
      active.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
      return true;
    }

    return false;
  }) as typeof document.execCommand;
}

/** Build the live ChatGPT-shaped tree: hidden empty PM + active filled PM + Send. */
function mountDualProseMirror(secretText = "mail a@b.co"): {
  hidden: HTMLElement;
  active: HTMLElement;
  send: HTMLButtonElement;
  form: HTMLFormElement;
} {
  document.body.innerHTML = `
    <form id="chat-form">
      <div id="hidden-wrap" hidden>
        <div class="ProseMirror" contenteditable="true" role="textbox" aria-label="Ask ChatGPT"></div>
      </div>
      <div id="active-wrap">
        <div class="ProseMirror" contenteditable="true" role="textbox" aria-label="Ask ChatGPT">${secretText}</div>
      </div>
      <button type="button" data-testid="send-button">Send</button>
    </form>
  `;
  const composers = document.querySelectorAll<HTMLElement>("div.ProseMirror");
  const hidden = composers[0]!;
  const active = composers[1]!;
  const send = document.querySelector<HTMLButtonElement>('button[data-testid="send-button"]')!;
  const form = document.querySelector<HTMLFormElement>("#chat-form")!;
  return { hidden, active, send, form };
}

describe("multi-composer resolution (ChatGPT dual ProseMirror)", () => {
  const adapter = new ChatGptAdapter();

  beforeEach(() => {
    document.body.innerHTML = "";
    installExecCommandMock();
  });

  afterEach(() => {
    // @ts-expect-error cleanup
    delete document.execCommand;
    document.getElementById("prompt-aegis-review-host")?.remove();
  });

  it("findComposers returns both ProseMirror editors", () => {
    const { hidden, active } = mountDualProseMirror();
    const all = adapter.findComposers(document);
    expect(all).toHaveLength(2);
    expect(all).toContain(hidden);
    expect(all).toContain(active);
  });

  it("rejects the hidden empty composer via visibility", () => {
    const { hidden, active } = mountDualProseMirror();
    expect(isComposerVisible(hidden)).toBe(false);
    expect(isComposerVisible(active)).toBe(true);
  });

  it("findComposer(target) prefers the composer that contains the event target", () => {
    const { hidden, active } = mountDualProseMirror();
    expect(adapter.findComposer(document, active)).toBe(active);
    expect(adapter.findComposer(document, active.firstChild)).toBe(active);
    expect(adapter.findComposer(document)).not.toBe(hidden);
    expect(adapter.findComposer(document)).toBe(active);
  });

  it("findComposer(sendButton) resolves the filled composer inside the same form", () => {
    const { active, send, hidden } = mountDualProseMirror();
    // Blur the editor (Send click moves focus off the composer).
    send.focus();
    expect(document.activeElement).toBe(send);
    const resolved = adapter.findComposer(document, send);
    expect(resolved).toBe(active);
    expect(resolved).not.toBe(hidden);
    expect(adapter.readComposerText(resolved!).trim()).toBe("mail a@b.co");
  });

  it("findComposer(activeElement) prefers the focused second composer", () => {
    const { active } = mountDualProseMirror();
    active.focus();
    expect(adapter.findComposer(document, null)).toBe(active);
  });

  it("Enter in the second composer is intercepted (evaluate + kill)", () => {
    const { active } = mountDualProseMirror();
    active.focus();
    const outcome = evaluateSubmit(adapter, adapter.findComposer(document, active), createMasker());
    expect(outcome.action).toBe("needs-review");

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(event, "target", { value: active });
    // isInsideComposer equivalent: target inside any composer
    const composers = adapter.findComposers(document);
    expect(composers.some((c) => c === active || c.contains(active))).toBe(true);
    killEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("clicking Send reads secrets from the second composer, not the empty first", () => {
    const { active, send, hidden } = mountDualProseMirror("password: hunter2hunter2");
    send.focus();
    const composer = adapter.findComposer(document, send)!;
    expect(composer).toBe(active);
    expect(adapter.readComposerText(hidden).trim()).toBe("");
    const outcome = evaluateSubmit(adapter, composer, createMasker());
    expect(outcome.action).toBe("needs-review");
    if (outcome.action === "needs-review") {
      expect(outcome.originalText).toContain("hunter2hunter2");
    }
  });

  it("paste into the second composer is masked back into the second composer after review", async () => {
    const { active, hidden } = mountDualProseMirror("");
    active.focus();

    const pasted = "mail secret@example.com";
    const outcome = evaluateText(pasted, createMasker());
    expect(outcome.action).toBe("needs-review");
    if (outcome.action !== "needs-review") return;

    // Capture composer at paste time (before review bar blurs focus).
    const pasteTarget = active;
    const resolved = adapter.findComposer(document, pasteTarget)!;
    expect(resolved).toBe(active);

    const bar = createReviewBar({ shadowMode: "open" });
    const pending = bar.show({
      detections: outcome.detections,
      maskedPreview: outcome.maskedText,
      title: "Paste contains sensitive data",
    });
    // Blur editor as the review UI would.
    document.body.focus?.();
    hidden.focus();

    [...bar.shadowRoot!.querySelectorAll("button")]
      .find((btn) => btn.textContent === "Mask & Send")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect(pending).resolves.toBe("mask-and-send");

    const masker = createMasker();
    const committed = masker.mask(outcome.originalText);
    expect(applyMaskedText(adapter, resolved, committed.maskedText)).toBe(true);
    expect(adapter.readComposerText(active).trim()).toBe(committed.maskedText);
    expect(adapter.readComposerText(hidden).trim()).toBe("");
    bar.destroy();
  });

  it("pickComposer ranking: non-empty visible beats empty visible when no target", () => {
    document.body.innerHTML = `
      <div class="ProseMirror" contenteditable="true" role="textbox" aria-label="Ask ChatGPT"></div>
      <div class="ProseMirror" contenteditable="true" role="textbox" aria-label="Ask ChatGPT">mail a@b.co</div>
    `;
    const all = [...document.querySelectorAll<HTMLElement>(".ProseMirror")];
    expect(pickComposer(all, document, null)).toBe(all[1]);
  });
});

describe("isInsideComposer across multiple editors", () => {
  it("treats the second ProseMirror as inside a composer", () => {
    const adapter = new ChatGptAdapter();
    const { active, hidden } = (() => {
      document.body.innerHTML = `
        <div hidden><div class="ProseMirror" contenteditable="true" role="textbox" aria-label="Ask ChatGPT"></div></div>
        <div class="ProseMirror" contenteditable="true" role="textbox" aria-label="Ask ChatGPT">x</div>
      `;
      const list = document.querySelectorAll<HTMLElement>(".ProseMirror");
      return { hidden: list[0]!, active: list[1]! };
    })();

    const composers = adapter.findComposers(document);
    expect(composers.some((c) => c === active || c.contains(active))).toBe(true);
    expect(composers.some((c) => c === hidden || c.contains(hidden))).toBe(true);
    // First match alone would be wrong for paste targeting — findComposer must prefer active.
    expect(adapter.findComposer(document, active)).toBe(active);
  });
});
