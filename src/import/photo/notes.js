const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Treble-clef diatonic steps from E4: E F G A B C D. */
const TREBLE_FROM_E4 = [0, 1, 3, 5, 7, 8, 10];

export function midiToName(midi) {
  const n = Math.round(midi);
  const name = NOTE_NAMES[((n % 12) + 12) % 12];
  const octave = Math.floor(n / 12) - 1;
  return `${name}${octave}`;
}

export function diatonicMidiFromE4(steps) {
  const octave = Math.floor(steps / 7);
  const degree = ((steps % 7) + 7) % 7;
  return 64 + octave * 12 + TREBLE_FROM_E4[degree];
}
