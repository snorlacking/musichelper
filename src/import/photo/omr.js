import { deskewImage, midtoneRatio, toGray } from "./geometry.js";
import { diatonicMidiFromE4, letterFromE4, midiToName } from "./notes.js";
import { photoError } from "./decode.js";

const DIGITS = {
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
  for (let i = 0; i < gray.length; i += 1) binary[i] = gray[i] <= threshold ? 1 : 0;
  return binary;
}

function inkAt(binary, width, height, x, y) {
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  return binary[y * width + x];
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
    if (rows[y] >= minInk && rows[y] >= rows[y - 1] && rows[y] >= rows[y + 1]) peaks.push(y);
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
      staves.push({ lines: group, top: group[0], bottom: group[4], spacing });
      i += 5;
    } else {
      i += 1;
    }
  }
  return staves;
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

function inkWithoutLedgerLines(cleaned, binary, width, height, staves) {
  const out = cleaned.slice();
  for (const staff of staves) {
    for (let step = -8; step <= 16; step += 2) {
      if (step >= 0 && step <= 8) continue;
      const lineY = Math.round(staff.bottom - step * (staff.spacing / 2));
      if (lineY < 2 || lineY >= height - 2) continue;
      for (let y = lineY - 1; y <= lineY + 1; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = y * width + x;
          if (!out[i]) continue;
          const above = inkAt(binary, width, height, x, y - 2) || inkAt(binary, width, height, x, y - 1);
          const below = inkAt(binary, width, height, x, y + 1) || inkAt(binary, width, height, x, y + 2);
          if (!(above && below)) out[i] = 0;
        }
      }
    }
  }
  return out;
}

function inkWithoutBeams(cleaned, width, height, spacing) {
  const out = cleaned.slice();
  const minRun = Math.max(6, Math.round(spacing * 1.35));
  for (let y = 1; y < height - 1; y += 1) {
    let x = 0;
    while (x < width) {
      if (!cleaned[y * width + x]) {
        x += 1;
        continue;
      }
      const x0 = x;
      while (x < width && cleaned[y * width + x]) x += 1;
      const run = x - x0;
      if (run < minRun) continue;
      let thin = 0;
      for (let xx = x0; xx < x; xx += 1) {
        let thickness = 1;
        for (let dy = 1; dy <= 3; dy += 1) {
          if (y - dy >= 0 && cleaned[(y - dy) * width + xx]) thickness += 1;
          else break;
        }
        for (let dy = 1; dy <= 3; dy += 1) {
          if (y + dy < height && cleaned[(y + dy) * width + xx]) thickness += 1;
          else break;
        }
        if (thickness <= 2) thin += 1;
      }
      if (thin / run < 0.75) continue;
      for (let xx = x0; xx < x; xx += 1) {
        let thickness = 1;
        for (let dy = 1; dy <= 3; dy += 1) {
          if (y - dy >= 0 && cleaned[(y - dy) * width + xx]) thickness += 1;
          else break;
        }
        for (let dy = 1; dy <= 3; dy += 1) {
          if (y + dy < height && cleaned[(y + dy) * width + xx]) thickness += 1;
          else break;
        }
        if (thickness <= 2) out[y * width + xx] = 0;
      }
    }
  }
  return out;
}

function inkWithoutStems(cleaned, width, height, spacing) {
  const out = cleaned.slice();
  const maxW = Math.max(2, Math.round(spacing * 0.28));
  for (let x = 0; x < width; x += 1) {
    let y = 0;
    while (y < height) {
      if (!cleaned[y * width + x]) {
        y += 1;
        continue;
      }
      const y0 = y;
      while (y < height && cleaned[y * width + x]) y += 1;
      const run = y - y0;
      if (run < spacing * 1.05) continue;
      let thin = 0;
      for (let yy = y0; yy < y; yy += 1) {
        let left = 0;
        let right = 0;
        while (inkAt(cleaned, width, height, x - left - 1, yy)) left += 1;
        while (inkAt(cleaned, width, height, x + right + 1, yy)) right += 1;
        if (left + right + 1 <= maxW + 1) thin += 1;
      }
      if (thin / run < 0.65) continue;
      for (let yy = y0; yy < y; yy += 1) {
        let left = 0;
        let right = 0;
        while (inkAt(cleaned, width, height, x - left - 1, yy)) left += 1;
        while (inkAt(cleaned, width, height, x + right + 1, yy)) right += 1;
        if (left + right + 1 <= maxW + 1) out[yy * width + x] = 0;
      }
    }
  }
  return out;
}

