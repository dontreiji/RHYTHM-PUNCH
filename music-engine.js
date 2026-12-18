/**
 * RHYTHM-PUNCH music intelligence core.
 * Browser-safe, dependency-free analysis and chart generation.
 * Times are seconds. This module never assumes that every beat must contain an action.
 */
export function median(values) {
  if (!values.length) return 0;
  const a = [...values].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function analyzeEnvelope(envelope, frameSeconds, options = {}) {
  const minBpm = options.minBpm ?? 70;
  const maxBpm = options.maxBpm ?? 180;
  if (!envelope?.length || !(frameSeconds > 0)) {
    return { bpm: 0, confidence: 0, onsets: [], duration: 0, beatTimes: [] };
  }
  const smooth = envelope.map((v, i) => {
    const a = Math.max(0, i - 1), b = Math.min(envelope.length - 1, i + 1);
    return (envelope[a] + v + envelope[b]) / 3;
  });
  const novelty = smooth.map((v, i) => Math.max(0, v - (smooth[i - 1] ?? v)));
  const sorted = [...novelty].sort((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length * .65)] ?? 0;
  let peak = 0;
  for (let i = 0; i < novelty.length; i++) if (novelty[i] > peak) peak = novelty[i];
  const threshold = Math.max(baseline * 1.65, peak * .10, 1e-7);
  const raw = [];
  let last = -Infinity;
  const refractory = Math.max(1, Math.round(.085 / frameSeconds));
  for (let i = 1; i < novelty.length - 1; i++) {
    if (novelty[i] >= threshold && novelty[i] >= novelty[i - 1] && novelty[i] > novelty[i + 1] && i - last >= refractory) {
      raw.push({ time: i * frameSeconds, strength: novelty[i] });
      last = i;
    }
  }
  const minLag = Math.max(1, Math.floor(60 / maxBpm / frameSeconds));
  const maxLag = Math.max(minLag + 1, Math.ceil(60 / minBpm / frameSeconds));
  let bestLag = 0, bestScore = 0, second = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0;
    for (let i = lag; i < novelty.length; i++) score += novelty[i] * novelty[i - lag];
    if (score > bestScore) { second = bestScore; bestScore = score; bestLag = lag; }
    else if (score > second) second = score;
  }
  let bpm = bestLag ? 60 / (bestLag * frameSeconds) : 0;
  // Prefer a musically plausible half/double-time interpretation near common tempos.
  if (bpm > 145) bpm /= 2;
  else if (bpm < 82 && bpm * 2 <= maxBpm) bpm *= 2;
  const confidence = bestScore > 0 ? Math.max(0, Math.min(1, (bestScore - second) / bestScore * 2)) : 0;
  const duration = envelope.length * frameSeconds;
  const beatTimes = [];
  if (bpm) {
    const period = 60 / bpm;
    const first = raw.length ? raw[0].time : 0;
    const phase = raw.length ? first % period : 0;
    for (let t = phase; t < duration; t += period) beatTimes.push(Number(t.toFixed(4)));
  }
  return { bpm: Number(bpm.toFixed(1)), confidence: Number(confidence.toFixed(3)), onsets: raw, duration, beatTimes };
}

export function analyzeAudioBuffer(buffer, options = {}) {
  const channelCount = Math.max(1, buffer.numberOfChannels || 1);
  const sampleRate = buffer.sampleRate;
  const hop = options.hopSize ?? 512;
  const window = options.windowSize ?? 2048;
  const length = Math.max(0, buffer.length - window);
  const envelope = [], lowEnvelope = [], highEnvelope = [];
  const lowStates = Array(channelCount).fill(0);
  const alpha = 1 - Math.exp(-2 * Math.PI * 180 / sampleRate);
  for (let start = 0; start < length; start += hop) {
    let sum = 0, lowSum = 0, highSum = 0;
    for (let channel = 0; channel < channelCount; channel++) {
      const data = buffer.getChannelData(channel);
      let low = lowStates[channel];
      for (let j = 0; j < window; j++) {
        const x = data[start + j] || 0;
        low += alpha * (x - low);
        const high = x - low;
        sum += x * x; lowSum += low * low; highSum += high * high;
      }
      lowStates[channel] = low;
    }
    const divisor = window * channelCount;
    envelope.push(Math.sqrt(sum / divisor));
    lowEnvelope.push(Math.sqrt(lowSum / divisor));
    highEnvelope.push(Math.sqrt(highSum / divisor));
  }
  const frameSeconds = hop / sampleRate;
  const result = analyzeEnvelope(envelope, frameSeconds, options);
  const lowPeak = Math.max(1e-9, lowEnvelope.reduce((peak, value) => Math.max(peak, value), 0));
  const highPeak = Math.max(1e-9, highEnvelope.reduce((peak, value) => Math.max(peak, value), 0));
  result.onsets = result.onsets.map(onset => {
    const index = Math.min(lowEnvelope.length - 1, Math.max(0, Math.round(onset.time / frameSeconds)));
    const lowStrength = lowEnvelope[index] / lowPeak;
    const highStrength = highEnvelope[index] / highPeak;
    const instrument = highStrength > lowStrength * 1.08 ? 'snare' : 'kick';
    return { ...onset, instrument, lowStrength, highStrength };
  });
  return result;
}

