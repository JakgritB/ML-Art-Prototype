// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import { StationCoordinator } from '@/lib/lifecycle/station-lifecycle';
import type { DiagnosticAudioContextLike } from '@/lib/diagnostics/mic-meter';
import type { RealtimeProbeAdapter } from '@/lib/diagnostics/realtime-probe';
import type {
  ImageSegmenterResultLike,
  VisionRuntimeBackend,
  VisionWasmFileset,
} from '@/lib/vision/mediapipe';
import { IpadCheckDashboard } from './IpadCheckDashboard';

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
  const createdTracks: Array<{ kind: string; stop: ReturnType<typeof vi.fn> }> =
    [];

  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    const kind = constraints.audio ? 'audio' : 'video';
    const track = { kind, stop: vi.fn() };
    createdTracks.push(track);
    return {
      getTracks: () => [track],
    };
  });

  return { getUserMedia, createdTracks };
}

function createFakeVisionBackend(options: { failGpu?: boolean } = {}) {
  const closedTasks: string[] = [];
  const fileset = {
    wasmLoaderPath: 'fake.js',
    wasmBinaryPath: 'fake.wasm',
  } as VisionWasmFileset;

  const backend: VisionRuntimeBackend = {
    resolveVisionFileset: vi.fn().mockResolvedValue(fileset),
    createImageSegmenter: vi.fn(async (_fs, opts) => {
      if (options.failGpu && opts.baseOptions?.delegate === 'GPU') {
        throw new Error('WebGL GPU init failed');
      }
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
        close: vi.fn(() => closedTasks.push('segmenter')),
      };
    }),
    createHandLandmarker: vi.fn(async (_fs, opts) => {
      if (options.failGpu && opts.baseOptions?.delegate === 'GPU') {
        throw new Error('WebGL GPU init failed');
      }
      return {
        detectForVideo: () => ({
          landmarks: [],
          worldLandmarks: [],
          handedness: [],
          handednesses: [],
        }),
        close: vi.fn(() => closedTasks.push('hand')),
      };
    }),
    createPoseLandmarker: vi.fn(async (_fs, opts) => {
      if (options.failGpu && opts.baseOptions?.delegate === 'GPU') {
        throw new Error('WebGL GPU init failed');
      }
      return {
        detectForVideo: () => ({
          landmarks: [],
          worldLandmarks: [],
          close: vi.fn(),
        }),
        close: vi.fn(() => closedTasks.push('pose')),
      };
    }),
  };

  return { backend, closedTasks };
}

function createFakeAudioContextFactory() {
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn().mockResolvedValue(undefined);
  const sourceConnect = vi.fn();
  const destination = { kind: 'destination' };

  const factory = (): DiagnosticAudioContextLike => ({
    state: 'suspended',
    destination,
    resume,
    close,
    createAnalyser: () => ({
      fftSize: 2048,
      getFloatTimeDomainData(buf: Float32Array) {
        buf.fill(0.2);
      },
      getByteTimeDomainData(buf: Uint8Array) {
        buf.fill(150);
      },
    }),
    createMediaStreamSource: () => ({
      connect: sourceConnect,
      disconnect: vi.fn(),
    }),
  });

  return { factory, close, resume, sourceConnect, destination };
}

