import type { Detection, Detector } from "../types";
import { looksLikeHash, looksLikeIdentifier, looksLikeUuid } from "./context";
import { regexDetector } from "./util";

/** Priorities: secrets outrank PII so a credential is never mislabelled as an email, IP, etc. */
export const SECRET_PRIORITY = {
  PRIVATE_KEY: 100,
  GITHUB_TOKEN: 95,
  AWS_ACCESS_KEY: 95,
  JWT: 90,
  DB_CONNECTION_STRING: 90,
  GENERIC_SECRET: 70,
  ENV_SECRET: 72,
} as const;

const PLACEHOLDER_VALUES =
  /^(?:x+|\*+|\.+|-+|_+|null|undefined|none|true|false)$|example|placeholder|changeme|change_me|redacted|your[_-]|my[_-]?(?:api|secret|token)|^\$\{|^\$\(|^<|^\{\{|^%/i;
const ALREADY_MASKED = /^\[[A-Z0-9_]+_\d+\]$/;

function looksLikeSecretValue(value: string, quoted: boolean): boolean {
  if (PLACEHOLDER_VALUES.test(value) || ALREADY_MASKED.test(value)) return false;
  if (looksLikeUuid(value) || looksLikeHash(value)) return false;
  // An unquoted all-letters value is almost always a variable name: `token = currentToken`.
  if (!quoted && looksLikeIdentifier(value)) return false;
  return true;
}

export const awsAccessKeyDetector = regexDetector({
  id: "secrets.aws-access-key",
  type: "AWS_ACCESS_KEY",
  priority: SECRET_PRIORITY.AWS_ACCESS_KEY,
  // Official AWS IAM prefixes: long-term (AKIA), temporary (ASIA), roles, users, groups, …
  pattern: /(?<![A-Za-z0-9])(?:AKIA|ASIA|AROA|AIDA|AGPA|ANPA|ANVA|APKA)[A-Z0-9]{16}(?![A-Za-z0-9])/,
});

export const githubTokenDetector = regexDetector({
  id: "secrets.github-token",
  type: "GITHUB_TOKEN",
  priority: SECRET_PRIORITY.GITHUB_TOKEN,
  // Classic/OAuth/user/server/refresh tokens, plus fine-grained personal access tokens.
  pattern: /(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})(?![A-Za-z0-9_])/,
});

export const jwtDetector = regexDetector({
  id: "secrets.jwt",
  type: "JWT",
  priority: SECRET_PRIORITY.JWT,
  // header.payload.signature; both header and payload are base64url JSON objects (`eyJ` = `{"`).
  // The signature may be empty for unsecured (`alg: none`) tokens.
  pattern: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/,
});

export const privateKeyDetector = regexDetector({
  id: "secrets.pem-private-key",
  type: "PRIVATE_KEY",
  priority: SECRET_PRIORITY.PRIVATE_KEY,
  // Masks the whole PEM block when the END marker is present, otherwise only the BEGIN header
  // (e.g. when the user pasted a truncated key).
  pattern: /-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?)-----(?:[\s\S]*?-----END \1-----)?/,
});

// `api_key = "…"`, `"client_secret": "…"`, `PASSWORD=…`, and `Authorization: Bearer …`.
// Only the value is masked, so the key name stays readable for the model.
//   group 1: opening quote, group 2: quoted value, group 3: bare value, group 4: bearer token
const GENERIC_SECRET_PATTERN =
  /\b[\w.-]*(?:api[_-]?key|apikey|secret|token|passw(?:or)?d|pwd|private[_-]?key)[\w.-]*["']?\s*[:=]\s*(?:(["'`])((?:(?!\1)\S){8,})\1|([A-Za-z0-9_\-+/=.~!@#$%^&*]{8,})(?![\w(]))|\bBearer\s+([A-Za-z0-9_\-.=]{20,})/gid;

/**
 * Persian secret labels: `رمز عبور`, `رمز`, `گذرواژه`, `پسورد`, `توکن`, `کلید API`,
 * `سیکرت`, `کد پرسنلی` followed by `:`, `=` or whitespace, then a credential-like value.
 *   group 1: opening quote, group 2: quoted value, group 3: bare value
 */
const PERSIAN_SECRET_LABEL =
  "(?:رمز\\s*عبور|گذرواژه|پسورد|توکن|کلید\\s*API|سیکرت|کد\\s*پرسنلی|رمز)";
const PERSIAN_SECRET_PATTERN = new RegExp(
  `${PERSIAN_SECRET_LABEL}\\s*[:=]?\\s*(?:([\"'\`])((?:(?!\\1)[^\\s]){6,})\\1|([^\\s:：=،,]{6,}))`,
  "gid",
);

const PERSIAN_PROSE_STOP =
  /^(?:است|هست|نیست|بود|شود|میشود|می‌شود|کنید|کنم|کرد|شده|این|آن|برای|با|از|به|که|را|و|یا)(?:[.!?…]|$)/;

function looksLikePersianSecretValue(value: string, quoted: boolean): boolean {
  if (!looksLikeSecretValue(value, quoted)) return false;
  if (PERSIAN_PROSE_STOP.test(value)) return false;
  // Bare Persian prose words (no digits / Latin / symbols) are almost never credentials.
  if (!quoted && /^[\u0600-\u06FF\u200c]+$/.test(value) && value.length < 12) return false;
  return true;
}

export const genericSecretDetector: Detector = {
  id: "secrets.generic-assignment",
  entityTypes: ["GENERIC_SECRET"],
  detect(text) {
    const found: Detection[] = [];

    for (const m of text.matchAll(new RegExp(GENERIC_SECRET_PATTERN.source, GENERIC_SECRET_PATTERN.flags))) {
      const quotedSpan = m.indices?.[2];
      const bareSpan = m.indices?.[3];
      const bearerSpan = m.indices?.[4];
      const span = quotedSpan ?? bareSpan ?? bearerSpan;
      if (!span) continue;
      const value = text.slice(span[0], span[1]);
      if (ALREADY_MASKED.test(value)) continue;
      // Bearer tokens are credentials by definition; assignments need the placeholder filter.
      if (bearerSpan === undefined && !looksLikeSecretValue(value, quotedSpan !== undefined)) continue;
      found.push({
        type: "GENERIC_SECRET",
        start: span[0],
        end: span[1],
        value,
        detectorId: "secrets.generic-assignment",
        priority: SECRET_PRIORITY.GENERIC_SECRET,
      });
    }

    for (const m of text.matchAll(new RegExp(PERSIAN_SECRET_PATTERN.source, PERSIAN_SECRET_PATTERN.flags))) {
      const quotedSpan = m.indices?.[2];
      const bareSpan = m.indices?.[3];
      const span = quotedSpan ?? bareSpan;
      if (!span) continue;
      let value = text.slice(span[0], span[1]).replace(/[.,;:!?،؛]+$/u, "");
      if (!value || ALREADY_MASKED.test(value)) continue;
      if (!looksLikePersianSecretValue(value, quotedSpan !== undefined)) continue;
      const end = span[0] + value.length;
      found.push({
        type: "GENERIC_SECRET",
        start: span[0],
        end,
        value,
        detectorId: "secrets.generic-assignment",
        priority: SECRET_PRIORITY.GENERIC_SECRET,
      });
    }

    return found;
  },
};

/**
 * Extra recall for `.env`, JSON, YAML and log-style assignments where the key name
 * clearly indicates a secret but the generic pattern may miss YAML/JSON spacing.
 */
const ENV_SECRET_PATTERN =
  /(?:^|[\n\r,{])[ \t]*["']?(?:[\w.-]*(?:SECRET|PASSWORD|PASSWD|TOKEN|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|CLIENT[_-]?SECRET|AUTH)[\w.-]*)["']?[ \t]*[:=][ \t]*(?:(["'`])([^"'`\n\r]{6,})\1|([^\s,#;]{6,}))/gim;

export const envSecretDetector: Detector = {
  id: "secrets.env-assignment",
  entityTypes: ["GENERIC_SECRET"],
  detect(text) {
    const found: Detection[] = [];
    for (const m of text.matchAll(new RegExp(ENV_SECRET_PATTERN.source, ENV_SECRET_PATTERN.flags + "d"))) {
      const quotedSpan = m.indices?.[2];
      const bareSpan = m.indices?.[3];
      const span = quotedSpan ?? bareSpan;
      if (!span) continue;
      let value = text.slice(span[0], span[1]).replace(/[.,;]+$/, "");
      if (!value || ALREADY_MASKED.test(value)) continue;
      if (!looksLikeSecretValue(value, quotedSpan !== undefined)) continue;
      // Prefer the trimmed span end when trailing punctuation was stripped.
      const end = span[0] + value.length;
      found.push({
        type: "GENERIC_SECRET",
        start: span[0],
        end,
        value,
        detectorId: "secrets.env-assignment",
        priority: SECRET_PRIORITY.ENV_SECRET,
      });
    }
    return found;
  },
};

export const dbConnectionStringDetector = regexDetector({
  id: "secrets.db-connection-string",
  type: "DB_CONNECTION_STRING",
  priority: SECRET_PRIORITY.DB_CONNECTION_STRING,
  pattern:
    /(?<![A-Za-z0-9+.-])(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql|sqlserver|cockroachdb|clickhouse):\/\/[^\s'"`<>]+/i,
  // Trailing sentence punctuation is not part of the URI.
  trim: (value) => value.replace(/[.,;:!?)\]}]+$/, ""),
  validate: (value) => /:\/\/[^/\s]+/.test(value),
});

export const secretDetectors: Detector[] = [
  privateKeyDetector,
  githubTokenDetector,
  awsAccessKeyDetector,
  jwtDetector,
  dbConnectionStringDetector,
  envSecretDetector,
  genericSecretDetector,
];
