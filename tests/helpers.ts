/** Convert ASCII digits to Persian (۰-۹) digits. */
export function toPersianDigits(input: string): string {
  return input.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d)));
}

/** Convert ASCII digits to Arabic-Indic (٠-٩) digits. */
export function toArabicIndicDigits(input: string): string {
  return input.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
}

/** Append the Luhn check digit to a numeric prefix. */
export function withLuhn(prefix: string): string {
  let sum = 0;
  let double = true;
  for (let i = prefix.length - 1; i >= 0; i--) {
    let n = Number(prefix[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return prefix + String((10 - (sum % 10)) % 10);
}

/**
 * Secret-shaped fixtures are assembled at runtime so that the repository never contains a
 * literal that secret scanners (including GitHub push protection) could mistake for a real key.
 */
export const fixtures = {
  awsKey: () => "AKIA" + "IOSFODNN7" + "EXAMPLE",
  githubPat: () => "ghp_" + "a1B2c3D4e5F6".repeat(3),
  githubFineGrained: () => "github_pat_" + "11ABCDEFG0" + "_" + "x9Y8z7W6v5U4t3S2r1Q0p9",
  jwt: () => ["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ", "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"].join("."),
  pem: () =>
    ["-----BEGIN RSA " + "PRIVATE KEY-----", "MIIBOgIBAAJBAKj34GkxFhD90vcNLYLInFEX6Ppy1tPf9Cnzj4p4WGeKLs1Pt8Qu", "-----END RSA " + "PRIVATE KEY-----"].join("\n"),
};
