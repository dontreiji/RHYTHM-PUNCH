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
  const envelope = [];
  for (let start = 0; start < length; start += hop) {
    let sum = 0;
    for (let c = 0; c < channelCount; c++) {
      const data = buffer.getChannelData(c);
      for (let j = 0; j < window; j++) { const x = data[start + j] || 0; sum += x * x; }
    }
    envelope.push(Math.sqrt(sum / (window * channelCount)));
  }
  return analyzeEnvelope(envelope, hop / sampleRate, options);
}

const PROFILES = {
  beginner: { density: .30, subdivisions: [1], minGap: .48, maxPer10: 2.5 },
  easy:     { density: .42, subdivisions: [1, 2], minGap: .36, maxPer10: 3.2 },
  normal:   { density: .58, subdivisions: [1, 2], minGap: .27, maxPer10: 4.0 },
  hard:     { density: .72, subdivisions: [1, 2, 4], minGap: .22, maxPer10: 4.3 },
  expert:   { density: .82, subdivisions: [1, 2, 4], minGap: .18, maxPer10: 4.5 }
};

export function generateChart(analysis, difficulty = 'normal', options = {}) {
  const profile = PROFILES[difficulty] || PROFILES.normal;
  const bpm = Math.max(60, Math.min(200, analysis.bpm || options.fallbackBpm || 110));
  const duration = Math.max(0, options.duration ?? analysis.duration ?? 60);
  const period = 60 / bpm;
  const onsets = [...(analysis.onsets || [])].sort((a, b) => a.time - b.time);
  let onsetCursor = 0;
  const onsetAt = t => {
    while (onsetCursor + 1 < onsets.length && onsets[onsetCursor + 1].time <= t) onsetCursor++;
    const before = onsets[onsetCursor];
    const after = onsets[onsetCursor + 1];
    if (!before) return after || { time: t, strength: 0 };
    if (!after) return before;
    return Math.abs(before.time - t) <= Math.abs(after.time - t) ? before : after;
  };
  const candidates = [];
  const subdivisions = profile.subdivisions;
  for (let beat = 0, t = 0; t < duration; beat++, t = beat * period) {
    for (const div of subdivisions) {
      const candidateTime = t + period / div * (div === 1 ? 0 : 0.5);
      if (candidateTime >= duration) continue;
      const onset = onsetAt(candidateTime);
      const distance = Math.abs(onset.time - candidateTime);
      const musicalAccent = onset.strength > 0 && distance < .12;
      const rhythmicChance = ((beat * 17 + div * 31) % 100) / 100;
      const choose = div === 1 ? rhythmicChance < profile.density : musicalAccent && rhythmicChance < profile.density * .75;
      if (choose) candidates.push({ time: Number(candidateTime.toFixed(3)), strength: onset.strength, beat, subdivision: div });
    }
  }
  const chart = [];
  let lastTime = -Infinity, lastType = '';
  const maxCount = Math.ceil(duration / 10 * profile.maxPer10);
  for (const c of candidates) {
    if (chart.length >= maxCount || c.time - lastTime < profile.minGap) continue;
    // Mostly punches; blocks are telegraphed and never require a simultaneous hand conflict.
    const type = (c.beat % 4 === 3 && c.strength > 0) ? 'block' : 'punch';
    const hand = type === 'block' ? (chart.length % 2 ? 'left' : 'right') : (chart.length % 2 ? 'right' : 'left');
    chart.push({ time: c.time, type, hand, cueTime: Number(Math.max(0, c.time - (type === 'block' ? .72 : .22)).toFixed(3)), weight: c.strength });
    lastTime = c.time;
    lastType = type;
  }
  return chart;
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
