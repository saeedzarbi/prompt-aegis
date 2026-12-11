# Prompt Aegis

[![CI](https://github.com/saeedzarbi/prompt-aegis/actions/workflows/ci.yml/badge.svg)](https://github.com/saeedzarbi/prompt-aegis/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4)
![Status](https://img.shields.io/badge/status-v1.2-brightgreen)
![Firefox](https://img.shields.io/badge/Firefox-MV3-orange)

**A local-only, auditable browser extension that masks secrets and personal data before they reach AI chat interfaces** such as ChatGPT, Claude and Gemini, and restores them in the replies so the conversation still reads naturally.

> **Status: v1.2.** Paste + submit interception, **local text-file attachment redaction**, bilingual **fa/en RTL UI**, enhanced Iranian detectors (phone, postal, Persian secret labels), Chrome/Edge/Firefox packaging. Site UIs change often — when selectors break, the extension **fails closed** rather than leaking.

Built by [Saeed Zarbi](https://github.com/saeedzarbi) · [Ramona Sepehr](https://ramonasep.ir).

## Demo

![Prompt Aegis demo](assets/demo.gif)

*Prompt Aegis intercepts sensitive data locally before submission on AI chat apps.*

## Why

People paste stack traces, `.env` files, customer records and invoices into AI chats every day. Existing "privacy" extensions tend to fall into one of three groups:

- **PII-only** tools that mangle code blocks and miss API keys.
- **Regex-only secret scanners** that know nothing about personal data.
- Closed-source extensions that ask you to trust a vendor with your prompts. That is the exact risk you are trying to avoid.

Prompt Aegis aims to be one small, readable codebase that covers code and secrets, PII and region-specific identifiers, and that you can audit in an afternoon.

## Principles

| Principle | What it means here |
| --- | --- |
| **100% local** | All detection runs in your browser. There is no server component and no account. |
| **Zero telemetry** | No analytics, crash reporting or update pings from the extension code. |
| **Zero network** | The manifest has no host permissions and the extension-page CSP sets `connect-src 'none'`. A test fails the build if network APIs appear in `src/`. |
| **Auditable** | No runtime dependencies. Deterministic detectors with checksums instead of opaque models. Bundles are not minified. |
| **Fail-closed** | If the page layout is not recognised or the masked text cannot be verifiably written back, the send is blocked rather than letting raw text through. |
| **Least privilege** | Only the `storage` permission, and only three HTTPS origins. |

## Features (v1.2)

| | Capability | Status |
| --- | --- | --- |
| 🔑 | **Secrets:** AWS access keys, GitHub tokens, JWTs, PEM private keys, generic `api_key` / `token` / `password` assignments, Persian labels (`رمز عبور`, `توکن`, …), Bearer tokens, database URLs, `.env` / JSON / YAML style assignments | ✅ |
| 👤 | **PII:** email addresses, IPv4 addresses, credit cards (Luhn) | ✅ |
| 🇮🇷 | **Iranian identifiers:** national ID, Sheba / IBAN (spaced/dashed), bank cards (Luhn + BIN), mobile/landline phones, context-gated postal codes. Latin, Persian and Arabic-Indic digits | ✅ |
| 🧩 | **Encoded data (local decode & re-scan):** Base64 / Base64URL, hex, `\xHH`, `%XX` and `\uXXXX` text (including Persian UTF-8), `Authorization: Basic`, Kubernetes `kind: Secret` values, up to 2 nested layers. The whole encoded span becomes one `[ENCODED_DATA_n]` placeholder and unmasks byte-for-byte. Optional **strict mode** also masks large opaque Base64 blobs (off by default) | ✅ |
| 🌐 | **Bilingual UI (fa/en)** with full RTL, Auto language mode, and store `_locales` | ✅ |
| 📦 | **Chrome / Edge / Firefox MV3** packaging (`npm run build`, `build:firefox`, `zip:chrome`, `zip:firefox`) | ✅ |
| 📋 | **Paste interception** (toggle in popup, on by default) and **submit guard** (Enter / Send) | ✅ |
| 📎 | **Text file attachment redaction** (file picker / drop / clipboard file): `.env`, logs, JSON/YAML, source files; images passthrough; oversized / `.p12`/`.kdbx` warned | ✅ |
| 🛡️ | **Pre-send Review Bar** (Shadow DOM): Mask & Send / Edit / Send Anyway, plus Mask & Attach / Attach Anyway for files | ✅ |
| ♻️ | **Reversible unmasking** via `chrome.storage.session` vault + Reveal / Hide / Copy Unmasked on replies | ✅ |
| 🎛️ | **Popup:** enable, paste, file scan, language, detectors, allow/deny lists, session counter, Clear Session Vault | ✅ |
| 🧱 | **Fail-closed** rewrite verification on ChatGPT, Claude and Gemini adapters | ✅ |
| 🧠 | Optional local ONNX NER | 🔜 Planned |
| 📄 | PDF / image OCR redaction | 🔜 Planned |
| ➕ | More AI chat sites | 🔜 Planned |

## How it works

```mermaid
flowchart LR
    U([User types or pastes]) --> G{Paste / Submit guard}
    G -->|composer not found| B[/Block + review banner/]
    G --> D[Detector pipeline]
    subgraph core [Pure core: no DOM, no I/O]
      D --> S[Secrets]
      D --> P[PII + checksums]
      S --> R[Overlap resolver]
      P --> R
      R --> M[Masker]
      M <--> V[(Session vault<br/>chrome.storage.session)]
    end
    M -->|review bar| UI[Mask & Send / Edit / Send Anyway]
    UI -->|write back + verify| A[Site adapter]
    A -->|write failed| B
    A -->|masked text| Chat[Composer]
    Chat --> AI[[AI chat site]]
    AI -->|reply with placeholders| O[Unmasker]
    O --> V
```

Details, threat model and design decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Example

```text
You type:    Why does postgres://admin:s3cret@10.0.0.5:5432/app refuse my login?
             Contact: alice@example.com, کد ملی ۰۰۱۳۵۴۲۴۱۹
Site sees:   Why does [DB_CONNECTION_STRING_1] refuse my login?
             Contact: [EMAIL_1], کد ملی [IR_NATIONAL_ID_1]
Reply shows: ... check the credentials in postgres://admin:s3cret@10.0.0.5:5432/app ...
             (via Reveal originals — local only)
```

## Load unpacked in Chrome (manual test)

Requires Node.js 22.12 or newer.

```bash
git clone https://github.com/saeedzarbi/prompt-aegis.git
cd prompt-aegis
npm install
npm run check      # typecheck + tests
npm run build      # bundles into ./dist
```

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `dist/` folder
4. Pin **Prompt Aegis** and confirm the popup shows protection **On**
5. Open each site and try the checklist below

### Manual verification checklist

| Step | ChatGPT | Claude | Gemini |
| --- | --- | --- | --- |
| Paste `mail test@example.com` into the composer | Review bar appears | same | same |
| Choose **Mask & Send** | Composer shows `[EMAIL_1]`, message sends | same | same |
| Paste a secret and choose **Edit** | Masked text stays for editing | same | same |
| **Send Anyway** asks for confirmation, then sends once | yes | yes | yes |
| Force a bad rewrite (DevTools: break composer) | Send blocked banner | same | same |
| Reply containing `[EMAIL_1]` | Reveal / Hide / Copy Unmasked | same | same |
| Popup → Clear Session Vault | Counter resets; reveals stop until new masks | same | same |

## Development

```bash
npm run typecheck
npm test
npm run build            # Chrome / Edge → ./dist
npm run build:firefox    # Firefox MV3 → ./dist-firefox
npm run zip:chrome       # release/prompt-aegis-v1.2.0-chrome-edge.zip
npm run zip:firefox      # release/prompt-aegis-v1.2.0-firefox.zip
```

Privacy policy: [PRIVACY.md](PRIVACY.md). Store listing copy: [docs/STORE_LISTING.md](docs/STORE_LISTING.md).

### Project layout

```text
src/core/           pure TypeScript engine: types, checksums, detectors, masker, settings, i18n
src/adapters/       one small class per chat site (selectors + editor write path)
src/content/        content script, guard, session vault, review bar, unmasker
src/popup/          settings UI (bilingual RTL)
_locales/           Chrome/Firefox extension locale messages (en, fa)
scripts/            build + zip packaging (no runtime deps)
tests/              unit + happy-dom integration + security invariants
docs/ARCHITECTURE.md
docs/STORE_LISTING.md
PRIVACY.md
```

### Using the engine directly

```ts
import { createMasker } from "./src/core";

const masker = createMasker();
const { maskedText, mapping } = masker.mask("Mail alice@example.com");
// maskedText === "Mail [EMAIL_1]"
masker.unmask("Sure, I'll write to [email_1].");
// "Sure, I'll write to alice@example.com."
```

## Limitations

- Detection is deterministic pattern matching with checksums. It will not recognise free-form names or addresses without a recognisable shape.
- Binary / image attachments are not OCR’d; only text-like files are scanned.
- Chat UIs change often. When selectors break, the extension fails closed.
- A 10-digit number that happens to satisfy the national ID checksum will be masked (~1 in 11 random 10-digit numbers).

## Security

Please report vulnerabilities privately, see [SECURITY.md](SECURITY.md).

## Contributing

Contributions are welcome, especially detectors for other countries and selector fixes. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Saeed Zarbi · [Ramona Sepehr](https://ramonasep.ir)
