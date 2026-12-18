import { analyzeAudioBuffer, generateChart, evaluateChart } from './music-engine.js';

const GENRES = {
  edm: { bpm: 126, root: 45, scale: [0,2,4,7,9], kick: 1, snare: 3, hat: 2, mood: 'bright' },
  dubstep: { bpm: 140, root: 38, scale: [0,3,5,7,10], kick: 1, snare: 2, hat: 2, mood: 'dark' },
  metal: { bpm: 148, root: 40, scale: [0,3,5,7,10], kick: 1, snare: 3, hat: 1, mood: 'aggressive' },
  rock: { bpm: 118, root: 43, scale: [0,2,4,7,9], kick: 1, snare: 3, hat: 2, mood: 'warm' },
  dnb: { bpm: 174, root: 38, scale: [0,3,5,7,10], kick: 1, snare: 2, hat: 2, mood: 'fast' },
  techno: { bpm: 128, root: 41, scale: [0,2,3,7,9], kick: 1, snare: 3, hat: 2, mood: 'hypnotic' },
  hiphop: { bpm: 92, root: 40, scale: [0,3,5,7,10], kick: 1, snare: 3, hat: 2, mood: 'laidback' },
  phonk: { bpm: 132, root: 38, scale: [0,3,5,7,10], kick: 1, snare: 3, hat: 2, mood: 'dark' },
  synthwave: { bpm: 108, root: 45, scale: [0,2,4,7,9], kick: 1, snare: 3, hat: 2, mood: 'retro' }
};

export class RhythmMusicPlayer {
  constructor(context, destination) {
    this.ctx = context;
    this.destination = destination;
    this.timer = null;
    this.source = null;
    this.mode = 'generated';
    this.nextStep = 0;
    this.nextTime = 0;
    this.step = 0;
    this.bpm = 120;
    this.profile = GENRES.edm;
    this.chart = [];
    this.analysis = null;
  }
  async prepareUpload(file) {
    if (!file) throw new Error('Escolha um arquivo de áudio.');
    const allowed = /\\.(mp3|wav|ogg|m4a|aac|flac)$/i;
    if (!allowed.test(file.name) && !file.type.startsWith('audio/')) throw new Error('Formato não reconhecido. Use MP3, WAV, OGG, M4A ou FLAC.');
    const bytes = await file.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(bytes.slice(0));
    this.analysis = analyzeAudioBuffer(buffer);
    const analysis = this.analysis;
    this.chart = generateChart(analysis, 'normal', { duration: buffer.duration, fallbackBpm: 110 });
    this.uploadBuffer = buffer;
    this.bpm = analysis.bpm || 110;
    return { bpm: this.bpm, confidence: analysis.confidence, duration: buffer.duration, chart: this.chart, quality: evaluateChart(this.chart, buffer.duration) };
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
  startGenerated({ genre = 'edm', bpm, intensity = 65 } = {}) {
    this.stop();
    this.mode = 'generated';
    this.profile = GENRES[genre] || GENRES.edm;
    this.bpm = Math.max(75, Math.min(180, Number(bpm) || this.profile.bpm));
    this.intensity = Math.max(0, Math.min(100, intensity)) / 100;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + .08;
    this.timer = setInterval(() => this.schedule(), 25);
    return { bpm: this.bpm, genre };
  }
  envelope(node, time, peak, duration) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(.0002, peak), time + .008);
    g.gain.exponentialRampToValueAtTime(.0001, time + duration);
    node.connect(g); g.connect(this.destination);
    return g;
  }
  tone(freq, time, duration, wave = 'sine', gain = .08, endFreq = null) {
    const o = this.ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(freq, time);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, time + duration);
    this.envelope(o, time, gain, duration);
    o.start(time); o.stop(time + duration + .02);
  }
  noise(time, duration, gain, highpass = 5000) {
    const size = Math.ceil(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'highpass'; filter.frequency.value = highpass;
    src.connect(filter); this.envelope(filter, time, gain, duration); src.start(time); src.stop(time + duration);
  }
  getPlaybackTime() { return this.mode === 'upload' && this.startedAt != null ? this.ctx.currentTime - this.startedAt : 0; }
  schedule() {
    if (this.ctx.state !== 'running') return;
    const beat = 60 / this.bpm;
    while (this.nextTime < this.ctx.currentTime + .14) {
      const s = this.step % 16, t = this.nextTime, p = this.profile, energy = this.intensity;
      const bar = Math.floor(this.step / 16);
      if (s % 4 === 0) {
        this.tone(105, t, .19, 'sine', .22 + energy * .12, 39);
        this.tone(48, t, .12, 'triangle', .12 + energy * .08, 32);
      }
      if (s === 4 || s === 12) {
        this.noise(t, .16, .075 + energy * .045, 900);
        this.tone(p.mood === 'aggressive' ? 185 : 205, t, .11, 'triangle', .07);
      }
      if (s % 2 === 0) this.noise(t, .035, .012 + energy * .025, 7000);
      if (s % 4 === 2 && energy > .45) this.noise(t, .045, .012, 4500);
      // A restrained evolving bassline and a pentatonic lead keep the generated loop musical.
      if (s % 4 === 0) {
        const note = p.root + p.scale[(Math.floor(s / 4) + bar) % p.scale.length];
        this.tone(440 * Math.pow(2, (note - 69) / 12), t, beat * 1.65, 'sawtooth', .035 + energy * .035);
      }
      if ((s === 2 || s === 10) && energy > .22) {
        const idx = (Math.floor(s / 2) + bar * 2) % p.scale.length;
        const octave = bar % 4 === 3 ? 12 : 0;
        const note = p.root + 24 + p.scale[idx] + octave;
        this.tone(440 * Math.pow(2, (note - 69) / 12), t, .22, 'triangle', .018 + energy * .035);
      }
      if (bar % 4 === 3 && s === 15 && energy > .4) this.noise(t, .12, .035, 1800);
      this.step++;
      this.nextTime += beat / 4;
    }
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.source) { try { this.source.stop(); } catch {} this.source.disconnect(); this.source = null; }
  }
}
