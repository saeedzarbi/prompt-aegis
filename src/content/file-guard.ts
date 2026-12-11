import type { Masker } from "../core/masker";
import type { Detection } from "../core/types";
import { commitMask, evaluateText } from "./guard";

/** Soft cap so we never load huge dumps into the content-script heap. */
export const MAX_INSPECT_BYTES = 5 * 1024 * 1024;
/** Bytes inspected for null-byte binary sniffing. */
export const SNIFF_BYTES = 4096;
/** Truncated masked preview shown in the review bar. */
export const FILE_PREVIEW_MAX = 1500;

export type FileClass = "inspectable-text" | "sensitive-binary" | "passthrough";

export type FileScanResult =
  | { status: "passthrough"; file: File }
  | { status: "clean"; file: File; text: string }
  | { status: "needs-mask"; file: File; text: string; maskedText: string; detections: Detection[] }
  | { status: "oversized"; file: File }
  | { status: "sensitive-binary"; file: File };

export interface FileBatchScan {
  results: FileScanResult[];
  /** True when the batch needs a Review Bar decision. */
  needsReview: boolean;
  /** Aggregated detections across needs-mask files. */
  detections: Detection[];
  /** Human-readable summary for the review bar. */
  summary: string;
  /** Truncated masked preview (joined). */
  maskedPreview: string;
  /** Filenames involved in the warning. */
  filenames: string[];
}

const TEXT_MIME =
  /^(?:text\/|application\/(?:json|xml|javascript|x-javascript|typescript|x-yaml|yaml|toml|sql|x-sh|x-httpd-php)\b)/i;

const INSPECTABLE_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".log",
  ".json",
  ".jsonl",
  ".ndjson",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".properties",
  ".csv",
  ".tsv",
  ".xml",
  ".sql",
  ".sh",
  ".bash",
  ".zsh",
  ".ps1",
  ".py",
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".cs",
  ".rb",
  ".php",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".tf",
  ".tfvars",
  ".hcl",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".pem",
  ".key",
  ".crt",
  ".pub",
  ".har",
  ".http",
  ".env",
]);

const INSPECTABLE_BASENAMES = new Set([
  "dockerfile",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "id_dsa",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".env",
]);

const SENSITIVE_BINARY_EXTENSIONS = new Set([
  ".p12",
  ".pfx",
  ".jks",
  ".keystore",
  ".kdbx",
  ".sqlite",
  ".db",
]);

/** Sync classification from name + MIME (no I/O). */
export function classifyByNameAndMime(file: File): FileClass {
  const name = file.name || "";
  const base = basename(name).toLowerCase();
  const ext = extensionOf(name);

  if (SENSITIVE_BINARY_EXTENSIONS.has(ext)) return "sensitive-binary";
  if (file.type.startsWith("image/")) return "passthrough";

  if (INSPECTABLE_BASENAMES.has(base)) return "inspectable-text";
  // `.env`, `.env.local`, `.env.production`, …
  if (base === ".env" || base.startsWith(".env.")) return "inspectable-text";
  if (INSPECTABLE_EXTENSIONS.has(ext)) return "inspectable-text";
  if (TEXT_MIME.test(file.type || "")) return "inspectable-text";

  return "passthrough";
}

/**
 * True when capture-phase handlers should kill the event before awaiting scans.
 * Images-only batches return false so the host receives them untouched.
 */
export function shouldInterceptFilesSync(files: readonly File[]): boolean {
  return files.some((f) => {
    const kind = classifyByNameAndMime(f);
    return kind === "inspectable-text" || kind === "sensitive-binary";
  });
}

