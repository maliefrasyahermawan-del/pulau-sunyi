// Common-tone Am - F - C - G progression: the default "fantasy adventure" loop.
const CHORDS = [
  [220.0, 261.63, 329.63, 440.0], // Am
  [174.61, 220.0, 261.63, 349.23], // F
  [261.63, 329.63, 392.0, 523.25], // C
  [196.0, 246.94, 293.66, 392.0], // G
];
const CHORD_DURATION = 5.4;

// Same progression, voiced in guitar register (bass note + a couple of
// higher notes) for the fingerpicked lead layer.
const GUITAR_CHORDS = [
  { bass: 110.0, notes: [261.63, 329.63, 440.0] },  // Am
  { bass: 87.31, notes: [220.0, 261.63, 349.23] },  // F
  { bass: 130.81, notes: [329.63, 392.0, 523.25] }, // C
  { bass: 98.0, notes: [246.94, 293.66, 392.0] },   // G
];

/**
 * All sound — SFX and the background score alike — is synthesised with the
 * Web Audio API. No asset downloads, so the whole game stays a few hundred KB.
 */
export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.6;
    this.windGain = null;

    this.musicGain = null;
    this.musicVolume = 0.5;
    this.musicEnabled = true;
    this.padVoices = null;
    this.chordIndex = 0;
    this._musicTimers = [];
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;

    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    this._startWind();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  setMusicVolume(v) {
    this.musicVolume = v;
    if (this.musicGain && this.musicEnabled) {
      this.musicGain.gain.linearRampToValueAtTime(v, this.ctx.currentTime + 0.3);
    }
  }

  setMusicEnabled(on) {
    this.musicEnabled = on;
    if (!this.musicGain) return;
    const target = on ? this.musicVolume : 0;
    this.musicGain.gain.linearRampToValueAtTime(target, this.ctx.currentTime + 0.6);
  }

  /** Ambient fantasy pad + soft arpeggio. Safe to call more than once. */
  startMusic() {
    if (!this.ctx || this.padVoices) return;

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicEnabled ? this.musicVolume : 0;
    this.musicGain.connect(this.master);

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1300;
    filter.Q.value = 0.3;
    filter.connect(this.musicGain);
    this.musicFilter = filter;

    const flfo = this.ctx.createOscillator();
    const flfoGain = this.ctx.createGain();
    flfo.frequency.value = 0.045;
    flfoGain.gain.value = 320;
    flfo.connect(flfoGain).connect(filter.frequency);
    flfo.start();
    this._flfo = flfo;

    // Four sustained voices (one per chord tone, voice 0 doubled an octave
    // down for warmth), glided between chords rather than retriggered — this
    // keeps the node count fixed for the whole session.
    const chord0 = CHORDS[0];
    this.padVoices = chord0.map((freq, i) => {
      const voiceGain = this.ctx.createGain();
      voiceGain.gain.value = 0;
      voiceGain.connect(filter);
      const baseFreq = i === 0 ? freq * 0.5 : freq;
      const oscs = [0, 7].map((cents, j) => {
        const o = this.ctx.createOscillator();
        o.type = j === 0 ? "sine" : "triangle";
        o.frequency.value = baseFreq;
        o.detune.value = cents;
        o.connect(voiceGain);
        o.start();
        return o;
      });
      // Kept low — the guitar is the lead voice now, this is just a soft bed.
      voiceGain.gain.linearRampToValueAtTime(i === 0 ? 0.09 : 0.045, this.ctx.currentTime + 3.5);
      return { oscs, gain: voiceGain };
    });

    this.chordIndex = 0;
    this._scheduleChordChange();
    this._scheduleGuitar();
  }

  stopMusic() {
    this._musicTimers.forEach((id) => clearTimeout(id));
    this._musicTimers = [];
    if (!this.padVoices) return;
    const t = this.ctx.currentTime;
    this.padVoices.forEach(({ oscs, gain }) => {
      gain.gain.linearRampToValueAtTime(0, t + 1);
      oscs.forEach((o) => o.stop(t + 1.1));
    });
    this._flfo?.stop(t + 1.1);
    this.padVoices = null;
  }

  _scheduleChordChange() {
    const advance = () => {
      if (!this.padVoices) return;
      this.chordIndex = (this.chordIndex + 1) % CHORDS.length;
      const chord = CHORDS[this.chordIndex];
      const t = this.ctx.currentTime;
      this.padVoices.forEach((voice, i) => {
        const freq = i === 0 ? chord[i] * 0.5 : chord[i];
        voice.oscs.forEach((o) => o.frequency.linearRampToValueAtTime(freq, t + 2.4));
      });
      this._musicTimers.push(setTimeout(advance, CHORD_DURATION * 1000));
    };
    this._musicTimers.push(setTimeout(advance, CHORD_DURATION * 1000));
  }

  /**
   * A single Karplus-Strong plucked string: excite a feedback delay line
   * tuned to the note's period with a burst of noise, then let a lowpass
   * filter in the loop damp the high harmonics away — the classic cheap
   * "real string" trick, entirely synthesised so nothing gets downloaded.
   */
  _pluckString(freq, duration = 1.8, gain = 0.09, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const period = 1 / freq;

    const burstLen = Math.max(4, Math.floor(ctx.sampleRate * period));
    const buffer = ctx.createBuffer(1, burstLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < burstLen; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / burstLen);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const delay = ctx.createDelay(0.05);
    delay.delayTime.value = period;

    const damping = ctx.createBiquadFilter();
    damping.type = "lowpass";
    damping.frequency.value = 3400;

    const feedback = ctx.createGain();
    feedback.gain.value = 0.988; // just under 1 — energy slowly bleeds away

    const outGain = ctx.createGain();
    outGain.gain.value = gain;

    noise.connect(delay);
    delay.connect(damping);
    damping.connect(feedback);
    feedback.connect(delay);
    damping.connect(outGain);

    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      outGain.connect(p).connect(this.musicGain);
    } else {
      outGain.connect(this.musicGain);
    }

    noise.start(t0);
    noise.stop(t0 + period * 1.2);

    const cleanupMs = duration * 1000 + 80;
    setTimeout(() => {
      try {
        delay.disconnect(); damping.disconnect(); feedback.disconnect(); outGain.disconnect();
      } catch { /* already gone */ }
    }, cleanupMs);
  }

  /** Chill fingerpicked guitar over the same chord progression as the pad. */
  _scheduleGuitar() {
    let step = 0;
    const pick = () => {
      if (!this.padVoices) return;
      const chord = GUITAR_CHORDS[this.chordIndex % GUITAR_CHORDS.length];
      const pattern = [
        chord.bass, chord.notes[0], chord.notes[1], chord.notes[0],
        chord.bass, chord.notes[2], chord.notes[1], chord.notes[0],
      ];
      const freq = pattern[step % pattern.length];
      const isBass = freq === chord.bass;
      this._pluckString(freq, isBass ? 2.6 : 1.9, isBass ? 0.11 : 0.075, (Math.random() - 0.5) * 0.6);
      step++;

      // A little timing wobble keeps it from sounding quantised/robotic.
      const interval = 0.46 + (Math.random() * 0.08 - 0.04);
      this._musicTimers.push(setTimeout(pick, interval * 1000));
    };
    this._musicTimers.push(setTimeout(pick, 900));
  }

  /** Looping filtered noise for ambience. */
  _startWind() {
    const ctx = this.ctx;
    const seconds = 3;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // Brown-ish noise reads as wind better than white noise.
      last = (last + Math.random() * 2 - 1) * 0.5;
      data[i] = last;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.09;

    // Slow swell so the wind is not a flat drone.
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 0.05;
    lfo.connect(lfoGain).connect(this.windGain.gain);
    lfo.start();

    src.connect(filter).connect(this.windGain).connect(this.master);
    src.start();
  }

  _tone({ type = "sine", from, to, dur, gain = 0.25, delay = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _noiseBurst({ dur = 0.12, gain = 0.2, freq = 1800, type = "bandpass" }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
  }

  punchWhoosh() { this._noiseBurst({ dur: 0.16, gain: 0.1, freq: 700, type: "lowpass" }); }
  punchHit() {
    this._tone({ type: "square", from: 165, to: 48, dur: 0.14, gain: 0.24 });
    this._noiseBurst({ dur: 0.1, gain: 0.16, freq: 380, type: "lowpass" });
  }
  slashWhoosh() { this._noiseBurst({ dur: 0.24, gain: 0.16, freq: 2600, type: "bandpass" }); }
  slashHit() {
    this._tone({ type: "triangle", from: 1400, to: 420, dur: 0.16, gain: 0.16 });
    this._noiseBurst({ dur: 0.14, gain: 0.18, freq: 3200, type: "highpass" });
  }
  chopWhoosh() { this._noiseBurst({ dur: 0.2, gain: 0.13, freq: 1000, type: "bandpass" }); }
  chopHit() {
    this._tone({ type: "square", from: 140, to: 45, dur: 0.15, gain: 0.22 });
    this._noiseBurst({ dur: 0.12, gain: 0.18, freq: 450, type: "lowpass" });
  }
  pickup() {
    this._tone({ type: "sine", from: 660, to: 990, dur: 0.14, gain: 0.2 });
    this._tone({ type: "sine", from: 990, to: 1320, dur: 0.22, gain: 0.16, delay: 0.1 });
  }
  step() { this._noiseBurst({ dur: 0.07, gain: 0.05, freq: 260, type: "lowpass" }); }
  jump() { this._tone({ type: "sine", from: 300, to: 480, dur: 0.1, gain: 0.08 }); }
  land() { this._noiseBurst({ dur: 0.1, gain: 0.09, freq: 190, type: "lowpass" }); }
  talk() { this._tone({ type: "square", from: 420, to: 520, dur: 0.05, gain: 0.05 }); }

  rockHit() {
    this._tone({ type: "square", from: 120, to: 40, dur: 0.16, gain: 0.2 });
    this._noiseBurst({ dur: 0.16, gain: 0.22, freq: 900, type: "bandpass" });
  }
  golemRoar() {
    this._tone({ type: "sawtooth", from: 90, to: 55, dur: 0.55, gain: 0.16 });
    this._tone({ type: "sawtooth", from: 130, to: 70, dur: 0.5, gain: 0.1, delay: 0.05 });
    this._noiseBurst({ dur: 0.4, gain: 0.1, freq: 500, type: "lowpass" });
  }
  golemSlam() {
    this._noiseBurst({ dur: 0.22, gain: 0.3, freq: 300, type: "lowpass" });
    this._tone({ type: "square", from: 85, to: 30, dur: 0.24, gain: 0.26 });
  }
  golemStep() { this._noiseBurst({ dur: 0.12, gain: 0.12, freq: 150, type: "lowpass" }); }
  peaceAccepted() {
    this._tone({ type: "sine", from: 520, to: 780, dur: 0.3, gain: 0.14 });
    this._tone({ type: "sine", from: 780, to: 1040, dur: 0.4, gain: 0.11, delay: 0.15 });
    this._tone({ type: "sine", from: 1040, to: 1300, dur: 0.5, gain: 0.08, delay: 0.3 });
  }
  golemDefeated() {
    this._tone({ type: "sawtooth", from: 200, to: 40, dur: 0.9, gain: 0.2 });
    this._noiseBurst({ dur: 0.5, gain: 0.2, freq: 250, type: "lowpass" });
  }
  golemRise() {
    this._tone({ type: "sawtooth", from: 45, to: 130, dur: 0.7, gain: 0.16 });
    this._noiseBurst({ dur: 0.35, gain: 0.14, freq: 350, type: "lowpass" });
  }

  doorOpen() {
    this._tone({ type: "sawtooth", from: 180, to: 260, dur: 0.3, gain: 0.07 });
    this._noiseBurst({ dur: 0.28, gain: 0.09, freq: 900, type: "bandpass" });
  }
  doorClose() {
    this._noiseBurst({ dur: 0.14, gain: 0.16, freq: 500, type: "lowpass" });
    this._tone({ type: "sine", from: 140, to: 70, dur: 0.12, gain: 0.14 });
  }
  itemDrop() {
    this._tone({ type: "sine", from: 300, to: 180, dur: 0.14, gain: 0.1 });
    this._noiseBurst({ dur: 0.1, gain: 0.1, freq: 300, type: "lowpass" });
  }
  itemThrow() { this._noiseBurst({ dur: 0.18, gain: 0.12, freq: 1400, type: "bandpass" }); }
  itemRespawn() {
    this._tone({ type: "sine", from: 700, to: 1100, dur: 0.35, gain: 0.12 });
    this._tone({ type: "sine", from: 1050, to: 1500, dur: 0.3, gain: 0.08, delay: 0.12 });
  }
}
