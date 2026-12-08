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
import { createHandLandmarker, createImageSegmenter, createMonotonicTimestamp, type VisionDelegate, type VisionRuntimeBackend } from '@/lib/vision/mediapipe';
import { GesturePoseIcon, SUPERPOWER_GESTURE_INDICATORS } from './GesturePoseIcons';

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
    <video ref={videoRef} autoPlay playsInline muted aria-hidden="true" className="pointer-events-none fixed -left-[9999px] h-px w-px opacity-0" />
  </div>;
}

export function SuperpowerStation({ coordinator, mediaDevices, isSecureContext, visionBackend, preferredDelegate = 'GPU', createAudioContext, createGlowSprite, createBlackoutSurface }: SuperpowerStationProps) {
  const station = getStationById('superpower');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const blackoutRef = useRef<ActorBlackoutPipeline | null>(null);
  const audioRef = useRef<SuperpowerSfxController | null>(null);
  const modeRef = useRef<DisplayMode>('ipad');
  const calibrationRef = useRef<ProjectorCalibration>({ blackoutMaskEnabled: station.defaultBlackoutEnabled, blackoutPaddingPx: 12, mirror: true, fullscreen: false });
  const facingRef = useRef<PreferredFacingMode>('user');
  const mutedRef = useRef(false);
  const [facing, setFacingState] = useState<PreferredFacingMode>('user');
  const [muted, setMuted] = useState(false);
  const [gesture, setGesture] = useState<SuperpowerGesture>('none');
  const setFacing = useCallback((value: PreferredFacingMode) => { facingRef.current = value; setFacingState(value); }, []);
  const getCamera = useCallback(() => {
    if (!cameraRef.current) cameraRef.current = createCameraController({ video: videoRef.current, mediaDevices, isSecureContext, initialFacingMode: facingRef.current });
    else cameraRef.current.setVideoElement(videoRef.current);
    return cameraRef.current;
  }, [mediaDevices, isSecureContext]);

  const start = useCallback(async (session: StationSessionHandle) => {
    const audio = createSuperpowerSfx({ session, initialMuted: mutedRef.current, createAudioContext });
    audioRef.current = audio;
    session.registerTeardown(() => { audio.dispose(); if (audioRef.current === audio) audioRef.current = null; });
    const targetFacing = modeRef.current === 'projector' ? 'environment' : facingRef.current;
    const opened = await getCamera().open(targetFacing, { session, video: videoRef.current });
    setFacing(opened.facingMode);
    const hands = await createHandLandmarker({ session, backend: visionBackend, preferredDelegate, allowCpuFallback: true, numHands: 2 });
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
          if (video.currentTime !== lastVideoTime && now - lastInference >= profile.minInferenceIntervalMs) {
            lastVideoTime = video.currentTime; lastInference = now;
            const started = performance.now();
            const result = hands.task.detectForVideo(video, timestamp(now));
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
    session.registerTeardown(() => { running = false; window.cancelAnimationFrame(frameId); classifier.reset(); engine.reset(); renderer.dispose(); setGesture('none'); });
  }, [getCamera, preferredDelegate, setFacing, visionBackend, createAudioContext, createGlowSprite]);

  return <StationShell station={station} coordinator={coordinator} onStart={start} bottomBar={context =>
    <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/65 p-2 backdrop-blur-md">
      <div role="list" aria-label="ตัวบอกท่าทางพลังพิเศษ" className="flex gap-1">
        {SUPERPOWER_GESTURE_INDICATORS.map(item => <div key={item.gesture} role="listitem" aria-label={item.ariaLabel} data-gesture={item.gesture} data-active={gesture === item.gesture} className={`rounded-full border p-2 ${gesture === item.gesture ? item.accentClass : 'border-transparent text-zinc-500'}`}><GesturePoseIcon gesture={item.gesture} className="h-5 w-5" /></div>)}
      </div>
      <button type="button" aria-label="สลับกล้อง" className="rounded-full p-2 text-zinc-200" onClick={() => {
        if (!context.session || context.phase !== 'active') return;
        const session = context.session;
        void getCamera().toggleFacingMode({ session, video: videoRef.current }).then(result => setFacing(result.facingMode)).catch(error => { if (!session.signal.aborted) session.reportError(error); });
      }}><RefreshCw className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{facing === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'}</span></button>
      <button type="button" aria-pressed={muted} aria-label={muted ? 'เปิดเสียงเอฟเฟกต์' : 'ปิดเสียงเอฟเฟกต์'} className="rounded-full p-2 text-zinc-200" onClick={() => { const next = !muted; mutedRef.current = next; setMuted(next); audioRef.current?.setMuted(next); }}>{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
    </div>
  }>{context => <Stage context={context} canvasRef={canvasRef} videoRef={videoRef} modeRef={modeRef} calibrationRef={calibrationRef} blackoutRef={blackoutRef} camera={getCamera} setFacing={setFacing} backend={visionBackend} delegate={preferredDelegate} createBlackoutSurface={createBlackoutSurface} />}</StationShell>;
}
