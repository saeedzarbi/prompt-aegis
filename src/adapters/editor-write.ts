import { textsMatch } from "./text-utils";

/**
 * ProseMirror / Lexical / Quill–safe composer replacement.
 * Only goes through the browser editing pipeline (select → insertText / paste).
 * Never treats a raw `textContent` mutation as success — frameworks ignore those
 * and would still submit their internal unmasked document.
 */

export function readEditableText(composer: HTMLElement): string {
  if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
    return composer.value;
  }
  return composer.innerText ?? composer.textContent ?? "";
}

export function writeTextControl(composer: HTMLTextAreaElement | HTMLInputElement, text: string): boolean {
  const proto = composer instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(composer, text);
  composer.dispatchEvent(
    new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertReplacementText", data: text }),
  );
  composer.dispatchEvent(new Event("change", { bubbles: true }));
  return textsMatch(composer.value, text);
}

/**
 * Replace rich-editor contents via user-input APIs only.
 * @returns true only when a subsequent read matches `text`.
 */
export function writeRichEditor(composer: HTMLElement, text: string): boolean {
  const doc = composer.ownerDocument;
  composer.focus();

  if (trySelectAllInsertText(doc, composer, text)) return true;
  if (tryRangeDeleteInsertText(doc, composer, text)) return true;
  if (trySyntheticPaste(doc, composer, text)) return true;
  if (tryBeforeInputPaste(doc, composer, text)) return true;

  return false;
}

/**
 * Insert text at the current caret (or replace selection) without a full clear.
 * Used for paste interception so masked text enters through the same pipeline.
 */
export function insertViaEditorPipeline(composer: HTMLElement, text: string): boolean {
  const doc = composer.ownerDocument;
  composer.focus();

  if (typeof doc.execCommand === "function") {
    try {
      if (doc.execCommand("insertText", false, text) && editableContains(composer, text)) return true;
    } catch {
      // fall through
    }
  }

  if (trySyntheticPasteAtCaret(doc, composer, text)) return true;

  // Last attempt: replace-all via the verified rich-editor path.
  return writeRichEditor(composer, appendOrReplaceContext(composer, text));
}

function appendOrReplaceContext(composer: HTMLElement, chunk: string): string {
  // For paste-into-empty or when caret insert failed, prefer full replace of current+chunk
  // only when the composer was empty; otherwise replace entire contents with chunk
  // (caller already prevented the raw paste).
  const current = readEditableText(composer).trim();
  return current.length === 0 ? chunk : chunk;
}

function trySelectAllInsertText(doc: Document, composer: HTMLElement, text: string): boolean {
  if (typeof doc.execCommand !== "function") return false;
  try {
    selectAll(doc, composer);
    const ok = doc.execCommand("insertText", false, text);
    return Boolean(ok) && textsMatch(readEditableText(composer), text);
  } catch {
    return false;
  }
}

function tryRangeDeleteInsertText(doc: Document, composer: HTMLElement, text: string): boolean {
  if (typeof doc.execCommand !== "function") return false;
  try {
    selectAll(doc, composer);
    doc.execCommand("delete", false);
    const ok = doc.execCommand("insertText", false, text);
    return Boolean(ok) && textsMatch(readEditableText(composer), text);
  } catch {
    return false;
  }
}

function trySyntheticPaste(doc: Document, composer: HTMLElement, text: string): boolean {
  try {
    selectAll(doc, composer);
    if (typeof doc.execCommand === "function") {
      try {
        doc.execCommand("delete", false);
      } catch {
        // continue
      }
    }
    return dispatchPaste(composer, text) && textsMatch(readEditableText(composer), text);
  } catch {
    return false;
  }
}

function trySyntheticPasteAtCaret(doc: Document, composer: HTMLElement, text: string): boolean {
  try {
    return dispatchPaste(composer, text) && editableContains(composer, text);
  } catch {
    return false;
  }
}

function tryBeforeInputPaste(doc: Document, composer: HTMLElement, text: string): boolean {
  try {
    selectAll(doc, composer);
    const dt = createDataTransfer(text);
    const before = new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType: "insertFromPaste",
      data: text,
      dataTransfer: dt,
    });
    const allowed = composer.dispatchEvent(before);
    if (allowed && typeof doc.execCommand === "function") {
      doc.execCommand("insertText", false, text);
    }
    if (textsMatch(readEditableText(composer), text)) return true;

    const input = new InputEvent("input", {
      bubbles: true,
      cancelable: true,
      inputType: "insertFromPaste",
      data: text,
      dataTransfer: dt,
    });
    composer.dispatchEvent(input);
    return textsMatch(readEditableText(composer), text);
  } catch {
    return false;
  }
}

function dispatchPaste(composer: HTMLElement, text: string): boolean {
  const dt = createDataTransfer(text);
  // Chrome accepts clipboardData via the constructor init dict.
  const paste = new ClipboardEvent("paste", {
    bubbles: true,
    cancelable: true,
    clipboardData: dt,
  } as ClipboardEventInit);
  return composer.dispatchEvent(paste);
}

function createDataTransfer(text: string): DataTransfer {
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  return dt;
}

function selectAll(doc: Document, composer: HTMLElement): void {
  composer.focus();
  if (typeof doc.execCommand === "function") {
    try {
      if (doc.execCommand("selectAll")) return;
    } catch {
      // fall through to Selection API
    }
  }
  const selection = doc.getSelection();
  if (!selection) return;
  const range = doc.createRange();
  range.selectNodeContents(composer);
  selection.removeAllRanges();
  selection.addRange(range);
}

function editableContains(composer: HTMLElement, text: string): boolean {
  return normalize(readEditableText(composer)).includes(normalize(text));
}

function normalize(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
}