function staffBand(staff, height) {
  const pad = staff.spacing * 3.2;
  return {
    top: Math.max(0, Math.floor(staff.top - pad)),
    bottom: Math.min(height - 1, Math.ceil(staff.bottom + pad)),
  };
}

function components(buf, width, height, x0, y0, x1, y1) {
  const seen = new Uint8Array(width * height);
  const blobs = [];
  const left = Math.max(0, x0);
  const top = Math.max(0, y0);
  const right = Math.min(width - 1, x1);
  const bottom = Math.min(height - 1, y1);
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const start = y * width + x;
      if (!buf[start] || seen[start]) continue;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;
      let sumX = 0;
      let sumY = 0;
      const stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const i = stack.pop();
        const cx = i % width;
        const cy = (i - cx) / width;
        area += 1;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (let ny = cy - 1; ny <= cy + 1; ny += 1) {
          for (let nx = cx - 1; nx <= cx + 1; nx += 1) {
            if (nx < left || ny < top || nx > right || ny > bottom) continue;
            const ni = ny * width + nx;
            if (!buf[ni] || seen[ni]) continue;
            seen[ni] = 1;
            stack.push(ni);
          }
        }
      }
      blobs.push({
        minX,
        maxX,
        minY,
        maxY,
        area,
        cx: sumX / area,
        cy: sumY / area,
        w: maxX - minX + 1,
        h: maxY - minY + 1,
      });
    }
  }
  return blobs;
}

function headCore(blob, cleaned, width, spacing) {
  if (blob.w <= spacing * 1.7) return blob;
  const colH = [];
  for (let x = blob.minX; x <= blob.maxX; x += 1) {
    let h = 0;
    for (let y = blob.minY; y <= blob.maxY; y += 1) {
      if (cleaned[y * width + x]) h += 1;
    }
    colH.push(h);
  }
  const maxH = Math.max(...colH);
  let x0 = blob.minX;
  let x1 = blob.maxX;
  while (x0 < x1 && colH[x0 - blob.minX] < maxH * 0.45) x0 += 1;
  while (x1 > x0 && colH[x1 - blob.minX] < maxH * 0.45) x1 -= 1;
  let area = 0;
  let sumX = 0;
  let sumY = 0;
  let minY = blob.maxY;
  let maxY = blob.minY;
  for (let y = blob.minY; y <= blob.maxY; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (!cleaned[y * width + x]) continue;
      area += 1;
      sumX += x;
      sumY += y;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!area) return blob;
  return {
    minX: x0,
    maxX: x1,
    minY,
    maxY,
    area,
    cx: sumX / area,
    cy: sumY / area,
    w: x1 - x0 + 1,
    h: maxY - minY + 1,
  };
}

function isStaffLineY(staff, y) {
  return staff.lines.some((lineY) => Math.abs(lineY - y) <= 1);
}

function hollowScore(binary, width, height, staff, cx, cy, spacing) {
  const rx = Math.max(2, spacing * 0.4);
  const ry = Math.max(2, spacing * 0.28);
  let innerDark = 0;
  let innerTot = 0;
  let ringDark = 0;
  let ringTot = 0;
  let midDark = 0;
  let midTot = 0;
  for (let y = Math.round(cy - ry - 1); y <= Math.round(cy + ry + 1); y += 1) {
    for (let x = Math.round(cx - rx - 1); x <= Math.round(cx + rx + 1); x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const r = dx * dx + dy * dy;
      if (r > 1.15) continue;
      if (isStaffLineY(staff, y) && Math.abs(dx) < 0.75) continue;
      const v = inkAt(binary, width, height, x, y);
      if (r <= 0.22) {
        innerTot += 1;
        innerDark += v;
      } else if (r >= 0.62 && r <= 1.05) {
        ringTot += 1;
        ringDark += v;
      } else if (r > 0.22 && r < 0.62) {
        midTot += 1;
        midDark += v;
      }
    }
  }
  return {
    inner: innerTot ? innerDark / innerTot : null,
    ring: ringTot ? ringDark / ringTot : 0,
    mid: midTot ? midDark / midTot : 1,
  };
}