describe('IpadCheckDashboard (/ipad-check) — App Shell & Lifecycle Seam', () => {
  it('renders capability checks, Realtime Ping slot, and zero emojis without auto-requesting camera or mic', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const realtimeProbe: RealtimeProbeAdapter = {
      provider: 'Supabase Realtime',
      isConfigured: () => true,
      ping: vi.fn().mockResolvedValue({
        status: 'ok',
        provider: 'Supabase Realtime',
        latencyMs: 38,
        detail: 'Broadcast ping OK',
        checkedAtIso: '2026-12-08T12:00:00.000Z',
      }),
    };

    const { container } = render(
      <IpadCheckDashboard
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        capabilitiesEnv={{
          isSecureContext: true,
          hasGetUserMedia: true,
          createCanvas: () => ({
            getContext: () => ({
              getExtension: () => ({ loseContext: vi.fn() }),
            }),
          }),
          hasFloatTimeDomainData: true,
          hasAudioSession: true,
          hasOffscreenCanvas: true,
          devicePixelRatio: 2,
          userAgent: 'iPad Safari Test',
        }}
        realtimeProbe={realtimeProbe}
      />
    );

    expect(
      screen.getByRole('heading', { level: 1, name: /iPad Hardware Check/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /กลับหน้าหลัก/i })).toHaveAttribute(
      'href',
      '/'
    );
    // Must not request camera or mic automatically on mount
    expect(media.getUserMedia).not.toHaveBeenCalled();

    // Realtime Ping button exercises pluggable probe slot cleanly
    await user.click(
      screen.getByRole('button', { name: /ทดสอบ Realtime Ping/i })
    );
    await waitFor(() => {
      expect(screen.getByText(/38 ms/i)).toBeInTheDocument();
    });

    assertDomHasNoEmojis(container, 'IpadCheckDashboard initial');
  });

  it('switches cleanly between Camera, MediaPipe GPU->CPU fallback models, Mask Stability timer, and Microphone with Strict Single-Station Lifecycle teardown on switch and unmount', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const media = createFakeMediaSetup();
    const vision = createFakeVisionBackend({ failGpu: true });
    const audio = createFakeAudioContextFactory();

    const { container, unmount } = render(
      <IpadCheckDashboard
        coordinator={coordinator}
        mediaDevices={{ getUserMedia: media.getUserMedia }}
        isSecureContext={true}
        visionBackend={vision.backend}
        createAudioContext={audio.factory}
      />
    );

    // 1. Start Camera test and toggle front/rear camera
    await user.click(screen.getByRole('button', { name: /^เปิดกล้องทดสอบ$/ }));
    await waitFor(() => {
      expect(screen.getByTestId('ipad-check-phase')).toHaveTextContent('active');
    });
    expect(media.createdTracks).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: /สลับกล้อง/i }));
    await waitFor(() => {
      expect(media.createdTracks).toHaveLength(2);
    });
    // Old camera track must have been stopped before opening new camera
    expect(media.createdTracks[0].stop).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('active-facing-mode')).toHaveTextContent(
      'environment'
    );

    // 2. Switch to ImageSegmenter -> tears down camera test, loads segmenter with GPU->CPU fallback
    await user.click(
      screen.getByRole('button', { name: /ImageSegmenter/i })
    );
    await waitFor(() => {
      expect(screen.getByTestId('active-delegate')).toHaveTextContent('CPU');
    });
    expect(screen.getByTestId('active-delegate')).toHaveTextContent(/Fallback/i);
    // Previous camera track was torn down on switch
    expect(media.createdTracks[1].stop).toHaveBeenCalledTimes(1);

    // 3. Switch to HandLandmarker -> closes previous ImageSegmenter cleanly
    await user.click(
      screen.getByRole('button', { name: /HandLandmarker/i })
    );
    await waitFor(() => {
      expect(vision.closedTasks).toContain('segmenter');
    });

    // 4. Switch to PoseLandmarker -> closes previous HandLandmarker cleanly
    await user.click(
      screen.getByRole('button', { name: /PoseLandmarker/i })
    );
    await waitFor(() => {
      expect(vision.closedTasks).toContain('hand');
    });

    // 5. Switch to Mask Stability (5-10 min timer) -> closes PoseLandmarker cleanly
    await user.click(screen.getByRole('button', { name: /10 นาที/i }));
    await user.click(
      screen.getByRole('button', { name: /เริ่มทดสอบเสถียรภาพ Mask/i })
    );
    await waitFor(() => {
      expect(vision.closedTasks).toContain('pose');
      expect(screen.getByTestId('stability-clock')).toHaveTextContent('10:00');
    });

    // 5. Switch to Microphone AnalyserNode test -> closes Stability segmenter cleanly, isolates mic from destination
    await user.click(
      screen.getByRole('button', { name: /เปิดไมค์ทดสอบเสียง/i })
    );
    await waitFor(() => {
      expect(audio.resume).toHaveBeenCalledTimes(1);
      expect(vision.closedTasks.filter((t) => t === 'segmenter')).toHaveLength(
        2
      );
    });
    expect(audio.sourceConnect).toHaveBeenCalledTimes(1);
    expect(audio.sourceConnect).not.toHaveBeenCalledWith(audio.destination);

    // 6. Test visibilitychange pause & 1-tap recovery
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    fireEvent(document, new Event('visibilitychange'));

    expect(screen.getByTestId('ipad-check-phase')).toHaveTextContent('paused');
    expect(audio.close).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    fireEvent(document, new Event('visibilitychange'));

    await user.click(screen.getByRole('button', { name: /เริ่มต่อ/i }));
    await waitFor(() => {
      expect(screen.getByTestId('ipad-check-phase')).toHaveTextContent('active');
    });

    assertDomHasNoEmojis(container, 'IpadCheckDashboard active');

    // 7. Unmount exits /ipad-check -> stops EVERY created track and closes AudioContext
    unmount();

    for (const track of media.createdTracks) {
      expect(track.stop).toHaveBeenCalled();
    }
    expect(audio.close).toHaveBeenCalledTimes(2);
    expect(coordinator.getActiveStationId()).toBeNull();
  });
});
