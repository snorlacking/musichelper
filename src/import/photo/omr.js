import { diatonicMidiFromE4, midiToName } from "./notes.js";
import { photoError } from "./decode.js";

function toGray(image) {
  const { data, width, height } = image;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  }
  return gray;
}

function otsuThreshold(gray) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i += 1) hist[gray[i]] += 1;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t += 1) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

function binarize(gray, threshold) {
  const binary = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) {
    binary[i] = gray[i] <= threshold ? 1 : 0;
  }
  return binary;
}

function rowInk(binary, width, height) {
  const rows = new Float64Array(height);
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    const start = y * width;
    for (let x = 0; x < width; x += 1) count += binary[start + x];
    rows[y] = count;
  }
  return rows;
}

function findStaffLineCenters(rows, width) {
  const minInk = Math.max(12, width * 0.28);
  const peaks = [];
  for (let y = 1; y < rows.length - 1; y += 1) {
    if (rows[y] >= minInk && rows[y] >= rows[y - 1] && rows[y] >= rows[y + 1]) {
      peaks.push(y);
    }
  }

  const centers = [];
  for (const y of peaks) {
    const last = centers[centers.length - 1];
    if (last !== undefined && y - last <= 2) {
      if (rows[y] > rows[last]) centers[centers.length - 1] = y;
    } else {
      centers.push(y);
    }
  }
  return centers;
}

function groupStaves(centers) {
  const staves = [];
  let i = 0;
  while (i <= centers.length - 5) {
    const group = centers.slice(i, i + 5);
    const gaps = [];
    for (let g = 1; g < 5; g += 1) gaps.push(group[g] - group[g - 1]);
    const spacing = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const even = gaps.every((gap) => Math.abs(gap - spacing) <= Math.max(2, spacing * 0.28));
    if (even && spacing >= 4 && spacing <= 48) {
      staves.push({
        lines: group,
        top: group[0],
        bottom: group[4],
        spacing,
      });
      i += 5;
    } else {
      i += 1;
    }
  }
  return staves;
}

function inkAt(binary, width, height, x, y) {
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  return binary[y * width + x];
}

function inkWithoutStaffLines(binary, width, height, staves) {
  const cleaned = binary.slice();
  for (const staff of staves) {
    for (const lineY of staff.lines) {
      for (let y = lineY - 1; y <= lineY + 1; y += 1) {
        if (y < 1 || y >= height - 1) continue;
        for (let x = 0; x < width; x += 1) {
          const i = y * width + x;
          if (!binary[i]) continue;
          const above = binary[(y - 2) * width + x] || binary[(y - 1) * width + x];
          const below = binary[(y + 1) * width + x] || binary[(y + 2) * width + x];
          if (!(above && below)) cleaned[i] = 0;
        }
      }
    }
  }
  return cleaned;
}

function staffBand(staff, height) {
  const pad = staff.spacing * 3.2;
  return {
    top: Math.max(0, Math.floor(staff.top - pad)),
    bottom: Math.min(height - 1, Math.ceil(staff.bottom + pad)),
  };
}

function columnInkInBand(binary, width, x, top, bottom) {
  let count = 0;
  for (let y = top; y <= bottom; y += 1) count += binary[y * width + x];
  return count;
}

function musicStartX(binary, width, staff, band) {
  const minX = Math.floor(width * 0.02);
  const maxX = Math.floor(width * 0.22);
  const tallInk = staff.spacing * 3.1;
  let x = minX;
  let lastOrnamentEnd = minX;
  let skippedOrnament = false;

  while (x < maxX) {
    const ink = columnInkInBand(binary, width, x, band.top, band.bottom);
    if (ink >= tallInk) {
      const start = x;
      while (x < width - 1 && columnInkInBand(binary, width, x, band.top, band.bottom) >= staff.spacing * 1.5) {
        x += 1;
      }
      const ornamentWidth = x - start;
      if (ornamentWidth >= staff.spacing * 0.7) {
        skippedOrnament = true;
        lastOrnamentEnd = x;
      }
      continue;
    }
    x += 1;
  }

  let startX = skippedOrnament
    ? Math.min(width - 8, lastOrnamentEnd + Math.round(staff.spacing * 0.45))
    : minX;

  const timeSigInk = staff.spacing * 2.2;
  let scan = startX;
  const scanLimit = Math.min(width - 8, startX + Math.round(staff.spacing * 6));
  while (scan < scanLimit) {
    if (columnInkInBand(binary, width, scan, band.top, band.bottom) >= timeSigInk) {
      const sigStart = scan;
      while (scan < scanLimit && columnInkInBand(binary, width, scan, band.top, band.bottom) >= staff.spacing * 0.7) {
        scan += 1;
      }
      if (scan - sigStart >= staff.spacing * 0.55) {
        startX = scan + Math.round(staff.spacing * 0.4);
      }
      break;
    }
    scan += 1;
  }

  return startX;
}