function isHollowHead(score) {
  if (score.inner != null && score.inner <= 0.5 && score.ring >= 0.28) return true;
  if (score.mid <= 0.72 && score.ring >= 0.25 && score.mid + 0.18 < 0.95) return true;
  if (score.inner == null && score.mid <= 0.68 && score.ring >= 0.22) return true;
  return false;
}

function hasStem(binary, width, height, cx, cy, spacing) {
  const x0 = Math.round(cx - spacing * 0.85);
  const x1 = Math.round(cx + spacing * 0.85);
  for (let x = x0; x <= x1; x += 1) {
    let run = 0;
    for (let dy = -Math.round(spacing * 3.2); dy <= Math.round(spacing * 3.2); dy += 1) {
      if (Math.abs(dy) < spacing * 0.5) continue;
      if (inkAt(binary, width, height, x, Math.round(cy + dy))) run += 1;
    }
    if (run >= spacing * 1.05) return true;
  }
  return false;
}

function looksLikeHead(blob, spacing) {
  if (blob.w < spacing * 0.55 || blob.w > spacing * 1.9) return false;
  if (blob.h < spacing * 0.32 || blob.h > spacing * 1.35) return false;
  if (blob.area < spacing * spacing * 0.09) return false;
  if (blob.area / (blob.w * blob.h) < 0.22) return false;
  return true;
}

function stripAccidentalGlyphs(cleaned, width, height, spacing) {
  const out = cleaned.slice();
  const blobs = components(cleaned, width, height, 0, 0, width - 1, height - 1);
  for (const blob of blobs) {
    const tall = blob.h >= spacing * 1.45 && blob.h <= spacing * 3.3;
    let maxRow = 0;
    for (let y = blob.minY; y <= blob.maxY; y += 1) {
      let run = 0;
      for (let x = blob.minX; x <= blob.maxX; x += 1) {
        if (cleaned[y * width + x]) {
          run += 1;
          if (run > maxRow) maxRow = run;
        } else {
          run = 0;
        }
      }
    }
    const thinGlyph = maxRow < spacing * 0.85;
    if (tall && thinGlyph) {
      for (let y = blob.minY; y <= blob.maxY; y += 1) {
        for (let x = blob.minX; x <= blob.maxX; x += 1) {
          if (cleaned[y * width + x]) out[y * width + x] = 0;
        }
      }
    }
  }
  return out;
}

function musicStartX(binary, cleaned, width, height, staff) {
  const band = staffBand(staff, height);
  const leftBlobs = components(
    cleaned,
    width,
    height,
    0,
    band.top,
    Math.min(width - 1, Math.floor(width * 0.28)),
    band.bottom,
  );
  let startX = Math.floor(width * 0.02);
  const clef = leftBlobs
    .filter(
      (blob) =>
        blob.h >= staff.spacing * 2.9 &&
        blob.w <= staff.spacing * 4.2 &&
        blob.minX < Math.max(width * 0.14, staff.spacing * 8) &&
        blob.h > blob.w * 1.15,
    )
    .sort((a, b) => a.minX - b.minX)[0];
  if (clef) {
    startX = Math.min(width - 8, clef.maxX + Math.round(staff.spacing * 0.35));
    const tail = leftBlobs
      .filter(
        (blob) =>
          blob.minX >= clef.maxX - 1 &&
          blob.minX <= clef.maxX + staff.spacing * 3.6 &&
          blob.h >= staff.spacing * 2.2,
      )
      .sort((a, b) => b.maxX - a.maxX)[0];
    if (tail) startX = Math.min(width - 8, Math.max(startX, tail.maxX + Math.round(staff.spacing * 0.3)));
  }

  const noStem = inkWithoutStems(cleaned, width, height, staff.spacing);
  const afterClef = components(
    noStem,
    width,
    height,
    startX,
    band.top,
    Math.min(width - 1, startX + Math.round(staff.spacing * 8)),
    band.bottom,
  );
  const stacked = [];
  for (const blob of afterClef) {
    const tall = blob.h >= staff.spacing * 1.55 && blob.w <= staff.spacing * 2.2;
    const digitLike = blob.h >= staff.spacing * 1.4 && blob.h <= staff.spacing * 2.6 && blob.w <= staff.spacing * 1.6;
    if ((tall || digitLike) && blob.cx < startX + staff.spacing * 7) stacked.push(blob);
  }
  stacked.sort((a, b) => a.minX - b.minX);
  if (stacked.length) {
    const first = stacked[0];
    const group = stacked.filter((blob) => blob.minX <= first.maxX + staff.spacing * 1.6);
    const end = Math.max(...group.map((blob) => blob.maxX));
    startX = Math.min(width - 8, end + Math.max(2, Math.round(staff.spacing * 0.28)));
  }

  return startX;
}

