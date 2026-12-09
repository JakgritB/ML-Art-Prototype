'use client';

import {
  AudioLines,
  Camera,
  Loader2,
  SlidersHorizontal,
  SwitchCamera,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StationShell,
  type StationRenderContext,
} from '@/components/station/StationShell';
import type {
  DisplayMode,
  ProjectorCalibration,
} from '@/lib/display-mode/display-mode';
import type {
  StationCoordinator,
  StationLifecyclePhase,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import { getStationById } from '@/lib/stations';
import {
  createActorBlackoutPipeline,
  type ActorBlackoutPipeline,
} from '@/lib/vision/actor-blackout-mask';
import {
  createCameraController,
  getCameraDefaultsForDisplayMode,
  prepareCameraVideoElement,
  type CameraController,
} from '@/lib/vision/camera';
import {
  createImageSegmenter,
  createMonotonicTimestamp,
  type ImageSegmenterLike,
  type ManagedVisionTask,
  type VisionDelegate,
} from '@/lib/vision/mediapipe';
import {
  listAudioInputDevices,
  openVoiceAudioCapture,
  type AudioInputDeviceOption,
  type VoiceAudioCaptureHandle,
} from '@/lib/voice/audio-capture';
import {
  createVoiceCanvasRenderer,
  type VoiceCanvasRenderer,
} from '@/lib/voice/renderer';
import {
  createVoiceSignalAnalyzer,
  VOICE_MIC_GAIN_DEFAULT,
  VOICE_MIC_GAIN_MAX,
  VOICE_MIC_GAIN_MIN,
} from '@/lib/voice/signal-analyzer';
import { createVoiceVisualEngine } from '@/lib/voice/visual-engine';

export interface VoiceStationProps {
  readonly coordinator?: StationCoordinator;
  readonly openAudioCapture?: typeof openVoiceAudioCapture;
  readonly createCamera?: typeof createCameraController;
  readonly createSegmenter?: typeof createImageSegmenter;
  readonly createBlackoutPipeline?: typeof createActorBlackoutPipeline;
  readonly calibrationDurationMs?: number;
}

interface VoiceHudState {
  readonly smoothedLevel: number;
  readonly auroraHue: number;
  readonly pitchHz: number | null;
  readonly normalizedPitch: number;
  readonly whisperActive: boolean;
  readonly shoutFlash: boolean;
  readonly clapFlash: boolean;
  readonly isCalibrating: boolean;
  readonly calibrationProgress: number;
}

type CameraBlackoutStatus = 'off' | 'loading' | 'active' | 'error';

interface ActiveBlackoutRuntime {
  camera: CameraController;
  segmenter: ManagedVisionTask<ImageSegmenterLike>;
  pipeline: ActorBlackoutPipeline;
  layerCanvas: HTMLCanvasElement | null;
  layerCtx: CanvasRenderingContext2D | null;
  lastVideoTime: number;
  hasMaskFrame: boolean;
  unregisterSessionTeardown: (() => void) | null;
}

const INITIAL_HUD_STATE: VoiceHudState = {
  smoothedLevel: 0,
  auroraHue: 265,
  pitchHz: null,
  normalizedPitch: 0.35,
  whisperActive: false,
  shoutFlash: false,
  clapFlash: false,
  isCalibrating: false,
  calibrationProgress: 0,
};

const BLACKOUT_LAYER_WIDTH = 256;
const BLACKOUT_LAYER_HEIGHT = 144;
const CALIBRATE_RING_RADIUS = 15;
const CALIBRATE_RING_CIRCUMFERENCE = 2 * Math.PI * CALIBRATE_RING_RADIUS;

function getNowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function VoiceStation({
  coordinator,
  openAudioCapture = openVoiceAudioCapture,
  createCamera = createCameraController,
  createSegmenter = createImageSegmenter,
  createBlackoutPipeline = createActorBlackoutPipeline,
  calibrationDurationMs = 1000,
}: VoiceStationProps) {
  const station = getStationById('voice');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCameraRef = useRef<CameraController | null>(null);
  const previousDisplayModeRef = useRef<DisplayMode>('ipad');
  const cameraSwitchPromiseRef = useRef<Promise<unknown> | null>(null);
  const analyzerRef = useRef(
    createVoiceSignalAnalyzer({
      inputGain: VOICE_MIC_GAIN_DEFAULT,
      defaultCalibrationDurationMs: calibrationDurationMs,
    })
  );
  const visualEngineRef = useRef(createVoiceVisualEngine());
  const rendererRef = useRef<VoiceCanvasRenderer | null>(null);
  const audioCaptureRef = useRef<VoiceAudioCaptureHandle | null>(null);
  const monotonicTsRef = useRef(createMonotonicTimestamp());

  const [micGain, setMicGain] = useState<number>(VOICE_MIC_GAIN_DEFAULT);
  const [audioDevices, setAudioDevices] = useState<
    readonly AudioInputDeviceOption[]
  >([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const selectedDeviceIdRef = useRef<string>('');
  const micSwitchVersionRef = useRef(0);

  const [hud, setHud] = useState<VoiceHudState>(INITIAL_HUD_STATE);
  const [stagePhase, setStagePhase] = useState<StationLifecyclePhase>('idle');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('ipad');
  const [previewFacing, setPreviewFacing] = useState<'user' | 'environment'>('user');
  const [activeSession, setActiveSession] =
    useState<StationSessionHandle | null>(null);

  const [cameraBlackoutEnabled, setCameraBlackoutEnabled] = useState(false);
  const [cameraBlackoutStatus, setCameraBlackoutStatus] =
    useState<CameraBlackoutStatus>('off');
  const [cameraBlackoutDelegate, setCameraBlackoutDelegate] =
    useState<VisionDelegate | null>(null);
  const [cameraBlackoutError, setCameraBlackoutError] = useState<string | null>(
    null
  );

  const calibrationRef = useRef<ProjectorCalibration>({
    blackoutMaskEnabled: station.defaultBlackoutEnabled,
    blackoutPaddingPx: 12,
    mirror: true,
    fullscreen: false,
  });
  const displayModeRef = useRef<DisplayMode>('ipad');
  const cameraBlackoutEnabledRef = useRef(false);
  const blackoutRuntimeRef = useRef<ActiveBlackoutRuntime | null>(null);
  const blackoutRunTokenRef = useRef(0);
  const lastHudCommitMsRef = useRef(0);
  const shoutIndicatorUntilRef = useRef(0);
  const clapIndicatorUntilRef = useRef(0);

  useEffect(() => {
    cameraBlackoutEnabledRef.current = cameraBlackoutEnabled;
  }, [cameraBlackoutEnabled]);

  useEffect(() => {
    if (previousDisplayModeRef.current === displayMode) return;
    previousDisplayModeRef.current = displayMode;
    const camera = previewCameraRef.current;
    if (!camera || !activeSession || stagePhase !== 'active') return;
    const targetFacing = getCameraDefaultsForDisplayMode(displayMode).facingMode;
    const switchPromise = camera
      .switchFacingMode(targetFacing, {
        session: activeSession,
        video: previewVideoRef.current,
      })
      .then((result) => setPreviewFacing(result.facingMode))
      .catch((error) => {
        if (!activeSession.signal.aborted) activeSession.reportError(error);
      })
      .finally(() => {
        if (cameraSwitchPromiseRef.current === switchPromise) {
          cameraSwitchPromiseRef.current = null;
        }
      });
    cameraSwitchPromiseRef.current = switchPromise;
  }, [displayMode, activeSession, stagePhase]);

  const teardownCameraBlackout = useCallback(() => {
    blackoutRunTokenRef.current += 1;
    const runtime = blackoutRuntimeRef.current;
    blackoutRuntimeRef.current = null;
    if (runtime) {
      runtime.unregisterSessionTeardown?.();
      runtime.unregisterSessionTeardown = null;
      runtime.pipeline.dispose();
      runtime.segmenter.close();
      if (runtime.layerCanvas) {
        runtime.layerCanvas.width = 0;
        runtime.layerCanvas.height = 0;
      }
    }
    setCameraBlackoutStatus('off');
    setCameraBlackoutDelegate(null);
  }, []);

  const handleCalibrate = useCallback(() => {
    const now = getNowMs();
    analyzerRef.current.startCalibration(now, calibrationDurationMs);
    setHud((prev) => ({
      ...prev,
      isCalibrating: true,
      calibrationProgress: 0,
    }));
  }, [calibrationDurationMs]);

  const handleMicGainChange = useCallback((nextGain: number) => {
    setMicGain(nextGain);
    analyzerRef.current.setInputGain(nextGain);
  }, []);

  const handleSelectMicDevice = useCallback(
    (deviceId: string) => {
      selectedDeviceIdRef.current = deviceId;
      setSelectedDeviceId(deviceId);
      const session = activeSession;
      if (!session || session.signal.aborted || stagePhase !== 'active') return;
      const version = ++micSwitchVersionRef.current;
      void (async () => {
        try {
          const nextCapture = await openAudioCapture({
            session,
            deviceId: deviceId || undefined,
          });
          if (session.signal.aborted || micSwitchVersionRef.current !== version) {
            nextCapture.stop();
            return;
          }
          const previous = audioCaptureRef.current;
          audioCaptureRef.current = nextCapture;
          previous?.stop();
        } catch {
          // Keep previous microphone active if switching fails.
        }
      })();
    },
    [activeSession, openAudioCapture, stagePhase]
  );

  const handleToggleCameraBlackout = useCallback(() => {
    setCameraBlackoutError(null);
    setCameraBlackoutEnabled((prev) => !prev);
  }, []);

  const handleFlipBlackoutCamera = useCallback(() => {
    const runtime = blackoutRuntimeRef.current;
    if (!runtime) return;
    void runtime.camera.toggleFacingMode().catch(() => {
      setCameraBlackoutError('สลับกล้องไม่สำเร็จ');
    });
  }, []);

  const handleSyncShellState = useCallback(
    (
      nextPhase: StationLifecyclePhase,
      nextMode: DisplayMode,
      nextSession: StationSessionHandle | null
    ) => {
      setStagePhase(nextPhase);
      setDisplayMode(nextMode);
      setActiveSession(nextSession);
    },
    []
  );

  const handleSyncCameraBlackoutFromShell = useCallback((enabled: boolean) => {
    setCameraBlackoutEnabled(enabled);
  }, []);

  // Optional Projector-Mode Camera + ImageSegmenter lifecycle for Actor Blackout Mask
  const shouldRunCameraBlackout =
    stagePhase === 'active' &&
    displayMode === 'projector' &&
    cameraBlackoutEnabled;

  useEffect(() => {
    if (!shouldRunCameraBlackout) {
      teardownCameraBlackout();
      return;
    }

    const token = ++blackoutRunTokenRef.current;
    let cancelled = false;

    const startBlackout = async () => {
      setCameraBlackoutStatus('loading');
      setCameraBlackoutError(null);

      const videoEl = previewVideoRef.current;
      if (videoEl) {
        prepareCameraVideoElement(videoEl);
      }

      const pendingSwitch = cameraSwitchPromiseRef.current;
      if (pendingSwitch) {
        await pendingSwitch;
      }
      if (cancelled || token !== blackoutRunTokenRef.current) {
        return;
      }

      const camera = previewCameraRef.current;
      if (!camera || !camera.isActive()) {
        setCameraBlackoutStatus('off');
        return;
      }

      let managedSegmenter: ManagedVisionTask<ImageSegmenterLike> | null = null;
      let pipeline: ActorBlackoutPipeline | null = null;

      try {
        if (cancelled || token !== blackoutRunTokenRef.current) {
          return;
        }

        managedSegmenter = await createSegmenter({
          preferredDelegate: 'GPU',
          allowCpuFallback: true,
        });

        if (cancelled || token !== blackoutRunTokenRef.current) {
          managedSegmenter.close();
          return;
        }

        pipeline = createBlackoutPipeline({
          segmenter: managedSegmenter.task,
        });

        let layerCanvas: HTMLCanvasElement | null = null;
        let layerCtx: CanvasRenderingContext2D | null = null;
        if (typeof document !== 'undefined') {
          layerCanvas = document.createElement('canvas');
          layerCanvas.width = BLACKOUT_LAYER_WIDTH;
          layerCanvas.height = BLACKOUT_LAYER_HEIGHT;
          layerCtx = layerCanvas.getContext('2d');
        }

        const runtime: ActiveBlackoutRuntime = {
          camera,
          segmenter: managedSegmenter,
          pipeline,
          layerCanvas,
          layerCtx,
          lastVideoTime: -1,
          hasMaskFrame: false,
          unregisterSessionTeardown: null,
        };

        if (activeSession && !activeSession.signal.aborted) {
          runtime.unregisterSessionTeardown = activeSession.registerTeardown(
            () => {
              if (blackoutRuntimeRef.current === runtime) {
                teardownCameraBlackout();
              } else {
                pipeline?.dispose();
                managedSegmenter?.close();
              }
            }
          );
        }

        blackoutRuntimeRef.current = runtime;
        setCameraBlackoutDelegate(managedSegmenter.delegate);
        setCameraBlackoutStatus('active');
      } catch {
        pipeline?.dispose();
        managedSegmenter?.close();
        if (!cancelled && token === blackoutRunTokenRef.current) {
          setCameraBlackoutStatus('error');
          setCameraBlackoutError('เปิดกล้องไม่ได้ — ไมค์ยังทำงานปกติ');
          setCameraBlackoutEnabled(false);
        }
      }
    };

    void startBlackout();

    return () => {
      cancelled = true;
      teardownCameraBlackout();
    };
  }, [
    shouldRunCameraBlackout,
    activeSession,
    createCamera,
    createSegmenter,
    createBlackoutPipeline,
    teardownCameraBlackout,
  ]);

  const handleStart = useCallback(
    async (session: StationSessionHandle) => {
      const audioPromise = openAudioCapture({
        session,
        deviceId: selectedDeviceIdRef.current || undefined,
      });
      const initialFacing = getCameraDefaultsForDisplayMode(
        displayModeRef.current
      ).facingMode;
      previousDisplayModeRef.current = displayModeRef.current;
      const camera = createCamera({
        video: previewVideoRef.current,
        initialFacingMode: initialFacing,
      });
      previewCameraRef.current = camera;
      session.registerTeardown(() => {
        camera.stop();
        if (previewCameraRef.current === camera) previewCameraRef.current = null;
      });
      const cameraPromise = camera.open(initialFacing, {
        session,
        video: previewVideoRef.current,
      });
      const [capture, cameraResult] = await Promise.all([
        audioPromise,
        cameraPromise,
      ]);
      if (session.signal.aborted) {
        capture.stop();
        camera.stop();
        return;
      }
      setPreviewFacing(cameraResult.facingMode);

      audioCaptureRef.current = capture;
      void listAudioInputDevices().then((devices) => {
        if (!session.signal.aborted) {
          setAudioDevices(devices);
        }
      });
      visualEngineRef.current.reset();
      if (!rendererRef.current) {
        rendererRef.current = createVoiceCanvasRenderer();
      }

      let running = true;
      let rafId = 0;
      let lastFrameMs = getNowMs();
      lastHudCommitMsRef.current = 0;

      const tick = (nowMs: number) => {
        if (!running || session.signal.aborted) return;

        const dtMs = Math.max(1, Math.min(64, nowMs - lastFrameMs));
        lastFrameMs = nowMs;

        const activeCapture = audioCaptureRef.current ?? capture;
        const read = activeCapture.readSamples();
        const analysis = analyzerRef.current.analyzeFrame(
          read.samples,
          read.sampleRate,
          nowMs
        );

        if (analysis.shoutTriggered) {
          shoutIndicatorUntilRef.current = nowMs + 380;
        }
        if (analysis.clapTriggered) {
          clapIndicatorUntilRef.current = nowMs + 280;
        }

        const canvas = canvasRef.current;
        let width = 640;
        let height = 360;
        let dpr = 1;

        if (canvas) {
          dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          width = Math.max(
            1,
            Math.floor((canvas.clientWidth || window.innerWidth || 640) * dpr)
          );
          height = Math.max(
            1,
            Math.floor((canvas.clientHeight || window.innerHeight || 360) * dpr)
          );
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
        }

        const visualState = visualEngineRef.current.step(analysis, dtMs, {
          width,
          height,
        });

        if (canvas) {
          const ctx2d = canvas.getContext('2d');
          if (ctx2d && rendererRef.current) {
            const cal = calibrationRef.current;
            const currentMode = displayModeRef.current;

            rendererRef.current.render(ctx2d, visualState, width, height, {
              mirror: currentMode === 'projector' ? cal.mirror : false,
              dpr,
              transparentBackground: currentMode === 'ipad',
            });

            // Optional camera-driven Actor Blackout Mask in Projector Mode only
            const blackoutRuntime = blackoutRuntimeRef.current;
            const videoEl = previewVideoRef.current;
            if (
              blackoutRuntime &&
              currentMode === 'projector' &&
              cameraBlackoutEnabledRef.current &&
              videoEl &&
              videoEl.readyState >= 2
            ) {
              const effectiveCal: ProjectorCalibration = {
                ...cal,
                blackoutMaskEnabled: true,
              };

              if (
                blackoutRuntime.layerCanvas &&
                blackoutRuntime.layerCtx
              ) {
                const videoTime = videoEl.currentTime;
                if (videoTime !== blackoutRuntime.lastVideoTime) {
                  blackoutRuntime.lastVideoTime = videoTime;
                  blackoutRuntime.layerCtx.clearRect(
                    0,
                    0,
                    BLACKOUT_LAYER_WIDTH,
                    BLACKOUT_LAYER_HEIGHT
                  );
                  const scaledPadding = Math.round(
                    cal.blackoutPaddingPx *
                      (BLACKOUT_LAYER_WIDTH / Math.max(BLACKOUT_LAYER_WIDTH, width / dpr))
                  );
                  const result = blackoutRuntime.pipeline.processVideoFrame(
                    blackoutRuntime.layerCtx,
                    videoEl,
                    monotonicTsRef.current(nowMs),
                    {
                      displayMode: 'projector',
                      calibration: {
                        ...effectiveCal,
                        blackoutPaddingPx: scaledPadding,
                      },
                      targetWidth: BLACKOUT_LAYER_WIDTH,
                      targetHeight: BLACKOUT_LAYER_HEIGHT,
                    }
                  );
                  blackoutRuntime.hasMaskFrame = result.applied;
                }

                if (blackoutRuntime.hasMaskFrame) {
                  ctx2d.save();
                  ctx2d.globalCompositeOperation = 'source-over';
                  ctx2d.globalAlpha = 1;
                  ctx2d.drawImage(
                    blackoutRuntime.layerCanvas,
                    0,
                    0,
                    width,
                    height
                  );
                  ctx2d.restore();
                }
              } else {
                blackoutRuntime.pipeline.processVideoFrame(
                  ctx2d,
                  videoEl,
                  monotonicTsRef.current(nowMs),
                  {
                    displayMode: 'projector',
                    calibration: effectiveCal,
                    targetWidth: width,
                    targetHeight: height,
                  }
                );
              }
            }
          }
        }

        const shouldCommitHud =
          nowMs - lastHudCommitMsRef.current >= 66 ||
          analysis.isCalibrating ||
          analysis.calibrationProgress === 1 ||
          analysis.shoutTriggered ||
          analysis.clapTriggered;

        if (shouldCommitHud) {
          lastHudCommitMsRef.current = nowMs;
          if (analysis.calibrationProgress === 1) {
            setMicGain(analyzerRef.current.getInputGain());
          }
          setHud({
            smoothedLevel: analysis.smoothedLevel,
            auroraHue: analysis.auroraHue,
            pitchHz: analysis.pitchHz,
            normalizedPitch: analysis.normalizedPitch,
            whisperActive: analysis.whisperIntensity > 0.2,
            shoutFlash: nowMs <= shoutIndicatorUntilRef.current,
            clapFlash: nowMs <= clapIndicatorUntilRef.current,
            isCalibrating: analysis.isCalibrating,
            calibrationProgress: analysis.calibrationProgress,
          });
        }

        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);

      session.registerTeardown(() => {
        running = false;
        window.cancelAnimationFrame(rafId);
        audioCaptureRef.current = null;
        teardownCameraBlackout();
        rendererRef.current?.dispose();
        rendererRef.current = null;
        setHud(INITIAL_HUD_STATE);
      });
    },
    [openAudioCapture, teardownCameraBlackout, createCamera]
  );

  const ringStrokeDashoffset =
    CALIBRATE_RING_CIRCUMFERENCE *
    (1 - (hud.isCalibrating ? hud.calibrationProgress : 0));

  return (
    <StationShell
      station={station}
      coordinator={coordinator}
      onStart={handleStart}
      bottomBar={(ctx) =>
        ctx.phase === 'active' ? (
          <div className="flex items-center gap-2.5 rounded-full border border-white/12 bg-black/65 px-2.5 py-2 backdrop-blur-xl">
            <button type="button" aria-label="สลับกล้อง" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 transition hover:bg-white/12 hover:text-white" onClick={() => {
              const camera = previewCameraRef.current;
              const session = ctx.session;
              if (!camera || !session) return;
              void camera.toggleFacingMode({ session, video: previewVideoRef.current }).then(result => setPreviewFacing(result.facingMode)).catch(error => { if (!session.signal.aborted) session.reportError(error); });
            }}><SwitchCamera className="h-4 w-4" aria-hidden="true" /><span>{previewFacing === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'}</span></button>
            <button
              type="button"
              onClick={handleCalibrate}
              aria-label="ปรับเทียบเสียงห้อง (Calibrate)"
              data-calibrating={hud.isCalibrating ? 'true' : 'false'}
              className="group relative inline-flex h-10 items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] pr-3.5 pl-1.5 text-xs font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white/12 active:scale-[0.98]"
            >
              <span className="relative flex h-8 w-8 items-center justify-center">
                <svg
                  viewBox="0 0 36 36"
                  className="absolute inset-0 h-8 w-8 -rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx="18"
                    cy="18"
                    r={CALIBRATE_RING_RADIUS}
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="2.5"
                  />
                  {hud.isCalibrating && (
                    <circle
                      cx="18"
                      cy="18"
                      r={CALIBRATE_RING_RADIUS}
                      fill="none"
                      stroke="#c084fc"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeDasharray={CALIBRATE_RING_CIRCUMFERENCE}
                      strokeDashoffset={ringStrokeDashoffset}
                    />
                  )}
                </svg>
                <SlidersHorizontal
                  className={`h-3.5 w-3.5 transition ${
                    hud.isCalibrating
                      ? 'text-purple-300'
                      : 'text-zinc-200 group-hover:text-white'
                  }`}
                  aria-hidden="true"
                />
              </span>
              <span>{hud.isCalibrating ? 'กำลังวัด' : 'ปรับเทียบ'}</span>
            </button>

            <div
              data-testid="voice-level-indicator"
              className="flex h-10 items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5"
            >
              <AudioLines
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: `hsl(${Math.round(hud.auroraHue)}, 92%, 72%)` }}
                aria-hidden="true"
              />

              <div
                aria-hidden="true"
                className="h-1.5 w-20 overflow-hidden rounded-full bg-white/10"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    width: `${Math.max(4, Math.round(hud.smoothedLevel * 100))}%`,
                    backgroundColor: `hsl(${Math.round(hud.auroraHue)}, 92%, 66%)`,
                  }}
                />
              </div>

              <span className="w-12 text-right font-mono text-[11px] text-zinc-300 tabular-nums">
                {hud.pitchHz ? `${Math.round(hud.pitchHz)} Hz` : '---'}
              </span>

              <div
                aria-hidden="true"
                className="flex items-center gap-1 border-l border-white/10 pl-2"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full transition ${
                    hud.whisperActive
                      ? 'bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.9)]'
                      : 'bg-white/15'
                  }`}
                />
                <span
                  className={`h-1.5 w-1.5 rounded-full transition ${
                    hud.shoutFlash
                      ? 'bg-fuchsia-400 shadow-[0_0_6px_rgba(232,121,249,0.95)]'
                      : 'bg-white/15'
                  }`}
                />
                <span
                  className={`h-1.5 w-1.5 rounded-full transition ${
                    hud.clapFlash
                      ? 'bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.95)]'
                      : 'bg-white/15'
                  }`}
                />
              </div>
            </div>
          </div>
        ) : null
      }
      settingsExtras={(ctx) => (
        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-300">
              <span>ความไวไมค์ (Mic Gain)</span>
              <span className="font-mono text-zinc-100">
                {micGain.toFixed(1)}x
              </span>
            </div>
            <input
              type="range"
              aria-label="ความไวไมค์"
              min={VOICE_MIC_GAIN_MIN}
              max={VOICE_MIC_GAIN_MAX}
              step={0.1}
              value={micGain}
              onChange={(event) => handleMicGainChange(Number(event.target.value))}
              className="h-2 w-full cursor-pointer accent-purple-400"
            />
          </label>

          {audioDevices.length > 0 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs text-zinc-300">ไมโครโฟน</span>
              <select
                aria-label="เลือกไมโครโฟน"
                value={selectedDeviceId}
                onChange={(event) => handleSelectMicDevice(event.target.value)}
                className="h-9 w-full rounded-xl border border-white/15 bg-black/70 px-3 text-xs text-zinc-100 outline-none focus:border-purple-400"
              >
                <option value="">ไมค์เริ่มต้นของอุปกรณ์</option>
                {audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {ctx.displayMode === 'projector' && (
            <>
              <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-3">
                <div className="flex items-center gap-2 text-zinc-200">
                  <Camera className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                  <span>กล้องคลุมตัวนักแสดง</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="กล้องคลุมตัวนักแสดง (Camera Actor Blackout Mask)"
                  aria-checked={cameraBlackoutEnabled}
                  onClick={handleToggleCameraBlackout}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                    cameraBlackoutEnabled ? 'bg-purple-400' : 'bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-zinc-950 transition-transform ${
                      cameraBlackoutEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  {cameraBlackoutStatus === 'loading' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-purple-300" aria-hidden="true" />
                  )}
                  <span>
                    {cameraBlackoutStatus === 'active'
                      ? `พร้อม (${cameraBlackoutDelegate ?? 'GPU'})`
                      : cameraBlackoutStatus === 'loading'
                        ? 'กำลังเปิดกล้อง'
                        : cameraBlackoutError ?? 'ปิดกล้องอยู่'}
                  </span>
                </span>

                {cameraBlackoutStatus === 'active' && (
                  <button
                    type="button"
                    onClick={handleFlipBlackoutCamera}
                    className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/12"
                  >
                    <SwitchCamera className="h-3 w-3" aria-hidden="true" />
                    <span>สลับกล้อง</span>
                  </button>
                )}
              </div>
            </>
          )}

          {ctx.phase === 'active' && (
            <button
              type="button"
              onClick={handleCalibrate}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 text-xs font-medium text-zinc-100 transition hover:border-white/25 hover:bg-white/12"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {hud.isCalibrating ? 'กำลังวัดเสียงห้อง' : 'ปรับเทียบเสียงห้อง'}
              </span>
            </button>
          )}
        </div>
      )}
    >
      {(ctx) => (
        <VoiceStage
          context={ctx}
          canvasRef={canvasRef}
          previewVideoRef={previewVideoRef}
          previewFacing={previewFacing}
          calibrationRef={calibrationRef}
          displayModeRef={displayModeRef}
          onSyncShellState={handleSyncShellState}
          onSyncCameraBlackoutFromShell={handleSyncCameraBlackoutFromShell}
        />
      )}
    </StationShell>
  );
}

interface VoiceStageProps {
  readonly context: StationRenderContext;
  readonly canvasRef: React.RefObject<HTMLCanvasElement | null>;
  readonly previewVideoRef: React.RefObject<HTMLVideoElement | null>;
  readonly previewFacing: 'user' | 'environment';
  readonly calibrationRef: React.MutableRefObject<ProjectorCalibration>;
  readonly displayModeRef: React.MutableRefObject<DisplayMode>;
  readonly onSyncShellState: (
    phase: StationLifecyclePhase,
    displayMode: DisplayMode,
    session: StationSessionHandle | null
  ) => void;
  readonly onSyncCameraBlackoutFromShell: (enabled: boolean) => void;
}

function VoiceStage({
  context,
  canvasRef,
  previewVideoRef,
  previewFacing,
  calibrationRef,
  displayModeRef,
  onSyncShellState,
  onSyncCameraBlackoutFromShell,
}: VoiceStageProps) {
  const prevShellBlackoutRef = useRef(context.calibration.blackoutMaskEnabled);

  useEffect(() => {
    calibrationRef.current = context.calibration;
    displayModeRef.current = context.displayMode;
    onSyncShellState(context.phase, context.displayMode, context.session);
  }, [
    context.phase,
    context.displayMode,
    context.calibration,
    context.session,
    calibrationRef,
    displayModeRef,
    onSyncShellState,
  ]);

  // Reset camera blackout when leaving Projector Mode, or sync when StationShell's blackout switch changes
  useEffect(() => {
    if (context.displayMode !== 'projector') {
      prevShellBlackoutRef.current = context.calibration.blackoutMaskEnabled;
      onSyncCameraBlackoutFromShell(false);
      return;
    }

    if (
      prevShellBlackoutRef.current !== context.calibration.blackoutMaskEnabled
    ) {
      prevShellBlackoutRef.current = context.calibration.blackoutMaskEnabled;
      onSyncCameraBlackoutFromShell(context.calibration.blackoutMaskEnabled);
    }
  }, [
    context.displayMode,
    context.calibration.blackoutMaskEnabled,
    onSyncCameraBlackoutFromShell,
  ]);

  return (
    <div className="relative h-full w-full bg-black">
      <video ref={previewVideoRef} autoPlay playsInline muted aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${previewFacing === 'user' ? '-scale-x-100' : ''} ${context.displayMode === 'ipad' && context.phase === 'active' ? '' : '-z-10 opacity-[0.001]'}`} />
      <canvas
        ref={(node) => {
          canvasRef.current = node;
          context.bindWebGLCanvas(node);
        }}
        data-testid="voice-stage-canvas"
        className="absolute inset-0 block h-full w-full"
      />
    </div>
  );
}
