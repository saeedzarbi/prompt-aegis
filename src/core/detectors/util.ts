import type { Detection, Detector, EntityType } from "../types";

export interface RegexDetectorOptions {
  id: string;
  type: EntityType;
  priority: number;
  pattern: RegExp;
  /** Capture group holding the sensitive part; defaults to the whole match. */
  group?: number;
  /** Return `false` to discard a candidate (checksum, placeholder filter, …). */
  validate?: (value: string, match: RegExpExecArray) => boolean;
  /** Optionally shorten a candidate, e.g. strip trailing punctuation. */
  trim?: (value: string) => string;
}

/** Build a detector from a regular expression. The pattern is cloned with the `g` and `d` flags. */
export function regexDetector(options: RegexDetectorOptions): Detector {
  const { id, type, priority, pattern, group = 0, validate, trim } = options;
  const flags = Array.from(new Set((pattern.flags + "gd").split(""))).join("");
  return {
    id,
    entityTypes: [type],
    detect(text: string): Detection[] {
      const re = new RegExp(pattern.source, flags);
      const found: Detection[] = [];
      for (const match of text.matchAll(re)) {
        const span = match.indices?.[group];
        if (!span) continue;
        const start = span[0];
        let value = text.slice(start, span[1]);
        if (trim) value = trim(value);
        if (value.length === 0) continue;
        if (validate && !validate(value, match as RegExpExecArray)) continue;
        found.push({ type, start, end: start + value.length, value, detectorId: id, priority });
      }
      return found;
    },
  };
}
