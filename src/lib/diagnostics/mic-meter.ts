import type {
  AudioContextLike,
  MediaStreamLike,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import { stopMediaStream, type MediaDevicesLike } from '@/lib/vision/camera';

export interface AudioSourceNodeLike {
  connect(destination: unknown): void;
  disconnect?(): void;
}

export interface AudioAnalyserLike {
  fftSize: number;
  connect?(destination: unknown): void;
  disconnect?(): void;
  getFloatTimeDomainData?(array: Float32Array<ArrayBuffer>): void;
  getByteTimeDomainData(array: Uint8Array<ArrayBuffer>): void;
}

export interface DiagnosticAudioContextLike extends AudioContextLike {
  readonly destination?: unknown;
  resume(): Promise<void>;
  createAnalyser(): AudioAnalyserLike;
  createMediaStreamSource(stream: MediaStreamLike): AudioSourceNodeLike;
}

export interface AudioSessionLike {
  type: string;
}

export interface MicrophoneMeterReading {
  readonly rms: number;
  readonly decibels: number;
  readonly percent: number;
  readonly usedFloatFallback: boolean;
}

export interface MicrophoneMeterHandle {
  readonly usedConstraintFallback: boolean;
  readonly isolatedFromOutput: true;
  readLevel(): MicrophoneMeterReading;
  stop(): void;
}

export interface OpenMicrophoneMeterOptions {
  fftSize?: number;
  session?: StationSessionHandle | null;
  mediaDevices?: MediaDevicesLike | null;
  createAudioContext?: () => DiagnosticAudioContextLike;
  audioSession?: AudioSessionLike | null;
  isSecureContext?: boolean;
}

const MIN_DB = -60;

export function computeRmsLevel(samples: ArrayLike<number>): number {
  const length = samples.length;
  if (length === 0) return 0;

  let sumSq = 0;
  for (let i = 0; i < length; i += 1) {
    const value = samples[i];
    sumSq += value * value;
  }
  return Math.sqrt(sumSq / length);
}

export function rmsToDecibels(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return MIN_DB;
  const db = 20 * Math.log10(rms);
  return Math.max(MIN_DB, Math.min(0, db));
}

export function rmsToMeterPercent(rms: number): number {
  const db = rmsToDecibels(rms);
  const normalized = (db - MIN_DB) / (0 - MIN_DB);
  return Math.max(0, Math.min(100, Math.round(normalized * 100)));
}

function createNamedError(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

function isRecoverableConstraintError(err: unknown): boolean {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  return (
    name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError'
  );
}

function defaultCreateAudioContext(): DiagnosticAudioContextLike {
  const AudioCtxCtor =
    typeof window !== 'undefined'
      ? window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      : undefined;

  if (!AudioCtxCtor) {
    throw createNamedError(
      'NotFoundError',
      'Web Audio API (AudioContext) is unavailable in this browser.'
    );
  }
  return new AudioCtxCtor() as unknown as DiagnosticAudioContextLike;
}

function resolveNavigatorAudioSession(): AudioSessionLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { audioSession?: AudioSessionLike };
  return nav.audioSession ?? null;
}

function resolveMediaDevices(
  override: MediaDevicesLike | null | undefined,
  isSecureContextOverride: boolean | undefined
): MediaDevicesLike {
  if (override) return override;

  const secure =
    isSecureContextOverride ??
    (typeof globalThis.isSecureContext === 'boolean'
      ? globalThis.isSecureContext
      : true);

  if (!secure) {
    throw createNamedError(
      'SecurityError',
      'Microphone access requires HTTPS (secure context).'
    );
  }

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (!nav?.mediaDevices || typeof nav.mediaDevices.getUserMedia !== 'function') {
    throw createNamedError(
      'NotFoundError',
      'Microphone API (navigator.mediaDevices.getUserMedia) is unavailable.'
    );
  }
  return nav.mediaDevices;
}

export async function openMicrophoneMeter(
  options: OpenMicrophoneMeterOptions = {}
): Promise<MicrophoneMeterHandle> {
  const {
    fftSize = 2048,
    session = null,
    createAudioContext = defaultCreateAudioContext,
  } = options;

  if (session?.signal.aborted) {
    throw createNamedError('AbortError', 'Station session was aborted.');
  }

  const audioSession =
    options.audioSession !== undefined
      ? options.audioSession
      : resolveNavigatorAudioSession();
  if (audioSession) {
    try {
      audioSession.type = 'play-and-record';
    } catch {
      // Ignore readonly/unsupported audioSession environments.
    }
  }

  const mediaDevices = resolveMediaDevices(
    options.mediaDevices,
    options.isSecureContext
  );

  // Create and unlock AudioContext inside user gesture before/alongside mic acquisition.
  const audioCtx = createAudioContext();
  let stream: MediaStreamLike | null = null;
  let usedConstraintFallback = false;

  try {
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    try {
      stream = await mediaDevices.getUserMedia({
        video: false,
        audio: {
          echoCancellation: { ideal: false },
          noiseSuppression: { ideal: false },
          autoGainControl: { ideal: false },
        },
      });
    } catch (err) {
      if (!isRecoverableConstraintError(err)) {
        throw err;
      }
      usedConstraintFallback = true;
      stream = await mediaDevices.getUserMedia({
        video: false,
        audio: true,
      });
    }

    if (session?.signal.aborted) {
      throw createNamedError('AbortError', 'Station session was aborted.');
    }
  } catch (err) {
    stopMediaStream(stream);
    if (audioCtx.state !== 'closed') {
      void Promise.resolve(audioCtx.close()).catch(() => {});
    }
    throw err;
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = fftSize;

  // CRITICAL: Connect ONLY source -> analyser, NEVER to audioCtx.destination (prevents acoustic feedback).
  source.connect(analyser);

  const floatBuffer = new Float32Array(fftSize);
  const byteBuffer = new Uint8Array(fftSize);

  let stopped = false;
  let unregisterStream: (() => void) | null = null;
  let unregisterAudio: (() => void) | null = null;
  let unregisterNodes: (() => void) | null = null;

  const disconnectNodes = () => {
    try {
      source.disconnect?.();
    } catch {
      // ignore
    }
    try {
      analyser.disconnect?.();
    } catch {
      // ignore
    }
  };

  if (session) {
    unregisterAudio = session.registerAudioContext(audioCtx);
    unregisterStream = session.registerMediaStream(stream);
    unregisterNodes = session.registerTeardown(disconnectNodes);
  }

  const stop = () => {
    if (stopped) return;
    stopped = true;
    unregisterNodes?.();
    unregisterStream?.();
    unregisterAudio?.();
    unregisterNodes = null;
    unregisterStream = null;
    unregisterAudio = null;

    disconnectNodes();
    stopMediaStream(stream);
    if (audioCtx.state !== 'closed') {
      void Promise.resolve(audioCtx.close()).catch(() => {});
    }
  };

  return {
    usedConstraintFallback,
    isolatedFromOutput: true,
    readLevel(): MicrophoneMeterReading {
      if (typeof analyser.getFloatTimeDomainData === 'function') {
        analyser.getFloatTimeDomainData(floatBuffer);
        const rms = computeRmsLevel(floatBuffer);
        return {
          rms,
          decibels: rmsToDecibels(rms),
          percent: rmsToMeterPercent(rms),
          usedFloatFallback: false,
        };
      }

      analyser.getByteTimeDomainData(byteBuffer);
      for (let i = 0; i < byteBuffer.length; i += 1) {
        floatBuffer[i] = (byteBuffer[i] - 128) / 128;
      }
      const rms = computeRmsLevel(floatBuffer);
      return {
        rms,
        decibels: rmsToDecibels(rms),
        percent: rmsToMeterPercent(rms),
        usedFloatFallback: true,
      };
    },
    stop,
  };
}
