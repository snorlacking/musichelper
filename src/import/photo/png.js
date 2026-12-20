const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = crcTable();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU32(bytes, offset) {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function writeU32(target, offset, value) {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

async function inflateZlib(bytes) {
  if (typeof process !== "undefined" && process.versions?.node) {
    const { inflateSync } = await import("node:zlib");
    return new Uint8Array(inflateSync(bytes));
  }
  if (typeof DecompressionStream === "function") {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error("This environment cannot decompress PNG image data.");
}

async function deflateZlib(bytes) {
  if (typeof process !== "undefined" && process.versions?.node) {
    const { deflateSync } = await import("node:zlib");
    return new Uint8Array(deflateSync(bytes));
  }
  if (typeof CompressionStream === "function") {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error("This environment cannot compress PNG image data.");
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(raw, stride, height, bpp) {
  const out = new Uint8Array(height * stride);
  let src = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[src];
    src += 1;
    const row = y * stride;
    const prev = (y - 1) * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[src + x];
      const left = x >= bpp ? out[row + x - bpp] : 0;
      const up = y > 0 ? out[prev + x] : 0;
      const upLeft = y > 0 && x >= bpp ? out[prev + x - bpp] : 0;
      let recon = value;
      if (filter === 1) recon = (value + left) & 0xff;
      else if (filter === 2) recon = (value + up) & 0xff;
      else if (filter === 3) recon = (value + Math.floor((left + up) / 2)) & 0xff;
      else if (filter === 4) recon = (value + paeth(left, up, upLeft)) & 0xff;
      else if (filter !== 0) {
        throw new Error("Unsupported PNG filter.");
      }
      out[row + x] = recon;
    }
    src += stride;
  }
  return out;
}

export function isPng(bytes) {
  if (!bytes || bytes.length < 8) return false;
  return PNG_SIG.every((value, index) => bytes[index] === value);
}

export async function decodePng(bytes) {
  if (!isPng(bytes)) {
    throw new Error("Not a PNG image.");
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  let palette = null;
  let transparency = null;

  while (offset + 12 <= bytes.length) {
    const length = readU32(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) {
      throw new Error("PNG image is truncated.");
    }
    const data = bytes.subarray(dataStart, dataEnd);
    if (type === "IHDR") {
      width = readU32(data, 0);
      height = readU32(data, 4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[10] !== 0 || data[11] !== 0 || data[12] !== 0) {
        throw new Error("Unsupported PNG compression or interlace.");
      }
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "PLTE") {
      palette = data;
    } else if (type === "tRNS") {
      transparency = data;
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!width || !height) {
    throw new Error("PNG image is missing size information.");
  }
  const paletteImage = colorType === 3 && [1, 2, 4, 8].includes(bitDepth);
  const grayImage = colorType === 0 && [1, 2, 4, 8].includes(bitDepth);
  const directImage = bitDepth === 8 && (colorType === 2 || colorType === 6);
  if (!paletteImage && !grayImage && !directImage) {
    throw new Error("This PNG color type or bit depth is not supported.");
  }
  if (paletteImage && (!palette || palette.length < 3)) {
    throw new Error("Palette PNG image is missing color data.");
  }

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const bitsPerPixel = bitDepth * channels;
  const stride = Math.ceil((width * bitsPerPixel) / 8);
  const filterBpp = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const compressed = concat(idat);
  const inflated = await inflateZlib(compressed);
  const packed = unfilter(inflated, stride, height, filterBpp);
  const rgba = new Uint8ClampedArray(width * height * 4);

  const sampleAt = (row, x) => {
    if (bitDepth === 8) return packed[row * stride + x * channels];
    const bitIndex = x * bitDepth;
    const byte = packed[row * stride + (bitIndex >> 3)];
    const shift = 8 - bitDepth - (bitIndex & 7);
    return (byte >> shift) & ((1 << bitDepth) - 1);
  };

  const maxSample = (1 << bitDepth) - 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 4;
      if (colorType === 6) {
        const i = y * stride + x * 4;
        rgba[p] = packed[i];
        rgba[p + 1] = packed[i + 1];
        rgba[p + 2] = packed[i + 2];
        rgba[p + 3] = packed[i + 3];
      } else if (colorType === 2) {
        const i = y * stride + x * 3;
        rgba[p] = packed[i];
        rgba[p + 1] = packed[i + 1];
        rgba[p + 2] = packed[i + 2];
        rgba[p + 3] = 255;
      } else if (colorType === 3) {
        const index = sampleAt(y, x);
        const paletteOffset = index * 3;
        rgba[p] = palette[paletteOffset] ?? 0;
        rgba[p + 1] = palette[paletteOffset + 1] ?? 0;
        rgba[p + 2] = palette[paletteOffset + 2] ?? 0;
        rgba[p + 3] = transparency && index < transparency.length ? transparency[index] : 255;
      } else {
        const value = Math.round((sampleAt(y, x) / maxSample) * 255);
        rgba[p] = value;
        rgba[p + 1] = value;
        rgba[p + 2] = value;
        rgba[p + 3] = 255;
      }
    }
  }

  return { width, height, data: rgba };
}

function concat(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  writeU32(out, 0, data.length);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crcBytes = out.subarray(4, 8 + data.length);
  writeU32(out, 8 + data.length, crc32(crcBytes));
  return out;
}

export async function encodePng({ width, height, data }) {
  const raw = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), rowStart + 1);
  }
  const ihdr = new Uint8Array(13);
  writeU32(ihdr, 0, width);
  writeU32(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const compressed = await deflateZlib(raw);
  const signature = Uint8Array.from(PNG_SIG);
  const parts = [signature, chunk("IHDR", ihdr), chunk("IDAT", compressed), chunk("IEND", new Uint8Array())];
  return concat(parts);
}
