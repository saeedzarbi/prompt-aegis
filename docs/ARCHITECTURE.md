# Architecture

This document describes the design of Prompt Aegis and the guarantees it tries to uphold. Statements marked **(enforced)** are checked by automated tests in `tests/security-invariants.test.ts`.

## 1. Goals and non-goals

**Goals**

- Prevent accidental disclosure of secrets and personal data to third-party AI services through their web UIs.
- Keep the trusted computing base small enough to audit quickly.
- Keep conversations usable: the model sees placeholders, the user sees the original values.

**Non-goals**

- Defending against a malicious user, a compromised browser or a malicious AI provider that exfiltrates data through other channels.
- Anonymisation guarantees. Masking removes direct identifiers it can recognise; it does not make a prompt anonymous.
- Protecting data the user sends outside the supported composer (for example file uploads, in this version).

## 2. Threat model

| # | Threat | Mitigation |
| --- | --- | --- |
| T1 | User pastes a secret or PII into a chat prompt by mistake | Detector pipeline masks the composer content before submit |
| T2 | The extension itself leaks data (telemetry, remote logging, supply chain) | No network APIs, no host permissions, CSP `connect-src 'none'`, zero runtime dependencies **(enforced)** |
| T3 | Chat site changes its DOM and the extension silently stops protecting | Fail-closed submit guard: unknown layout or unverifiable rewrite blocks the send |
| T4 | The chat page's JavaScript reads the token mapping | The mapping lives only in the content script's isolated world; it is never written to the DOM, `window`, storage or messages |
| T5 | Mapping persists after the session and is recovered from disk | Memory-only; never serialised. Closing or reloading the tab discards it |
| T6 | Malicious page triggers or spoofs extension behaviour | No `web_accessible_resources`, no `externally_connectable`, no message listeners **(enforced)** |
| T7 | Over-broad permissions enlarge the blast radius | Only `storage`; content script restricted to three HTTPS origins **(enforced)** |
| T8 | Regex denial of service from crafted prompts | Detectors use bounded quantifiers and are covered by tests. Fuzzing is on the roadmap |

Out of scope: a compromised browser profile, other extensions with page access, and keyloggers.

## 3. Zero-network guarantee

The guarantee is layered so that no single mistake breaks it:

1. **Manifest:** no `host_permissions`, no `background` service worker, no `externally_connectable`, no `web_accessible_resources`.
2. **CSP:** extension pages use `default-src 'none'; connect-src 'none'; script-src 'self'`.
3. **Static checks:** the test suite fails if `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `eval`, `new Function`, remote `<script>` tags or `chrome.runtime` messaging appear under `src/`.
4. **Dependencies:** `package.json` has no `dependencies`. Build tools are dev-only and are not shipped.

Caveat: content scripts execute in the context of the page's network policy, so layer 2 does not constrain them. Layers 1, 3 and 4 and code review are what protect the content script, which is why the check in layer 3 is part of CI.

## 4. Modular detector pipeline

```text
text ──► detectors[] ──► Detection[] ──► resolveOverlaps ──► Masker ──► maskedText + mapping
```

- A **`Detector`** is a pure object `{ id, entityTypes, detect(text) }` returning `Detection[]` with offsets, type and priority. Detectors never see each other and never mutate state.
- **Deterministic first.** Where a checksum exists, it is part of detection: Luhn for cards, mod 11 for the Iranian national ID, ISO 7064 mod 97-10 for Sheba. This keeps false positives low and makes behaviour explainable.
- **Digit normalisation.** Persian (`۰-۹`) and Arabic-Indic (`٠-٩`) digits are normalised one-to-one before validation, so offsets still point into the original text.
- **Overlap resolution** keeps a non-overlapping subset, preferring higher priority, then the longer span, then the earlier start. Secrets outrank PII, so a JWT inside `token = "…"` is a `JWT`, and `postgres://user:pw@10.0.0.5/db` is one `DB_CONNECTION_STRING`, not an email plus an IP.
- **Extending:** implement `Detector`, add it to `defaultDetectors`, add tests with valid and invalid samples. Future ML detectors (local ONNX NER) implement the same interface and run at lower priority than deterministic ones.

## 5. Reversible token vault

- Placeholders have the form `[TYPE_N]`, for example `[EMAIL_1]`.
- **Deterministic per session:** the same original value always maps to the same placeholder, so a model can refer to "`[EMAIL_1]`" consistently across turns.
- **Memory-first:** the vault is a plain in-memory map inside the content script. It is not persisted to `storage`, `localStorage`, IndexedDB or any file, and is dropped on page unload.
- **Tolerant unmasking:** models sometimes alter formatting. `unmask` matches placeholders case-insensitively, tolerates inner whitespace, `-` or space instead of `_`, markdown-escaped underscores and different bracket styles (`[ ]`, `( )`, `{ }`, `< >`, `【 】`, doubled brackets). It only replaces keys present in the mapping, so ordinary bracketed text is untouched.
- Restored values are inserted literally (no `$` replacement patterns) and are never re-expanded.

## 6. Resilient site-adapter layer

All site-specific knowledge is isolated in `src/adapters/`.

- A `SiteAdapter` locates the composer, reads and writes text, recognises the send button and finds assistant replies. It never calls the masker or any network API.
- Concrete adapters only declare hostnames and **ordered selector lists**, preferring stable hooks (`aria-label`, `data-testid`, `role`) over generated class names.
- `matches()` requires HTTPS and an exact hostname, so `chatgpt.com.evil.example` does not match **(tested)**.
- `writeComposerText()` uses the native value setter for `<textarea>` and `execCommand('insertText')` for rich editors, then **reads the value back**. It returns `true` only if the new text is verifiably in place.

### Fail-closed behaviour

`evaluateSubmit()` in `src/content/guard.ts` encodes the rules and is unit tested without a DOM:

| Situation | Outcome |
| --- | --- |
| Composer cannot be found | **Blocked** |
| Composer cannot be read | **Blocked** |
| No sensitive content | Allowed |
| Sensitive content, masked text verified in place | Submit cancelled once so the user can review the masked prompt, then sent on the next attempt |
| Sensitive content, rewrite cannot be verified | **Blocked** |

If the composer is missing from the page, the content script treats any focused editable element as the composer, so a layout change cannot silently disable protection.

## 7. Known gaps

- Selectors are unverified against the live sites in this scaffold.
- Only submit-time masking exists. Paste interception, file and image handling are planned.
- Only text nodes in assistant replies are unmasked; code blocks rendered by syntax highlighters that split text into many nodes may not restore multi-token values.
- Free-form entities (names, addresses) need the planned local NER detector.
