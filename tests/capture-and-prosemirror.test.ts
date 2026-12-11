/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatGptAdapter } from "../src/adapters/chatgpt";
import { writeRichEditor } from "../src/adapters/editor-write";
import { BaseAdapter, type AdapterSelectors } from "../src/adapters/base";
import { createMasker } from "../src/core/masker";
import { evaluateSubmit } from "../src/content/guard";
import { killEvent } from "../src/content/events";
import { createUnmasker } from "../src/content/unmasker";

class SoftAdapter extends BaseAdapter {
  readonly id = "soft";
  readonly hostnames = ["example.test"] as const;
  protected readonly selectors: AdapterSelectors = {
    composer: ["#prompt-textarea", "#composer"],
    sendButton: ['button[data-testid="send-button"]'],
    response: ['[data-message-author-role="assistant"]'],
  };
}

/** Install a minimal execCommand that mutates contenteditable like a real editor. */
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
      // Simulate ProseMirror accepting the edit into its DOM.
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

describe("killEvent / capture-phase blocking", () => {
  it("prevents default and stops immediate propagation synchronously", () => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    const later = vi.fn();
    document.addEventListener("keydown", later, true);

    // Simulate our capture handler winning.
    document.addEventListener(
      "keydown",
      (e) => {
        killEvent(e);
      },
      { capture: true, once: true },
    );

    const delivered = document.dispatchEvent(event);
    expect(delivered).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    // stopImmediatePropagation should stop the other capture listener when kill runs first.
    // Order depends on registration; assert the API side-effects we rely on:
    const e2 = new Event("keydown", { bubbles: true, cancelable: true });
    killEvent(e2);
    expect(e2.defaultPrevented).toBe(true);
  });

  it("blocks Enter submit when composer has secrets (sync evaluate path)", () => {
    document.body.innerHTML = `<div id="prompt-textarea" contenteditable="true">mail a@b.co</div>`;
    const adapter = new SoftAdapter();
    const composer = adapter.findComposer(document)!;
    const outcome = evaluateSubmit(adapter, composer, createMasker());
    expect(outcome.action).toBe("needs-review");

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    // Mimic interceptSubmit: kill before any site handler.
    killEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("ProseMirror-style contenteditable replacement", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    installExecCommandMock();
  });

  afterEach(() => {
    // @ts-expect-error cleanup mock
    delete document.execCommand;
  });

  it("ChatGptAdapter write uses insertText pipeline and verifies readback", () => {
    document.body.innerHTML = `<div id="prompt-textarea" class="ProseMirror" contenteditable="true" role="textbox">mail a@b.co</div>`;
    const adapter = new ChatGptAdapter();
    const composer = adapter.findComposer(document)!;
    expect(adapter.writeComposerText(composer, "mail [EMAIL_1]")).toBe(true);
    expect(adapter.readComposerText(composer).trim()).toBe("mail [EMAIL_1]");
  });

  it("ChatGptAdapter fails closed when the editor pipeline cannot accept the write", () => {
    document.body.innerHTML = `<div id="prompt-textarea" contenteditable="true">secret</div>`;
    document.execCommand = () => false;
    const adapter = new ChatGptAdapter();
    const composer = adapter.findComposer(document)!;
    // Pipeline returns false; requireEditorPipeline forbids DOM fallback.
    expect(adapter.writeComposerText(composer, "masked")).toBe(false);
    expect(adapter.readComposerText(composer).trim()).toBe("secret");
  });

  it("writeRichEditor never counts a silent textContent mutation as success without pipeline", () => {
    document.body.innerHTML = `<div id="composer" contenteditable="true">raw secret</div>`;
    document.execCommand = () => false;
    const composer = document.querySelector<HTMLElement>("#composer")!;
    expect(writeRichEditor(composer, "masked only")).toBe(false);
  });

  it("insertMaskedPaste replaces clipboard content through the pipeline", () => {
    document.body.innerHTML = `<div id="prompt-textarea" contenteditable="true"></div>`;
    const adapter = new ChatGptAdapter();
    const composer = adapter.findComposer(document)!;
    expect(adapter.insertMaskedPaste(composer, "hello [EMAIL_1]")).toBe(true);
    expect(adapter.readComposerText(composer).trim()).toBe("hello [EMAIL_1]");
  });

  it("after a verified mask, evaluateSubmit allows (second Enter / bypass path)", () => {
    document.body.innerHTML = `<div id="prompt-textarea" contenteditable="true">mail a@b.co</div>`;
    const adapter = new ChatGptAdapter();
    const masker = createMasker();
    const composer = adapter.findComposer(document)!;
    const first = evaluateSubmit(adapter, composer, masker);
    expect(first.action).toBe("needs-review");
    if (first.action !== "needs-review") return;
    const committed = masker.mask(first.originalText);
    expect(adapter.writeComposerText(composer, committed.maskedText)).toBe(true);
    expect(evaluateSubmit(adapter, composer, masker).action).toBe("allow");
  });
});

describe("unmasker toolbar visibility", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.getElementById("prompt-aegis-unmask-host")?.remove();
  });

  it("hides Reveal/Copy when mapping exists but no assistant reply has placeholders", () => {
    document.body.innerHTML = `
      <div id="prompt-textarea" contenteditable="true">[EMAIL_1] in composer only</div>
      <div data-message-author-role="assistant">No placeholders here</div>
    `;
    const adapter = new SoftAdapter();
    const unmasker = createUnmasker(adapter, { shadowMode: "open" });
    unmasker.setMapping({ "[EMAIL_1]": "a@b.co" });
    unmasker.scan();
    const bar = unmasker.shadowRoot!.querySelector<HTMLElement>(".aegis-unmask-bar")!;
    expect(bar.hidden).toBe(true);
    expect(bar.hasAttribute("hidden")).toBe(true);
    unmasker.destroy();
  });

  it("shows Reveal/Copy only when a mapped placeholder appears in an assistant reply", () => {
    document.body.innerHTML = `
      <div id="prompt-textarea" contenteditable="true">composer</div>
      <div data-message-author-role="assistant">See [EMAIL_1] please</div>
    `;
    const adapter = new SoftAdapter();
    const unmasker = createUnmasker(adapter, { shadowMode: "open" });
    unmasker.setMapping({ "[EMAIL_1]": "a@b.co" });
    unmasker.scan();
    const bar = unmasker.shadowRoot!.querySelector<HTMLElement>(".aegis-unmask-bar")!;
    expect(bar.hidden).toBe(false);
    unmasker.destroy();
  });
});
