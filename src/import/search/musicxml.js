import { child, children, parseXml, textOf } from "./xml.js";

const STEP_TO_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

function midiFromPitch(pitch) {
  const step = textOf(child(pitch, "step")).toUpperCase();
  const octave = Number.parseInt(textOf(child(pitch, "octave")), 10);
  const alter = Number.parseFloat(textOf(child(pitch, "alter")) || "0");
  if (!(step in STEP_TO_SEMITONE) || !Number.isFinite(octave)) return null;
  return (octave + 1) * 12 + STEP_TO_SEMITONE[step] + alter;
}

function noteName(midi, alter) {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  const octave = Math.floor(Math.round(midi) / 12) - 1;
  const names = alter < 0 ? FLAT_NAMES : SHARP_NAMES;
  return `${names[pc]}${octave}`;
}

function readTempo(node) {
  const sound = node.name === "sound" ? node : child(node, "sound");
  const tempoAttr = sound?.attrs?.tempo;
  if (tempoAttr) {
    const tempo = Number.parseFloat(tempoAttr);
    if (Number.isFinite(tempo) && tempo > 0) return tempo;
  }
  const metronome = child(child(node, "direction-type"), "metronome") ?? child(node, "metronome");
  if (metronome) {
    const perMinute = Number.parseFloat(textOf(child(metronome, "per-minute")));
    if (Number.isFinite(perMinute) && perMinute > 0) {
      const beatUnit = textOf(child(metronome, "beat-unit")) || "quarter";
      const unitToQuarter = {
        whole: 4,
        half: 2,
        quarter: 1,
        eighth: 0.5,
        "16th": 0.25,
      };
      return perMinute * (unitToQuarter[beatUnit] ?? 1);
    }
  }
  return null;
}

function durationBeats(note, divisions) {
  if (child(note, "grace")) return 0;
  const duration = Number.parseFloat(textOf(child(note, "duration")) || "0");
  if (!Number.isFinite(duration) || duration <= 0 || !divisions) return 0;
  return duration / divisions;
}

export function parseMusicXml(xmlText) {
  const score = parseXml(xmlText);
  if (score.name !== "score-partwise") {
    throw new Error("Only partwise MusicXML piano scores can be imported.");
  }

  const notes = [];
  let tempoBpm = null;

  for (const part of children(score, "part")) {
    let divisions = 1;
    let partBeat = 0;

    for (const measure of children(part, "measure")) {
      let cursor = 0;
      let measureLength = 0;
      let lastStart = partBeat;
      let lastNote = null;

      for (const entry of measure.children) {
        if (entry.name === "attributes") {
          const nextDivisions = Number.parseFloat(textOf(child(entry, "divisions")));
          if (Number.isFinite(nextDivisions) && nextDivisions > 0) {
            divisions = nextDivisions;
          }
          continue;
        }

        if (entry.name === "direction" || entry.name === "sound") {
          const tempo = readTempo(entry);
          if (tempo && tempoBpm == null) tempoBpm = tempo;
          continue;
        }

        if (entry.name === "backup") {
          cursor -= durationBeats(entry, divisions);
          continue;
        }

        if (entry.name === "forward") {
          cursor += durationBeats(entry, divisions);
          measureLength = Math.max(measureLength, cursor);
          continue;
        }

        if (entry.name !== "note") continue;

        const beats = durationBeats(entry, divisions);
        const isChord = Boolean(child(entry, "chord"));
        const startBeat = isChord ? lastStart : partBeat + cursor;
        const pitch = child(entry, "pitch");
        const midi = pitch ? midiFromPitch(pitch) : null;

        if (midi != null && beats > 0) {
          const alter = Number.parseFloat(textOf(child(pitch, "alter")) || "0");
          const tiedStop = children(entry, "tie").some((tie) => tie.attrs.type === "stop");
          if (
            tiedStop &&
            lastNote &&
            lastNote.midi === Math.round(midi) &&
            Math.abs(lastNote.startBeat + lastNote.durationBeats - startBeat) < 1e-6
          ) {
            lastNote.durationBeats += beats;
          } else {
            lastNote = {
              midi: Math.round(midi),
              name: noteName(midi, alter),
              startBeat,
              durationBeats: beats,
            };
            notes.push(lastNote);
          }
        }

        lastStart = startBeat;
        if (!isChord) {
          cursor += beats;
          measureLength = Math.max(measureLength, cursor);
        }
      }

      partBeat += measureLength;
    }
  }

  notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
  return {
    tempoBpm: tempoBpm ?? 120,
    notes,
    title: textOf(child(child(score, "work"), "work-title")) || textOf(child(score, "movement-title")),
  };
}
