import type { ArenaSpec, BoardSpec } from '../shared/catalog';
import type { UserPreferences } from '../shared/chessTypes';

class RoyalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private notifGain: GainNode | null = null;
  private ambientStop: (() => void) | null = null;
  private musicInterval: number | null = null;
  private currentAmbientType: string | null = null;
  private prefs: Partial<UserPreferences> = {
    masterVolume: 0.7,
    musicVolume: 0.35,
    sfxVolume: 0.85,
    ambientVolume: 0.45,
    notifVolume: 0.8,
    muted: false,
  };

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.notifGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.ambientGain.connect(this.masterGain);
      this.notifGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  updatePreferences(prefs: Partial<UserPreferences>) {
    this.prefs = { ...this.prefs, ...prefs };
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.ctx || !this.masterGain) return;
    const muted = Boolean(this.prefs.muted);
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(muted ? 0 : (this.prefs.masterVolume ?? 0.7), now, 0.04);
    this.sfxGain?.gain.setTargetAtTime(this.prefs.sfxVolume ?? 0.85, now, 0.04);
    this.musicGain?.gain.setTargetAtTime(this.prefs.musicVolume ?? 0.35, now, 0.04);
    this.ambientGain?.gain.setTargetAtTime(this.prefs.ambientVolume ?? 0.45, now, 0.04);
    this.notifGain?.gain.setTargetAtTime(this.prefs.notifVolume ?? 0.8, now, 0.04);
  }

  unlockAndStartAmbience(ambientType: ArenaSpec['ambientSound']) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.currentAmbientType !== ambientType) {
      this.startAmbientLoop(ambientType);
    }
    if (!this.musicInterval) {
      this.startMusicPad();
    }
  }

  playMove(material: BoardSpec['soundMaterial'], isCapture = false, isCheck = false) {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    // Material-specific transient body
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    if (material === 'wood') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isCapture ? 220 : 175, now);
      osc.frequency.exponentialRampToValueAtTime(72, now + 0.08);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(950, now);
    } else if (material === 'marble') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isCapture ? 620 : 480, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.07);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(800, now);
    } else if (material === 'crystal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isCapture ? 1320 : 1040, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.14);
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(420, now);
    } else {
      // metal
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isCapture ? 920 : 760, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.11);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1200, now);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isCapture ? 0.34 : 0.24, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.18);

    if (isCheck) {
      const checkOsc = ctx.createOscillator();
      const checkGain = ctx.createGain();
      checkOsc.type = 'sine';
      checkOsc.frequency.setValueAtTime(587.33, now + 0.04); // D5
      checkOsc.frequency.exponentialRampToValueAtTime(880, now + 0.22); // A5
      checkGain.gain.setValueAtTime(0.001, now + 0.04);
      checkGain.gain.linearRampToValueAtTime(0.18, now + 0.07);
      checkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      checkOsc.connect(checkGain);
      checkGain.connect(this.sfxGain);
      checkOsc.start(now + 0.04);
      checkOsc.stop(now + 0.35);
    }
  }

  playClockWarning() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playNotification() {
    const ctx = this.ensureContext();
    if (!ctx || !this.notifGain) return;
    const now = ctx.currentTime;
    [523.25, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.linearRampToValueAtTime(0.18, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.28);
      osc.connect(gain);
      gain.connect(this.notifGain!);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.3);
    });
  }

  playGameResult(outcome: 'victory' | 'defeat' | 'draw') {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const notes =
      outcome === 'victory'
        ? [261.63, 329.63, 392.0, 523.25]
        : outcome === 'defeat'
          ? [392.0, 349.23, 311.13, 261.63]
          : [329.63, 392.0, 329.63];

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = outcome === 'victory' ? 'triangle' : 'sine';
      const t = now + i * 0.12;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  private startAmbientLoop(ambientType: ArenaSpec['ambientSound']) {
    this.ambientStop?.();
    this.currentAmbientType = ambientType;
    const ctx = this.ctx;
    if (!ctx || !this.ambientGain) return;

    // Gentle filtered noise generator for wind/ocean/fire/rain/garden
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.5;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value =
      ambientType === 'fireplace'
        ? 460
        : ambientType === 'garden'
          ? 340
          : ambientType === 'hall'
            ? 290
            : ambientType === 'palace'
              ? 310
              : 260;

    const g = ctx.createGain();
    g.gain.value = 0.08;
    src.connect(filter);
    filter.connect(g);
    g.connect(this.ambientGain);
    src.start();

    this.ambientStop = () => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped
      }
    };
  }

  private startMusicPad() {
    if (this.musicInterval) return;
    const chords = [
      [130.81, 196.0, 246.94], // Cmaj7 low
      [110.0, 164.81, 220.0], // Am
      [146.83, 220.0, 261.63], // Dm7
      [98.0, 146.83, 196.0], // Gsus4
    ];
    let step = 0;
    const triggerChord = () => {
      const ctx = this.ctx;
      if (!ctx || !this.musicGain || this.prefs.muted) return;
      const now = ctx.currentTime;
      const chord = chords[step % chords.length];
      step++;
      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.04, now + 1.5);
        gain.gain.linearRampToValueAtTime(0.001, now + 5.6);
        osc.connect(gain);
        gain.connect(this.musicGain!);
        osc.start(now);
        osc.stop(now + 5.8);
      });
    };
    triggerChord();
    this.musicInterval = window.setInterval(triggerChord, 6000);
  }
}

export const audioEngine = new RoyalAudioEngine();
