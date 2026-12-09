import type {
  DisplayMode,
  PreferredFacingMode,
} from '@/lib/display-mode/display-mode';
import type {
  MediaStreamLike,
  StationSessionHandle,
  VideoSrcObjectLike,
} from '@/lib/lifecycle/station-lifecycle';

export const DEFAULT_CAMERA_WIDTH = 640;
export const DEFAULT_CAMERA_HEIGHT = 480;

/**
 * WebKit-safe hidden `<video>` utility classes for iPadOS Safari.
 * Keeping the video inside the viewport with non-zero opacity behind the stage
 * prevents Safari from culling/freezing hardware video decoding in Projector Mode.
 */
export const HIDDEN_CAMERA_VIDEO_CLASS =
  'pointer-events-none fixed top-0 left-0 -z-10 h-2 w-2 opacity-[0.001]';

export interface MediaDevicesLike {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStreamLike>;
}

export interface CameraVideoElementLike extends VideoSrcObjectLike {
  autoplay: boolean;
  muted: boolean;
  playsInline?: boolean;
  setAttribute(name: string, value: string): void;
  play?: () => Promise<void> | void;
  pause?: () => void;
  readonly videoWidth?: number;
  readonly videoHeight?: number;
  readonly currentTime?: number;
  readonly readyState?: number;
}

export interface CameraDefaults {
  readonly facingMode: PreferredFacingMode;
  readonly mirror: boolean;
}

export interface CameraControllerOptions {
  video?: CameraVideoElementLike | null;
  width?: number;
  height?: number;
  mediaDevices?: MediaDevicesLike | null;
  isSecureContext?: boolean;
  initialFacingMode?: PreferredFacingMode;
}

export interface CameraOpenCallOptions {
  session?: StationSessionHandle | null;
  video?: CameraVideoElementLike | null;
  width?: number;
  height?: number;
}

export interface CameraOpenResult {
  readonly stream: MediaStreamLike;
  readonly facingMode: PreferredFacingMode;
  readonly usedFallback: boolean;
  stop(): void;
}

export interface CameraController {
  open(
    facingMode?: PreferredFacingMode,
    options?: CameraOpenCallOptions
  ): Promise<CameraOpenResult>;
  switchFacingMode(
    facingMode: PreferredFacingMode,
    options?: CameraOpenCallOptions
  ): Promise<CameraOpenResult>;
  toggleFacingMode(
    options?: CameraOpenCallOptions
  ): Promise<CameraOpenResult>;
  setVideoElement(video: CameraVideoElementLike | null): void;
  stop(): void;
  getFacingMode(): PreferredFacingMode;
  getStream(): MediaStreamLike | null;
  isActive(): boolean;
}

export function getCameraDefaultsForDisplayMode(
  displayMode: DisplayMode
): CameraDefaults {
  if (displayMode === 'projector') {
    return {
      facingMode: 'user',
      mirror: false,
    };
  }
  return {
    facingMode: 'user',
    mirror: true,
  };
}

export function toggleFacingMode(
  current: PreferredFacingMode
): PreferredFacingMode {
  return current === 'user' ? 'environment' : 'user';
}

export function prepareCameraVideoElement(
  video: CameraVideoElementLike
): void {
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('autoplay', '');
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
}

export function stopMediaStream(
  stream: MediaStreamLike | null | undefined,
  video?: VideoSrcObjectLike | null
): void {
  if (stream) {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Continue stopping remaining tracks even if one track throws.
      }
    }
  }
  if (video) {
    video.srcObject = null;
  }
}

function createNamedError(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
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
      'Camera access requires HTTPS (secure context).'
    );
  }

  const nav =
    typeof navigator !== 'undefined' ? navigator : undefined;
  if (!nav?.mediaDevices || typeof nav.mediaDevices.getUserMedia !== 'function') {
    throw createNamedError(
      'NotFoundError',
      'Camera API (navigator.mediaDevices.getUserMedia) is unavailable.'
    );
  }
  return nav.mediaDevices;
}

function isRecoverableConstraintError(err: unknown): boolean {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  return (
    name === 'OverconstrainedError' ||
    name === 'ConstraintNotSatisfiedError' ||
    name === 'NotFoundError'
  );
}

