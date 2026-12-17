// Subtle procedural Web Audio foley: coastal marimba pop + ocean breeze loop

const PENTATONIC_HZ = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33]; // D4 E4 G4 A4 C5 D5

export class CoastalAudio {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.masterGain = null;
    this.oceanGain = null;
    this.oceanLfo = null;
  }

  _ensureContext() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0;
    this.masterGain.connect(this.ctx.destination);

    // Gentle ocean breeze & lapping waves noise loop
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 4;
    const buffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink-ish coastal surf filter
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 0.5;
    }

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = buffer;
    noiseSrc.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 380;
    filter.Q.value = 0.7;

    this.oceanGain = this.ctx.createGain();
    this.oceanGain.gain.value = 0.08;

    // Slow wave swell LFO (~7s period)
    this.oceanLfo = this.ctx.createOscillator();
    this.oceanLfo.frequency.value = 0.14;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.045;
    this.oceanLfo.connect(lfoGain);
    lfoGain.connect(this.oceanGain.gain);

    noiseSrc.connect(filter);
    filter.connect(this.oceanGain);
    this.oceanGain.connect(this.masterGain);

    noiseSrc.start();
    this.oceanLfo.start();
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this._ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setTargetAtTime(0.65, this.ctx.currentTime, 0.12);
      }
      this.playPlace(2, false);
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.1);
    }
    return this.enabled;
  }

  playPlace(level = 0, isLighthouse = false) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const baseFreq = PENTATONIC_HZ[Math.max(0, Math.min(PENTATONIC_HZ.length - 1, level))];

    // Cozy wooden marimba body
    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    harm.type = 'triangle';

    if (level === 0) {
      // Gentle water-stone plop pitch lift
      osc.frequency.setValueAtTime(baseFreq * 0.78, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.12, now + 0.085);
      harm.frequency.setValueAtTime(baseFreq * 1.5, now);
    } else {
      osc.frequency.setValueAtTime(baseFreq, now);
      harm.frequency.setValueAtTime(baseFreq * 2.0, now);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);

    const harmGain = this.ctx.createGain();
    harmGain.gain.setValueAtTime(0.06, now);
    harmGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);

    osc.connect(gain);
    harm.connect(harmGain);
    harmGain.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    harm.start(now);
    osc.stop(now + 0.26);
    harm.stop(now + 0.14);

    // Extra harmonic bell shimmer when a column morphs into a Lighthouse!
    if (isLighthouse) {
      const bell = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(baseFreq * 1.5, now + 0.04);
      bGain.gain.setValueAtTime(0.0001, now + 0.04);
      bGain.gain.linearRampToValueAtTime(0.16, now + 0.065);
      bGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);
      bell.connect(bGain);
      bGain.connect(this.masterGain);
      bell.start(now + 0.04);
      bell.stop(now + 0.68);
    }
  }

  playRemove(level = 0) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const baseFreq = PENTATONIC_HZ[Math.max(0, Math.min(PENTATONIC_HZ.length - 1, level))];

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq * 0.95, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.58, now + 0.13);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.15);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }
}
