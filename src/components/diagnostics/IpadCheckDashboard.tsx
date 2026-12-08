'use client';

import Link from 'next/link';
import {
  Activity,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Cpu,
  FlipHorizontal2,
  Hand,
  Loader2,
  Mic,
  PersonStanding,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  Square,
  Timer,
  UserX,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BLACKOUT_PADDING_MAX,
  BLACKOUT_PADDING_MIN,
  DEFAULT_BLACKOUT_PADDING_PX,
  type PreferredFacingMode,
} from '@/lib/display-mode/display-mode';
import {
  STABILITY_DURATION_OPTIONS_SEC,
  createFpsTracker,
  createMaskStabilityTracker,
  formatDurationClock,
  inspectDeviceCapabilities,
  type DeviceCapabilitiesReport,
  type InspectDeviceCapabilitiesEnv,
  type MaskStabilitySnapshot,
  type StabilityDurationSec,
} from '@/lib/diagnostics/ipad-diagnostics';
import {
  openMicrophoneMeter,
  type DiagnosticAudioContextLike,
  type MicrophoneMeterReading,
} from '@/lib/diagnostics/mic-meter';
import {
  getActiveRealtimeProbe,
  type RealtimeProbeAdapter,
  type RealtimeProbeResult,
} from '@/lib/diagnostics/realtime-probe';
import { ensureSupabaseRealtimeProbeRegistered } from '@/lib/diagnostics/supabase-realtime-probe';
import {
  StationCoordinator,
  type StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import { useStationLifecycle } from '@/lib/lifecycle/use-station-lifecycle';
import {
  createActorBlackoutPipeline,
} from '@/lib/vision/actor-blackout-mask';
import {
  createCameraController,
  type CameraController,
  type MediaDevicesLike,
} from '@/lib/vision/camera';
import {
  createHandLandmarker,
  createImageSegmenter,
  createMonotonicTimestamp,
  createPoseLandmarker,
  runSegmenterFrameSafely,
  type VisionDelegate,
  type VisionRuntimeBackend,
} from '@/lib/vision/mediapipe';

export type DiagnosticModeId =
  | 'camera'
  | 'hand'
  | 'segmenter'
  | 'pose'
  | 'stability'
  | 'microphone';

export interface IpadCheckDashboardProps {
  coordinator?: StationCoordinator;
  capabilitiesEnv?: InspectDeviceCapabilitiesEnv;
  mediaDevices?: MediaDevicesLike | null;
  isSecureContext?: boolean;
  visionBackend?: VisionRuntimeBackend;
  createAudioContext?: () => DiagnosticAudioContextLike;
  realtimeProbe?: RealtimeProbeAdapter;
}

interface VisionTelemetryState {
  activeModel: 'hand' | 'segmenter' | 'pose' | 'stability' | null;
  delegate: VisionDelegate | null;
  fallbackOccurred: boolean;
  fps: number;
  frameTimeMs: number;
  detectionsLabel: string;
  closedMasksTotal: number;
}

const INITIAL_VISION_TELEMETRY: VisionTelemetryState = {
  activeModel: null,
  delegate: null,
  fallbackOccurred: false,
  fps: 0,
  frameTimeMs: 0,
  detectionsLabel: '-',
  closedMasksTotal: 0,
};

const INITIAL_MIC_READING: MicrophoneMeterReading = {
  rms: 0,
  decibels: -60,
  percent: 0,
  usedFloatFallback: false,
};

function CapabilityBadge({
  label,
  supported,
}: {
  label: string;
  supported: boolean | null;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs">
      <span className="font-medium text-zinc-200">{label}</span>
      {supported === null ? (
        <span className="text-zinc-500">...</span>
      ) : supported ? (
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>OK</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Unavailable</span>
        </span>
      )}
    </div>
  );
}

const MODE_LABELS: Record<DiagnosticModeId, string> = {
  camera: 'Camera Stream',
  hand: 'HandLandmarker',
  segmenter: 'ImageSegmenter + Actor Blackout Mask',
  pose: 'PoseLandmarker Lite',
  stability: 'Mask Leak Stability Timer',
  microphone: 'Microphone AnalyserNode',
};

export function IpadCheckDashboard({
  coordinator,
  capabilitiesEnv,
  mediaDevices,
  isSecureContext,
  visionBackend,
  createAudioContext,
  realtimeProbe,
}: IpadCheckDashboardProps) {
  const lifecycle = useStationLifecycle('ipad-check', { coordinator });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const facingModeRef = useRef<PreferredFacingMode>('user');
  const mirrorRef = useRef(true);
  const blackoutPreviewRef = useRef(true);
  const blackoutPaddingRef = useRef(DEFAULT_BLACKOUT_PADDING_PX);

  const [capabilities, setCapabilities] =
    useState<DeviceCapabilitiesReport | null>(() =>
      capabilitiesEnv ? inspectDeviceCapabilities(capabilitiesEnv) : null
    );
  const [activeMode, setActiveMode] = useState<DiagnosticModeId | null>(null);
  const [facingMode, setFacingMode] = useState<PreferredFacingMode>('user');
  const [cameraFallbackUsed, setCameraFallbackUsed] = useState(false);
  const [mirror, setMirror] = useState(true);
  const [preferredDelegate, setPreferredDelegate] =
    useState<VisionDelegate>('GPU');
  const [numHands, setNumHands] = useState<1 | 2>(2);
  const [blackoutPreviewEnabled, setBlackoutPreviewEnabled] = useState(true);
  const [blackoutPaddingPx, setBlackoutPaddingPx] = useState(
    DEFAULT_BLACKOUT_PADDING_PX
  );
  const [visionTelemetry, setVisionTelemetry] = useState<VisionTelemetryState>(
    INITIAL_VISION_TELEMETRY
  );
  const [stabilityTargetSec, setStabilityTargetSec] =
    useState<StabilityDurationSec>(300);
  const [stabilitySnapshot, setStabilitySnapshot] =
    useState<MaskStabilitySnapshot | null>(null);
  const [micReading, setMicReading] =
    useState<MicrophoneMeterReading>(INITIAL_MIC_READING);
  const [micPeakPercent, setMicPeakPercent] = useState(0);
  const [micFallbackUsed, setMicFallbackUsed] = useState(false);
  const [realtimeLoading, setRealtimeLoading] = useState(false);
  const [realtimeResult, setRealtimeResult] =
    useState<RealtimeProbeResult | null>(null);

  useEffect(() => {
    if (!capabilitiesEnv) {
      setCapabilities(inspectDeviceCapabilities());
    }
  }, [capabilitiesEnv]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    mirrorRef.current = mirror;
  }, [mirror]);

  useEffect(() => {
    blackoutPreviewRef.current = blackoutPreviewEnabled;
  }, [blackoutPreviewEnabled]);

  useEffect(() => {
    blackoutPaddingRef.current = blackoutPaddingPx;
  }, [blackoutPaddingPx]);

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

  const openCameraForSession = useCallback(
    async (session: StationSessionHandle, modeOverride?: PreferredFacingMode) => {
      const camera = getCamera();
      const target = modeOverride ?? facingModeRef.current;
      const result = await camera.open(target, {
        session,
        video: videoRef.current,
      });
      setFacingMode(result.facingMode);
      setCameraFallbackUsed(result.usedFallback);
      return result;
    },
    [getCamera]
  );

  const clearPreviewCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const handleStopAll = useCallback(() => {
    lifecycle.stop();
    setActiveMode(null);
    setVisionTelemetry(INITIAL_VISION_TELEMETRY);
    setStabilitySnapshot(null);
    setMicReading(INITIAL_MIC_READING);
    setMicPeakPercent(0);
    clearPreviewCanvas();
  }, [clearPreviewCanvas, lifecycle]);

  const startCameraOnly = useCallback(() => {
    setActiveMode('camera');
    setVisionTelemetry(INITIAL_VISION_TELEMETRY);
    setStabilitySnapshot(null);

    void lifecycle.start(async (session) => {
      await openCameraForSession(session);
      session.registerTeardown(() => {
        clearPreviewCanvas();
      });
    });
  }, [clearPreviewCanvas, lifecycle, openCameraForSession]);

  const handleToggleCamera = useCallback(async () => {
    const camera = getCamera();
    if (!camera.isActive()) {
      const next: PreferredFacingMode =
        facingModeRef.current === 'user' ? 'environment' : 'user';
      setFacingMode(next);
      return;
    }

    try {
      const switched = await camera.toggleFacingMode({
        session: lifecycle.session,
        video: videoRef.current,
      });
      setFacingMode(switched.facingMode);
      setCameraFallbackUsed(switched.usedFallback);
      setMirror(switched.facingMode === 'user');
    } catch (err) {
      lifecycle.session?.reportError(err);
    }
  }, [getCamera, lifecycle.session]);

  const startVisionBenchmark = useCallback(
    (model: 'hand' | 'segmenter' | 'pose' | 'stability') => {
      setActiveMode(model);
      setVisionTelemetry({
        ...INITIAL_VISION_TELEMETRY,
        activeModel: model,
      });
      if (model !== 'stability') {
        setStabilitySnapshot(null);
      }

      const targetSec = stabilityTargetSec;
      const handsCount = numHands;
      const delegatePref = preferredDelegate;

      void lifecycle.start(async (session) => {
        await openCameraForSession(session);

        const fpsTracker = createFpsTracker(20);
        const nextTimestamp = createMonotonicTimestamp();
        let closedMasksTotal = 0;
        let lastUiUpdateMs = 0;
        let lastVideoTime = -1;
        let running = true;
        let rafId = 0;

        if (model === 'hand') {
          const managed = await createHandLandmarker({
            preferredDelegate: delegatePref,
            allowCpuFallback: true,
            numHands: handsCount,
            session,
            backend: visionBackend,
          });

          setVisionTelemetry({
            activeModel: 'hand',
            delegate: managed.delegate,
            fallbackOccurred: managed.fallbackOccurred,
            fps: 0,
            frameTimeMs: 0,
            detectionsLabel: '0 hands',
            closedMasksTotal: 0,
          });

          const loop = (nowMs: number) => {
            if (!running || session.signal.aborted) return;
            const video = videoRef.current;
            const canvas = canvasRef.current;

            if (
              video &&
              video.readyState >= 2 &&
              video.videoWidth > 0 &&
              video.currentTime !== lastVideoTime
            ) {
              lastVideoTime = video.currentTime;
              const result = managed.task.detectForVideo(
                video,
                nextTimestamp(nowMs)
              );
              const fps = fpsTracker.recordFrame(nowMs);

              if (canvas) {
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  if (
                    canvas.width !== video.videoWidth ||
                    canvas.height !== video.videoHeight
                  ) {
                    canvas.width = video.videoWidth;
                    canvas.height = video.videoHeight;
                  }
                  ctx.save();
                  ctx.clearRect(0, 0, canvas.width, canvas.height);
                  if (mirrorRef.current) {
                    ctx.translate(canvas.width, 0);
                    ctx.scale(-1, 1);
                  }
                  ctx.fillStyle = '#38bdf8';
                  for (const hand of result.landmarks) {
                    for (const pt of hand) {
                      ctx.beginPath();
                      ctx.arc(
                        Math.round(pt.x * canvas.width),
                        Math.round(pt.y * canvas.height),
                        4,
                        0,
                        Math.PI * 2
                      );
                      ctx.fill();
                    }
                  }
                  ctx.restore();
                }
              }

              if (nowMs - lastUiUpdateMs >= 150) {
                lastUiUpdateMs = nowMs;
                setVisionTelemetry({
                  activeModel: 'hand',
                  delegate: managed.delegate,
                  fallbackOccurred: managed.fallbackOccurred,
                  fps: fps.fps,
                  frameTimeMs: fps.frameTimeMs,
                  detectionsLabel: `${result.landmarks.length} hands`,
                  closedMasksTotal: 0,
                });
              }
            }

            rafId = window.requestAnimationFrame(loop);
          };

          rafId = window.requestAnimationFrame(loop);
          session.registerTeardown(() => {
            running = false;
            window.cancelAnimationFrame(rafId);
            clearPreviewCanvas();
          });
          return;
        }

        if (model === 'pose') {
          const managed = await createPoseLandmarker({
            preferredDelegate: delegatePref,
            allowCpuFallback: true,
            numPoses: 1,
            session,
            backend: visionBackend,
          });

          setVisionTelemetry({
            activeModel: 'pose',
            delegate: managed.delegate,
            fallbackOccurred: managed.fallbackOccurred,
            fps: 0,
            frameTimeMs: 0,
            detectionsLabel: '0 poses',
            closedMasksTotal: 0,
          });

          const loop = (nowMs: number) => {
            if (!running || session.signal.aborted) return;
            const video = videoRef.current;
            const canvas = canvasRef.current;

            if (
              video &&
              video.readyState >= 2 &&
              video.videoWidth > 0 &&
              video.currentTime !== lastVideoTime
            ) {
              lastVideoTime = video.currentTime;
              const result = managed.task.detectForVideo(
                video,
                nextTimestamp(nowMs)
              );
              const fps = fpsTracker.recordFrame(nowMs);

              if (canvas) {
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  if (
                    canvas.width !== video.videoWidth ||
                    canvas.height !== video.videoHeight
                  ) {
                    canvas.width = video.videoWidth;
                    canvas.height = video.videoHeight;
                  }
                  ctx.save();
                  ctx.clearRect(0, 0, canvas.width, canvas.height);
                  if (mirrorRef.current) {
                    ctx.translate(canvas.width, 0);
                    ctx.scale(-1, 1);
                  }
                  ctx.fillStyle = '#10b981';
                  for (const pose of result.landmarks) {
                    for (const pt of pose) {
                      ctx.beginPath();
                      ctx.arc(
                        Math.round(pt.x * canvas.width),
                        Math.round(pt.y * canvas.height),
                        4,
                        0,
                        Math.PI * 2
                      );
                      ctx.fill();
                    }
                  }
                  ctx.restore();
                }
              }

              if (nowMs - lastUiUpdateMs >= 150) {
                lastUiUpdateMs = nowMs;
                setVisionTelemetry({
                  activeModel: 'pose',
                  delegate: managed.delegate,
                  fallbackOccurred: managed.fallbackOccurred,
                  fps: fps.fps,
                  frameTimeMs: fps.frameTimeMs,
                  detectionsLabel: `${result.landmarks.length} poses (${result.landmarks[0]?.length ?? 0} pts)`,
                  closedMasksTotal: 0,
                });
              }
            }

            rafId = window.requestAnimationFrame(loop);
          };

          rafId = window.requestAnimationFrame(loop);
          session.registerTeardown(() => {
            running = false;
            window.cancelAnimationFrame(rafId);
            clearPreviewCanvas();
          });
          return;
        }

        // ImageSegmenter (either interactive Actor Blackout Mask preview or sustained 5-10 min stability run)
        const managed = await createImageSegmenter({
          preferredDelegate: delegatePref,
          allowCpuFallback: true,
          session,
          backend: visionBackend,
        });

        const blackoutPipeline = createActorBlackoutPipeline({
          segmenter: managed.task,
          session,
        });

        const stabilityTracker =
          model === 'stability'
            ? createMaskStabilityTracker({
                targetDurationSec: targetSec,
                startedAtMs: performance.now(),
              })
            : null;

        if (stabilityTracker) {
          setStabilitySnapshot(stabilityTracker.getSnapshot());
        }

        setVisionTelemetry({
          activeModel: model,
          delegate: managed.delegate,
          fallbackOccurred: managed.fallbackOccurred,
          fps: 0,
          frameTimeMs: 0,
          detectionsLabel: 'selfie_segmenter_landscape',
          closedMasksTotal: 0,
        });

        const timerId =
          stabilityTracker !== null
            ? window.setInterval(() => {
                if (!running || session.signal.aborted) return;
                setStabilitySnapshot(stabilityTracker.getSnapshot());
              }, 500)
            : null;

        const loop = (nowMs: number) => {
          if (!running || session.signal.aborted) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (
            video &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.currentTime !== lastVideoTime
          ) {
            lastVideoTime = video.currentTime;
            const ts = nextTimestamp(nowMs);
            let frameMasksClosed = 0;

            if (canvas) {
              const ctx = canvas.getContext('2d');
              if (ctx) {
                if (
                  canvas.width !== video.videoWidth ||
                  canvas.height !== video.videoHeight
                ) {
                  canvas.width = video.videoWidth;
                  canvas.height = video.videoHeight;
                }
                ctx.clearRect(0, 0, canvas.width, canvas.height);

                if (model === 'segmenter' && blackoutPreviewRef.current) {
                  // Draw a stage glow band underneath so Actor Blackout Mask coverage is immediately visible
                  const grad = ctx.createLinearGradient(
                    0,
                    0,
                    canvas.width,
                    canvas.height
                  );
                  grad.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
                  grad.addColorStop(1, 'rgba(168, 85, 247, 0.35)');
                  ctx.fillStyle = grad;
                  ctx.fillRect(0, 0, canvas.width, canvas.height);

                  const stats = blackoutPipeline.processVideoFrame(
                    ctx,
                    video,
                    ts,
                    {
                      displayMode: 'projector',
                      calibration: {
                        blackoutMaskEnabled: true,
                        blackoutPaddingPx: blackoutPaddingRef.current,
                        mirror: mirrorRef.current,
                      },
                      targetWidth: canvas.width,
                      targetHeight: canvas.height,
                    }
                  );
                  frameMasksClosed = stats.masksClosed;
                } else {
                  const stats = runSegmenterFrameSafely(
                    managed.task,
                    video,
                    ts,
                    () => {}
                  );
                  frameMasksClosed = stats.masksClosed;
                }
              }
            } else {
              const stats = runSegmenterFrameSafely(
                managed.task,
                video,
                ts,
                () => {}
              );
              frameMasksClosed = stats.masksClosed;
            }

            closedMasksTotal += frameMasksClosed;
            const fps = fpsTracker.recordFrame(nowMs);
            const nextStability = stabilityTracker
              ? stabilityTracker.recordFrame({
                  nowMs,
                  masksClosed: frameMasksClosed,
                })
              : null;

            if (nowMs - lastUiUpdateMs >= 150) {
              lastUiUpdateMs = nowMs;
              setVisionTelemetry({
                activeModel: model,
                delegate: managed.delegate,
                fallbackOccurred: managed.fallbackOccurred,
                fps: fps.fps,
                frameTimeMs: fps.frameTimeMs,
                detectionsLabel: `closed ${closedMasksTotal} masks`,
                closedMasksTotal,
              });
              if (nextStability) {
                setStabilitySnapshot(nextStability);
              }
            }
          }

          rafId = window.requestAnimationFrame(loop);
        };

        rafId = window.requestAnimationFrame(loop);
        session.registerTeardown(() => {
          running = false;
          window.cancelAnimationFrame(rafId);
          if (timerId !== null) {
            window.clearInterval(timerId);
          }
          clearPreviewCanvas();
        });
      });
    },
    [
      clearPreviewCanvas,
      lifecycle,
      numHands,
      openCameraForSession,
      preferredDelegate,
      stabilityTargetSec,
      visionBackend,
    ]
  );

  const startMicrophoneTest = useCallback(() => {
    setActiveMode('microphone');
    setVisionTelemetry(INITIAL_VISION_TELEMETRY);
    setStabilitySnapshot(null);
    setMicPeakPercent(0);

    void lifecycle.start(async (session) => {
      const meter = await openMicrophoneMeter({
        session,
        mediaDevices,
        createAudioContext,
        isSecureContext,
      });
      setMicFallbackUsed(meter.usedConstraintFallback);

      let running = true;
      let rafId = 0;
      let lastUiUpdateMs = 0;
      let peak = 0;

      const sample = (nowMs: number) => {
        if (!running || session.signal.aborted) return;
        const reading = meter.readLevel();
        if (reading.percent > peak) {
          peak = reading.percent;
        }
        if (nowMs - lastUiUpdateMs >= 60) {
          lastUiUpdateMs = nowMs;
          setMicReading(reading);
          setMicPeakPercent(peak);
        }
        rafId = window.requestAnimationFrame(sample);
      };

      const initial = meter.readLevel();
      setMicReading(initial);
      setMicPeakPercent(initial.percent);

      rafId = window.requestAnimationFrame(sample);
      session.registerTeardown(() => {
        running = false;
        window.cancelAnimationFrame(rafId);
        setMicReading(INITIAL_MIC_READING);
      });
    });
  }, [createAudioContext, isSecureContext, lifecycle, mediaDevices]);

  const handleRunRealtimePing = useCallback(async () => {
    setRealtimeLoading(true);
    try {
      if (!realtimeProbe) {
        ensureSupabaseRealtimeProbeRegistered();
      }
      const probe = realtimeProbe ?? getActiveRealtimeProbe();
      const result = await probe.ping();
      setRealtimeResult(result);
    } catch (err) {
      setRealtimeResult({
        status: 'error',
        provider: realtimeProbe?.provider ?? getActiveRealtimeProbe().provider,
        latencyMs: null,
        detail: err instanceof Error ? err.message : 'Realtime ping failed',
        checkedAtIso: new Date().toISOString(),
      });
    } finally {
      setRealtimeLoading(false);
    }
  }, [realtimeProbe]);

  const handleSimulateVisibilityPause = useCallback(() => {
    if (
      lifecycle.snapshot.phase === 'active' ||
      lifecycle.snapshot.phase === 'starting'
    ) {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  }, [lifecycle.snapshot.phase]);

  const phase = lifecycle.snapshot.phase;

  return (
    <main className="min-h-dvh w-full bg-[#08090d] px-4 py-6 text-zinc-100 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-white/10 bg-[#11131b] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              onClick={() => lifecycle.stop()}
              aria-label="กลับหน้าหลัก"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-3.5 text-sm font-medium text-zinc-100 transition hover:border-white/25 hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Puppydoo Puppa</span>
            </Link>
            <div className="flex flex-col">
              <h1 className="text-lg font-semibold tracking-tight text-white sm:text-xl">
                iPad Hardware Check
              </h1>
              <span className="text-[11px] font-medium tracking-[0.18em] text-zinc-400 uppercase">
                HIDDEN DIAGNOSTIC ROUTE
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="ipad-check-phase"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold uppercase ${
                phase === 'active'
                  ? 'border-emerald-400/30 bg-emerald-400/15 text-emerald-300'
                  : phase === 'paused'
                    ? 'border-amber-400/30 bg-amber-400/15 text-amber-300'
                    : phase === 'error'
                      ? 'border-red-400/30 bg-red-400/15 text-red-300'
                      : 'border-white/12 bg-white/[0.04] text-zinc-300'
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{phase}</span>
            </span>

            {activeMode && phase !== 'idle' && phase !== 'stopped' && (
              <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-3 py-1.5 text-xs font-medium text-sky-300">
                {MODE_LABELS[activeMode]}
              </span>
            )}

            <button
              type="button"
              onClick={handleStopAll}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3.5 text-xs font-semibold text-zinc-200 transition hover:border-white/30 hover:bg-white/12"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              <span>หยุดทั้งหมด</span>
            </button>
          </div>
        </header>

        {/* Paused recovery banner (visibilitychange or WebGL context loss) */}
        {phase === 'paused' && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-400/30 bg-amber-400/10 px-5 py-4"
          >
            <div className="flex items-center gap-3">
              <ShieldAlert
                className="h-5 w-5 shrink-0 text-amber-300"
                aria-hidden="true"
              />
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-white">
                  หยุดพักชั่วคราว ({lifecycle.snapshot.pauseReason ?? 'visibility'})
                </span>
                <span className="text-xs text-zinc-300">
                  ทรัพยากรกล้อง ไมค์ และ MediaPipe ถูกปล่อยคืนแล้ว แตะเพื่อเริ่มต่อ
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void lifecycle.resume()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>เริ่มต่อ</span>
            </button>
          </div>
        )}

        {/* Error banner */}
        {phase === 'error' && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-red-400/30 bg-red-500/10 px-5 py-4"
          >
            <div className="flex items-center gap-3">
              <ShieldAlert
                className="h-5 w-5 shrink-0 text-red-300"
                aria-hidden="true"
              />
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-white">
                  {lifecycle.snapshot.error?.kind === 'permission-denied'
                    ? 'ยังไม่ได้รับสิทธิ์กล้องหรือไมโครโฟน'
                    : 'เกิดข้อผิดพลาดในการเชื่อมต่ออุปกรณ์'}
                </span>
                <span className="text-xs text-zinc-300">
                  {lifecycle.snapshot.error?.kind === 'permission-denied'
                    ? 'เปิดใน Safari: แตะไอคอน aA → การตั้งค่าเว็บไซต์ → กล้อง / ไมโครโฟน → อนุญาต'
                    : lifecycle.snapshot.error?.message}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void lifecycle.resume()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ลองอีกครั้ง</span>
            </button>
          </div>
        )}

        {/* Capabilities strip */}
        <section
          aria-label="Browser Capabilities"
          className="rounded-3xl border border-white/10 bg-[#11131b] p-4 sm:p-5"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-[0.16em] text-zinc-400 uppercase">
              HTTPS &amp; WebKit Capabilities
            </span>
            {capabilities && (
              <span className="font-mono text-xs text-zinc-400">
                DPR {capabilities.devicePixelRatio.toFixed(1)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <CapabilityBadge
              label="HTTPS Secure"
              supported={capabilities?.isSecureContext ?? null}
            />
            <CapabilityBadge
              label="getUserMedia"
              supported={capabilities?.hasGetUserMedia ?? null}
            />
            <CapabilityBadge
              label="WebGL2"
              supported={capabilities?.hasWebGL2 ?? null}
            />
            <CapabilityBadge
              label="Float Audio"
              supported={capabilities?.hasFloatTimeDomainData ?? null}
            />
            <CapabilityBadge
              label="audioSession"
              supported={capabilities?.hasAudioSession ?? null}
            />
            <CapabilityBadge
              label="OffscreenCanvas"
              supported={capabilities?.hasOffscreenCanvas ?? null}
            />
          </div>
        </section>

        {/* Main 2-column diagnostic grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Live Camera & Canvas Preview */}
          <section
            aria-label="Camera and Vision Preview"
            className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-[#11131b] p-4 sm:p-5 lg:col-span-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <span className="text-sm font-semibold text-white">
                  กล้องและพรีวิววิชวล
                </span>
                <span
                  data-testid="active-facing-mode"
                  className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] text-zinc-300"
                >
                  {facingMode}
                </span>
                {cameraFallbackUsed && (
                  <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-[11px] text-amber-300">
                    video:true fallback
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={startCameraOnly}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>เปิดกล้องทดสอบ</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleCamera()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3.5 text-xs font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white/12"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>สลับกล้อง หน้า/หลัง</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mirror}
                  onClick={() => setMirror((prev) => !prev)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                    mirror
                      ? 'border-sky-400/40 bg-sky-400/15 text-sky-200'
                      : 'border-white/12 bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Mirror</span>
                </button>
              </div>
            </div>

            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full object-cover ${
                  mirror ? '-scale-x-100' : ''
                }`}
              />
              <canvas
                ref={(node) => {
                  canvasRef.current = node;
                  lifecycle.bindWebGLCanvas(node);
                }}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
              {phase === 'starting' && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-xs">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/80 px-4 py-2 text-xs font-medium text-white">
                    <Loader2
                      className="h-4 w-4 animate-spin text-sky-400"
                      aria-hidden="true"
                    />
                    <span>กำลังเริ่มต้นโมเดล</span>
                  </span>
                </div>
              )}
            </div>

            {/* Live Vision Telemetry Strip */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <div className="text-[11px] text-zinc-400">Active Delegate</div>
                <div
                  data-testid="active-delegate"
                  className="mt-0.5 flex items-center gap-1.5 font-mono text-sm font-semibold text-white"
                >
                  <Cpu className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  <span>
                    {visionTelemetry.delegate ?? '-'}
                    {visionTelemetry.fallbackOccurred ? ' (Fallback)' : ''}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <div className="text-[11px] text-zinc-400">Live FPS</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-300">
                  {visionTelemetry.fps > 0
                    ? `${visionTelemetry.fps.toFixed(1)} fps`
                    : '-'}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <div className="text-[11px] text-zinc-400">Frame Time</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-100">
                  {visionTelemetry.frameTimeMs > 0
                    ? `${visionTelemetry.frameTimeMs.toFixed(1)} ms`
                    : '-'}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <div className="text-[11px] text-zinc-400">Output</div>
                <div className="mt-0.5 truncate font-mono text-xs font-medium text-zinc-200">
                  {visionTelemetry.detectionsLabel}
                </div>
              </div>
            </div>
          </section>

          {/* Right: Controls for MediaPipe, Stability Timer, Mic, Visibility, Realtime */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            {/* MediaPipe Vision Switcher */}
            <section
              aria-label="MediaPipe Model Benchmarks"
              className="flex flex-col gap-3.5 rounded-3xl border border-white/10 bg-[#11131b] p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">
                  MediaPipe FPS &amp; Delegate
                </span>
                <div
                  role="group"
                  aria-label="Delegate Preference"
                  className="inline-flex rounded-full border border-white/12 bg-black/40 p-0.5 text-xs"
                >
                  <button
                    type="button"
                    aria-pressed={preferredDelegate === 'GPU'}
                    onClick={() => setPreferredDelegate('GPU')}
                    className={`rounded-full px-2.5 py-1 font-medium transition ${
                      preferredDelegate === 'GPU'
                        ? 'bg-white text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Auto GPU
                  </button>
                  <button
                    type="button"
                    aria-pressed={preferredDelegate === 'CPU'}
                    onClick={() => setPreferredDelegate('CPU')}
                    className={`rounded-full px-2.5 py-1 font-medium transition ${
                      preferredDelegate === 'CPU'
                        ? 'bg-white text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    CPU Only
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => startVisionBenchmark('hand')}
                  className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition ${
                    activeMode === 'hand'
                      ? 'border-sky-400 bg-sky-400/20 text-white'
                      : 'border-white/12 bg-white/[0.04] text-zinc-200 hover:border-white/25'
                  }`}
                >
                  <Hand className="h-4 w-4" aria-hidden="true" />
                  <span>HandLandmarker</span>
                </button>
                <button
                  type="button"
                  onClick={() => startVisionBenchmark('segmenter')}
                  className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition ${
                    activeMode === 'segmenter'
                      ? 'border-amber-400 bg-amber-400/20 text-white'
                      : 'border-white/12 bg-white/[0.04] text-zinc-200 hover:border-white/25'
                  }`}
                >
                  <UserX className="h-4 w-4" aria-hidden="true" />
                  <span>ImageSegmenter</span>
                </button>
                <button
                  type="button"
                  onClick={() => startVisionBenchmark('pose')}
                  className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition ${
                    activeMode === 'pose'
                      ? 'border-emerald-400 bg-emerald-400/20 text-white'
                      : 'border-white/12 bg-white/[0.04] text-zinc-200 hover:border-white/25'
                  }`}
                >
                  <PersonStanding className="h-4 w-4" aria-hidden="true" />
                  <span>PoseLandmarker</span>
                </button>
              </div>

              {/* Hand count & Actor Blackout Mask preview controls */}
              <div className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-300">Hand Count</span>
                  <div className="inline-flex gap-1">
                    {([1, 2] as const).map((count) => (
                      <button
                        key={count}
                        type="button"
                        aria-pressed={numHands === count}
                        onClick={() => setNumHands(count)}
                        className={`rounded-full px-2.5 py-0.5 font-medium ${
                          numHands === count
                            ? 'bg-sky-400 text-zinc-950'
                            : 'bg-white/[0.06] text-zinc-300'
                        }`}
                      >
                        {count} มือ
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-300">Actor Blackout Mask Preview</span>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Actor Blackout Mask Preview"
                    aria-checked={blackoutPreviewEnabled}
                    onClick={() => setBlackoutPreviewEnabled((prev) => !prev)}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                      blackoutPreviewEnabled ? 'bg-sky-400' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-zinc-950 transition-transform ${
                        blackoutPreviewEnabled ? 'translate-x-5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <label className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Blackout Padding</span>
                    <span className="font-mono text-zinc-200">
                      {blackoutPaddingPx} px
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Blackout Padding"
                    min={BLACKOUT_PADDING_MIN}
                    max={BLACKOUT_PADDING_MAX}
                    step={1}
                    value={blackoutPaddingPx}
                    onChange={(e) => setBlackoutPaddingPx(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer accent-sky-400"
                  />
                </label>
              </div>
            </section>

            {/* Sustained Mask Leak Stability Timer (5-10 min) */}
            <section
              aria-label="ImageSegmenter Mask Stability Timer"
              className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-[#11131b] p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Timer className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <span className="text-sm font-semibold text-white">
                    Mask Leak Stability (5-10 นาที)
                  </span>
                </div>
                <div className="inline-flex rounded-full border border-white/12 bg-black/40 p-0.5 text-xs">
                  {STABILITY_DURATION_OPTIONS_SEC.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      aria-pressed={stabilityTargetSec === sec}
                      onClick={() => setStabilityTargetSec(sec)}
                      className={`rounded-full px-2.5 py-1 font-medium transition ${
                        stabilityTargetSec === sec
                          ? 'bg-white text-zinc-950'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {sec / 60} นาที
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => startVisionBenchmark('stability')}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-2xl border border-amber-400/35 bg-amber-400/15 px-4 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/25"
              >
                <Timer className="h-4 w-4" aria-hidden="true" />
                <span>เริ่มทดสอบเสถียรภาพ Mask</span>
              </button>

              <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <div className="flex items-center justify-between font-mono">
                  <span className="text-zinc-400">Elapsed / Target</span>
                  <span
                    data-testid="stability-clock"
                    className="font-semibold text-white"
                  >
                    {formatDurationClock(stabilitySnapshot?.elapsedSec ?? 0)} /{' '}
                    {formatDurationClock(
                      stabilitySnapshot?.targetDurationSec ?? stabilityTargetSec
                    )}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all"
                    style={{
                      width: `${stabilitySnapshot?.progressPercent ?? 0}%`,
                    }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px]">
                  <div>
                    <span className="text-zinc-400">Frames: </span>
                    <span className="text-zinc-100">
                      {stabilitySnapshot?.framesProcessed ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400">Closed: </span>
                    <span className="text-emerald-300">
                      {stabilitySnapshot?.masksClosed ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400">Leaks: </span>
                    <span
                      className={
                        (stabilitySnapshot?.unclosedMasks ?? 0) === 0
                          ? 'text-emerald-300'
                          : 'text-red-400'
                      }
                    >
                      {stabilitySnapshot?.unclosedMasks ?? 0}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Microphone AnalyserNode Meter */}
            <section
              aria-label="Microphone AnalyserNode Meter"
              className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-[#11131b] p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mic className="h-4 w-4 text-purple-400" aria-hidden="true" />
                  <span className="text-sm font-semibold text-white">
                    ไมโครโฟน (AnalyserNode)
                  </span>
                </div>
                <span className="rounded-full border border-purple-400/25 bg-purple-400/10 px-2.5 py-0.5 text-[11px] font-medium text-purple-200">
                  Isolated from Speaker
                </span>
              </div>

              <button
                type="button"
                onClick={startMicrophoneTest}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-2xl border border-purple-400/35 bg-purple-400/15 px-4 text-xs font-semibold text-purple-100 transition hover:bg-purple-400/25"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>เปิดไมค์ทดสอบเสียง</span>
              </button>

              <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    data-testid="mic-level-bar"
                    className="h-full rounded-full bg-purple-400 transition-all duration-75"
                    style={{ width: `${micReading.percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-zinc-300">
                  <span>Level {micReading.percent}%</span>
                  <span>Peak {micPeakPercent}%</span>
                  <span>{micReading.decibels.toFixed(1)} dB</span>
                  <span>
                    {micReading.usedFloatFallback ? 'Byte' : 'Float32'}
                    {micFallbackUsed ? ' / Fallback' : ''}
                  </span>
                </div>
              </div>
            </section>

            {/* Visibility Recovery + Realtime Ping Hook */}
            <section
              aria-label="Visibility and Realtime Diagnostics"
              className="grid grid-cols-1 gap-3 rounded-3xl border border-white/10 bg-[#11131b] p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-sky-400" aria-hidden="true" />
                  <span className="text-sm font-semibold text-white">
                    visibilitychange &amp; Realtime Ping
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSimulateVisibilityPause}
                  disabled={phase !== 'active' && phase !== 'starting'}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3 text-[11px] font-medium text-zinc-200 transition hover:border-white/25 disabled:opacity-40"
                >
                  <span>จำลองพักหน้าจอ</span>
                </button>
              </div>

              <div className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-zinc-200">
                    <Wifi className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                    <span>
                      {realtimeResult?.provider ??
                        (realtimeProbe ?? getActiveRealtimeProbe()).provider}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRunRealtimePing()}
                    disabled={realtimeLoading}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
                  >
                    {realtimeLoading ? (
                      <Loader2
                        className="h-3 w-3 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Wifi className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>ทดสอบ Realtime Ping</span>
                  </button>
                </div>

                {realtimeResult && (
                  <div className="flex flex-col gap-1 border-t border-white/10 pt-2">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="uppercase text-zinc-300">
                        {realtimeResult.status}
                      </span>
                      <span className="text-emerald-300">
                        {realtimeResult.latencyMs !== null
                          ? `${realtimeResult.latencyMs} ms`
                          : 'Offline / Standby'}
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-400">
                      {realtimeResult.detail}
                    </span>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
