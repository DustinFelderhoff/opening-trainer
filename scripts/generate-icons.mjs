// Generates original, dependency-free PWA icons for Opening Trainer.
//
//   npm run icons
//
// Writes public/icons/icon-192.png, icon-512.png, icon-maskable-512.png and
// public/favicon.svg. The artwork (a simple pawn on a pine roundel) is drawn
// here from scratch with distance functions and a tiny PNG encoder.

import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");

const PINE = [31, 58, 46, 255];
const PINE_LIGHT = [42, 85, 66, 255];
const CREAM = [244, 239, 228, 255];
const CLEAR = [0, 0, 0, 0];

function inRoundedRect(x, y, x0, y0, x1, y1, radius) {
  if (x < x0 || x > x1 || y < y0 || y > y1) {
    return false;
  }
  const cx = Math.min(Math.max(x, x0 + radius), x1 - radius);
  const cy = Math.min(Math.max(y, y0 + radius), y1 - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function inPawn(x, y) {
  // Head
  if ((x - 0.5) ** 2 + (y - 0.3) ** 2 <= 0.108 ** 2) {
    return true;
  }
  // Collar
  if (inRoundedRect(x, y, 0.405, 0.385, 0.595, 0.45, 0.025)) {
    return true;
  }
  // Flared body
  if (y >= 0.42 && y <= 0.665) {
    const halfWidth = 0.075 + (y - 0.42) * 0.36;
    if (Math.abs(x - 0.5) <= halfWidth) {
      return true;
    }
  }
  // Two-step base
  if (inRoundedRect(x, y, 0.3, 0.645, 0.7, 0.73, 0.03)) {
    return true;
  }
  if (inRoundedRect(x, y, 0.255, 0.71, 0.745, 0.8, 0.035)) {
    return true;
  }
  return false;
}

function sample(nx, ny, rounded) {
  if (rounded && !inRoundedRect(nx, ny, 0, 0, 1, 1, 0.205)) {
    return CLEAR;
  }
  const dx = nx - 0.5;
  const dy = ny - 0.485;
  if (dx * dx + dy * dy <= 0.345 ** 2) {
    return inPawn(nx, ny) ? CREAM : PINE_LIGHT;
  }
  return inPawn(nx, ny) ? CREAM : PINE;
}

function render(size, { rounded }) {
  const samples = 3;
  const pixels = Buffer.alloc(size * size * 4);
  const total = samples * samples;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const nx = (x + (sx + 0.5) / samples) / size;
          const ny = (y + (sy + 0.5) / samples) / size;
          const [r, g, b, a] = sample(nx, ny, rounded);
          const alpha = a / 255;
          sumR += r * alpha;
          sumG += g * alpha;
          sumB += b * alpha;
          sumA += alpha;
        }
      }
      const offset = (y * size + x) * 4;
      if (sumA > 0) {
        pixels[offset] = Math.round(sumR / sumA);
        pixels[offset + 1] = Math.round(sumG / sumA);
        pixels[offset + 2] = Math.round(sumB / sumA);
      }
      pixels[offset + 3] = Math.round((sumA / total) * 255);
    }
  }
  return pixels;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodeRgbaPng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function encodePng(width, height, rgba) {
  const palette = [];
  const indexByColor = new Map();
  const indices = Buffer.alloc(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const offset = i * 4;
    const key =
      ((rgba[offset] << 24) |
        (rgba[offset + 1] << 16) |
        (rgba[offset + 2] << 8) |
        rgba[offset + 3]) >>>
      0;
    let index = indexByColor.get(key);
    if (index === undefined) {
      index = palette.length;
      if (index >= 256) {
        return encodeRgbaPng(width, height, rgba);
      }
      indexByColor.set(key, index);
      palette.push([
        rgba[offset],
        rgba[offset + 1],
        rgba[offset + 2],
        rgba[offset + 3],
      ]);
    }
    indices[i] = index;
  }
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 3; // indexed palette
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0; // filter: none
    indices.copy(raw, y * stride + 1, y * width, (y + 1) * width);
  }
  const plte = Buffer.alloc(palette.length * 3);
  const alpha = Buffer.alloc(palette.length);
  palette.forEach(([r, g, b, a], i) => {
    plte[i * 3] = r;
    plte[i * 3 + 1] = g;
    plte[i * 3 + 2] = b;
    alpha[i] = a;
  });
  let trnsLength = alpha.length;
  while (trnsLength > 0 && alpha[trnsLength - 1] === 255) {
    trnsLength -= 1;
  }
  const chunks = [
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("PLTE", plte),
  ];
  if (trnsLength > 0) {
    chunks.push(pngChunk("tRNS", alpha.subarray(0, trnsLength)));
  }
  chunks.push(
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  );
  return Buffer.concat(chunks);
}

