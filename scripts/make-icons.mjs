// Generates the app icons from the pixel-art logo in src/renderer/ui/logo.js:
//   build/icon.png  512×512, used for the window icon and Linux builds
//   build/icon.ico  multi-size Windows icon (16–256 px), drawn crisp at each size
//
// Run with: npm run icons   (no dependencies needed)

import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALIEN, COLORS, CORNER_RADIUS, GRID, OFFSET, alienCells } from '../src/renderer/ui/logo.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build');

// Faint "stars" in the background (canvas cells), shown on larger sizes.
const STARS = [
  [14, 6],
  [1, 11],
  [12, 14],
  [3, 14],
];

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

/** Fraction of a pixel covered by the rounded background square (4×4 supersampled). */
function coverage(px, py, cell) {
  const r = CORNER_RADIUS;
  let hits = 0;
  for (let sy = 0; sy < 4; sy++) {
    for (let sx = 0; sx < 4; sx++) {
      const u = (px + (sx + 0.5) / 4) / cell;
      const v = (py + (sy + 0.5) / 4) / cell;
      const cx = Math.min(Math.max(u, r), GRID - r);
      const cy = Math.min(Math.max(v, r), GRID - r);
      if ((u - cx) ** 2 + (v - cy) ** 2 <= r * r) hits++;
    }
  }
  return hits / 16;
}

/** Renders the logo at `size`×`size` pixels. Returns RGBA bytes. */
export function render(size) {
  const cell = size / GRID;
  const big = size >= 64;
  const rgba = new Uint8Array(size * size * 4);

  const grid = new Map(alienCells().map((c) => [`${c.x},${c.y}`, c.char]));
  const tips = alienCells().filter((c) => c.char === 'A');
  const top = hex(COLORS.bgTop);
  const bottom = hex(COLORS.bgBottom);
  const green = hex(COLORS.G);
  const pink = hex(COLORS.A);
  const glowCenter = { x: OFFSET.x + ALIEN[0].length / 2, y: OFFSET.y + ALIEN.length / 2 + 0.5 };

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const alpha = coverage(px, py, cell);
      if (alpha === 0) continue;
      const u = (px + 0.5) / cell;
      const v = (py + 0.5) / cell;
      const cx = Math.floor(u);
      const cy = Math.floor(v);

      // Background gradient.
      let color = mix(top, bottom, (u + v) / (2 * GRID));

      if (big) {
        // Soft green glow behind the alien.
        const d = Math.hypot(u - glowCenter.x, v - glowCenter.y) / 7.5;
        if (d < 1) color = mix(color, green, 0.32 * (1 - d) ** 2);
        // Pink bloom around the antenna tips.
        for (const t of tips) {
          const dt = Math.hypot(u - (t.x + 0.5), v - (t.y + 0.5)) / 1.8;
          if (dt < 1) color = mix(color, pink, 0.55 * (1 - dt) ** 2);
        }
        // Stars: a small square in the middle of the cell.
        for (const [sx, sy] of STARS) {
          if (cx === sx && cy === sy && Math.abs(u - sx - 0.5) < 0.22 && Math.abs(v - sy - 0.5) < 0.22) {
            color = mix(color, [255, 255, 255], 0.55);
          }
        }
      }

      const ch = grid.get(`${cx},${cy}`);
      if (ch) {
        color = hex(COLORS[ch]);
        if (size >= 128) {
          // LED-matrix look: thin dark gaps between the alien's pixels.
          const fx = u - cx;
          const fy = v - cy;
          const gap = 0.07;
          if (fx < gap || fy < gap || fx > 1 - gap || fy > 1 - gap) color = mix(color, [0, 0, 0], 0.28);
          // Subtle top-left shine on each pixel.
          else if (fx < 0.3 && fy < 0.3) color = mix(color, [255, 255, 255], 0.12);
        }
      }

      if (size >= 128 && Math.floor(py / (cell / 8)) % 2 === 1) {
        color = mix(color, [0, 0, 0], 0.08); // faint CRT scanlines
      }

      const i = (py * size + px) * 4;
      rgba[i] = clamp(color[0]);
      rgba[i + 1] = clamp(color[1]);
      rgba[i + 2] = clamp(color[2]);
      rgba[i + 3] = clamp(alpha * 255);
    }
  }
  return rgba;
}

// ---------- PNG ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // no filter
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- ICO ----------

/** Classic 32-bit BMP icon entry (best compatibility for sizes below 256). */
function encodeBmpEntry(rgba, size) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // image + AND mask
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = ((size - 1 - y) * size + x) * 4; // bottom-up
      const dst = (y * size + x) * 4;
      pixels[dst] = rgba[src + 2];
      pixels[dst + 1] = rgba[src + 1];
      pixels[dst + 2] = rgba[src];
      pixels[dst + 3] = rgba[src + 3];
    }
  }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size); // all zero: alpha channel is used
  return Buffer.concat([header, pixels, mask]);
}

export function encodeIco(sizes) {
  const images = sizes.map((s) => {
    const rgba = render(s);
    return { size: s, data: s >= 256 ? encodePng(rgba, s) : encodeBmpEntry(rgba, s) };
  });
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const dir = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([head, ...dir, ...images.map((i) => i.data)]);
}

// ---------- Main ----------

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'icon.png'), encodePng(render(512), 512));
  writeFileSync(path.join(OUT, 'icon.ico'), encodeIco([16, 20, 24, 32, 40, 48, 64, 128, 256]));
  console.log('Wrote build/icon.png and build/icon.ico');
}
