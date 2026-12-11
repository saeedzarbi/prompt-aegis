export function textsMatch(actual: string, expected: string): boolean {
  return normalizeNewlines(actual).trim() === normalizeNewlines(expected).trim();
}

export function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
}
