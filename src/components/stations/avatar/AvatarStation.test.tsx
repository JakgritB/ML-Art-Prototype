// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import {
  StationCoordinator,
  StationLifecycleController,
} from '@/lib/lifecycle/station-lifecycle';
import type {
  ImageSegmenterResultLike,
  VisionRuntimeBackend,
  VisionWasmFileset,
} from '@/lib/vision/mediapipe';
import { AvatarStation } from './AvatarStation';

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
  const requestedConstraints: MediaStreamConstraints[] = [];

  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    requestedConstraints.push(constraints);
    const track = { stop: vi.fn() };
    createdTracks.push(track);
    return {
      getTracks: () => [track],
    };
  });

  return { getUserMedia, createdTracks, requestedConstraints };
}

function createFakeVisionBackend(options: { failPoseGpu?: boolean } = {}) {
  const closedPoseTasks: number[] = [];
  const closedSegmenterTasks: number[] = [];
  let poseCounter = 0;
  let segmenterCounter = 0;

  const fileset = {
    wasmLoaderPath: 'fake.js',
    wasmBinaryPath: 'fake.wasm',
  } as VisionWasmFileset;

  const createPoseLandmarker = vi.fn(async (_fs, opts) => {
    if (options.failPoseGpu && opts.baseOptions?.delegate === 'GPU') {
      throw new Error('WebGL GPU delegate unavailable');
    }
    const id = ++poseCounter;
    return {
      detectForVideo: () => ({
        landmarks: [],
        worldLandmarks: [],
        close: vi.fn(),
      }),
      close: vi.fn(() => {
        closedPoseTasks.push(id);
      }),
    };
  });

  const createImageSegmenter = vi.fn(async () => {
    const id = ++segmenterCounter;
    return {
      getLabels: () => ['background', 'person'],
      segmentForVideo: (
        _video: TexImageSource,
        _ts: number,
        cb: (result: ImageSegmenterResultLike) => void
      ) => {
        cb({
          confidenceMasks: [
            {
              width: 4,
              height: 4,
              getAsFloat32Array: () => new Float32Array(16).fill(0.1),
              close: vi.fn(),
            },
            {
              width: 4,
              height: 4,
              getAsFloat32Array: () => new Float32Array(16).fill(0.9),
              close: vi.fn(),
            },
          ],
        });
      },
      close: vi.fn(() => {
        closedSegmenterTasks.push(id);
      }),
    };
  });

  const backend: VisionRuntimeBackend = {
    resolveVisionFileset: vi.fn().mockResolvedValue(fileset),
    createImageSegmenter,
    createHandLandmarker: vi.fn(),
    createPoseLandmarker,
  };

  return {
    backend,
    createPoseLandmarker,
    createImageSegmenter,
    closedPoseTasks,
    closedSegmenterTasks,
  };
}

