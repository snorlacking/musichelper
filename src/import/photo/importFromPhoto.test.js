import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { importFromPhoto, PIECES_KEY } from "./index.js";
import { rotateImage } from "./geometry.js";
import { midiToName } from "./notes.js";
import { decodePng } from "./png.js";
import { renderBlankPng, renderSheetPng, renderTempoSheetPng } from "./sheet-fixture.js";
import { readSheetFromImage } from "./omr.js";

const fixtureDir = dirname(fileURLToPath(import.meta.url));

function installMemoryStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  return store;
}

function pngFile(bytes, name) {
  return new File([bytes], name, { type: "image/png" });
}

beforeEach(() => {
  installMemoryStorage();
});

test("importFromPhoto reads a clean treble sheet, returns a Piece, and appends it", async () => {
  const expectedMidi = [60, 62, 64, 65, 67, 69, 71, 72];
  const png = readFileSync(join(fixtureDir, "fixtures", "c-major-scale.png"));

  localStorage.setItem(
    PIECES_KEY,
    JSON.stringify([{ id: "existing", title: "Already saved", source: "sample", tempoBpm: 90, notes: [] }]),
  );

  const piece = await importFromPhoto(pngFile(png, "c-major-scale.png"));

  assert.equal(piece.source, "photo");
  assert.equal(piece.title, "c-major-scale");
  assert.equal(piece.tempoBpm, 100);
  assert.equal(typeof piece.id, "string");
  assert.ok(piece.id.length > 0);
  assert.equal(piece.notes.length, expectedMidi.length);

  piece.notes.forEach((note, index) => {
    assert.equal(note.midi, expectedMidi[index]);
    assert.equal(note.name, midiToName(expectedMidi[index]));
    assert.equal(note.startBeat, index);
    assert.equal(note.durationBeats, 1);
    assert.deepEqual(Object.keys(note).sort(), ["durationBeats", "midi", "name", "startBeat"]);
  });

  assert.deepEqual(Object.keys(piece).sort(), ["id", "notes", "source", "tempoBpm", "title"]);

  const saved = JSON.parse(localStorage.getItem(PIECES_KEY));
  assert.equal(saved.length, 2);
  assert.equal(saved[0].id, "existing");
  assert.deepEqual(saved[1], piece);
});

test("importFromPhoto throws a clear error for an unreadable image and does not save a sample", async () => {
  const garbage = new File([Uint8Array.from([0, 1, 2, 3, 4, 5, 9, 9])], "not-a-sheet.jpg", {
    type: "image/jpeg",
  });

  await assert.rejects(() => importFromPhoto(garbage), (error) => {
    assert.match(error.message, /could not be read|PNG or JPEG/i);
    return true;
  });

  assert.equal(localStorage.getItem(PIECES_KEY), null);
});

test("importFromPhoto throws when the image has no readable staff or notes", async () => {
  const blank = await renderBlankPng();
  await assert.rejects(() => importFromPhoto(pngFile(blank, "blank.png")), (error) => {
    assert.match(error.message, /staff|notes|could not read/i);
    return true;
  });
  assert.equal(localStorage.getItem(PIECES_KEY), null);
});

test("importFromPhoto throws when no file is provided", async () => {
  await assert.rejects(() => importFromPhoto(null), /No photo file was provided/);
});

test("importFromPhoto reads hollow half notes with duration 2", async () => {
  const png = await renderSheetPng({
    notes: [
      { midi: 60, filled: true },
      { midi: 62, filled: false },
      { midi: 64, filled: true },
      { midi: 65, filled: false },
    ],
  });
  const piece = await importFromPhoto(pngFile(png, "halves.png"));
  assert.deepEqual(
    piece.notes.map((note) => [note.name, note.durationBeats]),
    [
      ["C4", 1],
      ["D4", 2],
      ["E4", 1],
      ["F4", 2],
    ],
  );
});

test("importFromPhoto applies F-sharp and E-flat accidentals", async () => {
  const png = await renderSheetPng({
    notes: [
      { midi: 65, accidental: "sharp" },
      { midi: 64, accidental: "flat" },
      { midi: 67 },
    ],
  });
  const piece = await importFromPhoto(pngFile(png, "accidentals.png"));
  assert.deepEqual(
    piece.notes.map((note) => [note.midi, note.name]),
    [
      [66, "F#4"],
      [63, "Eb4"],
      [67, "G4"],
    ],
  );
});

test("importFromPhoto reads a printed tempo mark", async () => {
  const png = await renderTempoSheetPng(96);
  const piece = await importFromPhoto(pngFile(png, "tempo.png"));
  assert.equal(piece.tempoBpm, 96);
  assert.equal(piece.notes[0].name, "G4");
});

test("importFromPhoto tolerates a slight rotation of the C-major fixture", async () => {
  const image = await decodePng(readFileSync(join(fixtureDir, "fixtures", "c-major-scale.png")));
  const rotated = rotateImage(image, 2);
  const result = readSheetFromImage(rotated);
  assert.deepEqual(
    result.notes.map((note) => note.name),
    ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"],
  );
});

test("importFromPhoto reads half notes on a public-domain Twinkle sheet", async () => {
  const png = readFileSync(join(fixtureDir, "fixtures", "twinkle-twinkle.png"));
  const piece = await importFromPhoto(pngFile(png, "twinkle-twinkle.png"));
  assert.equal(piece.notes[0].name, "C4");
  assert.equal(piece.notes[1].name, "C4");
  assert.ok(piece.notes.some((note) => note.durationBeats === 2));
  assert.ok(piece.notes.length >= 36);
  assert.equal(piece.source, "photo");
});

test("importFromPhoto rejects an unreadable phone photo and saves nothing", async () => {
  const png = readFileSync(join(fixtureDir, "fixtures", "phone-score.png"));
  await assert.rejects(() => importFromPhoto(pngFile(png, "phone-score.png")), (error) => {
    assert.match(error.message, /could not read|reliably|staff/i);
    return true;
  });
  assert.equal(localStorage.getItem(PIECES_KEY), null);
});
