'use client';

import { RefreshCw, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StationShell, type StationRenderContext } from '@/components/station/StationShell';
import type { DisplayMode, PreferredFacingMode, ProjectorCalibration } from '@/lib/display-mode/display-mode';
import type { StationCoordinator, StationSessionHandle } from '@/lib/lifecycle/station-lifecycle';
import { getStationById } from '@/lib/stations';
import { createGestureClassifier, type SuperpowerGesture } from '@/lib/superpower/gesture-classifier';
import { createSuperpowerRenderer, type GlowSpriteFactory } from '@/lib/superpower/renderer';
import { createSuperpowerSfx, type SuperpowerSfxController, type SuperpowerAudioContextLike } from '@/lib/superpower/sfx';
import { computeCoverDrawRect, createAdaptivePerformanceGuard, createSuperpowerVfxEngine } from '@/lib/superpower/vfx-engine';
import { createActorBlackoutPipeline, shouldApplyActorBlackoutMask, type ActorBlackoutPipeline, type MaskCanvasSurface } from '@/lib/vision/actor-blackout-mask';
import { createCameraController, getCameraDefaultsForDisplayMode, type CameraController, type MediaDevicesLike } from '@/lib/vision/camera';
import { createHandLandmarker, createImageSegmenter, createMonotonicTimestamp, type HandLandmarkerLike, type ManagedVisionTask, type VisionDelegate, type VisionRuntimeBackend } from '@/lib/vision/mediapipe';
import { GesturePoseIcon, SUPERPOWER_GESTURE_INDICATORS } from './GesturePoseIcons';

export type SuperpowerMaxHands = 2 | 4 | 6;
export const SUPERPOWER_MAX_HANDS_OPTIONS: readonly SuperpowerMaxHands[] = [2, 4, 6];
export const DEFAULT_SUPERPOWER_MAX_HANDS: SuperpowerMaxHands = 4;

export interface SuperpowerStationProps {
  coordinator?: StationCoordinator;
  mediaDevices?: MediaDevicesLike | null;
  isSecureContext?: boolean;
  visionBackend?: VisionRuntimeBackend;
  preferredDelegate?: VisionDelegate;
  createAudioContext?: () => SuperpowerAudioContextLike | null;
  createGlowSprite?: GlowSpriteFactory;
  createBlackoutSurface?: () => MaskCanvasSurface | null;
}

interface StageProps {
  context: StationRenderContext;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  modeRef: React.MutableRefObject<DisplayMode>;
  calibrationRef: React.MutableRefObject<ProjectorCalibration>;
  blackoutRef: React.MutableRefObject<ActorBlackoutPipeline | null>;
  camera: () => CameraController;
  setFacing: (facing: PreferredFacingMode) => void;
  backend?: VisionRuntimeBackend;
  delegate: VisionDelegate;
  createBlackoutSurface?: () => MaskCanvasSurface | null;
}

