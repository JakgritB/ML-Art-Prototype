export type StationLifecyclePhase =
  | 'idle'
  | 'starting'
  | 'active'
  | 'paused'
  | 'error'
  | 'stopped';

export type StationPauseReason = 'visibility' | 'webgl-context-lost';

export type StationErrorKind =
  | 'permission-denied'
  | 'hardware-unavailable'
  | 'runtime';

export interface StationLifecycleError {
  readonly kind: StationErrorKind;
  readonly message: string;
}

export interface StationLifecycleSnapshot {
  readonly stationId: string;
  readonly phase: StationLifecyclePhase;
  readonly pauseReason: StationPauseReason | null;
  readonly error: StationLifecycleError | null;
}

export interface MediaTrackLike {
  stop(): void;
}

export interface MediaStreamLike {
  getTracks(): MediaTrackLike[];
}

export interface VideoSrcObjectLike {
  srcObject: unknown;
}

export interface CloseableResource {
  close(): void;
}

export interface AudioContextLike {
  readonly state?: string;
  close(): Promise<void> | void;
}

export interface StationSessionHandle {
  readonly signal: AbortSignal;
  registerTeardown(fn: () => void): () => void;
  registerAnimationFrame(id: number): () => void;
  registerMediaStream(
    stream: MediaStreamLike,
    videoEl?: VideoSrcObjectLike | null
  ): () => void;
  registerCloseable(resource: CloseableResource): () => void;
  registerAudioContext(ctx: AudioContextLike): () => void;
  reportError(err: unknown): void;
  reportWebGLContextLost(): void;
}

export type StationStartFn = (
  session: StationSessionHandle
) => void | Promise<void>;

export interface StationLifecycleOptions {
  coordinator?: StationCoordinator;
  cancelAnimationFrame?: (id: number) => void;
}

export class StationCoordinator {
  private activeController: StationLifecycleController | null = null;

  claim(controller: StationLifecycleController): void {
    if (this.activeController && this.activeController !== controller) {
      const previous = this.activeController;
      this.activeController = controller;
      previous.stop();
      return;
    }
    this.activeController = controller;
  }

  release(controller: StationLifecycleController): void {
    if (this.activeController === controller) {
      this.activeController = null;
    }
  }

  getActiveStationId(): string | null {
    return this.activeController?.stationId ?? null;
  }
}

export const defaultStationCoordinator = new StationCoordinator();

function defaultCancelAnimationFrame(id: number): void {
  if (typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(id);
  }
}

export function classifyStationError(err: unknown): StationLifecycleError {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'ไม่สามารถเริ่มการทำงานได้';

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    return { kind: 'permission-denied', message };
  }
  if (
    name === 'NotFoundError' ||
    name === 'OverconstrainedError' ||
    name === 'NotReadableError' ||
    name === 'AbortError'
  ) {
    return { kind: 'hardware-unavailable', message };
  }
  return { kind: 'runtime', message };
}

export class StationLifecycleController {
  readonly stationId: string;
  private readonly coordinator: StationCoordinator;
  private readonly cancelFrame: (id: number) => void;
  private readonly listeners = new Set<() => void>();

  private phase: StationLifecyclePhase = 'idle';
  private pauseReason: StationPauseReason | null = null;
  private error: StationLifecycleError | null = null;
  private snapshot: StationLifecycleSnapshot;

  private sessionToken = 0;
  private abortController: AbortController | null = null;
  private teardowns: Array<{ id: number; fn: () => void }> = [];
  private nextTeardownId = 1;
  private lastStartFn: StationStartFn | undefined;
  private currentSession: StationSessionHandle | null = null;

  constructor(stationId: string, options: StationLifecycleOptions = {}) {
    this.stationId = stationId;
    this.coordinator = options.coordinator ?? defaultStationCoordinator;
    this.cancelFrame =
      options.cancelAnimationFrame ?? defaultCancelAnimationFrame;
    this.snapshot = this.buildSnapshot();
  }

  getSnapshot(): StationLifecycleSnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getActiveSession(): StationSessionHandle | null {
    return this.currentSession;
  }

