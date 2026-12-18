import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeEnvelope, generateChart, evaluateChart } from './music-engine.js';

test('detects a stable pulse from synthetic beat transients', () => {
  const dt = .01, env = Array(3000).fill(.02);
  for (let t = .2; t < 30; t += .5) {
    const i = Math.round(t / dt);
    env[i] = .95; env[i + 1] = .25;
  }
  const result = analyzeEnvelope(env, dt);
  assert.ok(Math.abs(result.bpm - 120) < 3, `expected ~120 BPM, got ${result.bpm}`);
  assert.ok(result.onsets.length >= 40);
});

test('charts respect human minimum interval at every difficulty', () => {
  const analysis = { bpm: 150, duration: 90, onsets: [] };
  for (const level of ['beginner', 'easy', 'normal', 'hard', 'expert']) {
    const chart = generateChart(analysis, level);
    const report = evaluateChart(chart, analysis.duration);
    assert.equal(report.impossibleIntervals, 0, level);
    assert.ok(chart.every(n => n.time >= 0 && n.time < analysis.duration));
  }
});

test('block warnings happen before the block and chart is not overloaded', () => {
  const chart = generateChart({ bpm: 120, duration: 60, onsets: [] }, 'normal');
  assert.ok(chart.every(n => n.cueTime <= n.time));
  assert.ok(evaluateChart(chart, 60).densityPer10 <= 4.5);
});

test('empty analysis returns safe defaults', () => {
  const result = analyzeEnvelope([], .01);
  assert.equal(result.bpm, 0);
  assert.deepEqual(result.beatTimes, []);
});
