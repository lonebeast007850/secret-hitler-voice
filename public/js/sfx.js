/**
 * Lightweight Web Audio Synthesizer for Tactile Tabletop SFX
 * Zero external audio asset files needed.
 */

class SoundEffects {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  getCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration, type = 'sine', gainVal = 0.08, delay = 0) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playEvent(eventType) {
    if (!this.enabled || !eventType) return;
    switch (eventType) {
      case 'game_start':
        this.tone(220, 0.18, 'triangle', 0.09, 0);
        this.tone(277.18, 0.18, 'triangle', 0.09, 0.1);
        this.tone(329.63, 0.35, 'triangle', 0.1, 0.2);
        break;
      case 'nominate':
        this.tone(392, 0.12, 'sine', 0.06, 0);
        this.tone(523.25, 0.16, 'sine', 0.06, 0.08);
        break;
      case 'vote_pass':
        // Double wooden gavel knock
        this.tone(140, 0.09, 'triangle', 0.14, 0);
        this.tone(175, 0.14, 'triangle', 0.12, 0.12);
        break;
      case 'vote_fail':
        this.tone(196, 0.18, 'sawtooth', 0.05, 0);
        this.tone(146.8, 0.28, 'sawtooth', 0.06, 0.12);
        break;
      case 'cards_dealt':
      case 'card_pass':
        this.tone(540, 0.06, 'sine', 0.04, 0);
        this.tone(680, 0.07, 'sine', 0.04, 0.05);
        break;
      case 'policy_liberal':
      case 'chaos_liberal':
        this.tone(392, 0.22, 'triangle', 0.08, 0);
        this.tone(493.88, 0.22, 'triangle', 0.08, 0.09);
        this.tone(587.33, 0.4, 'triangle', 0.09, 0.18);
        break;
      case 'policy_fascist':
      case 'chaos_fascist':
        this.tone(155.56, 0.25, 'sawtooth', 0.06, 0);
        this.tone(116.54, 0.45, 'sawtooth', 0.07, 0.14);
        break;
      case 'execution':
        this.tone(95, 0.08, 'sawtooth', 0.16, 0);
        this.tone(62, 0.42, 'triangle', 0.14, 0.04);
        break;
      case 'win_liberal':
        [392, 493.88, 587.33, 783.99].forEach((f, i) =>
          this.tone(f, 0.35, 'triangle', 0.09, i * 0.11)
        );
        break;
      case 'win_fascist':
        [220, 207.65, 196, 146.83].forEach((f, i) =>
          this.tone(f, 0.38, 'sawtooth', 0.06, i * 0.14)
        );
        break;
      case 'claim_conflict':
        this.tone(440, 0.14, 'sawtooth', 0.06, 0);
        this.tone(311.13, 0.24, 'sawtooth', 0.07, 0.12);
        break;
      default:
        break;
    }
  }

  nudgeChime() {
    this.tone(659.25, 0.12, 'sine', 0.07, 0);
    this.tone(880, 0.2, 'sine', 0.07, 0.1);
  }

  micClick(muted) {
    this.tone(muted ? 310 : 520, 0.06, 'sine', 0.05, 0);
  }
}

export const sfx = new SoundEffects();
