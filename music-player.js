import { analyzeAudioBuffer, generateChart, evaluateChart } from './music-engine.js';

const GENRES = {
  edm:       { bpm: 126, root: 45, scale: [0,2,4,5,7,9,11], mode: 'major', kick: 'four', snare: 'backbeat', hat: 'bright', bass: 'pulse', mood: 'bright', lead: 'supersaw', pad: 'lush', kit: 'edm' },
  dubstep:   { bpm: 140, root: 38, scale: [0,2,3,5,7,8,10], mode: 'minor', kick: 'half', snare: 'half', hat: 'sparse', bass: 'wobble', mood: 'dark', lead: 'growl', pad: 'dark', kit: 'dubstep' },
  metal:     { bpm: 148, root: 40, scale: [0,2,3,5,7,8,10], mode: 'minor', kick: 'metal', snare: 'backbeat', hat: 'metal', bass: 'riff', mood: 'aggressive', lead: 'guitar', pad: 'none', kit: 'metal' },
  rock:      { bpm: 118, root: 43, scale: [0,2,4,5,7,9,11], mode: 'major', kick: 'rock', snare: 'backbeat', hat: 'rock', bass: 'riff', mood: 'warm', lead: 'guitar', pad: 'warm', kit: 'rock' },
  dnb:       { bpm: 174, root: 38, scale: [0,2,3,5,7,8,10], mode: 'minor', kick: 'break', snare: 'break', hat: 'fast', bass: 'rolling', mood: 'fast', lead: 'liquid', pad: 'airy', kit: 'dnb' },
  techno:    { bpm: 128, root: 41, scale: [0,2,3,5,7,9,10], mode: 'dorian', kick: 'four', snare: 'clap', hat: 'techno', bass: 'pulse', mood: 'hypnotic', lead: 'pluck', pad: 'analog', kit: 'techno' },
  hiphop:    { bpm: 92, root: 40, scale: [0,2,3,5,7,8,10], mode: 'minor', kick: 'hiphop', snare: 'backbeat', hat: 'swing', bass: 'hiphop', mood: 'laidback', lead: 'keys', pad: 'rhodes', kit: 'hiphop' },
  phonk:     { bpm: 132, root: 38, scale: [0,2,3,5,7,8,10], mode: 'minor', kick: 'phonk', snare: 'backbeat', hat: 'swing', bass: 'phonk', mood: 'dark', lead: 'cowbell', pad: 'none', kit: 'phonk' },
  synthwave: { bpm: 108, root: 45, scale: [0,2,4,5,7,9,11], mode: 'major', kick: 'four', snare: 'backbeat', hat: 'retro', bass: 'pulse', mood: 'retro', lead: 'retro', pad: 'retro', kit: 'synthwave' }
};

const MAJOR_PROGRESSIONS = [[0,4,5,3],[0,3,4,4],[0,5,3,4],[0,4,3,5]];
const MINOR_PROGRESSIONS = [[0,5,2,6],[0,6,5,6],[0,3,6,5],[0,5,6,2]];
const DORIAN_PROGRESSIONS = [[0,3,4,0],[0,4,3,4],[0,3,6,4]];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const midi = n => 440 * Math.pow(2, (n - 69) / 12);

export class RhythmMusicPlayer {
  constructor(context, destination) {
    this.ctx = context;
    this.destination = destination;
    this.timer = null;
    this.source = null;
    this.mode = 'generated';
    this.step = 0;
    this.bpm = 120;
    this.profile = GENRES.edm;
    this.chart = [];
    this.analysis = null;
    this.intensity = .65;
    this.noiseBuffer = null;
    this.distortion = null;
  }

  async prepareUpload(file) {
    if (!file) throw new Error('Escolha um arquivo de áudio.');
    const allowed = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;
    if (!allowed.test(file.name) && !file.type.startsWith('audio/')) throw new Error('Formato não reconhecido. Use MP3, WAV, OGG, M4A ou FLAC.');
    const bytes = await file.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(bytes.slice(0));
    this.analysis = analyzeAudioBuffer(buffer);
    this.chart = generateChart(this.analysis, 'normal', { duration: buffer.duration, fallbackBpm: 110 });
    this.uploadBuffer = buffer;
    this.bpm = this.analysis.bpm || 110;
    return { bpm: this.bpm, confidence: this.analysis.confidence, duration: buffer.duration, chart: this.chart, quality: evaluateChart(this.chart, buffer.duration) };
  }