const MAX_PALETTE_COLOURS = 16;
const MAX_QUANTISE_RMSE = 1.03;

/** Deterministic weighted agglomerative palette reduction to <= maxColors RGBA entries. */
function quantizeRgba(rgba, maxColors = MAX_PALETTE_COLOURS) {
  const counts = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const key =
      ((rgba[i] << 24) |
        (rgba[i + 1] << 16) |
        (rgba[i + 2] << 8) |
        rgba[i + 3]) >>>
      0;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const colourOf = (key) => [
    (key >>> 24) & 255,
    (key >>> 16) & 255,
    (key >>> 8) & 255,
    key & 255,
  ];
  const clusters = [...counts.entries()].map(([key, weight]) => ({
    colour: colourOf(key),
    weight,
  }));
  const distance = (a, b) => {
    let sum = 0;
    for (let k = 0; k < 4; k += 1) {
      const d = a[k] - b[k];
      sum += d * d;
    }
    return sum;
  };
  while (clusters.length > maxColors) {
    let best = null;
    for (let i = 0; i < clusters.length; i += 1) {
      for (let j = i + 1; j < clusters.length; j += 1) {
        const a = clusters[i];
        const b = clusters[j];
        const weight = a.weight + b.weight;
        const cost = (a.weight * b.weight) / weight * distance(a.colour, b.colour);
        if (best === null || cost < best.cost) best = { i, j, cost };
      }
    }
    const a = clusters[best.i];
    const b = clusters[best.j];
    const weight = a.weight + b.weight;
    const merged = a.colour.map((value, k) =>
      Math.round((value * a.weight + b.colour[k] * b.weight) / weight),
    );
    clusters[best.i] = { colour: merged, weight };
    clusters.splice(best.j, 1);
  }
  const palette = clusters.map((cluster) => cluster.colour);
  const used = [];
  const indexByColour = new Map();
  const out = Buffer.alloc(rgba.length);
  const sums = [0, 0, 0, 0];
  let maxChannelRmse = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const source = [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let p = 0; p < palette.length; p += 1) {
      const d = distance(source, palette[p]);
      if (d < bestDistance) {
        bestDistance = d;
        bestIndex = p;
      }
    }
    let mapped = indexByColour.get(bestIndex);
    if (mapped === undefined) {
      mapped = used.length;
      used.push(bestIndex);
      indexByColour.set(bestIndex, mapped);
    }
    const target = palette[bestIndex];
    for (let k = 0; k < 4; k += 1) {
      out[i + k] = target[k];
      const delta = source[k] - target[k];
      sums[k] += delta * delta;
    }
  }
  const pixels = rgba.length / 4;
  for (let k = 0; k < 4; k += 1) {
    maxChannelRmse = Math.max(maxChannelRmse, Math.sqrt(sums[k] / pixels));
  }
  if (maxChannelRmse > MAX_QUANTISE_RMSE) {
    throw new Error(`icon palette quantisation RMSE ${maxChannelRmse.toFixed(3)} exceeds 1.03`);
  }
  return { rgba: out, maxChannelRmse, colours: used.length };
}

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="105" fill="#1f3a2e"/>
  <circle cx="256" cy="248" r="177" fill="#2a5542"/>
  <g fill="#f4efe4">
    <circle cx="256" cy="154" r="55"/>
    <rect x="207" y="197" width="98" height="40" rx="18"/>
    <path d="M222 226 H290 L326 340 H186 Z"/>
    <rect x="154" y="330" width="204" height="44" rx="18"/>
    <rect x="131" y="362" width="250" height="47" rx="20"/>
  </g>
</svg>
`;

async function main() {
  const iconsDir = path.join(PUBLIC_DIR, "icons");
  await mkdir(iconsDir, { recursive: true });

  const icons = [
    { name: "icon-192.png", size: 192, rounded: true },
    { name: "icon-512.png", size: 512, rounded: true },
    { name: "icon-maskable-512.png", size: 512, rounded: false },
  ];

  for (const icon of icons) {
    const rendered = render(icon.size, { rounded: icon.rounded });
    const quantized = quantizeRgba(rendered);
    const png = encodePng(icon.size, icon.size, quantized.rgba);
    const target = path.join(iconsDir, icon.name);
    await writeFile(target, png);
    console.log(
      `Wrote public/icons/${icon.name} (${png.length} bytes, ${quantized.colours} colours, max RMSE ${quantized.maxChannelRmse.toFixed(3)}/255)`,
    );
  }

  await writeFile(path.join(PUBLIC_DIR, "favicon.svg"), FAVICON_SVG, "utf8");
  console.log("Wrote public/favicon.svg");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
