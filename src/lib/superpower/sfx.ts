import type {
  AudioContextLike,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): void;
  exponentialRampToValueAtTime(value: number, endTime: number): void;
  linearRampToValueAtTime(value: number, endTime: number): void;
  cancelScheduledValues?(cancelTime: number): void;
}

export interface GainNodeLike {
  readonly gain: AudioParamLike;
  connect(destination: unknown): void;
  disconnect(): void;
}

export interface OscillatorNodeLike {
  type: OscillatorType;
  readonly frequency: AudioParamLike;
  connect(destination: unknown): void;
  disconnect(): void;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BiquadFilterNodeLike {
  type: BiquadFilterType;
  readonly frequency: AudioParamLike;
  readonly Q: AudioParamLike;
  connect(destination: unknown): void;
  disconnect(): void;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null;
  connect(destination: unknown): void;
  disconnect(): void;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface SuperpowerAudioContextLike extends AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly destination: unknown;
  resume(): Promise<void> | void;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createBuffer(
    numberOfChannels: number,
    length: number,
    sampleRate: number
  ): AudioBufferLike;
  createBufferSource(): AudioBufferSourceNodeLike;
}

export interface AudioSessionLike {
  type: string;
}

export interface CreateSuperpowerSfxOptions {
  session?: StationSessionHandle | null;
  initialMuted?: boolean;
  createAudioContext?: () => SuperpowerAudioContextLike | null;
  audioSession?: AudioSessionLike | null;
}

export interface SuperpowerSfxController {
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  playOrbActivate(nowMs?: number): void;
  playTrailSpark(nowMs?: number): void;
  playChargeSwell(chargeLevel: number, nowMs?: number): void;
  playShockwaveBurst(chargeLevel: number, nowMs?: number): void;
  playLightningCrackle(nowMs?: number): void;
  dispose(): void;
}

function createDefaultAudioContext(): SuperpowerAudioContextLike | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => SuperpowerAudioContextLike;
    webkitAudioContext?: new () => SuperpowerAudioContextLike;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function configureSafariAudioSession(
  override: AudioSessionLike | null | undefined
): void {
  const session =
    override !== undefined
      ? override
      : typeof navigator !== 'undefined' && 'audioSession' in navigator
        ? ((navigator as unknown as { audioSession?: AudioSessionLike })
            .audioSession ?? null)
        : null;
  if (!session) return;
  try {
    session.type = 'playback';
  } catch {
    // Ignore unsupported Safari audioSession mutations.
  }
}

function resolveNowMs(nowMs?: number): number {
  if (typeof nowMs === 'number' && Number.isFinite(nowMs)) return nowMs;
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function createSuperpowerSfx(
  options: CreateSuperpowerSfxOptions = {}
): SuperpowerSfxController {
  let muted = Boolean(options.initialMuted);
  let disposed = false;

  configureSafariAudioSession(options.audioSession);

  const ctx = options.createAudioContext
    ? options.createAudioContext()
    : createDefaultAudioContext();

  let masterGain: GainNodeLike | null = null;
  let noiseBuffer: AudioBufferLike | null = null;

  if (ctx) {
    if (options.session) {
      options.session.registerAudioContext(ctx);
    }

    try {
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(muted ? 0 : 0.75, ctx.currentTime);
      masterGain.connect(ctx.destination);

      const length = Math.max(1024, Math.floor(ctx.sampleRate * 0.25));
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let seed = 0x1234567;
      for (let i = 0; i < data.length; i += 1) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }

      if (ctx.state === 'suspended') {
        const res = ctx.resume();
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {});
        }
      }
    } catch {
      masterGain = null;
    }
  }

  let lastOrbMs = -Infinity;
  let lastSparkMs = -Infinity;
  let lastChargeMs = -Infinity;
  let lastCrackleMs = -Infinity;
  let sparkStep = 0;

  const canPlay = (): boolean => {
    if (disposed || muted || !ctx || !masterGain) return false;
    if (ctx.state === 'closed') return false;
    return true;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    try {
      masterGain?.disconnect();
    } catch {
      // Ignore disconnect errors during teardown.
    }
    masterGain = null;
    noiseBuffer = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        const res = ctx.close();
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {});
        }
      } catch {
        // Ignore close errors during teardown.
      }
    }
  };

  if (options.session) {
    options.session.registerTeardown(dispose);
  }

  return {
    isMuted(): boolean {
      return muted;
    },

    setMuted(nextMuted: boolean): void {
      muted = Boolean(nextMuted);
      if (ctx && masterGain && ctx.state !== 'closed') {
        try {
          masterGain.gain.cancelScheduledValues?.(ctx.currentTime);
          masterGain.gain.setValueAtTime(muted ? 0 : 0.75, ctx.currentTime);
        } catch {
          // Ignore gain scheduling errors.
        }
      }
    },

    playOrbActivate(nowMs?: number): void {
      const tMs = resolveNowMs(nowMs);
      if (!canPlay() || tMs - lastOrbMs < 220) return;
      lastOrbMs = tMs;

      const t = ctx!.currentTime;
      const freqs = [330, 495];
      for (let i = 0; i < freqs.length; i += 1) {
        const osc = ctx!.createOscillator();
        const gain = ctx!.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freqs[i], t);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.12, t + 0.28);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(i === 0 ? 0.08 : 0.04, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);

        osc.connect(gain);
        gain.connect(masterGain!);
        osc.start(t);
        osc.stop(t + 0.36);
      }
    },

    playTrailSpark(nowMs?: number): void {
      const tMs = resolveNowMs(nowMs);
      if (!canPlay() || tMs - lastSparkMs < 110) return;
      lastSparkMs = tMs;

      const notes = [987.77, 1174.66, 1318.51, 1567.98];
      const freq = notes[sparkStep % notes.length];
      sparkStep += 1;

      const t = ctx!.currentTime;
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, t + 0.07);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.045, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

      osc.connect(gain);
      gain.connect(masterGain!);
      osc.start(t);
      osc.stop(t + 0.09);
    },

    playChargeSwell(chargeLevel: number, nowMs?: number): void {
      const tMs = resolveNowMs(nowMs);
      if (!canPlay() || tMs - lastChargeMs < 260) return;
      lastChargeMs = tMs;

      const clamped = Math.max(0, Math.min(1, chargeLevel));
      const t = ctx!.currentTime;
      const osc = ctx!.createOscillator();
      const filter = ctx!.createBiquadFilter();
      const gain = ctx!.createGain();

      osc.type = 'triangle';
      const baseFreq = 105 + clamped * 150;
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.25, t + 0.22);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420 + clamped * 900, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.05 + clamped * 0.05, t + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(masterGain!);
      osc.start(t);
      osc.stop(t + 0.26);
    },

    playShockwaveBurst(chargeLevel: number, _nowMs?: number): void {
      if (!canPlay()) return;
      const clamped = Math.max(0.25, Math.min(1, chargeLevel));
      const t = ctx!.currentTime;

      // Sub-bass impact drop
      const subOsc = ctx!.createOscillator();
      const subGain = ctx!.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(145 + clamped * 45, t);
      subOsc.frequency.exponentialRampToValueAtTime(38, t + 0.42);

      subGain.gain.setValueAtTime(0.0001, t);
      subGain.gain.linearRampToValueAtTime(0.18 * clamped, t + 0.015);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);

      subOsc.connect(subGain);
      subGain.connect(masterGain!);
      subOsc.start(t);
      subOsc.stop(t + 0.5);

      // Airy burst noise sweep
      if (noiseBuffer) {
        const noise = ctx!.createBufferSource();
        const filter = ctx!.createBiquadFilter();
        const noiseGain = ctx!.createGain();

        noise.buffer = noiseBuffer;
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1600, t);
        filter.frequency.exponentialRampToValueAtTime(240, t + 0.24);
        filter.Q.setValueAtTime(0.9, t);

        noiseGain.gain.setValueAtTime(0.0001, t);
        noiseGain.gain.linearRampToValueAtTime(0.11 * clamped, t + 0.012);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);

        noise.connect(filter);
        filter.connect(noiseGain);
        noiseGain.connect(masterGain!);
        noise.start(t);
        noise.stop(t + 0.25);
      }
    },

    playLightningCrackle(nowMs?: number): void {
      const tMs = resolveNowMs(nowMs);
      if (!canPlay() || tMs - lastCrackleMs < 150) return;
      lastCrackleMs = tMs;

      const t = ctx!.currentTime;
      if (noiseBuffer) {
        const noise = ctx!.createBufferSource();
        const filter = ctx!.createBiquadFilter();
        const gain = ctx!.createGain();

        noise.buffer = noiseBuffer;
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(2400, t);
        filter.Q.setValueAtTime(1.4, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.055, t + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(masterGain!);
        noise.start(t);
        noise.stop(t + 0.08);
      }

      const zap = ctx!.createOscillator();
      const zapGain = ctx!.createGain();
      zap.type = 'sawtooth';
      zap.frequency.setValueAtTime(620, t);
      zap.frequency.exponentialRampToValueAtTime(140, t + 0.06);

      zapGain.gain.setValueAtTime(0.0001, t);
      zapGain.gain.linearRampToValueAtTime(0.03, t + 0.005);
      zapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);

      zap.connect(zapGain);
      zapGain.connect(masterGain!);
      zap.start(t);
      zap.stop(t + 0.07);
    },

    dispose,
  };
}
