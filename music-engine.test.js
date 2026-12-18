import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeEnvelope, generateChart, evaluateChart } from './music-engine.js';
import { RhythmMusicPlayer } from './music-player.js';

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


test('stress: long synthetic track remains playable at every difficulty', () => {
  const duration = 180, bpm = 174, period = 60 / bpm, onsets = [];
  for (let time = 0, i = 0; time < duration; time += period, i++) {
    onsets.push({ time: Number(time.toFixed(4)), strength: i % 4 === 0 ? 1 : .35 });
  }
  for (const level of ['beginner', 'easy', 'normal', 'hard', 'expert']) {
    const chart = generateChart({ bpm, duration, onsets }, level);
    const report = evaluateChart(chart, duration);
    assert.ok(chart.length > 0, level + ' generated no events');
    assert.equal(report.impossibleIntervals, 0, level + ' has impossible intervals');
    assert.ok(report.densityPer10 <= 4.5, level + ' exceeds density cap');
    assert.ok(chart.every((event, i) => event.time >= 0 && event.time < duration &&
      event.cueTime <= event.time && (i === 0 || event.time > chart[i - 1].time)),
      level + ' has invalid ordering or cue timing');
  }
});

test('stress: BPM and duration extremes remain safe', () => {
  for (const bpm of [60, 75, 110, 180, 200]) {
    for (const duration of [1, 10, 60, 300]) {
      const chart = generateChart({ bpm, duration, onsets: [] }, 'expert');
      assert.ok(chart.every(event => Number.isFinite(event.time) && event.time < duration));
      assert.equal(evaluateChart(chart, duration).impossibleIntervals, 0);
    }
  }
});

test('stress: long envelope analysis avoids unsafe spread operations', () => {
  const dt = .01, env = Array(36000).fill(.015);
  for (let time = .2; time < 360; time += .5) {
    const i = Math.round(time / dt); env[i] = .9; env[i + 1] = .2;
  }
  const result = analyzeEnvelope(env, dt);
  assert.ok(result.bpm > 0);
  assert.ok(result.beatTimes.length > 100);
});


test('chart events must match detected percussive onsets, never invented grid beats', () => {
  const onsets = [0.11, 0.62, 1.14, 1.66, 2.19, 2.71].map((time, i) => ({ time, strength: 1 - i * .04 }));
  const chart = generateChart({ bpm: 120, duration: 3, onsets }, 'expert');
  assert.ok(chart.length > 0);
  for (const event of chart) {
    assert.ok(onsets.some(onset => Math.abs(onset.time - event.time) <= .001),
      'event must be placed on an actual detected transient');
  }
});

test('chart remains empty when there are no detected percussion transients', () => {
  const chart = generateChart({ bpm: 120, duration: 20, onsets: [] }, 'normal');
  assert.equal(chart.length, 0);
});


test('generated chart distributes percussion events across the whole finite stage', () => {
  const player = new RhythmMusicPlayer({}, {});
  player.bpm = 120;
  player.profile = { kick: 'four', snare: 'backbeat' };
  const chart = player.createGeneratedChart(90);
  assert.equal(chart.length, 180, 'every audible drum beat should become one action; simultaneous kick+snare resolves to snare block');
  assert.ok(chart.some(event => event.time < 10));
  assert.ok(chart.some(event => event.time > 75));
  assert.ok(chart.every(event => event.time < 90 && (event.type === 'punch' || event.type === 'block')));
  for (let start = 0; start < 90; start += 1) {
    const inWindow = chart.filter(event => event.time >= start && event.time < start + 10);
    assert.ok(inWindow.length <= 32, 'kick/snare chart should not exceed its expected percussion density');
  }
});


test('generated chart preserves every kick and snare in the drum pattern', () => {
  const player = new RhythmMusicPlayer({}, {});
  player.bpm = 120;
  player.profile = { kick: 'four', snare: 'backbeat' };
  const chart = player.createGeneratedChart(90);
  assert.ok(chart.length > 0);
  assert.ok(chart.length > 100, 'generated chart should preserve the full kick/snare pattern');
  const gaps = chart.slice(1).map((event, i) => event.time - chart[i].time);
  assert.ok(gaps.some(gap => gap < .65), 'expected at least one short combo');
  assert.ok(gaps.some(gap => gap >= .5), 'expected spacing between kick/snare actions');
  assert.ok(chart.every(event => event.type === 'punch' || event.type === 'block'));
  assert.ok(chart.every(event => (event.instrument === 'kick' && event.type === 'punch') || (event.instrument === 'snare' && event.type === 'block')));
});


test('generated percussion cues approach from a distance with reaction time', () => {
  const player = new RhythmMusicPlayer({}, {});
  player.bpm = 120;
  player.profile = { kick: 'four', snare: 'backbeat' };
  const chart = player.createGeneratedChart(90);
  const punches = chart.filter(event => event.type === 'punch');
  const blocks = chart.filter(event => event.type === 'block');
  assert.ok(punches.length && blocks.length, 'chart should include both punches and snare blocks');
  assert.ok(punches.filter(event => event.time >= 1.35).every(event => Math.abs(event.time - event.cueTime - 1.35) < .002));
  assert.ok(blocks.filter(event => event.time >= 1.65).every(event => Math.abs(event.time - event.cueTime - 1.65) < .002));
});

test('personal music chart gives snare blocks and kick punches longer approach cues', () => {
  const onsets = Array.from({length:24},(_,i)=>({time:i*.5+.1,strength:1}));
  const chart = generateChart({bpm:120,duration:20,onsets},'expert');
  assert.ok(chart.every(event => event.cueTime <= event.time));
  assert.ok(chart.filter(event => event.time >= 1.35).every(event => event.time - event.cueTime >= 1.34));
});


test('uploaded-track low and high transients map to kick punches and snare blocks', () => {
  const onsets = [
    { time: .2, strength: 1, instrument: 'kick' },
    { time: .7, strength: .9, instrument: 'snare' },
    { time: 1.2, strength: .8, instrument: 'kick' },
    { time: 1.7, strength: .85, instrument: 'snare' }
  ];
  const chart = generateChart({ bpm: 120, duration: 3, onsets }, 'expert');
  assert.equal(chart.length, 4);
  assert.deepEqual(chart.map(event => event.type), ['punch', 'block', 'punch', 'block']);
  assert.deepEqual(chart.map(event => event.instrument), ['kick', 'snare', 'kick', 'snare']);
});