function detectAccidental(cleaned, width, height, staff, cx, cy) {
  const spacing = staff.spacing;
  const x1 = Math.round(cx - spacing * 0.72);
  const x0 = Math.max(0, Math.round(cx - spacing * 4.0));
  const y0 = Math.max(0, Math.round(cy - spacing * 1.8));
  const y1 = Math.min(height - 1, Math.round(cy + spacing * 1.8));
  let minX = x1;
  let maxX = x0;
  let maxSpan = 0;
  const cols = [];
  for (let x = x0; x <= x1; x += 1) {
    let c = 0;
    let cmin = y1;
    let cmax = y0;
    for (let y = y0; y <= y1; y += 1) {
      if (!inkAt(cleaned, width, height, x, y)) continue;
      c += 1;
      if (y < cmin) cmin = y;
      if (y > cmax) cmax = y;
    }
    const span = c ? cmax - cmin + 1 : 0;
    cols.push({ x, c, span });
    if (c) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (span > maxSpan) maxSpan = span;
    }
  }
  if (maxX < minX) return "";
  const bw = maxX - minX + 1;
  if (maxSpan < spacing * 1.15 || maxSpan > spacing * 3.6) return "";
  if (bw < spacing * 0.28 || bw > spacing * 2.1) return "";

  let gapDark = 0;
  let gapTot = 0;
  for (let y = Math.round(cy - spacing * 0.28); y <= Math.round(cy + spacing * 0.28); y += 1) {
    for (let x = maxX + 1; x <= Math.round(cx - spacing * 0.36); x += 1) {
      gapTot += 1;
      gapDark += inkAt(cleaned, width, height, x, y);
    }
  }
  if (gapTot && gapDark / gapTot > 0.42) return "";
  if (cx - maxX > spacing * 3.6) return "";

  const tall = cols.filter((column) => column.span >= spacing * 1.05 && column.c >= spacing * 0.55);
  const groups = [];
  for (const column of tall) {
    const last = groups[groups.length - 1];
    if (last && column.x - last.x <= 2) {
      last.x = column.x;
      last.n += 1;
    } else {
      groups.push({ x: column.x, n: 1 });
    }
  }

  let horiz = 0;
  for (let y = y0; y <= y1; y += 1) {
    let run = 0;
    let maxRun = 0;
    for (let x = minX; x <= maxX; x += 1) {
      if (inkAt(cleaned, width, height, x, y)) {
        run += 1;
        if (run > maxRun) maxRun = run;
      } else {
        run = 0;
      }
    }
    if (maxRun >= Math.max(3, spacing * 0.45)) horiz += 1;
  }
  if (groups.length >= 2 && horiz >= 2) return "sharp";

  const stemX = groups[0]?.x ?? minX;
  let bowl = 0;
  let bowlT = 0;
  let upper = 0;
  let upperT = 0;
  for (let y = Math.round(cy - spacing * 0.05); y <= Math.min(y1, Math.round(cy + spacing * 1.5)); y += 1) {
    for (let x = stemX + 1; x <= maxX; x += 1) {
      bowlT += 1;
      bowl += inkAt(cleaned, width, height, x, y);
    }
  }
  for (let y = y0; y <= Math.round(cy - spacing * 0.25); y += 1) {
    for (let x = stemX + 1; x <= maxX; x += 1) {
      upperT += 1;
      upper += inkAt(cleaned, width, height, x, y);
    }
  }
  const bowlR = bowlT ? bowl / bowlT : 0;
  const upperR = upperT ? upper / upperT : 0;
  if (groups.length <= 1 && bowlR > 0.14 && bowlR > upperR + 0.04 && bw >= spacing * 0.38) return "flat";
  return "";
}

