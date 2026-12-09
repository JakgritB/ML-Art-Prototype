// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import { StationCoordinator } from '@/lib/lifecycle/station-lifecycle';
import type {
  ImageSegmenterResultLike,
  VisionRuntimeBackend,
  VisionWasmFileset,
} from '@/lib/vision/mediapipe';
import type {
  Compositor2DContextLike,
  DrawableCloseableBitmap,
  Offscreen2DSurface,
} from '@/lib/rebel-shadow/compositor';
import { RebelShadowStation } from './RebelShadowStation';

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

function createFakeMediaSetup() {
  const createdTracks: Array<{ stop: ReturnType<typeof vi.fn> }> = [];
  const getUserMedia = vi.fn(async () => {
    const track = { stop: vi.fn() };
    createdTracks.push(track);
    return {
      getTracks: () => [track],
    };
  });
  return { getUserMedia, createdTracks };
}

function createFakeVisionSetup(options: { failGpu?: boolean } = {}) {
  const closedMasks: Array<ReturnType<typeof vi.fn>> = [];
  const segmenterClose = vi.fn();
  const segmentForVideo = vi.fn(
    (
      _video: TexImageSource,
      _ts: number,
      cb: (result: ImageSegmenterResultLike) => void
    ) => {
      const bgClose = vi.fn();
      const fgClose = vi.fn();
      closedMasks.push(bgClose, fgClose);
      const fg = new Float32Array(16);
      // Person blob on right half of 4x4 mask
      fg[2] = 0.95;
      fg[3] = 0.95;
      fg[6] = 0.95;
      fg[7] = 0.95;
      cb({
        confidenceMasks: [
          {
            width: 4,
            height: 4,
            getAsFloat32Array: () => new Float32Array(16).fill(0.05),
            close: bgClose,
          },
          {
            width: 4,
            height: 4,
            getAsFloat32Array: () => fg,
            close: fgClose,
          },
        ],
      });
    }
  );

  const fileset = {
    wasmLoaderPath: 'fake.js',
    wasmBinaryPath: 'fake.wasm',
  } as VisionWasmFileset;

  const createImageSegmenter = vi.fn(async (_fs, opts) => {
    if (options.failGpu && opts.baseOptions?.delegate === 'GPU') {
      throw new Error('GPU init failed on iOS Safari');
    }
    return {
      getLabels: () => ['background', 'person'],
      segmentForVideo,
      close: segmenterClose,
    };
  });

  const backend: VisionRuntimeBackend = {
    resolveVisionFileset: vi.fn().mockResolvedValue(fileset),
    createImageSegmenter,
    createHandLandmarker: vi.fn(),
    createPoseLandmarker: vi.fn(),
  };

  return { backend, createImageSegmenter, segmentForVideo, segmenterClose, closedMasks };
}

function createFake2DContext(): Compositor2DContextLike {
  return {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '#000000',
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    createRadialGradient: vi.fn(
      () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient
    ),
  };
}

function createFakeSurface(name: string): Offscreen2DSurface {
  return {
    width: 0,
    height: 0,
    ctx: createFake2DContext(),
    source: { kind: name } as unknown as CanvasImageSource,
    putRgba: vi.fn(),
    dispose: vi.fn(),
  };
}

