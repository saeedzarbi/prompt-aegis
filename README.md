# Prompt Aegis

[![CI](https://github.com/saeedzarbi/prompt-aegis/actions/workflows/ci.yml/badge.svg)](https://github.com/saeedzarbi/prompt-aegis/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4)
![Status](https://img.shields.io/badge/status-early%20scaffold-orange)

**A local-only, auditable browser extension that masks secrets and personal data before they reach AI chat interfaces** such as ChatGPT, Claude and Gemini, and restores them in the replies so the conversation still reads naturally.

> **Status: early scaffold (v0.1).** The detection and masking engine is implemented and tested. The site adapters are starter implementations that have **not** yet been verified against the live sites, so treat this as a developer preview, not a finished security product.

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

## Features and roadmap

| | Capability | Status |
| --- | --- | --- |
| 🔑 | **Secrets:** AWS access keys, GitHub tokens (`ghp_`, `gho_`, `github_pat_`, …), JWTs, PEM private keys, generic `api_key` / `token` / `password` assignments and `Bearer` tokens, database connection strings | ✅ Implemented |
| 👤 | **PII:** email addresses, IPv4 addresses, credit cards (Luhn) | ✅ Implemented |
| 🇮🇷 | **Iranian identifiers with real checksums:** national ID (mod 11), Sheba / IBAN (ISO 7064 mod 97-10), bank card numbers (Luhn + issuer BIN). Latin, Persian (۰-۹) and Arabic-Indic (٠-٩) digits | ✅ Implemented |
| ♻️ | **Reversible unmasking:** session-scoped, memory-only mapping; restores placeholders even if the model changes the brackets, case or spacing | ✅ Implemented |
| 🧱 | **Fail-closed submit guard** with starter ChatGPT, Claude and Gemini adapters | 🟡 Starter (selectors need live verification) |
| 📋 | Paste-time masking and per-item allow / ignore controls | 🔜 Planned |
| 🧠 | Optional local ONNX named-entity recognition (names, addresses, organisations), opt-in, model bundled with the extension | 🔜 Planned |
| 📄 | PDF and image redaction before upload (local OCR) | 🔜 Planned |
| 🌐 | Firefox build, more sites (Copilot, Perplexity, …) | 🔜 Planned |

## How it works

```mermaid
flowchart LR
    U([User types a prompt]) --> G{Submit guard<br/>Enter / Send button}
    G -->|composer not found| B[/Block send + notice/]
    G --> D[Detector pipeline]
    subgraph core [Pure core: no DOM, no I/O]
      D --> S[Secrets]
      D --> P[PII + checksums]
      S --> R[Overlap resolver]
      P --> R
      R --> M[Masker]
      M <--> V[(Token vault<br/>session memory only)]
    end
    M -->|write back + verify| A[Site adapter]
    A -->|write failed| B
    A -->|masked text| UI[Composer: user reviews and sends]
    UI --> AI[[AI chat site]]
    AI -->|reply with placeholders| O[Response observer]
    O --> V
    V -->|unmask| O
```

Details, threat model and design decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Example

```text
You type:    Why does postgres://admin:s3cret@10.0.0.5:5432/app refuse my login?
             Contact: alice@example.com, کد ملی ۰۰۱۳۵۴۲۴۱۹
Site sees:   Why does [DB_CONNECTION_STRING_1] refuse my login?
             Contact: [EMAIL_1], کد ملی [IR_NATIONAL_ID_1]
Reply shows: ... check the credentials in postgres://admin:s3cret@10.0.0.5:5432/app ...
```

The first Enter masks the prompt in place so you can review it; a second Enter sends it.

## Development

Requires Node.js 22.12 or newer.

```bash
git clone https://github.com/saeedzarbi/prompt-aegis.git
cd prompt-aegis
npm install
npm run check      # typecheck + tests
npm run build      # bundles the extension into ./dist
```

Load it in Chrome or any Chromium browser: open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the `dist/` folder.

### Project layout

```text
src/core/           pure TypeScript engine: types, checksums, detectors, masker
src/adapters/       one small class per chat site (selectors only)
src/content/        content script and the testable fail-closed guard
src/popup/          minimal popup (on/off switch)
tests/              unit tests, including security-invariant tests for the manifest and zero-network rule
docs/ARCHITECTURE.md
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

Be clear about what this does not do yet:

- Detection is deterministic pattern matching with checksums. It will not recognise free-form names, addresses or company secrets without a recognisable shape.
- Masking happens at submit time on the text in the composer. File uploads, images and pasted attachments are not inspected yet.
- Selectors for the three sites are starter implementations and chat UIs change often. When they break, the extension fails closed by blocking the send.
- A 10-digit number that happens to satisfy the national ID checksum will be masked (roughly 1 in 11 random 10-digit numbers pass), which errs on the side of privacy.

## Security

Please report vulnerabilities privately, see [SECURITY.md](SECURITY.md).

## Contributing

Contributions are welcome, especially detectors for other countries and selector fixes. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Saeed Zarbi