function windowInk(binary, width, height, cx, cy, rx, ry) {
  let dark = 0;
  let total = 0;
  for (let y = Math.round(cy - ry); y <= Math.round(cy + ry); y += 1) {
    for (let x = Math.round(cx - rx); x <= Math.round(cx + rx); x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy > 1) continue;
      total += 1;
      dark += inkAt(binary, width, height, x, y);
    }
  }
  return { dark, total, ratio: total ? dark / total : 0 };
}

function horizontalRun(binary, width, height, x, y) {
  if (!inkAt(binary, width, height, x, y)) return 0;
  let left = x;
  let right = x;
  while (inkAt(binary, width, height, left - 1, y)) left -= 1;
  while (inkAt(binary, width, height, right + 1, y)) right += 1;
  return right - left + 1;
}

function verticalThickness(binary, width, height, x, y) {
  if (!inkAt(binary, width, height, x, y)) return 0;
  let top = y;
  let bottom = y;
  while (inkAt(binary, width, height, x, top - 1)) top -= 1;
  while (inkAt(binary, width, height, x, bottom + 1)) bottom += 1;
  return bottom - top + 1;
}

function findHeadsOnStaff(binary, width, height, staff) {
  const band = staffBand(staff, height);
  const startX = musicStartX(binary, width, staff, band);
  const rx = Math.max(2, staff.spacing * 0.48);
  const ry = Math.max(2, staff.spacing * 0.36);
  const heads = [];

  for (let x = startX; x < width - rx - 2; x += 1) {
    let best = null;
    const yMin = Math.round(staff.top - staff.spacing * 2.6);
    const yMax = Math.round(staff.bottom + staff.spacing * 2.6);
    for (let y = yMin; y <= yMax; y += 1) {
      const sample = windowInk(binary, width, height, x, y, rx, ry);
      if (!best || sample.ratio > best.ratio) {
        best = { x, y, ratio: sample.ratio };
      }
    }
    if (!best || best.ratio < 0.5) continue;
    if (horizontalRun(binary, width, height, best.x, best.y) > staff.spacing * 1.7) continue;
    if (verticalThickness(binary, width, height, best.x, best.y) < Math.max(2, staff.spacing * 0.28)) {
      continue;
    }

    const last = heads[heads.length - 1];
    if (last && best.x - last.x <= staff.spacing * 0.98) {
      if (best.ratio > last.ratio) heads[heads.length - 1] = best;
      continue;
    }
    heads.push(best);
  }

  return heads.map((head) => {
    let sumY = 0;
    let weight = 0;
    const y0 = Math.round(head.y - ry);
    const y1 = Math.round(head.y + ry);
    const x0 = Math.round(head.x - rx);
    const x1 = Math.round(head.x + rx);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if (!inkAt(binary, width, height, x, y)) continue;
        sumY += y;
        weight += 1;
      }
    }
    const cy = weight ? sumY / weight : head.y;
    const inner = windowInk(binary, width, height, head.x, cy, rx * 0.38, ry * 0.38);
    const filled = inner.ratio >= 0.45;
    return {
      cx: head.x,
      cy,
      filled,
      durationBeats: filled ? 1 : 2,
    };
  });
}

function pitchFromY(staff, y) {
  const half = staff.spacing / 2;
  const steps = Math.round((staff.bottom - y) / half);
  const midi = diatonicMidiFromE4(steps);
  return { midi, name: midiToName(midi) };
}

export function readMelodyFromImage(image) {
  if (!image?.width || !image?.height || !image.data) {
    throw photoError("The photo could not be read.");
  }
  if (image.width < 40 || image.height < 40) {
    throw photoError("The photo is too small to read as a piano sheet.");
  }

  const gray = toGray(image);
  const threshold = Math.max(otsuThreshold(gray), 150);
  const binary = binarize(gray, threshold);
  const rows = rowInk(binary, image.width, image.height);
  const centers = findStaffLineCenters(rows, image.width);
  const staves = groupStaves(centers);

  if (!staves.length) {
    throw photoError(
      "Could not read this photo as a piano sheet. No staff lines were found.",
    );
  }

  const cleaned = inkWithoutStaffLines(binary, image.width, image.height, staves);
  const notes = [];
  let startBeat = 0;
  for (const staff of staves) {
    const heads = findHeadsOnStaff(cleaned, image.width, image.height, staff);
    for (const head of heads) {
      const pitch = pitchFromY(staff, head.cy);
      notes.push({
        midi: pitch.midi,
        name: pitch.name,
        startBeat,
        durationBeats: head.durationBeats,
      });
      startBeat += head.durationBeats;
    }
  }

  if (!notes.length) {
    throw photoError(
      "Could not read notes from this photo. Try a clearer picture of a piano staff.",
    );
  }

  return notes;
}
