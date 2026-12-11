/**
 * Core contracts shared by detectors, the masker and site adapters.
 * This module is pure TypeScript: no DOM, no browser APIs, no I/O.
 */

/** Every category of sensitive data the engine can recognise. */
export type EntityType =
  // Secrets & credentials
  | "AWS_ACCESS_KEY"
  | "GITHUB_TOKEN"
  | "JWT"
  | "PRIVATE_KEY"
  | "GENERIC_SECRET"
  | "DB_CONNECTION_STRING"
  // Sensitive data hidden inside Base64 / hex / percent / unicode-escaped text
  | "ENCODED_DATA"
  // Personal & financial data
  | "EMAIL"
  | "IPV4"
  | "CREDIT_CARD"
  | "IR_NATIONAL_ID"
  | "IR_IBAN"
  | "IR_BANK_CARD"
  | "IR_PHONE"
  | "IR_POSTAL_CODE";

/** A single sensitive span found in the input text (offsets are UTF-16 code units). */
export interface Detection {
  type: EntityType;
  /** Inclusive start offset in the original text. */
  start: number;
  /** Exclusive end offset in the original text. */
  end: number;
  /** The exact original substring, `text.slice(start, end)`. */
  value: string;
  /** Id of the detector that produced this detection. */
  detectorId: string;
  /** Higher wins when two detections overlap. Ties are broken by length, then position. */
  priority: number;
}

/** A deterministic detector. Implementations must be pure and side-effect free. */
export interface Detector {
  readonly id: string;
  readonly entityTypes: readonly EntityType[];
  detect(text: string): Detection[];
}

/** Placeholder -> original value, e.g. `{ "[EMAIL_1]": "alice@example.com" }`. */
export type Mapping = Record<string, string>;

export interface MaskResult {
  /** Input text with every accepted detection replaced by a placeholder. */
  maskedText: string;
  /** Accepted (overlap-resolved) detections, sorted by `start`, in original coordinates. */
  detections: Detection[];
  /** Session-wide placeholder mapping (includes placeholders created by earlier calls). */
  mapping: Mapping;
}

/**
 * Isolates everything that is specific to one AI chat site. Adapters only
 * locate and read/write elements; they never touch the network or the masker.
 */
export interface SiteAdapter {
  readonly id: string;
  /** Exact hostnames this adapter is responsible for. */
  readonly hostnames: readonly string[];
  matches(url: URL): boolean;
  /** All usable composer matches (deduplicated), including hidden ones. */
  findComposers(root: ParentNode): HTMLElement[];
  /**
   * Locate the active prompt composer, or `null` if the page layout is not recognised.
   * When `target` is provided (event target / send button), prefer the composer that
   * contains it or shares its form — critical when multiple ProseMirror editors exist.
   */
  findComposer(root: ParentNode, target?: EventTarget | null): HTMLElement | null;
  readComposerText(composer: HTMLElement): string;
  /**
   * Replace the composer contents. Must read the value back and return `true`
   * only if the replacement is verifiably in place (the caller fails closed otherwise).
   */
  writeComposerText(composer: HTMLElement, text: string): boolean;
  /** `true` if `target` is (or is inside) the site's send/submit button. */
  isSendButton(target: EventTarget | null): boolean;
  /** Elements holding assistant replies, where placeholders should be restored. */
  findResponseNodes(root: ParentNode): HTMLElement[];
}
