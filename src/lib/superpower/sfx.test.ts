import { describe, expect, it, vi } from 'vitest';
import {
  StationCoordinator,
  StationLifecycleController,
} from '@/lib/lifecycle/station-lifecycle';
import {
  createSuperpowerSfx,
  type SuperpowerAudioContextLike,
} from './sfx';

function createFakeAudioContext() {
  const createdOscillators: Array<{
    type: OscillatorType;
    started: boolean;
    stopped: boolean;
  }> = [];
  const createdBufferSources: Array<{
    started: boolean;
    stopped: boolean;
  }> = [];
  const gainValues: number[] = [];

  const createParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      gainValues.push(val);
    }),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const masterGain = {
    gain: createParam(1),
    connect: vi.fn(),
    disconnect: vi.fn(),
  };

  let gainCreateCount = 0;

  const ctx: SuperpowerAudioContextLike & {
    state: string;
    resume: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  } = {
    state: 'suspended',
    currentTime: 1.0,
    sampleRate: 44100,
    destination: { kind: 'destination' },
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
    createGain: vi.fn(() => {
      gainCreateCount += 1;
      if (gainCreateCount === 1) return masterGain;
      return {
        gain: createParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }),
    createOscillator: vi.fn(() => {
      const record = {
        type: 'sine' as OscillatorType,
        started: false,
        stopped: false,
      };
      createdOscillators.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(val: OscillatorType) {
          record.type = val;
        },
        frequency: createParam(440),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          record.started = true;
        }),
        stop: vi.fn(() => {
          record.stopped = true;
        }),
      };
    }),
    createBiquadFilter: vi.fn(() => ({
      type: 'bandpass' as BiquadFilterType,
      frequency: createParam(1000),
      Q: createParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBuffer: vi.fn((_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => {
      const record = { started: false, stopped: false };
      createdBufferSources.push(record);
      return {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          record.started = true;
        }),
        stop: vi.fn(() => {
          record.stopped = true;
        }),
      };
    }),
  };

  return {
    ctx,
    masterGain,
    createdOscillators,
    createdBufferSources,
  };
}

describe('Superpower Web Audio SFX — Hardware Sensor & Lifecycle Seam', () => {
  it('registers AudioContext with StationSessionHandle, synthesizes all 5 superpower cues, honors mute toggle, and closes AudioContext on teardown', async () => {
    const fake = createFakeAudioContext();
    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('superpower', {
      coordinator,
    });

    const audioSession = { type: 'auto' };

    let sfx: ReturnType<typeof createSuperpowerSfx> | null = null;
    await controller.start((session) => {
      sfx = createSuperpowerSfx({
        session,
        createAudioContext: () => fake.ctx,
        audioSession,
      });
    });

    expect(sfx).not.toBeNull();
    expect(fake.ctx.resume).toHaveBeenCalledTimes(1);
    expect(audioSession.type).toBe('playback');

    // Trigger all 5 subtle cues
    sfx!.playOrbActivate(100);
    sfx!.playTrailSpark(200);
    sfx!.playChargeSwell(0.7, 300);
    sfx!.playShockwaveBurst(0.9, 400);
    sfx!.playLightningCrackle(500);

    expect(fake.createdOscillators.length).toBeGreaterThanOrEqual(4);
    expect(fake.createdOscillators.every((o) => o.started && o.stopped)).toBe(
      true
    );
    expect(fake.createdBufferSources.length).toBeGreaterThanOrEqual(2);
    expect(fake.createdBufferSources.every((b) => b.started && b.stopped)).toBe(
      true
    );

    // Muting silences master gain and prevents new oscillator/noise creation
    const oscBeforeMute = fake.createdOscillators.length;
    const bufBeforeMute = fake.createdBufferSources.length;
    sfx!.setMuted(true);
    expect(sfx!.isMuted()).toBe(true);
    expect(fake.masterGain.gain.setValueAtTime).toHaveBeenCalledWith(
      0,
      expect.any(Number)
    );

    sfx!.playOrbActivate(1000);
    sfx!.playShockwaveBurst(1, 1100);
    sfx!.playLightningCrackle(1200);
    expect(fake.createdOscillators.length).toBe(oscBeforeMute);
    expect(fake.createdBufferSources.length).toBe(bufBeforeMute);

    // Unmuting restores playback
    sfx!.setMuted(false);
    expect(sfx!.isMuted()).toBe(false);
    sfx!.playOrbActivate(1500);
    expect(fake.createdOscillators.length).toBeGreaterThan(oscBeforeMute);

    // Station teardown closes AudioContext cleanly
    controller.stop();
    expect(fake.ctx.close).toHaveBeenCalledTimes(1);
    expect(fake.ctx.state).toBe('closed');
  });
});
