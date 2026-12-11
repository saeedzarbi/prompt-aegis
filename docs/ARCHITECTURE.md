# Architecture

This document describes the design of Prompt Aegis and the guarantees it tries to uphold. Statements marked **(enforced)** are checked by automated tests in `tests/security-invariants.test.ts`.

## 1. Goals and non-goals

**Goals**

- Prevent accidental disclosure of secrets and personal data to third-party AI services through their web UIs.
- Keep the trusted computing base small enough to audit quickly.
- Keep conversations usable: the model sees placeholders, the user sees the original values locally.

**Non-goals**

- Defending against a malicious user, a compromised browser or a malicious AI provider that exfiltrates data through other channels.
- Anonymisation guarantees. Masking removes direct identifiers it can recognise; it does not make a prompt anonymous.
- Protecting data the user sends outside the supported composer (for example file uploads, in this version).

## 2. Threat model

| # | Threat | Mitigation |
| --- | --- | --- |
| T1 | User pastes a secret or PII into a chat prompt by mistake | Paste + submit guards; review bar before send |
| T2 | The extension itself leaks data (telemetry, remote logging, supply chain) | No network APIs, no host permissions, CSP `connect-src 'none'`, zero runtime dependencies **(enforced)** |
| T3 | Chat site changes its DOM and the extension silently stops protecting | Fail-closed submit guard: unknown layout or unverifiable rewrite blocks the send |
| T4 | The chat page's JavaScript reads the token mapping | Mapping lives in the content-script isolated world and `chrome.storage.session` (extension-only). Never written to the page DOM, `window`, or `localStorage` |
| T5 | Mapping persists after the browser session and is recovered from disk | `chrome.storage.session` is memory-backed and cleared when the browser closes; content scripts fall back to an in-tab Map if session access is denied |
| T6 | Malicious page triggers or spoofs extension behaviour | No `web_accessible_resources`, no `externally_connectable`, no message listeners **(enforced)**; review UI uses closed Shadow DOM |
| T7 | Over-broad permissions enlarge the blast radius | Only `storage`; content script restricted to three HTTPS origins **(enforced)** |
| T8 | Regex denial of service from crafted prompts | Detectors use bounded quantifiers and are covered by tests |

Out of scope: a compromised browser profile, other extensions with page access, and keyloggers.

## 3. Zero-network guarantee

The guarantee is layered so that no single mistake breaks it:

1. **Manifest:** no `host_permissions`, no `externally_connectable`, no `web_accessible_resources`. A minimal `background` service worker exists solely to call `chrome.storage.session.setAccessLevel(TRUSTED_AND_UNTRUSTED_CONTEXTS)` so content scripts can use session storage (Chrome MV3 default is trusted contexts only).
2. **CSP:** extension pages use `default-src 'none'; connect-src 'none'; script-src 'self'`.
3. **Static checks:** the test suite fails if `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `eval`, `new Function`, remote `<script>` tags or `chrome.runtime` messaging appear under `src/`.
4. **Dependencies:** `package.json` has no `dependencies`. Build tools are dev-only and are not shipped.
5. **Content-script boot:** capture-phase listeners register synchronously before any `await`; vault/settings loads are try/caught with an in-memory vault fallback so a storage denial can never disable protection.

Caveat: content scripts execute in the context of the page's network policy, so layer 2 does not constrain them. Layers 1, 3 and 4 and code review are what protect the content script, which is why the check in layer 3 is part of CI.

## 4. Modular detector pipeline

```text
text ──► detectors[] ──► Detection[] ──► resolveOverlaps ──► Masker ──► maskedText + mapping
```

- A **`Detector`** is a pure object `{ id, entityTypes, detect(text) }` returning `Detection[]` with offsets, type and priority.
- **Deterministic first.** Where a checksum exists, it is part of detection: Luhn for cards, mod 11 for the Iranian national ID, ISO 7064 mod 97-10 for Sheba.
- **Digit normalisation.** Persian (`۰-۹`) and Arabic-Indic (`٠-٩`) digits are normalised one-to-one before validation.
- **Overlap resolution** keeps a non-overlapping subset, preferring higher priority, then longer span, then earlier start.
- **Category toggles + allow/deny lists** are applied in the masker from `chrome.storage.local` settings.
- **Code-aware extras:** `.env` / JSON / YAML style secret assignments; hashes and UUIDs are filtered out of generic secret values.
- **Encoded data:** `createEncodedDataDetector(inner, { accepts, strict })` (`src/core/detectors/encoded.ts`) is appended by the `Masker`. It decodes Base64/hex/percent/unicode-escaped tokens in memory (max 2 layers, 64 KiB per token, bounded work), re-runs the inner detectors on the decoded text and, on a hit, reports the whole original span as `ENCODED_DATA`.
- **Extending:** implement `Detector`, add it to `defaultDetectors`, add tests with valid and invalid samples.

## 5. Reversible token vault

- Placeholders have the form `[TYPE_N]`, for example `[EMAIL_1]`.
- **Deterministic per session:** the same original value always maps to the same placeholder.
- **Session storage:** mappings are kept in memory inside the masker and mirrored to `chrome.storage.session`, keyed by origin + path. Cleared when the browser closes; never written to disk by Chrome.
- **Preview vs commit:** `preview()` powers the review bar without mutating the vault; `mask()` commits after the user chooses Mask & Send or Edit.
- **Tolerant unmasking:** models sometimes alter formatting. `unmask` matches placeholders case-insensitively, tolerates inner whitespace, `-` or space instead of `_`, markdown-escaped underscores and different bracket styles.
- Assistant replies get a local **Reveal / Hide originals** toggle and **Copy Unmasked**. The composer is never modified by the unmasker.

## 6. Resilient site-adapter layer

All site-specific knowledge is isolated in `src/adapters/`.

- A `SiteAdapter` locates the composer, reads and writes text, recognises the send button and finds assistant replies.
- Concrete adapters declare hostnames and **ordered selector lists**, preferring stable hooks (`aria-label`, `data-testid`, `role`).
- `matches()` requires HTTPS and an exact hostname **(tested)**.
- `writeComposerText()` uses the native value setter for `<textarea>`, and selection + `execCommand('insertText')` / `InputEvent` for contenteditable / ProseMirror / Quill, then **reads the value back**. Returns `true` only if verified.

### Fail-closed behaviour

`evaluateSubmit()` / `evaluateText()` encode the rules and are unit tested:

| Situation | Outcome |
| --- | --- |
| Composer cannot be found | **Blocked** |
| Composer cannot be read | **Blocked** |
| No sensitive content | Allowed |
| Sensitive content | **needs-review** (review bar; never auto-sends raw text) |
| User chooses Mask & Send / Edit, rewrite verified | Proceed / leave masked text for editing |
| Rewrite cannot be verified | **Blocked** |
| User confirms Send Anyway | One-shot bypass |

Paste interception (default on) uses the same review path.

## 7. Known gaps

- Chat UIs change; selectors may need updates. Fail-closed remains the safety net.
- File and image handling are planned.
- Free-form entities (names, addresses) need the planned local NER detector.
- Syntax-highlighted replies split across many text nodes may need more than one reveal pass for multi-token values.
