import type {
  AudioContextLike,
  MediaStreamLike,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import { stopMediaStream, type MediaDevicesLike } from '@/lib/vision/camera';

export interface VoiceAudioSourceNodeLike {
  connect(destination: unknown): void;
  disconnect?(): void;
}

export interface VoiceAudioAnalyserLike {
  fftSize: number;
  smoothingTimeConstant?: number;
  connect?(destination: unknown): void;
  disconnect?(): void;
  getFloatTimeDomainData?(array: Float32Array<ArrayBuffer>): void;
  getByteTimeDomainData(array: Uint8Array<ArrayBuffer>): void;
}

export interface VoiceAudioContextLike extends AudioContextLike {
  readonly sampleRate?: number;
  readonly destination?: unknown;
  resume(): Promise<void>;
  createAnalyser(): VoiceAudioAnalyserLike;
  createMediaStreamSource(stream: MediaStreamLike): VoiceAudioSourceNodeLike;
}

export interface VoiceAudioSessionLike {
  type: string;
}

export interface VoiceSampleReadResult {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly usedByteFallback: boolean;
}

export interface VoiceAudioCaptureHandle {
  readonly sampleRate: number;
  readonly fftSize: number;
  readonly usedConstraintFallback: boolean;
  readonly isolatedFromOutput: true;
  readSamples(): VoiceSampleReadResult;
  stop(): void;
}

export interface OpenVoiceAudioCaptureOptions {
  readonly fftSize?: number;
  readonly deviceId?: string;
  readonly session?: StationSessionHandle | null;
  readonly mediaDevices?: MediaDevicesLike | null;
  readonly createAudioContext?: () => VoiceAudioContextLike;
  readonly audioSession?: VoiceAudioSessionLike | null;
  readonly isSecureContext?: boolean;
}

export interface AudioInputDeviceOption {
  readonly deviceId: string;
  readonly label: string;
}

export async function listAudioInputDevices(): Promise<readonly AudioInputDeviceOption[]> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput' && d.deviceId)
      .map((d, index) => ({
        deviceId: d.deviceId,
        label: d.label?.trim() || `ไมโครโฟน ${index + 1}`,
      }));
  } catch {
    return [];
  }
}

const DEFAULT_FFT_SIZE = 2048;
const DEFAULT_SAMPLE_RATE = 48_000;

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

function defaultCreateAudioContext(): VoiceAudioContextLike {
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
  return new AudioCtxCtor() as unknown as VoiceAudioContextLike;
}

function resolveNavigatorAudioSession(): VoiceAudioSessionLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    audioSession?: VoiceAudioSessionLike;
  };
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
  if (
    !nav?.mediaDevices ||
    typeof nav.mediaDevices.getUserMedia !== 'function'
  ) {
    throw createNamedError(
      'NotFoundError',
      'Microphone API (navigator.mediaDevices.getUserMedia) is unavailable.'
    );
  }
  return nav.mediaDevices;
}

export async function openVoiceAudioCapture(
  options: OpenVoiceAudioCaptureOptions = {}
): Promise<VoiceAudioCaptureHandle> {
  const {
    fftSize = DEFAULT_FFT_SIZE,
    deviceId,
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
      // Ignore readonly/unsupported audioSession implementations.
    }
  }

  const mediaDevices = resolveMediaDevices(
    options.mediaDevices,
    options.isSecureContext
  );

  // Create and unlock AudioContext strictly within the user-gesture start call.
  const audioCtx = createAudioContext();
  let stream: MediaStreamLike | null = null;
  let usedConstraintFallback = false;

  try {
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    try {
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: { ideal: false },
        noiseSuppression: { ideal: false },
        autoGainControl: { ideal: true },
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      };
      stream = await mediaDevices.getUserMedia({
        video: false,
        audio: audioConstraints,
      });
    } catch (err) {
      if (!isRecoverableConstraintError(err)) {
        throw err;
      }
      if (session?.signal.aborted) {
        throw createNamedError('AbortError', 'Station session was aborted.');
      }
      usedConstraintFallback = true;
      stream = await mediaDevices.getUserMedia({
        video: false,
        audio: deviceId ? { deviceId: { ideal: deviceId } } : true,
      });
    }

    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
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
  if ('smoothingTimeConstant' in analyser) {
    analyser.smoothingTimeConstant = 0.25;
  }

  // CRITICAL: Route strictly source -> analyser and NEVER to audioCtx.destination
  // so rehearsal room acoustic feedback howl is impossible.
  source.connect(analyser);

  const sampleRate =
    typeof audioCtx.sampleRate === 'number' && audioCtx.sampleRate > 0
      ? audioCtx.sampleRate
      : DEFAULT_SAMPLE_RATE;

  const floatBuffer = new Float32Array(fftSize);
  const byteBuffer = new Uint8Array(fftSize);

  let stopped = false;
  let unregisterNodes: (() => void) | null = null;
  let unregisterStream: (() => void) | null = null;
  let unregisterAudio: (() => void) | null = null;

  const disconnectNodes = () => {
    try {
      source.disconnect?.();
    } catch {
      // ignore disconnect errors during teardown
    }
    try {
      analyser.disconnect?.();
    } catch {
      // ignore disconnect errors during teardown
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
    sampleRate,
    fftSize,
    usedConstraintFallback,
    isolatedFromOutput: true,
    readSamples(): VoiceSampleReadResult {
      if (typeof analyser.getFloatTimeDomainData === 'function') {
        analyser.getFloatTimeDomainData(floatBuffer);
        return {
          samples: floatBuffer,
          sampleRate,
          usedByteFallback: false,
        };
      }

      analyser.getByteTimeDomainData(byteBuffer);
      for (let i = 0; i < byteBuffer.length; i += 1) {
        floatBuffer[i] = (byteBuffer[i] - 128) / 128;
      }
      return {
        samples: floatBuffer,
        sampleRate,
        usedByteFallback: true,
      };
    },
    stop,
  };
}
