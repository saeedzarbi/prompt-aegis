import { defaultDetectors } from "./detectors";
import type { Detection, Detector, EntityType, Mapping, MaskResult } from "./types";

export interface MaskerOptions {
  detectors?: readonly Detector[];
}

/** `[EMAIL_1]`: bracketed, upper-case, human-readable and easy for a model to copy verbatim. */
export function formatPlaceholder(type: EntityType, index: number): string {
  return `[${type}_${index}]`;
}

/** Collapse a placeholder (or a mangled copy of one) to a canonical lookup key. */
function canonicalKey(inner: string): string {
  return inner.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/**
 * Run every detector and keep a non-overlapping subset. Preference order: higher
 * priority, then longer span, then earlier start. Output is sorted by `start`.
 */
export function resolveOverlaps(candidates: readonly Detection[]): Detection[] {
  const ranked = [...candidates].sort(
    (a, b) => b.priority - a.priority || b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  const accepted: Detection[] = [];
  for (const candidate of ranked) {
    const overlaps = accepted.some((a) => candidate.start < a.end && a.start < candidate.end);
    if (!overlaps) accepted.push(candidate);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

/**
 * Matches a placeholder wrapped in any common bracket style, tolerating case changes,
 * inner whitespace, hyphens instead of underscores and markdown-escaped underscores
 * (`[email\_1]`, `【 EMAIL-1 】`, `(Email 1)`, `<EMAIL_1>`).
 */
const LOOSE_PLACEHOLDER = /[[({<【⟦「]{1,2}[ \t]*([A-Za-z][A-Za-z0-9_\\ \t-]{1,40}?)[ \t]*[\])}>】⟧」]{1,2}/g;

/**
 * Stateful, session-scoped masker. The same original value always receives the same
 * placeholder within a session, and the mapping lives only in this object's memory.
 */
export class Masker {
  private readonly detectors: readonly Detector[];
  private readonly valueToPlaceholder = new Map<string, string>();
  private readonly mapping: Mapping = Object.create(null) as Mapping;
  private readonly counters = new Map<EntityType, number>();

  constructor(options: MaskerOptions = {}) {
    this.detectors = options.detectors ?? defaultDetectors;
  }

  detect(text: string): Detection[] {
    return resolveOverlaps(this.detectors.flatMap((d) => d.detect(text)));
  }

  mask(text: string): MaskResult {
    const detections = this.detect(text);
    let cursor = 0;
    let maskedText = "";
    for (const d of detections) {
      maskedText += text.slice(cursor, d.start) + this.placeholderFor(d);
      cursor = d.end;
    }
    maskedText += text.slice(cursor);
    return { maskedText, detections, mapping: { ...this.mapping } };
  }

  /** Restore originals. Unknown placeholders are left untouched. */
  unmask(text: string, mapping: Mapping = this.mapping): string {
    return unmask(text, mapping);
  }

  /** Forget everything (placeholders, counters, mapping). */
  reset(): void {
    this.valueToPlaceholder.clear();
    this.counters.clear();
    for (const key of Object.keys(this.mapping)) delete this.mapping[key];
  }

  get size(): number {
    return Object.keys(this.mapping).length;
  }

  private placeholderFor(d: Detection): string {
    const key = `${d.type}\u0000${d.value}`;
    const existing = this.valueToPlaceholder.get(key);
    if (existing) return existing;
    const index = (this.counters.get(d.type) ?? 0) + 1;
    this.counters.set(d.type, index);
    const placeholder = formatPlaceholder(d.type, index);
    this.valueToPlaceholder.set(key, placeholder);
    this.mapping[placeholder] = d.value;
    return placeholder;
  }
}

export function createMasker(options?: MaskerOptions): Masker {
  return new Masker(options);
}

/** One-shot, stateless masking with a fresh session. */
export function mask(text: string, options?: MaskerOptions): MaskResult {
  return new Masker(options).mask(text);
}

/** Replace placeholders in `text` using `mapping`, tolerating bracket/whitespace/case drift. */
export function unmask(text: string, mapping: Mapping): string {
  const byKey = new Map<string, string>();
  for (const [placeholder, original] of Object.entries(mapping)) {
    byKey.set(canonicalKey(placeholder), original);
  }
  if (byKey.size === 0) return text;
  return text.replace(LOOSE_PLACEHOLDER, (whole, inner: string) => byKey.get(canonicalKey(inner)) ?? whole);
}
