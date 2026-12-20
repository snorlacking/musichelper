import { decodePhoto, photoError } from "./decode.js";
import { readSheetFromImage } from "./omr.js";
import { appendPiece } from "./storage.js";

export { PIECES_KEY } from "./storage.js";

function titleFromFile(file) {
  const raw = typeof file?.name === "string" ? file.name.trim() : "";
  if (!raw) return "Photo import";
  return raw.replace(/\.[^.]+$/, "") || "Photo import";
}

function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `photo-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * Read a piano-sheet photo, save the piece, and return it.
 * Throws PhotoImportError when the image cannot be read. Never substitutes a sample piece.
 *
 * @param {File|Blob} file
 * @returns {Promise<{ id: string, title: string, source: "photo", tempoBpm: number, notes: Array<{ midi: number, name: string, startBeat: number, durationBeats: number }> }>}
 */
export async function importFromPhoto(file) {
  if (!file) {
    throw photoError("No photo file was provided.");
  }

  const image = await decodePhoto(file);
  const { notes, tempoBpm } = readSheetFromImage(image);
  const piece = {
    id: newId(),
    title: titleFromFile(file),
    source: "photo",
    tempoBpm,
    notes,
  };

  appendPiece(piece);
  return piece;
}
