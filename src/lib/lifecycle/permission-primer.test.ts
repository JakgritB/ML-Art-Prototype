import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isSessionPermissionPrimed,
  primeSessionMediaPermissions,
  resetSessionPermissionPrimer,
} from './permission-primer';

describe('Session Permission Primer', () => {
  beforeEach(() => {
    resetSessionPermissionPrimer();
  });

  it('requests camera and microphone together once per session and immediately stops every track', async () => {
    const videoStop = vi.fn();
    const audioStop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: videoStop }, { stop: audioStop }],
    });

    const first = await primeSessionMediaPermissions({
      mediaDevices: { getUserMedia },
      isSecureContext: true,
      facingMode: 'user',
    });

    expect(first).toEqual({
      attempted: true,
      alreadyPrimed: false,
      grantedBoth: true,
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: 'user' } },
      audio: true,
    });
    expect(videoStop).toHaveBeenCalledTimes(1);
    expect(audioStop).toHaveBeenCalledTimes(1);
    expect(isSessionPermissionPrimed()).toBe(true);

    // Subsequent Station starts in the same session do not re-prompt
    const second = await primeSessionMediaPermissions({
      mediaDevices: { getUserMedia },
      isSecureContext: true,
    });
    expect(second).toEqual({
      attempted: false,
      alreadyPrimed: true,
      grantedBoth: false,
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('fails non-fatally if microphone or camera permission is rejected during upfront priming', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new Error('NotAllowedError'));

    const res = await primeSessionMediaPermissions({
      mediaDevices: { getUserMedia },
      isSecureContext: true,
    });

    expect(res).toEqual({
      attempted: true,
      alreadyPrimed: false,
      grantedBoth: false,
    });
    expect(isSessionPermissionPrimed()).toBe(true);
  });
});
