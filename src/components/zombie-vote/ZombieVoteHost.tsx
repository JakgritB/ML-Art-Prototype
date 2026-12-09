'use client';

import {
  Clock,
  Heart,
  Radio,
  RotateCcw,
  Shield,
  SwitchCamera,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StationShell,
  type StationRenderContext,
} from '@/components/station/StationShell';
import { ChoiceArt, EndingArt } from '@/components/zombie-vote/ChoiceArt';
import type {
  StationCoordinator,
  StationSessionHandle,
} from '@/lib/lifecycle/station-lifecycle';
import { getStationById } from '@/lib/stations';
import {
  createZombieVoteHostController,
  ENDING_METADATA,
  type ZombieVoteGameState,
  type ZombieVoteHostController,
  type ZombieVoteTimings,
} from '@/lib/zombie-vote/engine';
import {
  createZombieVoteRenderer,
  type ZombieVoteRenderer,
} from '@/lib/zombie-vote/renderer';
import {
  createRoomTransport,
  generateRoomCode,
  normalizeRoomCode,
  type RoomConnectionStatus,
  type RoomTransport,
} from '@/lib/zombie-vote/room-transport';
import { createHostSfxEngine, type HostSfxEngine } from '@/lib/zombie-vote/sfx';
import { ensureSupabaseRoomTransportRegistered } from '@/lib/zombie-vote/supabase-transport';
import type { ChoiceId } from '@/lib/zombie-vote/types';
import type { ProjectorCalibration } from '@/lib/display-mode/display-mode';
import {
  createActorBlackoutCompositor,
  shouldApplyActorBlackoutMask,
  type ActorBlackoutCompositor,
} from '@/lib/vision/actor-blackout-mask';
import { createCameraController, HIDDEN_CAMERA_VIDEO_CLASS, type CameraController } from '@/lib/vision/camera';
import {
  createImageSegmenter,
  createMonotonicTimestamp,
  createPoseLandmarker,
  runSegmenterFrameSafely,
  type ImageSegmenterLike,
  type ManagedVisionTask,
} from '@/lib/vision/mediapipe';
import { createMotionCombat } from '@/lib/zombie-vote/motion-combat';
import { computeCoverDrawRect } from '@/lib/superpower/vfx-engine';

export interface ZombieVoteHostProps {
  roomCode?: string;
  transport?: RoomTransport;
  coordinator?: StationCoordinator;
  timings?: Partial<ZombieVoteTimings>;
  onControllerReady?: (controller: ZombieVoteHostController) => void;
}

function computeHudSignature(state: ZombieVoteGameState): string {
  const boss = state.zombies.find((z) => z.kind === 'boss' && z.dyingMs === 0);
  const win = state.activeWindow;
  const winSig = win
    ? `${win.windowId}:${Math.ceil(win.remainingMs / 1000)}:${win.totalVotes}:${Object.values(
        win.counts
      ).join(',')}`
    : '';
  return [
    state.roundNumber,
    state.phase,
    state.act,
    state.route ?? '',
    state.act2Action ?? '',
    state.ending ?? '',
    Math.round(state.survivor.hp),
    state.survivor.shieldMs > 0 ? 1 : 0,
    boss ? Math.round(boss.hp) : -1,
    state.effects.bannerTextTh ?? '',
    state.effects.bannerTone ?? '',
    state.connectedVoterCount,
    winSig,
  ].join('|');
}

function getSceneLabelTh(state: ZombieVoteGameState): string {
  if (state.act === 1) return 'องก์ 1 · โถงโรงละคร';
  if (state.act === 2) {
    return state.route === 'underground'
      ? 'องก์ 2 · อุโมงค์ใต้ดิน'
      : 'องก์ 2 · ดาดฟ้า';
  }
  return 'องก์ 3 · ทางออกสุดท้าย';
}

function getOptionAccentClass(choiceId: ChoiceId): string {
  switch (choiceId) {
    case 'rooftop':
    case 'laser':
      return 'from-sky-500/80 to-cyan-400/90';
    case 'underground':
    case 'breach':
      return 'from-amber-500/80 to-orange-400/90';
    case 'shield':
      return 'from-emerald-500/80 to-teal-400/90';
    case 'swarm':
    case 'flare':
      return 'from-rose-600/85 to-red-500/90';
  }
}

