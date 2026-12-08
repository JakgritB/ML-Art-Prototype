import { describe, expect, it, vi } from 'vitest';
import {
  StationCoordinator,
  StationLifecycleController,
} from '@/lib/lifecycle/station-lifecycle';
import {
  openVoiceAudioCapture,
  type VoiceAudioAnalyserLike,
  type VoiceAudioContextLike,
} from './audio-capture';

function createFakeVoiceAudioContext(options: {
  sampleRate?: number;
  floatSamples?: number[];
  byteSamples?: number[];
  omitFloatMethod?: boolean;
}) {
  const destination = { kind: 'speaker-destination' };
  const sourceConnect = vi.fn();
  const sourceDisconnect = vi.fn();
  const analyserConnect = vi.fn();
  const analyserDisconnect = vi.fn();

  const analyser: VoiceAudioAnalyserLike = {
    fftSize: 2048,
    smoothingTimeConstant: 0.8,
    connect: analyserConnect,
    disconnect: analyserDisconnect,
    getByteTimeDomainData(target: Uint8Array) {
      const vals = options.byteSamples ?? [];
      for (let i = 0; i < target.length; i += 1) {
        target[i] = vals[i % Math.max(1, vals.length)] ?? 128;
      }
    },
    ...(options.omitFloatMethod
      ? {}
      : {
          getFloatTimeDomainData(target: Float32Array) {
            const vals = options.floatSamples ?? [];
            for (let i = 0; i < target.length; i += 1) {
              target[i] = vals[i % Math.max(1, vals.length)] ?? 0;
            }
          },
        }),
  };

  let state = 'suspended';
  const resume = vi.fn(async () => {
    state = 'running';
  });
  const close = vi.fn(async () => {
    state = 'closed';
  });

  const ctx: VoiceAudioContextLike = {
    get state() {
      return state;
    },
    sampleRate: options.sampleRate ?? 48_000,
    destination,
    resume,
    close,
    createAnalyser: () => analyser,
    createMediaStreamSource: () => ({
      connect: sourceConnect,
      disconnect: sourceDisconnect,
    }),
  };

  return {
    ctx,
    analyser,
    destination,
    sourceConnect,
    sourceDisconnect,
    analyserConnect,
    analyserDisconnect,
    resume,
    close,
  };
}

describe('Voice Audio Capture Adapter — Hardware Sensor Seam', () => {
  it('unlocks AudioContext, configures play-and-record audioSession, disables hardware DSP with ideal constraints, NEVER connects to destination, and cleans up via StationLifecycleController', async () => {
    const micTrack = { stop: vi.fn() };
    const stream = { getTracks: () => [micTrack] };
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    const fakeAudio = createFakeVoiceAudioContext({
      sampleRate: 44_100,
      floatSamples: [0.5, -0.25, 0.25, -0.5],
    });
    const audioSession = { type: 'ambient' };

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('voice', { coordinator });
    let capture: Awaited<ReturnType<typeof openVoiceAudioCapture>> | null = null;

    await controller.start(async (session) => {
      capture = await openVoiceAudioCapture({
        fftSize: 1024,
        session,
        mediaDevices: { getUserMedia },
        createAudioContext: () => fakeAudio.ctx,
        audioSession,
        isSecureContext: true,
      });
    });

    expect(fakeAudio.resume).toHaveBeenCalledTimes(1);
    expect(audioSession.type).toBe('play-and-record');
    expect(getUserMedia).toHaveBeenCalledWith({
      video: false,
      audio: {
        echoCancellation: { ideal: false },
        noiseSuppression: { ideal: false },
        autoGainControl: { ideal: false },
      },
    });

    // CRITICAL: Acoustic feedback prevention — never route mic to speaker output
    expect(fakeAudio.sourceConnect).toHaveBeenCalledTimes(1);
    expect(fakeAudio.sourceConnect).toHaveBeenCalledWith(fakeAudio.analyser);
    expect(fakeAudio.sourceConnect).not.toHaveBeenCalledWith(
      fakeAudio.destination
    );
    expect(fakeAudio.analyserConnect).not.toHaveBeenCalled();

    expect(capture!.isolatedFromOutput).toBe(true);
    expect(capture!.sampleRate).toBe(44_100);
    expect(capture!.fftSize).toBe(1024);

    const read = capture!.readSamples();
    expect(read.usedByteFallback).toBe(false);
    expect(read.sampleRate).toBe(44_100);
    expect(read.samples.length).toBe(1024);
    expect(read.samples[0]).toBeCloseTo(0.5, 5);
    expect(read.samples[1]).toBeCloseTo(-0.25, 5);

    controller.stop();
    expect(fakeAudio.sourceDisconnect).toHaveBeenCalledTimes(1);
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(fakeAudio.close).toHaveBeenCalledTimes(1);
  });

  it('automatically falls back to getByteTimeDomainData and { audio: true } on older Safari / OverconstrainedError', async () => {
    const micTrack = { stop: vi.fn() };
    const stream = { getTracks: () => [micTrack] };
    const err = new Error('Constraint unsupported');
    err.name = 'OverconstrainedError';

    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce(stream);

    // 192 -> (192-128)/128 = 0.5, 64 -> -0.5
    const fakeAudio = createFakeVoiceAudioContext({
      byteSamples: [192, 64],
      omitFloatMethod: true,
    });

    const capture = await openVoiceAudioCapture({
      fftSize: 512,
      mediaDevices: { getUserMedia },
      createAudioContext: () => fakeAudio.ctx,
      isSecureContext: true,
    });

    expect(capture.usedConstraintFallback).toBe(true);
    expect(getUserMedia).toHaveBeenNthCalledWith(2, {
      video: false,
      audio: true,
    });

    const read = capture.readSamples();
    expect(read.usedByteFallback).toBe(true);
    expect(read.samples.length).toBe(512);
    expect(read.samples[0]).toBeCloseTo(0.5, 4);
    expect(read.samples[1]).toBeCloseTo(-0.5, 4);

    capture.stop();
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(fakeAudio.close).toHaveBeenCalledTimes(1);
  });

  it('immediately releases mic tracks and closes AudioContext if the session aborts while awaiting getUserMedia', async () => {
    const micTrack = { stop: vi.fn() };
    const stream = { getTracks: () => [micTrack] };
    const fakeAudio = createFakeVoiceAudioContext({ floatSamples: [0] });

    let resolveMic!: (s: typeof stream) => void;
    const getUserMedia = vi.fn(
      () =>
        new Promise<typeof stream>((resolve) => {
          resolveMic = resolve;
        })
    );

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('voice', { coordinator });
    let capturedError: unknown = null;

    const startPromise = controller.start(async (session) => {
      try {
        await openVoiceAudioCapture({
          session,
          mediaDevices: { getUserMedia },
          createAudioContext: () => fakeAudio.ctx,
          isSecureContext: true,
        });
      } catch (err) {
        capturedError = err;
        throw err;
      }
    });

    // Abort station before getUserMedia resolves
    await Promise.resolve();
    controller.stop();
    resolveMic(stream);
    await startPromise;

    expect((capturedError as Error)?.name).toBe('AbortError');
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(fakeAudio.close).toHaveBeenCalledTimes(1);
  });
});
