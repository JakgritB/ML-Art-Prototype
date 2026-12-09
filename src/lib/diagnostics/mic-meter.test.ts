import { describe, expect, it, vi } from 'vitest';
import {
  StationCoordinator,
  StationLifecycleController,
} from '@/lib/lifecycle/station-lifecycle';
import {
  computeRmsLevel,
  openMicrophoneMeter,
  rmsToDecibels,
  type AudioAnalyserLike,
  type DiagnosticAudioContextLike,
} from './mic-meter';

function createFakeAudioContext(options: {
  floatSamples?: number[];
  byteSamples?: number[];
  omitFloatMethod?: boolean;
}) {
  const destination = { kind: 'speaker-destination' };
  const sourceConnect = vi.fn();
  const sourceDisconnect = vi.fn();
  const analyserConnect = vi.fn();
  const analyserDisconnect = vi.fn();

  const analyser: AudioAnalyserLike = {
    fftSize: 2048,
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

  const ctx: DiagnosticAudioContextLike = {
    get state() {
      return state;
    },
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

describe('Microphone AnalyserNode Meter — Hardware Sensor Seam', () => {
  it('computes accurate RMS and dB levels from audio buffers', () => {
    expect(computeRmsLevel(new Float32Array([0, 0, 0, 0]))).toBe(0);
    expect(computeRmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(
      0.5,
      5
    );
    expect(rmsToDecibels(1)).toBeCloseTo(0, 5);
    expect(rmsToDecibels(0.1)).toBeCloseTo(-20, 4);
    expect(rmsToDecibels(0)).toBe(-60);
  });

  it('unlocks AudioContext, isolates mic from speaker destination, sets audioSession, and tears down cleanly via StationLifecycleController', async () => {
    const micTrack = { stop: vi.fn() };
    const stream = { getTracks: () => [micTrack] };
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    const fakeAudio = createFakeAudioContext({
      floatSamples: [0.25, -0.25, 0.25, -0.25],
    });
    const audioSession = { type: 'ambient' };

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('ipad-check', {
      coordinator,
    });

    let meterHandle: Awaited<ReturnType<typeof openMicrophoneMeter>> | null = null;

    await controller.start(async (session) => {
      meterHandle = await openMicrophoneMeter({
        session,
        mediaDevices: { getUserMedia },
        createAudioContext: () => fakeAudio.ctx,
        audioSession,
        isSecureContext: true,
      });
    });

    expect(fakeAudio.resume).toHaveBeenCalledTimes(1);
    expect(audioSession.type).toBe('play-and-record');
    // Source connects ONLY to AnalyserNode, NEVER to speaker destination
    expect(fakeAudio.sourceConnect).toHaveBeenCalledTimes(1);
    expect(fakeAudio.sourceConnect).toHaveBeenCalledWith(fakeAudio.analyser);
    expect(fakeAudio.sourceConnect).not.toHaveBeenCalledWith(
      fakeAudio.destination
    );
    expect(fakeAudio.analyserConnect).not.toHaveBeenCalled();

    const reading = meterHandle!.readLevel();
    expect(reading.rms).toBeCloseTo(0.25, 4);
    expect(reading.usedFloatFallback).toBe(false);
    expect(reading.percent).toBeGreaterThan(0);

    controller.stop();
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(fakeAudio.close).toHaveBeenCalledTimes(1);
  });

  it('falls back to { audio: true } on OverconstrainedError and byte time-domain sampling when getFloatTimeDomainData is absent', async () => {
    const micTrack = { stop: vi.fn() };
    const stream = { getTracks: () => [micTrack] };
    const overconstrained = new Error('DSP constraints unsupported');
    overconstrained.name = 'OverconstrainedError';

    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(overconstrained)
      .mockResolvedValueOnce(stream);

    // Byte value 192 => (192 - 128) / 128 = 0.5
    const fakeAudio = createFakeAudioContext({
      byteSamples: [192, 64],
      omitFloatMethod: true,
    });

    const meter = await openMicrophoneMeter({
      mediaDevices: { getUserMedia },
      createAudioContext: () => fakeAudio.ctx,
      isSecureContext: true,
    });

    expect(meter.usedConstraintFallback).toBe(true);
    expect(getUserMedia).toHaveBeenNthCalledWith(2, {
      audio: true,
      video: false,
    });

    const reading = meter.readLevel();
    expect(reading.usedFloatFallback).toBe(true);
    expect(reading.rms).toBeCloseTo(0.5, 3);

    meter.stop();
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(fakeAudio.close).toHaveBeenCalledTimes(1);
  });
});
