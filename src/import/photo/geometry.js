export function toGray(image) {
  const { data, width, height } = image;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  }
  return gray;
}

function sampleBilinear(image, x, y) {
  const { data, width, height } = image;
  if (x < 0 || y < 0 || x >= width - 1 || y >= height - 1) {
    const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
    const i = (cy * width + cx) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  }
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const dx = x - x0;
  const dy = y - y0;
  const i00 = (y0 * width + x0) * 4;
  const i10 = i00 + 4;
  const i01 = i00 + width * 4;
  const i11 = i01 + 4;
  const out = [0, 0, 0, 0];
  for (let c = 0; c < 4; c += 1) {
    const top = data[i00 + c] * (1 - dx) + data[i10 + c] * dx;
    const bot = data[i01 + c] * (1 - dx) + data[i11 + c] * dx;
    out[c] = Math.round(top * (1 - dy) + bot * dy);
  }
  return out;
}

export function rotateImage(image, degrees) {
  if (!degrees) return image;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const { width, height } = image;
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const srcX = cos * dx + sin * dy + cx;
      const srcY = -sin * dx + cos * dy + cy;
      const rgba = sampleBilinear(image, srcX, srcY);
      const i = (y * width + x) * 4;
      data[i] = rgba[0];
      data[i + 1] = rgba[1];
      data[i + 2] = rgba[2];
      data[i + 3] = rgba[3];
    }
  }
  return { width, height, data };
}

function projectionScore(gray, width, height, degrees) {
  const radians = (degrees * Math.PI) / 180;
  const slope = Math.tan(radians);
  const rows = new Float64Array(height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 2) {
      const srcY = Math.round(y + (x - width / 2) * slope);
      if (srcY < 0 || srcY >= height) continue;
      if (gray[srcY * width + x] < 150) rows[y] += 1;
    }
  }
  let score = 0;
  for (let y = 1; y < height - 1; y += 1) {
    if (rows[y] >= width * 0.12 && rows[y] >= rows[y - 1] && rows[y] >= rows[y + 1]) {
      score += rows[y] * rows[y];
    }
  }
  return score;
}

export function estimateSkewDegrees(gray, width, height) {
  let bestAngle = 0;
  let bestScore = -1;
  for (let angle = -8; angle <= 8; angle += 0.5) {
    const score = projectionScore(gray, width, height, angle);
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  for (let angle = bestAngle - 0.5; angle <= bestAngle + 0.5; angle += 0.25) {
    const score = projectionScore(gray, width, height, angle);
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  return bestAngle;
}

export function deskewImage(image) {
  const gray = toGray(image);
  const angle = estimateSkewDegrees(gray, image.width, image.height);
  if (Math.abs(angle) < 0.2) return { image, angle: 0 };
  return { image: rotateImage(image, -angle), angle };
}

export function midtoneRatio(gray) {
  let mid = 0;
  for (let i = 0; i < gray.length; i += 1) {
    if (gray[i] > 45 && gray[i] < 210) mid += 1;
  }
  return mid / gray.length;
}
