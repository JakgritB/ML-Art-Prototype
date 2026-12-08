import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import { StationCoordinator } from '@/lib/lifecycle/station-lifecycle';
import type {
  OpenVoiceAudioCaptureOptions,
  VoiceAudioCaptureHandle,
} from '@/lib/voice/audio-capture';
import type {
  CameraController,
  CameraControllerOptions,
} from '@/lib/vision/camera';
import type {
  CreateImageSegmenterOptions,
  ImageSegmenterLike,
  ManagedVisionTask,
} from '@/lib/vision/mediapipe';
import type {
  ActorBlackoutPipeline,
  ActorBlackoutPipelineOptions,
} from '@/lib/vision/actor-blackout-mask';
import { VoiceStation } from './VoiceStation';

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

function createMockAudioCaptureFactory(sampleGenerator?: () => Float32Array) {
  const stopAudio = vi.fn();
  const micTrackStop = vi.fn();
  const audioCtxClose = vi.fn();

  const openAudioCapture = vi.fn(
    async (
      options: OpenVoiceAudioCaptureOptions = {}
    ): Promise<VoiceAudioCaptureHandle> => {
      const samples = new Float32Array(1024);
      let stopped = false;
      const unregisterStream = options.session?.registerMediaStream({
        getTracks: () => [{ stop: micTrackStop }],
      });
      const unregisterAudio = options.session?.registerAudioContext({
        state: 'running',
        close: audioCtxClose,
      });

      const handle: VoiceAudioCaptureHandle = {
        sampleRate: 48_000,
        fftSize: 1024,
        usedConstraintFallback: false,
        isolatedFromOutput: true,
        readSamples: () => ({
          samples: sampleGenerator ? sampleGenerator() : samples,
          sampleRate: 48_000,
          usedByteFallback: false,
        }),
        stop: () => {
          if (stopped) return;
          stopped = true;
          unregisterStream?.();
          unregisterAudio?.();
          stopAudio();
          micTrackStop();
          audioCtxClose();
        },
      };

      return handle;
    }
  );

  return { openAudioCapture, stopAudio, micTrackStop, audioCtxClose };
}

function createMockBlackoutDeps() {
  const cameraTrackStop = vi.fn();
  const cameraOpen = vi.fn();
  const cameraStop = vi.fn();
  const segmenterClose = vi.fn();
  const pipelineDispose = vi.fn();
  const processVideoFrame = vi.fn(() => ({
    applied: true,
    masksClosed: 1,
    hadMask: true,
  }));

  const createCamera = vi.fn(
    (_opts?: CameraControllerOptions): CameraController => {
      let active = false;
      let facingMode: 'user' | 'environment' = 'environment';
      const stream = { getTracks: () => [{ stop: cameraTrackStop }] };
      return {
        open: async (mode) => {
          if (mode) facingMode = mode;
          cameraOpen(facingMode);
          active = true;
          return {
            stream,
            facingMode,
            usedFallback: false,
            stop: () => {
              if (!active) return;
              active = false;
              cameraTrackStop();
              cameraStop();
            },
          };
        },
        switchFacingMode: async (mode) => {
          facingMode = mode;
          cameraOpen(facingMode);
          active = true;
          return {
            stream,
            facingMode,
            usedFallback: false,
            stop: () => {
              if (!active) return;
              active = false;
              cameraTrackStop();
              cameraStop();
            },
          };
        },
        toggleFacingMode: async () => {
          facingMode = facingMode === 'user' ? 'environment' : 'user';
          cameraOpen(facingMode);
          active = true;
          return {
            stream,
            facingMode,
            usedFallback: false,
            stop: () => {
              if (!active) return;
              active = false;
              cameraTrackStop();
              cameraStop();
            },
          };
        },
        setVideoElement: () => {},
        stop: () => {
          if (!active) return;
          active = false;
          cameraTrackStop();
          cameraStop();
        },
        getFacingMode: () => facingMode,
        getStream: () => (active ? stream : null),
        isActive: () => active,
      };
    }
  );

  const createSegmenter = vi.fn(
    async (
      _opts?: CreateImageSegmenterOptions
    ): Promise<ManagedVisionTask<ImageSegmenterLike>> => {
      let closed = false;
      const task: ImageSegmenterLike = {
        segmentForVideo: vi.fn(),
        close: () => {
          if (closed) return;
          closed = true;
          segmenterClose();
        },
      };
      return {
        task,
        delegate: 'GPU',
        fallbackOccurred: false,
        gpuError: null,
        close: () => {
          if (closed) return;
          closed = true;
          segmenterClose();
        },
      };
    }
  );

  const createBlackoutPipeline = vi.fn(
    (_opts: ActorBlackoutPipelineOptions): ActorBlackoutPipeline => {
      let disposed = false;
      const dispose = () => {
        if (disposed) return;
        disposed = true;
        pipelineDispose();
      };
      return {
        processVideoFrame,
        dispose,
        close: dispose,
      };
    }
  );

  return {
    createCamera,
    createSegmenter,
    createBlackoutPipeline,
    cameraOpen,
    cameraStop,
    cameraTrackStop,
    segmenterClose,
    pipelineDispose,
    processVideoFrame,
  };
}

