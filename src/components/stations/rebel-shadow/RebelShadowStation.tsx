'use client';

import {
  FlipHorizontal2,
  History,
  Lock,
  RotateCcw,
  Snowflake,
  SwitchCamera,
  Wind,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StationShell,
  type StationRenderContext,
} from '@/components/station/StationShell';
import type {
  DisplayMode,
  PreferredFacingMode,
  ProjectorCalibration,
} from '@/lib/display-mode/display-mode';
import type {
  StationCoordinator,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import {
  createRebelShadowCompositor,
  type CutoutSnapshotFactory,
  type DrawableCloseableBitmap,
  type Offscreen2DSurface,
  type OffscreenSurfaceRole,
  type RebelShadowCompositor,
} from '@/lib/rebel-shadow/compositor';
import {
  SHADOW_APPEARANCE_OPTIONS,
  SHADOW_BEHAVIOR_OPTIONS,
  createRebelShadowController,
  measurePerformerMask,
  resolveShadowRenderPlan,
  type FreezeDriftMode,
  type RebelShadowController,
  type ShadowAppearance,
  type ShadowBehavior,
} from '@/lib/rebel-shadow/shadow-controller';
import { getStationById } from '@/lib/stations';
import {
  createCameraController,
  type CameraController,
  type MediaDevicesLike,
} from '@/lib/vision/camera';
import {
  createImageSegmenter,
  createMonotonicTimestamp,
  runSegmenterFrameSafely,
  type VisionRuntimeBackend,
} from '@/lib/vision/mediapipe';

export interface RebelShadowStationProps {
  coordinator?: StationCoordinator;
  mediaDevices?: MediaDevicesLike | null;
  isSecureContext?: boolean;
  visionBackend?: VisionRuntimeBackend;
  createSnapshot?: CutoutSnapshotFactory;
  createCompositorSurface?: (
    role: OffscreenSurfaceRole
  ) => Offscreen2DSurface | null;
  initialAppearance?: ShadowAppearance;
  initialBehavior?: ShadowBehavior;
  initialFreezeDriftMode?: FreezeDriftMode;
}

function SilhouetteGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4 shrink-0"
    >
      <circle cx="12" cy="6.5" r="3" fill="currentColor" />
      <path
        d="M6.5 20.5c.6-4.2 2.5-7 5.5-7s4.9 2.8 5.5 7H6.5Z"
        fill="currentColor"
      />
      <path
        d="M12 2.5a4 4 0 0 1 3.7 2.5M19 19.5c-.5-4.3-2.5-7.4-5.7-8.1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.5"
      />
    </svg>
  );
}

function LiveCutoutGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4 shrink-0"
    >
      <circle cx="9.5" cy="7" r="2.6" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M4.8 19.5c.6-3.6 2.1-5.8 4.7-5.8s4.1 2.2 4.7 5.8"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle
        cx="15.5"
        cy="7.5"
        r="2.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="2.5 2"
        opacity="0.7"
      />
      <path
        d="M14.2 14.2c2.1.4 3.6 2.2 4.3 5.3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray="2.5 2"
        opacity="0.7"
      />
    </svg>
  );
}