export function createCameraController(
  options: CameraControllerOptions = {}
): CameraController {
  let currentVideo: CameraVideoElementLike | null = options.video ?? null;
  let currentStream: MediaStreamLike | null = null;
  let currentFacingMode: PreferredFacingMode =
    options.initialFacingMode ?? 'user';
  let unregisterSessionTeardown: (() => void) | null = null;
  let activeSession: StationSessionHandle | null = null;
  let requestToken = 0;

  const stopInternal = () => {
    requestToken += 1;
    const unregister = unregisterSessionTeardown;
    unregisterSessionTeardown = null;
    if (unregister) {
      unregister();
    }

    const stream = currentStream;
    currentStream = null;
    stopMediaStream(stream, currentVideo);
  };

  const openInternal = async (
    facingMode?: PreferredFacingMode,
    callOptions: CameraOpenCallOptions = {}
  ): Promise<CameraOpenResult> => {
    const targetFacingMode = facingMode ?? currentFacingMode;
    if (callOptions.video !== undefined) {
      currentVideo = callOptions.video;
    }
    const session =
      callOptions.session !== undefined ? callOptions.session : activeSession;
    activeSession = session ?? null;

    // Always stop previous stream tracks and clear video.srcObject BEFORE opening a new stream.
    stopInternal();
    const token = ++requestToken;

    if (session?.signal.aborted) {
      throw createNamedError('AbortError', 'Station session was aborted.');
    }

    const mediaDevices = resolveMediaDevices(
      options.mediaDevices,
      options.isSecureContext
    );

    const width = callOptions.width ?? options.width ?? DEFAULT_CAMERA_WIDTH;
    const height = callOptions.height ?? options.height ?? DEFAULT_CAMERA_HEIGHT;

    let stream: MediaStreamLike;
    let usedFallback = false;

    try {
      stream = await mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: targetFacingMode },
          width: { ideal: width },
          height: { ideal: height },
        },
      });
    } catch (err) {
      if (!isRecoverableConstraintError(err)) {
        throw err;
      }
      if (token !== requestToken || session?.signal.aborted) {
        throw createNamedError('AbortError', 'Camera request was superseded.');
      }
      usedFallback = true;
      stream = await mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
    }

    if (token !== requestToken || session?.signal.aborted) {
      stopMediaStream(stream, currentVideo);
      throw createNamedError('AbortError', 'Station session was aborted.');
    }

    currentStream = stream;
    currentFacingMode = targetFacingMode;

    if (currentVideo) {
      prepareCameraVideoElement(currentVideo);
      currentVideo.srcObject = stream;
      const playVideo = () => {
        if (typeof currentVideo?.play === 'function') {
          void Promise.resolve(currentVideo.play()).catch(() => {});
        }
      };
      if (typeof currentVideo.play === 'function') {
        try {
          await currentVideo.play();
        } catch {
          // iPadOS Safari can reject play() briefly during stream switch until metadata arrives.
          const el = currentVideo as unknown as HTMLVideoElement;
          if (typeof el.addEventListener === 'function') {
            el.addEventListener('loadedmetadata', playVideo, { once: true });
          }
        }
      }
    }

    if (token !== requestToken || session?.signal.aborted) {
      if (currentStream === stream) {
        currentStream = null;
      }
      stopMediaStream(stream, currentVideo);
      throw createNamedError('AbortError', 'Station session was aborted.');
    }

    if (session) {
      const unregisterStream = session.registerMediaStream(stream, currentVideo);
      const unregisterState = session.registerTeardown(() => {
        if (currentStream === stream) {
          currentStream = null;
        }
        unregisterSessionTeardown = null;
      });
      unregisterSessionTeardown = () => {
        unregisterState();
        unregisterStream();
      };
    }

    return {
      stream,
      facingMode: targetFacingMode,
      usedFallback,
      stop: stopInternal,
    };
  };

  return {
    open: openInternal,
    switchFacingMode: (nextFacingMode, callOptions) =>
      openInternal(nextFacingMode, callOptions),
    toggleFacingMode: (callOptions) =>
      openInternal(toggleFacingMode(currentFacingMode), callOptions),
    setVideoElement: (video) => {
      currentVideo = video;
    },
    stop: stopInternal,
    getFacingMode: () => currentFacingMode,
    getStream: () => currentStream,
    isActive: () => currentStream !== null,
  };
}
