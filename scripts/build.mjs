// Bundles the extension into ./dist. Load that folder via chrome://extensions -> "Load unpacked".
import { deflateSync } from "node:zlib";
import { build } from "esbuild";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/icons", { recursive: true });

await build({
  entryPoints: {
    content: "src/content/index.ts",
    popup: "src/popup/popup.ts",
    background: "src/background/index.ts",
  },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome110",
  minify: false, // keep output readable: auditability matters more than size
  sourcemap: false,
  logLevel: "info",
});


await copyFile("manifest.json", "dist/manifest.json");
await copyFile("src/popup/index.html", "dist/popup.html");
await copyFile("src/popup/popup.css", "dist/popup.css");

// Icons: copy SVG sources and generate crisp PNGs for the toolbar / store listing.
await copyFile("assets/icons/icon.svg", "dist/icons/icon.svg");
for (const size of [16, 32, 48, 128]) {
  const png = renderShieldPng(size);
  await writeFile(join("dist/icons", `icon${size}.png`), png);
  await writeFile(join("assets/icons", `icon${size}.png`), png);
}

console.log("Built extension in ./dist");

/** Minimal PNG encoder for a flat-colour "Aegis" shield mark (no image tooling deps). */
function renderShieldPng(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = size * 0.42;
  const top = size * 0.12;
  const bottom = size * 0.92;
  const halfW = size * 0.34;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const inside = pointInShield(x, y, cx, cy, top, bottom, halfW);
      if (inside) {
        // Slate navy fill
        pixels[i] = 0x0f;
        pixels[i + 1] = 0x17;
        pixels[i + 2] = 0x2a;
        pixels[i + 3] = 0xff;
        // Inner highlight chevron
        if (y > size * 0.28 && y < size * 0.55 && Math.abs(x - cx) < size * 0.12 - (y - size * 0.28) * 0.15) {
          pixels[i] = 0x38;
          pixels[i + 1] = 0xbd;
          pixels[i + 2] = 0xf8;
        }
      } else {
        pixels[i + 3] = 0x00;
      }
    }
  }
  return encodePng(size, size, pixels);
}

function pointInShield(x, y, cx, _cy, top, bottom, halfW) {
  if (y < top || y > bottom) return false;
  const t = (y - top) / (bottom - top);
  // Width tapers toward the tip.
  const width = halfW * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45);
  return Math.abs(x - cx) <= width;
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const chunks = [pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}