/** Full per-file scan including size guards, binary sniff, and Masker preview. */
export async function scanFile(file: File, masker: Masker): Promise<FileScanResult> {
  const kind = classifyByNameAndMime(file);

  if (kind === "passthrough") return { status: "passthrough", file };
  if (kind === "sensitive-binary") return { status: "sensitive-binary", file };

  if (file.size > MAX_INSPECT_BYTES) return { status: "oversized", file };

  if (await looksLikeBinary(file)) {
    // Extension looked texty but content has null bytes — do not corrupt.
    return { status: "passthrough", file };
  }

  let text: string;
  try {
    text = await file.text();
  } catch {
    return { status: "passthrough", file };
  }

  const outcome = evaluateText(text, masker);
  if (outcome.action === "allow") return { status: "clean", file, text };
  if (outcome.action === "needs-review") {
    return {
      status: "needs-mask",
      file,
      text: outcome.originalText,
      maskedText: outcome.maskedText,
      detections: outcome.detections,
    };
  }
  return { status: "passthrough", file };
}

export async function scanFiles(files: readonly File[], masker: Masker): Promise<FileBatchScan> {
  const results: FileScanResult[] = [];
  for (const file of files) {
    results.push(await scanFile(file, masker));
  }
  return summariseBatch(results);
}

export function summariseBatch(results: readonly FileScanResult[]): FileBatchScan {
  const detections: Detection[] = [];
  const previewParts: string[] = [];
  const filenames: string[] = [];
  let needsReview = false;

  for (const r of results) {
    if (r.status === "needs-mask") {
      needsReview = true;
      detections.push(...r.detections);
      filenames.push(r.file.name);
      previewParts.push(`--- ${r.file.name} ---\n${r.maskedText}`);
    } else if (r.status === "oversized" || r.status === "sensitive-binary") {
      needsReview = true;
      filenames.push(r.file.name);
      previewParts.push(
        r.status === "oversized"
          ? `--- ${r.file.name} ---\n[file exceeds ${MAX_INSPECT_BYTES} bytes — not scanned]`
          : `--- ${r.file.name} ---\n[sensitive binary attachment — not opened]`,
      );
    }
  }

  const warnings = results.filter((r) => r.status === "oversized" || r.status === "sensitive-binary");
  const maskedCount = results.filter((r) => r.status === "needs-mask").length;
  const parts: string[] = [];
  if (maskedCount > 0) parts.push(`${maskedCount} file(s) with secrets/PII`);
  if (warnings.length > 0) {
    parts.push(
      warnings.map((w) => (w.status === "oversized" ? `${w.file.name} (too large)` : `${w.file.name} (sensitive binary)`)).join(", "),
    );
  }

  return {
    results: [...results],
    needsReview,
    detections,
    summary: parts.join(" · ") || "Attachment review",
    maskedPreview: truncate(previewParts.join("\n\n"), FILE_PREVIEW_MAX),
    filenames,
  };
}

/**
 * Commit masks into the session Masker and return the final File list for attach.
 * Passthrough / clean / sensitive-binary / oversized keep the original File.
 */
export function buildMaskedFiles(results: readonly FileScanResult[], masker: Masker): File[] {
  return results.map((r) => {
    if (r.status !== "needs-mask") return r.file;
    const committed = commitMask(masker, r.text);
    return buildSanitizedFile(r.file, committed.maskedText);
  });
}

export function buildSanitizedFile(original: File, maskedText: string): File {
  return new File([maskedText], original.name, {
    type: original.type || "text/plain",
    lastModified: original.lastModified,
  });
}

export function buildDataTransfer(files: readonly File[]): DataTransfer {
  const dt = new DataTransfer();
  for (const file of files) dt.items.add(file);
  return dt;
}

export function assignFilesToInput(input: HTMLInputElement, files: readonly File[]): void {
  const dt = buildDataTransfer(files);
  input.files = dt.files;
}

export function clearFileInput(input: HTMLInputElement): void {
  input.value = "";
  try {
    input.files = new DataTransfer().files;
  } catch {
    // Some environments only support clearing via value.
  }
}

async function looksLikeBinary(file: File): Promise<boolean> {
  try {
    const slice = file.slice(0, Math.min(SNIFF_BYTES, file.size));
    const buf = await slice.arrayBuffer();
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function basename(name: string): string {
  const parts = name.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] ?? name;
}

function extensionOf(name: string): string {
  const base = basename(name);
  if (base.toLowerCase().startsWith(".env")) return ".env";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot).toLowerCase();
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}
