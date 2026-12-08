import { describe, expect, it, vi } from 'vitest';
import {
  StationCoordinator,
  StationLifecycleController,
} from '@/lib/lifecycle/station-lifecycle';
import {
  createCameraController,
  getCameraDefaultsForDisplayMode,
  toggleFacingMode,
  type CameraVideoElementLike,
  type MediaDevicesLike,
} from './camera';

function createFakeVideo(): CameraVideoElementLike & {
  attributes: Record<string, string>;
  play: ReturnType<typeof vi.fn>;
} {
  const attributes: Record<string, string> = {};
  return {
    srcObject: null,
    autoplay: false,
    muted: false,
    playsInline: false,
    attributes,
    setAttribute(name: string, value: string) {
      attributes[name] = value;
    },
    play: vi.fn().mockResolvedValue(undefined),
  };
}

function createFakeStream(id: string) {
  const track = {
    id: `${id}-video-track`,
    readyState: 'live' as 'live' | 'ended',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
  };
  return {
    id,
    track,
    stream: {
      getTracks: () => [track],
    },
  };
}

describe('Camera Adapter — Hardware Sensor Seam', () => {
  it('opens with ideal facingMode, configures video with autoplay/playsinline/muted, and stops all tracks on lifecycle teardown', async () => {
    const fakeVideo = createFakeVideo();
    const front = createFakeStream('front');
    const getUserMedia = vi.fn().mockResolvedValue(front.stream);
    const mediaDevices: MediaDevicesLike = { getUserMedia };

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('superpower', {
      coordinator,
    });

    const camera = createCameraController({
      video: fakeVideo,
      mediaDevices,
      isSecureContext: true,
    });

    await controller.start(async (session) => {
      const result = await camera.open('user', { session });
      expect(result.facingMode).toBe('user');
      expect(result.usedFallback).toBe(false);
    });

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
    });
    expect(fakeVideo.autoplay).toBe(true);
    expect(fakeVideo.muted).toBe(true);
    expect(fakeVideo.playsInline).toBe(true);
    expect(fakeVideo.attributes.playsinline).toBe('');
    expect(fakeVideo.attributes.muted).toBe('');
    expect(fakeVideo.attributes.autoplay).toBe('');
    expect(fakeVideo.srcObject).toBe(front.stream);
    expect(fakeVideo.play).toHaveBeenCalledTimes(1);
    expect(camera.isActive()).toBe(true);

    controller.stop();

    expect(front.track.stop).toHaveBeenCalledTimes(1);
    expect(front.track.readyState).toBe('ended');
    expect(fakeVideo.srcObject).toBeNull();
    expect(camera.isActive()).toBe(false);
  });

  it('maps Display Mode defaults cleanly and toggles front/rear facingMode', () => {
    expect(getCameraDefaultsForDisplayMode('ipad')).toEqual({
      facingMode: 'user',
      mirror: true,
    });
    expect(getCameraDefaultsForDisplayMode('projector')).toEqual({
      facingMode: 'environment',
      mirror: false,
    });
    expect(toggleFacingMode('user')).toBe('environment');
    expect(toggleFacingMode('environment')).toBe('user');
  });

  it('falls back gracefully to { video: true, audio: false } on OverconstrainedError without masking NotAllowedError', async () => {
    const fakeVideo = createFakeVideo();
    const fallbackStream = createFakeStream('fallback');
    const overconstrained = new Error('Cannot satisfy facingMode');
    overconstrained.name = 'OverconstrainedError';

    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(overconstrained)
      .mockResolvedValueOnce(fallbackStream.stream);

    const camera = createCameraController({
      video: fakeVideo,
      mediaDevices: { getUserMedia },
      isSecureContext: true,
    });

    const result = await camera.open('environment');

    expect(result.usedFallback).toBe(true);
    expect(result.stream).toBe(fallbackStream.stream);
    expect(getUserMedia).toHaveBeenNthCalledWith(1, {
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
    });
    expect(getUserMedia).toHaveBeenNthCalledWith(2, {
      audio: false,
      video: true,
    });

    camera.stop();
    expect(fallbackStream.track.readyState).toBe('ended');

    // Permission denial must propagate immediately without fallback retry
    const denied = new Error('User denied camera');
    denied.name = 'NotAllowedError';
    const deniedGetUserMedia = vi.fn().mockRejectedValue(denied);
    const deniedCamera = createCameraController({
      mediaDevices: { getUserMedia: deniedGetUserMedia },
      isSecureContext: true,
    });

    await expect(deniedCamera.open('user')).rejects.toMatchObject({
      name: 'NotAllowedError',
    });
    expect(deniedGetUserMedia).toHaveBeenCalledTimes(1);
  });

  it('stops all tracks of the previous camera and clears video.srcObject BEFORE opening the next camera on switch', async () => {
    const events: string[] = [];
    const fakeVideo = createFakeVideo();
    const front = createFakeStream('front');
    const rear = createFakeStream('rear');

    front.track.stop.mockImplementation(() => {
      front.track.readyState = 'ended';
      events.push('front.stop');
    });

    let callIndex = 0;
    const getUserMedia = vi.fn(async () => {
      callIndex += 1;
      if (callIndex === 1) {
        events.push('open.front');
        return front.stream;
      }
      events.push(
        `open.rear:frontReadyState=${front.track.readyState}:srcObjectNull=${fakeVideo.srcObject === null}`
      );
      return rear.stream;
    });

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('superpower', {
      coordinator,
    });
    const camera = createCameraController({
      video: fakeVideo,
      mediaDevices: { getUserMedia },
      isSecureContext: true,
    });

    await controller.start(async (session) => {
      await camera.open('user', { session });
    });

    const switched = await camera.toggleFacingMode();
    expect(switched.facingMode).toBe('environment');
    expect(camera.getFacingMode()).toBe('environment');
    expect(events).toEqual([
      'open.front',
      'front.stop',
      'open.rear:frontReadyState=ended:srcObjectNull=true',
    ]);
    expect(fakeVideo.srcObject).toBe(rear.stream);

    controller.stop();
    expect(front.track.stop).toHaveBeenCalledTimes(1);
    expect(rear.track.stop).toHaveBeenCalledTimes(1);
    expect(rear.track.readyState).toBe('ended');
    expect(fakeVideo.srcObject).toBeNull();
  });

  it('stops late-arriving camera tracks if the Station session aborts while getUserMedia is pending', async () => {
    const fakeVideo = createFakeVideo();
    const late = createFakeStream('late');
    let resolveMedia!: (stream: typeof late.stream) => void;
    const getUserMedia = vi.fn(
      () =>
        new Promise<typeof late.stream>((resolve) => {
          resolveMedia = resolve;
        })
    );

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('rebel-shadow', {
      coordinator,
    });
    const camera = createCameraController({
      video: fakeVideo,
      mediaDevices: { getUserMedia },
      isSecureContext: true,
    });

    const startPromise = controller.start(async (session) => {
      await camera.open('user', { session });
    });

    controller.stop();
    resolveMedia(late.stream);
    await startPromise;

    expect(late.track.stop).toHaveBeenCalledTimes(1);
    expect(late.track.readyState).toBe('ended');
    expect(fakeVideo.srcObject).toBeNull();
    expect(camera.isActive()).toBe(false);
  });

  it('throws SecurityError when opened outside a secure HTTPS context', async () => {
    const camera = createCameraController({
      mediaDevices: null,
      isSecureContext: false,
    });

    await expect(camera.open('user')).rejects.toMatchObject({
      name: 'SecurityError',
    });
  });
});
