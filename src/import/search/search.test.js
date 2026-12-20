import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { importSearchResult, PIECES_STORAGE_KEY, searchPieces } from "./index.js";

function installMemoryStorage(seed = []) {
  const store = new Map();
  if (seed.length > 0) {
    store.set(PIECES_STORAGE_KEY, JSON.stringify(seed));
  }
  globalThis.localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
  };
  return store;
}

function readSaved(store) {
  const raw = store.get(PIECES_STORAGE_KEY);
  return raw ? JSON.parse(raw) : [];
}

function assertPieceShape(piece) {
  assert.equal(typeof piece.id, "string");
  assert.equal(typeof piece.title, "string");
  assert.equal(piece.source, "search");
  assert.equal(typeof piece.tempoBpm, "number");
  assert.ok(piece.tempoBpm > 0);
  assert.ok(Array.isArray(piece.notes));
  assert.ok(piece.notes.length > 0);
  for (const note of piece.notes) {
    assert.equal(typeof note.midi, "number");
    assert.equal(typeof note.name, "string");
    assert.equal(typeof note.startBeat, "number");
    assert.equal(typeof note.durationBeats, "number");
    assert.ok(note.durationBeats > 0);
  }
}

describe("piece name search", () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it("finds a real piano piece by name", async () => {
    const results = await searchPieces("Für Elise");
    assert.ok(results.length > 0);
    const match = results.find((result) => result.id === "beethoven-fur-elise");
    assert.ok(match, "expected Für Elise in the search results");
    assert.match(match.title, /elise/i);
  });

  it("imports a real search result as a shared Piece and saves it", async () => {
    const existing = {
      id: "already-saved",
      title: "Already saved",
      source: "photo",
      tempoBpm: 100,
      notes: [{ midi: 60, name: "C4", startBeat: 0, durationBeats: 1 }],
    };
    const store = installMemoryStorage([existing]);

    const results = await searchPieces("Für Elise");
    const match = results.find((result) => result.id === "beethoven-fur-elise");
    const piece = await importSearchResult(match.id);

    assertPieceShape(piece);
    assert.equal(piece.id, "beethoven-fur-elise");
    assert.match(piece.title, /elise/i);
    assert.equal(piece.notes[0].name, "E5");
    assert.equal(piece.notes[0].midi, 76);
    assert.equal(piece.notes[1].name, "D#5");
    assert.equal(piece.notes[1].midi, 75);

    const saved = readSaved(store);
    assert.equal(saved.length, 2);
    assert.deepEqual(saved[0], existing);
    assert.deepEqual(saved[1], piece);
  });

  it("throws a clear error for a nonsense query and does not save a sample piece", async () => {
    const store = installMemoryStorage();
    await assert.rejects(
      () => searchPieces("zzzxxyynonsensepiece123"),
      /No freely usable piano piece found for "zzzxxyynonsensepiece123"/,
    );
    assert.deepEqual(readSaved(store), []);
  });

  it("throws a clear error when importing an unknown id", async () => {
    const store = installMemoryStorage();
    await assert.rejects(
      () => importSearchResult("zzzxxyynonsensepiece123"),
      /No freely usable piano piece found for id "zzzxxyynonsensepiece123"/,
    );
    assert.deepEqual(readSaved(store), []);
  });
});
