# Contributing

Thanks for helping improve Prompt Aegis. The project values a **small, auditable codebase** over feature count.

## Ground rules

1. **No network access, ever.** Do not add `fetch`, `XMLHttpRequest`, `WebSocket`, remote scripts or telemetry. `tests/security-invariants.test.ts` enforces this.
2. **No runtime dependencies.** Dev dependencies for building and testing are fine.
3. **No new permissions** or host patterns without a written justification in the pull request.
4. **Fail closed.** If the extension cannot be sure it protected the user, it should block, not allow.
5. **Never commit real secrets or personal data**, not even in tests. Build secret-shaped fixtures at runtime (see `tests/helpers.ts`) so scanners do not flag them.

## Setup

```bash
npm install
npm run check   # typecheck + tests
npm run build
```

Node.js 22.12 or newer is required.

## Adding a detector

1. Create it in `src/core/detectors/` using `regexDetector` or by implementing `Detector` directly.
2. Pick a `priority` that matches how specific it is (secrets outrank PII; checksum-validated outranks pattern-only).
3. Use a checksum or structural validation whenever the identifier has one. Avoid broad patterns that match ordinary prose or code.
4. Add it to `piiDetectors` or `secretDetectors`, and add the new `EntityType` to `src/core/types.ts`.
5. Add tests covering: valid samples, invalid samples (bad checksum, wrong length), boundaries (embedded in longer digit runs or words) and, where relevant, non-Latin digits.

## Fixing or adding a site adapter

- Extend `BaseAdapter` and only declare hostnames and selectors.
- Prefer `aria-label`, `role` and `data-testid` over class names. List selectors from most to least specific.
- Include the hostname's negative cases in `tests/guard.test.ts` (look-alike domains, HTTP).
- Describe in the pull request how you verified the selectors on the live site and the date.

## Pull requests

- Keep them focused; one concern per PR.
- `npm run check` must pass.
- Update `README.md` and `docs/ARCHITECTURE.md` when behaviour or guarantees change.
- Use clear, imperative commit messages ("Add Spanish DNI detector").

## Reporting bugs

Open an issue with the (synthetic!) text that was mis-detected or missed. For security issues follow [SECURITY.md](SECURITY.md) instead.
