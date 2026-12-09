// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import { StationCoordinator } from '@/lib/lifecycle/station-lifecycle';
import type { HandLandmark } from '@/lib/superpower/gesture-classifier';
import type { GlowSpriteSurface } from '@/lib/superpower/renderer';
import type { SuperpowerAudioContextLike } from '@/lib/superpower/sfx';
import type { MaskCanvasSurface } from '@/lib/vision/actor-blackout-mask';
import type {
  ImageSegmenterResultLike,
  VisionRuntimeBackend,
  VisionWasmFileset,
} from '@/lib/vision/mediapipe';
import { SuperpowerStation } from './SuperpowerStation';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

function buildHand(spec: {
  centerX?: number;
  centerY?: number;
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}): HandLandmark[] {
  const cx = spec.centerX ?? 0.5;
  const cy = spec.centerY ?? 0.5;
  const s = 0.12;
  const pt = (lx: number, ly: number): HandLandmark => ({
    x: cx + lx * s,
    y: cy + ly * s,
    z: 0,
  });

  const finger = (bx: number, by: number, len: number, ext: boolean) => {
    const mcp = pt(bx, by);
    if (ext) {
      return [
        mcp,
        pt(bx * 1.08, by - len * 0.42),
        pt(bx * 1.12, by - len * 0.74),
        pt(bx * 1.15, by - len),
      ];
    }
    return [
      mcp,
      pt(bx * 0.95, by - len * 0.24),
      pt(bx * 0.75, by + 0.06),
      pt(bx * 0.6, by + 0.32),
    ];
  };

  return [
    pt(0, 0.85),
    pt(-0.32, 0.62),
    pt(-0.56, 0.34),
    spec.thumb ? pt(-0.82, 0.08) : pt(-0.34, 0.16),
    spec.thumb ? pt(-1.05, -0.18) : pt(-0.1, 0.12),
    ...finger(-0.38, -0.02, 1.05, spec.index),
    ...finger(-0.1, -0.1, 1.18, spec.middle),
    ...finger(0.18, -0.04, 1.08, spec.ring),
    ...finger(0.42, 0.1, 0.86, spec.pinky),
  ];
}

const OPEN_PALM = buildHand({
  thumb: true,
  index: true,
  middle: true,
  ring: true,
  pinky: true,
});
const INDEX_POINT = buildHand({
  thumb: false,
  index: true,
  middle: false,
  ring: false,
  pinky: false,
});
const FIST = buildHand({
  thumb: false,
  index: false,
  middle: false,
  ring: false,
  pinky: false,
});
const TWO_OPEN_HANDS = [
  buildHand({
    centerX: 0.3,
    centerY: 0.5,
    thumb: true,
    index: true,
    middle: true,
    ring: true,
    pinky: true,
  }),
  buildHand({
    centerX: 0.7,
    centerY: 0.5,
    thumb: true,
    index: true,
    middle: true,
    ring: true,
    pinky: true,
  }),
];

