/**
 * Lightweight code-context helpers used to raise recall inside configs/logs
 * and to suppress common false positives (hashes, UUIDs, bare identifiers).
 */

/** Inclusive [start, end) spans covering Markdown fenced code blocks. */
export function findFencedCodeSpans(text: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  const re = /^[ \t]*(`{3}|~{3})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;
  for (const match of text.matchAll(re)) {
    if (match.index === undefined) continue;
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  return spans;
}

export function isInsideSpan(index: number, spans: readonly { start: number; end: number }[]): boolean {
  return spans.some((s) => index >= s.start && index < s.end);
}

/** Hex digests that look like secrets but are almost always content hashes. */
export function looksLikeHash(value: string): boolean {
  return /^(?:[a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64}|[A-F0-9]{32}|[A-F0-9]{40}|[A-F0-9]{64})$/.test(value);
}

/** RFC-4122-ish UUIDs (any version/variant hex form). */
export function looksLikeUuid(value: string): boolean {
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value);
}

/**
 * Ordinary identifiers / camelCase names that should not be treated as secret values.
 * Digits are intentionally excluded: unquoted values like `abcd1234efgh5678` are often secrets.
 */
export function looksLikeIdentifier(value: string): boolean {
  return /^[A-Za-z_][A-Za-z_.]*$/.test(value);
}

/**
 * True when the surrounding line looks like a config assignment
 * (`.env`, JSON, YAML, shell export, log `key=value`).
 */
export function lineLooksLikeAssignment(text: string, matchStart: number): boolean {
  const lineStart = text.lastIndexOf("\n", matchStart - 1) + 1;
  const lineEndIdx = text.indexOf("\n", matchStart);
  const line = text.slice(lineStart, lineEndIdx === -1 ? text.length : lineEndIdx);
  return /^\s*(?:export\s+)?[\w.-]+\s*[:=]\s*.+/i.test(line) || /^\s*["']?[\w.-]+["']?\s*[:=]/.test(line);
}
