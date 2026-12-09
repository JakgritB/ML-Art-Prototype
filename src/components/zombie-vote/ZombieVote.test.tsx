// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import { StationCoordinator } from '@/lib/lifecycle/station-lifecycle';
import { createInMemoryRoomTransport } from '@/lib/zombie-vote/room-transport';
import { VoterScreen } from './VoterScreen';
import { ZombieVoteHost } from './ZombieVoteHost';

const cameraToggle = vi.hoisted(() => vi.fn(async () => ({})));
const cameraStop = vi.hoisted(() => vi.fn());
const poseClose = vi.hoisted(() => vi.fn());
const segmenterClose = vi.hoisted(() => vi.fn());
vi.mock('@/lib/vision/camera', () => ({
  HIDDEN_CAMERA_VIDEO_CLASS: 'pointer-events-none fixed top-0 left-0 -z-10 h-2 w-2 opacity-[0.001]',
  createCameraController: () => ({
    open: async () => ({}),
    switchFacingMode: async () => ({}),
    toggleFacingMode: cameraToggle,
    stop: cameraStop,
    getFacingMode: () => 'user',
    getStream: () => null,
  }),
}));
vi.mock('@/lib/vision/mediapipe', () => ({
  createPoseLandmarker: async (opts?: { session?: { registerCloseable: (c: { close: () => void }) => void } }) => {
    opts?.session?.registerCloseable({ close: poseClose });
    return { task: { detectForVideo: () => ({ landmarks: [] }) }, close: poseClose };
  },
  createImageSegmenter: async (opts?: { session?: { registerCloseable: (c: { close: () => void }) => void } }) => {
    opts?.session?.registerCloseable({ close: segmenterClose });
    return { task: { segmentForVideo: vi.fn(), close: segmenterClose }, close: segmenterClose };
  },
  runSegmenterFrameSafely: vi.fn(() => ({ hadMask: false, masksClosed: 0 })),
  createMonotonicTimestamp: () => (time: number) => time,
}));

