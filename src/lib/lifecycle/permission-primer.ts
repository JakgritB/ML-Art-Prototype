import { stopMediaStream, type MediaDevicesLike } from '@/lib/vision/camera';

export interface PrimePermissionsOptions {
  readonly mediaDevices?: MediaDevicesLike | null;
  readonly isSecureContext?: boolean;
  readonly facingMode?: 'user' | 'environment';
}

export interface PrimePermissionsResult {
  readonly attempted: boolean;
  readonly alreadyPrimed: boolean;
  readonly grantedBoth: boolean;
}

let sessionPrimed = false;

export function isSessionPermissionPrimed(): boolean {
  return sessionPrimed;
}

export function resetSessionPermissionPrimer(): void {
  sessionPrimed = false;
}

/**
 * Requests camera + microphone permissions together once per browser session,
 * then immediately stops all tracks so the browser caches both grants without
 * holding hardware open across Stations (per ADR-0001).
 */
export async function primeSessionMediaPermissions(
  options: PrimePermissionsOptions = {}
): Promise<PrimePermissionsResult> {
  if (sessionPrimed) {
    return { attempted: false, alreadyPrimed: true, grantedBoth: false };
  }

  const secure =
    options.isSecureContext ??
    (typeof globalThis.isSecureContext === 'boolean'
      ? globalThis.isSecureContext
      : true);

  const mediaDevices =
    options.mediaDevices !== undefined
      ? options.mediaDevices
      : typeof navigator !== 'undefined'
        ? (navigator.mediaDevices as MediaDevicesLike | undefined)
        : undefined;

  if (!secure || !mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    return { attempted: false, alreadyPrimed: false, grantedBoth: false };
  }

  sessionPrimed = true;

  try {
    const stream = await mediaDevices.getUserMedia({
      video: options.facingMode
        ? { facingMode: { ideal: options.facingMode } }
        : true,
      audio: true,
    });
    stopMediaStream(stream);
    return { attempted: true, alreadyPrimed: false, grantedBoth: true };
  } catch {
    // Non-fatal: the active Station's own camera/audio starter will handle
    // video-only fallback or surface permission-denied errors cleanly.
    return { attempted: true, alreadyPrimed: false, grantedBoth: false };
  }
}