function BehaviorIcon({ behavior }: { behavior: ShadowBehavior }) {
  switch (behavior) {
    case 'opposite':
      return <FlipHorizontal2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'delayed-rebel':
      return <History className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'freeze-drift':
      return <Snowflake className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

interface StageSyncState {
  displayMode: DisplayMode;
  preferredFacingMode: PreferredFacingMode;
  calibration: ProjectorCalibration;
  session: StationSessionHandle | null;
}

export function RebelShadowStation({
  coordinator,
  mediaDevices,
  isSecureContext,
  visionBackend,
  createSnapshot,
  createCompositorSurface,
  initialAppearance = 'silhouette',
  initialBehavior = 'opposite',
  initialFreezeDriftMode = 'drift',
}: RebelShadowStationProps) {
  const station = getStationById('rebel-shadow');

  const [appearance, setAppearance] =
    useState<ShadowAppearance>(initialAppearance);
  const [behavior, setBehavior] = useState<ShadowBehavior>(initialBehavior);
  const [freezeDriftMode, setFreezeDriftMode] = useState<FreezeDriftMode>(
    initialFreezeDriftMode
  );
  const [isFrozen, setIsFrozen] = useState(false);
  const [shadowScale, setShadowScale] = useState(1.4);
  const [shadowOffset, setShadowOffset] = useState(0);
  const [shadowOffsetY, setShadowOffsetY] = useState(0);
  const placementRef = useRef({ scale: 1.4, offset: 0, offsetY: 0 });
  placementRef.current = { scale: shadowScale, offset: shadowOffset, offsetY: shadowOffsetY };
  const [facingMode, setFacingMode] = useState<PreferredFacingMode>('user');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const controllerRef =
    useRef<RebelShadowController<DrawableCloseableBitmap> | null>(null);
  const compositorRef = useRef<RebelShadowCompositor | null>(null);
  const activeSessionRef = useRef<StationSessionHandle | null>(null);

  const appearanceRef = useRef<ShadowAppearance>(initialAppearance);
  const behaviorRef = useRef<ShadowBehavior>(initialBehavior);
  const freezeDriftModeRef = useRef<FreezeDriftMode>(initialFreezeDriftMode);
  const facingModeRef = useRef<PreferredFacingMode>('user');
  const lastCentroidXRef = useRef<number>(0.5);
  const pendingFreezeRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  const stageSyncRef = useRef<StageSyncState>({
    displayMode: 'ipad',
    preferredFacingMode: 'user',
    calibration: {
      blackoutMaskEnabled: station.defaultBlackoutEnabled,
      blackoutPaddingPx: 12,
      mirror: true,
      fullscreen: false,
    },
    session: null,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const getCamera = useCallback((): CameraController => {
    if (!cameraRef.current) {
      cameraRef.current = createCameraController({
        video: videoRef.current,
        mediaDevices,
        isSecureContext,
        initialFacingMode: facingModeRef.current,
      });
    } else {
      cameraRef.current.setVideoElement(videoRef.current);
    }
    return cameraRef.current;
  }, [isSecureContext, mediaDevices]);

  const clearStageCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const handleSelectAppearance = useCallback((next: ShadowAppearance) => {
    appearanceRef.current = next;
    setAppearance(next);
    controllerRef.current?.setAppearance(next);
  }, []);

  const handleSelectBehavior = useCallback((next: ShadowBehavior) => {
    behaviorRef.current = next;
    setBehavior(next);
    if (next !== 'freeze-drift') {
      pendingFreezeRef.current = false;
      setIsFrozen(false);
    }
    controllerRef.current?.setBehavior(next);
  }, []);

  const handleSelectFreezeDriftMode = useCallback((next: FreezeDriftMode) => {
    freezeDriftModeRef.current = next;
    setFreezeDriftMode(next);
    controllerRef.current?.setFreezeDriftMode(next);
  }, []);

  const handleToggleFreeze = useCallback(() => {
    const controller = controllerRef.current;
    const compositor = compositorRef.current;
    const session = activeSessionRef.current;

    if (isFrozen) {
      pendingFreezeRef.current = false;
      controller?.unfreeze();
      setIsFrozen(false);
      return;
    }

    if (!controller || !compositor || !session || session.signal.aborted) {
      pendingFreezeRef.current = true;
      return;
    }

    const captureCentroidX = lastCentroidXRef.current;
    const captureTs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    void compositor.captureCutoutSnapshot().then((bitmap) => {
      if (!bitmap) {
        pendingFreezeRef.current = true;
        return;
      }

      if (
        session.signal.aborted ||
        controllerRef.current !== controller ||
        behaviorRef.current !== 'freeze-drift'
      ) {
        try {
          bitmap.close();
        } catch {
          // Ignore close error on aborted capture.
        }
        return;
      }

      pendingFreezeRef.current = false;
      const froze = controller.freeze(
        {
          bitmap,
          timestampMs: captureTs,
          centroidX: captureCentroidX,
        },
        captureTs
      );
      if (mountedRef.current) {
        setIsFrozen(froze);
      }
    });
  }, [isFrozen]);

  const handleToggleCamera = useCallback(async () => {
    const camera = getCamera();
    if (!camera.isActive()) {
      const next: PreferredFacingMode =
        facingModeRef.current === 'user' ? 'environment' : 'user';
      facingModeRef.current = next;
      setFacingMode(next);
      return;
    }

    try {
      const switched = await camera.toggleFacingMode({
        session: activeSessionRef.current,
        video: videoRef.current,
      });
      facingModeRef.current = switched.facingMode;
      if (mountedRef.current) {
        setFacingMode(switched.facingMode);
      }
    } catch (err) {
      const name =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: unknown }).name ?? '')
          : '';
      if (name !== 'AbortError') {
        activeSessionRef.current?.reportError(err);
      }
    }
  }, [getCamera]);

  const handleStart = useCallback(
    async (session: StationSessionHandle) => {
      activeSessionRef.current = session;
      const camera = getCamera();
      const targetFacing =
        stageSyncRef.current.displayMode === 'projector'
          ? stageSyncRef.current.preferredFacingMode
          : facingModeRef.current;

      const camResult = await camera.open(targetFacing, {
        session,
        video: videoRef.current,
      });
      facingModeRef.current = camResult.facingMode;
      if (mountedRef.current) {
        setFacingMode(camResult.facingMode);
      }

      const managedSegmenter = await createImageSegmenter({
        preferredDelegate: 'GPU',
        allowCpuFallback: true,
        session,
        backend: visionBackend,
      });

      if (session.signal.aborted) {
        return;
      }

      const controller = createRebelShadowController<DrawableCloseableBitmap>({
        initialAppearance: appearanceRef.current,
        initialBehavior: behaviorRef.current,
        initialFreezeDriftMode: freezeDriftModeRef.current,
      });
      const compositor = createRebelShadowCompositor({
        createSurface: createCompositorSurface,
        createSnapshot,
      });

      controllerRef.current = controller;
      compositorRef.current = compositor;
      session.registerCloseable(controller);
      session.registerCloseable(compositor);

      const nextTimestamp = createMonotonicTimestamp();
      let running = true;
      let rafId = 0;
      let lastVideoTime = -1;
      let bufferCaptureInFlight = false;
      let freezeCaptureInFlight = false;

      const loop = (nowMs: number) => {
        if (!running || session.signal.aborted) return;

        const video = videoRef.current;
        const canvas = canvasRef.current;

        if (
          video &&
          canvas &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          video.currentTime !== lastVideoTime
        ) {
          lastVideoTime = video.currentTime;
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const targetW =
            canvas.clientWidth > 0
              ? Math.max(1, Math.floor(canvas.clientWidth * dpr))
              : video.videoWidth;
          const targetH =
            canvas.clientHeight > 0
              ? Math.max(1, Math.floor(canvas.clientHeight * dpr))
              : video.videoHeight;

          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }

          const ctx = canvas.getContext('2d');
          if (ctx) {
            const sync = stageSyncRef.current;
            const mirrorVideo =
              sync.displayMode === 'projector'
                ? sync.calibration.mirror
                : facingModeRef.current === 'user';

            const plan = resolveShadowRenderPlan({
              displayMode: sync.displayMode,
              appearance: appearanceRef.current,
              behavior: behaviorRef.current,
              calibration: sync.calibration,
            });

            const ts = nextTimestamp(nowMs);

            runSegmenterFrameSafely(managedSegmenter.task, video, ts, (mask) => {
              if (!mask) {
                if (sync.displayMode === 'projector') {
                  ctx.fillStyle = '#000000';
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
                return;
              }

              const metrics = measurePerformerMask(mask, {
                mirror: mirrorVideo,
              });
              if (metrics.detected) {
                lastCentroidXRef.current = metrics.centroidX;
              }

              const transform = controller.evaluateFrame({
                nowMs,
                performerCentroidX: metrics.detected
                  ? metrics.centroidX
                  : lastCentroidXRef.current,
                performerCentroidY: metrics.centroidY,
                performerDetected: metrics.detected,
              });

              compositor.renderFrame({
                targetCtx: ctx,
                video,
                videoWidth: video.videoWidth,
                videoHeight: video.videoHeight,
                mask,
                targetWidth: canvas.width,
                targetHeight: canvas.height,
                plan,
                transform,
                calibration: sync.calibration,
                mirrorVideo,
                shadowScale: placementRef.current.scale,
                shadowOffsetX: placementRef.current.offset,
                shadowOffsetY: placementRef.current.offsetY,
              });

              // Bounded, downscaled ring-buffer capture for Delayed Rebel
              if (
                !bufferCaptureInFlight &&
                controller.shouldCaptureBufferedFrame(nowMs)
              ) {
                bufferCaptureInFlight = true;
                const snapshotCentroidX = lastCentroidXRef.current;
                void compositor
                  .captureCutoutSnapshot()
                  .then((bitmap) => {
                    if (!bitmap) return;
                    if (!running || session.signal.aborted) {
                      try {
                        bitmap.close();
                      } catch {
                        // Ignore close error on torn-down frame.
                      }
                      return;
                    }
                    controller.recordBufferedFrame({
                      bitmap,
                      timestampMs: nowMs,
                      centroidX: snapshotCentroidX,
                    });
                  })
                  .finally(() => {
                    bufferCaptureInFlight = false;
                  });
              }

              // Deferred Freeze capture if requested before first cutout frame painted
              if (
                pendingFreezeRef.current &&
                !freezeCaptureInFlight &&
                behaviorRef.current === 'freeze-drift'
              ) {
                freezeCaptureInFlight = true;
                const snapshotCentroidX = lastCentroidXRef.current;
                void compositor
                  .captureCutoutSnapshot()
                  .then((bitmap) => {
                    if (!bitmap) return;
                    if (
                      !running ||
                      session.signal.aborted ||
                      behaviorRef.current !== 'freeze-drift'
                    ) {
                      try {
                        bitmap.close();
                      } catch {
                        // Ignore close error on aborted freeze.
                      }
                      return;
                    }
                    pendingFreezeRef.current = false;
                    const froze = controller.freeze(
                      {
                        bitmap,
                        timestampMs: nowMs,
                        centroidX: snapshotCentroidX,
                      },
                      nowMs
                    );
                    if (mountedRef.current) {
                      setIsFrozen(froze);
                    }
                  })
                  .finally(() => {
                    freezeCaptureInFlight = false;
                  });
              }
            });
          }
        }

        rafId = window.requestAnimationFrame(loop);
      };

      rafId = window.requestAnimationFrame(loop);

      session.registerTeardown(() => {
        running = false;
        window.cancelAnimationFrame(rafId);
        pendingFreezeRef.current = false;
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
        if (compositorRef.current === compositor) {
          compositorRef.current = null;
        }
        if (activeSessionRef.current === session) {
          activeSessionRef.current = null;
        }
        if (mountedRef.current) {
          setIsFrozen(false);
        }
        clearStageCanvas();
      });
    },
    [clearStageCanvas, createCompositorSurface, createSnapshot, getCamera, visionBackend]
  );

  const renderTopBarExtras = (ctx: StationRenderContext) => {
    if (ctx.phase !== 'active') return null;
    return (
      <button
        type="button"
        aria-label="สลับกล้อง"
        onClick={() => void handleToggleCamera()}
        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/12 bg-black/55 px-3 text-xs font-medium text-zinc-200 backdrop-blur-md transition hover:border-white/25 hover:bg-black/75 hover:text-white"
      >
        <SwitchCamera className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">
          {facingMode === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'}
        </span>
      </button>
    );
  };

  const renderBottomBar = () => (
    <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-3xl border border-white/12 bg-black/65 p-1.5 shadow-2xl backdrop-blur-xl sm:flex-nowrap sm:rounded-full">
      {/* Shadow Appearance toggles */}
      <div
        role="group"
        aria-label="Shadow Appearance"
        className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] p-0.5"
      >
        {SHADOW_APPEARANCE_OPTIONS.map((option) => {
          const active = appearance === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectAppearance(option.id)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                active
                  ? 'bg-amber-400 text-zinc-950 shadow-sm'
                  : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {option.id === 'silhouette' ? (
                <SilhouetteGlyph />
              ) : (
                <LiveCutoutGlyph />
              )}
              <span>{option.labelTh}</span>
            </button>
          );
        })}
      </div>

      <span
        aria-hidden="true"
        className="hidden h-5 w-px bg-white/12 sm:inline-block"
      />

      {/* Shadow Behavior toggles */}
      <div
        role="group"
        aria-label="Shadow Behavior"
        className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] p-0.5"
      >
        {SHADOW_BEHAVIOR_OPTIONS.map((option) => {
          const active = behavior === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectBehavior(option.id)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                active
                  ? 'bg-white text-zinc-950 shadow-sm'
                  : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <BehaviorIcon behavior={option.id} />
              <span>{option.labelTh}</span>
            </button>
          );
        })}
      </div>

      {/* Contextual Freeze & Drift actions */}
      {behavior === 'freeze-drift' && (
        <>
          <span
            aria-hidden="true"
            className="hidden h-5 w-px bg-white/12 sm:inline-block"
          />
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-pressed={isFrozen}
              onClick={handleToggleFreeze}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition ${
                isFrozen
                  ? 'bg-cyan-300 text-zinc-950 hover:bg-cyan-200'
                  : 'bg-amber-400/90 text-zinc-950 hover:bg-amber-300'
              }`}
            >
              {isFrozen ? (
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isFrozen ? 'ปล่อยเงา' : 'แช่แข็งเงา'}</span>
            </button>

            <div
              role="group"
              aria-label="Freeze Drift Mode"
              className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.05] p-0.5"
            >
              <button
                type="button"
                aria-pressed={freezeDriftMode === 'lock'}
                onClick={() => handleSelectFreezeDriftMode('lock')}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition ${
                  freezeDriftMode === 'lock'
                    ? 'bg-white/20 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>ตรึงนิ่ง</span>
              </button>
              <button
                type="button"
                aria-pressed={freezeDriftMode === 'drift'}
                onClick={() => handleSelectFreezeDriftMode('drift')}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition ${
                  freezeDriftMode === 'drift'
                    ? 'bg-white/20 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Wind className="h-3 w-3" aria-hidden="true" />
                <span>ลอยออก</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );

  const renderSettingsExtras = () => (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span className="font-medium text-zinc-200">ขนาดและตำแหน่งเงา</span>
        <button
          type="button"
          onClick={() => {
            setShadowScale(1.4);
            setShadowOffset(0);
            setShadowOffsetY(0);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[11px] text-zinc-300 transition hover:bg-white/12 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>รีเซ็ต</span>
        </button>
      </div>
      <label className="flex flex-col gap-1 text-xs text-zinc-200">
        <div className="flex items-center justify-between">
          <span>ขนาดเงา</span>
          <span className="font-mono text-zinc-100">{shadowScale.toFixed(2)}x</span>
        </div>
        <input aria-label="ขนาดเงา" type="range" min="0.5" max="3" step="0.05" value={shadowScale} onChange={event => setShadowScale(Number(event.target.value))} className="h-2 w-full cursor-pointer accent-amber-400" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-zinc-200">
        <div className="flex items-center justify-between">
          <span>ตำแหน่งเงา X</span>
          <span className="font-mono text-zinc-100">{Math.round(shadowOffset * 100)}%</span>
        </div>
        <input aria-label="ตำแหน่งเงา" type="range" min="-0.6" max="0.6" step="0.01" value={shadowOffset} onChange={event => setShadowOffset(Number(event.target.value))} className="h-2 w-full cursor-pointer accent-amber-400" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-zinc-200">
        <div className="flex items-center justify-between">
          <span>ตำแหน่งเงา Y</span>
          <span className="font-mono text-zinc-100">{Math.round(shadowOffsetY * 100)}%</span>
        </div>
        <input aria-label="ตำแหน่งเงา Y" type="range" min="-0.5" max="0.5" step="0.01" value={shadowOffsetY} onChange={event => setShadowOffsetY(Number(event.target.value))} className="h-2 w-full cursor-pointer accent-amber-400" />
      </label>
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold tracking-[0.14em] text-zinc-400 uppercase">
          Shadow Appearance
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {SHADOW_APPEARANCE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={appearance === option.id}
              onClick={() => handleSelectAppearance(option.id)}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition ${
                appearance === option.id
                  ? 'border-amber-400/50 bg-amber-400/20 text-amber-200'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
              }`}
            >
              {option.id === 'silhouette' ? (
                <SilhouetteGlyph />
              ) : (
                <LiveCutoutGlyph />
              )}
              <span>{option.labelTh}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold tracking-[0.14em] text-zinc-400 uppercase">
          Shadow Behavior
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {SHADOW_BEHAVIOR_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={behavior === option.id}
              onClick={() => handleSelectBehavior(option.id)}
              className={`inline-flex h-9 items-center justify-center gap-1 rounded-xl border px-2 text-[11px] font-medium transition ${
                behavior === option.id
                  ? 'border-white/40 bg-white text-zinc-950'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
              }`}
            >
              <BehaviorIcon behavior={option.id} />
              <span>{option.labelTh}</span>
            </button>
          ))}
        </div>
      </div>

      {behavior === 'freeze-drift' && (
        <button
          type="button"
          onClick={handleToggleFreeze}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/15 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/25"
        >
          {isFrozen ? (
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{isFrozen ? 'ปล่อยเงา' : 'แช่แข็งเงา'}</span>
        </button>
      )}
    </div>
  );

  return (
    <StationShell
      station={station}
      coordinator={coordinator}
      onStart={handleStart}
      topBarExtras={renderTopBarExtras}
      bottomBar={renderBottomBar}
      settingsExtras={renderSettingsExtras}
    >
      {(ctx) => (
        <RebelShadowStage
          context={ctx}
          videoRef={videoRef}
          canvasRef={canvasRef}
          stageSyncRef={stageSyncRef}
          cameraRef={cameraRef}
          facingModeRef={facingModeRef}
          onFacingModeChanged={setFacingMode}
        />
      )}
    </StationShell>
  );
}

