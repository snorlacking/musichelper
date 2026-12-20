export function rms(buffer) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
  return Math.sqrt(sum / buffer.length);
}

export function autoCorrelate(buffer, sampleRate) {
  const size = buffer.length;
  const level = rms(buffer);
  if (level < 0.01) return { freq: -1, rms: level };

  let start = 0;
  let end = size - 1;
  for (let i = 0; i < size / 2; i += 1) {
    if (Math.abs(buffer[i]) < 0.2) {
      start = i;
      break;
    }
  }
  for (let i = 1; i < size / 2; i += 1) {
    if (Math.abs(buffer[size - i]) < 0.2) {
      end = size - i;
      break;
    }
  }

  const trimmed = buffer.slice(start, end);
  const n = trimmed.length;
  if (n < 32) return { freq: -1, rms: level };

  const maxLag = Math.min(n - 2, Math.floor(sampleRate / 70), 1200);
  const minLag = Math.max(2, Math.floor(sampleRate / 1200));
  const correlations = new Float32Array(maxLag + 1);

  for (let lag = 0; lag <= maxLag; lag += 1) {
    let sum = 0;
    for (let i = 0; i < n - lag; i += 1) sum += trimmed[i] * trimmed[i + lag];
    correlations[lag] = sum;
  }

  let lag = minLag;
  while (lag < maxLag && correlations[lag] > correlations[lag - 1]) lag += 1;

  let bestLag = -1;
  let bestValue = 0;
  for (let i = lag; i < maxLag; i += 1) {
    if (correlations[i] > bestValue) {
      bestValue = correlations[i];
      bestLag = i;
    }
  }

  if (bestLag <= 0 || bestValue <= 0) return { freq: -1, rms: level };

  const prev = correlations[bestLag - 1] || 0;
  const next = correlations[bestLag + 1] || 0;
  const denom = 2 * (2 * bestValue - next - prev);
  const shift = denom ? (next - prev) / denom : 0;
  const freq = sampleRate / (bestLag + shift);
  if (!Number.isFinite(freq) || freq < 70 || freq > 1200) return { freq: -1, rms: level };
  return { freq, rms: level };
}

export function nearestMidi(freq) {
  if (!freq || freq <= 0) return null;
  return Math.round(69 + 12 * Math.log2(freq / 440));
}
