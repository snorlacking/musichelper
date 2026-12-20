import { parseMusicXml } from "./musicxml.js";
import { pickMusicXml, unzip } from "./unzip.js";

export const PIECES_STORAGE_KEY = "musichelper.pieces";

const CATALOG_URL = "https://rolls.orchestrion.app/index.json";
const CATALOG_ORIGIN = "https://rolls.orchestrion.app/";
const FREE_LICENSE = /^(public domain|cc0|cc by(?:-sa)?(?:\s+\d(?:\.\d)?)?)$/i;

let catalogCache = null;

function storage() {
  const local = globalThis.localStorage;
  if (!local || typeof local.getItem !== "function" || typeof local.setItem !== "function") {
    throw new Error("Cannot save the imported piece because localStorage is unavailable.");
  }
  return local;
}

function normalize(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isFreeLicense(license) {
  const name = typeof license === "string" ? license : license?.name;
  return FREE_LICENSE.test(String(name ?? "").trim());
}

function isPianoScore(score) {
  const instrument = normalize(score.instrument);
  const tags = (score.tags ?? []).map((tag) => normalize(tag));
  return instrument.includes("piano") || tags.includes("piano");
}

function haystack(score) {
  return normalize(
    [score.id, score.title, score.composer, score.opus, score.instrument].filter(Boolean).join(" "),
  );
}

function matchesQuery(score, query) {
  const tokens = normalize(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return false;
  const text = haystack(score);
  return tokens.every((token) => text.includes(token));
}

async function fetchCatalog() {
  if (catalogCache) return catalogCache;
  const response = await fetch(CATALOG_URL);
  if (!response.ok) {
    throw new Error(`Could not load the freely usable piano catalog (${response.status}).`);
  }
  const data = await response.json();
  const scores = Array.isArray(data?.scores) ? data.scores : [];
  catalogCache = scores.filter((score) => score?.id && isPianoScore(score) && isFreeLicense(score.license));
  return catalogCache;
}

function scoreUrl(score) {
  return new URL(score.musicxml, CATALOG_ORIGIN).href;
}

function readLibrary() {
  const raw = storage().getItem(PIECES_STORAGE_KEY);
  if (raw == null || raw === "") return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Saved pieces library is not valid JSON.");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Saved pieces library is not a list.");
  }
  return parsed;
}

function savePiece(piece) {
  const pieces = readLibrary();
  pieces.push(piece);
  storage().setItem(PIECES_STORAGE_KEY, JSON.stringify(pieces));
}

function assertPieceShape(piece) {
  if (
    !piece ||
    typeof piece.id !== "string" ||
    typeof piece.title !== "string" ||
    piece.source !== "search" ||
    typeof piece.tempoBpm !== "number" ||
    !Array.isArray(piece.notes)
  ) {
    throw new Error("Imported piece is missing the shared library fields.");
  }
  for (const note of piece.notes) {
    if (
      typeof note.midi !== "number" ||
      typeof note.name !== "string" ||
      typeof note.startBeat !== "number" ||
      typeof note.durationBeats !== "number"
    ) {
      throw new Error("Imported piece has a note that is missing midi, name, startBeat, or durationBeats.");
    }
  }
}

/**
 * Find freely usable piano pieces by name.
 * Throws if the query is empty or nothing usable matches.
 */
export async function searchPieces(query) {
  const trimmed = String(query ?? "").trim();
  if (!trimmed) {
    throw new Error("Enter a piano piece name to search.");
  }

  const catalog = await fetchCatalog();
  const matches = catalog.filter((score) => matchesQuery(score, trimmed)).map((score) => ({
    id: score.id,
    title: score.title,
    composer: score.composer ?? "",
    opus: score.opus ?? "",
    license: score.license?.name ?? "",
  }));

  if (matches.length === 0) {
    throw new Error(`No freely usable piano piece found for "${trimmed}".`);
  }
  return matches;
}

/**
 * Download one search result, convert it to the shared Piece shape, and append it
 * to localStorage at musichelper.pieces.
 */
export async function importSearchResult(id) {
  const pieceId = String(id ?? "").trim();
  if (!pieceId) {
    throw new Error("Choose a search result to import.");
  }

  const catalog = await fetchCatalog();
  const score = catalog.find((entry) => entry.id === pieceId);
  if (!score) {
    throw new Error(`No freely usable piano piece found for id "${pieceId}".`);
  }

  const response = await fetch(scoreUrl(score));
  if (!response.ok) {
    throw new Error(`Could not download the score for "${score.title}" (${response.status}).`);
  }

  let parsed;
  try {
    const archive = await unzip(await response.arrayBuffer());
    parsed = parseMusicXml(pickMusicXml(archive));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read a usable piano score for "${score.title}": ${detail}`);
  }

  if (!parsed.notes.length) {
    throw new Error(`No usable piano notes found in "${score.title}".`);
  }

  const piece = {
    id: score.id,
    title: score.title || parsed.title,
    source: "search",
    tempoBpm: parsed.tempoBpm,
    notes: parsed.notes,
  };
  assertPieceShape(piece);
  savePiece(piece);
  return piece;
}
