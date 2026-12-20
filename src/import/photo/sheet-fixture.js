import { encodePng } from "./png.js";
import { diatonicMidiFromE4 } from "./notes.js";

function setPixel(data, width, x, y, value) {
  if (x < 0 || y < 0 || x >= width) return;
  const i = (y * width + x) * 4;
  data[i] = value;
  data[i + 1] = value;
  data[i + 2] = value;
  data[i + 3] = 255;
}

function fillRect(data, width, height, x0, y0, x1, y1, value) {
  for (let y = y0; y <= y1; y += 1) {
    if (y < 0 || y >= height) continue;
    for (let x = x0; x <= x1; x += 1) setPixel(data, width, x, y, value);
  }
}

function fillEllipse(data, width, height, cx, cy, rx, ry, value) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
    if (y < 0 || y >= height) continue;
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPixel(data, width, x, y, value);
    }
  }
}

function yForMidi(bottom, spacing, midi) {
  // Map midi back to treble staff steps from E4 by searching nearby diatonic values.
  for (let steps = -8; steps <= 16; steps += 1) {
    if (diatonicMidiFromE4(steps) === midi) {
      return bottom - steps * (spacing / 2);
    }
  }
  throw new Error(`Fixture cannot place midi ${midi} on a diatonic treble staff.`);
}

/**
 * Draw a clean monophonic treble staff PNG for tests.
 * notes: [{ midi, filled?, accidental?: "sharp"|"flat" }]
 */
export async function renderSheetPng({
  notes,
  width = 720,
  height = 280,
  spacing = 16,
  top = 96,
} = {}) {
  const data = new Uint8ClampedArray(width * height * 4);
  data.fill(255);

  const bottom = top + spacing * 4;
  for (let line = 0; line < 5; line += 1) {
    const y = top + line * spacing;
    fillRect(data, width, height, 24, y, width - 24, y, 0);
  }

  const startX = 140;
  const gap = 78;
  notes.forEach((note, index) => {
    const cx = startX + index * gap;
    const cy = yForMidi(bottom, spacing, note.midi);
    if (note.accidental === "sharp") {
      const sx = Math.round(cx - spacing * 1.15);
      fillRect(data, width, height, sx, Math.round(cy - spacing * 1.15), sx + 1, Math.round(cy + spacing * 1.15), 0);
      fillRect(data, width, height, sx + 6, Math.round(cy - spacing * 1.15), sx + 7, Math.round(cy + spacing * 1.15), 0);
      fillRect(data, width, height, sx - 2, Math.round(cy - spacing * 0.35), sx + 10, Math.round(cy - spacing * 0.35) + 1, 0);
      fillRect(data, width, height, sx - 2, Math.round(cy + spacing * 0.35), sx + 10, Math.round(cy + spacing * 0.35) + 1, 0);
    }
    if (note.accidental === "flat") {
      const sx = Math.round(cx - spacing * 1.7);
      fillRect(data, width, height, sx, Math.round(cy - spacing * 1.35), sx + 1, Math.round(cy + spacing * 0.85), 0);
      fillEllipse(data, width, height, sx + 5, cy + spacing * 0.25, spacing * 0.32, spacing * 0.28, 0);
      fillEllipse(data, width, height, sx + 5, cy + spacing * 0.25, spacing * 0.16, spacing * 0.14, 255);
    }
    const filled = note.filled !== false;
    fillEllipse(data, width, height, cx, cy, spacing * 0.48, spacing * 0.36, 0);
    if (!filled) {
      fillEllipse(data, width, height, cx, cy, spacing * 0.26, spacing * 0.18, 255);
    }
    const stemX = Math.round(cx + spacing * 0.42);
    fillRect(data, width, height, stemX, Math.round(cy - spacing * 2.4), stemX + 1, Math.round(cy), 0);

    const stepsFromBottom = Math.round((bottom - cy) / (spacing / 2));
    if (stepsFromBottom <= -2) {
      for (let ledger = -2; ledger >= stepsFromBottom; ledger -= 2) {
        const ly = Math.round(bottom - ledger * (spacing / 2));
        fillRect(
          data,
          width,
          height,
          Math.round(cx - spacing * 0.8),
          ly,
          Math.round(cx + spacing * 0.8),
          ly,
          0,
        );
      }
    }
    if (stepsFromBottom >= 10) {
      for (let ledger = 10; ledger <= stepsFromBottom; ledger += 2) {
        const ly = Math.round(bottom - ledger * (spacing / 2));
        fillRect(
          data,
          width,
          height,
          Math.round(cx - spacing * 0.8),
          ly,
          Math.round(cx + spacing * 0.8),
          ly,
          0,
        );
      }
    }
  });

  return encodePng({ width, height, data });
}

export async function renderTempoSheetPng(tempoBpm = 96) {
  const width = 720;
  const height = 280;
  const spacing = 16;
  const top = 96;
  const data = new Uint8ClampedArray(width * height * 4);
  data.fill(255);
  const bottom = top + spacing * 4;
  for (let line = 0; line < 5; line += 1) {
    fillRect(data, width, height, 24, top + line * spacing, width - 24, top + line * spacing, 0);
  }
  fillEllipse(data, width, height, 160, bottom - spacing, spacing * 0.48, spacing * 0.36, 0);
  fillRect(data, width, height, 167, Math.round(bottom - spacing * 3.4), 168, Math.round(bottom - spacing), 0);

  const glyphs = {
    0: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    5: ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    6: ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
    7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  };
  String(tempoBpm)
    .split("")
    .forEach((digit, index) => {
      const rows = glyphs[digit];
      const ox = 120 + index * 16;
      const oy = 48;
      rows.forEach((row, gy) => {
        [...row].forEach((bit, gx) => {
          if (bit !== "1") return;
          fillRect(data, width, height, ox + gx * 2, oy + gy * 2, ox + gx * 2 + 1, oy + gy * 2 + 1, 0);
        });
      });
    });
  return encodePng({ width, height, data });
}

export async function renderBlankPng(width = 320, height = 200) {
  const data = new Uint8ClampedArray(width * height * 4);
  data.fill(240);
  return encodePng({ width, height, data });
}