describe('RebelShadowStation — App Shell & Lifecycle Seam', () => {
  it('renders clean SVG icon toggles for both Shadow Appearances and all 3 Shadow Behaviors with zero emojis and does not auto-open camera', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionSetup();

    const { container } = render(
      <RebelShadowStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    // Must not auto-request camera before explicit 1-tap gesture
    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'เริ่มเล่น' })).toBeInTheDocument();

    // Shadow Appearance toggles: Silhouette (เงาดำ) & Live Cutout (ก็อปตัวจริง)
    const silhouetteBtn = screen.getByRole('button', { name: /เงาดำ/ });
    const cutoutBtn = screen.getByRole('button', { name: /ก็อปตัวจริง/ });
    expect(silhouetteBtn).toHaveAttribute('aria-pressed', 'true');
    expect(cutoutBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(cutoutBtn);
    expect(cutoutBtn).toHaveAttribute('aria-pressed', 'true');
    expect(silhouetteBtn).toHaveAttribute('aria-pressed', 'false');

    // Shadow Behavior toggles: Opposite (สวนทาง), Delayed Rebel (ดีเลย์กบฏ), Freeze & Drift (แช่แข็ง)
    const oppositeBtn = screen.getByRole('button', { name: /สวนทาง/ });
    const delayedBtn = screen.getByRole('button', { name: /ดีเลย์กบฏ/ });
    const freezeBtn = screen.getByRole('button', { name: /แช่แข็ง/ });

    expect(oppositeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.queryByRole('button', { name: /แช่แข็งเงา/ })
    ).not.toBeInTheDocument();

    await user.click(delayedBtn);
    expect(delayedBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(freezeBtn);
    expect(freezeBtn).toHaveAttribute('aria-pressed', 'true');
    // Contextual Freeze/Release trigger and Lock/Drift sub-toggle appear
    expect(
      screen.getByRole('button', { name: /แช่แข็งเงา/ })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ตรึงนิ่ง/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ลอยออก/ })).toBeInTheDocument();

    assertDomHasNoEmojis(container, 'RebelShadowStation controls');
  });

  it('starts segmentation with GPU->CPU fallback, closes every MPMask, supports camera flip & Projector Mode, and closes all ring-buffer & frozen bitmaps, segmenter, and camera tracks on exit', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionSetup({ failGpu: true });

    const createdBitmaps: Array<{ close: ReturnType<typeof vi.fn> }> = [];
    const createSnapshot = vi.fn(async () => {
      const close = vi.fn();
      const bmp = {
        width: 480,
        height: 270,
        close,
      } as unknown as DrawableCloseableBitmap;
      createdBitmaps.push({ close });
      return bmp;
    });

    const createdSurfaces: Offscreen2DSurface[] = [];
    const createSurface = vi.fn((role: string) => {
      const s = createFakeSurface(role);
      createdSurfaces.push(s);
      return s;
    });

    // Capture rAF callbacks so we can deterministically step frames
    const rafQueue: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
      });
    const cancelRafSpy = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation(() => {});

    const fakeStageCtx = createFake2DContext();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fakeStageCtx as unknown as CanvasRenderingContext2D);

    try {
      const { container, unmount } = render(
        <RebelShadowStation
          coordinator={coordinator}
          mediaDevices={{ getUserMedia: media.getUserMedia }}
          isSecureContext={true}
          visionBackend={vision.backend}
          createSnapshot={createSnapshot}
          createCompositorSurface={createSurface}
          initialBehavior="delayed-rebel"
        />
      );

      // Start Station via explicit 1-tap button
      await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));

      await waitFor(() => {
        const shell = container.querySelector(
          '[data-station-shell="rebel-shadow"]'
        );
        expect(shell).toHaveAttribute('data-lifecycle-phase', 'active');
      });

      // Verify GPU -> CPU fallback with selfie_segmenter_landscape & confidenceMasks
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(2);
      expect(
        vision.createImageSegmenter.mock.calls[0][1].baseOptions.delegate
      ).toBe('GPU');
      expect(
        vision.createImageSegmenter.mock.calls[1][1].baseOptions.delegate
      ).toBe('CPU');
      expect(
        vision.createImageSegmenter.mock.calls[1][1].outputConfidenceMasks
      ).toBe(true);
      expect(
        vision.createImageSegmenter.mock.calls[1][1].outputCategoryMask
      ).toBe(false);

      // Prepare fake live video metrics on the hidden <video>
      const video = container.querySelector('video')!;
      expect(video).toHaveAttribute('playsinline');
      Object.defineProperty(video, 'readyState', {
        configurable: true,
        value: 4,
      });
      Object.defineProperty(video, 'videoWidth', {
        configurable: true,
        value: 1280,
      });
      Object.defineProperty(video, 'videoHeight', {
        configurable: true,
        value: 720,
      });

      // Step 2 frames in Delayed Rebel to populate ring-buffer bitmaps
      let fakeVideoTime = 1.0;
      Object.defineProperty(video, 'currentTime', {
        configurable: true,
        get: () => fakeVideoTime,
      });

      await act(async () => {
        const cb1 = rafQueue.shift();
        cb1?.(1000);
        await Promise.resolve();
      });

      fakeVideoTime = 1.1;
      await act(async () => {
        const cb2 = rafQueue.shift();
        cb2?.(1100);
        await Promise.resolve();
      });

      expect(vision.segmentForVideo).toHaveBeenCalledTimes(2);
      // Every per-frame MPMask MUST have been closed (#6193)
      expect(vision.closedMasks).toHaveLength(4);
      for (const maskClose of vision.closedMasks) {
        expect(maskClose).toHaveBeenCalledTimes(1);
      }
      // Two ring-buffer bitmaps captured
      expect(createdBitmaps.length).toBe(2);

      // Toggle front/rear camera in iPad Mode -> stops old track before opening new stream
      await user.click(screen.getByRole('button', { name: /สลับกล้อง/i }));
      await waitFor(() => {
        expect(media.createdTracks.length).toBe(2);
      });
      expect(media.createdTracks[0].stop).toHaveBeenCalledTimes(1);

      // Switch to Freeze & Drift -> releases previous delayed ring-buffer bitmaps immediately!
      await user.click(screen.getByRole('button', { name: /แช่แข็ง/ }));
      expect(createdBitmaps[0].close).toHaveBeenCalledTimes(1);
      expect(createdBitmaps[1].close).toHaveBeenCalledTimes(1);

      // Trigger Freeze capture
      await user.click(screen.getByRole('button', { name: /แช่แข็งเงา/ }));
      await waitFor(() => {
        expect(createdBitmaps.length).toBe(3);
      });
      expect(
        screen.getByRole('button', { name: /ปล่อยเงา/ })
      ).toBeInTheDocument();

      // Switch to Projector Mode -> pure #000000 backdrop, hides bottom pill, opens calibration via H
      await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
      const shellRoot = container.querySelector(
        '[data-station-shell="rebel-shadow"]'
      )!;
      expect(shellRoot).toHaveAttribute('data-display-mode', 'projector');
      expect(shellRoot).toHaveStyle({ backgroundColor: '#000000' });
      expect(
        screen.queryByRole('group', { name: /Shadow Appearance/i })
      ).toBeInTheDocument();

      await user.keyboard('h');
      expect(
        screen.getByRole('dialog', { name: /ตั้งค่าสเตชัน/i })
      ).toBeInTheDocument();
      assertDomHasNoEmojis(container, 'RebelShadowStation Projector Mode');

      // Exit Station (unmount) -> closes frozen bitmap, ImageSegmenter, compositor surfaces, and stops all tracks
      unmount();

      expect(createdBitmaps[2].close).toHaveBeenCalledTimes(1);
      expect(vision.segmenterClose).toHaveBeenCalledTimes(1);
      for (const track of media.createdTracks) {
        expect(track.stop).toHaveBeenCalled();
      }
      for (const surface of createdSurfaces) {
        expect(surface.dispose).toHaveBeenCalled();
      }
      expect(coordinator.getActiveStationId()).toBeNull();
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      getContextSpy.mockRestore();
    }
  });

  it('tears down active resources on visibilitychange and recovers cleanly on 1-tap เริ่มต่อ', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionSetup();

    render(
      <RebelShadowStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));
    await waitFor(() => {
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(1);
    });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    fireEvent(document, new Event('visibilitychange'));

    expect(vision.segmenterClose).toHaveBeenCalledTimes(1);
    expect(media.createdTracks[0].stop).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    fireEvent(document, new Event('visibilitychange'));

    await user.click(screen.getByRole('button', { name: 'เริ่มต่อ' }));
    await waitFor(() => {
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(2);
    });
  });

  it('defaults Rebel Shadow large and centered in Projector Mode with adjustable scale and horizontal offset sliders', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionSetup();

    render(
      <RebelShadowStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
    await user.keyboard('h');

    const scaleSlider = screen.getByRole('slider', { name: /ขนาดเงา/i });
    const offsetXSlider = screen.getByRole('slider', { name: /^ตำแหน่งเงา$/i });
    const offsetYSlider = screen.getByRole('slider', { name: /ตำแหน่งเงา Y/i });
    expect(Number((scaleSlider as HTMLInputElement).value)).toBeGreaterThan(1);
    expect(scaleSlider).toHaveAttribute('max', '3');
    expect(offsetXSlider).toHaveValue('0');
    expect(offsetYSlider).toHaveValue('0');

    fireEvent.change(scaleSlider, { target: { value: '2.4' } });
    fireEvent.change(offsetXSlider, { target: { value: '0.2' } });
    fireEvent.change(offsetYSlider, { target: { value: '-0.15' } });
    expect(scaleSlider).toHaveValue('2.4');
    expect(offsetXSlider).toHaveValue('0.2');
    expect(offsetYSlider).toHaveValue('-0.15');
  });
});