export function ZombieVoteHost({
  roomCode: initialRoomCode,
  transport: injectedTransport,
  coordinator,
  timings,
  onControllerReady,
}: ZombieVoteHostProps = {}) {
  const station = getStationById('zombie-vote');
  const [roomCode, setRoomCode] = useState<string>(() =>
    initialRoomCode ? normalizeRoomCode(initialRoomCode) : ''
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [gameState, setGameState] = useState<ZombieVoteGameState | null>(null);
  const [connectionStatus, setConnectionStatus] =
    useState<RoomConnectionStatus>('offline-demo');
  const [muted, setMuted] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [virtualBackdropEnabled, setVirtualBackdropEnabled] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const mirrorRef = useRef(true);
  const virtualBackdropRef = useRef(true);
  const calibrationRef = useRef<ProjectorCalibration>({
    blackoutMaskEnabled: station.defaultBlackoutEnabled,
    blackoutPaddingPx: 12,
    mirror: true,
    fullscreen: false,
  });
  const segmenterRef = useRef<ManagedVisionTask<ImageSegmenterLike> | null>(null);
  const blackoutCompositorRef = useRef<ActorBlackoutCompositor | null>(null);
  const controllerRef = useRef<ZombieVoteHostController | null>(null);
  const rendererRef = useRef<ZombieVoteRenderer | null>(null);
  const sfxRef = useRef<HostSfxEngine | null>(null);
  const displayModeRef = useRef<StationRenderContext['displayMode']>('ipad');
  const onControllerReadyRef = useRef(onControllerReady);
  onControllerReadyRef.current = onControllerReady;
  virtualBackdropRef.current = virtualBackdropEnabled;

  const timingsKey = useMemo(
    () => (timings ? JSON.stringify(timings) : ''),
    [timings]
  );

  // Generate a random room code only after client mount to avoid SSR hydration mismatch.
  useEffect(() => {
    if (!roomCode) {
      setRoomCode(generateRoomCode());
    }
  }, [roomCode]);

  // Initialize Host controller, SFX engine, and Canvas 2D renderer once roomCode is ready.
  useEffect(() => {
    if (!roomCode) return;

    if (!injectedTransport) {
      ensureSupabaseRoomTransportRegistered();
    }
    const transport = injectedTransport ?? createRoomTransport();
    const parsedTimings = timingsKey
      ? (JSON.parse(timingsKey) as Partial<ZombieVoteTimings>)
      : undefined;

    const controller = createZombieVoteHostController({
      roomCode,
      transport,
      timings: parsedTimings,
    });
    const sfx = createHostSfxEngine();
    const renderer = createZombieVoteRenderer();

    controllerRef.current = controller;
    sfxRef.current = sfx;
    rendererRef.current = renderer;

    let lastHudSig = computeHudSignature(controller.getState());
    setGameState(controller.getState());
    setConnectionStatus(controller.getStatus());

    const unsubState = controller.subscribe(() => {
      const next = controller.getState();
      const nextSig = computeHudSignature(next);
      if (nextSig !== lastHudSig) {
        lastHudSig = nextSig;
        setGameState(next);
      }
    });
    const unsubEvent = controller.onEvent((event) => {
      sfx.play(event);
    });
    const unsubStatus = controller.channel.onStatusChange((status) => {
      setConnectionStatus(status);
    });

    onControllerReadyRef.current?.(controller);

    return () => {
      unsubState();
      unsubEvent();
      unsubStatus();
      renderer.dispose();
      sfx.close();
      void controller.destroy();
      controllerRef.current = null;
      rendererRef.current = null;
      sfxRef.current = null;
    };
  }, [roomCode, injectedTransport, timingsKey]);

  // Keep mute setting synced to Host SFX engine.
  useEffect(() => {
    sfxRef.current?.setMuted(muted);
  }, [muted]);

  // Generate crisp SVG data URL QR code for `/vote/[roomCode]`.
  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    const voteUrl = `${origin}/vote/${roomCode}`;

    void QRCode.toString(voteUrl, {
      type: 'svg',
      margin: 1,
      width: 160,
      color: {
        dark: '#09090b',
        light: '#ffffff',
      },
    })
      .then((svgMarkup) => {
        if (cancelled) return;
        setQrDataUrl(
          `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
        );
      })
      .catch(() => {
        // Keep room code text visible even if QR generation fails.
      });

    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  const handleStart = useCallback(async (session: StationSessionHandle) => {
    const controller = controllerRef.current;
    if (!controller) throw new Error('ห้องเกมยังไม่พร้อม กรุณาลองอีกครั้ง');

    sfxRef.current?.unlock(session);

    const camera = createCameraController({ video: videoRef.current });
    cameraRef.current = camera;
    session.registerTeardown(() => {
      camera.stop?.();
      if (cameraRef.current === camera) cameraRef.current = null;
    });
    const opened = await camera.open('user', { session, video: videoRef.current });
    if (opened?.facingMode) setFacing(opened.facingMode);
    if (session.signal.aborted) {
      camera.stop?.();
      return;
    }
    const pose = await createPoseLandmarker({ session, numPoses: 1, allowCpuFallback: true });
    const combat = createMotionCombat();
    const nextTimestamp = createMonotonicTimestamp();
    const nextSegmentTimestamp = createMonotonicTimestamp();
    let lastVideoTime = -1;
    let lastInference = 0;
    let lastSegmentVideoTime = -1;
    let lastSegmentInference = 0;
    let hasCachedCutout = false;
    let hasCachedBlackout = false;
    let lastStream = camera.getStream();
    let lastMirror: boolean | null = null;

    // Reusable offscreen surfaces for live performer cutout & cached Projector blackout layer
    let cutoutCanvas: HTMLCanvasElement | null = null;
    let maskCanvas: HTMLCanvasElement | null = null;
    let blackoutLayerCanvas: HTMLCanvasElement | null = null;
    let maskImageData: ImageData | null = null;

    const drawRawVideo = (
      ctx: CanvasRenderingContext2D,
      video: HTMLVideoElement,
      rect: { x: number; y: number; width: number; height: number },
      width: number,
      mirror: boolean
    ) => {
      ctx.save();
      if (mirror) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, rect.x, rect.y, rect.width, rect.height);
      ctx.restore();
    };

    const compositeSegmentedPerformer = (
      ctx: CanvasRenderingContext2D,
      video: HTMLVideoElement,
      segmenter: ImageSegmenterLike,
      tsMs: number,
      rect: { x: number; y: number; width: number; height: number },
      width: number,
      height: number,
      mirror: boolean
    ): boolean => {
      if (typeof document === 'undefined') return false;
      let composited = false;
      runSegmenterFrameSafely(segmenter, video, tsMs, (mask) => {
        if (!mask) return;
        if (!cutoutCanvas) cutoutCanvas = document.createElement('canvas');
        if (!maskCanvas) maskCanvas = document.createElement('canvas');
        if (cutoutCanvas.width !== width || cutoutCanvas.height !== height) {
          cutoutCanvas.width = width;
          cutoutCanvas.height = height;
        }
        if (maskCanvas.width !== mask.width || maskCanvas.height !== mask.height) {
          maskCanvas.width = mask.width;
          maskCanvas.height = mask.height;
        }
        const mCtx = maskCanvas.getContext('2d');
        const cCtx = cutoutCanvas.getContext('2d');
        if (!mCtx || !cCtx) return;

        const pixelCount = mask.width * mask.height;
        if (
          !maskImageData ||
          maskImageData.width !== mask.width ||
          maskImageData.height !== mask.height
        ) {
          maskImageData = mCtx.createImageData(mask.width, mask.height);
        }
        const rgba = maskImageData.data;
        const data = mask.data;
        for (let i = 0; i < pixelCount; i += 1) {
          const conf = data[i];
          const alpha = conf <= 0.35 ? 0 : conf >= 0.6 ? 255 : Math.round(((conf - 0.35) / 0.25) * 255);
          const idx = i * 4;
          rgba[idx] = 255;
          rgba[idx + 1] = 255;
          rgba[idx + 2] = 255;
          rgba[idx + 3] = alpha;
        }
        mCtx.putImageData(maskImageData, 0, 0);

        cCtx.clearRect(0, 0, width, height);
        cCtx.save();
        cCtx.globalCompositeOperation = 'source-over';
        if (mirror) {
          cCtx.translate(width, 0);
          cCtx.scale(-1, 1);
        }
        cCtx.drawImage(video, rect.x, rect.y, rect.width, rect.height);
        cCtx.globalCompositeOperation = 'destination-in';
        cCtx.drawImage(maskCanvas, rect.x, rect.y, rect.width, rect.height);
        cCtx.restore();

        ctx.drawImage(cutoutCanvas, 0, 0, width, height);
        composited = true;
      });
      return composited;
    };

    if (controller.getState().phase === 'ready') {
      controller.start();
    }

    let running = true;
    let rafId = 0;
    let lastTimestampMs: number | null = null;

    const frame = (timestampMs: number) => {
      if (!running || session.signal.aborted) return;

      const deltaMs =
        lastTimestampMs === null
          ? 16
          : Math.min(100, Math.max(0, timestampMs - lastTimestampMs));
      lastTimestampMs = timestampMs;

      const ctrl = controllerRef.current;
      const renderer = rendererRef.current;
      const canvas = canvasRef.current;

      if (ctrl) {
        ctrl.step(deltaMs);
        if (canvas && renderer) {
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
          const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const currentStream = camera.getStream();
            if (currentStream !== lastStream) {
              combat.resetTracking();
              lastStream = currentStream;
              lastVideoTime = -1;
              lastSegmentVideoTime = -1;
              hasCachedCutout = false;
              hasCachedBlackout = false;
            }
            const video = videoRef.current;
            const cameraReady = Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
            const mode = displayModeRef.current;
            const mirror = mode === 'ipad' ? camera.getFacingMode() === 'user' : mirrorRef.current;
            if (lastMirror !== null && lastMirror !== mirror) combat.resetTracking();
            lastMirror = mirror;

            const rect =
              cameraReady && video
                ? computeCoverDrawRect(video.videoWidth, video.videoHeight, width, height)
                : { x: 0, y: 0, width, height };

            if (cameraReady && video) {
              if (video.currentTime !== lastVideoTime && timestampMs - lastInference >= 50) {
                lastVideoTime = video.currentTime;
                lastInference = timestampMs;
                try {
                  const result = pose.task.detectForVideo(video, nextTimestamp(timestampMs));
                  try {
                    const landmarks = (result.landmarks?.[0] ?? []).map(point => ({
                      ...point,
                      x: (rect.x + (mirror ? 1 - point.x : point.x) * rect.width) / width,
                      y: (rect.y + point.y * rect.height) / height,
                    }));
                    const targets = ctrl
                      .getState()
                      .zombies.filter(z => z.dyingMs === 0)
                      .map(z => ({
                        id: z.id,
                        x: z.x,
                        y: z.y - (z.kind === 'boss' ? 0.16 : 0.1),
                        radius: Math.max(z.radius, z.kind === 'boss' ? 0.11 : 0.065),
                      }));
                    const motion = combat.update(landmarks, targets, timestampMs);
                    if (motion.player) ctrl.updatePlayer(motion.player);
                    for (const id of motion.hits) ctrl.hitZombie(id);
                  } finally { result.close?.(); }
                } catch (error) {
                  session.reportError(error);
                  return;
                }
              }
            }

            const state = ctrl.getState();
            const timeSec = timestampMs * 0.001;
            const activeSegmenter = segmenterRef.current?.task ?? null;

            if (mode === 'ipad') {
              if (cameraReady && video) {
                if (virtualBackdropRef.current && activeSegmenter) {
                  renderer.renderBackdrop(ctx, width, height, state, 'ipad', timeSec);
                  const shouldRefreshSegment =
                    !hasCachedCutout ||
                    (video.currentTime !== lastSegmentVideoTime &&
                      timestampMs - lastSegmentInference >= 66);
                  if (shouldRefreshSegment) {
                    lastSegmentVideoTime = video.currentTime;
                    lastSegmentInference = timestampMs;
                    const ok = compositeSegmentedPerformer(
                      ctx,
                      video,
                      activeSegmenter,
                      nextSegmentTimestamp(timestampMs),
                      rect,
                      width,
                      height,
                      mirror
                    );
                    if (ok) {
                      hasCachedCutout = true;
                    } else {
                      drawRawVideo(ctx, video, rect, width, mirror);
                    }
                  } else if (cutoutCanvas && cutoutCanvas.width > 0 && cutoutCanvas.height > 0) {
                    ctx.drawImage(cutoutCanvas, 0, 0, width, height);
                  } else {
                    drawRawVideo(ctx, video, rect, width, mirror);
                  }
                } else {
                  drawRawVideo(ctx, video, rect, width, mirror);
                }
                renderer.renderForeground(ctx, width, height, state, 'ipad', timeSec, true);
              } else {
                renderer.render(ctx, width, height, state, 'ipad', timeSec, false);
              }
            } else {
              // Projector Mode: animated stage scenery + eye-level zombies + cached Actor Blackout Mask (zero strobing)
              renderer.renderBackdrop(ctx, width, height, state, 'projector', timeSec);
              renderer.renderForeground(ctx, width, height, state, 'projector', timeSec, false);
              const calibration = calibrationRef.current;
              if (
                cameraReady &&
                video &&
                shouldApplyActorBlackoutMask('projector', calibration) &&
                activeSegmenter &&
                blackoutCompositorRef.current
              ) {
                const shouldRefreshBlackout =
                  !hasCachedBlackout ||
                  (video.currentTime !== lastSegmentVideoTime &&
                    timestampMs - lastSegmentInference >= 66);
                if (shouldRefreshBlackout && typeof document !== 'undefined') {
                  lastSegmentVideoTime = video.currentTime;
                  lastSegmentInference = timestampMs;
                  if (!blackoutLayerCanvas) {
                    blackoutLayerCanvas = document.createElement('canvas');
                    blackoutLayerCanvas.width = 256;
                    blackoutLayerCanvas.height = 144;
                  }
                  const bCtx = blackoutLayerCanvas.getContext('2d');
                  if (bCtx) {
                    const bw = blackoutLayerCanvas.width;
                    const bh = blackoutLayerCanvas.height;
                    const scaleX = bw / Math.max(1, width);
                    const scaleY = bh / Math.max(1, height);
                    const scaledRect = {
                      x: Math.round(rect.x * scaleX),
                      y: Math.round(rect.y * scaleY),
                      width: Math.max(1, Math.round(rect.width * scaleX)),
                      height: Math.max(1, Math.round(rect.height * scaleY)),
                    };
                    const scaledPadding = Math.round(
                      calibration.blackoutPaddingPx * (bw / Math.max(bw, width / dpr))
                    );
                    runSegmenterFrameSafely(
                      activeSegmenter,
                      video,
                      nextSegmentTimestamp(timestampMs),
                      (mask) => {
                        if (!mask) return;
                        bCtx.clearRect(0, 0, bw, bh);
                        const applied = blackoutCompositorRef.current?.composite(bCtx, mask, {
                          displayMode: 'projector',
                          calibration: {
                            ...calibration,
                            blackoutPaddingPx: scaledPadding,
                          },
                          targetWidth: bw,
                          targetHeight: bh,
                          drawRect: scaledRect,
                        });
                        if (applied) {
                          hasCachedBlackout = true;
                        }
                      }
                    );
                  }
                }

                if (hasCachedBlackout && blackoutLayerCanvas && blackoutLayerCanvas.width > 0) {
                  ctx.save();
                  ctx.globalCompositeOperation = 'source-over';
                  ctx.globalAlpha = 1;
                  ctx.drawImage(blackoutLayerCanvas, 0, 0, width, height);
                  ctx.restore();
                }
              }
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    session.registerTeardown(() => {
      running = false;
      window.cancelAnimationFrame(rafId);
      combat.reset();
      if (cutoutCanvas) {
        cutoutCanvas.width = 0;
        cutoutCanvas.height = 0;
        cutoutCanvas = null;
      }
      if (maskCanvas) {
        maskCanvas.width = 0;
        maskCanvas.height = 0;
        maskCanvas = null;
      }
      if (blackoutLayerCanvas) {
        blackoutLayerCanvas.width = 0;
        blackoutLayerCanvas.height = 0;
        blackoutLayerCanvas = null;
      }
      hasCachedBlackout = false;
      maskImageData = null;
    });
  }, []);

  const handleSimulateVote = useCallback((choiceId: ChoiceId) => {
    controllerRef.current?.simulateVote(choiceId);
  }, []);

  const handleReplay = useCallback(() => {
    controllerRef.current?.replay();
  }, []);

  const votePath = roomCode ? `/vote/${roomCode}` : '';

  const topBarExtras = (context: StationRenderContext) => (
    <div className="flex items-center gap-2">
      {context.phase === 'active' && <button type="button" aria-label="สลับกล้อง" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/12 bg-black/55 px-3 text-xs font-medium text-zinc-200 backdrop-blur-md transition hover:border-white/25 hover:bg-black/75 hover:text-white" onClick={() => {
        const session = context.session;
        const camera = cameraRef.current;
        if (!session || !camera) return;
        void camera.toggleFacingMode({ session, video: videoRef.current }).then((res) => { if (res?.facingMode) setFacing(res.facingMode); else setFacing((prev) => (prev === 'user' ? 'environment' : 'user')); }).catch(error => { if (!session.signal.aborted) session.reportError(error); });
      }}><SwitchCamera className="h-4 w-4" aria-hidden="true" /><span>{facing === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'}</span></button>}
      <div
        data-testid="transport-status-badge"
        className="hidden h-10 items-center gap-1.5 rounded-full border border-white/10 bg-black/50 px-3 text-xs font-medium text-zinc-300 backdrop-blur-md sm:inline-flex"
      >
        <Radio
          className={`h-3.5 w-3.5 ${
            connectionStatus === 'connected'
              ? 'text-emerald-400'
              : 'text-amber-400'
          }`}
          aria-hidden="true"
        />
        <span>{connectionStatus === 'connected' ? 'สด' : 'โหมดจำลอง'}</span>
      </div>

      <button
        type="button"
        aria-label={muted ? 'เปิดเสียงเอฟเฟกต์' : 'ปิดเสียงเอฟเฟกต์'}
        aria-pressed={muted}
        onClick={() => setMuted((prev) => !prev)}
        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/12 bg-black/55 text-zinc-200 backdrop-blur-md transition hover:border-white/25 hover:bg-black/75 hover:text-white"
      >
        {muted ? (
          <VolumeX className="h-4 w-4 text-zinc-400" aria-hidden="true" />
        ) : (
          <Volume2 className="h-4 w-4 text-rose-400" aria-hidden="true" />
        )}
      </button>
    </div>
  );

  const bottomBar = (ctx: StationRenderContext) => {
    if (ctx.phase !== 'active' || !gameState) return null;

    if (gameState.activeWindow) {
      return (
        <div
          data-testid="sim-vote-bar"
          className="flex flex-wrap items-center justify-center gap-2 rounded-full border border-white/12 bg-black/70 px-3 py-2 backdrop-blur-md"
        >
          <span className="px-1.5 text-[11px] font-medium tracking-[0.14em] text-zinc-400 uppercase">
            จำลองโหวต
          </span>
          {gameState.activeWindow.options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`sim-vote-${opt.id}`}
              onClick={() => handleSimulateVote(opt.id)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3 text-xs font-medium text-white transition hover:border-white/35 hover:bg-white/16 active:scale-95"
            >
              <ChoiceArt choiceId={opt.id} className="h-4 w-4 shrink-0" />
              <span>{opt.labelTh}</span>
            </button>
          ))}
        </div>
      );
    }

    if (gameState.phase === 'ending') {
      return null;
    }

    return (
      <div className="inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-black/55 px-4 py-2 text-xs font-medium text-zinc-300 backdrop-blur-md">
        <span>{getSceneLabelTh(gameState)}</span>
        <span className="h-1 w-1 rounded-full bg-zinc-500" aria-hidden="true" />
        <span className="font-mono text-zinc-200">{roomCode}</span>
      </div>
    );
  };

  const settingsExtras = (ctx: StationRenderContext) => {
    if (ctx.displayMode !== 'ipad') return null;
    return (
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-zinc-200">
          ฉากหลังเวทีจำลอง
        </span>
        <button
          type="button"
          role="switch"
          aria-label="ฉากหลังเวทีจำลอง"
          aria-checked={virtualBackdropEnabled}
          onClick={() => setVirtualBackdropEnabled((prev) => !prev)}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
            virtualBackdropEnabled ? 'bg-rose-500' : 'bg-zinc-700'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
              virtualBackdropEnabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    );
  };

  return (
    <StationShell
      station={station}
      coordinator={coordinator}
      onStart={handleStart}
      topBarExtras={topBarExtras}
      bottomBar={bottomBar}
      settingsExtras={settingsExtras}
    >
      {(ctx) => (
        <HostStageSurface
          context={ctx}
          canvasRef={canvasRef}
          videoRef={videoRef}
          cameraRef={cameraRef}
          mirrorRef={mirrorRef}
          calibrationRef={calibrationRef}
          segmenterRef={segmenterRef}
          blackoutCompositorRef={blackoutCompositorRef}
          virtualBackdropEnabled={virtualBackdropEnabled}
          displayModeRef={displayModeRef}
          roomCode={roomCode}
          votePath={votePath}
          qrDataUrl={qrDataUrl}
          gameState={gameState}
          onReplay={handleReplay}
        />
      )}
    </StationShell>
  );
}

interface HostStageSurfaceProps {
  context: StationRenderContext;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraRef: React.MutableRefObject<CameraController | null>;
  mirrorRef: React.MutableRefObject<boolean>;
  calibrationRef: React.MutableRefObject<ProjectorCalibration>;
  segmenterRef: React.MutableRefObject<ManagedVisionTask<ImageSegmenterLike> | null>;
  blackoutCompositorRef: React.MutableRefObject<ActorBlackoutCompositor | null>;
  virtualBackdropEnabled: boolean;
  displayModeRef: React.MutableRefObject<StationRenderContext['displayMode']>;
  roomCode: string;
  votePath: string;
  qrDataUrl: string | null;
  gameState: ZombieVoteGameState | null;
  onReplay: () => void;
}

function HostStageSurface({
  context,
  canvasRef,
  videoRef,
  cameraRef,
  mirrorRef,
  calibrationRef,
  segmenterRef,
  blackoutCompositorRef,
  virtualBackdropEnabled,
  displayModeRef,
  roomCode,
  votePath,
  qrDataUrl,
  gameState,
  onReplay,
}: HostStageSurfaceProps) {
  useEffect(() => {
    displayModeRef.current = context.displayMode;
    mirrorRef.current = context.calibration.mirror;
    calibrationRef.current = context.calibration;
  }, [context.displayMode, context.calibration, displayModeRef, mirrorRef, calibrationRef]);

  const needsSegmenter =
    context.phase === 'active' &&
    ((context.displayMode === 'ipad' && virtualBackdropEnabled) ||
      shouldApplyActorBlackoutMask(context.displayMode, context.calibration));

  useEffect(() => {
    const session = context.session;
    if (!needsSegmenter || !session) return;
    let cancelled = false;
    let managed: ManagedVisionTask<ImageSegmenterLike> | null = null;
    const compositor = createActorBlackoutCompositor();
    blackoutCompositorRef.current = compositor;

    void createImageSegmenter({
      session,
      allowCpuFallback: true,
    })
      .then((result) => {
        if (cancelled || session.signal.aborted) {
          result.close();
          return;
        }
        managed = result;
        segmenterRef.current = result;
      })
      .catch(() => {
        // Gracefully fall back to raw camera feed / non-blackout stage if segmenter cannot initialize.
      });

    return () => {
      cancelled = true;
      if (segmenterRef.current === managed) {
        segmenterRef.current = null;
      }
      managed?.close();
      if (blackoutCompositorRef.current === compositor) {
        blackoutCompositorRef.current = null;
      }
      compositor.dispose();
    };
  }, [needsSegmenter, context.session, segmenterRef, blackoutCompositorRef]);

  const isRunning = context.phase === 'active' && gameState !== null;
  const activeWindow = gameState?.activeWindow ?? null;
  const endingMeta = gameState?.ending ? ENDING_METADATA[gameState.ending] : null;
  const boss = gameState?.zombies.find((z) => z.kind === 'boss' && z.dyingMs === 0) ?? null;

  return (
    <div className="relative h-full w-full">
      <video ref={videoRef} autoPlay playsInline muted aria-hidden="true" className={HIDDEN_CAMERA_VIDEO_CLASS} />
      <canvas
        ref={(node) => {
          canvasRef.current = node;
          context.bindWebGLCanvas(node);
        }}
        data-testid="station-stage-canvas"
        className="block h-full w-full"
      />

      {/* Compact Stage Telemetry Strip (Survivor HP, Act, Boss HP) */}
      {isRunning && gameState && (
        <div
          className={`pointer-events-none absolute left-4 z-10 flex flex-col gap-2 ${
            context.controlsVisible ? 'top-18 sm:top-20' : 'top-5'
          }`}
        >
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/12 bg-black/60 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
            <span>{getSceneLabelTh(gameState)}</span>
          </div>

          <div className="flex w-52 flex-col gap-1.5 rounded-2xl border border-white/12 bg-black/60 p-2.5 backdrop-blur-md">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-200">
              <span className="inline-flex items-center gap-1.5">
                {gameState.survivor.shieldMs > 0 ? (
                  <Shield className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Heart className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                )}
                <span>พลังชีวิต</span>
              </span>
              <span className="font-mono text-white">
                {Math.round(gameState.survivor.hp)}/{gameState.survivor.maxHp}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  gameState.survivor.shieldMs > 0
                    ? 'bg-emerald-400'
                    : gameState.survivor.hp <= 30
                      ? 'bg-rose-500'
                      : 'bg-sky-400'
                }`}
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(
                      100,
                      (gameState.survivor.hp / gameState.survivor.maxHp) * 100
                    )
                  )}%`,
                }}
              />
            </div>

            {boss && (
              <div className="mt-1 flex flex-col gap-1 border-t border-white/10 pt-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-rose-300">
                  <span>บอสซอมบี้</span>
                  <span className="font-mono">{Math.round(boss.hp)}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-all duration-150"
                    style={{
                      width: `${Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dramatic Stage Cue Banner */}
      {isRunning && gameState?.effects.bannerTextTh && !activeWindow && gameState.phase !== 'ending' && (
        <div className="pointer-events-none absolute inset-x-0 top-24 z-10 flex justify-center px-4">
          <div
            className={`rounded-full border px-5 py-2 text-sm font-semibold tracking-wide backdrop-blur-md ${
              gameState.effects.bannerTone === 'sabotage' ||
              gameState.effects.bannerTone === 'boss'
                ? 'border-rose-400/40 bg-rose-950/75 text-rose-100'
                : gameState.effects.bannerTone === 'help'
                  ? 'border-emerald-400/40 bg-emerald-950/75 text-emerald-100'
                  : 'border-sky-400/35 bg-black/75 text-white'
            }`}
          >
            {gameState.effects.bannerTextTh}
          </div>
        </div>
      )}

      {/* Animated Live Vote Tally Overlay (visible in both iPad & Projector Mode) */}
      {isRunning && activeWindow && (
        <div
          data-testid="host-decision-overlay"
          className="pointer-events-none absolute inset-x-0 bottom-20 z-10 flex justify-center px-4 sm:bottom-22"
        >
          <div className="w-full max-w-xl rounded-3xl border border-white/15 bg-black/78 p-4 shadow-2xl backdrop-blur-xl sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-[11px] font-semibold tracking-[0.2em] text-rose-400 uppercase">
                  DECISION WINDOW
                </span>
                <h2 className="text-lg font-semibold text-white sm:text-xl">
                  {activeWindow.titleTh}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1 text-xs font-medium text-zinc-200">
                  <Users className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                  <span className="font-mono">{activeWindow.totalVotes}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/20 px-3 py-1 text-sm font-semibold text-rose-200">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="font-mono">
                    {Math.max(0, Math.ceil(activeWindow.remainingMs / 1000))} วิ
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {activeWindow.options.map((opt) => {
                const count = activeWindow.counts[opt.id] ?? 0;
                const pct =
                  activeWindow.totalVotes > 0
                    ? Math.round((count / activeWindow.totalVotes) * 100)
                    : 0;
                return (
                  <div
                    key={opt.id}
                    data-tally-option={opt.id}
                    className="relative overflow-hidden rounded-2xl border border-white/12 bg-white/[0.05] px-3.5 py-2.5"
                  >
                    <div
                      className={`absolute inset-y-0 left-0 bg-gradient-to-r opacity-35 transition-all duration-300 ${getOptionAccentClass(
                        opt.id
                      )}`}
                      style={{ width: `${pct}%` }}
                    />
                    <div className="relative flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <ChoiceArt choiceId={opt.id} className="h-7 w-7 shrink-0 text-white" />
                        <span className="text-sm font-semibold text-white sm:text-base">
                          {opt.labelTh}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-sm">
                        <span className="text-zinc-300">{pct}%</span>
                        <span className="min-w-7 rounded-full bg-black/50 px-2 py-0.5 text-center font-semibold text-white">
                          {count}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Theatrical Ending Overlay + 1-Tap เล่นใหม่ preserving exact Room & QR */}
      {isRunning && gameState?.phase === 'ending' && gameState.ending && endingMeta && (
        <div
          data-testid="host-ending-overlay"
          className="absolute inset-0 z-10 flex items-center justify-center px-4"
        >
          <div className="flex w-full max-w-sm flex-col items-center gap-5 rounded-3xl border border-white/18 bg-black/82 p-6 text-center shadow-2xl backdrop-blur-xl">
            <EndingArt endingId={gameState.ending} className="h-20 w-20" />
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold tracking-[0.22em] text-zinc-400 uppercase">
                {endingMeta.subtitleEn}
              </span>
              <h2 className="text-2xl font-bold text-white">
                {endingMeta.titleTh}
              </h2>
            </div>

            <button
              type="button"
              onClick={onReplay}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-zinc-950 shadow-[0_0_24px_rgba(255,255,255,0.2)] transition hover:bg-zinc-100 active:scale-[0.98]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>เล่นใหม่</span>
            </button>
          </div>
        </div>
      )}

      {/* Persistent Scannable Corner Room QR Code (stays live across replay & Projector Mode) */}
      {isRunning && roomCode && (
        <aside
          data-testid="room-qr-card"
          data-room-code={roomCode}
          data-vote-path={votePath}
          aria-label="รหัสห้องและคิวอาร์โค้ดโหวต"
          className="fixed right-3 bottom-3 z-20 flex flex-col items-center gap-1.5 rounded-2xl border border-white/15 bg-black/80 p-2.5 text-center shadow-2xl backdrop-blur-xl sm:right-4 sm:bottom-4"
        >
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl bg-white p-1 sm:h-24 sm:w-24">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR ห้อง ${roomCode}`}
                className="h-full w-full object-contain"
              />
            ) : (
              <span className="font-mono text-xs font-bold text-zinc-900">
                {roomCode}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono font-bold tracking-[0.16em] text-white">
              {roomCode}
            </span>
            <span className="inline-flex items-center gap-1 text-zinc-400">
              <Users className="h-3 w-3" aria-hidden="true" />
              <span className="font-mono">
                {gameState?.connectedVoterCount ?? 0}
              </span>
            </span>
          </div>
        </aside>
      )}
    </div>
  );
}
