const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** Treble-clef diatonic steps from E4: E F G A B C D. */
const TREBLE_FROM_E4 = [0, 1, 3, 5, 7, 8, 10];
const LETTERS_FROM_E4 = ["E", "F", "G", "A", "B", "C", "D"];

export function midiToName(midi, accidental = "") {
  const n = Math.round(midi);
  const names = accidental === "flat" || accidental === "b" ? FLAT_NAMES : SHARP_NAMES;
  const name = names[((n % 12) + 12) % 12];
  const octave = Math.floor(n / 12) - 1;
  return `${name}${octave}`;
}

export function diatonicMidiFromE4(steps) {
  const octave = Math.floor(steps / 7);
  const degree = ((steps % 7) + 7) % 7;
  return 64 + octave * 12 + TREBLE_FROM_E4[degree];
}

export function letterFromE4(steps) {
  const degree = ((steps % 7) + 7) % 7;
  return LETTERS_FROM_E4[degree];
}
