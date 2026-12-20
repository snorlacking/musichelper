const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

function readU16(view, offset) {
  return view.getUint16(offset, true);
}

function readU32(view, offset) {
  return view.getUint32(offset, true);
}

function findEocd(view) {
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= min; offset -= 1) {
    if (readU32(view, offset) === EOCD_SIG) return offset;
  }
  throw new Error("Score archive is missing a ZIP directory.");
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === "function") {
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const { inflateRawSync } = await import("node:zlib");
  return new Uint8Array(inflateRawSync(bytes));
}

async function decodeEntry(bytes, method) {
  if (method === 0) return bytes;
  if (method === 8) return inflateRaw(bytes);
  throw new Error(`Unsupported ZIP compression method ${method}.`);
}

export async function unzip(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(view);
  const count = readU16(view, eocd + 10);
  let offset = readU32(view, eocd + 16);
  const files = new Map();
  const decoder = new TextDecoder();

  for (let i = 0; i < count; i += 1) {
    if (readU32(view, offset) !== CENTRAL_SIG) {
      throw new Error("Score archive has a corrupt ZIP directory.");
    }
    const method = readU16(view, offset + 10);
    const compressedSize = readU32(view, offset + 20);
    const nameLen = readU16(view, offset + 28);
    const extraLen = readU16(view, offset + 30);
    const commentLen = readU16(view, offset + 32);
    const localOffset = readU32(view, offset + 42);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;

    if (readU32(view, localOffset) !== LOCAL_SIG) {
      throw new Error(`Score archive is missing ${name}.`);
    }
    const localNameLen = readU16(view, localOffset + 26);
    const localExtraLen = readU16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    files.set(name, await decodeEntry(compressed, method));
  }

  return files;
}

export function pickMusicXml(files) {
  const names = [...files.keys()].filter(
    (name) =>
      !name.startsWith("META-INF/") &&
      name !== "mimetype" &&
      (name.endsWith(".musicxml") || name.endsWith(".xml")),
  );
  if (names.length === 0) {
    throw new Error("Score archive does not contain MusicXML.");
  }
  const preferred = names.find((name) => name.endsWith(".musicxml")) ?? names[0];
  return new TextDecoder().decode(files.get(preferred));
}