function createTestHarness(options: { failGpu?: boolean } = {}) {
  let currentLandmarks: HandLandmark[][] = [];
  const createdTracks: Array<{ stop: ReturnType<typeof vi.fn>; facing: string }> =
    [];
  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    const video = constraints.video as MediaTrackConstraints | boolean;
    const facing =
      typeof video === 'object' && video?.facingMode
        ? String(
            typeof video.facingMode === 'string'
              ? video.facingMode
              : (video.facingMode as ConstrainDOMStringParameters).ideal ?? 'any'
          )
        : 'fallback';
    const track = { stop: vi.fn(), facing };
    createdTracks.push(track);
    return {
      getTracks: () => [track],
    };
  });

  const handClose = vi.fn();
  const segmenterClose = vi.fn();
  const closedMasks: Array<ReturnType<typeof vi.fn>> = [];
  const fileset = {
    wasmLoaderPath: 'fake.js',
    wasmBinaryPath: 'fake.wasm',
  } as VisionWasmFileset;

  const visionBackend: VisionRuntimeBackend = {
    resolveVisionFileset: vi.fn().mockResolvedValue(fileset),
    createHandLandmarker: vi.fn(async (_fs, opts) => {
      if (options.failGpu && opts.baseOptions?.delegate === 'GPU') {
        throw new Error('GPU unavailable');
      }
      return {
        detectForVideo: () => ({
          landmarks: currentLandmarks.map((hand) =>
            hand.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0, visibility: 1 }))
          ),
          worldLandmarks: [],
          handedness: [],
          handednesses: [],
        }),
        close: handClose,
      };
    }),
    createImageSegmenter: vi.fn(async (_fs, opts) => {
      if (options.failGpu && opts.baseOptions?.delegate === 'GPU') {
        throw new Error('GPU unavailable');
      }
      return {
        getLabels: () => ['background', 'person'],
        segmentForVideo: (
          _video: TexImageSource,
          _ts: number,
          cb: (result: ImageSegmenterResultLike) => void
        ) => {
          const closeA = vi.fn();
          const closeB = vi.fn();
          closedMasks.push(closeA, closeB);
          cb({
            confidenceMasks: [
              {
                width: 4,
                height: 4,
                getAsFloat32Array: () => new Float32Array(16).fill(0.1),
                close: closeA,
              },
              {
                width: 4,
                height: 4,
                getAsFloat32Array: () => new Float32Array(16).fill(0.95),
                close: closeB,
              },
            ],
          });
        },
        close: segmenterClose,
      };
    }),
    createPoseLandmarker: vi.fn(),
  };

  const audioClose = vi.fn(async () => {
    fakeAudioCtx.state = 'closed';
  });
  const masterGainSetValue = vi.fn();
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  let gainCalls = 0;
  const fakeAudioCtx: SuperpowerAudioContextLike & { state: string } = {
    state: 'suspended',
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn(async () => {
      fakeAudioCtx.state = 'running';
    }),
    close: audioClose,
    createGain: vi.fn(() => {
      gainCalls += 1;
      return {
        gain:
          gainCalls === 1
            ? { ...param(), setValueAtTime: masterGainSetValue }
            : param(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }),
    createOscillator: vi.fn(() => ({
      type: 'sine' as OscillatorType,
      frequency: param(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      type: 'bandpass' as BiquadFilterType,
      frequency: param(),
      Q: param(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBuffer: vi.fn((_c: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
  };

  const blackoutPutRgba = vi.fn();
  const blackoutSource = { kind: 'blackout-mask' } as unknown as CanvasImageSource;
  const createBlackoutSurface = (): MaskCanvasSurface => ({
    width: 0,
    height: 0,
    putRgba: blackoutPutRgba,
    source: blackoutSource,
    dispose: vi.fn(),
  });

  const createGlowSprite = (palette: string, size: number): GlowSpriteSurface => ({
    source: { kind: 'glow-sprite', palette } as unknown as CanvasImageSource,
    size,
    dispose: vi.fn(),
  });

  return {
    setLandmarks(hands: HandLandmark[][]) {
      currentLandmarks = hands;
    },
    mediaDevices: { getUserMedia },
    getUserMedia,
    createdTracks,
    visionBackend,
    handClose,
    segmenterClose,
    closedMasks,
    createAudioContext: vi.fn(() => fakeAudioCtx),
    audioClose,
    masterGainSetValue,
    createBlackoutSurface,
    blackoutPutRgba,
    blackoutSource,
    createGlowSprite,
  };
}

function installCanvas2DMock() {
  const drawCalls: Array<{ source: unknown; fillStyle: unknown }> = [];
  let shadowBlurSet = false;
  const ctx: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#ffffff',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    save: vi.fn(),
    restore: vi.fn(() => {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    drawImage: vi.fn((source: unknown) => {
      drawCalls.push({ source, fillStyle: ctx.fillStyle });
    }),
  };
  Object.defineProperty(ctx, 'shadowBlur', {
    configurable: true,
    get: () => 0,
    set: () => {
      shadowBlurSet = true;
      throw new Error('Forbidden shadowBlur');
    },
  });

  const spy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);

  return {
    ctx,
    drawCalls,
    wasShadowBlurSet: () => shadowBlurSet,
    restore: () => spy.mockRestore(),
  };
}

function installControlledRaf() {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();

  const rafSpy = vi
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb: FrameRequestCallback) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    });

  const cafSpy = vi
    .spyOn(window, 'cancelAnimationFrame')
    .mockImplementation((id: number) => {
      callbacks.delete(id);
    });

  const stepFrame = (timeMs: number) => {
    const entries = Array.from(callbacks.entries());
    callbacks.clear();
    for (const [, cb] of entries) {
      cb(timeMs);
    }
  };

  return {
    stepFrame,
    pendingCount: () => callbacks.size,
    restore: () => {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    },
  };
}

describe('SuperpowerStation (Station 2) — App Shell & Lifecycle Seam', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders zero manual power-switch buttons, zero emojis, faint 4-SVG hand-pose bar, and defers hardware start until 1-tap เปิดกล้อง', () => {
    const harness = createTestHarness();
    const coordinator = new StationCoordinator();

    const { container } = render(
      <SuperpowerStation
        coordinator={coordinator}
        mediaDevices={harness.mediaDevices}
        isSecureContext={true}
        visionBackend={harness.visionBackend}
        createAudioContext={harness.createAudioContext}
        createGlowSprite={harness.createGlowSprite}
        createBlackoutSurface={harness.createBlackoutSurface}
      />
    );

    // Must not start hardware before user gesture
    expect(harness.getUserMedia).not.toHaveBeenCalled();
    expect(harness.visionBackend.createHandLandmarker).not.toHaveBeenCalled();
    expect(harness.createAudioContext).not.toHaveBeenCalled();

    // Faint 4-SVG hand-pose indicator bar with ZERO manual power-switch buttons
    const gestureBar = screen.getByRole('list', {
      name: /ตัวบอกท่าทางพลังพิเศษ/i,
    });
    expect(gestureBar.querySelectorAll('button').length).toBe(0);

    const items = gestureBar.querySelectorAll('[data-gesture]');
    expect(items.length).toBe(4);
    expect(
      Array.from(items).map((el) => el.getAttribute('data-gesture'))
    ).toEqual(['open-palm', 'index-point', 'fist-charge', 'two-hand-arc']);

    // Every indicator uses a bespoke SVG icon
    items.forEach((item) => {
      expect(item.querySelector('svg')).not.toBeNull();
      expect(item).toHaveAttribute('data-active', 'false');
    });

    // Top bar has camera flip (iPad Mode) + mute toggle
    expect(
      screen.getByRole('button', { name: /สลับกล้อง/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /เสียงเอฟเฟกต์/i })
    ).toBeInTheDocument();

    assertDomHasNoEmojis(container, 'SuperpowerStation idle');
  });

  it('highlights active Gesture automatically from HandLandmarker (with GPU->CPU fallback), supports camera flip & mute, applies Projector Actor Blackout Mask without raw video, and tears down all resources cleanly on exit', async () => {
    const user = userEvent.setup();
    const canvasMock = installCanvas2DMock();
    const raf = installControlledRaf();
    const harness = createTestHarness({ failGpu: true });
    const coordinator = new StationCoordinator();

    const { container, unmount } = render(
      <SuperpowerStation
        coordinator={coordinator}
        mediaDevices={harness.mediaDevices}
        isSecureContext={true}
        visionBackend={harness.visionBackend}
        createAudioContext={harness.createAudioContext}
        createGlowSprite={harness.createGlowSprite}
        createBlackoutSurface={harness.createBlackoutSurface}
      />
    );

    const videoEl = container.querySelector('video') as HTMLVideoElement;
    expect(videoEl).not.toBeNull();
    let mockVideoTime = 0;
    Object.defineProperty(videoEl, 'readyState', {
      configurable: true,
      get: () => 4,
    });
    Object.defineProperty(videoEl, 'videoWidth', {
      configurable: true,
      get: () => 640,
    });
    Object.defineProperty(videoEl, 'videoHeight', {
      configurable: true,
      get: () => 480,
    });
    Object.defineProperty(videoEl, 'currentTime', {
      configurable: true,
      get: () => mockVideoTime,
    });
    videoEl.play = vi.fn().mockResolvedValue(undefined);

    // 1. Start Station via 1-tap เปิดกล้อง
    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));

    await waitFor(() => {
      expect(
        container.querySelector('[data-station-shell="superpower"]')
      ).toHaveAttribute('data-lifecycle-phase', 'active');
    });

    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);
    expect(harness.visionBackend.createHandLandmarker).toHaveBeenCalledTimes(2); // GPU failed -> CPU fallback
    expect(harness.createAudioContext).toHaveBeenCalledTimes(1);
    // ImageSegmenter is NOT loaded in iPad Mode
    expect(harness.visionBackend.createImageSegmenter).not.toHaveBeenCalled();

    const advanceVideoFrame = (timeMs: number) => {
      mockVideoTime += 0.05;
      act(() => {
        raf.stepFrame(timeMs);
      });
    };

    // 2. Show open-palm for >= 150 ms -> open-palm icon lights up automatically!
    harness.setLandmarks([OPEN_PALM]);
    advanceVideoFrame(100);
    advanceVideoFrame(180);
    advanceVideoFrame(260);

    expect(
      container.querySelector('[data-gesture="open-palm"]')
    ).toHaveAttribute('data-active', 'true');
    expect(
      container.querySelector('[data-gesture="index-point"]')
    ).toHaveAttribute('data-active', 'false');

    // 3. Switch to index-point -> index-point highlights automatically
    harness.setLandmarks([INDEX_POINT]);
    advanceVideoFrame(320);
    advanceVideoFrame(480);
    expect(
      container.querySelector('[data-gesture="index-point"]')
    ).toHaveAttribute('data-active', 'true');

    // 4. Switch to fist-charge -> fist-charge highlights
    harness.setLandmarks([FIST]);
    advanceVideoFrame(560);
    advanceVideoFrame(720);
    expect(
      container.querySelector('[data-gesture="fist-charge"]')
    ).toHaveAttribute('data-active', 'true');

    // 5. Switch to two-hand-arc -> two-hand-arc highlights
    harness.setLandmarks(TWO_OPEN_HANDS);
    advanceVideoFrame(800);
    advanceVideoFrame(960);
    expect(
      container.querySelector('[data-gesture="two-hand-arc"]')
    ).toHaveAttribute('data-active', 'true');

    // Zero shadowBlur touched during rendering
    expect(canvasMock.wasShadowBlurSet()).toBe(false);
    // Live camera video WAS drawn in iPad Mode
    expect(canvasMock.drawCalls.some((c) => c.source === videoEl)).toBe(true);

    // 6. Toggle mute button silences SFX master gain
    const muteBtn = screen.getByRole('button', { name: /ปิดเสียงเอฟเฟกต์/i });
    await user.click(muteBtn);
    expect(
      screen.getByRole('button', { name: /เปิดเสียงเอฟเฟกต์/i })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(harness.masterGainSetValue).toHaveBeenCalledWith(0, expect.any(Number));

    // 7. Front/rear camera flip stops prior track and opens rear camera
    const firstTrack = harness.createdTracks[0];
    await user.click(screen.getByRole('button', { name: /สลับกล้อง/i }));
    await waitFor(() => {
      expect(harness.getUserMedia).toHaveBeenCalledTimes(2);
    });
    expect(firstTrack.stop).toHaveBeenCalledTimes(1);
    expect(harness.createdTracks[1].facing).toBe('environment');

    assertDomHasNoEmojis(container, 'SuperpowerStation active iPad Mode');

    // 8. Switch to Projector Mode -> pure #000000 backdrop, renders full unobstructed VFX by default (Actor Blackout Mask defaults OFF so hand powers stay visible)
    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
    const shell = container.querySelector('[data-station-shell="superpower"]')!;
    expect(shell).toHaveAttribute('data-display-mode', 'projector');
    expect(shell).toHaveStyle({ backgroundColor: '#000000' });
    // Controls remain visible until the idle timeout.
    expect(
      screen.queryByRole('button', { name: /สลับกล้อง/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: /ตัวบอกท่าทางพลังพิเศษ/i })
    ).toBeInTheDocument();
    expect(harness.visionBackend.createImageSegmenter).not.toHaveBeenCalled();

    // Turning optional Actor Blackout Mask ON in Station Settings lazily loads ImageSegmenter (GPU -> CPU fallback)
    await user.keyboard('h');
    await user.click(screen.getByRole('switch', { name: /Actor Blackout Mask/i }));
    await waitFor(() => {
      expect(harness.visionBackend.createImageSegmenter).toHaveBeenCalledTimes(2);
    });

    canvasMock.drawCalls.length = 0;
    advanceVideoFrame(1100);

    // Raw video MUST NOT be drawn in Projector Mode; Actor Blackout Mask IS drawn & MPMasks closed
    expect(canvasMock.drawCalls.some((c) => c.source === videoEl)).toBe(false);
    expect(
      canvasMock.drawCalls.some((c) => c.source === harness.blackoutSource)
    ).toBe(true);
    expect(harness.blackoutPutRgba).toHaveBeenCalled();
    expect(harness.closedMasks.length).toBeGreaterThanOrEqual(2);
    harness.closedMasks.forEach((closeFn) => {
      expect(closeFn).toHaveBeenCalledTimes(1);
    });

    assertDomHasNoEmojis(container, 'SuperpowerStation Projector Mode');

    // 9. Exiting / unmounting cleanly closes HandLandmarker, ImageSegmenter, camera tracks, rAF, and AudioContext
    unmount();

    expect(harness.handClose).toHaveBeenCalledTimes(1);
    expect(harness.segmenterClose).toHaveBeenCalledTimes(1);
    expect(harness.audioClose).toHaveBeenCalledTimes(1);
    harness.createdTracks.forEach((track) => {
      expect(track.stop).toHaveBeenCalled();
    });
    expect(videoEl.srcObject).toBeNull();
    expect(raf.pendingCount()).toBe(0);
    expect(coordinator.getActiveStationId()).toBeNull();
  });
});