function Stage({ context, canvasRef, videoRef, modeRef, calibrationRef, blackoutRef, camera, setFacing, backend, delegate, createBlackoutSurface }: StageProps) {
  const previousMode = useRef(context.displayMode);
  modeRef.current = context.displayMode;
  calibrationRef.current = context.calibration;

  useEffect(() => {
    if (previousMode.current === context.displayMode) return;
    previousMode.current = context.displayMode;
    const facing = getCameraDefaultsForDisplayMode(context.displayMode).facingMode;
    setFacing(facing);
    if (context.phase !== 'active' || !context.session) return;
    const session = context.session;
    void camera().switchFacingMode(facing, { session, video: videoRef.current })
      .then(result => setFacing(result.facingMode))
      .catch(error => { if (!session.signal.aborted) session.reportError(error); });
  }, [context.displayMode, context.phase, context.session, camera, setFacing, videoRef]);

  const needsBlackout = context.phase === 'active' && shouldApplyActorBlackoutMask(context.displayMode, context.calibration);
  useEffect(() => {
    const session = context.session;
    if (!needsBlackout || !session) return;
    let cancelled = false;
    let pipeline: ActorBlackoutPipeline | null = null;
    let managed: Awaited<ReturnType<typeof createImageSegmenter>> | null = null;
    void createImageSegmenter({ session, backend, preferredDelegate: delegate, allowCpuFallback: true })
      .then(result => {
        if (cancelled || session.signal.aborted) { result.close(); return; }
        managed = result;
        pipeline = createActorBlackoutPipeline({ segmenter: result.task, session, createSurface: createBlackoutSurface });
        blackoutRef.current = pipeline;
      })
      .catch(error => { if (!cancelled && !session.signal.aborted) session.reportError(error); });
    return () => {
      cancelled = true;
      if (blackoutRef.current === pipeline) blackoutRef.current = null;
      pipeline?.dispose();
      managed?.close();
    };
  }, [needsBlackout, context.session, backend, delegate, blackoutRef, createBlackoutSurface]);

  return <div className="relative h-full w-full bg-black">
    <canvas ref={canvasRef} data-testid="superpower-stage-canvas" className="block h-full w-full" />
    <video ref={videoRef} autoPlay playsInline muted aria-hidden="true" className="pointer-events-none fixed top-0 left-0 -z-10 h-2 w-2 opacity-[0.001]" />
  </div>;
}

