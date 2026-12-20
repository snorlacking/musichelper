export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function midiToName(midi) {
  const n = Math.round(midi);
  const name = NOTE_NAMES[((n % 12) + 12) % 12];
  const octave = Math.floor(n / 12) - 1;
  return `${name}${octave}`;
}

export function nameToMidi(name) {
  const match = /^([A-G])([#b]?)(-?\d+)$/.exec(String(name || ""));
  if (!match) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1]];
  const accidental = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
  return (Number(match[3]) + 1) * 12 + base + accidental;
}

export function normalizeNote(note) {
  const midi = Number.isFinite(note?.midi) ? Math.round(note.midi) : nameToMidi(note?.name);
  if (!Number.isFinite(midi)) return null;
  return {
    midi,
    name: note?.name || midiToName(midi),
    startBeat: Number(note?.startBeat) || 0,
    durationBeats: Number(note?.durationBeats) > 0 ? Number(note.durationBeats) : 1,
  };
}

export function normalizePiece(piece) {
  if (!piece || typeof piece !== "object") return null;
  const notes = Array.isArray(piece.notes) ? piece.notes.map(normalizeNote).filter(Boolean) : [];
  if (!piece.id || !piece.title || !notes.length) return null;
  const source = ["photo", "search", "sample"].includes(piece.source) ? piece.source : "sample";
  const tempoBpm = Number(piece.tempoBpm);
  return {
    id: String(piece.id),
    title: String(piece.title),
    source,
    tempoBpm: tempoBpm >= 30 && tempoBpm <= 240 ? tempoBpm : 100,
    notes,
  };
}

export function totalBeats(notes) {
  if (!notes.length) return 0;
  const last = notes[notes.length - 1];
  return last.startBeat + last.durationBeats;
}

export function melodyFromNames(names, durationBeats = 1) {
  return names.map((name, index) => {
    const midi = nameToMidi(name);
    return {
      midi,
      name: midiToName(midi),
      startBeat: index * durationBeats,
      durationBeats,
    };
  });
}