function findHeadsOnStaff(cleaned, binary, width, height, staff) {
  const noAccidentals = stripAccidentalGlyphs(cleaned, width, height, staff.spacing);
  const noBeam = inkWithoutBeams(noAccidentals, width, height, staff.spacing);
  const noStem = inkWithoutStems(noBeam, width, height, staff.spacing);
  const startX = musicStartX(binary, cleaned, width, height, staff);
  const pad = staff.spacing * 2.8;
  const y0 = Math.max(0, Math.floor(staff.top - pad));
  const y1 = Math.min(height - 1, Math.ceil(staff.bottom + pad));
  const rawBlobs = components(noStem, width, height, Math.max(0, startX - 1), y0, width - 1, y1);
  const blobs = [];
  for (const blob of rawBlobs) {
    if (blob.w > staff.spacing * 1.9 || blob.h > staff.spacing * 1.5) {
      const cut = noStem.slice();
      for (let x = blob.minX; x <= blob.maxX; x += 1) {
        let span = 0;
        let minY = blob.maxY;
        let maxY = blob.minY;
        for (let y = blob.minY; y <= blob.maxY; y += 1) {
          if (!noStem[y * width + x]) continue;
          span += 1;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        if (maxY - minY + 1 >= staff.spacing * 1.4 && span <= staff.spacing * 0.7) {
          for (let y = minY; y <= maxY; y += 1) cut[y * width + x] = 0;
        }
      }
      const pieces = components(cut, width, height, blob.minX, blob.minY, blob.maxX, blob.maxY);
      for (const piece of pieces) blobs.push(headCore(piece, cut, width, staff.spacing));
    } else {
      blobs.push(headCore(blob, noStem, width, staff.spacing));
    }
  }
  const heads = [];
  for (const blob of blobs) {
    if (blob.cx < startX) continue;
    if (!looksLikeHead(blob, staff.spacing)) continue;
    heads.push(blob);
  }
  heads.sort((a, b) => a.cx - b.cx);
  const openingLimit = startX + staff.spacing * 8;
  while (heads.length && heads[0].cx < openingLimit && heads[0].w < staff.spacing * 0.85) {
    heads.shift();
  }

  const merged = [];
  for (const head of heads) {
    const last = merged[merged.length - 1];
    if (last && head.cx - last.cx < staff.spacing * 0.8) {
      if (head.area > last.area) merged[merged.length - 1] = head;
    } else {
      merged.push(head);
    }
  }

  return merged.map((head) => {
    const cx = (head.minX + head.maxX) / 2;
    const cy = (head.minY + head.maxY) / 2;
    const score = hollowScore(binary, width, height, staff, cx, cy, staff.spacing);
    const hollow = isHollowHead(score);
    const stem = hasStem(binary, width, height, cx, cy, staff.spacing);
    let durationBeats = 1;
    if (hollow && !stem) durationBeats = 4;
    else if (hollow) durationBeats = 2;
    const accidental = detectAccidental(cleaned, width, height, staff, cx, cy);
    return {
      cx,
      cy,
      filled: !hollow,
      durationBeats,
      accidental,
      score: Math.max(score.ring, score.mid, head.area / (staff.spacing * staff.spacing)),
    };
  });
}

function staffContinuity(binary, width, height, staff) {
  let good = 0;
  let total = 0;
  const x0 = Math.floor(width * 0.12);
  const x1 = Math.floor(width * 0.88);
  for (let x = x0; x < x1; x += 3) {
    let hits = 0;
    for (const lineY of staff.lines) {
      let found = false;
      for (let dy = -1; dy <= 1; dy += 1) {
        if (inkAt(binary, width, height, x, lineY + dy)) {
          found = true;
          break;
        }
      }
      if (found) hits += 1;
    }
    total += 1;
    if (hits >= 4) good += 1;
  }
  return total ? good / total : 0;
}

function detectKeySignature(cleaned, width, height, staff, startX) {
  const found = [];
  const x0 = Math.max(0, startX - Math.round(staff.spacing * 5));
  for (let x = x0; x < startX; x += 1) {
    for (let steps = -2; steps <= 10; steps += 1) {
      const y = staff.bottom - steps * (staff.spacing / 2);
      const accidental = detectAccidental(cleaned, width, height, staff, x, y);
      if (!accidental) continue;
      const letter = letterFromE4(steps);
      if (!found.some((item) => item.letter === letter && Math.abs(item.x - x) < staff.spacing)) {
        found.push({ letter, accidental, x });
      }
    }
  }
  if (found.length < 1 || found.length > 7) return [];
  const kind = found[0].accidental;
  if (!found.every((item) => item.accidental === kind)) return [];
  return found;
}

function readTempo(binary, width, height, staff) {
  const top = Math.max(0, Math.floor(staff.top - staff.spacing * 5.5));
  const bottom = Math.max(0, Math.floor(staff.top - staff.spacing * 0.8));
  if (bottom - top < 8) return null;

  const blobs = [];
  const seen = new Uint8Array(width * height);
  for (let y = top; y <= bottom; y += 1) {
    for (let x = Math.floor(width * 0.08); x < Math.floor(width * 0.7); x += 1) {
      const start = y * width + x;
      if (!binary[start] || seen[start]) continue;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      const stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const i = stack.pop();
        const cx = i % width;
        const cy = (i - cx) / width;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (let ny = cy - 1; ny <= cy + 1; ny += 1) {
          for (let nx = cx - 1; nx <= cx + 1; nx += 1) {
            if (nx < 0 || ny < top || nx >= width || ny > bottom) continue;
            const ni = ny * width + nx;
            if (!binary[ni] || seen[ni]) continue;
            seen[ni] = 1;
            stack.push(ni);
          }
        }
      }
      const blobW = maxX - minX + 1;
      const blobH = maxY - minY + 1;
      if (blobH >= 7 && blobH <= staff.spacing * 2.8 && blobW >= 3 && blobW <= staff.spacing * 2.2) {
        blobs.push({ minX, maxX, minY, maxY, blobW, blobH });
      }
    }
  }

  blobs.sort((a, b) => a.minX - b.minX);
  const digits = [];
  for (const blob of blobs) {
    const digit = classifyDigit(binary, width, blob);
    if (digit != null) digits.push({ digit, x: blob.minX });
  }
  if (digits.length < 2) return null;
  let value = 0;
  let used = 0;
  for (let i = 0; i < digits.length; i += 1) {
    if (used && digits[i].x - digits[i - 1].x > staff.spacing * 2.4) break;
    value = value * 10 + digits[i].digit;
    used += 1;
    if (used === 3) break;
  }
  if (used >= 2 && value >= 40 && value <= 240) return value;
  return null;
}

