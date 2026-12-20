import { autoCorrelate, nearestMidi, rms } from "./pitch.js";
import { midiToName, totalBeats } from "./notes.js";

const GRADE_POINTS = { Perfect: 100, Great: 70, Good: 40, Miss: 0 };

function windowsForTempo(tempoBpm) {
  const beatMs = 60000 / tempoBpm;
  return {
    perfect: Math.min(90, beatMs * 0.18),
    great: Math.min(150, beatMs * 0.3),
    good: Math.min(240, beatMs * 0.48),
  };
}

function gradeFor(deltaMs, windows) {
  const abs = Math.abs(deltaMs);
  if (abs <= windows.perfect) return "Perfect";
  if (abs <= windows.great) return "Great";
  if (abs <= windows.good) return "Good";
  return "Miss";
}

export class PracticeSession {
  constructor({ piece, onUpdate }) {
    this.piece = piece;
    this.onUpdate = onUpdate;
    this.windows = windowsForTempo(piece.tempoBpm);
    this.reset();
  }

  reset() {
    this.state = "idle";
    this.results = this.piece.notes.map((note) => ({
      ...note,
      grade: null,
      heardMidi: null,
      deltaMs: null,
    }));
    this.score = 0;
    this.startedAt = null;
    this.lastOnsetAt = 0;
    this.prevLevel = 0;
    this.heardMidi = null;
    this.heardName = "—";
    this.level = 0;
    this.message = "Allow the microphone, then play the first note to start.";
    this.raf = 0;
    this.stream = null;
    this.audio = null;
    this.analyser = null;
    this.buffer = null;
  }

  snapshot() {
    return {
      state: this.state,
      score: this.score,
      results: this.results,
      heardName: this.heardName,
      heardMidi: this.heardMidi,
      level: this.level,
      message: this.message,
      currentIndex: this.currentIndex(),
      summary: this.state === "done" ? this.buildSummary() : null,
    };
  }

  currentIndex() {
    const next = this.results.findIndex((item) => !item.grade);
    return next < 0 ? this.results.length - 1 : next;
  }

  emit() {
    this.onUpdate(this.snapshot());
  }

  async startMic() {
    this.reset();
    this.state = "arming";
    this.message = "Requesting microphone access…";
    this.emit();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (error) {
      this.state = "error";
      this.message = "Microphone access was denied or is unavailable. Practice needs the mic to hear piano notes.";
      this.emit();
      throw error;
    }

    this.audio = new AudioContext();
    if (this.audio.state === "suspended") await this.audio.resume();
    const source = this.audio.createMediaStreamSource(this.stream);
    this.analyser = this.audio.createAnalyser();
    this.analyser.fftSize = 2048;
    source.connect(this.analyser);
    this.buffer = new Float32Array(this.analyser.fftSize);
    this.state = "waiting";
    this.message = "Listening… play the first note to start the session.";
    this.emit();
    this.loop();
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.audio) {
      this.audio.close();
      this.audio = null;
    }
    if (this.state !== "done") {
      this.state = "idle";
      this.message = "Practice stopped.";
      this.emit();
    }
  }

  loop = () => {
    if (!this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.buffer);
    const level = rms(this.buffer);
    this.level = level;
    const { freq } = autoCorrelate(this.buffer, this.audio.sampleRate);
    const midi = nearestMidi(freq);
    if (midi != null && midi >= 36 && midi <= 96) {
      this.heardMidi = midi;
      this.heardName = midiToName(midi);
    }

    const now = performance.now();
    const onset = level > 0.16 && this.prevLevel <= 0.16 && now - this.lastOnsetAt > 160;
    this.prevLevel = level;

    if (this.state === "waiting" && onset && midi != null) {
      this.lastOnsetAt = now;
      this.begin(now, midi);
    } else if (this.state === "playing") {
      if (onset && midi != null) {
        this.lastOnsetAt = now;
        this.judgeOnset(now, midi);
      }
      this.expireMisses(now);
      if (this.results.every((item) => item.grade)) {
        this.finish();
        return;
      }
    }

    this.emit();
    this.raf = requestAnimationFrame(this.loop);
  };

  begin(now, midi) {
    this.state = "playing";
    this.startedAt = now;
    this.message = "Session started. Match each key on tempo.";
    this.judgeOnset(now, midi, true);
  }

  expectedTime(index) {
    const note = this.piece.notes[index];
    return this.startedAt + (note.startBeat * 60000) / this.piece.tempoBpm;
  }

  judgeOnset(now, midi, isFirst = false) {
    const index = this.results.findIndex((item) => !item.grade);
    if (index < 0) return;
    const expected = isFirst ? now : this.expectedTime(index);
    const delta = now - expected;
    const inWindow = isFirst || Math.abs(delta) <= this.windows.good + 80;
    if (!inWindow && delta < 0) return;

    const target = this.results[index];
    let grade = "Miss";
    if (midi === target.midi) {
      grade = isFirst ? "Perfect" : gradeFor(delta, this.windows);
    }
    target.grade = grade;
    target.heardMidi = midi;
    target.deltaMs = Math.round(delta);
    this.score += GRADE_POINTS[grade];
    this.message = `${target.name}: ${grade}`;
  }

  expireMisses(now) {
    for (let i = 0; i < this.results.length; i += 1) {
      const item = this.results[i];
      if (item.grade) continue;
      const closeAt = this.expectedTime(i) + this.windows.good;
      if (now > closeAt) {
        item.grade = "Miss";
        item.deltaMs = Math.round(now - this.expectedTime(i));
        this.message = `${item.name}: Miss`;
      } else {
        break;
      }
    }
  }

  finish() {
    this.state = "done";
    this.message = "Piece complete.";
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    this.emit();
  }

  buildSummary() {
    const counts = { Perfect: 0, Great: 0, Good: 0, Miss: 0 };
    for (const item of this.results) counts[item.grade || "Miss"] += 1;
    const maxScore = this.results.length * 100;
    return {
      counts,
      score: this.score,
      maxScore,
      accuracy: maxScore ? Math.round((this.score / maxScore) * 100) : 0,
      notes: this.results.length,
      beats: totalBeats(this.piece.notes),
    };
  }
}
