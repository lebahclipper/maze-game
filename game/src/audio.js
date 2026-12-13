// Tiny synthesized sound effects (WebAudio, no audio files). Everything is a short oscillator
// envelope; the context is created lazily on the first user gesture so browsers never complain.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  tone(freq, { type = 'sine', dur = 0.12, gain = 0.08, slide = 0, delay = 0 } = {}) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  step() { this.tone(190 + Math.random() * 40, { type: 'triangle', dur: 0.05, gain: 0.025 }); }
  bump() { this.tone(90, { type: 'square', dur: 0.07, gain: 0.03 }); }
  firefly(n = 0) { this.tone(880 + n * 60, { dur: 0.16, gain: 0.06 }); this.tone(1320 + n * 60, { dur: 0.2, gain: 0.04, delay: 0.05 }); }
  key() { [660, 880, 1100].forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.16, gain: 0.07, delay: i * 0.07 })); }
  unlock() { this.tone(240, { type: 'square', dur: 0.1, gain: 0.05 }); this.tone(520, { type: 'triangle', dur: 0.22, gain: 0.07, delay: 0.09 }); }
  hurt() { this.tone(320, { type: 'sawtooth', dur: 0.28, gain: 0.07, slide: -200 }); }
  hint() { this.tone(1046, { dur: 0.3, gain: 0.05 }); this.tone(1568, { dur: 0.34, gain: 0.035, delay: 0.08 }); }
  win() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.34, gain: 0.08, delay: i * 0.11 })); }
  lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.36, gain: 0.08, delay: i * 0.13 })); }
}