beforeEach(() => {
  cameraToggle.mockClear();
  cameraStop.mockClear();
  poseClose.mockClear();
  segmenterClose.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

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

describe('Zombie Vote UI — App Shell & Room Transport Seams', () => {
  it('renders Host Screen with persistent QR code, Projector Mode without blackout/camera, mute toggle, AudioContext cleanup, and zero emojis', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const transport = createInMemoryRoomTransport({ useBroadcastChannel: false });

    const audioClose = vi.fn().mockResolvedValue(undefined);
    const audioResume = vi.fn().mockResolvedValue(undefined);
    const FakeAudioContext = vi.fn(function FakeAudioContextImpl(this: Record<string, unknown>) {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
      this.close = audioClose;
      this.resume = audioResume;
      this.createOscillator = () => ({
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      });
      this.createGain = () => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      });
    });

    const originalAudioContext = window.AudioContext;
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: FakeAudioContext,
    });

    try {
      const { container, unmount } = render(
        <ZombieVoteHost
          roomCode="Z7KQ"
          transport={transport}
          coordinator={coordinator}
        />
      );

      assertDomHasNoEmojis(container, 'ZombieVoteHost idle');

      // Start via 1-tap user gesture
      await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));

      const shell = container.querySelector('[data-station-shell="zombie-vote"]')!;
      await waitFor(() => {
        expect(shell).toHaveAttribute('data-lifecycle-phase', 'active');
      });
      await user.click(screen.getByRole('button', { name: 'สลับกล้อง' }));
      expect(cameraToggle).toHaveBeenCalled();

      // Persistent QR card links to /vote/Z7KQ and renders generated QR image
      const qrCard = screen.getByTestId('room-qr-card');
      expect(qrCard).toHaveAttribute('data-room-code', 'Z7KQ');
      expect(qrCard).toHaveAttribute('data-vote-path', '/vote/Z7KQ');
      await waitFor(() => {
        const qrImg = qrCard.querySelector('img');
        expect(qrImg).not.toBeNull();
        expect(qrImg?.getAttribute('src')).toMatch(/^data:image\/(png|svg\+xml)/);
      });

      // Mute toggle toggles audio state cleanly
      const muteBtn = screen.getByRole('button', { name: 'ปิดเสียงเอฟเฟกต์' });
      await user.click(muteBtn);
      expect(
        screen.getByRole('button', { name: 'เปิดเสียงเอฟเฟกต์' })
      ).toBeInTheDocument();

      // In Camera Mode, Station Settings exposes the virtual stage backdrop toggle
      await user.click(screen.getByRole('button', { name: /ตั้งค่าสเตชัน/i }));
      expect(
        screen.getByRole('switch', { name: /ฉากหลังเวทีจำลอง/i })
      ).toHaveAttribute('aria-checked', 'true');
      await user.click(screen.getByRole('button', { name: /ปิดตั้งค่าสเตชัน/i }));

      // Switch to Projector Mode -> pure black backdrop, Actor Blackout Mask toggle is available in Station Settings
      await user.click(screen.getByRole('button', { name: /Projector Mode/i }));
      expect(shell).toHaveAttribute('data-display-mode', 'projector');
      expect(shell).toHaveStyle({ backgroundColor: '#000000' });

      await user.keyboard('h');
      expect(
        screen.getByRole('dialog', { name: /ตั้งค่าสเตชัน/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('switch', { name: /Actor Blackout Mask/i })
      ).toHaveAttribute('aria-checked', 'true');
      assertDomHasNoEmojis(container, 'ZombieVoteHost projector');

      // Unmount triggers strict teardown including AudioContext.close(), camera.stop(), PoseLandmarker.close(), and ImageSegmenter.close()
      unmount();
      expect(audioClose).toHaveBeenCalledTimes(1);
      expect(cameraStop).toHaveBeenCalled();
      expect(poseClose).toHaveBeenCalled();
      expect(segmenterClose).toHaveBeenCalled();
      expect(coordinator.getActiveStationId()).toBeNull();
    } finally {
      Object.defineProperty(window, 'AudioContext', {
        configurable: true,
        writable: true,
        value: originalAudioContext,
      });
    }
  });

  it('connects Mobile Voter UI live to Host Screen with 1-tap SVG cards, single-vote lock, Room-preserving replay, zero emojis, and strictly zero audio', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const transport = createInMemoryRoomTransport({ useBroadcastChannel: false });

    let stepHostForTest: ((ms: number) => void) | null = null;

    // Render Host with fast test timings
    const { container: hostContainer, unmount: unmountHost } = render(
      <ZombieVoteHost
        roomCode="LIVE"
        transport={transport}
        coordinator={coordinator}
        timings={{
          act1WaveMs: 200,
          decisionWindowMs: 6_000,
          act2WaveMs: 200,
          act2ActionMs: 200,
          act3BossMs: 200,
        }}
        onControllerReady={(ctrl) => {
          stepHostForTest = (totalMs) => {
            act(() => {
              let remaining = totalMs;
              while (remaining > 0) {
                const dt = Math.min(250, remaining);
                ctrl.step(dt);
                remaining -= dt;
              }
            });
          };
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));
    await waitFor(() => {
      expect(stepHostForTest).not.toBeNull();
    });

    // Spy on AudioContext BEFORE mounting VoterScreen to prove Voter never creates audio
    const audioCtorSpy = vi.fn();
    const originalAudioContext = window.AudioContext;
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: audioCtorSpy,
    });

    try {
      const { container: voterContainer, unmount: unmountVoter } = render(
        <VoterScreen
          roomCode="LIVE"
          voterId="voter-phone-1"
          transport={transport}
        />
      );

      // Zero audio elements & zero AudioContext instantiation on Voter route
      expect(voterContainer.querySelectorAll('audio')).toHaveLength(0);
      expect(audioCtorSpy).not.toHaveBeenCalled();

      // Advance Host into Decision Window 1
      stepHostForTest!(250);

      // Voter sees large 1-tap SVG choice cards (2-4 Thai words)
      const voterUi = within(voterContainer);
      const hostUi = within(hostContainer);
      const rooftopCard = await voterUi.findByRole('button', {
        name: /ขึ้นดาดฟ้า/,
      });
      const undergroundCard = voterUi.getByRole('button', {
        name: /ลงอุโมงค์/,
      });
      expect(rooftopCard.querySelector('svg')).not.toBeNull();
      expect(undergroundCard.querySelector('svg')).not.toBeNull();
      assertDomHasNoEmojis(voterContainer, 'VoterScreen Decision 1');

      // Voter taps once -> confirmation state & disabled cards
      await user.click(rooftopCard);
      expect(await voterUi.findByText('ส่งโหวตแล้ว')).toBeInTheDocument();
      expect(rooftopCard).toBeDisabled();
      expect(undergroundCard).toBeDisabled();
      expect(audioCtorSpy).not.toHaveBeenCalled();

      // Host Screen shows simulated-vote control bar and live vote count
      const tallyOverlay = hostUi.getByTestId('host-decision-overlay');
      expect(tallyOverlay).toHaveTextContent('ขึ้นดาดฟ้า');
      expect(tallyOverlay).toHaveTextContent('1');

      // Host simulated vote adds a vote to underground
      const simUnderground = hostUi.getByTestId('sim-vote-underground');
      await user.click(simUnderground);
      await user.click(simUnderground);
      expect(tallyOverlay).toHaveTextContent('2');

      // Advance through Decision 1 -> Act 2 -> Decision 2 -> Act 2 Action -> Act 3 -> Decision 3 -> Ending
      stepHostForTest!(6_100); // resolve Decision 1
      stepHostForTest!(250); // enter Decision 2
      stepHostForTest!(6_100); // resolve Decision 2
      stepHostForTest!(250); // enter Act 3 Boss
      stepHostForTest!(250); // enter Decision 3
      stepHostForTest!(6_100); // resolve Ending

      const replayBtn = await hostUi.findByRole('button', { name: 'เล่นใหม่' });
      assertDomHasNoEmojis(hostContainer, 'Host ending');
      assertDomHasNoEmojis(voterContainer, 'Voter ending');

      // Tap เล่นใหม่ -> exact same Room code preserved, returns to Act 1
      await user.click(replayBtn);
      expect(hostUi.getByTestId('room-qr-card')).toHaveAttribute(
        'data-room-code',
        'LIVE'
      );
      expect(hostUi.queryByRole('button', { name: 'เล่นใหม่' })).not.toBeInTheDocument();

      unmountVoter();
      expect(audioCtorSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'AudioContext', {
        configurable: true,
        writable: true,
        value: originalAudioContext,
      });
      unmountHost();
    }
  });
});
