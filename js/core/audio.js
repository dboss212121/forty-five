/**
 * Procedural Web Audio card-table sound synthesizer.
 * Zero external audio files required — works offline and on GitHub Pages.
 */

class CardTableAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _noiseBurst({ duration = 0.06, freq = 1800, q = 1.2, gain = 0.14, delay = 0 } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);
    src.start(now);
  }

  _tone({ freq = 440, duration = 0.2, gain = 0.07, type = 'triangle', delay = 0 } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playDeal() {
    this._noiseBurst({ duration: 0.055, freq: 2400, q: 1.4, gain: 0.11 });
  }

  playFlip() {
    this._noiseBurst({ duration: 0.07, freq: 3000, q: 1.8, gain: 0.13 });
    this._tone({ freq: 520, duration: 0.08, gain: 0.025, type: 'sine', delay: 0.02 });
  }

  playCard() {
    this._noiseBurst({ duration: 0.05, freq: 1400, q: 0.9, gain: 0.16 });
    this._tone({ freq: 135, duration: 0.07, gain: 0.09, type: 'sine' });
  }

  playSweep() {
    this._noiseBurst({ duration: 0.14, freq: 950, q: 0.8, gain: 0.08 });
  }

  playWinTrick(isSelf = true) {
    if (isSelf) {
      this._tone({ freq: 523.25, duration: 0.16, gain: 0.055, type: 'triangle', delay: 0 });
      this._tone({ freq: 659.25, duration: 0.22, gain: 0.055, type: 'triangle', delay: 0.07 });
    } else {
      this._tone({ freq: 349.23, duration: 0.18, gain: 0.04, type: 'sine', delay: 0 });
    }
  }

  playRob() {
    this._tone({ freq: 587.33, duration: 0.15, gain: 0.06, type: 'triangle', delay: 0 });
    this._tone({ freq: 783.99, duration: 0.24, gain: 0.065, type: 'triangle', delay: 0.08 });
  }

  playChip() {
    this._tone({ freq: 2150, duration: 0.06, gain: 0.055, type: 'sine', delay: 0 });
    this._tone({ freq: 2840, duration: 0.07, gain: 0.045, type: 'sine', delay: 0.035 });
  }

  playCheck() {
    this._tone({ freq: 155, duration: 0.055, gain: 0.08, type: 'sine', delay: 0 });
    this._tone({ freq: 150, duration: 0.055, gain: 0.07, type: 'sine', delay: 0.11 });
  }

  playFold() {
    this._noiseBurst({ duration: 0.09, freq: 780, q: 0.7, gain: 0.09 });
  }

  playAllIn() {
    this._tone({ freq: 1900, duration: 0.07, gain: 0.05, type: 'sine', delay: 0 });
    this._tone({ freq: 2400, duration: 0.07, gain: 0.05, type: 'sine', delay: 0.05 });
    this._tone({ freq: 3100, duration: 0.12, gain: 0.05, type: 'sine', delay: 0.1 });
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this._tone({ freq: n, duration: 0.42, gain: 0.065, type: 'triangle', delay: idx * 0.09 });
    });
  }
}

export const sound = new CardTableAudio();