function classifyDigit(binary, width, blob) {
  let best = null;
  let bestScore = 0;
  for (const [digit, rows] of Object.entries(DIGITS)) {
    let match = 0;
    let total = 0;
    for (let gy = 0; gy < 7; gy += 1) {
      for (let gx = 0; gx < 5; gx += 1) {
        const x = blob.minX + Math.round(((gx + 0.5) / 5) * blob.blobW);
        const y = blob.minY + Math.round(((gy + 0.5) / 7) * blob.blobH);
        const ink = binary[y * width + x] ? 1 : 0;
        const expect = rows[gy][gx] === "1" ? 1 : 0;
        total += 1;
        if (ink === expect) match += 1;
      }
    }
    const score = match / total;
    if (score > bestScore) {
      bestScore = score;
      best = Number(digit);
    }
  }
  return bestScore >= 0.72 ? best : null;
}

function applyPitch(staff, head, keySignature) {
  const half = staff.spacing / 2;
  const steps = Math.round((staff.bottom - head.cy) / half);
  let midi = diatonicMidiFromE4(steps);
  const letter = letterFromE4(steps);
  let accidental = head.accidental;
  if (!accidental) {
    const keyed = keySignature.find((item) => item.letter === letter);
    if (keyed) accidental = keyed.accidental;
  }
  if (accidental === "sharp") midi += 1;
  if (accidental === "flat") midi -= 1;
  return {
    midi,
    name: midiToName(midi, accidental === "flat" ? "flat" : ""),
  };
}

