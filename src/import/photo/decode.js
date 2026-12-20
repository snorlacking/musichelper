import { decodePng, isPng } from "./png.js";

function photoError(message) {
  const error = new Error(message);
  error.name = "PhotoImportError";
  return error;
}

async function fileBytes(file) {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw photoError("No photo file was provided.");
  }
  const buffer = await file.arrayBuffer();
  if (!buffer || buffer.byteLength === 0) {
    throw photoError("The photo file is empty and could not be read.");
  }
  return new Uint8Array(buffer);
}

async function decodeWithCanvas(file) {
  if (typeof createImageBitmap !== "function") return null;

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw photoError("The photo could not be decoded. Try a PNG or JPEG of the piano sheet.");
  }

  try {
    const width = bitmap.width;
    const height = bitmap.height;
    if (!width || !height) {
      throw photoError("The photo has no usable image size.");
    }

    let canvas;
    if (typeof OffscreenCanvas === "function") {
      canvas = new OffscreenCanvas(width, height);
    } else if (typeof document !== "undefined") {
      canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
    } else {
      return null;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw photoError("The photo could not be drawn for reading.");
    }
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, width, height);
    return { width, height, data: imageData.data };
  } finally {
    if (typeof bitmap.close === "function") bitmap.close();
  }
}

export async function decodePhoto(file) {
  const bytes = await fileBytes(file);
  const canvasImage = await decodeWithCanvas(file);
  if (canvasImage) return canvasImage;

  if (isPng(bytes)) {
    try {
      return await decodePng(bytes);
    } catch (error) {
      throw photoError(
        error?.message
          ? `The photo could not be read: ${error.message}`
          : "The photo could not be read as a PNG image.",
      );
    }
  }

  throw photoError(
    "The photo could not be read. Use a PNG or JPEG image of a piano sheet.",
  );
}

export { photoError };
