/**
 * Zip a built extension directory with manifest.json at the archive root.
 * Uses only Node stdlib (no runtime zip dependencies).
 *
 * Usage:
 *   node scripts/package.mjs chrome
 *   node scripts/package.mjs firefox
 */
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { finished } from "node:stream/promises";
import { deflateRawSync, crc32 } from "node:zlib";

const target = process.argv[2] === "firefox" ? "firefox" : "chrome";
const version = JSON.parse(await readFile("package.json", "utf8")).version;
const srcDir = target === "firefox" ? "dist-firefox" : "dist";
const outName =
  target === "firefox"
    ? `prompt-aegis-v${version}-firefox.zip`
    : `prompt-aegis-v${version}-chrome-edge.zip`;

await mkdir("release", { recursive: true });
const outPath = join("release", outName);

const files = await listFiles(srcDir);
if (!files.some((f) => f.replace(/\\/g, "/").endsWith("manifest.json"))) {
  throw new Error(`No manifest.json under ${srcDir}. Run the matching build first.`);
}

// README media such as assets/demo.gif is not part of the extension bundle.
const readmeMedia = files.filter((f) => {
  const norm = f.replace(/\\/g, "/");
  return norm === "demo.gif" || norm.endsWith("/demo.gif");
});
if (readmeMedia.length > 0) {
  throw new Error(
    `Store zip must not include README media (${readmeMedia.join(", ")}). Only extension icons belong in the bundle.`,
  );
}

await writeZip(outPath, srcDir, files);
console.log(`Wrote ${outPath} (${files.length} files)`);

async function listFiles(dir, acc = []) {
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    const info = await stat(path);
    if (info.isDirectory()) await listFiles(path, acc);
    else acc.push(path);
  }
  return acc;
}

/**
 * Minimal ZIP (store + deflate) writer — enough for browser store uploads.
 * Paths use forward slashes; no extra root folder is introduced.
 */
async function writeZip(zipPath, rootDir, absoluteFiles) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const abs of absoluteFiles) {
    const rel = relative(rootDir, abs).split(sep).join("/");
    const data = await readFile(abs);
    const compressed = deflateRawSync(data);
    const useDeflate = compressed.length < data.length;
    const payload = useDeflate ? compressed : data;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(data) >>> 0;
    const nameBuf = Buffer.from(rel, "utf8");

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const localOffset = offset;
    chunks.push(local, nameBuf, payload);
    offset += local.length + nameBuf.length + payload.length;

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(0, 14);
    cen.writeUInt32LE(checksum, 16);
    cen.writeUInt32LE(payload.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt16LE(0, 30);
    cen.writeUInt16LE(0, 32);
    cen.writeUInt16LE(0, 34);
    cen.writeUInt16LE(0, 36);
    cen.writeUInt32LE(0, 38);
    cen.writeUInt32LE(localOffset, 42);
    central.push(cen, nameBuf);
  }

  const centralStart = offset;
  for (const part of central) {
    chunks.push(part);
    offset += part.length;
  }
  const centralSize = offset - centralStart;
  const count = absoluteFiles.length;

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(centralStart, 16);
  end.writeUInt16LE(0, 20);
  chunks.push(end);

  const stream = createWriteStream(zipPath);
  for (const part of chunks) stream.write(part);
  stream.end();
  await finished(stream);
}