function unreliable(message) {
  throw photoError(message);
}

export function readSheetFromImage(image) {
  if (!image?.width || !image?.height || !image.data) {
    throw photoError("The photo could not be read.");
  }
  if (image.width < 40 || image.height < 40) {
    throw photoError("The photo is too small to read as a piano sheet.");
  }

  const deskewed = deskewImage(image);
  const working = deskewed.image;
  const gray = toGray(working);
  const photoLike = midtoneRatio(gray) > 0.28;
  const otsu = otsuThreshold(gray);
  const threshold = otsu < 20 ? 150 : Math.max(otsu, photoLike ? 140 : 140);
  const binary = binarize(gray, threshold);
  const rows = rowInk(binary, working.width, working.height);
  const centers = findStaffLineCenters(rows, working.width);
  const staves = groupStaves(centers);

  if (!staves.length) {
    throw photoError("Could not read this photo as a piano sheet. No staff lines were found.");
  }

  const continuity = staves.map((staff) => staffContinuity(binary, working.width, working.height, staff));
  const meanContinuity = continuity.reduce((a, b) => a + b, 0) / continuity.length;
  if (meanContinuity < 0.62) {
    unreliable("Could not read this photo reliably. The staff lines are too unclear or curved.");
  }

  for (let i = 1; i < staves.length; i += 1) {
    const gap = staves[i].top - staves[i - 1].bottom;
    if (gap < staves[i].spacing * 2.4) {
      unreliable("Could not read this photo reliably. The piano staves are too close or overlapping.");
    }
  }

  if (photoLike && (Math.abs(deskewed.angle) > 3.5 || meanContinuity < 0.8 || staves.length > 6)) {
    unreliable("Could not read this photo reliably. Try a clearer, flatter picture of one staff.");
  }

  let cleaned = inkWithoutStaffLines(binary, working.width, working.height, staves);
  cleaned = inkWithoutLedgerLines(cleaned, binary, working.width, working.height, staves);
  const notes = [];
  let startBeat = 0;
  let weakHeads = 0;
  let headCount = 0;

  for (const staff of staves) {
    const noBeam = inkWithoutBeams(cleaned, working.width, working.height, staff.spacing);
    const noStem = inkWithoutStems(noBeam, working.width, working.height, staff.spacing);
    const startX = musicStartX(binary, cleaned, working.width, working.height, staff);
    const keySignature = detectKeySignature(cleaned, working.width, working.height, staff, startX);
    const heads = findHeadsOnStaff(cleaned, binary, working.width, working.height, staff);
    for (const head of heads) {
      headCount += 1;
      if (head.score < 0.18) weakHeads += 1;
      const pitch = applyPitch(staff, head, keySignature);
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
    throw photoError("Could not read notes from this photo. Try a clearer picture of a piano staff.");
  }
  if (headCount && weakHeads / headCount > 0.45) {
    unreliable("Could not read this photo reliably. The note heads are too unclear.");
  }
  if (photoLike && notes.length >= 24) {
    unreliable("Could not read this photo reliably. Try a clearer picture of a single melody staff.");
  }

  const tempoBpm = readTempo(binary, working.width, working.height, staves[0]) || 100;
  return { notes, tempoBpm };
}

export function readMelodyFromImage(image) {
  return readSheetFromImage(image).notes;
}
