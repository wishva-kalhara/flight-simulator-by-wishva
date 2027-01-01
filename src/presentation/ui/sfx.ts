import { useSettings } from '@/presentation/store/settings';

/**
 * Small synthesized sound effects (no audio files). Browsers only allow sound after the
 * player has pressed a key or clicked, so the AudioContext is created on first use.
 */
let ctx: AudioContext | null = null;

const audio = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
};

const volume = () => useSettings.getState().volume;

const tone = (freq: number, start: number, length: number, type: OscillatorType, gain: number, endFreq?: number) => {
  const a = audio();
  const v = volume();
  if (!a || v <= 0) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + length);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain * v, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + length + 0.05);
};

const noise = (length: number, gain: number, from: number, to: number) => {
  const a = audio();
  const v = volume();
  if (!a || v <= 0) return;
  const t = a.currentTime;
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * length), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + length);
  const g = a.createGain();
  g.gain.setValueAtTime(gain * v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(filter).connect(g).connect(a.destination);
  src.start(t);
};

export const sfx = {
  /** Call from a key or click handler so later sounds are allowed to play. */
  unlock: () => void audio(),
  pass: (perfect: boolean) => {
    tone(660, 0, 0.14, 'triangle', 0.22);
    tone(990, 0.07, 0.18, 'triangle', 0.2);
    if (perfect) tone(1320, 0.14, 0.24, 'sine', 0.18);
  },
  miss: () => tone(220, 0, 0.35, 'sawtooth', 0.12, 110),
  boost: () => noise(0.7, 0.35, 400, 2400),
  crash: () => {
    noise(0.9, 0.6, 1200, 120);
    tone(120, 0, 0.6, 'square', 0.12, 40);
  },
  click: () => tone(880, 0, 0.06, 'sine', 0.08),
};