interface RebelShadowStageProps {
  context: StationRenderContext;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  stageSyncRef: React.MutableRefObject<StageSyncState>;
  cameraRef: React.RefObject<CameraController | null>;
  facingModeRef: React.MutableRefObject<PreferredFacingMode>;
  onFacingModeChanged: (facing: PreferredFacingMode) => void;
}

function RebelShadowStage({
  context,
  videoRef,
  canvasRef,
  stageSyncRef,
  cameraRef,
  facingModeRef,
  onFacingModeChanged,
}: RebelShadowStageProps) {
  const prevDisplayModeRef = useRef<DisplayMode>(context.displayMode);

  useEffect(() => {
    stageSyncRef.current = {
      displayMode: context.displayMode,
      preferredFacingMode: context.preferredFacingMode,
      calibration: context.calibration,
      session: context.session,
    };

    const prevMode = prevDisplayModeRef.current;
    prevDisplayModeRef.current = context.displayMode;

    if (prevMode !== context.displayMode) {
      const targetFacing = context.preferredFacingMode;
      const camera = cameraRef.current;
      if (
        camera?.isActive() &&
        camera.getFacingMode() !== targetFacing &&
        context.session &&
        !context.session.signal.aborted
      ) {
        void camera
          .switchFacingMode(targetFacing, {
            session: context.session,
            video: videoRef.current,
          })
          .then((result) => {
            facingModeRef.current = result.facingMode;
            onFacingModeChanged(result.facingMode);
          })
          .catch(() => {
            // Keep active camera gracefully if rear/front switch is unavailable.
          });
      }
    }
  }, [
    cameraRef,
    context.calibration,
    context.displayMode,
    context.preferredFacingMode,
    context.session,
    facingModeRef,
    onFacingModeChanged,
    stageSyncRef,
    videoRef,
  ]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 -z-10 h-2 w-2 opacity-[0.001]"
      />
      <canvas
        ref={(node) => {
          canvasRef.current = node;
          context.bindWebGLCanvas(node);
        }}
        data-testid="rebel-shadow-canvas"
        className="block h-full w-full"
      />
    </div>
  );
}