export function SuperpowerStation({ coordinator, mediaDevices, isSecureContext, visionBackend, preferredDelegate = 'GPU', createAudioContext, createGlowSprite, createBlackoutSurface }: SuperpowerStationProps) {
  const station = getStationById('superpower');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const blackoutRef = useRef<ActorBlackoutPipeline | null>(null);
  const audioRef = useRef<SuperpowerSfxController | null>(null);
  const handsTaskRef = useRef<ManagedVisionTask<HandLandmarkerLike> | null>(null);
  const activeSessionRef = useRef<StationSessionHandle | null>(null);
  const handInitVersionRef = useRef(0);
  const modeRef = useRef<DisplayMode>('ipad');
  const calibrationRef = useRef<ProjectorCalibration>({ blackoutMaskEnabled: station.defaultBlackoutEnabled, blackoutPaddingPx: 12, mirror: true, fullscreen: false });
  const facingRef = useRef<PreferredFacingMode>('user');
  const mutedRef = useRef(false);
  const maxHandsRef = useRef<SuperpowerMaxHands>(DEFAULT_SUPERPOWER_MAX_HANDS);
  const [facing, setFacingState] = useState<PreferredFacingMode>('user');
  const [muted, setMuted] = useState(false);
  const [gesture, setGesture] = useState<SuperpowerGesture>('none');
  const [maxHands, setMaxHandsState] = useState<SuperpowerMaxHands>(DEFAULT_SUPERPOWER_MAX_HANDS);
  const setFacing = useCallback((value: PreferredFacingMode) => { facingRef.current = value; setFacingState(value); }, []);
  const handleMaxHandsChange = useCallback(async (nextMaxHands: SuperpowerMaxHands) => {
    if (maxHandsRef.current === nextMaxHands) return;
    maxHandsRef.current = nextMaxHands;
    setMaxHandsState(nextMaxHands);
    const session = activeSessionRef.current;
    if (!session || session.signal.aborted) return;
    const version = ++handInitVersionRef.current;
    const previousTask = handsTaskRef.current;
    handsTaskRef.current = null;
    previousTask?.close();
    try {
      const recreated = await createHandLandmarker({
        session,
        backend: visionBackend,
        preferredDelegate,
        allowCpuFallback: true,
        numHands: nextMaxHands,
      });
      if (session.signal.aborted || handInitVersionRef.current !== version) {
        recreated.close();
        return;
      }
      handsTaskRef.current = recreated;
    } catch (error) {
      if (!session.signal.aborted) session.reportError(error);
    }
  }, [preferredDelegate, visionBackend]);
  const getCamera = useCallback(() => {
    if (!cameraRef.current) cameraRef.current = createCameraController({ video: videoRef.current, mediaDevices, isSecureContext, initialFacingMode: facingRef.current });
    else cameraRef.current.setVideoElement(videoRef.current);
    return cameraRef.current;
  }, [mediaDevices, isSecureContext]);

  const start = useCallback(async (session: StationSessionHandle) => {
    activeSessionRef.current = session;
    const initVersion = ++handInitVersionRef.current;
    const audio = createSuperpowerSfx({ session, initialMuted: mutedRef.current, createAudioContext });
    audioRef.current = audio;
    session.registerTeardown(() => { audio.dispose(); if (audioRef.current === audio) audioRef.current = null; });
    const targetFacing = facingRef.current;
    const opened = await getCamera().open(targetFacing, { session, video: videoRef.current });
    setFacing(opened.facingMode);
    const hands = await createHandLandmarker({ session, backend: visionBackend, preferredDelegate, allowCpuFallback: true, numHands: maxHandsRef.current });
    if (session.signal.aborted) {
      hands.close();
      return;
    }
    if (handInitVersionRef.current !== initVersion) {
      hands.close();
    } else {
      handsTaskRef.current = hands;
    }
    const classifier = createGestureClassifier();
    const engine = createSuperpowerVfxEngine();
    const renderer = createSuperpowerRenderer({ createSprite: createGlowSprite });
    const performanceGuard = createAdaptivePerformanceGuard();
    const timestamp = createMonotonicTimestamp();
    const maskTimestamp = createMonotonicTimestamp();
    let running = true, frameId = 0, lastVideoTime = -1, lastInference = 0, lastFrame = 0;
    let lastGesture: SuperpowerGesture = 'none';
    const loop = (now: number) => {
      if (!running || session.signal.aborted) return;
      try {
        const canvas = canvasRef.current, video = videoRef.current;
        if (canvas && video && video.readyState >= 2 && video.videoWidth > 0) {
          const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
          const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
          const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          const drawRect = computeCoverDrawRect(video.videoWidth, video.videoHeight, width, height);
          const mode = modeRef.current, calibration = calibrationRef.current;
          const mirror = mode === 'ipad' ? facingRef.current === 'user' : calibration.mirror;
          const profile = performanceGuard.getProfile();
          const activeHandsTask = handsTaskRef.current;
          if (activeHandsTask && video.currentTime !== lastVideoTime && now - lastInference >= profile.minInferenceIntervalMs) {
            lastVideoTime = video.currentTime; lastInference = now;
            const started = performance.now();
            const result = activeHandsTask.task.detectForVideo(video, timestamp(now));
            const frame = classifier.update(result.landmarks ?? [], now);
            engine.applyGestureFrame(frame, { width, height, drawRect, mirror });
            if (frame.activeGesture !== lastGesture) {
              lastGesture = frame.activeGesture; setGesture(lastGesture);
              if (lastGesture === 'open-palm') audio.playOrbActivate(now);
            }
            if (frame.burstTriggered) audio.playShockwaveBurst(frame.burstChargeLevel, now);
            else if (frame.activeGesture === 'index-point') audio.playTrailSpark(now);
            else if (frame.activeGesture === 'fist-charge') audio.playChargeSwell(frame.chargeLevel, now);
            else if (frame.activeGesture === 'two-hand-arc') audio.playLightningCrackle(now);
            const update = performanceGuard.recordSample(performance.now() - started);
            if (update.steppedDown) {
              engine.setMaxParticles(update.profile.maxParticles);
              const track = getCamera().getStream()?.getTracks()[0] as MediaStreamTrack | undefined;
              if (track?.applyConstraints) {
                void track.applyConstraints({ width: { ideal: update.profile.cameraWidth }, height: { ideal: update.profile.cameraHeight } }).catch(() => {});
              }
            }
          }
          engine.step(lastFrame ? Math.min(100, now - lastFrame) : 16, width, height);
          lastFrame = now;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const requiresMask = shouldApplyActorBlackoutMask(mode, calibration);
            // Do not project effects until the performer mask is ready.
            if (requiresMask && !blackoutRef.current) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height); }
            else {
              renderer.render(ctx, engine.getState(), { displayMode: mode, width, height, drawRect, mirror, videoSource: video });
              if (requiresMask && blackoutRef.current) {
                const mask = blackoutRef.current.processVideoFrame(ctx, video, maskTimestamp(now), { displayMode: mode, calibration, targetWidth: width, targetHeight: height, drawRect });
                if (!mask.applied) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height); }
              }
            }
          }
        }
        frameId = window.requestAnimationFrame(loop);
      } catch (error) { session.reportError(error); }
    };
    frameId = window.requestAnimationFrame(loop);
    session.registerTeardown(() => {
      running = false;
      window.cancelAnimationFrame(frameId);
      if (activeSessionRef.current === session) activeSessionRef.current = null;
      handsTaskRef.current?.close();
      handsTaskRef.current = null;
      classifier.reset();
      engine.reset();
      renderer.dispose();
      setGesture('none');
    });
  }, [getCamera, preferredDelegate, setFacing, visionBackend, createAudioContext, createGlowSprite]);

  return <StationShell station={station} coordinator={coordinator} onStart={start} settingsExtras={() => (
    <div className="space-y-2 border-t border-white/10 pt-3">
      <div className="flex items-center justify-between text-xs text-zinc-300">
        <span>จำนวนมือที่ตรวจจับ</span>
        <span className="font-mono text-zinc-400">{maxHands} มือ</span>
      </div>
      <div role="group" aria-label="จำนวนมือที่ตรวจจับ" className="grid grid-cols-3 gap-1.5">
        {SUPERPOWER_MAX_HANDS_OPTIONS.map((count) => (
          <button
            key={count}
            type="button"
            aria-pressed={maxHands === count}
            onClick={() => void handleMaxHandsChange(count)}
            className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
              maxHands === count
                ? 'border-sky-400/70 bg-sky-500/20 text-white'
                : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
            }`}
          >
            {count} มือ
          </button>
        ))}
      </div>
    </div>
  )} bottomBar={context =>
    <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/65 p-2 backdrop-blur-md">
      <div role="list" aria-label="ตัวบอกท่าทางพลังพิเศษ" className="flex gap-1">
        {SUPERPOWER_GESTURE_INDICATORS.map(item => <div key={item.gesture} role="listitem" aria-label={item.ariaLabel} data-gesture={item.gesture} data-active={gesture === item.gesture} className={`rounded-full border p-2 ${gesture === item.gesture ? item.accentClass : 'border-transparent text-zinc-500'}`}><GesturePoseIcon gesture={item.gesture} className="h-5 w-5" /></div>)}
      </div>
      <button type="button" aria-label="สลับกล้อง" className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/12 hover:text-white" onClick={() => {
        if (!context.session || context.phase !== 'active') return;
        const session = context.session;
        void getCamera().toggleFacingMode({ session, video: videoRef.current }).then(result => setFacing(result.facingMode)).catch(error => { if (!session.signal.aborted) session.reportError(error); });
      }}><RefreshCw className="h-4 w-4" aria-hidden="true" /><span>{facing === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'}</span></button>
      <button type="button" aria-pressed={muted} aria-label={muted ? 'เปิดเสียงเอฟเฟกต์' : 'ปิดเสียงเอฟเฟกต์'} className="rounded-full p-2 text-zinc-200" onClick={() => { const next = !muted; mutedRef.current = next; setMuted(next); audioRef.current?.setMuted(next); }}>{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
    </div>
  }>{context => <Stage context={context} canvasRef={canvasRef} videoRef={videoRef} modeRef={modeRef} calibrationRef={calibrationRef} blackoutRef={blackoutRef} camera={getCamera} setFacing={setFacing} backend={visionBackend} delegate={preferredDelegate} createBlackoutSurface={createBlackoutSurface} />}</StationShell>;
}
