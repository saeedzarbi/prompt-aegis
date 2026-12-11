# Store Listing Copy — Prompt Aegis v1.2.0

Ready-to-paste text for Chrome Web Store, Microsoft Edge Add-ons, and Firefox AMO.  
Developer: **Saeed Zarbi** · Company: **Ramona Sepehr** ([https://ramonasep.ir](https://ramonasep.ir))

---

## English

### Short description (≤132 chars where required)

Local-only masking of secrets & PII (incl. Iranian IDs) before ChatGPT, Claude, or Gemini. Zero telemetry.

### Detailed description

**Prompt Aegis** masks secrets and personal data in your prompts *before* they reach AI chat sites — entirely on your device.

**What it protects**
- API keys, tokens, JWTs, PEM private keys, database URLs
- Emails, IPv4 addresses, payment cards
- Iranian National ID, Sheba (IBAN), bank cards, phone numbers, postal codes
- Optional scan of attached text files

**How it works**
1. You type or paste into ChatGPT, Claude, or Gemini.
2. If sensitive data is detected, a review bar offers **Mask & Send**, **Edit**, or **Send unmasked once**.
3. Placeholders like `[EMAIL_1]` go to the model; originals stay in a session vault you can reveal locally.

**Privacy by design**
- Permission: `storage` only
- CSP: `connect-src 'none'` — no network calls from the extension
- No accounts, ads, analytics, or remote fonts/scripts
- Open source: https://github.com/saeedzarbi/prompt-aegis

Built by Saeed Zarbi · Ramona Sepehr (https://ramonasep.ir)

### Single Purpose Statement

This extension’s single purpose is to detect and locally mask secrets and personally identifiable information in prompts and text attachments on supported AI chat websites before the user submits them, without transmitting that data off the device.

### Permission justifications

| Permission / access | Justification |
| --- | --- |
| `storage` | Save user settings (enable/disable, detector toggles, allowlist/denylist, language) in local storage and keep session-only placeholder mappings in session storage. No data leaves the browser. |
| Content script on `https://chatgpt.com/*` | Intercept composer submit/paste/file attach on ChatGPT to offer local masking before send. |
| Content script on `https://claude.ai/*` | Same for Claude. |
| Content script on `https://gemini.google.com/*` | Same for Gemini. |

---

## فارسی

### توضیح کوتاه

ماسک‌کردن محلی اسرار و اطلاعات شخصی (از جمله شناسه‌های ایرانی) پیش از ارسال به ChatGPT، Claude یا Gemini. بدون تله‌متری.

### توضیح کامل

**Prompt Aegis** اسرار و داده‌های شخصی را در پرامپت شما *پیش از* رسیدن به سایت‌های گفت‌وگوی هوش مصنوعی ماسک می‌کند — کاملاً روی دستگاه خودتان.

**چه چیزی را محافظت می‌کند**
- کلیدهای API، توکن‌ها، JWT، کلیدهای خصوصی PEM، آدرس پایگاه‌داده
- ایمیل، IPv4، کارت بانکی
- کد ملی، شبا، شماره کارت ایرانی، شماره تماس، کد پستی
- اسکن اختیاری فایل‌های متنی پیوست

**حریم خصوصی**
- فقط مجوز `storage`
- `connect-src 'none'` — بدون درخواست شبکه
- بدون حساب کاربری، تبلیغات یا آنالیتیکس

توسعه‌یافته توسط سعید ضربی · رامونا سپهر (https://ramonasep.ir)

### بیان هدف واحد

تنها هدف این افزونه شناسایی و ماسک‌کردن محلی اسرار و اطلاعات قابل‌شناسایی شخصی در پرامپت‌ها و پیوست‌های متنی در وب‌سایت‌های پشتیبانی‌شدهٔ گفت‌وگوی هوش مصنوعی، پیش از ارسال توسط کاربر است؛ بدون ارسال آن داده‌ها به خارج از دستگاه.

---

## Submission checklist

### Chrome Web Store

1. `npm run build` then `npm run zip:chrome` → `release/prompt-aegis-v1.2.0-chrome-edge.zip`
2. Confirm zip root contains `manifest.json` (not a nested folder).
3. Dashboard → New item → upload zip.
4. Paste EN description; attach 128×128+ icons from `dist/icons/`.
5. Single purpose + permission justifications (above).
6. Privacy: link to `PRIVACY.md` / https://ramonasep.ir (or hosted privacy URL).
7. Category: Productivity / Developer Tools. Distribution: Public.
8. Submit for review.

### Microsoft Edge Add-ons

1. Same package as Chrome (`zip:chrome`) — MV3 Chromium bundle.
2. Partner Center → Create offer → upload zip.
3. Reuse EN (+ optional FA) listing copy and privacy policy URL.
4. Declare `storage` only; list ChatGPT / Claude / Gemini content-script hosts.
5. Submit.

### Firefox AMO (addons.mozilla.org)

1. `npm run build:firefox` then `npm run zip:firefox` → `release/prompt-aegis-v1.2.0-firefox.zip`
2. Verify `browser_specific_settings.gecko.id` is `prompt-aegis@ramonasep.ir`.
3. Verify `background.scripts` (not `service_worker`) and `data_collection_permissions.required: ["none"]`.
4. AMO → Submit new add-on → upload zip.
5. Paste listing + privacy policy; set data collection to none.
6. Submit for review.

### Pre-flight (all stores)

- [ ] `npm test` green
- [ ] `npm run build` and `npm run build:firefox` green
- [ ] Manual smoke: mask email + Iranian national ID on each site
- [ ] Popup language Auto / فارسی / English and RTL layout
- [ ] Confirm DevTools Network for extension origin shows no requests
