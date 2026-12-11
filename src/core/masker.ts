import { defaultDetectors } from "./detectors";
import { createDenylistDetector } from "./detectors/denylist";
import { createEncodedDataDetector } from "./detectors/encoded";
import { isCategoryEnabled, type ExtensionSettings } from "./settings";
import type { Detection, Detector, EntityType, Mapping, MaskResult } from "./types";

export interface MaskerOptions {
  detectors?: readonly Detector[];
  settings?: ExtensionSettings;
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
 * placeholder within a session. Mapping may be hydrated from / synced to
 * `chrome.storage.session` by the content script.
 */
export class Masker {
  private detectors: readonly Detector[];
  private settings: ExtensionSettings | undefined;
  private readonly valueToPlaceholder = new Map<string, string>();
  private readonly mapping: Mapping = Object.create(null) as Mapping;
  private readonly counters = new Map<EntityType, number>();

  constructor(options: MaskerOptions = {}) {
    this.settings = options.settings;
    this.detectors = options.detectors ?? this.buildDetectors(options.settings);
  }

  /** Replace detector set / filters after settings load or change. */
  configure(options: MaskerOptions): void {
    if (options.settings) this.settings = options.settings;
    this.detectors = options.detectors ?? this.buildDetectors(this.settings);
  }

  /** Restore placeholders and counters from a previously persisted vault mapping. */
  hydrate(mapping: Mapping): void {
    this.reset();
    for (const [placeholder, value] of Object.entries(mapping)) {
      this.mapping[placeholder] = value;
      const parsed = /^\[([A-Z0-9_]+)_(\d+)\]$/.exec(placeholder);
      if (parsed) {
        const type = parsed[1] as EntityType;
        const index = Number(parsed[2]);
        this.valueToPlaceholder.set(`${type}\u0000${value}`, placeholder);
        const prev = this.counters.get(type) ?? 0;
        if (index > prev) this.counters.set(type, index);
      }
    }
  }

  detect(text: string): Detection[] {
    const raw = resolveOverlaps(this.detectors.flatMap((d) => d.detect(text)));
    return raw.filter((d) => this.accepts(d));
  }

  /**
   * Preview a masked result without mutating session counters or the vault mapping.
   * Use this for review UI; call `mask()` only when the user commits.
   */
  preview(text: string): MaskResult {
    const detections = this.detect(text);
    const previewMapping = { ...this.mapping };
    const localCounters = new Map(this.counters);
    const localValueToPh = new Map(this.valueToPlaceholder);

    const placeholderFor = (d: Detection): string => {
      const key = `${d.type}\u0000${d.value}`;
      const existing = localValueToPh.get(key);
      if (existing) return existing;
      const index = (localCounters.get(d.type) ?? 0) + 1;
      localCounters.set(d.type, index);
      const placeholder = formatPlaceholder(d.type, index);
      localValueToPh.set(key, placeholder);
      previewMapping[placeholder] = d.value;
      return placeholder;
    };

    let cursor = 0;
    let maskedText = "";
    for (const d of detections) {
      maskedText += text.slice(cursor, d.start) + placeholderFor(d);
      cursor = d.end;
    }
    maskedText += text.slice(cursor);
    return { maskedText, detections, mapping: previewMapping };
  }

  /** Mask text and commit new placeholders into the session mapping. */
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

  getMapping(): Mapping {
    return { ...this.mapping };
  }

  private accepts(d: Detection): boolean {
    if (this.settings && !isCategoryEnabled(this.settings, d.type)) return false;
    const allow = this.settings?.allowlist ?? [];
    if (allow.some((entry) => entry && (d.value === entry || d.value.includes(entry)))) return false;
    return true;
  }

  private buildDetectors(settings: ExtensionSettings | undefined): Detector[] {
    const base = [...defaultDetectors];
    if (settings?.denylist?.length) base.push(createDenylistDetector(settings.denylist));
    // Encoded spans are re-scanned with everything above, honouring category toggles and the allowlist.
    base.push(
      createEncodedDataDetector([...base], {
        accepts: (d) => this.accepts(d),
        strict: settings?.strictEncoded === true,
      }),
    );
    return base;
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

/** True if `text` contains any known placeholder form that resolves via `mapping`. */
export function textContainsMappedPlaceholder(text: string, mapping: Mapping): boolean {
  if (Object.keys(mapping).length === 0) return false;
  const byKey = new Map<string, string>();
  for (const placeholder of Object.keys(mapping)) {
    byKey.set(canonicalKey(placeholder), placeholder);
  }
  for (const match of text.matchAll(new RegExp(LOOSE_PLACEHOLDER.source, "g"))) {
    const inner = match[1];
    if (inner && byKey.has(canonicalKey(inner))) return true;
  }
  return false;
}
