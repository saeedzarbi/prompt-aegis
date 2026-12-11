import type { Detection, Detector } from "../types";
import { looksLikeHash, looksLikeUuid } from "./context";

/**
 * Local detection of sensitive data hidden inside encoded text (Base64 / Base64URL, hex,
 * `\xHH`, percent-encoding and `\uXXXX` escapes), plus a few structured contexts
 * (`Authorization: Basic`, Kubernetes `kind: Secret`).
 *
 * Candidates are decoded in memory (never sent anywhere), re-scanned with the regular
 * detectors, and when something sensitive is found the *entire original encoded span* is
 * reported as one `ENCODED_DATA` detection, so unmasking restores it byte-for-byte.
 */

/** Below every direct detector except IPv4, so an exact direct hit always keeps its own label. */
export const ENCODED_PRIORITY = 65;
/** Encoded layers that are peeled: `base64(base64(secret))` is caught, three layers are not. */
export const MAX_DECODE_DEPTH = 2;
/** Longest single encoded token that is decoded. */
export const MAX_TOKEN_LENGTH = 65_536;
export const MIN_BASE64_LENGTH = 20;
export const MIN_HEX_LENGTH = 24;
/** Opaque-blob (strict mode) minimum length. */
export const STRICT_MIN_BLOB_LENGTH = 64;

const MAX_CANDIDATES = 512;
const MAX_NESTED_CANDIDATES = 64;
/** Total decoded characters inspected per `detect()` call, a guard against decode bombs. */
const MAX_DECODED_BUDGET = 2_097_152;
const MIN_DECODED_LENGTH = 4;
const OPAQUE_SAMPLE_CHARS = 1024;
const MIN_OPAQUE_ENTROPY = 4.5;
const ALREADY_MASKED = /^\[[A-Z0-9_]+_\d+\]$/;

