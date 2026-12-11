import type { Masker } from "../core/masker";
import type { Detection, SiteAdapter } from "../core/types";

export type GuardOutcome =
  /** Nothing sensitive found; let the site handle the submit. */
  | { action: "allow" }
  /** Sensitive content detected; UI should offer Mask & Send / Edit / Send Anyway. */
  | { action: "needs-review"; count: number; detections: Detection[]; originalText: string; maskedText: string }
  /** Could not guarantee safety. Submit is cancelled. */
  | { action: "blocked"; reason: "composer-not-found" | "read-failed" | "write-failed" };

/**
 * Decide what to do when the user tries to submit. Free of DOM event handling so
 * fail-closed rules can be unit tested.
 *
 * Rules:
 *  - composer missing or unreadable  -> blocked
 *  - nothing sensitive               -> allow
 *  - sensitive text                  -> needs-review (never auto-send raw text)
 *  - write verification is done by the caller before allowing send
 */
export function evaluateSubmit(adapter: SiteAdapter, composer: HTMLElement | null, masker: Masker): GuardOutcome {
  if (!composer) return { action: "blocked", reason: "composer-not-found" };

  let text: string;
  try {
    text = adapter.readComposerText(composer);
  } catch {
    return { action: "blocked", reason: "read-failed" };
  }

  return evaluateText(text, masker);
}

/** Evaluate an arbitrary string (submit body or pasted clipboard text). Does not mutate the vault. */
export function evaluateText(text: string, masker: Masker): GuardOutcome {
  const result = masker.preview(text);
  if (result.detections.length === 0) return { action: "allow" };
  return {
    action: "needs-review",
    count: result.detections.length,
    detections: result.detections,
    originalText: text,
    maskedText: result.maskedText,
  };
}

/** Commit placeholders for `text` into the masker session (call only after the user confirms). */
export function commitMask(masker: Masker, text: string): { maskedText: string; count: number } {
  const result = masker.mask(text);
  return { maskedText: result.maskedText, count: result.detections.length };
}

/**
 * Write masked text into the composer and verify it landed. Fail-closed: returns
 * false when the rewrite cannot be confirmed.
 */
export function applyMaskedText(adapter: SiteAdapter, composer: HTMLElement, maskedText: string): boolean {
  try {
    return adapter.writeComposerText(composer, maskedText);
  } catch {
    return false;
  }
}

/** Summarise detections for the review bar, e.g. `2 Secrets, 1 IR_NATIONAL_ID`. */
export function summariseDetections(detections: readonly Detection[]): string {
  const counts = new Map<string, number>();
  for (const d of detections) {
    const label = labelFor(d.type);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, n]) => `${n} ${label}`).join(", ");
}

function labelFor(type: Detection["type"]): string {
  if (
    type === "AWS_ACCESS_KEY" ||
    type === "GITHUB_TOKEN" ||
    type === "JWT" ||
    type === "PRIVATE_KEY" ||
    type === "GENERIC_SECRET" ||
    type === "DB_CONNECTION_STRING"
  ) {
    return "Secrets";
  }
  return type;
}
