/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from "vitest";
import { createMasker } from "../src/core/masker";
import {
  MAX_INSPECT_BYTES,
  assignFilesToInput,
  buildMaskedFiles,
  buildSanitizedFile,
  classifyByNameAndMime,
  clearFileInput,
  scanFile,
  scanFiles,
  shouldInterceptFilesSync,
} from "../src/content/file-guard";
import { fixtures, toPersianDigits } from "./helpers";

function textFile(name: string, content: string, type = "text/plain"): File {
  return new File([content], name, { type, lastModified: 1_700_000_000_000 });
}

function binaryFile(name: string, bytes: number[], type = "application/octet-stream"): File {
  return new File([new Uint8Array(bytes)], name, { type, lastModified: 1_700_000_000_000 });
}

describe("classifyByNameAndMime", () => {
  it("classifies common text/config/source extensions as inspectable", () => {
    for (const name of [".env", ".env.local", "secrets.json", "out.log", "main.py", "Dockerfile", "id_rsa"]) {
      expect(classifyByNameAndMime(textFile(name, "x")), name).toBe("inspectable-text");
    }
  });

  it("classifies images as passthrough", () => {
    expect(classifyByNameAndMime(new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" }))).toBe(
      "passthrough",
    );
  });

  it("classifies high-risk binaries as sensitive-binary", () => {
    for (const name of ["vault.kdbx", "cert.p12", "store.jks", "data.sqlite"]) {
      expect(classifyByNameAndMime(binaryFile(name, [1, 2, 3])), name).toBe("sensitive-binary");
    }
  });
});

describe("shouldInterceptFilesSync", () => {
  it("intercepts text secrets candidates but not image-only batches", () => {
    expect(shouldInterceptFilesSync([textFile(".env", "x")])).toBe(true);
    expect(shouldInterceptFilesSync([binaryFile("a.kdbx", [1])])).toBe(true);
    expect(
      shouldInterceptFilesSync([new File([new Uint8Array([1])], "a.png", { type: "image/png" })]),
    ).toBe(false);
  });
});

describe("scanFile / scanFiles", () => {
  it("masks .env / .json / .log / .py files with secrets into a sanitized File", async () => {
    const masker = createMasker();
    const env = textFile(
      ".env",
      [`AWS_ACCESS_KEY_ID=${fixtures.awsKey()}`, "DATABASE_URL=postgres://u:p@db:5432/app", "CONTACT=alice@example.com"].join(
        "\n",
      ),
    );
    const json = textFile("cfg.json", JSON.stringify({ email: "bob@corp.io" }), "application/json");
    const log = textFile("app.log", `user ${toPersianDigits("0013542419")} logged in`);
    const py = textFile("main.py", 'password = "hunter2hunter2"\n');

    const batch = await scanFiles([env, json, log, py], masker);
    expect(batch.needsReview).toBe(true);
    expect(batch.detections.length).toBeGreaterThan(0);

    const finalFiles = buildMaskedFiles(batch.results, masker);
    expect(finalFiles).toHaveLength(4);
    expect(finalFiles[0]!.name).toBe(".env");
    expect(finalFiles[0]!.lastModified).toBe(env.lastModified);

    const envText = await finalFiles[0]!.text();
    expect(envText).not.toContain(fixtures.awsKey());
    expect(envText).toContain("[AWS_ACCESS_KEY_1]");
    expect(envText).toContain("[DB_CONNECTION_STRING_1]");
    expect(envText).toContain("[EMAIL_1]");

    const jsonText = await finalFiles[1]!.text();
    expect(jsonText).toContain("[EMAIL_2]");
    expect(jsonText).not.toContain("bob@corp.io");

    const logText = await finalFiles[2]!.text();
    expect(logText).toContain("[IR_NATIONAL_ID_1]");

    const pyText = await finalFiles[3]!.text();
    expect(pyText).toContain("[GENERIC_SECRET_1]");
    expect(pyText).not.toContain("hunter2hunter2");

    // Session vault / masker mapping populated for unmasker reuse.
    expect(masker.size).toBeGreaterThanOrEqual(4);
    expect(masker.getMapping()["[EMAIL_1]"]).toBe("alice@example.com");
  });

  it("allows clean text files without review", async () => {
    const masker = createMasker();
    const batch = await scanFiles([textFile("notes.txt", "hello world, no secrets here")], masker);
    expect(batch.needsReview).toBe(false);
    expect(batch.results[0]?.status).toBe("clean");
  });

  it("passes images through untouched", async () => {
    const masker = createMasker();
    const img = new File([new Uint8Array([137, 80, 78, 71])], "a.png", { type: "image/png" });
    const result = await scanFile(img, masker);
    expect(result.status).toBe("passthrough");
    expect(result.file).toBe(img);
  });

  it("does not corrupt a null-byte binary file with a .txt extension", async () => {
    const masker = createMasker();
    const fakeTxt = binaryFile("readme.txt", [72, 105, 0, 33], "text/plain");
    const result = await scanFile(fakeTxt, masker);
    expect(result.status).toBe("passthrough");
    const bytes = new Uint8Array(await result.file.arrayBuffer());
    expect([...bytes]).toEqual([72, 105, 0, 33]);
  });

  it("flags oversized text files and sensitive binaries for review", async () => {
    const masker = createMasker();
    const big = new File([new Uint8Array(MAX_INSPECT_BYTES + 1).fill(65)], "huge.log", {
      type: "text/plain",
    });
    const kdbx = binaryFile("vault.kdbx", [1, 2, 3, 4]);
    const batch = await scanFiles([big, kdbx], masker);
    expect(batch.needsReview).toBe(true);
    expect(batch.results.map((r) => r.status)).toEqual(["oversized", "sensitive-binary"]);
    // No Masker commit for these — originals preserved by buildMaskedFiles.
    const out = buildMaskedFiles(batch.results, masker);
    expect(out[0]).toBe(big);
    expect(out[1]).toBe(kdbx);
  });
});

describe("buildSanitizedFile / input helpers", () => {
  it("preserves filename, type, and lastModified", () => {
    const original = textFile("secrets.env", "x=1", "text/plain");
    const sanitized = buildSanitizedFile(original, "x=[GENERIC_SECRET_1]");
    expect(sanitized.name).toBe("secrets.env");
    expect(sanitized.type).toBe("text/plain");
    expect(sanitized.lastModified).toBe(original.lastModified);
  });

  it("Cancel on <input type=file> clears input.files", () => {
    document.body.innerHTML = `<input id="f" type="file" />`;
    const input = document.querySelector<HTMLInputElement>("#f")!;
    assignFilesToInput(input, [textFile(".env", "API_KEY=abcd1234efgh5678")]);
    expect(input.files?.length).toBe(1);
    clearFileInput(input);
    expect(input.files?.length ?? 0).toBe(0);
    expect(input.value).toBe("");
  });
});