  startUpload() {
    if (!this.uploadBuffer) throw new Error('Carregue e analise uma música primeiro.');
    this.stop();
    this.mode = 'upload';
    this.source = this.ctx.createBufferSource();
    this.source.buffer = this.uploadBuffer;
    this.source.connect(this.destination);
    this.source.onended = () => { this.source = null; };
    this.source.start();
    this.startedAt = this.ctx.currentTime;
    return { bpm: this.bpm, chart: this.chart, duration: this.uploadBuffer.duration };
  }

  startGenerated({ genre = 'edm', bpm, intensity = 65, duration = 90 } = {}) {
    this.stop();
    this.mode = 'generated';
    this.profile = GENRES[genre] || GENRES.edm;
    this.bpm = clamp(Number(bpm) || this.profile.bpm, 75, 180);
    this.intensity = clamp(Number(intensity), 15, 100) / 100;
    this.duration = clamp(Number(duration) || 90, 30, 240);
    this.chart = this.createGeneratedChart(this.duration);
    this.step = 0;
    this.nextTime = this.ctx.currentTime + .12;
    this.startedAt = this.nextTime;
    this.bar = 0;
    this.noiseBuffer = this.makeNoiseBuffer();
    this.distortion = this.makeDistortionCurve();
    this.timer = setInterval(() => {
      try { this.schedule(); }
      catch (error) { console.error('RHYTHM-PUNCH audio scheduler error:', error); this.stop(); }
    }, 25);
    return { bpm: this.bpm, genre, duration: this.duration, chart: this.chart };
  }

