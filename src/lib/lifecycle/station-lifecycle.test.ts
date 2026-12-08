import { describe, expect, it, vi } from 'vitest';
import {
  StationCoordinator,
  StationLifecycleController,
} from './station-lifecycle';

describe('StationLifecycleController — resource teardown & state transitions', () => {
  it('starts a Station and tears down all registered resources in reverse order on stop even if one throws', async () => {
    const cancelFrame = vi.fn();
    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('superpower', {
      coordinator,
      cancelAnimationFrame: cancelFrame,
    });

    const events: string[] = [];
    const trackA = { stop: vi.fn(() => events.push('trackA.stop')) };
    const trackB = { stop: vi.fn(() => events.push('trackB.stop')) };
    const stream = { getTracks: () => [trackA, trackB] };
    const videoEl: { srcObject: unknown } = { srcObject: stream };
    const task = { close: vi.fn(() => events.push('task.close')) };
    const failingTask = {
      close: vi.fn(() => {
        events.push('failingTask.close');
        throw new Error('already disposed');
      }),
    };
    const audioCtx = {
      state: 'running',
      close: vi.fn(() => {
        events.push('audio.close');
        return Promise.resolve();
      }),
    };

    expect(controller.getSnapshot().phase).toBe('idle');

    await controller.start(async (session) => {
      session.registerAudioContext(audioCtx);
      session.registerMediaStream(stream, videoEl);
      session.registerCloseable(failingTask);
      session.registerCloseable(task);
      session.registerAnimationFrame(42);
      session.registerTeardown(() => events.push('custom.cleanup'));
    });

    expect(controller.getSnapshot().phase).toBe('active');

    controller.stop();

    expect(controller.getSnapshot().phase).toBe('stopped');
    expect(cancelFrame).toHaveBeenCalledTimes(1);
    expect(cancelFrame).toHaveBeenCalledWith(42);
    expect(trackA.stop).toHaveBeenCalledTimes(1);
    expect(trackB.stop).toHaveBeenCalledTimes(1);
    expect(videoEl.srcObject).toBeNull();
    expect(task.close).toHaveBeenCalledTimes(1);
    expect(failingTask.close).toHaveBeenCalledTimes(1);
    expect(audioCtx.close).toHaveBeenCalledTimes(1);
    // LIFO teardown guarantees animation/custom cleanup happen before closing tasks/tracks/audio
    expect(events).toEqual([
      'custom.cleanup',
      'task.close',
      'failingTask.close',
      'trackA.stop',
      'trackB.stop',
      'audio.close',
    ]);

    // Idempotent second stop does not double-invoke teardowns
    controller.stop();
    expect(task.close).toHaveBeenCalledTimes(1);
    expect(trackA.stop).toHaveBeenCalledTimes(1);
  });

  it('enforces a strict single active Station by tearing down the previous Station when a new one starts', async () => {
    const coordinator = new StationCoordinator();
    const superpower = new StationLifecycleController('superpower', {
      coordinator,
    });
    const rebelShadow = new StationLifecycleController('rebel-shadow', {
      coordinator,
    });

    const superpowerTrack = { stop: vi.fn() };
    const superpowerTask = { close: vi.fn() };

    await superpower.start((session) => {
      session.registerMediaStream({ getTracks: () => [superpowerTrack] });
      session.registerCloseable(superpowerTask);
    });
    expect(coordinator.getActiveStationId()).toBe('superpower');

    await rebelShadow.start(() => {});

    expect(superpower.getSnapshot().phase).toBe('stopped');
    expect(superpowerTrack.stop).toHaveBeenCalledTimes(1);
    expect(superpowerTask.close).toHaveBeenCalledTimes(1);
    expect(rebelShadow.getSnapshot().phase).toBe('active');
    expect(coordinator.getActiveStationId()).toBe('rebel-shadow');
  });

  it('immediately cleans up resources registered by an aborted in-flight start after exit', async () => {
    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('avatar', { coordinator });

    let finishLoading!: () => void;
    const lateTrack = { stop: vi.fn() };
    const lateTask = { close: vi.fn() };
    let observedAborted = false;

    const startPromise = controller.start(async (session) => {
      await new Promise<void>((resolve) => {
        finishLoading = resolve;
      });
      observedAborted = session.signal.aborted;
      session.registerMediaStream({ getTracks: () => [lateTrack] });
      session.registerCloseable(lateTask);
    });

    controller.stop();
    finishLoading();
    await startPromise;

    expect(observedAborted).toBe(true);
    expect(lateTrack.stop).toHaveBeenCalledTimes(1);
    expect(lateTask.close).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().phase).toBe('stopped');
  });

  it('pauses and cleans up on visibilitychange or WebGL context loss, and recovers cleanly via resume()', async () => {
    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('rebel-shadow', {
      coordinator,
    });

    // Ignoring visibility hidden while still idle
    controller.handleVisibilityChange('hidden');
    expect(controller.getSnapshot().phase).toBe('idle');

    const closeCalls: number[] = [];
    let startCount = 0;

    await controller.start((session) => {
      const run = ++startCount;
      session.registerCloseable({ close: () => closeCalls.push(run) });
    });
    expect(controller.getSnapshot().phase).toBe('active');

    controller.handleVisibilityChange('hidden');
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'paused',
      pauseReason: 'visibility',
    });
    expect(closeCalls).toEqual([1]);

    await controller.resume();
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'active',
      pauseReason: null,
    });
    expect(startCount).toBe(2);

    controller.handleWebGLContextLost();
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'paused',
      pauseReason: 'webgl-context-lost',
    });
    expect(closeCalls).toEqual([1, 2]);

    await controller.resume();
    expect(controller.getSnapshot().phase).toBe('active');
    expect(startCount).toBe(3);
  });

  it('classifies permission-denied errors and tears down partially acquired resources', async () => {
    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('voice', { coordinator });
    const partialAudio = { state: 'running', close: vi.fn() };

    await controller.start(async (session) => {
      session.registerAudioContext(partialAudio);
      const err = new Error('User denied microphone');
      err.name = 'NotAllowedError';
      throw err;
    });

    expect(partialAudio.close).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'error',
      error: {
        kind: 'permission-denied',
      },
    });
    expect(coordinator.getActiveStationId()).toBeNull();
  });

  it('allows unregistering resources that were already disposed during a frame', async () => {
    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('rebel-shadow', {
      coordinator,
    });
    const evictedBitmap = { close: vi.fn() };

    await controller.start((session) => {
      const unregister = session.registerCloseable(evictedBitmap);
      evictedBitmap.close();
      unregister();
    });

    controller.stop();
    expect(evictedBitmap.close).toHaveBeenCalledTimes(1);
  });
});