const PROFILES = {
  beginner: { density: .22, subdivisions: [1], minGap: .20, maxPer10: 1.8, phraseMax: 2 },
  easy:     { density: .30, subdivisions: [1, 2], minGap: .20, maxPer10: 2.2, phraseMax: 2 },
  normal:   { density: .40, subdivisions: [1, 2], minGap: .19, maxPer10: 2.8, phraseMax: 3 },
  hard:     { density: .52, subdivisions: [1, 2, 4], minGap: .17, maxPer10: 3.2, phraseMax: 3 },
  expert:   { density: .62, subdivisions: [1, 2, 4], minGap: .16, maxPer10: 3.6, phraseMax: 4 }
};

export function generateChart(analysis, difficulty = 'normal', options = {}) {
  const profile = PROFILES[difficulty] || PROFILES.normal;
  const bpm = Math.max(60, Math.min(200, analysis.bpm || options.fallbackBpm || 110));
  const duration = Math.max(0, options.duration ?? analysis.duration ?? 60);
  const period = 60 / bpm;
  const onsets = [...(analysis.onsets || [])]
    .filter(o => Number.isFinite(o.time) && o.time >= 0 && o.time < duration && Number.isFinite(o.strength))
    .sort((a, b) => a.time - b.time);
  const strengths = onsets.map(o => o.strength).filter(v => v > 0).sort((a, b) => a - b);
  const strengthFloor = strengths.length ? strengths[Math.floor((strengths.length - 1) * .20)] * .65 : Infinity;
  const chart = [];
  const phraseSeconds = period * 16; // four bars
  const phrasePatterns = [[0, 1], [0, 3], [1, 2], [0, 2, 3]];
  const candidates = onsets.filter(o => o.strength >= strengthFloor);
  // Uploaded audio carries a low/high-band classification: low-frequency transients
  // become kick punches, while brighter transients become snare blocks.
  if (candidates.some(onset => onset.instrument === 'kick' || onset.instrument === 'snare')) {
    let previousTime = -Infinity;
    let handIndex = 0;
    for (const onset of candidates) {
      if (onset.time - previousTime < profile.minGap) continue;
      const type = onset.instrument === 'snare' ? 'block' : 'punch';
      chart.push({
        time: Number(onset.time.toFixed(3)), type, hand: handIndex++ % 2 ? 'right' : 'left',
        instrument: onset.instrument,
        cueTime: Number(Math.max(0, onset.time - (type === 'block' ? 1.65 : 1.35)).toFixed(3)),
        weight: onset.strength
      });
      previousTime = onset.time;
    }
    return chart;
  }
  const phrases = new Map();
  for (const onset of candidates) {
    const phrase = Math.floor(onset.time / phraseSeconds);
    if (!phrases.has(phrase)) phrases.set(phrase, []);
    phrases.get(phrase).push(onset);
  }
  for (const [phrase, notes] of phrases) {
    const pattern = phrasePatterns[phrase % phrasePatterns.length];
    const maxInPhrase = profile.phraseMax;
    // Select short motifs from real transients, leaving deliberate rests between phrases.
    const slots = pattern.slice(0, maxInPhrase);
    const selected = slots.map(slot => notes[Math.min(notes.length - 1, Math.floor(slot * notes.length / 4))])
      .filter((note, i, arr) => note && arr.indexOf(note) === i);
    for (const onset of selected) {
      if (chart.length >= Math.ceil(duration / 10 * profile.maxPer10)) break;
      const index = chart.length;
      const type = index % 4 === 3 ? 'block' : 'punch';
      const hand = index % 2 ? 'right' : 'left';
      chart.push({
        time: Number(onset.time.toFixed(3)), type, hand,
        cueTime: Number(Math.max(0, onset.time - (type === 'block' ? 1.65 : 1.35)).toFixed(3)),
        weight: onset.strength
      });
    }
  }
  return chart.sort((a, b) => a.time - b.time);
}

export function evaluateChart(chart, duration = Infinity) {
  const gaps = chart.slice(1).map((n, i) => n.time - chart[i].time);
  const counts = chart.reduce((a, n) => (a[n.type] = (a[n.type] || 0) + 1, a), {});
  const tooFast = gaps.filter(g => g < .18).length;
  const densityPer10 = Number((chart.length / Math.max(duration, 1) * 10).toFixed(2));
  return {
    noteCount: chart.length, densityPer10, punchCount: counts.punch || 0,
    blockCount: counts.block || 0, minimumGap: gaps.length ? Math.min(...gaps) : null,
    impossibleIntervals: tooFast,
    humanPlayable: tooFast === 0 && densityPer10 <= 4.5
  };
}
