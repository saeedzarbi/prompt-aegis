# Security Policy

Prompt Aegis exists to protect sensitive data, so security reports are taken seriously.

## Supported versions

The project is in an early preview. Only the latest commit on `main` is supported.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private vulnerability reporting: go to the **Security** tab of this repository and choose **Report a vulnerability**.

Helpful details: affected version or commit, a minimal reproduction (for example a prompt that should have been masked but was not), the browser and site involved, and the impact you expect.

You can expect an acknowledgement within a few days. Fixes are developed privately where possible and credited to the reporter unless you prefer otherwise.

## What counts as a vulnerability

- Any way for the extension to transmit prompt contents, placeholders or mappings off the device.
- A bypass of the submit guard that lets unmasked, detectable data reach the site without the user's choice.
- Persistence of the token mapping beyond the page session.
- Permission or CSP weakening, or a dependency that introduces network access.
- Regular-expression denial of service in a detector.

## What does not count

- Data that has no recognisable shape (free-form names, addresses or business secrets). This is a documented limitation, see the README.
- Attacks that require a compromised browser, malicious extensions or physical access.
- Chat UI selectors breaking after a site redesign (please open a normal issue; the extension is designed to fail closed).