  createGeneratedChart(duration) {
    const beat = 60 / this.bpm, sixteenth = beat / 4, p = this.profile;
    const candidates = [];
    const steps = Math.ceil(duration / sixteenth);
    for (let step = 0; step < steps; step++) {
      const s = step % 16, beatNo = Math.floor(s / 4), sub = s % 4;
      const bar = Math.floor(step / 16);
      let kick = false, snare = false;
      if (p.kick === 'four') kick = sub === 0;
      if (p.kick === 'half') kick = sub === 0 && (beatNo === 0 || beatNo === 2);
      if (p.kick === 'metal' || p.kick === 'rock') kick = sub === 0 && (beatNo === 0 || beatNo === 2 || (beatNo === 3 && bar % 2));
      if (p.kick === 'break') kick = (sub === 0 && (beatNo === 0 || beatNo === 2)) || (s === 10 && bar % 2 === 0);
      if (p.kick === 'hiphop') kick = sub === 0 && (beatNo === 0 || (beatNo === 2 && bar % 2 === 0) || (beatNo === 3 && bar % 4 === 3));
      if (p.kick === 'phonk') kick = (sub === 0 && (beatNo === 0 || beatNo === 2)) || s === 11;
      if (p.snare === 'backbeat' || p.snare === 'clap') snare = sub === 0 && (beatNo === 1 || beatNo === 3);
      if (p.snare === 'half') snare = sub === 0 && beatNo === 2;
      if (p.snare === 'break') snare = (sub === 0 && (beatNo === 1 || beatNo === 3)) || s === 7;
      if (kick || snare) {
        // Gameplay follows the drum part: low kick = punch, high snare = block.
        // When both land on the same instant, prioritize the snare so the player
        // receives one clear, playable instruction instead of two simultaneous inputs.
        const type = snare ? 'block' : 'punch';
        candidates.push({
          step, time: Number((step * sixteenth).toFixed(3)), type,
          instrument: snare ? 'snare' : 'kick',
          weight: snare ? .75 : 1
        });
      }
    }

    // Build varied three-hit motifs across each four-bar phrase; every event is still a real kick/snare.
    const phraseSteps = 16 * 4;
    const motifs = [[0, 1], [0, 4], [1, 2], [0, 5, 6]];
    const chart = [];
    const phraseCount = Math.ceil(steps / phraseSteps);
    for (let phrase = 0; phrase < phraseCount; phrase++) {
      const start = phrase * phraseSteps;
      const phraseNotes = candidates.filter(note => note.step >= start && note.step < start + phraseSteps);
      const motif = motifs[phrase % motifs.length];
      for (const slot of motif) {
        if (!phraseNotes.length) continue;
        const note = phraseNotes[Math.min(phraseNotes.length - 1, Math.floor(slot * phraseNotes.length / 7))];
        if (chart.length && note.time - chart[chart.length - 1].time < .16) continue;
        chart.push({ time: note.time, type: note.type, hand: chart.length % 2 ? 'right' : 'left',
          cueTime: Number(Math.max(0, note.time - (note.type === 'block' ? 1.65 : 1.35)).toFixed(3)),
          weight: note.weight });
      }
    }
    return chart.sort((a, b) => a.time - b.time);
  }
  makeNoiseBuffer() {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * .72 + white * .28;
      data[i] = last;
    }
    return buffer;
  }

  makeDistortionCurve() {
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) {
      const x = i * 2 / (curve.length - 1) - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    return curve;
  }

  envelope(node, time, peak, duration, attack = .008) {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0002, peak), time + attack);
    gain.gain.setValueAtTime(Math.max(.0002, peak) * .72, time + Math.max(attack + .01, duration * .65));
    gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    node.connect(gain);
    gain.connect(this.destination);
    return gain;
  }

  tone(freq, time, duration, wave = 'sine', gain = .08, endFreq = null, options = {}) {
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(20, freq), time);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), time + duration);
    if (options.detune) osc.detune.setValueAtTime(options.detune, time);
    let node = osc;
    if (options.filter) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = options.filter;
      filter.frequency.setValueAtTime(options.cutoff || 1200, time);
      if (options.q) filter.Q.setValueAtTime(options.q, time);
      if (options.sweep) filter.frequency.exponentialRampToValueAtTime(options.sweep, time + duration);
      osc.connect(filter);
      node = filter;
    }
    if (options.drive) {
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this.distortion || this.makeDistortionCurve();
      shaper.oversample = '2x';
      node.connect(shaper);
      node = shaper;
    }
    if (options.pan) { const panner = this.ctx.createStereoPanner(); panner.pan.setValueAtTime(options.pan, time); node.connect(panner); node = panner; }
    this.envelope(node, time, gain, duration, options.attack || .008);
    osc.start(time);
    osc.stop(time + duration + .035);
  }

  noise(time, duration, gain, highpass = 5000, pan = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer || this.makeNoiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpass;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    src.connect(filter);
    filter.connect(panner);
    this.envelope(panner, time, gain, duration, .002);
    src.start(time);
    src.stop(time + duration);
  }

  kick(time, strength = 1, style = 'edm') {
    const punch = style === 'metal' ? 175 : style === 'phonk' ? 125 : style === 'dnb' ? 155 : 145;
    const tail = style === 'hiphop' ? .3 : style === 'techno' ? .26 : .22;
    this.tone(punch, time, tail, 'sine', .23 * strength, style === 'phonk' ? 38 : 43, { attack: .002 });
    this.tone(style === 'metal' ? 68 : 52, time, .11, 'triangle', .09 * strength, 29, { attack: .001 });
    if (style === 'rock' || style === 'metal') this.noise(time, .018, .025 * strength, 1800, 0);
  }

  snare(time, strength = 1, style = 'backbeat') {
    const body = style === 'metal' ? 210 : style === 'hiphop' ? 165 : style === 'dnb' ? 185 : 190;
    this.noise(time, style === 'dnb' ? .14 : .19, .085 * strength, style === 'metal' ? 950 : 650, -.08);
    this.tone(body, time, .13, 'triangle', .07 * strength, style === 'hiphop' ? 92 : 105);
    this.tone(style === 'metal' ? 1750 : 1250, time, .035, 'sine', .018 * strength);
    if (style === 'hiphop') this.tone(330, time, .055, 'sine', .025 * strength, 220);
  }

  clap(time, strength = 1) {
    for (const offset of [0, .012, .026]) this.noise(time + offset, .075, .035 * strength, 1200, .12);
  }

  hat(time, strength = 1, open = false, pan = 0) {
    this.noise(time, open ? .18 : .045, (open ? .035 : .018) * strength, 7200, pan);
  }

  bass(note, time, duration, style) {
    const f = midi(note);
    if (style === 'wobble') {
      this.tone(f, time, duration, 'triangle', .055, f * .995, { filter: 'lowpass', cutoff: 150, sweep: 520 });
      this.tone(f / 2, time, duration * .8, 'sine', .055, f / 2);
    } else if (style === 'riff' || style === 'phonk') {
      this.tone(f, time, duration, 'triangle', .045, f * .995, { filter: 'lowpass', cutoff: 300, sweep: 720 });
      this.tone(f / 2, time, duration * .85, 'sine', .04);
    } else {
      this.tone(f, time, duration, 'sawtooth', .055, null, { filter: 'lowpass', cutoff: 260, sweep: 680 });
      this.tone(f / 2, time, duration * .9, 'sine', .065);
    }
  }

  chord(time, root, quality, duration, energy) {
    const intervals = quality === 'minor' ? [0,3,7] : [0,4,7];
    const kind = this.profile.pad;
    if (kind === 'none') return;
    const padGain = .008 + energy * .007;
    for (const interval of intervals) {
      const f = midi(root + 12 + interval);
      if (kind === 'rhodes') {
        for (const [ratio, level] of [[1,.55],[2,.2],[3,.08]]) this.tone(f * ratio, time, duration * .72, 'sine', padGain * level, null, { attack: .22 });
      } else {
        const wave = kind === 'analog' || kind === 'retro' ? 'sawtooth' : 'triangle';
        const cutoff = kind === 'airy' ? 2200 : kind === 'dark' ? 480 : kind === 'retro' ? 1500 : 1050;
        this.tone(f, time, duration, wave, padGain * .28, null, { filter: 'lowpass', cutoff, sweep: cutoff * 1.35, detune: -7, attack: .24 });
        this.tone(f * 1.003, time, duration, wave, padGain * .25, null, { filter: 'lowpass', cutoff, detune: 8, attack: .28, pan: .18 });
        this.tone(f, time, duration, 'sine', padGain * .25, null, { attack: .2, pan: -.18 });
      }
    }
  }

  playLead(note, time, duration, kind, gain) {
    const f = midi(note);
    const voice = (wave, level, detune = 0, cutoff = 2600) =>
      this.tone(f, time, duration, wave, level, null, { filter: 'lowpass', cutoff, sweep: Math.max(700, cutoff * .58), attack: .012, detune });
    if (kind === 'supersaw' || kind === 'retro') {
      voice('sawtooth', gain * .42, -9, 3200);
      voice('sawtooth', gain * .42, 9, 2900);
      this.tone(f * 2, time, duration * .72, 'triangle', gain * .12, null, { filter: 'lowpass', cutoff: 4200, detune: 3 });
    } else if (kind === 'guitar') {
      voice('sawtooth', gain * .48, -4, 2100);
      voice('square', gain * .16, 5, 1500);
      this.tone(f * 2.01, time, duration * .48, 'triangle', gain * .12, null, { filter: 'lowpass', cutoff: 3400, attack: .003 });
    } else if (kind === 'growl') {
      this.tone(f, time, duration, 'sawtooth', gain * .5, null, { filter: 'lowpass', cutoff: 520, sweep: 1800, q: 8, drive: true });
      this.tone(f * 1.5, time, duration * .72, 'triangle', gain * .18, null, { filter: 'lowpass', cutoff: 1100, sweep: 2400 });
    } else if (kind === 'liquid') {
      voice('sine', gain * .7, -3, 4200);
      this.tone(f * 2, time, duration * .8, 'sine', gain * .2, null, { filter: 'lowpass', cutoff: 5200, pan: .18 });
    } else if (kind === 'pluck') {
      voice('triangle', gain * .58, 0, 2400);
      this.tone(f * 2.76, time, duration * .22, 'sine', gain * .24, f * 2.1, { attack: .002 });
      this.tone(f * 4.1, time, duration * .12, 'sine', gain * .08, f * 3.1, { attack: .002 });
    } else if (kind === 'keys') {
      for (const [ratio, level] of [[1,.55],[2,.22],[3,.09],[4.2,.035]]) this.tone(f * ratio, time, duration * (ratio === 1 ? 1 : .58), 'sine', gain * level, f * ratio * .995, { attack: .003 });
    } else if (kind === 'cowbell') {
      this.tone(f * 2.01, time, duration * .7, 'square', gain * .22, f * 1.98, { filter: 'bandpass', cutoff: 1250, q: 3, attack: .002 });
      this.tone(f * 3.97, time, duration * .48, 'square', gain * .14, f * 3.9, { filter: 'bandpass', cutoff: 2100, q: 4, attack: .002 });
      this.tone(f, time, duration * .6, 'triangle', gain * .25, null, { filter: 'lowpass', cutoff: 1800, attack: .002 });
    } else {
      voice('triangle', gain * .7, 0, 3000);
    }
  }

  schedule() {
    if (this.ctx.state !== 'running') return;
    const beat = 60 / this.bpm;
    const sixteenth = beat / 4;
    while (this.nextTime < this.ctx.currentTime + .16) {
      const s = this.step % 16;
      const bar = Math.floor(this.step / 16);
      const beatNo = Math.floor(s / 4);
      const sub = s % 4;
      const t = this.nextTime;
      const p = this.profile;
      const energy = this.intensity;
      const arrangement = bar % 8;
      const build = arrangement === 6 || arrangement === 7;
      const drop = arrangement === 0 || arrangement === 4;
      const progressionSet = p.mode === 'minor' ? MINOR_PROGRESSIONS : p.mode === 'dorian' ? DORIAN_PROGRESSIONS : MAJOR_PROGRESSIONS;
      const chordDegree = progressionSet[Math.floor(bar / 4) % progressionSet.length][bar % 4];
      const chordRoot = p.root + p.scale[chordDegree % 7];
      const minorDegrees = p.mode === 'major' ? [1,2,5] : p.mode === 'dorian' ? [0,4] : [0,3,4];
      const chordQuality = minorDegrees.includes(chordDegree) ? 'minor' : 'major';
      const root = chordRoot + (p.mood === 'aggressive' ? -12 : 0);

      // A stable four-bar progression anchors the bass and melody to the same key.
      if (s === 0) this.chord(t, chordRoot, chordQuality, beat * 3.8, energy);

      // Genre-specific kick patterns.
      let kick = false;
      if (p.kick === 'four') kick = sub === 0;
      if (p.kick === 'half') kick = sub === 0 && (beatNo === 0 || beatNo === 2);
      if (p.kick === 'metal') kick = sub === 0 && (beatNo === 0 || beatNo === 2 || (beatNo === 3 && bar % 2));
      if (p.kick === 'rock') kick = sub === 0 && (beatNo === 0 || beatNo === 2 || (beatNo === 3 && bar % 2));
      if (p.kick === 'break') kick = sub === 0 && (beatNo === 0 || beatNo === 2) || (s === 10 && bar % 2 === 0);
      if (p.kick === 'hiphop') kick = sub === 0 && (beatNo === 0 || (beatNo === 2 && bar % 2 === 0) || (beatNo === 3 && bar % 4 === 3));
      if (p.kick === 'phonk') kick = sub === 0 && (beatNo === 0 || beatNo === 2) || s === 11;
      if (kick) this.kick(t, drop ? 1 : .78, p.kit);

      // Snare/clap backbeats and characteristic break patterns.
      let snare = false;
      if (p.snare === 'backbeat' || p.snare === 'clap') snare = sub === 0 && (beatNo === 1 || beatNo === 3);
      if (p.snare === 'half') snare = sub === 0 && beatNo === 2;
      if (p.snare === 'break') snare = sub === 0 && (beatNo === 1 || beatNo === 3) || s === 7;
      if (snare) {
        if (p.snare === 'clap') this.clap(t, .9);
        else this.snare(t, build ? 1.15 : .9, p.kit);
      }

      // Hats establish each genre's subdivision and create small fills at bar ends.
      if (p.hat === 'sparse' && sub === 0 && beatNo % 2 === 1) this.hat(t, .7);
      else if (p.hat === 'fast' && sub % 2 === 0) this.hat(t, sub === 0 ? .9 : .55, s === 14, sub === 0 ? -.25 : .25);
      else if (p.hat === 'metal' && sub % 2 === 0) this.hat(t, .9, s === 14, sub === 0 ? -.18 : .18);
      else if (p.hat === 'techno' && sub % 2 === 0) this.hat(t, sub === 0 ? .75 : .45, s === 14);
      else if (p.hat === 'swing' && (sub === 0 || sub === 2 || (sub === 3 && beatNo % 2))) this.hat(t, sub === 0 ? .85 : .55, false, sub === 2 ? .2 : -.2);
      else if (p.hat === 'retro' && sub % 2 === 0) this.hat(t, .6, s === 14);
      else if (p.hat === 'rock' && sub % 2 === 0) this.hat(t, .65, s === 14);
      else if (p.hat === 'bright' && sub % 2 === 0) this.hat(t, .72, s === 14, sub === 0 ? -.2 : .2);

      // Bass grooves lock to the kick, with syncopation depending on the style.
      const bassHit = sub === 0 && (beatNo === 0 || beatNo === 2) ||
        (p.bass === 'rolling' && (s === 6 || s === 14)) ||
        (p.bass === 'wobble' && (s === 6 || s === 14)) ||
        ((p.bass === 'hiphop' || p.bass === 'phonk') && (s === 7 || s === 15)) ||
        (p.bass === 'riff' && (s === 10 || s === 14));
      if (bassHit && (!build || Math.random() > .18)) {
        const scaleStep = chordDegree;
        const octave = p.bass === 'wobble' ? 0 : -12;
        const note = chordRoot + octave + (s === 14 ? 12 : 0);
        this.bass(note, t, p.bass === 'wobble' ? beat * .42 : beat * .7, p.bass);
      }

      // A short melodic motif, varied by bar and genre, sits above the drums.
      const melodyPhrases = [[0,2,4,2],[4,2,1,2],[0,2,3,4],[2,4,2,0]];
      const melodySlot = sub === 2 && (beatNo === 0 || beatNo === 1 || beatNo === 3);
      if (melodySlot && energy > .18) {
        const phrase = melodyPhrases[Math.floor(bar / 2) % melodyPhrases.length];
        const phraseStep = phrase[beatNo];
        const chordTone = [0,2,4][phraseStep % 3];
        const scaleDegree = (chordDegree + chordTone) % 7;
        const octave = p.mode === 'major' && bar % 4 === 3 ? 24 : 12;
        const note = p.root + p.scale[scaleDegree] + octave;
        const melodicGain = p.mood === 'aggressive' ? .022 : .026 + energy * .018;
        this.playLead(note, t, beat * (p.lead === 'keys' || p.lead === 'cowbell' || p.lead === 'pluck' ? .62 : .48), p.lead, melodicGain);
      }

      // A compact fill at the end of every fourth bar makes transitions audible.
      if (bar % 4 === 3 && s >= 12 && sub === 0 && energy > .3) {
        this.snare(t, .35 + energy * .25, p.kit);
      }
      this.step++;
      this.nextTime += sixteenth;
    }
  }

  getPlaybackTime() {
    return this.startedAt != null ? Math.max(0, this.ctx.currentTime - this.startedAt) : 0;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.source) {
      try { this.source.stop(); } catch {}
      this.source.disconnect();
      this.source = null;
    }
  }
}
