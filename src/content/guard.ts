import type { Masker } from "../core/masker";
import type { SiteAdapter } from "../core/types";

export type GuardOutcome =
  /** Nothing sensitive found; let the site handle the submit. */
  | { action: "allow" }
  /** Composer now holds masked text. Submit is cancelled so the user can review it first. */
  | { action: "masked"; count: number }
  /** Could not guarantee safety. Submit is cancelled. */
  | { action: "blocked"; reason: "composer-not-found" | "read-failed" | "write-failed" };

/**
 * Decide what to do when the user tries to submit. This function is deliberately free of
 * DOM event handling so the fail-closed rules can be unit tested.
 *
 * Rules:
 *  - composer missing or unreadable  -> blocked
 *  - nothing sensitive               -> allow
 *  - sensitive text, masked in place -> masked (submit still cancelled, user reviews and resubmits)
 *  - sensitive text, rewrite failed  -> blocked (never let the original text through)
 */
export function evaluateSubmit(adapter: SiteAdapter, composer: HTMLElement | null, masker: Masker): GuardOutcome {
  if (!composer) return { action: "blocked", reason: "composer-not-found" };

  let text: string;
  try {
    text = adapter.readComposerText(composer);
  } catch {
    return { action: "blocked", reason: "read-failed" };
  }

  const result = masker.mask(text);
  if (result.detections.length === 0) return { action: "allow" };

  const ok = adapter.writeComposerText(composer, result.maskedText);
  return ok ? { action: "masked", count: result.detections.length } : { action: "blocked", reason: "write-failed" };
}
