import type { StationSessionHandle } from '@/lib/lifecycle/station-lifecycle';
import type { StageEventKind } from './engine';

export interface HostSfxEngine {
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  unlock(session?: StationSessionHandle | null): void;
  play(event: StageEventKind): void;
  close(): void;
}

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: {
    type: string;
  };
}

function configureSafariAudioSession(): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as NavigatorWithAudioSession;
  if (nav.audioSession && 'type' in nav.audioSession) {
    try {
      nav.audioSession.type = 'playback';
    } catch {
      // Ignore read-only or unsupported audioSession environments.
    }
  }
}

function getAudioContextConstructor():
  | (new () => AudioContext)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Host-only synthesized Web Audio SFX module.
 * Must NEVER be imported by the Mobile Voter route (`/vote/[roomCode]`),
 * which is strictly silent.
 */
export function createHostSfxEngine(): HostSfxEngine {
  let muted = false;
  let audioCtx: AudioContext | null = null;
  let unregisterAudio: (() => void) | null = null;

  function ensureContext(session?: StationSessionHandle | null): AudioContext | null {
    if (audioCtx && audioCtx.state !== 'closed') {
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }

    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;

    configureSafariAudioSession();
    try {
      const ctx = new Ctor();
      audioCtx = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (session) {
        unregisterAudio?.();
        unregisterAudio = session.registerAudioContext(ctx);
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function scheduleTone(
    ctx: AudioContext,
    options: {
      type: OscillatorType;
      freqStart: number;
      freqEnd?: number;
      startOffsetSec?: number;
      durationSec: number;
      gainPeak: number;
    }
  ): void {
    const startTime = ctx.currentTime + (options.startOffsetSec ?? 0);
    const endTime = startTime + options.durationSec;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type;
    osc.frequency.setValueAtTime(options.freqStart, startTime);
    if (options.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, options.freqEnd),
        endTime
      );
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(options.gainPeak, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(endTime + 0.02);
  }

  return {
    isMuted: () => muted,
    setMuted(nextMuted: boolean) {
      muted = nextMuted;
    },
    unlock(session) {
      ensureContext(session);
    },
    play(event: StageEventKind) {
      if (muted) return;
      const ctx = audioCtx;
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      try {
        switch (event) {
          case 'window-open':
            scheduleTone(ctx, {
              type: 'triangle',
              freqStart: 440,
              freqEnd: 587,
              durationSec: 0.14,
              gainPeak: 0.12,
            });
            scheduleTone(ctx, {
              type: 'triangle',
              freqStart: 659,
              freqEnd: 880,
              startOffsetSec: 0.1,
              durationSec: 0.18,
              gainPeak: 0.1,
            });
            break;
          case 'vote-accepted':
            scheduleTone(ctx, {
              type: 'sine',
              freqStart: 680,
              freqEnd: 840,
              durationSec: 0.06,
              gainPeak: 0.06,
            });
            break;
          case 'countdown-tick':
            scheduleTone(ctx, {
              type: 'sine',
              freqStart: 190,
              freqEnd: 110,
              durationSec: 0.09,
              gainPeak: 0.11,
            });
            break;
          case 'route-switch':
            scheduleTone(ctx, {
              type: 'sawtooth',
              freqStart: 160,
              freqEnd: 340,
              durationSec: 0.28,
              gainPeak: 0.09,
            });
            break;
          case 'laser':
            scheduleTone(ctx, {
              type: 'sawtooth',
              freqStart: 1120,
              freqEnd: 180,
              durationSec: 0.45,
              gainPeak: 0.12,
            });
            scheduleTone(ctx, {
              type: 'sine',
              freqStart: 1680,
              freqEnd: 320,
              startOffsetSec: 0.05,
              durationSec: 0.35,
              gainPeak: 0.08,
            });
            break;
          case 'shield':
            scheduleTone(ctx, {
              type: 'sine',
              freqStart: 392,
              freqEnd: 587,
              durationSec: 0.32,
              gainPeak: 0.1,
            });
            scheduleTone(ctx, {
              type: 'triangle',
              freqStart: 523,
              freqEnd: 784,
              startOffsetSec: 0.08,
              durationSec: 0.36,
              gainPeak: 0.08,
            });
            break;
          case 'swarm':
            scheduleTone(ctx, {
              type: 'sawtooth',
              freqStart: 220,
              freqEnd: 130,
              durationSec: 0.2,
              gainPeak: 0.13,
            });
            scheduleTone(ctx, {
              type: 'sawtooth',
              freqStart: 240,
              freqEnd: 110,
              startOffsetSec: 0.22,
              durationSec: 0.25,
              gainPeak: 0.13,
            });
            break;
          case 'boss-enter':
            scheduleTone(ctx, {
              type: 'sawtooth',
              freqStart: 110,
              freqEnd: 52,
              durationSec: 0.65,
              gainPeak: 0.16,
            });
            break;
          case 'ending-win':
            scheduleTone(ctx, {
              type: 'triangle',
              freqStart: 392,
              durationSec: 0.24,
              gainPeak: 0.11,
            });
            scheduleTone(ctx, {
              type: 'triangle',
              freqStart: 494,
              startOffsetSec: 0.14,
              durationSec: 0.26,
              gainPeak: 0.11,
            });
            scheduleTone(ctx, {
              type: 'triangle',
              freqStart: 587,
              startOffsetSec: 0.28,
              durationSec: 0.45,
              gainPeak: 0.12,
            });
            break;
          case 'ending-overrun':
            scheduleTone(ctx, {
              type: 'sawtooth',
              freqStart: 185,
              freqEnd: 65,
              durationSec: 0.55,
              gainPeak: 0.14,
            });
            break;
          case 'replay':
            scheduleTone(ctx, {
              type: 'sine',
              freqStart: 523,
              freqEnd: 659,
              durationSec: 0.12,
              gainPeak: 0.08,
            });
            break;
        }
      } catch {
        // Ignore transient Web Audio scheduling failures.
      }
    },
    close() {
      unregisterAudio?.();
      unregisterAudio = null;
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
      audioCtx = null;
    },
  };
}