describe('VoiceStation — App Shell & Lifecycle Seam', () => {
  it('starts microphone strictly on 1-tap เปิดไมค์ gesture, provides a 1-tap SVG Calibrate button with zero emojis, and tears down cleanly on unmount', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const audioMock = createMockAudioCaptureFactory();
    const blackoutMock = createMockBlackoutDeps();

    const { container, unmount } = render(
      <VoiceStation
        coordinator={coordinator}
        openAudioCapture={audioMock.openAudioCapture}
        createCamera={blackoutMock.createCamera}
        createSegmenter={blackoutMock.createSegmenter}
        createBlackoutPipeline={blackoutMock.createBlackoutPipeline}
        calibrationDurationMs={120}
      />
    );

    // Must not start microphone or camera before user gesture
    expect(audioMock.openAudioCapture).not.toHaveBeenCalled();
    expect(blackoutMock.cameraOpen).not.toHaveBeenCalled();
    assertDomHasNoEmojis(container, 'VoiceStation idle');

    // 1-tap เปิดไมค์ starts microphone capture
    await user.click(screen.getByRole('button', { name: 'เปิดไมค์' }));

    await waitFor(() => {
      expect(audioMock.openAudioCapture).toHaveBeenCalledTimes(1);
    });
    expect(blackoutMock.cameraOpen).not.toHaveBeenCalled();

    // Floating bottom bar exposes 1-tap SVG Calibrate button and live micro-indicator
    const calibrateButton = await screen.findByRole('button', {
      name: /ปรับเทียบเสียงห้อง|Calibrate/i,
    });
    expect(calibrateButton).toBeInTheDocument();
    expect(screen.getByTestId('voice-level-indicator')).toBeInTheDocument();
    assertDomHasNoEmojis(container, 'VoiceStation active');

    // Trigger 1-tap room-noise calibration
    await user.click(calibrateButton);
    expect(calibrateButton).toHaveAttribute('data-calibrating', 'true');
    assertDomHasNoEmojis(container, 'VoiceStation calibrating');

    // Unmounting Station immediately tears down mic tracks and AudioContext
    unmount();
    expect(audioMock.micTrackStop).toHaveBeenCalledTimes(1);
    expect(audioMock.audioCtxClose).toHaveBeenCalledTimes(1);
    expect(coordinator.getActiveStationId()).toBeNull();
  });

  it('keeps camera off in Projector Mode by default, activates camera + ImageSegmenter only when toggled ON inside projectorCalibrationExtras, and stops immediately on toggle OFF, iPad Mode switch, or unmount', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const audioMock = createMockAudioCaptureFactory();
    const blackoutMock = createMockBlackoutDeps();

    const { container, unmount } = render(
      <VoiceStation
        coordinator={coordinator}
        openAudioCapture={audioMock.openAudioCapture}
        createCamera={blackoutMock.createCamera}
        createSegmenter={blackoutMock.createSegmenter}
        createBlackoutPipeline={blackoutMock.createBlackoutPipeline}
      />
    );

    await user.click(screen.getByRole('button', { name: 'เปิดไมค์' }));
    await waitFor(() => {
      expect(audioMock.openAudioCapture).toHaveBeenCalledTimes(1);
    });

    // Switch into Projector Mode: pure black backdrop, hidden controls, NO camera started automatically
    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
    const shellRoot = container.querySelector('[data-station-shell="voice"]')!;
    expect(shellRoot).toHaveAttribute('data-display-mode', 'projector');
    expect(shellRoot).toHaveStyle({ backgroundColor: '#000000' });
    expect(
      screen.queryByTestId('voice-level-indicator')
    ).not.toBeInTheDocument();
    expect(blackoutMock.cameraOpen).not.toHaveBeenCalled();
    expect(blackoutMock.createSegmenter).not.toHaveBeenCalled();

    // Open Projector Calibration drawer via keyboard 'H'
    await user.keyboard('h');
    const drawer = screen.getByRole('dialog', {
      name: /Projector Calibration/i,
    });
    expect(drawer).toBeInTheDocument();
    assertDomHasNoEmojis(container, 'VoiceStation Projector Calibration drawer');

    // Toggle optional Camera Actor Blackout Mask ON inside projectorCalibrationExtras
    const cameraBlackoutSwitch = screen.getByRole('switch', {
      name: /กล้องคลุมตัวนักแสดง|Camera Actor Blackout/i,
    });
    expect(cameraBlackoutSwitch).toHaveAttribute('aria-checked', 'false');

    await user.click(cameraBlackoutSwitch);
    await waitFor(() => {
      expect(blackoutMock.cameraOpen).toHaveBeenCalledTimes(1);
      expect(blackoutMock.createSegmenter).toHaveBeenCalledTimes(1);
    });
    expect(cameraBlackoutSwitch).toHaveAttribute('aria-checked', 'true');

    // Toggle OFF immediately stops camera tracks and closes ImageSegmenter while keeping mic active
    await user.click(cameraBlackoutSwitch);
    await waitFor(() => {
      expect(blackoutMock.cameraTrackStop).toHaveBeenCalledTimes(1);
      expect(blackoutMock.segmenterClose).toHaveBeenCalledTimes(1);
      expect(blackoutMock.pipelineDispose).toHaveBeenCalledTimes(1);
    });
    expect(audioMock.micTrackStop).not.toHaveBeenCalled();

    // Toggle ON again, then switch back to iPad Mode -> must immediately stop camera + close segmenter
    await user.click(cameraBlackoutSwitch);
    await waitFor(() => {
      expect(blackoutMock.cameraOpen).toHaveBeenCalledTimes(2);
      expect(blackoutMock.createSegmenter).toHaveBeenCalledTimes(2);
    });

    await user.click(screen.getByRole('button', { name: /iPad Mode/i }));
    await waitFor(() => {
      expect(blackoutMock.cameraTrackStop).toHaveBeenCalledTimes(2);
      expect(blackoutMock.segmenterClose).toHaveBeenCalledTimes(2);
    });

    // Switch back to Projector Mode, toggle ON, and unmount -> tears down BOTH mic and camera/segmenter
    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
    await user.keyboard('h');
    await user.click(
      screen.getByRole('switch', {
        name: /กล้องคลุมตัวนักแสดง|Camera Actor Blackout/i,
      })
    );
    await waitFor(() => {
      expect(blackoutMock.cameraOpen).toHaveBeenCalledTimes(3);
      expect(blackoutMock.createSegmenter).toHaveBeenCalledTimes(3);
    });

    unmount();
    expect(blackoutMock.cameraTrackStop).toHaveBeenCalledTimes(3);
    expect(blackoutMock.segmenterClose).toHaveBeenCalledTimes(3);
    expect(audioMock.micTrackStop).toHaveBeenCalledTimes(1);
    expect(audioMock.audioCtxClose).toHaveBeenCalledTimes(1);
  });

  it('keeps microphone visuals running if optional Projector Mode camera blackout fails to open camera', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const audioMock = createMockAudioCaptureFactory();
    const blackoutMock = createMockBlackoutDeps();
    const failingCreateCamera = vi.fn(
      (_opts?: CameraControllerOptions): CameraController => ({
        open: async () => {
          const err = new Error('Permission denied');
          err.name = 'NotAllowedError';
          throw err;
        },
        switchFacingMode: async () => {
          throw new Error('Permission denied');
        },
        toggleFacingMode: async () => {
          throw new Error('Permission denied');
        },
        setVideoElement: () => {},
        stop: () => {},
        getFacingMode: () => 'environment',
        getStream: () => null,
        isActive: () => false,
      })
    );

    const { container } = render(
      <VoiceStation
        coordinator={coordinator}
        openAudioCapture={audioMock.openAudioCapture}
        createCamera={failingCreateCamera}
        createSegmenter={blackoutMock.createSegmenter}
        createBlackoutPipeline={blackoutMock.createBlackoutPipeline}
      />
    );

    await user.click(screen.getByRole('button', { name: 'เปิดไมค์' }));
    await waitFor(() => {
      expect(audioMock.openAudioCapture).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
    await user.keyboard('h');

    const cameraBlackoutSwitch = screen.getByRole('switch', {
      name: /กล้องคลุมตัวนักแสดง|Camera Actor Blackout/i,
    });
    await user.click(cameraBlackoutSwitch);

    await waitFor(() => {
      expect(cameraBlackoutSwitch).toHaveAttribute('aria-checked', 'false');
    });
    expect(
      screen.getByText(/เปิดกล้องไม่ได้/)
    ).toBeInTheDocument();
    // Microphone must stay alive even though optional camera failed
    expect(audioMock.micTrackStop).not.toHaveBeenCalled();
    expect(blackoutMock.createSegmenter).not.toHaveBeenCalled();
    assertDomHasNoEmojis(container, 'VoiceStation camera blackout fallback');
  });
});
