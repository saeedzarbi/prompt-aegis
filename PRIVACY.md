# Privacy Policy — Prompt Aegis

**English** | [فارسی](#سیاست-حریم-خصوصی)

**Effective date:** 2026-04-11  
**Developer:** Saeed Zarbi  
**Company:** Ramona Sepehr — [https://ramonasep.ir](https://ramonasep.ir)  
**Contact:** via [ramonasep.ir](https://ramonasep.ir) or the [GitHub repository](https://github.com/saeedzarbi/prompt-aegis)

## Summary

Prompt Aegis is a **local-only** browser extension. It does **not** collect, transmit, sell, or share personal data. It never phones home.

## What the extension does

On supported AI chat sites (ChatGPT, Claude, Gemini), the extension scans text you are about to send (and optional text-file attachments) for secrets and personal identifiers, then offers to replace them with placeholders before submit. Placeholder mappings stay in the browser session only.

## Data collection

| Category | Collected? |
| --- | --- |
| Telemetry / analytics | **No** |
| Crash reports | **No** |
| Account / identity | **No** |
| Prompt contents off-device | **No** |
| Ads / tracking pixels | **No** |

## Network access

The extension Content Security Policy includes `connect-src 'none'`. There are **zero** network requests from extension pages or the content script: no `fetch`, XHR, WebSocket, beacons, or remote scripts/fonts.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Persist settings (toggles, allowlist/denylist, language) in `chrome.storage.local` and keep the session placeholder vault in `chrome.storage.session`. |

No host permissions beyond the content-script match patterns for the three supported HTTPS chat sites. No `tabs`, `history`, `webRequest`, or clipboard read permissions.

## Local storage only

- **Settings** — stored locally on your device.
- **Session vault** — placeholder → original mappings for the current browser session; cleared when the session ends or when you use “Clear Session Vault”.
- Nothing is synced to a developer server (there is none).

## Third parties

The extension has **no runtime dependencies** and loads **no** third-party scripts, stylesheets, or fonts.

## Contact

Questions about privacy: Saeed Zarbi / Ramona Sepehr — [https://ramonasep.ir](https://ramonasep.ir).

---

## سیاست حریم خصوصی

**تاریخ اجرا:** ۲۰۲۶-۰۴-۱۱  
**توسعه‌دهنده:** سعید ضربی  
**شرکت:** رامونا سپهر — [https://ramonasep.ir](https://ramonasep.ir)

### خلاصه

Prompt Aegis یک افزونهٔ **کاملاً محلی** است. هیچ داده‌ای را جمع‌آوری، ارسال، فروش یا به‌اشتراک نمی‌گذارد و هیچ ارتباط شبکه‌ای («تله‌متری») ندارد.

### دسترسی شبکه

سیاست امنیتی محتوا شامل `connect-src 'none'` است؛ افزونه **هیچ** درخواست شبکه‌ای انجام نمی‌دهد.

### مجوزها

فقط مجوز `storage` برای ذخیرهٔ تنظیمات و خزانهٔ نشست روی دستگاه شما. محتوای پرامپت هرگز از دستگاه خارج نمی‌شود.

### تماس

سعید ضربی / رامونا سپهر — [https://ramonasep.ir](https://ramonasep.ir)
