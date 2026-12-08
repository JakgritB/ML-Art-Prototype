'use client';

import { RefreshCw, RotateCcw, SlidersHorizontal } from 'lucide-react';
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
import {
  AVATAR_DEFAULT_X_OFFSET,
  AVATAR_DEFAULT_Y_OFFSET,
  AVATAR_SCALE_MAX,
  AVATAR_SCALE_MIN,
  AVATAR_STYLES,
  AVATAR_X_OFFSET_MAX,
  AVATAR_X_OFFSET_MIN,
  AVATAR_Y_OFFSET_MAX,
  AVATAR_Y_OFFSET_MIN,
  clampAvatarScale,
  clampAvatarXOffset,
  clampAvatarYOffset,
  computeStageProjectionRect,
  createAvatarPoseEngine,
  createIdleAvatarSkeleton,
  type AvatarSkeletonFrame,
  type AvatarStyleId,
} from '@/lib/avatar/pose-retargeting';

const AVATAR_PROJECTOR_DEFAULT_SCALE = 1.4;
import { createAvatarPuppetRenderer } from '@/lib/avatar/puppet-renderer';
import type {
  StationCoordinator,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import { getStationById } from '@/lib/stations';
import {
  createActorBlackoutPipeline,
  shouldApplyActorBlackoutMask,
  type ActorBlackoutPipeline,
} from '@/lib/vision/actor-blackout-mask';
import {
  createCameraController,
  getCameraDefaultsForDisplayMode,
  toggleFacingMode,
  type CameraController,
  type MediaDevicesLike,
} from '@/lib/vision/camera';
import {
  createImageSegmenter,
  createMonotonicTimestamp,
  createPoseLandmarker,
  type ImageSegmenterLike,
  type ManagedVisionTask,
  type VisionDelegate,
  type VisionRuntimeBackend,
} from '@/lib/vision/mediapipe';

export interface AvatarStationProps {
  coordinator?: StationCoordinator;
  mediaDevices?: MediaDevicesLike | null;
  isSecureContext?: boolean;
  visionBackend?: VisionRuntimeBackend;
  preferredDelegate?: VisionDelegate;
}

function AvatarStyleIcon({
  styleId,
  className = 'h-4 w-4',
}: {
  styleId: AvatarStyleId;
  className?: string;
}) {
  switch (styleId) {
    case 'cyber':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <polygon
            points="12,3 19,7 19,15 15,20 9,20 5,15 5,7"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <rect x="7.5" y="9.5" width="9" height="3.2" rx="1.6" fill="currentColor" />
          <path
            d="M3 10L5 8.5M21 10L19 8.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'puppet':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M12 2V5M7 3V9M17 3V9"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeOpacity="0.65"
          />
          <polygon
            points="12,5 15,10 17,14 12,19 7,14 9,10"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="10.2" cy="13" r="1" fill="currentColor" />
          <circle cx="13.8" cy="13" r="1" fill="currentColor" />
        </svg>
      );

    case 'mascot':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <circle cx="6.5" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="17.5" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.7" />
          <rect
            x="4.5"
            y="7.5"
            width="15"
            height="12"
            rx="5.2"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <circle cx="9.6" cy="12.8" r="1.2" fill="currentColor" />
          <circle cx="14.4" cy="12.8" r="1.2" fill="currentColor" />
          <path
            d="M9.8 15.8C10.8 16.9 13.2 16.9 14.2 15.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

function formatSignedOffsetPercent(offset: number): string {
  const pct = Math.round(offset * 100);
  if (pct > 0) return `+${pct}%`;
  return `${pct}%`;
}

interface AvatarStageRuntimeProps {
  ctx: StationRenderContext;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  facingMode: PreferredFacingMode;
  setFacingMode: (mode: PreferredFacingMode) => void;
  trackingDetected: boolean;
  displayModeRef: React.MutableRefObject<DisplayMode>;
  calibrationRef: React.MutableRefObject<ProjectorCalibration>;
  blackoutPipelineRef: React.MutableRefObject<ActorBlackoutPipeline | null>;
  getCamera: () => CameraController;
  preferredDelegate: VisionDelegate;
  visionBackend?: VisionRuntimeBackend;
}

function AvatarStageRuntime({
  ctx,
  canvasRef,
  videoRef,
  facingMode,
  setFacingMode,
  trackingDetected,
  displayModeRef,
  calibrationRef,
  blackoutPipelineRef,
  getCamera,
  preferredDelegate,
  visionBackend,
}: AvatarStageRuntimeProps) {
  const prevDisplayModeRef = useRef<DisplayMode>(ctx.displayMode);
  const managedSegmenterRef = useRef<ManagedVisionTask<ImageSegmenterLike> | null>(
    null
  );

  // Sync live Display Mode & Calibration refs immediately for the RAF loop
  displayModeRef.current = ctx.displayMode;
  calibrationRef.current = ctx.calibration;

  // Switch camera facingMode automatically when transitioning between iPad Mode and Projector Mode
  useEffect(() => {
    if (prevDisplayModeRef.current === ctx.displayMode) return;
    prevDisplayModeRef.current = ctx.displayMode;

    const defaults = getCameraDefaultsForDisplayMode(ctx.displayMode);
    setFacingMode(defaults.facingMode);

    if (ctx.phase !== 'active' || !ctx.session) return;
    const camera = getCamera();
    if (!camera.isActive() || camera.getFacingMode() === defaults.facingMode) {
      return;
    }

    void camera
      .switchFacingMode(defaults.facingMode, {
        session: ctx.session,
        video: videoRef.current,
      })
      .then((res) => {
        setFacingMode(res.facingMode);
      })
      .catch((err) => {
        const name =
          typeof err === 'object' && err !== null && 'name' in err
            ? String((err as { name?: unknown }).name ?? '')
            : '';
        if (name !== 'AbortError') {
          ctx.session?.reportError(err);
        }
      });
  }, [ctx.displayMode, ctx.phase, ctx.session, getCamera, setFacingMode, videoRef]);

  // Lazily load ImageSegmenter + Actor Blackout Mask pipeline ONLY when Projector Mode + blackoutMaskEnabled is active
  const needsBlackout =
    ctx.phase === 'active' &&
    ctx.session !== null &&
    shouldApplyActorBlackoutMask(ctx.displayMode, ctx.calibration);

  useEffect(() => {
    const releaseBlackout = () => {
      if (blackoutPipelineRef.current) {
        blackoutPipelineRef.current.dispose();
        blackoutPipelineRef.current = null;
      }
      if (managedSegmenterRef.current) {
        managedSegmenterRef.current.close();
        managedSegmenterRef.current = null;
      }
    };

    if (!needsBlackout || !ctx.session) {
      releaseBlackout();
      return;
    }

    const activeSession = ctx.session;
    let cancelled = false;

    void createImageSegmenter({
      preferredDelegate,
      allowCpuFallback: true,
      session: activeSession,
      backend: visionBackend,
    })
      .then((managed) => {
        if (cancelled || activeSession.signal.aborted) {
          managed.close();
          return;
        }
        managedSegmenterRef.current = managed;
        blackoutPipelineRef.current = createActorBlackoutPipeline({
          segmenter: managed.task,
          session: activeSession,
        });
      })
      .catch((error) => {
        if (!cancelled && !activeSession.signal.aborted) activeSession.reportError(error);
      });

    return () => {
      cancelled = true;
      releaseBlackout();
    };
  }, [
    blackoutPipelineRef,
    ctx.session,
    needsBlackout,
    preferredDelegate,
    visionBackend,
  ]);

  const showPip = ctx.displayMode === 'ipad' && ctx.phase === 'active';
  const pipMirrored = facingMode === 'user';

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div
        data-testid={showPip ? 'avatar-pip-preview' : 'avatar-video-hidden'}
        aria-hidden={!showPip}
        className={
          showPip
            ? 'pointer-events-none absolute inset-0 overflow-hidden bg-black'
            : 'pointer-events-none fixed top-0 left-0 -z-10 h-2 w-2 overflow-hidden opacity-[0.001]'
        }
      >
        <div className={showPip ? 'relative h-full w-full' : 'h-px w-px'}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-cover ${pipMirrored ? '-scale-x-100' : ''}`}
          />
        </div>
      </div>
      <canvas ref={canvasRef} data-testid="avatar-stage-canvas" className="absolute inset-0 block h-full w-full" />
    </div>
  );
}

export function AvatarStation({
  coordinator,
  mediaDevices,
  isSecureContext,
  visionBackend,
  preferredDelegate = 'GPU',
}: AvatarStationProps) {
  const station = getStationById('avatar');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const blackoutPipelineRef = useRef<ActorBlackoutPipeline | null>(null);

  const [avatarStyle, setAvatarStyle] = useState<AvatarStyleId>('cyber');
  const [facingMode, setFacingMode] = useState<PreferredFacingMode>('user');
  const [projectorXOffset, setProjectorXOffset] = useState<number>(
    AVATAR_DEFAULT_X_OFFSET
  );
  const [projectorYOffset, setProjectorYOffset] = useState<number>(
    AVATAR_DEFAULT_Y_OFFSET
  );
  const [projectorScale, setProjectorScale] = useState<number>(
    AVATAR_PROJECTOR_DEFAULT_SCALE
  );
  const [trackingDetected, setTrackingDetected] = useState(false);

  const styleRef = useRef<AvatarStyleId>(avatarStyle);
  const facingModeRef = useRef<PreferredFacingMode>(facingMode);
  const xOffsetRef = useRef<number>(projectorXOffset);
  const yOffsetRef = useRef<number>(projectorYOffset);
  const scaleRef = useRef<number>(projectorScale);
  const displayModeRef = useRef<DisplayMode>('ipad');
  const calibrationRef = useRef<ProjectorCalibration>({
    blackoutMaskEnabled: station.defaultBlackoutEnabled,
    blackoutPaddingPx: 12,
    mirror: true,
    fullscreen: false,
  });

  useEffect(() => {
    styleRef.current = avatarStyle;
  }, [avatarStyle]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    xOffsetRef.current = projectorXOffset;
  }, [projectorXOffset]);

  useEffect(() => {
    yOffsetRef.current = projectorYOffset;
  }, [projectorYOffset]);

  useEffect(() => {
    scaleRef.current = projectorScale;
  }, [projectorScale]);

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

  const handleToggleCamera = useCallback(
    async (ctx: StationRenderContext) => {
      const camera = getCamera();
      if (ctx.phase !== 'active' || !ctx.session || !camera.isActive()) {
        const next = toggleFacingMode(facingModeRef.current);
        facingModeRef.current = next;
        setFacingMode(next);
        return;
      }

      try {
        const switched = await camera.toggleFacingMode({
          session: ctx.session,
          video: videoRef.current,
        });
        facingModeRef.current = switched.facingMode;
        setFacingMode(switched.facingMode);
      } catch (err) {
        const name =
          typeof err === 'object' && err !== null && 'name' in err
            ? String((err as { name?: unknown }).name ?? '')
            : '';
        if (name !== 'AbortError') {
          ctx.session.reportError(err);
        }
      }
    },
    [getCamera]
  );

  const handleStart = useCallback(
    async (session: StationSessionHandle) => {
      const camera = getCamera();
      const targetFacing =
        displayModeRef.current === 'projector'
          ? getCameraDefaultsForDisplayMode('projector').facingMode
          : facingModeRef.current;

      const camResult = await camera.open(targetFacing, {
        session,
        video: videoRef.current,
      });
      facingModeRef.current = camResult.facingMode;
      setFacingMode(camResult.facingMode);

      const managedPose = await createPoseLandmarker({
        preferredDelegate,
        allowCpuFallback: true,
        numPoses: 1,
        outputSegmentationMasks: false,
        session,
        backend: visionBackend,
      });

      const poseEngine = createAvatarPoseEngine();
      const puppetRenderer = createAvatarPuppetRenderer();
      const nextPoseTs = createMonotonicTimestamp();
      const nextBlackoutTs = createMonotonicTimestamp();

      let running = true;
      let rafId = 0;
      let lastVideoTime = -1;
      let lastTrackingUi = false;
      let lastTrackingUiChangeMs = 0;
      let latestSkeleton: AvatarSkeletonFrame | null = null;
      let lastRenderedSignature = '';

      const loop = (nowMs: number) => {
        if (!running || session.signal.aborted) return;

        const video = videoRef.current;
        const canvas = canvasRef.current;
        const displayMode = displayModeRef.current;
        const calibration = calibrationRef.current;
        const activeStyle = styleRef.current;
        const effectiveMirror =
          displayMode === 'ipad'
            ? facingModeRef.current === 'user'
            : calibration.mirror;
        const activeXOffset = xOffsetRef.current;
        const activeYOffset = yOffsetRef.current;
        const activeScale = scaleRef.current;

        const videoReady =
          video !== null && video.readyState >= 2 && video.videoWidth > 0;
        const hasNewVideoFrame =
          videoReady && video.currentTime !== lastVideoTime;

        if (hasNewVideoFrame && video) {
          lastVideoTime = video.currentTime;
          const result = managedPose.task.detectForVideo(
            video,
            nextPoseTs(nowMs)
          );
          const rawLandmarks = result.landmarks?.[0] ?? null;
          if (typeof result.close === 'function') {
            try {
              result.close();
            } catch {
              // Ignore benign double-close on pose result
            }
          }

          latestSkeleton = poseEngine.update(rawLandmarks, nowMs, {
            mirror: effectiveMirror,
            xOffset: activeXOffset,
            yOffset: activeYOffset,
            scale: activeScale,
          });

          if (
            latestSkeleton.tracking !== lastTrackingUi &&
            nowMs - lastTrackingUiChangeMs >= 200
          ) {
            lastTrackingUi = latestSkeleton.tracking;
            lastTrackingUiChangeMs = nowMs;
            setTrackingDetected(lastTrackingUi);
          }
        }

        if (canvas) {
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const targetW = Math.max(1, Math.round(canvas.clientWidth * dpr));
          const targetH = Math.max(1, Math.round(canvas.clientHeight * dpr));
          let resized = false;
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
            resized = true;
          }

          const signature = `${activeStyle}|${displayMode}|${effectiveMirror}|${activeXOffset}|${activeYOffset}|${activeScale}|${calibration.blackoutMaskEnabled}|${calibration.blackoutPaddingPx}`;
          const blackoutActive =
            shouldApplyActorBlackoutMask(displayMode, calibration) &&
            blackoutPipelineRef.current !== null &&
            videoReady;

          // Avoid alternating-frame blackout flicker: when live video + blackout is running,
          // redraw synchronized with new video frames (or immediate config/resize updates)
          const shouldDraw =
            !blackoutActive ||
            hasNewVideoFrame ||
            resized ||
            signature !== lastRenderedSignature;

          if (shouldDraw) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              lastRenderedSignature = signature;
              const stageRect = computeStageProjectionRect(
                canvas.width,
                canvas.height,
                video?.videoWidth || 640,
                video?.videoHeight || 480
              );

              const skeletonToDraw =
                latestSkeleton && latestSkeleton.hasPose
                  ? latestSkeleton
                  : createIdleAvatarSkeleton(nowMs / 1000, {
                      mirror: effectiveMirror,
                      xOffset: activeXOffset,
                      yOffset: activeYOffset,
                      scale: activeScale,
                    });

              const requiresBlackout = shouldApplyActorBlackoutMask(displayMode, calibration);
              if (requiresBlackout && !blackoutActive) {
                ctx.fillStyle = '#000000';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
              } else puppetRenderer.render(ctx, skeletonToDraw, {
                style: activeStyle,
                displayMode,
                canvasWidth: canvas.width,
                canvasHeight: canvas.height,
                stageRect,
                timeSec: nowMs / 1000,
                transparentBackground: displayMode === 'ipad',
              });

              if (blackoutActive && video && blackoutPipelineRef.current) {
                const mask = blackoutPipelineRef.current.processVideoFrame(
                  ctx,
                  video,
                  nextBlackoutTs(nowMs),
                  {
                    displayMode,
                    calibration,
                    targetWidth: canvas.width,
                    targetHeight: canvas.height,
                    drawRect: stageRect,
                  }
                );
                if (!mask.applied) {
                  ctx.fillStyle = '#000000';
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
              }
            }
          }
        }

        rafId = window.requestAnimationFrame(loop);
      };

      rafId = window.requestAnimationFrame(loop);

      session.registerTeardown(() => {
        running = false;
        window.cancelAnimationFrame(rafId);
        poseEngine.reset();
        puppetRenderer.dispose();
        setTrackingDetected(false);
        clearStageCanvas();
      });
    },
    [clearStageCanvas, getCamera, preferredDelegate, visionBackend]
  );

  return (
    <StationShell
      station={station}
      coordinator={coordinator}
      onStart={handleStart}
      bottomBar={(ctx) => (
        <div
          role="toolbar"
          aria-label="ควบคุมสไตล์อวาตาร์และกล้อง"
          className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/65 p-1.5 shadow-2xl backdrop-blur-md"
        >
          <div role="group" aria-label="สไตล์ตัวละคร" className="inline-flex items-center gap-1">
            {AVATAR_STYLES.map((preset) => {
              const active = avatarStyle === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setAvatarStyle(preset.id)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition ${
                    active
                      ? 'bg-white text-zinc-950 shadow-sm'
                      : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <AvatarStyleIcon styleId={preset.id} className="h-4 w-4 shrink-0" />
                  <span>{preset.labelTh}</span>
                </button>
              );
            })}
          </div>

          <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-white/15" />

          <button
            type="button"
            aria-label="สลับกล้อง"
            onClick={() => void handleToggleCamera(ctx)}
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-zinc-200 transition hover:bg-white/10 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {facingMode === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'}
            </span>
          </button>
        </div>
      )}
      settingsExtras={
        <div className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>ขนาดและตำแหน่ง</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setProjectorXOffset(AVATAR_DEFAULT_X_OFFSET);
                setProjectorYOffset(AVATAR_DEFAULT_Y_OFFSET);
                setProjectorScale(AVATAR_PROJECTOR_DEFAULT_SCALE);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[11px] text-zinc-300 transition hover:bg-white/12 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>รีเซ็ต</span>
            </button>
          </div>

          <label className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-300">
              <span>X-Offset</span>
              <span className="font-mono text-zinc-100">
                {formatSignedOffsetPercent(projectorXOffset)}
              </span>
            </div>
            <input
              type="range"
              aria-label="Avatar X-Offset"
              min={AVATAR_X_OFFSET_MIN}
              max={AVATAR_X_OFFSET_MAX}
              step={0.01}
              value={projectorXOffset}
              onChange={(event) =>
                setProjectorXOffset(clampAvatarXOffset(Number(event.target.value)))
              }
              className="h-2 w-full cursor-pointer accent-emerald-400"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-300">
              <span>Y-Offset</span>
              <span className="font-mono text-zinc-100">
                {formatSignedOffsetPercent(projectorYOffset)}
              </span>
            </div>
            <input
              type="range"
              aria-label="Avatar Y-Offset"
              min={AVATAR_Y_OFFSET_MIN}
              max={AVATAR_Y_OFFSET_MAX}
              step={0.01}
              value={projectorYOffset}
              onChange={(event) =>
                setProjectorYOffset(clampAvatarYOffset(Number(event.target.value)))
              }
              className="h-2 w-full cursor-pointer accent-emerald-400"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-300">
              <span>Scale</span>
              <span className="font-mono text-zinc-100">
                {projectorScale.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              aria-label="Avatar Scale"
              min={AVATAR_SCALE_MIN}
              max={AVATAR_SCALE_MAX}
              step={0.05}
              value={projectorScale}
              onChange={(event) =>
                setProjectorScale(clampAvatarScale(Number(event.target.value)))
              }
              className="h-2 w-full cursor-pointer accent-emerald-400"
            />
          </label>

          <div
            role="group"
            aria-label="สไตล์ตัวละครบนโปรเจกเตอร์"
            className="grid grid-cols-3 gap-1.5"
          >
            {AVATAR_STYLES.map((preset) => {
              const active = avatarStyle === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setAvatarStyle(preset.id)}
                  className={`inline-flex h-8 items-center justify-center gap-1 rounded-xl border text-[11px] font-medium transition ${
                    active
                      ? 'border-emerald-400/60 bg-emerald-400/20 text-white'
                      : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <AvatarStyleIcon styleId={preset.id} className="h-3.5 w-3.5 shrink-0" />
                  <span>{preset.labelTh}</span>
                </button>
              );
            })}
          </div>
        </div>
      }
    >
      {(ctx) => (
        <AvatarStageRuntime
          ctx={ctx}
          canvasRef={canvasRef}
          videoRef={videoRef}
          facingMode={facingMode}
          setFacingMode={setFacingMode}
          trackingDetected={trackingDetected}
          displayModeRef={displayModeRef}
          calibrationRef={calibrationRef}
          blackoutPipelineRef={blackoutPipelineRef}
          getCamera={getCamera}
          preferredDelegate={preferredDelegate}
          visionBackend={visionBackend}
        />
      )}
    </StationShell>
  );
}
