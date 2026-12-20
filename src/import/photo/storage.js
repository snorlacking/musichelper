import { photoError } from "./decode.js";

export const PIECES_KEY = "musichelper.pieces";

function getStorage() {
  const storage = globalThis.localStorage;
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw photoError("Pieces could not be saved because localStorage is unavailable.");
  }
  return storage;
}

export function loadPieces() {
  const storage = getStorage();
  const raw = storage.getItem(PIECES_KEY);
  if (raw == null || raw === "") return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw photoError("Saved pieces at musichelper.pieces could not be read.");
  }
  if (!Array.isArray(parsed)) {
    throw photoError("Saved pieces at musichelper.pieces are not a list.");
  }
  return parsed;
}

export function appendPiece(piece) {
  const storage = getStorage();
  const pieces = loadPieces();
  pieces.push(piece);
  storage.setItem(PIECES_KEY, JSON.stringify(pieces));
  return piece;
}
