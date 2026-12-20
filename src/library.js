import { SAMPLE_PIECE } from "./sample.js";
import { normalizePiece } from "./notes.js";

export const STORAGE_KEY = "musichelper.pieces";

function readRaw() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRaw(pieces) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(pieces));
}

export function listPieces() {
  const sample = normalizePiece(SAMPLE_PIECE);
  const saved = readRaw().map(normalizePiece).filter(Boolean);
  const rest = saved.filter((piece) => piece.id !== sample.id);
  return [sample, ...rest];
}

export function persistLibrary() {
  writeRaw(listPieces());
  return listPieces();
}

export function savePiece(piece) {
  const normalized = normalizePiece(piece);
  if (!normalized) {
    throw new Error("That piece is missing an id, title, or notes.");
  }
  const next = listPieces().filter((item) => item.id !== normalized.id);
  next.push(normalized);
  writeRaw(next);
  return normalized;
}

export function deletePiece(id) {
  if (id === SAMPLE_PIECE.id) return listPieces();
  const next = listPieces().filter((piece) => piece.id !== id);
  writeRaw(next);
  return next;
}