/** Cheap pre-check: ordinary prose without any encoded-looking material exits immediately. */
const QUICK_SCREEN =
  /[A-Za-z0-9+/_-]{20}|%[0-9A-Fa-f]{2}[^%]*%[0-9A-Fa-f]{2}|\\[ux][0-9A-Fa-f{]|\bBasic\s|\bkind:\s*["']?Secret/i;

const BASE64_RUN = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{20,}={0,2}(?![A-Za-z0-9+/_=-])/g;
const PERCENT_RUN = /(?<![\w.~+*'()!@:/,;$%-])(?:[\w.~+*'()!@:/,;$-]|%[0-9A-Fa-f]{2})+/g;
const UNICODE_ESCAPE_RUN =
  /(?<![A-Za-z0-9_.+/-])[A-Za-z0-9_.+/-]*\\u(?:[0-9A-Fa-f]{4}|\{[0-9A-Fa-f]{1,6}\})(?:\\u(?:[0-9A-Fa-f]{4}|\{[0-9A-Fa-f]{1,6}\})|[^\s"'`\\]|[ \t]+(?=\\u))*/g;
const HEX_ESCAPE_RUN =
  /(?<![A-Za-z0-9_.+/-])[A-Za-z0-9_.+/-]*\\x[0-9A-Fa-f]{2}(?:\\x[0-9A-Fa-f]{2}|[A-Za-z0-9_.+/@-])*/g;
const BASIC_AUTH =
  /\b(?:Proxy-)?Authorization["']?[ \t]*[:=][ \t]*["']?Basic[ \t]+([A-Za-z0-9+/_-]{4,}={0,2})/gid;
const K8S_SECRET_KIND = /^kind:[ \t]*["']?Secret["']?[ \t]*(?:#.*)?$/m;
const DOCUMENT_SEPARATOR = /^---[ \t]*$/gm;

export type EncodedKind = "base64" | "hex" | "percent" | "unicode" | "hex-escape";

export interface EncodedDetectorOptions {
  /**
   * Final filter for findings inside decoded text (category toggles, allowlist, …). Receives
   * the decoded detection, or a synthetic `GENERIC_SECRET` for structured credential contexts.
   */
  accepts?: (detection: Detection) => boolean;
  /** Also flag large opaque Base64 blobs that do not decode to readable text. Default `false`. */
  strict?: boolean;
}

interface Candidate {
  start: number;
  end: number;
  kind: EncodedKind;
}

interface ScanState {
  budget: number;
}

/** Decode standard or URL-safe Base64 (padding optional) into readable UTF-8, else `null`. */
export function decodeBase64Text(token: string): string | null {
  const bytes = decodeBase64Bytes(token);
  return bytes ? readableUtf8(bytes) : null;
}

function decodeBase64Bytes(token: string): Uint8Array | null {
  let s = token.replace(/=+$/, "");
  if (s.length === 0 || s.length % 4 === 1) return null;
  const urlSafe = /[-_]/.test(s);
  if (urlSafe && /[+/]/.test(s)) return null;
  if (urlSafe) s = s.replace(/-/g, "+").replace(/_/g, "/");
  s += "=".repeat((4 - (s.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(s);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Decode an even-length hex string into readable UTF-8, else `null`. */
export function decodeHexText(token: string): string | null {
  if (token.length === 0 || token.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(token)) return null;
  const bytes = new Uint8Array(token.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(token.slice(i * 2, i * 2 + 2), 16);
  return readableUtf8(bytes);
}

/** Decode `%XX` escapes (UTF-8, including Persian) into readable text, else `null`. */
export function decodePercentText(token: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    return null;
  }
  return decoded !== token && isReadable(decoded) ? decoded : null;
}

/** Decode `\uXXXX` / `\u{…}` escapes into readable text, else `null`. */
export function decodeUnicodeEscapeText(token: string): string | null {
  let valid = true;
  const decoded = token.replace(/\\u(?:([0-9A-Fa-f]{4})|\{([0-9A-Fa-f]{1,6})\})/g, (_, short?: string, long?: string) => {
    const codePoint = parseInt((short ?? long) as string, 16);
    if (codePoint > 0x10ffff) {
      valid = false;
      return "";
    }
    return String.fromCodePoint(codePoint);
  });
  if (!valid || decoded === token) return null;
  try {
    // Throws on lone surrogates, i.e. escapes that do not form real text.
    encodeURIComponent(decoded);
  } catch {
    return null;
  }
  return isReadable(decoded) ? decoded : null;
}

/** Decode `\xHH` escapes (mixed with plain ASCII) as UTF-8 bytes into readable text, else `null`. */
export function decodeHexEscapeText(token: string): string | null {
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  let last = 0;
  for (const m of token.matchAll(/\\x([0-9A-Fa-f]{2})/g)) {
    const index = m.index ?? 0;
    if (index > last) for (const b of encoder.encode(token.slice(last, index))) bytes.push(b);
    bytes.push(parseInt(m[1] as string, 16));
    last = index + m[0].length;
  }
  if (last === 0) return null;
  if (last < token.length) for (const b of encoder.encode(token.slice(last))) bytes.push(b);
  return readableUtf8(Uint8Array.from(bytes));
}

function readableUtf8(bytes: Uint8Array): string | null {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  return isReadable(text) ? text : null;
}

/** Printable text: no NUL / C0 / C1 controls (tab, LF, CR allowed), no DEL, no U+FFFD. */
function isReadable(text: string): boolean {
  if (text.length < MIN_DECODED_LENGTH) return false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x20 ? c !== 9 && c !== 10 && c !== 13 : (c >= 0x7f && c <= 0x9f) || c === 0xfffd) return false;
  }
  return true;
}

function shannonEntropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/** Hex digests and UUIDs are not "encoded data", whatever they decode to. */
function looksLikeDigest(token: string): boolean {
  return looksLikeHash(token) || looksLikeUuid(token) || /^(?:[0-9A-Fa-f]{56}|[0-9A-Fa-f]{96}|[0-9A-Fa-f]{128})$/.test(token);
}

/** Random-looking Base64: long, mixed character classes and high entropy (not a hash or slug). */
function looksOpaque(token: string): boolean {
  if (token.length < STRICT_MIN_BLOB_LENGTH || looksLikeDigest(token)) return false;
  const body = token.replace(/=+$/, "");
  if (body.length % 4 === 1 || (/[-_]/.test(body) && /[+/]/.test(body))) return false;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/].filter((re) => re.test(body)).length;
  if (classes < 3) return false;
  return shannonEntropy(body.slice(0, OPAQUE_SAMPLE_CHARS)) >= MIN_OPAQUE_ENTROPY;
}

function decodeCandidateText(text: string, candidate: Candidate): string | null {
  const token = text.slice(candidate.start, candidate.end);
  switch (candidate.kind) {
    case "base64":
      return decodeBase64Text(token);
    case "hex":
      return looksLikeDigest(token) ? null : decodeHexText(token);
    case "percent":
      return decodePercentText(token);
    case "unicode":
      return decodeUnicodeEscapeText(token);
    case "hex-escape":
      return decodeHexEscapeText(token);
  }
}

function pushBounded(out: Candidate[], candidate: Candidate, limit: number): void {
  if (out.length < limit) out.push(candidate);
}

/** Locate every encoded-looking token in `text` (character-level, no decoding yet). */
function findCandidates(text: string, limit: number): Candidate[] {
  const out: Candidate[] = [];

  for (const m of text.matchAll(BASE64_RUN)) {
    const start = m.index ?? 0;
    const token = m[0];
    if (token.length > MAX_TOKEN_LENGTH) continue;
    const end = start + token.length;
    if (token.length >= MIN_HEX_LENGTH && token.length % 2 === 0 && /^[0-9A-Fa-f]+$/.test(token)) {
      pushBounded(out, { start, end, kind: "hex" }, limit);
    }
    pushBounded(out, { start, end, kind: "base64" }, limit);
    // URLs and paths glue Base64URL-ish segments together with `/`; try each segment too.
    if (token.includes("/")) {
      let offset = 0;
      for (const segment of token.split("/")) {
        if (segment.length >= MIN_BASE64_LENGTH && segment.length !== token.length) {
          pushBounded(out, { start: start + offset, end: start + offset + segment.length, kind: "base64" }, limit);
        }
        offset += segment.length + 1;
      }
    }
  }

  for (const m of text.matchAll(PERCENT_RUN)) {
    if ((m[0].match(/%[0-9A-Fa-f]{2}/g)?.length ?? 0) < 2 || m[0].length > MAX_TOKEN_LENGTH) continue;
    const start = m.index ?? 0;
    pushBounded(out, { start, end: start + m[0].length, kind: "percent" }, limit);
  }

  for (const m of text.matchAll(UNICODE_ESCAPE_RUN)) {
    if ((m[0].match(/\\u/g)?.length ?? 0) < 2 || m[0].length > MAX_TOKEN_LENGTH) continue;
    const start = m.index ?? 0;
    pushBounded(out, { start, end: start + m[0].length, kind: "unicode" }, limit);
  }

  for (const m of text.matchAll(HEX_ESCAPE_RUN)) {
    if ((m[0].match(/\\x/g)?.length ?? 0) < 4 || m[0].length > MAX_TOKEN_LENGTH) continue;
    const start = m.index ?? 0;
    pushBounded(out, { start, end: start + m[0].length, kind: "hex-escape" }, limit);
  }

  return out;
}

/**
 * Build the encoded-data detector. `inner` are the detectors re-run on decoded text
 * (secrets, PII, Iranian IDs, user denylist); the encoded detector itself is never in
 * that list, so recursion depth is controlled here and only here.
 */
export function createEncodedDataDetector(inner: readonly Detector[], options: EncodedDetectorOptions = {}): Detector {
  const accepts = options.accepts ?? (() => true);
  const strict = options.strict === true;

  const innerFindings = (text: string): Detection[] => inner.flatMap((d) => d.detect(text)).filter(accepts);

  const credentialAccepted = (value: string): boolean =>
    accepts({ type: "GENERIC_SECRET", start: 0, end: value.length, value, detectorId: "encoded.structured", priority: 0 });

  /** `true` when `decoded` (layer `depth`) contains sensitive data, directly or in a nested layer. */
  const inspect = (decoded: string, depth: number, state: ScanState): boolean => {
    state.budget -= decoded.length;
    if (state.budget < 0) return false;
    if (innerFindings(decoded).length > 0) return true;
    if (depth >= MAX_DECODE_DEPTH || !QUICK_SCREEN.test(decoded)) return false;
    for (const candidate of findCandidates(decoded, MAX_NESTED_CANDIDATES)) {
      const nested = decodeCandidateText(decoded, candidate);
      if (nested !== null && inspect(nested, depth + 1, state)) return true;
    }
    return false;
  };

  const emit = (text: string, start: number, end: number, detectorId: string): Detection => ({
    type: "ENCODED_DATA",
    start,
    end,
    value: text.slice(start, end),
    detectorId,
    priority: ENCODED_PRIORITY,
  });

  const structured = (text: string, covered: (s: number, e: number) => boolean): Detection[] => {
    const found: Detection[] = [];

    for (const m of text.matchAll(new RegExp(BASIC_AUTH.source, BASIC_AUTH.flags))) {
      const span = m.indices?.[1];
      if (!span || covered(span[0], span[1])) continue;
      const decoded = decodeBase64Text(text.slice(span[0], span[1]));
      if (decoded === null || !decoded.includes(":") || !credentialAccepted(decoded)) continue;
      found.push(emit(text, span[0], span[1], "encoded.basic-auth"));
    }

    if (!K8S_SECRET_KIND.test(text)) return found;
    const separators = [...text.matchAll(DOCUMENT_SEPARATOR)];
    let docStart = 0;
    for (let i = 0; i <= separators.length; i++) {
      const sep = separators[i];
      const docEnd = sep ? (sep.index ?? 0) : text.length;
      if (K8S_SECRET_KIND.test(text.slice(docStart, docEnd))) {
        found.push(...kubernetesSecretValues(text, docStart, docEnd, covered));
      }
      docStart = sep ? (sep.index ?? 0) + sep[0].length : text.length;
    }
    return found;
  };

  const kubernetesSecretValues = (
    text: string,
    docStart: number,
    docEnd: number,
    covered: (s: number, e: number) => boolean,
  ): Detection[] => {
    const found: Detection[] = [];
    let section: "data" | "stringData" | null = null;
    let sectionIndent = 0;
    let pos = docStart;
    while (pos < docEnd) {
      const nl = text.indexOf("\n", pos);
      const lineEnd = nl === -1 || nl > docEnd ? docEnd : nl;
      const line = text.slice(pos, lineEnd).replace(/\r$/, "");
      const lineStart = pos;
      pos = lineEnd + 1;

      if (/^\s*(?:#.*)?$/.test(line)) continue;
      const indent = line.length - line.trimStart().length;
      const header = /^(\s*)(data|stringData):[ \t]*(?:#.*)?$/.exec(line);
      if (header) {
        section = header[2] as "data" | "stringData";
        sectionIndent = (header[1] as string).length;
        continue;
      }
      if (section === null) continue;
      if (indent <= sectionIndent) {
        section = null;
        continue;
      }

      const entry = /^\s+(?:"[^"]+"|'[^']+'|[^\s:#][^:]*?):[ \t]+(?:"([^"]*)"|'([^']*)'|([^\s#"'|>][^\s#]*))/d.exec(line);
      const span = entry?.indices?.[1] ?? entry?.indices?.[2] ?? entry?.indices?.[3];
      if (!span || span[1] === span[0]) continue;
      const start = lineStart + span[0];
      const end = lineStart + span[1];
      const raw = line.slice(span[0], span[1]);
      if (covered(start, end) || ALREADY_MASKED.test(raw)) continue;

      if (section === "data") {
        if (raw.length < 8) continue;
        const bytes = decodeBase64Bytes(raw);
        if (bytes === null) continue;
        const decoded = readableUtf8(bytes);
        if (!credentialAccepted(decoded ?? raw)) continue;
        found.push(emit(text, start, end, "encoded.k8s-secret-data"));
      } else {
        if (raw.length < 6 || /^(?:\$\{|\$\(|\{\{|<)/.test(raw) || !credentialAccepted(raw)) continue;
        found.push({
          type: "GENERIC_SECRET",
          start,
          end,
          value: raw,
          detectorId: "encoded.k8s-secret-stringdata",
          priority: 72,
        });
      }
    }
    return found;
  };

  return {
    id: "encoded.data",
    entityTypes: ["ENCODED_DATA", "GENERIC_SECRET"],
    detect(text: string): Detection[] {
      if (!QUICK_SCREEN.test(text)) return [];
      const direct = innerFindings(text);
      const covered = (s: number, e: number): boolean => direct.some((d) => d.start <= s && d.end >= e);
      const state: ScanState = { budget: MAX_DECODED_BUDGET };
      const found: Detection[] = structured(text, covered);

      for (const candidate of findCandidates(text, MAX_CANDIDATES)) {
        if (covered(candidate.start, candidate.end)) continue;
        const decoded = decodeCandidateText(text, candidate);
        if (decoded !== null) {
          if (inspect(decoded, 1, state)) found.push(emit(text, candidate.start, candidate.end, `encoded.${candidate.kind}`));
        } else if (strict && candidate.kind === "base64") {
          const token = text.slice(candidate.start, candidate.end);
          if (looksOpaque(token)) {
            found.push(emit(text, candidate.start, candidate.end, "encoded.opaque-blob"));
          }
        }
      }

      const seen = new Set<string>();
      return found.filter((d) => {
        const key = `${d.start}:${d.end}:${d.type}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    },
  };
}