describe('AvatarStation — App Shell & Lifecycle Seam', () => {
  it('stays idle without requesting camera or MediaPipe models before 1-tap start and renders zero emojis', () => {
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionBackend();

    const { container } = render(
      <AvatarStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(vision.createPoseLandmarker).not.toHaveBeenCalled();
    expect(vision.createImageSegmenter).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'เริ่มเล่น' })).toBeInTheDocument();
    expect(screen.queryByTestId('avatar-pip-preview')).not.toBeInTheDocument();
    assertDomHasNoEmojis(container, 'AvatarStation idle');
  });

  it('runs PoseLandmarker Lite (with GPU->CPU fallback) in iPad Mode with PiP camera, 3 style toggles, and camera flip without loading ImageSegmenter', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionBackend({ failPoseGpu: true });

    const { container, unmount } = render(
      <AvatarStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));

    await waitFor(() => {
      const shell = container.querySelector('[data-station-shell="avatar"]');
      expect(shell).toHaveAttribute('data-lifecycle-phase', 'active');
    });

    // PoseLandmarker attempted GPU then fell back to CPU cleanly; ImageSegmenter MUST NOT load in iPad Mode
    expect(vision.createPoseLandmarker).toHaveBeenCalledTimes(2);
    expect(vision.createImageSegmenter).not.toHaveBeenCalled();
    expect(media.createdTracks).toHaveLength(1);

    // Compact corner PiP preview is visible in iPad Mode
    const pip = screen.getByTestId('avatar-pip-preview');
    expect(pip).toBeInTheDocument();
    const video = container.querySelector('video')!;
    expect(video).toHaveAttribute('playsinline');
    expect(video.muted).toBe(true);

    // Switch across all 3 SVG-only style toggles (ไซเบอร์ / หุ่นเงา / มาสคอต)
    const cyberBtn = screen.getByRole('button', { name: /ไซเบอร์/ });
    const puppetBtn = screen.getByRole('button', { name: /หุ่นเงา/ });
    const mascotBtn = screen.getByRole('button', { name: /มาสคอต/ });
    expect(cyberBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(puppetBtn);
    expect(puppetBtn).toHaveAttribute('aria-pressed', 'true');
    expect(cyberBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(mascotBtn);
    expect(mascotBtn).toHaveAttribute('aria-pressed', 'true');

    // Toggle front/rear camera: stops previous track before opening next stream
    await user.click(screen.getByRole('button', { name: /สลับกล้อง/ }));
    await waitFor(() => {
      expect(media.createdTracks).toHaveLength(2);
    });
    expect(media.createdTracks[0].stop).toHaveBeenCalledTimes(1);

    assertDomHasNoEmojis(container, 'AvatarStation iPad Mode active');

    // Strict teardown on exit
    unmount();
    expect(vision.closedPoseTasks).toHaveLength(1);
    expect(media.createdTracks[1].stop).toHaveBeenCalledTimes(1);
    expect(coordinator.getActiveStationId()).toBeNull();
  });

  it('hides PiP in Projector Mode, lazily loads & tears down Actor Blackout Mask ImageSegmenter, and exposes X-offset and Scale sliders in calibration drawer', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionBackend();

    const { container, unmount } = render(
      <AvatarStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    // Start in Camera Mode -> full-screen camera preview is mounted
    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));
    await waitFor(() => {
      const shell = container.querySelector('[data-station-shell="avatar"]');
      expect(shell).toHaveAttribute('data-lifecycle-phase', 'active');
    });
    expect(container.querySelector('video')).toBeInTheDocument();
    expect(vision.createImageSegmenter).not.toHaveBeenCalled();

    // Switch to Projector Mode -> PiP disappears, pure #000000 backdrop, ImageSegmenter loads lazily
    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));

    const shell = container.querySelector('[data-station-shell="avatar"]')!;
    expect(shell).toHaveAttribute('data-display-mode', 'projector');
    expect(shell).toHaveStyle({ backgroundColor: '#000000' });
    expect(screen.queryByTestId('avatar-pip-preview')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(1);
    });

    // Open Station Settings drawer via 'H' key and inspect expanded X-offset, Y-offset, and Scale (up to 3.0x)
    await user.keyboard('h');
    expect(
      screen.getByRole('dialog', { name: /ตั้งค่าสเตชัน/i })
    ).toBeInTheDocument();

    const xOffsetSlider = screen.getByRole('slider', { name: /X-Offset/i });
    expect(xOffsetSlider).toHaveValue('0');
    expect(xOffsetSlider).toHaveAttribute('min', '-0.6');
    expect(xOffsetSlider).toHaveAttribute('max', '0.6');
    fireEvent.change(xOffsetSlider, { target: { value: '0.28' } });
    expect(xOffsetSlider).toHaveValue('0.28');

    const yOffsetSlider = screen.getByRole('slider', { name: /Y-Offset/i });
    expect(yOffsetSlider).toHaveValue('0');
    expect(yOffsetSlider).toHaveAttribute('min', '-0.5');
    expect(yOffsetSlider).toHaveAttribute('max', '0.5');
    fireEvent.change(yOffsetSlider, { target: { value: '-0.25' } });
    expect(yOffsetSlider).toHaveValue('-0.25');

    const scaleSlider = screen.getByRole('slider', { name: /Scale/i });
    expect(scaleSlider).toHaveValue('1.4');
    expect(scaleSlider).toHaveAttribute('min', '0.5');
    expect(scaleSlider).toHaveAttribute('max', '3');
    fireEvent.change(scaleSlider, { target: { value: '2.5' } });
    expect(scaleSlider).toHaveValue('2.5');

    assertDomHasNoEmojis(container, 'AvatarStation Station Settings');

    // Turning Actor Blackout Mask OFF closes the lazy ImageSegmenter immediately
    const blackoutSwitch = screen.getByRole('switch', {
      name: /Actor Blackout Mask/i,
    });
    await user.click(blackoutSwitch);
    await waitFor(() => {
      expect(vision.closedSegmenterTasks).toHaveLength(1);
    });

    // Turning Actor Blackout Mask back ON lazily loads a fresh ImageSegmenter
    await user.click(blackoutSwitch);
    await waitFor(() => {
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(2);
    });

    // Exiting Station tears down PoseLandmarker, active ImageSegmenter, and all camera tracks
    unmount();

    expect(vision.closedPoseTasks).toHaveLength(1);
    expect(vision.closedSegmenterTasks).toHaveLength(2);
    for (const track of media.createdTracks) {
      expect(track.stop).toHaveBeenCalled();
    }
    expect(coordinator.getActiveStationId()).toBeNull();
  });

  it('pauses cleanly on visibilitychange, closes all MediaPipe tasks and tracks, and recovers on 1-tap เริ่มต่อ', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionBackend();

    const { container, unmount } = render(
      <AvatarStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));
    await waitFor(() => {
      expect(
        container.querySelector('[data-station-shell="avatar"]')
      ).toHaveAttribute('data-lifecycle-phase', 'active');
    });

    // Switch to Projector Mode so both PoseLandmarker and ImageSegmenter are active
    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
    await waitFor(() => {
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(1);
    });

    // Simulate iPad screen lock / tab hide
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    fireEvent(document, new Event('visibilitychange'));

    expect(
      container.querySelector('[data-station-shell="avatar"]')
    ).toHaveAttribute('data-lifecycle-phase', 'paused');
    expect(vision.closedPoseTasks).toHaveLength(1);
    expect(vision.closedSegmenterTasks).toHaveLength(1);
    for (const track of media.createdTracks) {
      expect(track.stop).toHaveBeenCalled();
    }

    // Return to tab and tap เริ่มต่อ -> cleanly re-initializes PoseLandmarker & ImageSegmenter
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    fireEvent(document, new Event('visibilitychange'));

    await user.click(screen.getByRole('button', { name: 'เริ่มต่อ' }));
    await waitFor(() => {
      expect(
        container.querySelector('[data-station-shell="avatar"]')
      ).toHaveAttribute('data-lifecycle-phase', 'active');
      expect(vision.createPoseLandmarker).toHaveBeenCalledTimes(2);
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(2);
    });

    unmount();
    expect(vision.closedPoseTasks).toHaveLength(2);
    expect(vision.closedSegmenterTasks).toHaveLength(2);
  });

  it('tears down PoseLandmarker, ImageSegmenter, and camera tracks immediately when another Station claims the coordinator', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionBackend();

    const { container } = render(
      <AvatarStation
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
      />
    );

    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));
    await waitFor(() => {
      expect(
        container.querySelector('[data-station-shell="avatar"]')
      ).toHaveAttribute('data-lifecycle-phase', 'active');
    });

    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
    await waitFor(() => {
      expect(vision.createImageSegmenter).toHaveBeenCalledTimes(1);
    });

    // Simulate switching directly into another Station under Strict Single-Station Lifecycle
    const otherStation = new StationLifecycleController('superpower', {
      coordinator,
    });
    await otherStation.start();

    expect(
      container.querySelector('[data-station-shell="avatar"]')
    ).toHaveAttribute('data-lifecycle-phase', 'stopped');
    expect(vision.closedPoseTasks).toHaveLength(1);
    expect(vision.closedSegmenterTasks).toHaveLength(1);
    for (const track of media.createdTracks) {
      expect(track.stop).toHaveBeenCalled();
    }
    expect(coordinator.getActiveStationId()).toBe('superpower');
    otherStation.stop();
  });
});