  async start(startFn?: StationStartFn): Promise<void> {
    this.lastStartFn = startFn ?? this.lastStartFn;
    this.teardownActiveResources();
    this.coordinator.claim(this);

    const token = ++this.sessionToken;
    const abortController = new AbortController();
    this.abortController = abortController;

    this.setState('starting', null, null);
    const session = this.createSessionHandle(token, abortController.signal);
    this.currentSession = session;

    try {
      if (this.lastStartFn) {
        await this.lastStartFn(session);
      }
      if (token !== this.sessionToken) {
        return;
      }
      if (this.phase === 'starting') {
        this.setState('active', null, null);
      }
    } catch (err) {
      if (token !== this.sessionToken) {
        return;
      }
      this.failWithError(err);
    }
  }

  async resume(startFn?: StationStartFn): Promise<void> {
    await this.start(startFn ?? this.lastStartFn);
  }

  stop(): void {
    this.sessionToken += 1;
    this.teardownActiveResources();
    this.coordinator.release(this);
    if (this.phase !== 'idle' && this.phase !== 'stopped') {
      this.setState('stopped', null, null);
    }
  }

  private createSessionHandle(
    token: number,
    signal: AbortSignal
  ): StationSessionHandle {
    const register = (fn: () => void): (() => void) => {
      if (token !== this.sessionToken || signal.aborted) {
        this.safeRun(fn);
        return () => {};
      }
      const id = this.nextTeardownId++;
      this.teardowns.push({ id, fn });
      return () => {
        this.teardowns = this.teardowns.filter((item) => item.id !== id);
      };
    };

    return {
      signal,
      registerTeardown: register,
      registerAnimationFrame: (frameId: number) =>
        register(() => {
          this.cancelFrame(frameId);
        }),
      registerMediaStream: (
        stream: MediaStreamLike,
        videoEl?: VideoSrcObjectLike | null
      ) =>
        register(() => {
          for (const track of stream.getTracks()) {
            this.safeRun(() => track.stop());
          }
          if (videoEl) {
            videoEl.srcObject = null;
          }
        }),
      registerCloseable: (resource: CloseableResource) =>
        register(() => {
          resource.close();
        }),
      registerAudioContext: (ctx: AudioContextLike) =>
        register(() => {
          if (ctx.state !== 'closed') {
            const result = ctx.close();
            if (result && typeof (result as Promise<void>).catch === 'function') {
              (result as Promise<void>).catch(() => {});
            }
          }
        }),
      reportError: (err: unknown) => {
        if (token !== this.sessionToken) return;
        this.failWithError(err);
      },
      reportWebGLContextLost: () => {
        if (token !== this.sessionToken) return;
        this.handleWebGLContextLost();
      },
    };
  }

  handleVisibilityChange(state: DocumentVisibilityState): void {
    if (state === 'hidden' && (this.phase === 'active' || this.phase === 'starting')) {
      this.pause('visibility');
    }
  }

  handleWebGLContextLost(): void {
    if (this.phase === 'active' || this.phase === 'starting') {
      this.pause('webgl-context-lost');
    }
  }

  private pause(reason: StationPauseReason): void {
    this.sessionToken += 1;
    this.teardownActiveResources();
    this.setState('paused', reason, null);
  }

  private failWithError(err: unknown): void {
    this.sessionToken += 1;
    this.teardownActiveResources();
    this.coordinator.release(this);
    this.setState('error', null, classifyStationError(err));
  }

  private teardownActiveResources(): void {
    this.currentSession = null;
    if (this.abortController) {
      if (!this.abortController.signal.aborted) {
        this.abortController.abort();
      }
      this.abortController = null;
    }

    const toRun = this.teardowns;
    this.teardowns = [];
    for (let i = toRun.length - 1; i >= 0; i -= 1) {
      this.safeRun(toRun[i].fn);
    }
  }

  private safeRun(fn: () => void): void {
    try {
      fn();
    } catch {
      // Teardown must continue releasing all remaining hardware/GPU resources.
    }
  }

  private setState(
    phase: StationLifecyclePhase,
    pauseReason: StationPauseReason | null,
    error: StationLifecycleError | null
  ): void {
    this.phase = phase;
    this.pauseReason = pauseReason;
    this.error = error;
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private buildSnapshot(): StationLifecycleSnapshot {
    return {
      stationId: this.stationId,
      phase: this.phase,
      pauseReason: this.pauseReason,
      error: this.error,
    };
  }
}
